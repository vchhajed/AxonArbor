import "server-only";
import { ACCOUNT_TABLES, type ConsultantProfile } from "@/lib/accounts/data";
import { createServiceClient } from "@/lib/supabase/admin";
import { pseudonym, topMatches, type Match, type RequestNeed } from "./match";

export const REQUESTS_TABLE = "axon_arbor_requests";

/** in_progress shows as "Decision pending with client"; on_hold needs the 20261211 migration. */
export type RequestStatus = "new" | "sourcing" | "in_progress" | "on_hold" | "recommended" | "meeting" | "closed" | "cancelled";

export type CompanyRequest = {
  id: string;
  company_account_id: string;
  /** The first area asked for; `expertise_list` has them all (see neededExpertise). */
  expertise: string;
  expertise_list?: string[];
  topic: string;
  details: string | null;
  delivery_mode: string | null;
  city: string | null;
  preferred_dates: string | null;
  participants: string | null;
  seniority: string | null;
  language: string | null;
  budget_band: string | null;
  matches: Match[];
  status: RequestStatus;
  interested_consultant_ids: string[];
  recommended_consultant_id: string | null;
  note_to_company: string | null;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
};

/** What a company sees of a suggested consultant: no name, photo, LinkedIn, contact details or day rate. */
export type AnonymousConsultant = {
  id: string;
  label: string;
  reason: string;
  expertise: string[];
  years_experience: number | null;
  industries: string | null;
  delivery_mode: string | null;
  languages: string | null;
  city: string | null;
  certifications: string | null;
  bio: string | null;
};

/** PostgREST / Postgres codes for "that table or column doesn't exist yet" (migration not run). */
export const isMissingTable = (error: { code?: string } | null) =>
  Boolean(error && ["PGRST205", "42P01", "PGRST204", "42703"].includes(error.code ?? ""));

const db = () => createServiceClient();

/** Live, consented consultants on approved, unpaused accounts: the only ones ever suggested. */
export async function liveConsultants(): Promise<ConsultantProfile[]> {
  const [profiles, accounts] = await Promise.all([
    db().from(ACCOUNT_TABLES.consultants).select("*").eq("profile_status", "live").eq("consent", true),
    db().from(ACCOUNT_TABLES.accounts).select("id").eq("role", "consultant").eq("status", "approved"),
  ]);
  if (profiles.error) throw profiles.error;
  if (accounts.error) throw accounts.error;
  const approved = new Set((accounts.data ?? []).map((a) => a.id as string));
  return ((profiles.data ?? []) as ConsultantProfile[]).filter((p) => approved.has(p.account_id));
}

export async function suggest(need: RequestNeed): Promise<Match[]> {
  return topMatches(await liveConsultants(), need);
}

/** Removes the consultant's own name from their bio before a company sees it. */
export function anonymiseBio(bio: string | null, fullName: string): string | null {
  if (!bio) return null;
  const parts = fullName
    .replace(/\(.*?\)/g, " ") // e.g. "(demo)" is a note, not part of the name
    .split(/\s+/)
    .map((p) => p.replace(/[^\p{L}'’-]/gu, ""))
    .filter((p) => p.length > 1);
  if (!parts.length) return bio;
  const part = `(?:${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`;
  // "Kavita Rao", "Kavita" or "Rao's" each become one "the consultant", capitalised at the start of a sentence.
  return bio.replace(new RegExp(`\\b${part}(?:\\s+${part})*\\b`, "giu"), (_match, offset: number, whole: string) =>
    offset === 0 || /[.!?]\s*$/.test(whole.slice(0, offset)) ? "The consultant" : "the consultant",
  );
}

export function toAnonymous(profile: ConsultantProfile, match: Match): AnonymousConsultant {
  return {
    id: profile.account_id,
    label: pseudonym(profile.account_id),
    reason: match.reason,
    expertise: profile.expertise,
    years_experience: profile.years_experience,
    industries: profile.industries,
    delivery_mode: profile.delivery_mode,
    languages: profile.languages,
    city: profile.city,
    certifications: profile.certifications,
    bio: anonymiseBio(profile.bio, profile.full_name),
  };
}

/** A company's requests, newest first, with each suggestion anonymised. Null when requests aren't set up yet. */
export async function getCompanyRequests(
  companyId: string,
): Promise<{ request: CompanyRequest; suggestions: AnonymousConsultant[] }[] | null> {
  const { data, error } = await db()
    .from(REQUESTS_TABLE)
    .select("*")
    .eq("company_account_id", companyId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (isMissingTable(error)) return null;
  if (error) throw error;
  const requests = (data ?? []) as CompanyRequest[];
  const ids = [...new Set(requests.flatMap((r) => [...r.matches.map((m) => m.consultant_id), ...(r.recommended_consultant_id ? [r.recommended_consultant_id] : [])]))];
  const profiles = ids.length
    ? (((await db().from(ACCOUNT_TABLES.consultants).select("*").in("account_id", ids)).data ?? []) as ConsultantProfile[])
    : [];
  const byId = new Map(profiles.map((p) => [p.account_id, p]));
  return requests.map((request) => ({
    request,
    // A consultant who has since been taken down or removed drops out of the list.
    suggestions: withRecommendation(request).flatMap((m) => {
      const p = byId.get(m.consultant_id);
      return p && p.profile_status === "live" ? [toAnonymous(p, m)] : [];
    }),
  }));
}

/** The suggestions, plus the consultant Axon Arbor recommended if it chose someone outside them. */
function withRecommendation(r: CompanyRequest): Match[] {
  const id = r.recommended_consultant_id;
  if (!id || r.matches.some((m) => m.consultant_id === id)) return r.matches;
  return [{ consultant_id: id, score: 0, reason: "Chosen for you by your account manager." }, ...r.matches];
}

export async function countNewRequests(): Promise<number> {
  const { count, error } = await db().from(REQUESTS_TABLE).select("id", { count: "exact", head: true }).in("status", ["new", "sourcing"]);
  return error ? 0 : (count ?? 0);
}
