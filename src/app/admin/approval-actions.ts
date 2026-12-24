"use server";

import { after } from "next/server";
import { getAdminSession } from "@/lib/admin/auth";
import { ACCOUNT_TABLES } from "@/lib/accounts/data";
import { hashPassword, temporaryPassword } from "@/lib/accounts/password";
import { profileErrors, readProfile } from "@/lib/accounts/profile-input";
import type { FormState } from "@/app/account-actions";
import { addToRoster, ROSTER_TABLE } from "@/lib/admin/roster";
import { createPasswordToken } from "@/lib/accounts/session";
import { consultantSlug } from "@/lib/consultants/pages";
import { consultantPath } from "@/lib/consultants/slug";
import { companyWelcome, invitedWelcome, pageLive } from "@/lib/email/messages";
import { sendEmail, sendEmails, siteOrigin } from "@/lib/email/send";
import { DEFAULT_ACCOUNT_MANAGER, EMAIL_RE, emailDomain, isWorkEmail } from "@/lib/phase2/options";
import { FILES_BUCKET, MEDIA_BUCKET } from "@/lib/supabase/config";
import type { Attachment } from "@/lib/accounts/attachments";

type Result = { ok: true; password?: string } | { ok: false; error: string };

const SESSION_EXPIRED = "Your session has expired. Please sign in again.";
const STALE = "This has changed since the page loaded. Please refresh and try again.";
const now = () => new Date().toISOString();
const cleanNote = (note?: string) => (note ?? "").trim().slice(0, 1000) || null;

async function admin() {
  const session = await getAdminSession();
  return session ? { supabase: session.supabase, by: session.user.name } : null;
}

/** Approve or reject a company registration. */
export async function reviewCompany(accountId: string, decision: "approve" | "reject", note?: string): Promise<Result> {
  const a = await admin();
  if (!a) return { ok: false, error: SESSION_EXPIRED };
  const { data: updated, error } = await a.supabase
    .from(ACCOUNT_TABLES.accounts)
    .update({
      status: decision === "approve" ? "approved" : "rejected",
      reviewed_at: now(),
      reviewed_by: a.by,
      // On approval the note field holds the account manager's name.
      review_note: decision === "approve" ? null : cleanNote(note),
      updated_at: now(),
    })
    .eq("id", accountId)
    .eq("role", "company")
    .in("status", decision === "approve" ? ["pending", "rejected"] : ["pending"])
    .select("id");
  if (error) return { ok: false, error: "Couldn’t save the decision." };
  if (!updated?.length) return { ok: false, error: STALE };
  if (decision === "approve") {
    const manager = cleanNote(note)?.slice(0, 120) ?? DEFAULT_ACCOUNT_MANAGER;
    await a.supabase.from(ACCOUNT_TABLES.companies).update({ account_manager: manager, updated_at: now() }).eq("account_id", accountId);
    const [{ data: account }, { data: company }] = await Promise.all([
      a.supabase.from(ACCOUNT_TABLES.accounts).select("email").eq("id", accountId).single(),
      a.supabase.from(ACCOUNT_TABLES.companies).select("company_name, contact_name, account_manager").eq("account_id", accountId).single(),
    ]);
    if (account && company) {
      const signInUrl = `${await siteOrigin()}/sign-in`;
      after(() => sendEmail({ to: account.email, ...companyWelcome(company.contact_name, company.company_name, signInUrl, company.account_manager) }));
    }
  }
  return { ok: true };
}

/**
 * Decide on a consultant profile.
 * approve → live · changes → changes requested (note shown to the consultant) ·
 * remove → removed (also used to accept a removal request) · keep → back to live (declines a removal request).
 * Each decision applies only from the right status, and a profile can't go live without consent.
 */
export async function reviewProfile(accountId: string, decision: "approve" | "changes" | "remove" | "keep", note?: string): Promise<Result> {
  const a = await admin();
  if (!a) return { ok: false, error: SESSION_EXPIRED };
  const status = { approve: "live", changes: "changes_requested", remove: "removed", keep: "live" }[decision];
  if (decision === "changes" && !cleanNote(note)) return { ok: false, error: "Please say what needs changing." };
  const from = { approve: ["pending"], changes: ["pending"], remove: ["live", "removal_requested"], keep: ["removal_requested"] }[decision];
  let query = a.supabase
    .from(ACCOUNT_TABLES.consultants)
    .update({ profile_status: status, reviewed_at: now(), review_note: cleanNote(note), updated_at: now() })
    .eq("account_id", accountId)
    .in("profile_status", from);
  if (decision === "approve") query = query.eq("consent", true);
  const { data, error } = await query.select("account_id");
  if (error) return { ok: false, error: "Couldn’t save the decision." };
  if (!data?.length) return { ok: false, error: decision === "approve" ? "This profile has changed or has no consent to share. Please refresh and check." : STALE };
  // A consultant the team added (import or roster) hears about it when their page goes live, with a link to set a password.
  if (decision === "approve") after(async () => void (await sendPageLive(a.supabase, accountId)));
  return { ok: true };
}

type Db = NonNullable<Awaited<ReturnType<typeof admin>>>["supabase"];

/** Sends "your page is live" to a consultant who has never signed in. False when it doesn't apply or didn't send. */
async function sendPageLive(db: Db, accountId: string): Promise<boolean> {
  const [{ data: account }, { data: profile }] = await Promise.all([
    db.from(ACCOUNT_TABLES.accounts).select("email, password_hash, last_login_at").eq("id", accountId).eq("role", "consultant").single(),
    db.from(ACCOUNT_TABLES.consultants).select("full_name, profile_status").eq("account_id", accountId).single(),
  ]);
  if (!account || account.last_login_at || !profile || profile.profile_status !== "live") return false;
  const origin = await siteOrigin();
  const pageUrl = `${origin}${consultantPath(await consultantSlug(accountId, profile.full_name))}`;
  const link = `${origin}/set-password?token=${createPasswordToken(accountId, account.password_hash)}`;
  return sendEmails([{ to: account.email, ...pageLive(profile.full_name, pageUrl, link) }]);
}

/** Sends the "your page is live" email again, for a live consultant who hasn't signed in yet. */
export async function resendInvite(accountId: string): Promise<Result> {
  const a = await admin();
  if (!a) return { ok: false, error: SESSION_EXPIRED };
  return (await sendPageLive(a.supabase, accountId))
    ? { ok: true }
    : { ok: false, error: "Couldn’t send it: the consultant may have signed in already, the profile isn’t live, or emails are off." };
}

/** Sets a company's account manager; a blank name clears it. */
export async function setAccountManager(accountId: string, name?: string): Promise<Result> {
  const a = await admin();
  if (!a) return { ok: false, error: SESSION_EXPIRED };
  const { error } = await a.supabase
    .from(ACCOUNT_TABLES.companies)
    .update({ account_manager: (name ?? "").trim().slice(0, 120) || null, updated_at: now() })
    .eq("account_id", accountId);
  return error ? { ok: false, error: "Couldn’t save the account manager." } : { ok: true };
}

/** Axon Arbor's rating of a consultant, 1–5 in steps of 0.1; null clears it. */
export async function setConsultantRating(accountId: string, rating: number | null): Promise<Result> {
  const a = await admin();
  if (!a) return { ok: false, error: SESSION_EXPIRED };
  if (rating !== null && !(rating >= 1 && rating <= 5)) return { ok: false, error: "Please choose a rating from 1 to 5." };
  const { error } = await a.supabase
    .from(ACCOUNT_TABLES.consultants)
    .update({ rating: rating === null ? null : Math.round(rating * 10) / 10, updated_at: now() })
    .eq("account_id", accountId);
  if (error && ["PGRST204", "42703"].includes(error.code ?? "")) return { ok: false, error: "Ratings need the 20261211 database update first." };
  return error ? { ok: false, error: "Couldn’t save the rating." } : { ok: true };
}

/** Pause an approved account (it can't sign in) or restore a paused one. Never approves anything. */
export async function setAccountSuspended(accountId: string, suspended: boolean): Promise<Result> {
  const a = await admin();
  if (!a) return { ok: false, error: SESSION_EXPIRED };
  const { data, error } = await a.supabase
    .from(ACCOUNT_TABLES.accounts)
    .update({ status: suspended ? "suspended" : "approved", reviewed_at: now(), reviewed_by: a.by, updated_at: now() })
    .eq("id", accountId)
    .eq("status", suspended ? "approved" : "suspended")
    .select("id");
  if (error) return { ok: false, error: "Couldn’t update the account." };
  return data?.length ? { ok: true } : { ok: false, error: STALE };
}

/** Sets a new temporary password and returns it once, for the admin to pass on. */
export async function resetAccountPassword(accountId: string): Promise<Result> {
  const a = await admin();
  if (!a) return { ok: false, error: SESSION_EXPIRED };
  const password = temporaryPassword();
  const { error } = await a.supabase
    .from(ACCOUNT_TABLES.accounts)
    .update({ password_hash: await hashPassword(password), updated_at: now() })
    .eq("id", accountId);
  return error ? { ok: false, error: "Couldn’t reset the password." } : { ok: true, password };
}

/**
 * Adds a consultant or company by hand. The account starts approved (a company
 * added here needs no review; a consultant's profile is still a draft) and the
 * temporary password is returned once, for the admin to pass on.
 */
export async function addAccount(input: { role: "consultant" | "company"; name: string; email: string; companyName?: string }): Promise<Result> {
  const a = await admin();
  if (!a) return { ok: false, error: SESSION_EXPIRED };
  const email = input.email.trim().toLowerCase().slice(0, 200);
  const name = input.name.trim().slice(0, 120);
  const companyName = (input.companyName ?? "").trim().slice(0, 160);
  if (!name) return { ok: false, error: "Please enter a name." };
  if (!EMAIL_RE.test(email)) return { ok: false, error: "Please enter a valid email address." };
  if (input.role === "company") {
    if (!companyName) return { ok: false, error: "Please enter the company name." };
    if (!isWorkEmail(email)) return { ok: false, error: "Companies need a company email address, not Gmail, Yahoo, Outlook or similar." };
  }

  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  const { data, error } = await a.supabase
    .from(ACCOUNT_TABLES.accounts)
    .insert({ email, password_hash: passwordHash, role: input.role, status: "approved", reviewed_at: now(), reviewed_by: a.by })
    .select("id")
    .single();
  if (error?.code === "23505") return { ok: false, error: "An account with this email already exists." };
  if (error || !data) return { ok: false, error: "Couldn’t add the account." };

  const { error: profileError } =
    input.role === "consultant"
      ? await a.supabase.from(ACCOUNT_TABLES.consultants).insert({ account_id: data.id, full_name: name })
      : await a.supabase.from(ACCOUNT_TABLES.companies).insert({ account_id: data.id, company_name: companyName, contact_name: name, email_domain: emailDomain(email) });
  if (profileError) {
    await a.supabase.from(ACCOUNT_TABLES.accounts).delete().eq("id", data.id);
    return { ok: false, error: "Couldn’t add the account." };
  }
  if (input.role === "consultant") await addToRoster(a.supabase, { account_id: data.id, full_name: name, email });
  const link = `${await siteOrigin()}/set-password?token=${createPasswordToken(data.id, passwordHash)}`;
  after(() => sendEmail({ to: email, ...invitedWelcome(name, link) }));
  return { ok: true, password };
}

/** Permanently deletes an account, its profile (cascade) and any uploaded photos. */
export async function deleteAccount(accountId: string): Promise<Result> {
  const a = await admin();
  if (!a) return { ok: false, error: SESSION_EXPIRED };
  const folder = `consultants/${accountId}`;
  const bucket = a.supabase.storage.from(MEDIA_BUCKET);
  // Photos go first and any failure stops here, so a deletion never leaves public files behind unreported.
  const { data: files, error: listError } = await bucket.list(folder, { limit: 1000 });
  if (listError) return { ok: false, error: "Couldn’t check the account’s photos, so nothing was deleted." };
  if (files?.length) {
    const { error: removeError } = await bucket.remove(files.map((f) => `${folder}/${f.name}`));
    if (removeError) return { ok: false, error: "Couldn’t delete the account’s photos, so the account was kept." };
  }
  // CVs and certificates live in the private bucket; it may not exist yet if its migration hasn't run.
  const docBucket = a.supabase.storage.from(FILES_BUCKET);
  const { data: docs, error: docsError } = await docBucket.list(folder, { limit: 1000 });
  if (docsError && !/not found/i.test(docsError.message)) return { ok: false, error: "Couldn’t check the account’s files, so nothing was deleted." };
  if (docs?.length) {
    const { error: removeError } = await docBucket.remove(docs.map((f) => `${folder}/${f.name}`));
    if (removeError) return { ok: false, error: "Couldn’t delete the account’s files, so the account was kept." };
  }
  // Their network entry goes too, so a deleted consultant doesn't come back as "waiting for an email".
  await a.supabase.from(ROSTER_TABLE).delete().eq("account_id", accountId);
  const { error } = await a.supabase.from(ACCOUNT_TABLES.accounts).delete().eq("id", accountId);
  return error ? { ok: false, error: "Couldn’t delete the account." } : { ok: true };
}

/** A two-minute link to one of a consultant's files (or the link they pasted). */
export async function openConsultantAttachment(accountId: string, attachmentId: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const a = await admin();
  if (!a) return { ok: false, error: SESSION_EXPIRED };
  const { data } = await a.supabase.from(ACCOUNT_TABLES.consultants).select("*").eq("account_id", accountId).maybeSingle();
  const item = ((data?.attachments ?? []) as Attachment[]).find((x) => x.id === attachmentId);
  if (!item) return { ok: false, error: STALE };
  if (item.url) return { ok: true, url: item.url };
  const { data: signed, error } = await a.supabase.storage.from(FILES_BUCKET).createSignedUrl(item.path as string, 120);
  return error || !signed ? { ok: false, error: "Couldn’t open the file." } : { ok: true, url: signed.signedUrl };
}

/**
 * Admin edits a consultant's details (Richa, 18 Dec). Saves as is: the profile keeps its status and isn't sent back for review.
 * The email can be corrected too, e.g. before an imported consultant is published.
 */
export async function adminSaveConsultantProfile(accountId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const a = await admin();
  if (!a) return { error: SESSION_EXPIRED };
  const [{ data: account }, { data: current }] = await Promise.all([
    a.supabase.from(ACCOUNT_TABLES.accounts).select("email").eq("id", accountId).eq("role", "consultant").single(),
    a.supabase.from(ACCOUNT_TABLES.consultants).select("profile_status").eq("account_id", accountId).single(),
  ]);
  if (!account || !current) return { error: "This consultant no longer exists." };

  const profile = readProfile(form);
  const fieldErrors = profileErrors(profile, current.profile_status === "live", accountId, form);
  const email = String(form.get("account_email") ?? "").trim().toLowerCase().slice(0, 200);
  if (!EMAIL_RE.test(email)) fieldErrors.account_email = "Please enter a valid email address.";
  if (Object.keys(fieldErrors).length) return { error: "Please check the highlighted fields.", fieldErrors };

  if (email !== account.email) {
    const { error } = await a.supabase.from(ACCOUNT_TABLES.accounts).update({ email, updated_at: now() }).eq("id", accountId);
    if (error) return { error: error.code === "23505" ? "Another account already uses this email." : "Couldn’t save the email.", fieldErrors: { account_email: "Already in use." } };
    await a.supabase.from(ROSTER_TABLE).update({ email, updated_at: now() }).eq("account_id", accountId);
  }
  const { error } = await a.supabase.from(ACCOUNT_TABLES.consultants).update({ ...profile, updated_at: now() }).eq("account_id", accountId);
  if (error) return { error: "Couldn’t save the profile. Please try again." };
  return { error: null, ok: "Saved." };
}
