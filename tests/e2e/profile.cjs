// Consultant profile fields from Richa's 4 Dec review, the admin side of them, and account managers.
const fs = require("node:fs");
const { db, launch, pick } = require("./lib.cjs");
const base = process.env.BASE;
const CE = "e2e.consultant@example-test.in", ME = "e2e.manager@example-test.in";
let fails = 0;
const ok = (cond, msg) => { console.log(cond ? "PASS" : "FAIL", msg); if (!cond) fails++; };
const cleanup = () => db.from("axon_arbor_accounts").delete().like("email", "e2e.%@example-test.in");
const group = (name) => `fieldset:has(legend:has-text('${name}'))`;

(async () => {
  await cleanup();
  const b = await launch();
  const ctx = () => b.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true }).then((c) => c.newPage());
  const c = await ctx(), co = await ctx(), a = await ctx();

  await c.goto(base + "/join/consultant");
  await c.fill("#f-full_name", "Profile Tester (test)");
  await c.fill("#f-email", CE);
  await c.fill("#f-password", "testpass123");
  await c.check("input[name=terms]");
  await c.click("button[type=submit]");
  await c.waitForURL("**/account");

  // services are gone; expertise is one dropdown, alphabetical, with a box to search or add
  ok((await c.locator("text=Services you’re interested in").count()) === 0, "services question removed");
  await c.click("#f-expertise");
  const options = await c.locator("#f-expertise-list li label").allInnerTexts();
  ok(options.length > 30 && options.join("|") === [...options].sort((x, y) => x.localeCompare(y, "en")).join("|"), "expertise list is alphabetical");
  await c.fill("#f-expertise-search", "leader");
  ok((await c.locator("#f-expertise-list li label").allInnerTexts()).every((o) => o.toLowerCase().includes("leader")), "typing filters the expertise list");
  await c.press("#f-expertise-search", "Escape");

  // a city and several expertise not on the lists, several industries and languages, the new day-rate bands
  await pick(c, "city", "Indore");
  await pick(c, "expertise", "Leadership Development", "Storytelling for Leaders", "Executive Coaching");
  ok((await c.locator("[aria-label='Areas of expertise: selected'] li").count()) === 3, "three expertise chosen in one dropdown");
  // Richa, 4 Dec: up to three
  await c.click("#f-expertise");
  ok(
    (await c.locator("#f-expertise-list label:has-text('Change Management') input").isDisabled()) &&
      (await c.locator("#f-expertise-full").count()) === 1 &&
      (await c.getAttribute("#f-expertise-search", "readonly")) !== null,
    "a fourth expertise can't be chosen",
  );
  await c.press("#f-expertise-search", "Escape");
  await c.click("button[aria-label='Remove Executive Coaching']");
  await c.click("#f-expertise");
  ok(await c.locator("#f-expertise-list label:has-text('Change Management') input").isEnabled(), "removing one frees a place");
  await c.press("#f-expertise-search", "Escape");
  await c.check(`${group("Industries")} label:has-text('Hospitality') input`);
  await c.check(`${group("Industries")} label:has-text('IT & Software') input`);
  await c.fill("#f-industries_other", "Space Tech");
  await c.check(`${group("Languages")} label:has(span:text-is('English')) input`);
  await c.check(`${group("Languages")} label:has(span:text-is('Marathi')) input`);
  await c.fill("#f-languages_other", "French");
  const bands = await c.locator("#f-day_rate_band option").allInnerTexts();
  ok(bands.includes("₹15,000–25,000 / day") && bands.includes("₹75,000–1,00,000 / day") && !bands.includes("₹10,000–15,000 / day") && !bands.includes("Prefer not to say"), "day-rate bands as Richa said on 18 Dec: from ₹15,000, no “Prefer not to say”");
  ok((await c.locator("text=Companies connect with a face").count()) === 1, "photo guidance shown");
  await c.selectOption("#f-day_rate_band", "₹15,000–25,000 / day");
  await c.click("button[value=save]");
  await c.waitForSelector("text=Draft saved");
  ok((await c.innerText("#f-city")) === "Indore", "typed city kept after saving");

  const { data: p } = await db.from("axon_arbor_consultant_profiles").select("city, expertise, industries, languages, day_rate_band").eq("full_name", "Profile Tester (test)").single();
  ok(p.city === "Indore", `city saved: ${p.city}`);
  ok(p.expertise.join("|") === "Leadership Development|Storytelling for Leaders", `expertise saved: ${p.expertise.join(", ")}`);
  ok(p.industries === "Hospitality, IT & Software, Space Tech", `industries saved: ${p.industries}`);
  ok(p.languages === "English, Marathi, French", `languages saved: ${p.languages}`);
  ok(p.day_rate_band === "₹15,000–25,000 / day", `day rate saved: ${p.day_rate_band}`);

  await c.reload();
  await c.waitForSelector("text=Signed in as");
  ok((await c.innerText("#f-city")) === "Indore", "typed city shows after a reload");
  ok((await c.locator("[aria-label='Areas of expertise: selected']").innerText()).includes("Storytelling for Leaders"), "typed expertise shows after a reload");
  await c.click("#f-city");
  ok((await c.locator("#f-city-list label:has-text('Indore') input").isChecked()), "typed city joins the dropdown list, ticked");
  await c.press("#f-city-search", "Escape");
  ok(await c.locator(`${group("Industries")} label:has-text('IT & Software') input`).isChecked(), "ticked industry stays ticked");
  ok((await c.inputValue("#f-languages_other")) === "French", "typed language shows after a reload");

  // submitting with no expertise is caught
  await c.click("#f-expertise");
  await c.click("#f-expertise-list button:text-is('Clear')");
  await c.press("#f-expertise-search", "Escape");
  await c.click("button[value=submit]");
  await c.waitForSelector("#f-expertise-error");
  ok(true, "expertise is required to submit");
  await pick(c, "expertise", "Leadership Development", "Storytelling for Leaders");
  await c.click("button[value=save]");
  await c.waitForSelector("text=Draft saved");

  // attachments: only when the 20261206 migration has run
  const { error: noColumn } = await db.from("axon_arbor_consultant_profiles").select("attachments").limit(1);
  if (noColumn) {
    console.log("SKIP attachments: run supabase/migrations/20261206000000_axon_arbor_consultant_attachments.sql first");
  } else {
    const pdf = "/tmp/e2e-cv.pdf";
    fs.writeFileSync(pdf, "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
    await c.setInputFiles("input[type=file][accept*='pdf'] >> nth=0", pdf);
    await c.waitForSelector("text=Uploaded.");
    await c.fill("input[name=work_sample_link]", "example-test.in/deck");
    await c.click("form:has(input[name=work_sample_link]) button[type=submit]");
    await c.waitForSelector("text=Link added.");
    const { data: att } = await db.from("axon_arbor_consultant_profiles").select("attachments").eq("full_name", "Profile Tester (test)").single();
    ok(att.attachments.length === 2 && att.attachments[0].kind === "cv" && att.attachments[1].url === "https://example-test.in/deck", "CV and a work-sample link saved");
    await c.reload();
    ok((await c.locator("text=e2e-cv.pdf").count()) === 1, "uploaded CV listed after a reload");
  }

  await co.goto(base + "/join/company");
  await co.fill("#f-company_name", "Manager Hotels (test)");
  await pick(co, "industry", "Hospitality");
  await pick(co, "city", "Dubai");
  await co.fill("#f-contact_name", "Rahul Mehta");
  await co.fill("#f-email", ME);
  await co.fill("#f-password", "testpass123");
  await co.check("input[name=terms]");
  await co.click("button[type=submit]");
  await co.waitForURL("**/join/company/thanks");
  const { data: cp } = await db.from("axon_arbor_company_profiles").select("city, industry").eq("company_name", "Manager Hotels (test)").single();
  ok(cp.city === "Dubai" && cp.industry === "Hospitality", `company head office outside the list saved: ${cp.city}`);

  await a.goto(base + "/admin/login");
  await a.fill("input[name=username]", process.env.ADMIN_USERNAME);
  await a.fill("input[name=password]", process.env.ADMIN_PASSWORD);
  await a.click("button[type=submit]");
  await a.waitForURL(base + "/admin");

  await a.goto(base + "/admin/consultants");
  await a.click("[role=tab]:has-text('All')");
  await a.click("button[aria-expanded]:has-text('Profile Tester (test)')");
  await a.waitForSelector("dd:has-text('Storytelling for Leaders')");
  ok((await a.locator("text=Services of interest").count()) === 0, "admin no longer shows services");
  ok((await a.locator("dt:text-is('Take profile down')").count()) === 1 && (await a.locator("dt:text-is('Pause account')").count()) === 1 && (await a.locator("dt:text-is('Delete account')").count()) === 1, "admin explains pause, take down and delete");
  if (!noColumn) ok((await a.locator("button:has-text('e2e-cv.pdf')").count()) === 1, "admin sees the CV");

  // CSV with chosen columns
  await a.click("button:has-text('Download CSV')");
  await a.click("dialog[open] button:text-is('Clear')");
  await a.check("dialog[open] input[name=col_full_name]");
  await a.check("dialog[open] input[name=col_expertise_1]");
  await a.check("dialog[open] input[name=col_city]");
  const [download] = await Promise.all([a.waitForEvent("download"), a.click("dialog[open] button:text-is('Download')")]);
  const csv = fs.readFileSync(await download.path(), "utf8").replace(/^﻿/, "");
  ok(csv.split("\n")[0] === "full_name,city,expertise_1", `CSV has only the chosen columns: ${csv.split("\n")[0]}`);
  ok(csv.includes('"Profile Tester (test)","Indore","Leadership Development"'), "CSV has the consultant's row");

  await a.goto(base + "/admin/companies");
  await a.click("button[aria-expanded]:has-text('Manager Hotels (test)')");
  await a.click("button:has-text('Approve company')");
  await a.click("dialog[open] button:has-text('Approve')");
  await a.waitForSelector("text=Saved");
  await a.goto(base + "/admin/companies");
  await a.click("[role=tab]:has-text('Approved')");
  await a.click("button[aria-expanded]:has-text('Manager Hotels (test)')");
  ok((await a.locator("dd:has-text('Richa Singh')").count()) >= 1, "approved company's account manager is Richa by default");
  await a.click("button:has-text('Change account manager')");
  await a.fill("dialog[open] textarea", "Anita Desai");
  await a.click("dialog[open] button:text-is('Save')");
  await a.waitForSelector("dd:has-text('Anita Desai')");
  ok(true, "admin assigns an account manager");

  await co.goto(base + "/sign-in");
  await co.fill("#f-email", ME);
  await co.fill("#f-password", "testpass123");
  await co.click("form button[type=submit]");
  await co.waitForURL("**/account");
  await co.waitForSelector("text=Your account manager is Anita Desai");
  ok(true, "company sees its account manager");

  await a.click("button:has-text('Change account manager')");
  await a.fill("dialog[open] textarea", "");
  await a.click("dialog[open] button:text-is('Save')");
  await a.waitForSelector("dd:has-text('Not assigned')");
  ok(true, "account manager can be cleared");

  await b.close();
  await cleanup();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch(async (e) => {
  console.error("CRASHED:", e.message);
  await cleanup();
  process.exit(1);
});
