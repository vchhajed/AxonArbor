const fs = require("fs");
const { db, launch } = require("./lib.cjs");
const base = process.env.BASE, log = process.env.MOCK_EMAIL_LOG, xlsx = process.env.IMPORT_FILE;
const CE = "e2e.consultant@example-test.in", ME = "e2e.manager@example-test.in", AD = "e2e.added@example-test.in", EN = "e2e.enquiry@example-test.in";
let fails = 0;
const ok = (cond, msg) => { console.log(cond ? "PASS" : "FAIL", msg); if (!cond) fails++; };
const emails = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).flatMap((l) => JSON.parse(l)) : []);
const sent = (to, subject) => emails().filter((e) => e.to.includes(to) && e.subject.includes(subject));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function cleanup() {
  await db.from("axon_arbor_accounts").delete().like("email", "e2e.%@example-test.in");
  await db.from("axon_arbor_submissions").delete().like("email", "e2e.%@example-test.in");
  await db.from("axon_arbor_rate_limits").delete().like("key", "%example-test.in%");
  await db.from("axon_arbor_trainer_roster").delete().like("slug", "e2e-%");
}

(async () => {
  await cleanup();
  const b = await launch();
  const ctx = () => b.newContext({ viewport: { width: 1280, height: 800 } }).then((c) => c.newPage());
  const c = await ctx(), co = await ctx(), a = await ctx();

  await c.goto(base + "/join/consultant");
  await c.fill("#f-full_name", "Mail Tester (test)");
  await c.fill("#f-email", CE);
  await c.fill("#f-password", "testpass123");
  await c.check("input[name=terms]");
  await c.click("button[type=submit]");
  await c.waitForURL("**/account");

  await co.goto(base + "/join/company");
  await co.fill("#f-company_name", "Mail Hotels (test)");
  await co.fill("#f-contact_name", "Rahul Mehta");
  await co.fill("#f-email", ME);
  await co.fill("#f-password", "testpass123");
  await co.check("input[name=terms]");
  await co.click("button[type=submit]");
  await co.waitForURL("**/join/company/thanks");

  const res = await c.request.post(base + "/api/contact", {
    data: { name: "Asha Rao", organisation: "Test Org", email: EN, message: "Testing the acknowledgement email please." },
  });
  ok(res.ok(), `contact form accepted (${res.status()})`);

  await a.goto(base + "/admin/login");
  await a.fill("input[name=username]", process.env.ADMIN_USERNAME);
  await a.fill("input[name=password]", process.env.ADMIN_PASSWORD);
  await a.click("button[type=submit]");
  await a.waitForURL(base + "/admin");

  // Approve with the account manager in the same step
  await a.goto(base + "/admin/companies");
  await a.click("button[aria-expanded]:has-text('Mail Hotels (test)')");
  await a.click("button:has-text('Approve company')");
  await a.fill("dialog[open] textarea", "Anita Desai");
  await a.click("dialog[open] button:has-text('Approve')");
  await a.waitForSelector("text=Saved");
  const { data: comp } = await db.from("axon_arbor_company_profiles").select("account_manager").eq("email_domain", "example-test.in").single();
  ok(comp.account_manager === "Anita Desai", "account manager set during approval");

  // Add by hand
  await a.goto(base + "/admin/consultants");
  await a.click("button:has-text('Add consultant')");
  await a.fill("dialog[open] input[name=add_name]", "Added Person (test)");
  await a.fill("dialog[open] input[name=add_email]", AD);
  await a.click("dialog[open] button:text-is('Add')");
  await a.waitForSelector("dialog[open] p.font-mono");
  await a.click("dialog[open] button:has-text('Done')");

  await wait(2500);
  ok(sent(CE, "Welcome").length === 1, "consultant gets Welcome");
  ok(sent(ME, "received your registration").length === 1, "company gets Request received");
  ok(sent(EN, "received your message").length === 1, "enquirer gets Request received");
  ok(emails().some((e) => e.subject.startsWith("New enquiry")), "team alert still sent");
  const companyWelcome = sent(ME, "Welcome")[0];
  ok(companyWelcome?.text.includes("Anita Desai") && companyWelcome?.text.includes("/sign-in"), "approved company gets Welcome with manager and sign-in link");
  const invite = sent(AD, "Welcome")[0];
  ok(invite?.text.includes("/set-password?token="), "added consultant gets a set-password link");

  // Set-password link works once
  const link = invite.text.match(/https?:\S+set-password\S+/)[0];
  const n = await ctx();
  await n.goto(link);
  await n.fill("#f-new_password", "short");
  await n.click("form button[type=submit]");
  await n.waitForSelector("form [role=alert]");
  ok((await n.inputValue("#f-new_password")) === "short", "weak password rejected, field kept");
  await n.fill("#f-new_password", "chosenpass123");
  await n.click("form button[type=submit]");
  await n.waitForURL("**/account");
  ok(true, "set-password link signs the person in");
  const n2 = await ctx();
  await n2.goto(link);
  await n2.fill("#f-new_password", "anotherpass123");
  await n2.click("form button[type=submit]");
  await n2.waitForSelector("text=expired or has already been used");
  ok(true, "link can't be reused");

  // Excel import
  await a.goto(base + "/admin/consultants");
  await a.waitForTimeout(2000); // let the page finish loading before choosing a file
  await a.setInputFiles("input[aria-label='Excel template']", xlsx);
  await a.waitForSelector("text=consultants found");
  const found = await a.locator("section[aria-label='Import consultants']").innerText();
  ok(found.includes("5 consultants found"), "reads 5 rows and skips the template example");
  await a.click("button:has-text('Import now')");
  await a.waitForSelector("text=imported,", { timeout: 60000 });
  const out = await a.locator("section[aria-label='Import consultants']").innerText();
  // A city that isn't on the list (Atlantis) now imports: the profile form takes any city under "Other".
  ok(/3\s+imported,\s+2\s+skipped/.test(out), "3 imported, 2 skipped");
  ok(!out.includes("Atlantis") && out.includes("Email isn’t valid") && out.includes("Already has an account"), "each skipped row says why");
  const { data: p } = await db.from("axon_arbor_consultant_profiles").select("full_name, profile_status, expertise, services_of_interest, consent, city").eq("full_name", "Import Good (test)").single();
  ok(p.profile_status === "pending" && p.city === "Mumbai" && p.expertise[0] === "Corporate Finance" && p.services_of_interest.length === 2 && p.consent === true, "imported profile waits for review with its details");
  await wait(2000);
  ok(sent("e2e.import1@example-test.in", "").length === 0, "importing emails nobody");

  // Approving an imported consultant sends "your page is live" with a set-password link (18 Dec)
  await a.goto(base + "/admin/consultants");
  await a.click("button[aria-expanded]:has-text('Import Good (test)')");
  await a.click("button:text-is('Publish')");
  ok((await a.locator("dialog[open]").innerText()).includes("set their password"), "publish dialog says the email goes out");
  await a.click("dialog[open] button:text-is('Publish')");
  await a.waitForSelector("dialog[open]", { state: "detached" });
  await wait(2500);
  const live = sent("e2e.import1@example-test.in", "page is live");
  ok(live.length === 1 && live[0].text.includes("/set-password?token=") && live[0].text.includes("/consultants/import-good-test"), "page-live email has the page and set-password links");
  const pageRes = await a.request.get(base + "/consultants/import-good-test");
  const pageHtml = await pageRes.text();
  ok(pageHtml.includes("Import Good (test)") && !pageHtml.includes("e2e.import1@example-test.in"), "public page shows the consultant without contact details");

  // Resend invite, then it stops once they've signed in
  await a.goto(base + "/admin/consultants");
  await a.click("[role=tab]:has-text('Live')");
  await a.click("button[aria-expanded]:has-text('Import Good (test)')");
  await a.click("button:has-text('Resend invite')");
  await a.click("dialog[open] button:has-text('Send email')");
  await a.waitForSelector("dialog[open]", { state: "detached" });
  await wait(1500);
  ok(sent("e2e.import1@example-test.in", "page is live").length === 2, "resend invite sends it again");

  // Imported network (18 Dec): add a missing email, create the account, nobody emailed until approval
  await db.from("axon_arbor_trainer_roster").insert({
    slug: "e2e-roster-person",
    full_name: "Roster Person (test)",
    city: "Pune",
    specialities: ["Executive Coaching", "Leadership Development", "Team Coaching", "Public Speaking"],
    years_experience: "12+ years",
    key_clients: "Test Bank",
  });
  await a.goto(base + "/admin/consultants");
  await a.click("summary:has-text('Show the list')");
  const box = a.getByLabel("Email for Roster Person (test)");
  await box.fill("e2e.roster@example-test.in");
  await box.press("Enter");
  await a.waitForSelector("li button[aria-expanded]:has-text('Roster Person (test)')", { timeout: 20000 });
  ok((await a.getByLabel("Email for Roster Person (test)").count()) === 0, "saving the email creates the account and moves them into the list");
  const { data: rp } = await db.from("axon_arbor_consultant_profiles").select("profile_status, consent, expertise, years_experience, notable_clients, account_id").eq("full_name", "Roster Person (test)").single();
  ok(rp.profile_status === "pending" && rp.consent === true && rp.expertise.length === 3 && rp.years_experience === 12 && rp.notable_clients === "Test Bank", "account created from the network entry, waiting for review, first 3 areas");
  const { data: rr } = await db.from("axon_arbor_trainer_roster").select("account_id").eq("slug", "e2e-roster-person").single();
  ok(rr.account_id === rp.account_id, "network entry linked to the account");
  await wait(1500);
  ok(sent("e2e.roster@example-test.in", "").length === 0, "creating the account emails nobody");

  // One list with a filter
  await a.selectOption("select[aria-label='Who added them']", "self");
  ok((await a.locator("button[aria-expanded]:has-text('Roster Person (test)')").count()) === 0, "filter: signed up themselves hides them");
  await a.selectOption("select[aria-label='Who added them']", "team");
  ok((await a.locator("button[aria-expanded]:has-text('Roster Person (test)')").count()) === 1, "filter: added by Axon Arbor shows them");

  // Admin edits details (no re-review)
  await a.click("button[aria-expanded]:has-text('Roster Person (test)')");
  await a.click("a:has-text('Edit details')");
  await a.waitForURL("**/admin/consultants/" + rp.account_id);
  await a.fill("#f-certifications", "ICF-PCC (test)");
  await a.click("button:has-text('Save changes')");
  await a.waitForSelector("text=Saved.");
  const { data: edited } = await db.from("axon_arbor_consultant_profiles").select("certifications, profile_status").eq("account_id", rp.account_id).single();
  ok(edited.certifications === "ICF-PCC (test)" && edited.profile_status === "pending", "admin edit saves without changing the status");

  await b.close();
  await cleanup();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch(async (e) => {
  console.error("CRASHED:", e.message);
  await cleanup();
  process.exit(1);
});
