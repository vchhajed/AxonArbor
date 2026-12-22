import "server-only";
import { readChoice, readList, readMulti } from "@/lib/phase2/choices";
import { DELIVERY_MODES, PARTICIPANT_BANDS, SENIORITY } from "@/lib/phase2/options";

/* The request form, read and checked the same way when a company posts it and when the team adds one by hand. */

const text = (form: FormData, key: string, max: number) => String(form.get(key) ?? "").trim().slice(0, max);
const nullable = (v: string) => v || null;

export function readRequestForm(form: FormData) {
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
  if (form.get("language") === "Other" && !r.language) e.language = "Please type the language.";
  return { request: r, areas, fieldErrors: Object.keys(e).length ? e : null };
}
