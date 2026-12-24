import type { Metadata } from "next";
import { siteUrl } from "@/content/site";
import { requireAdmin } from "@/lib/admin/auth";
import { emailHtml } from "@/lib/email/layout";
import * as m from "@/lib/email/messages";
import { emailsEnabled } from "@/lib/email/send";

export const metadata: Metadata = { title: "Emails" };

const url = (path: string) => `${siteUrl}${path}`;
const topic = "Two-day leadership workshop for new managers";

/** Every account email with sample details, in the order people receive them. */
const EMAILS: { who: string; when: string; email: { subject: string; text: string } }[] = [
  { who: "Company", when: "Registers", email: m.companyRequestReceived("Meera Shah", url("/confirm-email?token=sample")) },
  { who: "Company", when: "Is approved", email: m.companyWelcome("Meera Shah", "Request Hotels", url("/sign-in"), "Richa Singh") },
  { who: "Consultant", when: "Signs up", email: m.consultantWelcome("Kavita Rao", url("/account")) },
  { who: "Consultant or company", when: "Is added by the team", email: m.invitedWelcome("Kavita Rao", url("/set-password?token=sample")) },
  {
    who: "Consultant added by the team",
    when: "Their profile is made live",
    email: m.pageLive("Kavita Rao", url("/consultants/kavita-rao"), url("/set-password?token=sample")),
  },
  { who: "Anyone", when: "Forgets their password", email: m.passwordReset(url("/set-password?token=sample")) },
  { who: "Visitor", when: "Sends the contact form", email: m.enquiryReceived("Meera Shah") },
  { who: "Company", when: "Posts a request with matches", email: m.requestPosted("Meera Shah", topic, 3, url("/account")) },
  { who: "Company", when: "Posts a request with no match", email: m.requestPosted("Meera Shah", topic, 0, url("/account")) },
  {
    who: "Company",
    when: "Is recommended a consultant",
    email: m.requestRecommended("Meera Shah", topic, url("/account")),
  },
  { who: "Company", when: "Gets a note from the account manager", email: m.requestNote("Meera Shah", topic, "The consultant is free in the second half of January.", url("/account")) },
  { who: "Axon Arbor team", when: "A company posts a request", email: m.newRequestAlert("Request Hotels", topic, 0, url("/admin/requests")) },
];

export default async function EmailsPage() {
  await requireAdmin();
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-serif text-4xl tracking-tight">Emails</h1>
      <p className="mt-2 text-grey-600">
        Every email the platform sends, with sample details. {emailsEnabled() ? "Emails are switched on." : "Emails are switched off until the wording is approved (ACCOUNT_EMAILS=on)."}
      </p>
      <ol className="mt-8 space-y-10">
        {EMAILS.map(({ who, when, email }, i) => (
          <li key={i} aria-label={email.subject}>
            <p className="eyebrow text-grey-500">
              {i + 1}. To: {who} · When: {when}
            </p>
            <p className="mt-1 font-medium">Subject: {email.subject}</p>
            <iframe title={`Preview: ${email.subject}`} srcDoc={emailHtml(email.subject, email.text)} sandbox="" className="mt-3 h-[34rem] w-full border border-grey-200 bg-paper" />
          </li>
        ))}
      </ol>
    </div>
  );
}
