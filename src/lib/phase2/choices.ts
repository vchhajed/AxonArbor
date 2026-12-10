import { OTHER } from "./options";

/*
 * Reading the "choose from a list, or Other" fields. A single choice posts
 * `name` (an option or "Other") and `name_other`; a multiple choice posts
 * `name_<i>` = "on" for each ticked option and `name_other` (comma-separated).
 */

const clean = (value: FormDataEntryValue | null, max: number) => String(value ?? "").trim().slice(0, max);

/** The chosen option, or the typed value when "Other" is chosen. Empty when nothing is given. */
export function readChoice(form: FormData, name: string, max = 80): string {
  const choice = clean(form.get(name), max);
  return choice === OTHER ? clean(form.get(`${name}_other`), max) : choice;
}

/** Ticked options followed by any typed extras, without duplicates, joined by ", ". */
export function readMulti(form: FormData, name: string, options: readonly string[], max = 300): string {
  const ticked = options.filter((_, i) => form.get(`${name}_${i}`) === "on");
  const typed = clean(form.get(`${name}_other`), max)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const all = [...ticked, ...typed].filter((v, i, list) => list.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i);
  return all.join(", ").slice(0, max);
}

/** The values of a ComboField with `multiple`: one per line, without duplicates. */
export function readList(form: FormData, name: string, maxEach = 80, maxItems = 15): string[] {
  const all = String(form.get(name) ?? "")
    .split("\n")
    .map((s) => s.trim().slice(0, maxEach))
    .filter(Boolean);
  return all.filter((v, i) => all.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i).slice(0, maxItems);
}
