"use server";

import { getAdminSession } from "@/lib/admin/auth";
import { ACCOUNT_TABLES } from "@/lib/accounts/data";
import { hashPassword, temporaryPassword } from "@/lib/accounts/password";
import { addToRoster, ROSTER_TABLE, type RosterTrainer } from "@/lib/admin/roster";
import { photoSlug } from "@/lib/consultants/slug";
import { getContent } from "@/lib/content";
import { rowProblem, splitServices, type ImportRow } from "@/lib/phase2/import";
import { EMAIL_RE, MAX_EXPERTISE } from "@/lib/phase2/options";
import { normaliseUrl } from "@/lib/phase2/validate";

export type ImportResult = { row: number; name: string; email: string; created: boolean; reason?: string };

const MAX_ROWS = 25;
const nullable = (value: string) => value || null;

/**
 * Creates consultant accounts with profiles waiting for review. Called in small batches so each request stays short.
 * Nobody is emailed now: the consultant hears from us when their profile is approved (see reviewProfile).
 */
export async function importConsultants(rows: ImportRow[]): Promise<{ ok: true; results: ImportResult[] } | { ok: false; error: string }> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: "Your session has expired. Please sign in again." };
  if (rows.length > MAX_ROWS) return { ok: false, error: "Too many rows in one batch." };
  const db = session.supabase;
  const results: ImportResult[] = [];

  for (const r of rows) {
    const email = r.email.trim().toLowerCase();
    const result: ImportResult = { row: r.row, name: r.full_name, email, created: false };
    results.push(result);

    const problem = rowProblem(r);
    if (problem) {
      result.reason = problem;
      continue;
    }
    const passwordHash = await hashPassword(temporaryPassword());
    const { data, error } = await db
      .from(ACCOUNT_TABLES.accounts)
      .insert({ email, password_hash: passwordHash, role: "consultant", status: "approved", reviewed_by: session.user.name })
      .select("id")
      .single();
    if (error || !data) {
      result.reason = error?.code === "23505" ? "Already has an account" : "Couldn’t create the account";
      continue;
    }
    const { error: profileError } = await db.from(ACCOUNT_TABLES.consultants).insert({
      account_id: data.id,
      full_name: r.full_name.slice(0, 120),
      phone: nullable(r.phone),
      city: nullable(r.city),
      expertise: [...new Set([r.expertise_1, r.expertise_2, ...splitServices(r.expertise_3)].filter(Boolean))],
      years_experience: r.years_experience === "" ? null : Number(r.years_experience),
      industries: nullable(r.industries.slice(0, 300)),
      delivery_mode: nullable(r.delivery_mode),
      languages: nullable(r.languages.slice(0, 200)),
      bio: nullable(r.bio),
      linkedin_url: r.linkedin_url ? normaliseUrl(r.linkedin_url) : null,
      certifications: nullable(r.certifications.slice(0, 300)),
      notable_clients: nullable(r.notable_clients.slice(0, 300)),
      day_rate_band: nullable(r.day_rate_band),
      availability: nullable(r.availability.slice(0, 120)),
      consent: r.consent.toLowerCase() === "yes",
      services_of_interest: splitServices(r.services),
      profile_status: "pending",
      submitted_at: new Date().toISOString(),
    });
    if (profileError) {
      await db.from(ACCOUNT_TABLES.accounts).delete().eq("id", data.id);
      result.reason = "Couldn’t save the profile";
      continue;
    }

    // Link the network entry with this email, or add one, so they show as added by the team.
    const { data: linked } = await db.from(ROSTER_TABLE).update({ account_id: data.id }).eq("email", email).is("account_id", null).select("id");
    if (!linked?.length) await addToRoster(db, { account_id: data.id, full_name: r.full_name.slice(0, 120), email, city: nullable(r.city) });

    result.created = true;
  }
  return { ok: true, results };
}

/**
 * Adds the email an imported consultant came without, and creates their account
 * straight away (waiting for review; nobody is emailed until it's published).
 */
export async function setRosterEmail(rosterId: string, rawEmail: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: "Your session has expired. Please sign in again." };
  const email = rawEmail.trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) return { ok: false, error: "Please enter a valid email address." };
  const { data, error } = await session.supabase
    .from(ROSTER_TABLE)
    .update({ email, updated_at: new Date().toISOString() })
    .eq("id", rosterId)
    .is("account_id", null)
    .select("id");
  if (error) return { ok: false, error: "Couldn’t save the email." };
  if (!data?.length) return { ok: false, error: "This consultant already has an account. Please refresh." };
  const created = await convertRoster([rosterId]);
  if (!created.ok) return created;
  const result = created.results[0];
  return result?.created ? { ok: true } : { ok: false, error: `Email saved, but the account wasn’t created: ${result?.reason ?? "please try again"}.` };
}

/** Removes an imported consultant who has no account yet. Their About page entry is edited separately. */
export async function deleteRosterEntry(rosterId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: "Your session has expired. Please sign in again." };
  const { data, error } = await session.supabase.from(ROSTER_TABLE).delete().eq("id", rosterId).is("account_id", null).select("id");
  if (error) return { ok: false, error: "Couldn’t delete it." };
  return data?.length ? { ok: true } : { ok: false, error: "This consultant has an account now: delete the account instead." };
}

export type ConvertResult = { name: string; created: boolean; reason?: string };

/**
 * Turns imported network entries into consultant accounts (Richa, 18 Dec:
 * trainers and consultants are the same). Each gets an approved account and a
 * consented profile waiting for review, filled from the network entry and the
 * About page. Nobody is emailed until their profile is approved.
 */
export async function convertRoster(rosterIds: string[]): Promise<{ ok: true; results: ConvertResult[] } | { ok: false; error: string }> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: "Your session has expired. Please sign in again." };
  if (rosterIds.length > MAX_ROWS) return { ok: false, error: "Too many at once." };
  const db = session.supabase;
  const [{ data: entries, error }, about] = await Promise.all([
    db.from(ROSTER_TABLE).select("*").in("id", rosterIds).is("account_id", null),
    getContent("about"),
  ]);
  if (error) return { ok: false, error: "Couldn’t load the consultants." };
  const results: ConvertResult[] = [];

  for (const t of (entries ?? []) as RosterTrainer[]) {
    const result: ConvertResult = { name: t.full_name, created: false };
    results.push(result);
    const email = (t.email ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      result.reason = "Email needed";
      continue;
    }
    const { data, error: accountError } = await db
      .from(ACCOUNT_TABLES.accounts)
      .insert({ email, password_hash: await hashPassword(temporaryPassword()), role: "consultant", status: "approved", reviewed_by: session.user.name })
      .select("id")
      .single();
    if (accountError || !data) {
      result.reason = accountError?.code === "23505" ? "Already has an account with this email" : "Couldn’t create the account";
      continue;
    }
    const listed = about.facilitators.people.find((p) => photoSlug(p.image?.src) === (photoSlug(t.photo_path) ?? t.slug));
    const years = Number.parseInt(t.years_experience ?? "", 10);
    const { error: profileError } = await db.from(ACCOUNT_TABLES.consultants).insert({
      account_id: data.id,
      full_name: t.full_name.slice(0, 120),
      phone: t.phone?.slice(0, 40) || null,
      city: t.city?.slice(0, 80) || null,
      expertise: t.specialities.map((s) => s.slice(0, 80)).slice(0, MAX_EXPERTISE),
      years_experience: Number.isInteger(years) && years >= 0 && years <= 60 ? years : null,
      bio: listed?.bio?.slice(0, 600) || null,
      linkedin_url: t.linkedin_url ? normaliseUrl(t.linkedin_url) : null,
      certifications: [t.certifications, t.qualifications].filter(Boolean).join("; ").slice(0, 300) || null,
      notable_clients: t.key_clients?.slice(0, 300) || null,
      availability: t.availability?.slice(0, 120) || null,
      photo_url: t.photo_path,
      // Richa shared the network for the website, so they count as consented (18 Dec).
      consent: true,
      profile_status: "pending",
      submitted_at: new Date().toISOString(),
    });
    if (profileError) {
      await db.from(ACCOUNT_TABLES.accounts).delete().eq("id", data.id);
      result.reason = "Couldn’t save the profile";
      continue;
    }
    await db.from(ROSTER_TABLE).update({ account_id: data.id, updated_at: new Date().toISOString() }).eq("id", t.id);
    result.created = true;
  }
  return { ok: true, results };
}
