import { siteUrl } from "@/content/site";

/*
 * The branded HTML version of an account email (Richa, 10 Dec: emails should
 * stand out). Built from the plain-text wording, so the two never differ:
 * each paragraph becomes a paragraph, and a paragraph ending in ": <link>"
 * becomes the sentence plus a button. Tables and inline styles, for email apps.
 */

const INK = "#000000";
const AMBER = "#ffc107";
const PAPER = "#ffffff";
const GREY = "#555555";
const LINE = "#dedede";
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "Arial, Helvetica, sans-serif";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The button's wording, from where the link goes. */
function buttonLabel(url: string): string {
  const path = url.replace(/^https?:\/\/[^/]+/, "");
  if (path.startsWith("/admin")) return "Open in admin";
  if (path.startsWith("/sign-in")) return "Sign in";
  if (path.startsWith("/set-password")) return "Choose a password";
  if (path.startsWith("/confirm-email")) return "Confirm your email";
  if (path.startsWith("/account")) return "Open your account";
  return "Open";
}

const paragraph = (html: string) => `<p style="margin:0 0 18px;font-family:${SANS};font-size:16px;line-height:1.6;color:${INK}">${html}</p>`;

const button = (url: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 24px"><tr><td style="background:${AMBER}">` +
  `<a href="${escape(url)}" style="display:inline-block;padding:13px 26px;font-family:${SANS};font-size:15px;font-weight:bold;color:${INK};text-decoration:none">${buttonLabel(url)} &rarr;</a>` +
  `</td></tr></table>`;

/** Plain text in, branded HTML out. */
export function emailHtml(subject: string, text: string): string {
  const blocks = text.split(/\n{2,}/).map((block, i, all) => {
    const linked = block.match(/^([\s\S]*?):?\s*(https?:\/\/\S+)$/);
    const body = (s: string) => escape(s).replace(/\n/g, "<br>");
    if (linked) {
      // The sentence stays exactly as written (approved wording), with the button after it.
      const sentence = block.slice(0, block.lastIndexOf(linked[2])).trim();
      return (sentence ? paragraph(body(sentence)) : "") + button(linked[2]);
    }
    // The sign-off is the last paragraph.
    if (i === all.length - 1 && all.length > 1 && !/[.?!:]$/.test(block.trim())) {
      return `<p style="margin:8px 0 0;font-family:${SERIF};font-size:17px;font-style:italic;color:${INK}">${body(block)}</p>`;
    }
    return paragraph(body(block));
  });

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#efefef">
<span style="display:none;max-height:0;overflow:hidden">${escape(text.split("\n")[0].slice(0, 120))}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efefef"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${PAPER}">
<tr><td style="background:${INK};padding:28px 32px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:14px"><img src="${siteUrl}/brand/logo.png" width="40" height="38" alt="" style="display:block;border:0"></td>
<td style="font-family:${SERIF};font-size:22px;letter-spacing:3px;color:${PAPER}">AXON ARBOR</td>
</tr></table>
</td></tr>
<tr><td style="height:4px;background:${AMBER};font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:36px 32px 28px">
${blocks.join("\n")}
</td></tr>
<tr><td style="padding:20px 32px 28px;border-top:1px solid ${LINE};font-family:${SANS};font-size:12px;line-height:1.6;color:${GREY}">
Axon Arbor &middot; A curated network of coaches and facilitators<br>
<a href="${siteUrl}" style="color:${GREY}">axonarbor.in</a>
</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}
