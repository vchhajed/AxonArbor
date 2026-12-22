import "server-only";
import type { AdminSession } from "@/lib/admin/auth";
import { ACCOUNT_TABLES, type CompanyProfile, type ConsultantProfile } from "@/lib/accounts/data";
import { isMissingTable, liveConsultants, REQUEST_TAGS_TABLE, REQUESTS_TABLE, type CompanyRequest } from "./data";
import { pseudonym } from "./match";

/** A consultant as the admin sees them: with their name. */
export type NamedConsultant = { id: string; name: string; label: string; expertise: string[]; city: string | null; years: number | null; day_rate_band: string | null };

export type AdminRequestRow = CompanyRequest & {
  company: Pick<CompanyProfile, "company_name" | "contact_name" | "contact_role" | "phone" | "industry" | "account_manager"> | null;
  email: string | null;
};

const named = (p: ConsultantProfile): NamedConsultant => ({
  id: p.account_id,
  name: p.full_name || "(no name)",
  label: pseudonym(p.account_id),
  expertise: p.expertise,
  city: p.city,
  years: p.years_experience,
  day_rate_band: p.day_rate_band,
});

/** Every request with its company, and the consultants they mention; null until the migration has run. */
export async function getAdminRequests({ supabase }: AdminSession): Promise<{
  rows: AdminRequestRow[];
  consultants: Record<string, NamedConsultant>;
  live: NamedConsultant[];
  /** The team's tag list; null until the 20261218 migration has run. */
  tags: string[] | null;
} | null> {
  const { data, error } = await supabase.from(REQUESTS_TABLE).select("*").order("created_at", { ascending: false }).limit(500);
  if (isMissingTable(error)) return null;
  if (error) throw error;
  const requests = (data ?? []) as CompanyRequest[];
  const companyIds = [...new Set(requests.map((r) => r.company_account_id))];
  const consultantIds = [
    ...new Set(requests.flatMap((r) => [...r.matches.map((m) => m.consultant_id), ...(r.recommended_consultant_id ? [r.recommended_consultant_id] : [])])),
  ];
  const [companies, accounts, mentioned, live, tags] = await Promise.all([
    companyIds.length ? supabase.from(ACCOUNT_TABLES.companies).select("*").in("account_id", companyIds) : { data: [] },
    companyIds.length ? supabase.from(ACCOUNT_TABLES.accounts).select("id, email").in("id", companyIds) : { data: [] },
    consultantIds.length ? supabase.from(ACCOUNT_TABLES.consultants).select("*").in("account_id", consultantIds) : { data: [] },
    liveConsultants(),
    supabase.from(REQUEST_TAGS_TABLE).select("name").order("name"),
  ]);
  const co = new Map(((companies.data ?? []) as CompanyProfile[]).map((c) => [c.account_id, c]));
  const email = new Map(((accounts.data ?? []) as { id: string; email: string }[]).map((a) => [a.id, a.email]));
  const consultants = Object.fromEntries(((mentioned.data ?? []) as ConsultantProfile[]).map((p) => [p.account_id, named(p)]));
  return {
    rows: requests.map((r) => {
      const c = co.get(r.company_account_id);
      return {
        ...r,
        email: email.get(r.company_account_id) ?? null,
        company: c
          ? { company_name: c.company_name, contact_name: c.contact_name, contact_role: c.contact_role, phone: c.phone, industry: c.industry, account_manager: c.account_manager }
          : null,
      };
    }),
    consultants,
    live: live.map(named).sort((a, b) => a.name.localeCompare(b.name)),
    tags: tags.error ? null : (tags.data ?? []).map((t) => t.name as string),
  };
}
