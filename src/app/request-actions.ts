"use server";

import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import type { FormState } from "@/app/account-actions";
import { getCompanyProfile, getCurrentAccount } from "@/lib/accounts/data";
import { newRequestAlert, requestPosted } from "@/lib/email/messages";
import { sendEmail, siteOrigin } from "@/lib/email/send";
import { readChoice, readList, readMulti } from "@/lib/phase2/choices";
import { DAY_RATE_BANDS, DELIVERY_MODES, PARTICIPANT_BANDS, SENIORITY } from "@/lib/phase2/options";
import { isMissingTable, REQUESTS_TABLE, suggest, type CompanyRequest } from "@/lib/requests/data";
import { isLimited, recordAttempt } from "@/lib/security/rate-limit";
import { createServiceClient } from "@/lib/supabase/admin";

const UNEXPECTED = "Sorry, something went wrong on our side. Please try again in a moment.";
const NOT_READY = "Requests aren’t switched on yet. Please try again later, or contact your account manager.";
const db = () => createServiceClient();
const now = () => new Date().toISOString();
const text = (form: FormData, key: string, max: number) => String(form.get(key) ?? "").trim().slice(0, max);
const nullable = (v: string) => v || null;

/** Who the team alerts go to: the same inbox as website enquiries. */
const teamInboxes = () =>
  (process.env.ENQUIRY_EMAIL_TO || "info@axonarbor.in")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

async function company() {
  const account = await getCurrentAccount();
  if (!account || account.role !== "company") return null;
  const profile = await getCompanyProfile(account.id);
  return profile ? { account, profile } : null;
}

function keepValues(form: FormData, result: FormState): FormState {
  if (result.ok) return result; // a posted request clears the form
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === "string" && !key.startsWith("$")) values[key] = value;
  return { ...result, values };
}

/** A company describes its need; the platform suggests up to three consultants straight away. */
export async function postRequest(prev: FormState, form: FormData): Promise<FormState> {
  try {
    return keepValues(form, await postRequestInner(form));
  } catch (error) {
    unstable_rethrow(error);
    console.error("[requests]", error);
    return keepValues(form, { error: UNEXPECTED });
  }
}

async function postRequestInner(form: FormData): Promise<FormState> {
  const me = await company();
  if (!me) return { error: "Please sign in again." };
  const areas = readList(form, "expertise", 80, 10);
  const r = {
    expertise: areas[0] ?? "",
    topic: text(form, "topic", 160),
    details: nullable(text(form, "details", 1500)),
    delivery_mode: nullable(text(form, "delivery_mode", 20)),
    city: nullable(readChoice(form, "where", 80)), // "where": the company details form on the same page already has a "city" field
    preferred_dates: nullable(text(form, "preferred_dates", 120)),
    participants: nullable(text(form, "participants", 40)),
    seniority: nullable(readMulti(form, "seniority", SENIORITY, 200)),
    language: nullable(readChoice(form, "language", 60)),
    budget_band: nullable(text(form, "budget_band", 60)),
  };
  const e: Record<string, string> = {};
  if (!areas.length) e.expertise = "Please choose the expertise you need.";
  if (!r.topic) e.topic = "Please give the training a short title.";
  if (r.delivery_mode && !DELIVERY_MODES.includes(r.delivery_mode as never)) e.delivery_mode = "Please choose from the list.";
  if ((r.delivery_mode === "In person" || r.delivery_mode === "Both") && !r.city) e.where = "Please choose the city, as the session is in person.";
  if (r.participants && !PARTICIPANT_BANDS.includes(r.participants)) e.participants = "Please choose from the list.";
  if (r.budget_band && !DAY_RATE_BANDS.includes(r.budget_band)) e.budget_band = "Please choose from the list.";
  if (form.get("language") === "Other" && !r.language) e.language = "Please type the language.";
  if (Object.keys(e).length) return { error: "Please check the highlighted fields.", fieldErrors: e };

  const limits = [{ key: `request:${me.account.id}`, max: 10, windowMinutes: 24 * 60 }];
  if (await isLimited(limits)) return { error: "You’ve posted a lot of requests today. Please contact your account manager." };

  const matches = await suggest({ ...r, expertise: areas, industry: me.profile.industry });
  const row = { ...r, company_account_id: me.account.id, matches, status: matches.length ? "new" : "sourcing" };
  let { error } = await db().from(REQUESTS_TABLE).insert({ ...row, expertise_list: areas });
  // Until the expertise_list migration has run, keep the first area only.
  if (error && ["PGRST204", "42703"].includes(error.code ?? "")) ({ error } = await db().from(REQUESTS_TABLE).insert(row));
  if (isMissingTable(error)) return { error: NOT_READY };
  if (error) throw error;
  await recordAttempt(limits.map((l) => l.key));

  const origin = await siteOrigin();
  after(async () => {
    await sendEmail({ to: me.account.email, ...requestPosted(me.profile.contact_name, r.topic, matches.length, `${origin}/account`) });
    for (const to of teamInboxes()) await sendEmail({ to, ...newRequestAlert(me.profile.company_name, r.topic, matches.length, `${origin}/admin/requests`) });
  });
  refresh();
  return {
    error: null,
    ok: matches.length
      ? "Request posted. Your suggested consultants are below; your account manager will call you to recommend one."
      : "Request posted. Nobody in our network is an exact fit yet, so Axon Arbor will find the right person and be in touch.",
  };
}

type Simple = { ok: true } | { ok: false; error: string };

async function ownRequest(id: string) {
  const me = await company();
  if (!me) return null;
  const { data } = await db().from(REQUESTS_TABLE).select("*").eq("id", id).eq("company_account_id", me.account.id).maybeSingle();
  return data as CompanyRequest | null;
}

/** "I'd like to know more about this one": tells the account manager which suggestions the company likes. */
export async function toggleInterest(requestId: string, consultantId: string): Promise<Simple> {
  try {
    const request = await ownRequest(requestId);
    if (!request || !request.matches.some((m) => m.consultant_id === consultantId)) return { ok: false, error: "Please refresh the page." };
    const has = request.interested_consultant_ids.includes(consultantId);
    const next = has ? request.interested_consultant_ids.filter((id) => id !== consultantId) : [...request.interested_consultant_ids, consultantId];
    const { error } = await db().from(REQUESTS_TABLE).update({ interested_consultant_ids: next, updated_at: now() }).eq("id", requestId);
    if (error) return { ok: false, error: UNEXPECTED };
    refresh();
    return { ok: true };
  } catch (error) {
    console.error("[requests]", error);
    return { ok: false, error: UNEXPECTED };
  }
}

export async function cancelRequest(requestId: string): Promise<Simple> {
  try {
    const request = await ownRequest(requestId);
    if (!request) return { ok: false, error: "Please refresh the page." };
    if (request.status === "closed" || request.status === "cancelled") return { ok: true };
    const { error } = await db().from(REQUESTS_TABLE).update({ status: "cancelled", updated_at: now() }).eq("id", requestId);
    if (error) return { ok: false, error: UNEXPECTED };
    refresh();
    return { ok: true };
  } catch (error) {
    console.error("[requests]", error);
    return { ok: false, error: UNEXPECTED };
  }
}
