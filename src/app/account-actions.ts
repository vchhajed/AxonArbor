"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import {
  ATTACHMENT_KINDS,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  isAttachmentKind,
  type Attachment,
  type AttachmentKind,
} from "@/lib/accounts/attachments";
import { ACCOUNT_TABLES, getCurrentAccount, getConsultantProfile } from "@/lib/accounts/data";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/accounts/password";
import {
  ACCOUNT_COOKIE,
  accountCookieOptions,
  createAccountToken,
  createConfirmToken,
  createPasswordToken,
  passwordVersion,
  readConfirmToken,
  readPasswordToken,
  RESET_LINK_MAX_AGE,
  type AccountRole,
} from "@/lib/accounts/session";
import { SESSION_COOKIE as ADMIN_COOKIE } from "@/lib/admin/session";
import { companyRequestReceived, consultantWelcome, passwordReset } from "@/lib/email/messages";
import { emailsEnabled, sendEmail, siteOrigin } from "@/lib/email/send";
import { readChoice, readMulti } from "@/lib/phase2/choices";
import { DAY_RATE_BANDS, DELIVERY_MODES, EMAIL_RE, emailDomain, EMPLOYEE_BANDS, INDUSTRIES, isWorkEmail, LANGUAGES } from "@/lib/phase2/options";
import { isLinkedIn, isPhone, normaliseUrl } from "@/lib/phase2/validate";
import { clearAttempts, clientIp, isLimited, recordAttempt } from "@/lib/security/rate-limit";
import { createServiceClient } from "@/lib/supabase/admin";
import { FILES_BUCKET, MEDIA_BUCKET, SUPABASE_URL } from "@/lib/supabase/config";

export type FormState = { error: string | null; fieldErrors?: Record<string, string>; ok?: string; values?: Record<string, string> };

const SECRET_FIELDS = new Set(["password", "current_password", "new_password", "website_url", "intent", "token"]);

const UNEXPECTED = "Sorry, something went wrong on our side. Please try again in a moment.";

/** Runs an action, turning unexpected failures (e.g. the database being unreachable) into a friendly message. */
async function safely(run: () => Promise<FormState>): Promise<FormState> {
  try {
    return await run();
  } catch (error) {
    unstable_rethrow(error); // let redirect() through
    console.error("[account]", error);
    return { error: UNEXPECTED };
  }
}

/** Sends typed values back with the result, so React's post-submit form reset doesn't wipe them. */
function keep(form: FormData, result: FormState): FormState {
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string" && !SECRET_FIELDS.has(key) && !key.startsWith("$")) values[key] = value;
  }
  return { ...result, values };
}

const db = () => createServiceClient();
const text = (form: FormData, key: string, max = 300) => String(form.get(key) ?? "").trim().slice(0, max);
const nullable = (value: string) => (value ? value : null);
const slowDown = () => new Promise((resolve) => setTimeout(resolve, 700));
const now = () => new Date().toISOString();

const SIGN_IN_LIMITS = (email: string, ip: string) => [
  { key: `signin-email:${email}`, max: 8, windowMinutes: 15 },
  { key: `signin-ip:${ip}`, max: 30, windowMinutes: 15 },
];
const SIGN_UP_LIMIT = (ip: string) => [{ key: `signup-ip:${ip}`, max: 10, windowMinutes: 60 }];
const TOO_MANY = "Too many attempts. Please wait 15 minutes and try again.";
const UNIQUE_VIOLATION = "23505";
const DUPLICATE = "An account with this email already exists. Try signing in.";

/** Signs a company or consultant in. Admin and account sessions are exclusive, so this ends any admin session. */
async function startSession(id: string, role: AccountRole, passwordHash: string) {
  const jar = await cookies();
  jar.set(ACCOUNT_COOKIE, createAccountToken(id, role, passwordHash), accountCookieOptions);
  jar.delete({ name: ADMIN_COOKIE, path: "/admin" });
}

async function emailTaken(email: string) {
  const { data } = await db().from(ACCOUNT_TABLES.accounts).select("id").eq("email", email).maybeSingle();
  return Boolean(data);
}

/**
 * Creates the account row and its profile row together. If the profile can't
 * be saved, the account is removed again so nobody is left half-registered.
 */
async function createAccount(
  email: string,
  passwordHash: string,
  role: AccountRole,
  status: "approved" | "pending",
  profile: Record<string, unknown>,
): Promise<{ id: string } | { error: string }> {
  const { data, error } = await db().from(ACCOUNT_TABLES.accounts).insert({ email, password_hash: passwordHash, role, status }).select("id").single();
  if (error?.code === UNIQUE_VIOLATION) return { error: DUPLICATE };
  if (error || !data) return { error: "Sorry, we couldn’t create your account. Please try again." };
  const table = role === "consultant" ? ACCOUNT_TABLES.consultants : ACCOUNT_TABLES.companies;
  const { error: profileError } = await db().from(table).insert({ account_id: data.id, ...profile });
  if (profileError) {
    await db().from(ACCOUNT_TABLES.accounts).delete().eq("id", data.id);
    return { error: "Sorry, we couldn’t create your account. Please try again." };
  }
  return { id: data.id };
}

/* ---------- sign up ---------- */

export async function signUpConsultant(prev: FormState, form: FormData): Promise<FormState> {
  return keep(form, await safely(() => signUpConsultantInner(prev, form)));
}

async function signUpConsultantInner(_prev: FormState, form: FormData): Promise<FormState> {
  if (text(form, "website_url")) return { error: null }; // honeypot
  const fullName = text(form, "full_name", 120);
  const email = text(form, "email", 200).toLowerCase();
  const password = String(form.get("password") ?? "");
  const fieldErrors: Record<string, string> = {};
  if (!fullName) fieldErrors.full_name = "Please enter your full name.";
  if (!EMAIL_RE.test(email)) fieldErrors.email = "Please enter a valid email address.";
  const pw = passwordProblem(password);
  if (pw) fieldErrors.password = pw;
  if (form.get("terms") !== "on") fieldErrors.terms = "Please agree to continue.";
  if (Object.keys(fieldErrors).length) return { error: "Please check the highlighted fields.", fieldErrors };

  const ip = await clientIp();
  if (await isLimited(SIGN_UP_LIMIT(ip))) return { error: TOO_MANY };
  if (await emailTaken(email)) {
    await recordAttempt([`signup-ip:${ip}`]);
    return { error: DUPLICATE };
  }

  const passwordHash = await hashPassword(password);
  // Consultants can use their account straight away; their profile goes live only after admin approval.
  const created = await createAccount(email, passwordHash, "consultant", "approved", { full_name: fullName });
  if ("error" in created) return { error: created.error };
  await recordAttempt([`signup-ip:${ip}`]);
  await startSession(created.id, "consultant", passwordHash);
  const accountUrl = `${await siteOrigin()}/account`;
  after(() => sendEmail({ to: email, ...consultantWelcome(fullName, accountUrl) }));
  redirect("/account");
}

export async function signUpCompany(prev: FormState, form: FormData): Promise<FormState> {
  return keep(form, await safely(() => signUpCompanyInner(prev, form)));
}

async function signUpCompanyInner(_prev: FormState, form: FormData): Promise<FormState> {
  if (text(form, "website_url")) return { error: null }; // honeypot
  const values = {
    company_name: text(form, "company_name", 160),
    website: text(form, "website", 300),
    industry: readChoice(form, "industry", 120),
    city: readChoice(form, "city", 80),
    employee_count: text(form, "employee_count", 40),
    contact_name: text(form, "contact_name", 120),
    contact_role: text(form, "contact_role", 120),
    phone: text(form, "phone", 30),
  };
  const email = text(form, "email", 200).toLowerCase();
  const password = String(form.get("password") ?? "");
  const website = values.website ? normaliseUrl(values.website) : null;
  const fieldErrors: Record<string, string> = {};
  if (!values.company_name) fieldErrors.company_name = "Please enter your company name.";
  if (!values.contact_name) fieldErrors.contact_name = "Please enter your name.";
  if (!EMAIL_RE.test(email)) fieldErrors.email = "Please enter a valid email address.";
  else if (!isWorkEmail(email)) fieldErrors.email = "Please use your company email address (not Gmail, Yahoo, Outlook or similar).";
  if (values.website && !website) fieldErrors.website = "Please enter a web address, e.g. yourcompany.com";
  if (values.phone && !isPhone(values.phone)) fieldErrors.phone = "Please enter a valid phone number.";
  if (values.employee_count && !EMPLOYEE_BANDS.includes(values.employee_count as never)) fieldErrors.employee_count = "Please choose from the list.";
  if (form.get("city") === "Other" && !values.city) fieldErrors.city = "Please type your city.";
  const pw = passwordProblem(password);
  if (pw) fieldErrors.password = pw;
  if (form.get("terms") !== "on") fieldErrors.terms = "Please agree to continue.";
  if (Object.keys(fieldErrors).length) return { error: "Please check the highlighted fields.", fieldErrors };

  const ip = await clientIp();
  if (await isLimited(SIGN_UP_LIMIT(ip))) return { error: TOO_MANY };
  if (await emailTaken(email)) {
    await recordAttempt([`signup-ip:${ip}`]);
    return { error: DUPLICATE };
  }

  const passwordHash = await hashPassword(password);
  const created = await createAccount(email, passwordHash, "company", "pending", {
    email_domain: emailDomain(email),
    company_name: values.company_name,
    contact_name: values.contact_name,
    website,
    industry: nullable(values.industry),
    city: nullable(values.city),
    employee_count: nullable(values.employee_count),
    contact_role: nullable(values.contact_role),
    phone: nullable(values.phone),
  });
  if ("error" in created) return { error: created.error };
  await recordAttempt([`signup-ip:${ip}`]);
  const confirmUrl = `${await siteOrigin()}/confirm-email?token=${createConfirmToken(created.id)}`;
  after(() => sendEmail({ to: email, ...companyRequestReceived(values.contact_name, confirmUrl) }));
  // No session yet: a company can only log in once Axon Arbor has approved it.
  redirect("/join/company/thanks");
}

/* ---------- sign in / out ---------- */

export async function signInAccount(prev: FormState, form: FormData): Promise<FormState> {
  return keep(form, await safely(() => signInAccountInner(prev, form)));
}

async function signInAccountInner(_prev: FormState, form: FormData): Promise<FormState> {
  const email = text(form, "email", 200).toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Please enter your email and password." };
  if (password.length > 200) return { error: "That email and password don’t match. Please try again." };

  const ip = await clientIp();
  const limits = SIGN_IN_LIMITS(email, ip);
  if (await isLimited(limits)) return { error: TOO_MANY };

  const { data } = await db()
    .from(ACCOUNT_TABLES.accounts)
    .select("id, role, status, password_hash")
    .eq("email", email)
    .maybeSingle();
  if (!data) await hashPassword(password); // same work as a real check, so timing doesn't reveal who has an account
  if (!data || !(await verifyPassword(password, data.password_hash))) {
    await recordAttempt(limits.map((l) => l.key));
    await slowDown();
    return { error: "That email and password don’t match. Please try again." };
  }
  if (data.status === "suspended") return { error: "This account has been paused. Please contact Axon Arbor." };
  if (data.status === "pending") return { error: "Your company is still waiting for approval. Axon Arbor will be in touch once it has been reviewed." };
  if (data.status === "rejected") return { error: "This registration wasn’t approved. Please contact Axon Arbor if you think this is a mistake." };
  await clearAttempts([`signin-email:${email}`]);
  await db().from(ACCOUNT_TABLES.accounts).update({ last_login_at: now() }).eq("id", data.id);
  await startSession(data.id, data.role as AccountRole, data.password_hash);
  redirect("/account");
}

export async function signOutAccount() {
  (await cookies()).delete({ name: ACCOUNT_COOKIE, path: "/" });
  redirect("/sign-in");
}

export async function changePassword(prev: FormState, form: FormData): Promise<FormState> {
  return safely(() => changePasswordInner(prev, form));
}

async function changePasswordInner(_prev: FormState, form: FormData): Promise<FormState> {
  const account = await getCurrentAccount();
  if (!account) return { error: "Please sign in again." };
  const current = String(form.get("current_password") ?? "");
  const next = String(form.get("new_password") ?? "");
  const limits = [{ key: `password-change:${account.id}`, max: 8, windowMinutes: 15 }];
  if (await isLimited(limits)) return { error: TOO_MANY };
  const { data } = await db().from(ACCOUNT_TABLES.accounts).select("password_hash").eq("id", account.id).single();
  if (!data || !(await verifyPassword(current, data.password_hash))) {
    await recordAttempt(limits.map((l) => l.key));
    return { error: "Your current password isn’t right." };
  }
  const pw = passwordProblem(next);
  if (pw) return { error: pw };
  if (next === current) return { error: "Choose a password different from your current one." };
  const passwordHash = await hashPassword(next);
  const { error } = await db().from(ACCOUNT_TABLES.accounts).update({ password_hash: passwordHash, updated_at: now() }).eq("id", account.id);
  if (error) return { error: "Sorry, we couldn’t change your password. Please try again." };
  // Other devices are signed out (their sessions belong to the old password); this one continues.
  await startSession(account.id, account.role, passwordHash);
  return { error: null, ok: "Password changed. You’ve been signed out on any other devices." };
}

/** Emails a reset link. The reply is the same whether or not the address has an account. */
export async function requestPasswordReset(prev: FormState, form: FormData): Promise<FormState> {
  return keep(form, await safely(() => requestPasswordResetInner(prev, form)));
}

async function requestPasswordResetInner(_prev: FormState, form: FormData): Promise<FormState> {
  const email = text(form, "email", 200).toLowerCase();
  if (!EMAIL_RE.test(email)) return { error: "Please enter a valid email address." };
  if (!emailsEnabled()) return { error: "Password reset by email isn’t available yet. Please contact Axon Arbor and we’ll reset it for you." };
  const ip = await clientIp();
  const limits = [
    { key: `reset-email:${email}`, max: 3, windowMinutes: 60 },
    { key: `reset-ip:${ip}`, max: 10, windowMinutes: 60 },
  ];
  if (await isLimited(limits)) return { error: "Too many requests. Please try again in an hour." };
  await recordAttempt(limits.map((l) => l.key));
  const origin = await siteOrigin();
  // Looked up after replying, so response time doesn't reveal who has an account.
  after(async () => {
    const { data } = await db().from(ACCOUNT_TABLES.accounts).select("id, status, password_hash").eq("email", email).maybeSingle();
    if (data?.status !== "approved") return;
    const token = createPasswordToken(data.id, data.password_hash, RESET_LINK_MAX_AGE);
    await sendEmail({ to: email, ...passwordReset(`${origin}/set-password?token=${token}`) });
  });
  return { error: null, ok: "If that address has an account, we’ve sent a link to reset your password. Please check your inbox." };
}

/** Chooses a password from an emailed or shared link, then signs the person in. */
export async function setPasswordFromLink(prev: FormState, form: FormData): Promise<FormState> {
  return safely(() => setPasswordFromLinkInner(prev, form));
}

async function setPasswordFromLinkInner(_prev: FormState, form: FormData): Promise<FormState> {
  const expired = "This link has expired or has already been used. Please ask Axon Arbor for a new one.";
  const token = readPasswordToken(String(form.get("token") ?? ""));
  if (!token) return { error: expired };
  const { data } = await db().from(ACCOUNT_TABLES.accounts).select("id, email, role, status, password_hash").eq("id", token.id).maybeSingle();
  if (!data || data.status !== "approved" || passwordVersion(data.password_hash) !== token.pv) return { error: expired };
  const next = String(form.get("new_password") ?? "");
  const pw = passwordProblem(next);
  if (pw) return { error: pw };
  const passwordHash = await hashPassword(next);
  const { error } = await db().from(ACCOUNT_TABLES.accounts).update({ password_hash: passwordHash, updated_at: now() }).eq("id", data.id);
  if (error) return { error: UNEXPECTED };
  await clearAttempts([`signin-email:${data.email}`]);
  await startSession(data.id, data.role as AccountRole, passwordHash);
  redirect("/account");
}

/** Records that a company can read its inbox. Needs a button press, as mail scanners open links by themselves. */
export async function confirmCompanyEmail(prev: FormState, form: FormData): Promise<FormState> {
  return safely(() => confirmCompanyEmailInner(prev, form));
}

async function confirmCompanyEmailInner(_prev: FormState, form: FormData): Promise<FormState> {
  const expired = "This link has expired. Please contact Axon Arbor and we’ll confirm your address another way.";
  const token = readConfirmToken(String(form.get("token") ?? ""));
  if (!token) return { error: expired };
  const companies = () => db().from(ACCOUNT_TABLES.companies);
  const { data, error } = await companies().select("email_confirmed_at").eq("account_id", token.id).maybeSingle();
  if (error) return { error: UNEXPECTED };
  if (!data) return { error: expired };
  if (!data.email_confirmed_at) {
    const { error: saveError } = await companies().update({ email_confirmed_at: now(), updated_at: now() }).eq("account_id", token.id);
    if (saveError) return { error: UNEXPECTED };
  }
  return { error: null, ok: "Thank you. Your email address is confirmed." };
}

/* ---------- consultant profile ---------- */

const REQUIRED_PROFILE_FIELDS = ["full_name", "phone", "city", "expertise", "years_experience", "industries", "delivery_mode", "languages", "bio"] as const;

/** Photos must be ones this consultant uploaded to our storage. */
const photoPrefix = (accountId: string) => `${SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}/consultants/${accountId}/`;
const photoPath = (url: string) => url.split(`/object/public/${MEDIA_BUCKET}/`)[1];

function readProfile(form: FormData) {
  const expertise = [readChoice(form, "expertise_1"), readChoice(form, "expertise_2"), readChoice(form, "expertise_3")]
    .filter(Boolean)
    .filter((e, i, all) => all.indexOf(e) === i);
  const years = text(form, "years_experience", 3);
  const linkedin = text(form, "linkedin_url", 300);
  return {
    full_name: text(form, "full_name", 120),
    phone: nullable(text(form, "phone", 30)),
    city: nullable(readChoice(form, "city")),
    expertise,
    years_experience: years === "" ? null : Number(years),
    industries: nullable(readMulti(form, "industries", INDUSTRIES, 300)),
    delivery_mode: nullable(text(form, "delivery_mode", 20)),
    languages: nullable(readMulti(form, "languages", LANGUAGES, 200)),
    bio: nullable(text(form, "bio", 600)),
    linkedin_url: linkedin ? (normaliseUrl(linkedin) ?? linkedin) : null,
    certifications: nullable(text(form, "certifications", 300)),
    notable_clients: nullable(text(form, "notable_clients", 300)),
    day_rate_band: nullable(text(form, "day_rate_band", 60)),
    availability: nullable(text(form, "availability", 120)),
    photo_url: nullable(text(form, "photo_url", 500)),
    consent: form.get("consent") === "on",
  };
}

function profileErrors(p: ReturnType<typeof readProfile>, submitting: boolean, accountId: string, form: FormData) {
  const e: Record<string, string> = {};
  if (p.phone && !isPhone(p.phone)) e.phone = "Please enter a valid phone number.";
  // "Other" chosen but nothing typed
  if (form.get("city") === "Other" && !p.city) e.city = "Please type your city.";
  for (const n of [1, 2, 3]) {
    if (form.get(`expertise_${n}`) === "Other" && !readChoice(form, `expertise_${n}`)) e[`expertise_${n}`] = "Please type your expertise.";
  }
  if (p.delivery_mode && !DELIVERY_MODES.includes(p.delivery_mode as never)) e.delivery_mode = "Please choose from the list.";
  if (p.day_rate_band && !DAY_RATE_BANDS.includes(p.day_rate_band as never)) e.day_rate_band = "Please choose from the list.";
  if (p.years_experience !== null && (!Number.isInteger(p.years_experience) || p.years_experience < 0 || p.years_experience > 60)) {
    e.years_experience = "Enter a whole number between 0 and 60.";
  }
  if (p.linkedin_url && (!normaliseUrl(p.linkedin_url) || !isLinkedIn(p.linkedin_url))) {
    e.linkedin_url = "Please paste your LinkedIn profile link, e.g. linkedin.com/in/yourname";
  }
  if (p.photo_url && !p.photo_url.startsWith(photoPrefix(accountId))) p.photo_url = null; // ignore anything not uploaded here
  if (submitting) {
    for (const key of REQUIRED_PROFILE_FIELDS) {
      const v = p[key];
      if (v === null || v === "" || (Array.isArray(v) && v.length === 0)) e[key === "expertise" ? "expertise_1" : key] = "Required before you submit.";
    }
    if (!p.consent) e.consent = "Please agree so we can share your profile with companies.";
  }
  return e;
}

/** intent: "save" keeps a draft; "submit" sends the profile to Axon Arbor for approval. */
export async function saveConsultantProfile(prev: FormState, form: FormData): Promise<FormState> {
  return keep(form, await safely(() => saveConsultantProfileInner(prev, form)));
}

async function saveConsultantProfileInner(_prev: FormState, form: FormData): Promise<FormState> {
  const account = await getCurrentAccount();
  if (!account || account.role !== "consultant") return { error: "Please sign in again." };
  const current = await getConsultantProfile(account.id);
  // Any edit to a live profile goes back for review, so it must be complete.
  const submitting = form.get("intent") === "submit" || current?.profile_status === "live";
  const profile = readProfile(form);
  const fieldErrors = profileErrors(profile, submitting, account.id, form);
  if (Object.keys(fieldErrors).length) return { error: "Please check the highlighted fields.", fieldErrors };

  const status = current?.profile_status ?? "draft";
  // Submitting (or editing a live profile) sends it back to Axon Arbor for review.
  const nextStatus = submitting || status === "live" ? "pending" : status === "removed" ? "draft" : status;
  const { error } = await db()
    .from(ACCOUNT_TABLES.consultants)
    .update({
      ...profile,
      profile_status: nextStatus,
      submitted_at: nextStatus === "pending" ? now() : (current?.submitted_at ?? null),
      updated_at: now(),
    })
    .eq("account_id", account.id);
  if (error) return { error: "Sorry, we couldn’t save your profile. Please try again." };

  // Remove the previous photo from storage once it has been replaced or cleared.
  const oldPhoto = current?.photo_url;
  if (oldPhoto && oldPhoto !== profile.photo_url && oldPhoto.startsWith(photoPrefix(account.id))) {
    const path = photoPath(oldPhoto);
    if (path) await db().storage.from(MEDIA_BUCKET).remove([path]);
  }

  refresh();
  return {
    error: null,
    ok:
      nextStatus === "pending"
        ? "Saved and sent to Axon Arbor for approval. We’ll review it shortly."
        : "Draft saved. Submit it for approval when you’re ready.",
  };
}

export async function requestProfileRemoval(): Promise<FormState> {
  return safely(requestProfileRemovalInner);
}

async function requestProfileRemovalInner(): Promise<FormState> {
  const account = await getCurrentAccount();
  if (!account || account.role !== "consultant") return { error: "Please sign in again." };
  const status = (await getConsultantProfile(account.id))?.profile_status;
  if (status !== "live" && status !== "pending") return { error: "There’s no profile to remove." };
  // A profile that isn't live has nothing to confirm, so it's removed straight away.
  const next = status === "live" ? "removal_requested" : "removed";
  const { error } = await db().from(ACCOUNT_TABLES.consultants).update({ profile_status: next, updated_at: now() }).eq("account_id", account.id);
  if (error) return { error: UNEXPECTED };
  refresh();
  return { error: null, ok: next === "removed" ? "Your profile has been removed." : "Removal requested. Axon Arbor will confirm shortly." };
}

export async function createProfilePhotoUpload(file: { type: string; size: number }) {
  try {
    return await createProfilePhotoUploadInner(file);
  } catch (error) {
    console.error("[account]", error);
    return { ok: false as const, error: "Upload failed. Please try again." };
  }
}

async function createProfilePhotoUploadInner(file: { type: string; size: number }) {
  const account = await getCurrentAccount();
  if (!account || account.role !== "consultant") return { ok: false as const, error: "Please sign in again." };
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.type];
  if (!ext) return { ok: false as const, error: "Please choose a JPG, PNG or WebP photo." };
  if (file.size > 5 * 1024 * 1024) return { ok: false as const, error: "Photos must be smaller than 5 MB." };
  const limits = [{ key: `photo-upload:${account.id}`, max: 20, windowMinutes: 60 }];
  if (await isLimited(limits)) return { ok: false as const, error: "Too many uploads. Please try again later." };
  await recordAttempt(limits.map((l) => l.key));
  const path = `consultants/${account.id}/${Date.now()}.${ext}`;
  const bucket = createServiceClient().storage.from(MEDIA_BUCKET);
  const { data, error } = await bucket.createSignedUploadUrl(path);
  if (error || !data) return { ok: false as const, error: "Upload failed. Please try again." };
  return { ok: true as const, path: data.path, token: data.token, publicUrl: bucket.getPublicUrl(data.path).data.publicUrl };
}

/* ---------- consultant attachments (CV, certificates, samples, testimonials) ---------- */

type AttachmentResult = { ok: true; attachments: Attachment[] } | { ok: false; error: string };

const NOT_READY = "Uploads aren’t switched on yet. Please try again later.";
const filesFolder = (accountId: string) => `consultants/${accountId}/`;

async function attachmentAction(run: () => Promise<AttachmentResult>): Promise<AttachmentResult> {
  try {
    return await run();
  } catch (error) {
    console.error("[account]", error);
    return { ok: false, error: UNEXPECTED };
  }
}

async function consultantForFiles() {
  const account = await getCurrentAccount();
  if (!account || account.role !== "consultant") return null;
  const profile = await getConsultantProfile(account.id);
  return profile ? { account, profile, attachments: profile.attachments ?? [] } : null;
}

async function storeAttachments(accountId: string, attachments: Attachment[]): Promise<AttachmentResult> {
  const { error } = await db().from(ACCOUNT_TABLES.consultants).update({ attachments, updated_at: now() }).eq("account_id", accountId);
  // PGRST204 / 42703: the attachments column isn't there yet (migration not run).
  if (error) return { ok: false, error: error.code === "PGRST204" || error.code === "42703" ? NOT_READY : "Sorry, we couldn’t save that. Please try again." };
  refresh();
  return { ok: true, attachments };
}

const safeFileName = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[^\w.\- ]+/g, "")
    .replace(/\s+/g, "-")
    .slice(-80) || "file";

/** A one-time upload URL into the private bucket, under this consultant's folder. */
export async function createAttachmentUpload(file: { kind: string; name: string; type: string; size: number }) {
  try {
    const me = await consultantForFiles();
    if (!me) return { ok: false as const, error: "Please sign in again." };
    if (!isAttachmentKind(file.kind)) return { ok: false as const, error: UNEXPECTED };
    const ext = ATTACHMENT_TYPES[file.type];
    if (!ext) return { ok: false as const, error: "Please choose a PDF, Word document or image (JPG, PNG, WebP)." };
    if (file.size > ATTACHMENT_MAX_BYTES) return { ok: false as const, error: "Files must be smaller than 10 MB." };
    const limits = [{ key: `file-upload:${me.account.id}`, max: 40, windowMinutes: 60 }];
    if (await isLimited(limits)) return { ok: false as const, error: "Too many uploads. Please try again later." };
    await recordAttempt(limits.map((l) => l.key));
    const base = safeFileName(file.name).replace(/\.[a-z0-9]+$/i, "");
    const path = `${filesFolder(me.account.id)}${file.kind}-${Date.now()}-${base}.${ext}`;
    const { data, error } = await db().storage.from(FILES_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return { ok: false as const, error: /not found/i.test(error?.message ?? "") ? NOT_READY : "Upload failed. Please try again." };
    return { ok: true as const, path: data.path, token: data.token };
  } catch (error) {
    console.error("[account]", error);
    return { ok: false as const, error: "Upload failed. Please try again." };
  }
}

/** Records an uploaded file, or a pasted link, on the profile. A new CV replaces the old one. */
export async function saveAttachment(input: { kind: string; name: string; path?: string; url?: string }): Promise<AttachmentResult> {
  return attachmentAction(async () => {
    const me = await consultantForFiles();
    if (!me) return { ok: false, error: "Please sign in again." };
    const kind = input.kind as AttachmentKind;
    const spec = ATTACHMENT_KINDS.find((k) => k.kind === kind);
    if (!spec) return { ok: false, error: UNEXPECTED };
    const item: Attachment = { id: crypto.randomUUID(), kind, name: String(input.name ?? "").trim().slice(0, 120), added_at: now() };
    if (input.path) {
      if (!input.path.startsWith(filesFolder(me.account.id))) return { ok: false, error: UNEXPECTED };
      item.path = input.path;
      item.name ||= input.path.split("/").pop() ?? "File";
    } else {
      const url = input.url ? normaliseUrl(String(input.url).trim()) : null;
      if (!spec.links || !url) return { ok: false, error: "Please paste a full web link, e.g. https://…" };
      item.url = url;
      item.name ||= new URL(url).hostname;
    }
    let list = me.attachments;
    let replaced: Attachment[] = [];
    if (spec.max === 1) {
      replaced = list.filter((a) => a.kind === kind);
      list = list.filter((a) => a.kind !== kind);
    } else if (list.filter((a) => a.kind === kind).length >= spec.max) {
      return { ok: false, error: `You can add up to ${spec.max} ${spec.label.toLowerCase()}. Remove one first.` };
    }
    const result = await storeAttachments(me.account.id, [...list, item]);
    const oldFiles = replaced.flatMap((a) => (a.path ? [a.path] : []));
    if (result.ok && oldFiles.length) await db().storage.from(FILES_BUCKET).remove(oldFiles);
    return result;
  });
}

export async function deleteAttachment(id: string): Promise<AttachmentResult> {
  return attachmentAction(async () => {
    const me = await consultantForFiles();
    if (!me) return { ok: false, error: "Please sign in again." };
    const item = me.attachments.find((a) => a.id === id);
    if (!item) return { ok: true, attachments: me.attachments };
    const result = await storeAttachments(me.account.id, me.attachments.filter((a) => a.id !== id));
    if (result.ok && item.path) await db().storage.from(FILES_BUCKET).remove([item.path]);
    return result;
  });
}

/** A short-lived link for the consultant to open one of their own files. */
export async function openAttachment(id: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  try {
    const me = await consultantForFiles();
    const item = me?.attachments.find((a) => a.id === id);
    if (!item) return { ok: false, error: "That file is no longer there." };
    if (item.url) return { ok: true, url: item.url };
    const { data, error } = await db().storage.from(FILES_BUCKET).createSignedUrl(item.path as string, 120);
    return error || !data ? { ok: false, error: "Couldn’t open the file. Please try again." } : { ok: true, url: data.signedUrl };
  } catch (error) {
    console.error("[account]", error);
    return { ok: false, error: UNEXPECTED };
  }
}

/* ---------- company profile ---------- */

export async function saveCompanyProfile(prev: FormState, form: FormData): Promise<FormState> {
  return keep(form, await safely(() => saveCompanyProfileInner(prev, form)));
}

async function saveCompanyProfileInner(_prev: FormState, form: FormData): Promise<FormState> {
  const account = await getCurrentAccount();
  if (!account || account.role !== "company") return { error: "Please sign in again." };
  const companyName = text(form, "company_name", 160);
  const contactName = text(form, "contact_name", 120);
  const websiteRaw = text(form, "website", 300);
  const website = websiteRaw ? normaliseUrl(websiteRaw) : null;
  const phone = text(form, "phone", 30);
  const employeeCount = text(form, "employee_count", 40);
  const city = readChoice(form, "city", 80);
  const fieldErrors: Record<string, string> = {};
  if (!companyName) fieldErrors.company_name = "Please enter your company name.";
  if (!contactName) fieldErrors.contact_name = "Please enter your name.";
  if (websiteRaw && !website) fieldErrors.website = "Please enter a web address, e.g. yourcompany.com";
  if (phone && !isPhone(phone)) fieldErrors.phone = "Please enter a valid phone number.";
  if (employeeCount && !EMPLOYEE_BANDS.includes(employeeCount as never)) fieldErrors.employee_count = "Please choose from the list.";
  if (form.get("city") === "Other" && !city) fieldErrors.city = "Please type your city.";
  if (Object.keys(fieldErrors).length) return { error: "Please check the highlighted fields.", fieldErrors };
  const { error } = await db()
    .from(ACCOUNT_TABLES.companies)
    .update({
      company_name: companyName,
      contact_name: contactName,
      website,
      industry: nullable(readChoice(form, "industry", 120)),
      city: nullable(city),
      employee_count: nullable(employeeCount),
      contact_role: nullable(text(form, "contact_role", 120)),
      phone: nullable(phone),
      updated_at: now(),
    })
    .eq("account_id", account.id);
  if (error) return { error: "Sorry, we couldn’t save. Please try again." };
  refresh();
  return { error: null, ok: "Company details saved." };
}
