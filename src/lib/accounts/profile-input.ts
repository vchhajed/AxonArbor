import "server-only";
import { photoSlug } from "@/lib/consultants/slug";
import { readChoice, readList, readMulti } from "@/lib/phase2/choices";
import { DAY_RATE_BANDS, DELIVERY_MODES, INDUSTRIES, LANGUAGES, MAX_EXPERTISE } from "@/lib/phase2/options";
import { phoneError } from "@/lib/phase2/phone";
import { isLinkedIn, normaliseUrl } from "@/lib/phase2/validate";
import { MEDIA_BUCKET, SUPABASE_URL } from "@/lib/supabase/config";

/* The consultant profile form, read and checked the same way for the consultant and for the admin editing it. */

const text = (form: FormData, key: string, max = 300) => String(form.get(key) ?? "").trim().slice(0, max);
const nullable = (value: string) => (value ? value : null);

export const REQUIRED_PROFILE_FIELDS = ["full_name", "phone", "city", "expertise", "years_experience", "industries", "delivery_mode", "languages", "bio"] as const;

/** Photos must be ones this consultant uploaded to our storage. */
export const photoPrefix = (accountId: string) => `${SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}/consultants/${accountId}/`;
export const photoPath = (url: string) => url.split(`/object/public/${MEDIA_BUCKET}/`)[1];

export function readProfile(form: FormData) {
  const expertise = readList(form, "expertise", 80, MAX_EXPERTISE + 1); // one over, so too many is caught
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

export function profileErrors(p: ReturnType<typeof readProfile>, submitting: boolean, accountId: string, form: FormData) {
  const e: Record<string, string> = {};
  const badPhone = phoneError(p.phone ?? "");
  if (badPhone) e.phone = badPhone;
  // "Other" chosen but nothing typed
  if (form.get("city") === "Other" && !p.city) e.city = "Please type your city.";
  if (p.expertise.length > MAX_EXPERTISE) e.expertise = `Please choose up to ${MAX_EXPERTISE} areas of expertise.`;
  if (p.delivery_mode && !DELIVERY_MODES.includes(p.delivery_mode as never)) e.delivery_mode = "Please choose from the list.";
  if (p.day_rate_band && !DAY_RATE_BANDS.includes(p.day_rate_band as never)) e.day_rate_band = "Please choose from the list.";
  if (p.years_experience !== null && (!Number.isInteger(p.years_experience) || p.years_experience < 0 || p.years_experience > 60)) {
    e.years_experience = "Enter a whole number between 0 and 60.";
  }
  if (p.linkedin_url && (!normaliseUrl(p.linkedin_url) || !isLinkedIn(p.linkedin_url))) {
    e.linkedin_url = "Please paste your LinkedIn profile link, e.g. linkedin.com/in/yourname";
  }
  // Ignore anything not uploaded here, except the portrait the team added from the About page.
  if (p.photo_url && !p.photo_url.startsWith(photoPrefix(accountId)) && !photoSlug(p.photo_url)) p.photo_url = null;
  if (submitting) {
    for (const key of REQUIRED_PROFILE_FIELDS) {
      const v = p[key];
      if (v === null || v === "" || (Array.isArray(v) && v.length === 0)) e[key] = "Required before you submit.";
    }
    if (!p.consent) e.consent = "Please agree so we can share your profile with companies.";
  }
  return e;
}
