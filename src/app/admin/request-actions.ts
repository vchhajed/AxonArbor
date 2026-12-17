"use server";

import { after } from "next/server";
import { getAdminSession } from "@/lib/admin/auth";
import { ACCOUNT_TABLES, type CompanyProfile } from "@/lib/accounts/data";
import { requestNote, requestRecommended } from "@/lib/email/messages";
import { sendEmail, siteOrigin } from "@/lib/email/send";
import { REQUESTS_TABLE, suggest, type CompanyRequest, type RequestStatus } from "@/lib/requests/data";
import { neededExpertise } from "@/lib/requests/match";

type Result = { ok: true } | { ok: false; error: string };

const SESSION_EXPIRED = "Your session has expired. Please sign in again.";
const STATUSES: RequestStatus[] = ["new", "sourcing", "in_progress", "on_hold", "recommended", "meeting", "closed", "cancelled"];
const now = () => new Date().toISOString();
const clean = (value: string | null | undefined, max: number) => (value ?? "").trim().slice(0, max) || null;

/** Saves the account manager's handling of a request. A new recommendation or a new note is emailed to the company. */
export async function updateRequest(
  id: string,
  changes: { status: string; recommended: string | null; noteToCompany: string; adminNote: string },
): Promise<Result> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: SESSION_EXPIRED };
  const db = session.supabase;
  if (!STATUSES.includes(changes.status as RequestStatus)) return { ok: false, error: "Please choose a status." };
  const { data: current } = await db.from(REQUESTS_TABLE).select("*").eq("id", id).maybeSingle();
  if (!current) return { ok: false, error: "This request no longer exists. Please refresh." };
  const request = current as CompanyRequest;

  const recommended = changes.recommended || null;
  if (recommended) {
    const { data: profile } = await db.from(ACCOUNT_TABLES.consultants).select("profile_status").eq("account_id", recommended).maybeSingle();
    if (profile?.profile_status !== "live") return { ok: false, error: "That consultant’s profile isn’t live." };
  }
  // Recommending someone moves a request forward on its own, unless the status was changed too.
  let status = changes.status as RequestStatus;
  if (recommended && recommended !== request.recommended_consultant_id && status === request.status && ["new", "sourcing", "in_progress"].includes(status)) {
    status = "recommended";
  }

  const note = clean(changes.noteToCompany, 1000);
  const { error } = await db
    .from(REQUESTS_TABLE)
    .update({
      status,
      recommended_consultant_id: recommended,
      note_to_company: note,
      admin_note: clean(changes.adminNote, 2000),
      updated_at: now(),
    })
    .eq("id", id);
  if (error) return { ok: false, error: "Couldn’t save. Please try again." };

  // Richa, 10 Dec: what the company is told on its account page also goes to it by email. A new
  // recommendation sends Mail 4 (approved wording, no note); a changed note on its own sends the note.
  const newRecommendation = Boolean(recommended && recommended !== request.recommended_consultant_id);
  const newNote = Boolean(note && note !== request.note_to_company);
  if (newRecommendation || newNote) {
    const [{ data: company }, { data: account }] = await Promise.all([
      db.from(ACCOUNT_TABLES.companies).select("*").eq("account_id", request.company_account_id).maybeSingle(),
      db.from(ACCOUNT_TABLES.accounts).select("email").eq("id", request.company_account_id).maybeSingle(),
    ]);
    if (company && account?.email) {
      const contact = (company as CompanyProfile).contact_name;
      const url = `${await siteOrigin()}/account`;
      const email = newRecommendation ? requestRecommended(contact, request.topic, url) : requestNote(contact, request.topic, note as string, url);
      after(() => sendEmail({ to: account.email as string, ...email }));
    }
  }
  return { ok: true };
}

/** Works out the suggestions again, e.g. after new consultants have gone live. */
export async function refreshSuggestions(id: string): Promise<Result> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: SESSION_EXPIRED };
  const db = session.supabase;
  const { data } = await db.from(REQUESTS_TABLE).select("*").eq("id", id).maybeSingle();
  if (!data) return { ok: false, error: "This request no longer exists. Please refresh." };
  const r = data as CompanyRequest;
  const { data: company } = await db.from(ACCOUNT_TABLES.companies).select("industry").eq("account_id", r.company_account_id).maybeSingle();
  const matches = await suggest({ ...r, expertise: neededExpertise(r), industry: (company?.industry as string | null) ?? null });
  const status = r.status === "sourcing" && matches.length ? "new" : r.status === "new" && !matches.length ? "sourcing" : r.status;
  const { error } = await db.from(REQUESTS_TABLE).update({ matches, status, updated_at: now() }).eq("id", id);
  return error ? { ok: false, error: "Couldn’t update the suggestions." } : { ok: true };
}
