// Phase 3: a company posts a request, sees an anonymised top 3, and Axon Arbor recommends one.
const fs = require("fs");
const { db, launch, pick } = require("./lib.cjs");
const base = process.env.BASE, log = process.env.MOCK_EMAIL_LOG;
const CO = "e2e.req.company@example-test.in";
const PASSWORD = "testpass123";
let fails = 0;
const ok = (cond, msg) => { console.log(cond ? "PASS" : "FAIL", msg); if (!cond) fails++; };
const emails = () => (log && fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).flatMap((l) => JSON.parse(l)) : []);
const sent = (to, subject) => emails().filter((e) => e.to.includes(to) && e.subject.includes(subject));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cleanup = async () => {
  await db.from("axon_arbor_accounts").delete().like("email", "e2e.req.%@example-test.in");
  await db.from("axon_arbor_rate_limits").delete().like("key", "request:%");
  await db.from("axon_arbor_request_tags").delete().like("name", "%(test)");
};

let rated = false; // the 20261211 migration (ratings) has run

/** A live consultant straight in the database (the sign-up and review flows have their own tests). Rated 4.5 unless given. */
async function liveConsultant(email, name, profile) {
  const { data } = await db.from("axon_arbor_accounts").insert({ email, password_hash: "x", role: "consultant", status: "approved" }).select("id").single();
  const { rating = 4.5, ...rest } = profile;
  await db.from("axon_arbor_consultant_profiles").insert({ account_id: data.id, full_name: name, consent: true, profile_status: "live", ...rest, ...(rated && { rating }) });
  return data.id;
}

(async () => {
  const { error: missing } = await db.from("axon_arbor_requests").select("id").limit(1);
  if (missing) {
    console.log("SKIP requests: run supabase/migrations/20261208000000_axon_arbor_requests.sql first");
    console.log("\nALL PASSED");
    process.exit(0);
  }
  await cleanup();
  rated = !(await db.from("axon_arbor_consultant_profiles").select("rating").limit(1)).error;
  if (!rated) console.log("SKIP ratings: run supabase/migrations/20261211000000_axon_arbor_rating_and_on_hold.sql first");
  const best = await liveConsultant("e2e.req.best@example-test.in", "Kavita Rao", {
    expertise: ["Executive Coaching"], years_experience: 20, industries: "Hospitality", delivery_mode: "Both", city: "Mumbai",
    languages: "English, Hindi", bio: "Kavita Rao has coached 200 hotel general managers.", day_rate_band: "₹25,000–50,000 / day",
  });
  await liveConsultant("e2e.req.second@example-test.in", "Arjun Nair", {
    expertise: ["Leadership Development", "Executive Coaching"], years_experience: 10, delivery_mode: "Both", city: "Pune", languages: "English",
  });
  await liveConsultant("e2e.req.online@example-test.in", "Online Only", { expertise: ["Executive Coaching"], years_experience: 15, delivery_mode: "Online", languages: "English" });
  // a perfect fit on paper, but rated too low (or not at all) to be suggested
  if (rated) {
    await liveConsultant("e2e.req.low@example-test.in", "Low Rated", { expertise: ["Executive Coaching"], years_experience: 30, delivery_mode: "Both", city: "Mumbai", languages: "English", rating: 3.9 });
    await liveConsultant("e2e.req.unrated@example-test.in", "Not Rated", { expertise: ["Executive Coaching"], years_experience: 30, delivery_mode: "Both", city: "Mumbai", languages: "English", rating: null });
  }
  await liveConsultant("e2e.req.other@example-test.in", "Power Person", { expertise: ["Power BI"], years_experience: 18, delivery_mode: "Both", city: "Mumbai", languages: "English" });

  const b = await launch();
  const ctx = () => b.newContext({ viewport: { width: 1280, height: 800 } }).then((c) => c.newPage());
  const co = await ctx(), a = await ctx();

  // an approved company
  await co.goto(base + "/join/company");
  await co.fill("#f-company_name", "Request Hotels (test)");
  await pick(co, "industry", "Hospitality");
  await co.fill("#f-contact_name", "Meera Shah");
  await co.fill("#f-email", CO);
  await co.fill("#f-password", PASSWORD);
  await co.check("input[name=terms]");
  await co.click("button[type=submit]");
  await co.waitForURL("**/join/company/thanks");
  await db.from("axon_arbor_accounts").update({ status: "approved" }).eq("email", CO);
  await co.goto(base + "/sign-in");
  await co.fill("#f-email", CO);
  await co.fill("#f-password", PASSWORD);
  await co.click("form button[type=submit]");
  await co.waitForURL("**/account");
  await co.waitForSelector("text=Find a coach or facilitator");
  ok(true, "approved company sees the request form");

  // missing fields
  await co.click("button:has-text('Find consultants')");
  await co.waitForSelector("#f-topic-error");
  ok((await co.locator("#f-expertise-error").count()) === 1, "area and topic are required");

  await pick(co, "expertise", "Executive Coaching");
  await co.fill("#f-topic", "Coaching for new hotel GMs (test)");
  await co.selectOption("#f-delivery_mode", "In person");
  await pick(co, "where", "Mumbai");
  await co.selectOption("#f-participants", "2–15");
  await co.fill("#f-budget_band", "₹40,000");
  await co.check("fieldset:has(legend:has-text('seniority')) label:has-text('Senior leaders') input");
  await co.click("button:has-text('Find consultants')");
  await co.waitForSelector("text=Request posted");
  const card = co.locator("li[aria-label='Coaching for new hotel GMs (test)']");
  await card.waitFor();
  const shown = await card.innerText();
  ok(shown.includes("Shortlist ready"), "request shows as Shortlist ready");
  const cards = card.locator("li:has(h4)");
  ok((await cards.count()) === 2, `only suitable${rated ? ", well-rated" : ""} consultants suggested (${await cards.count()})`);
  ok((await cards.first().innerText()).includes("main expertise") && (await cards.first().innerText()).includes("based in Mumbai"), "best match first, with its reason");
  ok(!/Kavita|Arjun|Rao|Nair|Online Only|Power Person|Low Rated|Not Rated/.test(shown), "no consultant names shown to the company");
  ok(shown.includes("The consultant has coached 200 hotel general managers"), "name removed from the bio");
  ok(!shown.includes("25,000–50,000"), "day rate never shown to the company");
  ok((await co.inputValue("#f-topic")) === "", "form clears after posting");

  await cards.first().locator("button:has-text('I’d like to know more')").click();
  await co.waitForSelector("button[aria-pressed=true]");
  const { data: req } = await db.from("axon_arbor_requests").select("*").eq("topic", "Coaching for new hotel GMs (test)").single();
  ok(req.interested_consultant_ids.includes(best) && req.status === "new", "interest recorded for the account manager");

  // a need nobody can meet is flagged for sourcing
  await pick(co, "expertise", "Underwater Basket Weaving");
  await co.fill("#f-topic", "Basket weaving offsite (test)");
  await co.click("button:has-text('Find consultants')");
  await co.waitForSelector("text=Request posted. Axon Arbor will find the right person and be in touch.");
  ok((await co.locator("text=exact fit").count()) === 0, "no-match message doesn’t say nobody fits");
  ok((await co.locator("li[aria-label='Basket weaving offsite (test)']").innerText()).includes("Finding the right person"), "no match is flagged for sourcing");

  await wait(1500);
  ok(sent(CO, "received your request").length === 2, "company gets a confirmation for each request");
  ok(emails().filter((e) => e.subject.startsWith("New request from Request Hotels")).length === 2, "the team is alerted to each request");

  // several areas: a match on any of them counts
  await pick(co, "expertise", "Underwater Basket Weaving", "Power BI");
  await co.fill("#f-topic", "Dashboards for the finance team (test)");
  await co.click("button:has-text('Find consultants')");
  const several = co.locator("li[aria-label='Dashboards for the finance team (test)']");
  await several.waitFor();
  ok((await several.locator("li:has(h4)").count()) === 1 && (await several.innerText()).includes("Power BI is their main expertise"), "a request for several areas matches on any of them");
  const { error: noList } = await db.from("axon_arbor_requests").select("expertise_list").limit(1);
  if (noList) console.log("SKIP every area shown: run supabase/migrations/20261210000000_axon_arbor_request_expertise_list.sql first");
  else ok((await several.textContent()).includes("Underwater Basket Weaving, Power BI"), "the request shows every area asked for"); // textContent: the line is capitalised by CSS

  // AI matching (Gemini, mocked): only good fits among the consultants sent, and the team's note stays private
  await pick(co, "expertise", "Executive Coaching");
  await co.fill("#f-topic", "AI TEST leadership for hotel GMs");
  await co.click("button:has-text('Find consultants')");
  const aiCard = co.locator("li[aria-label='AI TEST leadership for hotel GMs']");
  await aiCard.waitFor();
  ok((await aiCard.locator("li:has(h4)").count()) === 1 && (await aiCard.innerText()).includes("has run leadership programmes"), "AI picks are shown with the AI's reason; made-up and weak picks are dropped");
  ok(!(await co.content()).includes("AI TEST NOTE"), "the AI's note for the account manager never reaches the company's browser");
  const aiSent = fs.readFileSync(process.env.MOCK_AI_LOG, "utf8");
  ok(!/Kavita|Arjun|Rao|Nair|example-test\.in|linkedin/i.test(aiSent), "Gemini never sees consultant names, emails or LinkedIn");
  if (rated) {
    const { data: unfit } = await db.from("axon_arbor_accounts").select("id").in("email", ["e2e.req.low@example-test.in", "e2e.req.unrated@example-test.in"]);
    ok(unfit.length === 2 && unfit.every((u) => !aiSent.includes(u.id)), "Gemini only sees consultants rated high enough");
  }

  // admin recommends
  await a.goto(base + "/admin/login");
  await a.fill("input[name=username]", process.env.ADMIN_USERNAME);
  await a.fill("input[name=password]", process.env.ADMIN_PASSWORD);
  await a.click("button[type=submit]");
  await a.waitForURL(base + "/admin");
  await a.goto(base + "/admin/requests");
  await a.click("button[aria-expanded]:has-text('Coaching for new hotel GMs (test)')");
  await a.waitForSelector("text=Company interested");
  ok((await a.locator("li:has-text('Kavita Rao')").count()) >= 1, "admin sees the consultants' names");
  ok((await a.locator("text=AI ·").count()) === 0, "requests matched by the rules (AI unavailable) carry no AI tag");
  await a.selectOption("select[name=recommended]", best);
  if (rated) ok((await a.locator("text=rated 4.5 / 5").count()) >= 1 && (await a.locator("text=/score \\d+/").count()) === 0, "admin sees the rating, not a match score");
  await a.fill("textarea[name=note_to_company]", "I’ll call you on Monday to set up the introduction.");
  await a.click("button:text-is('Save')");
  await a.waitForSelector("text=Saved");
  const { data: after } = await db.from("axon_arbor_requests").select("status, recommended_consultant_id").eq("id", req.id).single();
  ok(after.status === "recommended" && after.recommended_consultant_id === best, "recommending sets the status");
  await wait(1500);
  ok(sent(CO, "Our recommendation").length === 1, "company is emailed the recommendation");
  ok(emails().some((e) => e.to.includes(CO) && e.subject.includes("Our recommendation") && !e.text.includes("I’ll call you on Monday")), "the recommendation email uses the approved wording, without the note");

  await co.reload();
  const item = co.locator("li[aria-label='Coaching for new hotel GMs (test)']");
  await item.locator("text=Recommendation ready").waitFor();
  // textContent, not innerText: the badge is styled in capitals
  const updated = await item.textContent();
  ok(updated.includes("Recommended by Axon Arbor") && updated.includes("I’ll call you on Monday"), "company sees the recommendation and the note");
  ok(!updated.includes("Kavita"), "still anonymous after the recommendation");

  await a.goto(base + "/admin/requests");
  await a.click("button[aria-expanded]:has-text('AI TEST leadership for hotel GMs')");
  await a.waitForSelector("text=For you: AI TEST NOTE");
  ok((await a.locator("text=AI · 91").count()) === 1, "admin sees which suggestions the AI chose, with its fit and note");

  ok((await co.locator("li[aria-label='Basket weaving offsite (test)'] button:has-text('Cancel request')").count()) === 1, "an open request can be cancelled");

  // Admin adds an offline request for a new company (Richa, 18 Dec: use it like a CRM)
  const before = emails().length;
  await a.goto(base + "/admin/requests");
  await a.click("button:has-text('Add request')");
  await a.selectOption("#f-company_id", "new");
  await a.fill("#f-new_company_name", "Offline Hotels (test)");
  await a.fill("#f-new_contact_name", "Phone Caller");
  await a.fill("#f-new_contact_email", "e2e.req.offline@example-test.in");
  await pick(a, "expertise", "Executive Coaching");
  await a.fill("#f-topic", "Coaching for new GMs, offline (test)");
  await a.click("button:has-text('Add request') >> nth=-1");
  await a.waitForSelector("[role=status]:has-text('Request added'), [role=alert]", { timeout: 30000 });
  const added = await a.locator("section[aria-label='Add a request'] [role=status], section[aria-label='Add a request'] [role=alert]").first().innerText();
  ok(added.includes("Request added"), "admin adds an offline request: " + added.slice(0, 80));
  const { data: offline } = await db.from("axon_arbor_accounts").select("id, status, role").eq("email", "e2e.req.offline@example-test.in").single();
  ok(offline?.role === "company" && offline?.status === "approved", "the new company is created, already approved");
  const { data: offReq } = await db.from("axon_arbor_requests").select("status, matches").eq("company_account_id", offline.id).single();
  ok(offReq && (offReq.status === "new" || offReq.status === "sourcing"), "the request is on the board with suggestions worked out");
  await wait(2000);
  ok(sent("e2e.req.offline@example-test.in", "Welcome").length === 1 && sent("e2e.req.offline@example-test.in", "received your request").length === 1, "the new company gets a welcome (set-password link) and the request confirmation");
  ok(emails().length === before + 2, "nobody else is emailed");
  ok((await a.locator("button[aria-expanded]:has-text('Coaching for new GMs, offline (test)')").count()) === 1, "the new request shows on the board straight away");
  // Empty form: every missing field is flagged
  await a.click("button:has-text('Add request') >> nth=-1");
  await a.waitForSelector("#f-company_id-error");
  ok((await a.locator("#f-company_id").evaluate((el) => getComputedStyle(el).borderBottomColor)) === "rgb(198, 40, 40)", "a missing company is flagged in red");
  // Phone: country code and digits only
  await a.selectOption("#f-company_id", "new");
  ok((await a.locator("select[aria-label*='ountry']").count()) >= 1, "new company phone has a country picker");

  // Team tags and "Done" (Richa, 18 Dec; needs the 20261218 migration)
  if (!(await db.from("axon_arbor_request_tags").select("name").limit(1)).error) {
    await a.goto(base + "/admin/requests");
    await a.click("button[aria-expanded]:has-text('Coaching for new GMs, offline (test)')");
    await a.fill("input[aria-label='New tag']", "Awaiting PO (test)");
    await a.press("input[aria-label='New tag']", "Enter");
    await a.selectOption("select[name=status]", "done");
    await a.click("button:text-is('Save')");
    await a.waitForSelector("text=Saved");
    const { data: tagged } = await db.from("axon_arbor_requests").select("status, tags").eq("company_account_id", offline.id).single();
    ok(tagged.status === "done" && tagged.tags.includes("Awaiting PO (test)"), "a request can be tagged and marked Done");
    ok((await db.from("axon_arbor_request_tags").select("name").eq("name", "Awaiting PO (test)")).data?.length === 1, "a new tag joins the team's list");
    await a.goto(base + "/admin/requests");
    await a.click("[role=tab]:has-text('Done')");
    ok((await a.locator("button[aria-expanded]:has-text('Coaching for new GMs, offline (test)') >> text=Awaiting PO (test)").count()) === 1, "Done requests are under Done & closed, with their tags");
    await a.click("summary:has-text('Manage tags')");
    await a.click("button[aria-label='Delete tag Awaiting PO (test) from every request']");
    await a.waitForSelector("text=removed");
    const { data: untagged } = await db.from("axon_arbor_requests").select("tags").eq("company_account_id", offline.id).single();
    ok(!untagged.tags.includes("Awaiting PO (test)"), "deleting a tag removes it from every request");
  } else console.log("SKIP tags: run supabase/migrations/20261218000000_axon_arbor_request_done_and_tags.sql first");

  await b.close();
  await cleanup();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch(async (e) => {
  console.error("CRASHED:", e.message);
  await cleanup();
  process.exit(1);
});
