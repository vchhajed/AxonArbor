// Loaded into the test server only: records emails instead of sending them, and stands in for Gemini.
const fs = require("fs");
const log = process.env.MOCK_EMAIL_LOG;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith("https://api.resend.com/")) {
    fs.appendFileSync(log, init.body + "\n");
    return new Response(JSON.stringify({ id: "mock" }), { status: 200 });
  }
  if (String(url).startsWith("https://generativelanguage.googleapis.com/")) {
    fs.appendFileSync(process.env.MOCK_AI_LOG, init.body + "\n");
    const sent = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text);
    // Only requests titled "AI TEST" get an answer; every other one shows the fallback to the rules.
    if (!sent.request.title.includes("AI TEST")) return new Response("mock: AI unavailable", { status: 503 });
    const [first, second] = sent.consultants;
    const matches = [
      { id: first.id, fit: 91, reason: "AI TEST: has run leadership programmes for hotel managers.", note: "AI TEST NOTE: check the budget." },
      { id: "not-a-consultant-we-sent", fit: 99, reason: "made up", note: "" },
      ...(second ? [{ id: second.id, fit: 40, reason: "weak fit", note: "" }] : []),
    ];
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ matches }) }] } }] }), { status: 200 });
  }
  return realFetch(url, init);
};
