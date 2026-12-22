import { DAY_RATE_BANDS, LEGACY_DAY_RATE_BANDS, splitList } from "@/lib/phase2/options";

/*
 * Suggests consultants for a company's request. The fit score only decides
 * who is relevant (expertise, format, language, budget), and the one-line
 * reason says why. Among those, the shortlist goes by Axon Arbor's own rating
 * out of 5 (Richa, 10 Dec: a curated network, so only well-rated consultants
 * are suggested). Axon Arbor's account manager reviews the suggestions before
 * recommending anyone.
 */

export type MatchableConsultant = {
  account_id: string;
  expertise: string[];
  years_experience: number | null;
  industries: string | null;
  delivery_mode: string | null;
  languages: string | null;
  city: string | null;
  bio: string | null;
  certifications: string | null;
  day_rate_band: string | null;
  /** Undefined until the 20261211 migration has run; then null until Axon Arbor rates them. */
  rating?: number | null;
};

export type RequestNeed = {
  /** Every area the company asked for; matching any of them counts. */
  expertise: string[];
  topic: string;
  details: string | null;
  delivery_mode: string | null;
  city: string | null;
  language: string | null;
  budget_band: string | null;
  industry: string | null;
  /** Extra context for AI matching; the rules don't use these. */
  seniority?: string | null;
  participants?: string | null;
};

export type Match = {
  consultant_id: string;
  /** The rules' points, or Gemini's fit out of 100. */
  score: number;
  /** Shown to the company. */
  reason: string;
  rating?: number;
  /** Gemini's note for the account manager (gaps, risks); never shown to the company. */
  note?: string;
  /** Who chose it; missing on requests from before AI matching. */
  source?: "ai" | "rules";
};

/** The areas a request asks for (`expertise_list` arrived later, so older rows have only `expertise`). */
export const neededExpertise = (r: { expertise: string; expertise_list?: string[] | null }) =>
  r.expertise_list?.length ? r.expertise_list : [r.expertise];

/** Below this, a consultant isn't suggested; with nobody above it the request is flagged for sourcing. */
export const MIN_SCORE = 40;

/** Consultants rated below this (or not rated yet) aren't suggested. Richa, 10 Dec: "even 4.2 is not bad". */
export const MIN_RATING = 4.2;

const lower = (s: string | null | undefined) => (s ?? "").toLowerCase();
const words = (s: string) => lower(s).match(/[a-z][a-z0-9+#-]{3,}/g) ?? [];
const STOP = new Set(["with", "that", "this", "from", "have", "their", "team", "teams", "into", "about", "will", "need", "want", "for", "and", "the"]);

/** Position of a band on one scale (the legacy bands map onto the current one), or null if unknown. */
function bandRank(band: string | null): number | null {
  if (!band || band === "Prefer not to say") return null;
  const i = DAY_RATE_BANDS.indexOf(band);
  if (i >= 0) return i;
  // Legacy: below 25k, below 10k and 10–15k sit at the bottom band (15–25k); 50k–1L ≈ 50–75k.
  const legacy = LEGACY_DAY_RATE_BANDS.indexOf(band);
  return legacy >= 0 ? [0, 2, 0, 0][legacy] ?? null : null;
}

/** Whether a consultant may be suggested at all: rated high enough, and not online-only for an in-person session. */
export function eligible(c: MatchableConsultant, need: RequestNeed): boolean {
  const rating = c.rating === undefined ? undefined : c.rating === null ? null : Number(c.rating);
  if (rating === null || (rating !== undefined && rating < MIN_RATING)) return false;
  return !(need.delivery_mode === "In person" && c.delivery_mode === "Online");
}

export function scoreConsultant(c: MatchableConsultant, need: RequestNeed): Match | null {
  if (!eligible(c, need)) return null;
  const rating = c.rating === undefined ? undefined : Number(c.rating);
  let score = 0;
  const why: string[] = [];
  const exp = c.expertise.map(lower);
  const hits = need.expertise.filter((w) => exp.includes(lower(w)));
  const main = hits.find((w) => lower(w) === exp[0]);

  // Any area asked for counts; their main one counts most, and each further area adds a little.
  if (hits.length) {
    score += (main ? 55 : 45) + Math.min(hits.length - 1, 2) * 5;
    const others = hits.filter((w) => w !== main);
    if (main) why.push(`${main} is their main expertise${others.length ? `, also ${others.join(" and ")}` : ""}`);
    else why.push(`${hits.join(" and ")} expert`);
  }

  // The words of the brief that appear in their expertise, bio or certifications
  const brief = new Set([...words(need.topic), ...words(need.details ?? "")].filter((w) => !STOP.has(w)));
  const profile = new Set(words([c.expertise.join(" "), c.bio, c.certifications].join(" ")));
  const shared = [...brief].filter((w) => profile.has(w));
  score += Math.min(shared.length * 4, 16);
  // How alike the whole request and the whole profile read (Vaibhav, 18 Dec: plain similarity, no AI): up to 10.
  const asked = new Set([...brief, ...need.expertise.flatMap(words)].filter((w) => !STOP.has(w)));
  const offered = new Set([...profile, ...words(c.industries ?? "")].filter((w) => !STOP.has(w)));
  score += Math.min(10, Math.round(jaccard(asked, offered) * 40));
  // Relevance comes first: without the expertise, only a strong overlap with the brief counts.
  const expert = score >= 45;
  if (!expert && shared.length < 2) return null;
  if (!expert) why.push(`profile mentions ${shared.slice(0, 3).join(", ")}`);

  const years = c.years_experience ?? 0;
  score += Math.min(years, 25) / 2.5; // up to 10
  if (years) why.push(`${years} years’ experience`);

  if (need.industry) {
    const industry = lower(need.industry);
    if (splitList(c.industries).some((i) => lower(i) === industry)) {
      score += 12;
      why.push(`has worked in ${need.industry}`);
    }
  }

  const mode = c.delivery_mode;
  if (need.delivery_mode === "Online") {
    if (mode === "Online" || mode === "Both") score += 8;
    else score -= 15;
  } else if (need.delivery_mode === "In person" || need.delivery_mode === "Both") {
    if (mode === "In person" || mode === "Both") score += 8;
    if (need.city && lower(c.city) === lower(need.city)) {
      score += 10;
      why.push(`based in ${need.city}`);
    }
  }

  if (need.language) {
    if (splitList(c.languages).some((l) => lower(l) === lower(need.language))) score += 6;
    else score -= 10;
  }

  const budget = bandRank(need.budget_band);
  const rate = bandRank(c.day_rate_band);
  if (budget !== null && rate !== null) {
    if (rate <= budget) {
      score += 8;
      why.push("within budget");
    } else score -= 12 * (rate - budget);
  }

  score = Math.round(score);
  if (score < MIN_SCORE) return null;
  const reason = why.length ? why.join(", ").replace(/^./, (ch) => ch.toUpperCase()) + "." : "A close fit for the brief.";
  return { consultant_id: c.account_id, score, reason, ...(rating !== undefined && { rating }) };
}

/** Jaccard similarity of two sets of words: the words they share ÷ all the words in either, from 0 to 1. */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
}

/** The best three: highest rating first, then the closer fit; ties go to the more experienced consultant. */
export function topMatches(consultants: MatchableConsultant[], need: RequestNeed, limit = 3): Match[] {
  const years = new Map(consultants.map((c) => [c.account_id, c.years_experience ?? 0]));
  return consultants
    .map((c) => scoreConsultant(c, need))
    .filter((m): m is Match => m !== null)
    .sort(
      (a, b) =>
        (b.rating ?? 0) - (a.rating ?? 0) || b.score - a.score || (years.get(b.consultant_id) ?? 0) - (years.get(a.consultant_id) ?? 0),
    )
    .slice(0, limit);
}

/** A stable, anonymous label for a consultant, e.g. "Consultant K7Q". Companies never see names. */
export function pseudonym(id: string): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const hex = id.replace(/-/g, "");
  let n = parseInt(hex.slice(-8), 16);
  let out = "";
  for (let i = 0; i < 3; i++) {
    out += alphabet[n % alphabet.length];
    n = Math.floor(n / alphabet.length);
  }
  return `Consultant ${out}`;
}

/** Removes the consultant's own name from their bio before a company sees it. */
export function anonymiseBio(bio: string | null, fullName: string): string | null {
  if (!bio) return null;
  const parts = fullName
    .replace(/\(.*?\)/g, " ") // e.g. "(demo)" is a note, not part of the name
    .split(/\s+/)
    .map((p) => p.replace(/[^\p{L}'’-]/gu, ""))
    .filter((p) => p.length > 1);
  if (!parts.length) return bio;
  const part = `(?:${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`;
  // "Kavita Rao", "Kavita" or "Rao's" each become one "the consultant", capitalised at the start of a sentence.
  return bio.replace(new RegExp(`\\b${part}(?:\\s+${part})*\\b`, "giu"), (_match, offset: number, whole: string) =>
    offset === 0 || /[.!?]\s*$/.test(whole.slice(0, offset)) ? "The consultant" : "the consultant",
  );
}
