// Shared setup for the browser tests.
const path = require("node:path");
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");

try {
  process.loadEnvFile(path.resolve(__dirname, "../../.env.local"));
} catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://geajhjiceaocsljqffkh.supabase.co";
if (!process.env.SUPABASE_SECRET_KEY) throw new Error("SUPABASE_SECRET_KEY is missing from .env.local");

exports.chromium = chromium;
exports.db = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
exports.launch = () => chromium.launch({ channel: "chrome" });

/** Choose or add values in a ComboField: open it, type each value and press Enter (a listed value is picked, a new one added). */
exports.pick = async (page, name, ...values) => {
  await page.click(`#f-${name}`);
  for (const v of values) {
    if (!(await page.locator(`#f-${name}-search`).count())) await page.click(`#f-${name}`);
    await page.fill(`#f-${name}-search`, v);
    await page.press(`#f-${name}-search`, "Enter");
  }
  if (await page.locator(`#f-${name}-search`).count()) await page.press(`#f-${name}-search`, "Escape");
};
