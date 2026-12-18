/**
 * Phone numbers on the account forms: a country picked from a list, then
 * digits only, as many as that country uses. Stored as one string,
 * e.g. "+91 9876543210", so the column and the admin views stay as they are.
 */

export type PhoneCountry = { code: string; name: string; dial: string; min: number; max: number };

/** Digits after the country code. India first, as most users are there. */
export const PHONE_COUNTRIES: readonly PhoneCountry[] = [
  { code: "IN", name: "India", dial: "91", min: 10, max: 10 },
  { code: "US", name: "United States / Canada", dial: "1", min: 10, max: 10 },
  { code: "UK", name: "United Kingdom", dial: "44", min: 10, max: 10 },
  { code: "AE", name: "United Arab Emirates", dial: "971", min: 9, max: 9 },
  { code: "SA", name: "Saudi Arabia", dial: "966", min: 9, max: 9 },
  { code: "QA", name: "Qatar", dial: "974", min: 8, max: 8 },
  { code: "SG", name: "Singapore", dial: "65", min: 8, max: 8 },
  { code: "AU", name: "Australia", dial: "61", min: 9, max: 9 },
  { code: "DE", name: "Germany", dial: "49", min: 10, max: 11 },
  { code: "NP", name: "Nepal", dial: "977", min: 10, max: 10 },
  { code: "LK", name: "Sri Lanka", dial: "94", min: 9, max: 9 },
  { code: "BD", name: "Bangladesh", dial: "880", min: 10, max: 10 },
];

/** Any other country: the person types the country code and number together. */
export const OTHER_COUNTRY = "other";
const OTHER = { min: 7, max: 15 };

/** Splits a stored number into the country and its digits; unknown codes come back as "other". */
export function splitPhone(value: string | null | undefined): { country: string; digits: string } {
  const raw = (value ?? "").trim();
  const digits = raw.replace(/\D/g, "");
  if (!raw) return { country: "91", digits: "" };
  if (raw.startsWith("+")) {
    // Longest code first, so +971 isn't read as +97…
    const match = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find((c) => digits.startsWith(c.dial));
    return match ? { country: match.dial, digits: digits.slice(match.dial.length) } : { country: OTHER_COUNTRY, digits };
  }
  // Older entries without a code were typed by Indian users.
  return { country: "91", digits };
}

export function joinPhone(country: string, digits: string): string {
  if (!digits) return "";
  return country === OTHER_COUNTRY ? `+${digits}` : `+${country} ${digits}`;
}

/**
 * What the number box keeps of what was typed or pasted: digits only, without a
 * repeated country code or leading 0 (e.g. "+91 98765 43210" → "9876543210"), up to the country's length.
 */
export function typedDigits(value: string, country: string): string {
  let digits = value.replace(/\D/g, "");
  const { max } = phoneLength(country);
  if (digits.length > max && country !== OTHER_COUNTRY && digits.startsWith(country)) digits = digits.slice(country.length);
  if (digits.length > max) digits = digits.replace(/^0+/, "");
  return digits.slice(0, max);
}

/** How many digits the number box takes for this country. */
export function phoneLength(country: string): { min: number; max: number } {
  return PHONE_COUNTRIES.find((c) => c.dial === country) ?? OTHER;
}

/** Null when the number is fine, otherwise the message to show. Empty is fine; required fields check that separately. */
export function phoneError(value: string): string | null {
  if (!value) return null;
  if (!/^\+?[\d\s]+$/.test(value)) return "Please use digits only.";
  const { country, digits } = splitPhone(value);
  const { min, max } = phoneLength(country);
  const name = PHONE_COUNTRIES.find((c) => c.dial === country)?.name;
  if (digits.length >= min && digits.length <= max) return null;
  if (!name) return "Please enter the country code and number, e.g. 254712345678.";
  return min === max
    ? `Please enter a ${min}-digit number for ${name}.`
    : `Please enter a ${min}–${max} digit number for ${name}.`;
}
