/**
 * Choice lists shared by the consultant profile, company sign-up and the
 * consultant Excel template, so collected data imports cleanly.
 */

/** Lets people type a value that isn't on a list (Richa: the lists can never be exhaustive). */
export const OTHER = "Other";

const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b, "en"));

/** Alphabetical, with "Other" for anything not listed. */
/** Richa, 4 Dec: "expertise one, two and three". */
export const MAX_EXPERTISE = 3;

export const EXPERTISE: readonly string[] = sorted([
  "Behavioural Training",
  "Business Communication",
  "Change Management",
  "Communications & HR Branding",
  "Conflict Management",
  "Corporate Finance",
  "CSR Strategy",
  "Customer Service Excellence",
  "CXO Offsites",
  "Design Thinking & Innovation",
  "Diversity, Equity & Inclusion",
  "Emotional Intelligence",
  "Excel",
  "Executive Coaching",
  "Executive Presence & Communication",
  "First-time Managers",
  "Gen AI",
  "Hospitality & Service Excellence",
  "Leadership Development",
  "Lean Six Sigma",
  "Negotiation Skills",
  "Organisation Development",
  "POSH",
  "Power BI",
  "Presentation Skills",
  "Psychometric Assessments",
  "Quality",
  "Sales Training",
  "Stress Management & Wellbeing",
  "Team Building",
  "Time Management & Productivity",
  "Train the Trainer",
  "Women in Leadership",
]);

/** Services a consultant could mark an interest in. No longer asked (it overlapped with expertise); kept for the Excel import. */
export const SERVICES = EXPERTISE;

export const CITIES: readonly string[] = [
  "Delhi NCR",
  "Mumbai",
  "Bengaluru",
  "Pune",
  "Hyderabad",
  "Chennai",
  "Kolkata",
  "Ahmedabad",
  "Jaipur",
  "Chandigarh",
];

/** Common industry list; items never contain commas, as a profile stores several joined by ", ". */
export const INDUSTRIES: readonly string[] = sorted([
  "Agriculture & Food",
  "Automotive",
  "Aviation",
  "Banking & Financial Services (BFSI)",
  "Chemicals",
  "Consulting & Professional Services",
  "Consumer Goods (FMCG)",
  "Education",
  "Energy & Utilities",
  "Engineering & Construction",
  "Government & Public Sector",
  "Healthcare",
  "Hospitality",
  "Insurance",
  "IT & Software",
  "Logistics & Supply Chain",
  "Manufacturing",
  "Media & Entertainment",
  "Non-profit & NGO",
  "Oil & Gas",
  "Pharmaceuticals & Life Sciences",
  "Real Estate",
  "Retail & E-commerce",
  "Telecommunications",
  "Travel & Tourism",
]);

export const LANGUAGES: readonly string[] = [
  "English",
  "Hindi",
  "Bengali",
  "Gujarati",
  "Kannada",
  "Malayalam",
  "Marathi",
  "Punjabi",
  "Tamil",
  "Telugu",
  "Urdu",
];

export const DELIVERY_MODES = ["In person", "Online", "Both"] as const;

/** Richa's list (4 Dec), confirmed on 10 Dec: no "Below ₹10,000", and "Prefer not to say" last. */
export const DAY_RATE_BANDS: readonly string[] = [
  "₹10,000–15,000 / day",
  "₹15,000–25,000 / day",
  "₹25,000–50,000 / day",
  "₹50,000–75,000 / day",
  "₹75,000–1,00,000 / day",
  "Above ₹1,00,000 / day",
  "Prefer not to say",
];

/** Bands used before; still understood on saved profiles and accepted from older Excel templates. */
export const LEGACY_DAY_RATE_BANDS: readonly string[] = [
  "Below ₹25,000 / day",
  "₹25,000–50,000 / day",
  "₹50,000–1,00,000 / day",
  "Below ₹10,000 / day",
];

/** Splits a stored ", "-joined list (industries, languages) back into items. */
export const splitList = (value: string | null | undefined) =>
  (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export const EMPLOYEE_BANDS = ["1–50", "51–200", "201–1,000", "1,001–5,000", "5,001–20,000", "20,000+"] as const;

/** Free and personal email providers: company sign-up requires a work address. */
const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "yahoo.in", "ymail.com", "rocketmail.com",
  "outlook.com", "outlook.in", "hotmail.com", "hotmail.co.in", "live.com", "live.in", "msn.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "protonmail.com", "proton.me", "pm.me",
  "rediffmail.com", "rediff.com", "zoho.com", "zohomail.in", "zohomail.com", "yandex.com", "yandex.ru",
  "gmx.com", "gmx.net", "mail.com", "inbox.com", "tutanota.com", "tuta.io", "hey.com", "fastmail.com",
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "temp-mail.org", "yopmail.com", "sharklasers.com",
]);

export function emailDomain(email: string): string {
  return email.trim().toLowerCase().split("@")[1] ?? "";
}

/** True for addresses on a company domain (not a free or disposable provider). */
export function isWorkEmail(email: string): boolean {
  const domain = emailDomain(email);
  if (!domain || !domain.includes(".")) return false;
  return !FREE_EMAIL_DOMAINS.has(domain);
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Richa, 10 Dec: every company is hers for now (size-based managers come later). */
export const DEFAULT_ACCOUNT_MANAGER = "Richa Singh";

/** Phase 3: a company's request. */
/** Richa, 10 Dec: one-to-one, then 2–15, 15–20, 20–50 and 50+. */
export const PARTICIPANT_BANDS: readonly string[] = ["1 (one-to-one)", "2–15", "15–20", "20–50", "50+"];

export const SENIORITY: readonly string[] = ["Front-line staff", "First-time managers", "Middle managers", "Senior leaders", "CXOs and board"];
