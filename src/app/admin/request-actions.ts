"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { getAdminSession } from "@/lib/admin/auth";
import type { FormState } from "@/app/account-actions";
import { ACCOUNT_TABLES, type CompanyProfile } from "@/lib/accounts/data";
import { hashPassword, temporaryPassword } from "@/lib/accounts/password";
import { createPasswordToken } from "@/lib/accounts/session";
import { invitedWelcome, requestNote, requestPosted, requestRecommended } from "@/lib/email/messages";
import { sendEmail, siteOrigin } from "@/lib/email/send";
import { REQUEST_TAGS_TABLE, REQUESTS_TABLE, suggest, type CompanyRequest, type RequestStatus } from "@/lib/requests/data";
import { DEFAULT_ACCOUNT_MANAGER, EMAIL_RE, emailDomain } from "@/lib/phase2/options";
import { phoneError } from "@/lib/phase2/phone";
import { readRequestForm } from "@/lib/requests/form";
import { neededExpertise } from "@/lib/requests/match";

type Result = { ok: true } | { ok: false; error: string };

const SESSION_EXPIRED = "Your session has expired. Please sign in again.";
const STATUSES: RequestStatus[] = ["new", "sourcing", "in_progress", "on_hold", "recommended", "meeting", "done", "closed", "cancelled"];
const MISSING_COLUMN = ["PGRST204", "42703", "23514", "PGRST205", "42P01"];
const NEEDS_UPDATE = "“Done” and tags need the 20261218 database update first.";
const MAX_TAGS = 10;
const now = () => new Date().toISOString();
const clean = (value: string | null | undefined, max: number) => (value ?? "").trim().slice(0, max) || null;

/** Saves the account manager's handling of a request. A new recommendation or a new note is emailed to the company. */
export async function updateRequest(
  id: string,
  changes: { status: string; recommended: string | null; noteToCompany: string; adminNote: string; tags?: string[] },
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
  const tags = changes.tags ? cleanTags(changes.tags) : undefined;
  if (tags?.length) {
    // A tag typed here joins the team's list, so it can be picked on other requests.
    const { error: tagError } = await db.from(REQUEST_TAGS_TABLE).upsert(tags.map((name) => ({ name })), { onConflict: "name", ignoreDuplicates: true });
    if (tagError) return { ok: false, error: MISSING_COLUMN.includes(tagError.code ?? "") ? NEEDS_UPDATE : "Couldn’t save the tags." };
  }
  const { error } = await db
    .from(REQUESTS_TABLE)
    .update({
      status,
      recommended_consultant_id: recommended,
      note_to_company: note,
      admin_note: clean(changes.adminNote, 2000),
      ...(tags && { tags }),
      updated_at: now(),
    })
    .eq("id", id);
  if (error) return { ok: false, error: MISSING_COLUMN.includes(error.code ?? "") ? NEEDS_UPDATE : "Couldn’t save. Please try again." };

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

const cleanTags = (tags: string[]) => [...new Set(tags.map((t) => t.trim().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean))].slice(0, MAX_TAGS);

/** Removes a tag from the team's list and from every request that has it. */
export async function deleteRequestTag(name: string): Promise<Result> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: SESSION_EXPIRED };
  const db = session.supabase;
  const { data: tagged, error } = await db.from(REQUESTS_TABLE).select("id, tags").contains("tags", [name]);
  if (error) return { ok: false, error: MISSING_COLUMN.includes(error.code ?? "") ? NEEDS_UPDATE : "Couldn’t remove the tag." };
  for (const r of (tagged ?? []) as { id: string; tags: string[] }[]) {
    await db.from(REQUESTS_TABLE).update({ tags: r.tags.filter((t) => t !== name) }).eq("id", r.id);
  }
  const { error: deleteError } = await db.from(REQUEST_TAGS_TABLE).delete().eq("name", name);
  return deleteError ? { ok: false, error: "Couldn’t remove the tag." } : { ok: true };
}

/**
 * The team adds a request that came offline, e.g. by phone (Richa, 18 Dec: use the board like a CRM).
 * For an existing company, or a new one created here (approved, not emailed). Suggestions are found
 * as for a company's own request; nobody is emailed.
 */
export async function addRequestByAdmin(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await getAdminSession();
  if (!session) return { error: SESSION_EXPIRED };
  const db = session.supabase;
  const { request: r, areas, fieldErrors } = readRequestForm(form);
  const e: Record<string, string> = { ...fieldErrors };
  const companyId = String(form.get("company_id") ?? "");
  const newCompany = {
    company_name: String(form.get("new_company_name") ?? "").trim().slice(0, 160),
    contact_name: String(form.get("new_contact_name") ?? "").trim().slice(0, 120),
    email: String(form.get("new_contact_email") ?? "").trim().toLowerCase().slice(0, 200),
    phone: String(form.get("new_contact_phone") ?? "").trim().slice(0, 30),
  };
  if (!companyId) e.company_id = "Please choose the company, or add a new one.";
  if (companyId === "new") {
    if (!newCompany.company_name) e.new_company_name = "Please enter the company name.";
    if (!newCompany.contact_name) e.new_contact_name = "Please enter the contact’s name.";
    if (!EMAIL_RE.test(newCompany.email)) e.new_contact_email = "Please enter a valid email address.";
    // The phone box always posts the country code, so only a number typed after it counts.
    if (!/\d\s+\d/.test(newCompany.phone)) newCompany.phone = "";
    const badPhone = newCompany.phone ? phoneError(newCompany.phone) : null;
    if (badPhone) e.new_contact_phone = badPhone;
  }
  if (Object.keys(e).length) return { error: "Please check the highlighted fields.", fieldErrors: e, values: formValues(form) };

  let accountId = companyId;
  let industry: string | null = null;
  let contact = { name: newCompany.contact_name, email: newCompany.email };
  let invite: string | null = null;
  if (companyId === "new") {
    const { data: account, error } = await db
      .from(ACCOUNT_TABLES.accounts)
      .insert({ email: newCompany.email, password_hash: await hashPassword(temporaryPassword()), role: "company", status: "approved", reviewed_at: now(), reviewed_by: session.user.name })
      .select("id")
      .single();
    if (error?.code === "23505") return { error: "An account with this email already exists: choose that company from the list.", fieldErrors: { new_contact_email: "Already has an account." }, values: formValues(form) };
    if (error || !account) return { error: "Couldn’t add the company.", values: formValues(form) };
    const { error: profileError } = await db.from(ACCOUNT_TABLES.companies).insert({
      account_id: account.id,
      company_name: newCompany.company_name,
      contact_name: newCompany.contact_name,
      phone: newCompany.phone || null,
      email_domain: emailDomain(newCompany.email),
      account_manager: DEFAULT_ACCOUNT_MANAGER,
    });
    if (profileError) {
      await db.from(ACCOUNT_TABLES.accounts).delete().eq("id", account.id);
      return { error: "Couldn’t add the company.", values: formValues(form) };
    }
    accountId = account.id;
    // Read back the stored password hash, so the set-password link matches it.
    const { data: created } = await db.from(ACCOUNT_TABLES.accounts).select("password_hash").eq("id", account.id).single();
    if (created) invite = createPasswordToken(account.id, created.password_hash);
  } else {
    const [{ data: profile }, { data: account }] = await Promise.all([
      db.from(ACCOUNT_TABLES.companies).select("industry, contact_name").eq("account_id", companyId).maybeSingle(),
      db.from(ACCOUNT_TABLES.accounts).select("email").eq("id", companyId).maybeSingle(),
    ]);
    if (!profile || !account) return { error: "That company no longer exists. Please refresh.", values: formValues(form) };
    industry = (profile as Pick<CompanyProfile, "industry">).industry;
    contact = { name: (profile as Pick<CompanyProfile, "contact_name">).contact_name, email: account.email };
  }

  const matches = await suggest({ ...r, expertise: areas, industry });
  const { error } = await db
    .from(REQUESTS_TABLE)
    .insert({ ...r, expertise_list: areas, company_account_id: accountId, matches, status: matches.length ? "new" : "sourcing", admin_note: "Added by the Axon Arbor team." });
  if (error) return { error: "Couldn’t save the request. Please try again.", values: formValues(form) };

  // Unless the team untick it, the company hears about it as if it had posted the request itself (plus a welcome if new).
  const emailed = form.get("email_company") === "on";
  if (emailed) {
    const origin = await siteOrigin();
    after(async () => {
      if (invite) await sendEmail({ to: contact.email, ...invitedWelcome(contact.name, `${origin}/set-password?token=${invite}`) });
      await sendEmail({ to: contact.email, ...requestPosted(contact.name, r.topic, matches.length, `${origin}/account`) });
    });
  }
  refresh();
  const found = matches.length ? `Request added with ${matches.length} suggestion${matches.length === 1 ? "" : "s"}.` : "Request added. Nobody matched yet: it’s under Needs sourcing.";
  return { error: null, ok: `${found}${emailed ? ` ${contact.email} has been emailed.` : " Nobody was emailed."}` };
}

const formValues = (form: FormData) =>
  Object.fromEntries([...form.entries()].filter(([key, v]) => typeof v === "string" && !key.startsWith("$")) as [string, string][]);
