// The Monday email's words and layout: one picture, one story, two more headlines, one button. No company is ever named here.
import { SITE_URL } from "@/lib/site";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
type Piece = { slug: string; title: string; dek: string | null; externalUrl: string | null };
const link = (a: Piece) => a.externalUrl || `${SITE_URL}/articles/${a.slug}`;

/** A headline cut at its colon or first full stop when what comes before it stands on its own. */
export function shortTitle(t: string) {
  const m = t.match(/^(.{24,}?)(?:: |(?<!\b(?:Ltd|Pvt|Rs|Cr|No|vs|Inc|Co))\. (?=[A-Z]))/);
  return m ? m[1] : t;
}
/** The first sentence of the summary ("5.5%" and "Rs. 50" do not end one). */
export const firstLine = (dek: string | null) => (dek ? dek.match(/^.*?[a-z0-9)%][.?!](?=\s+[A-Z]|$)/)?.[0] ?? dek : "");

const SERIF = "font-family:Georgia,'Times New Roman',serif";
export function weeklyBody(pieces: Piece[], cta: { label: string; href: string }) {
  const [lead, ...rest] = pieces;
  const more = rest.slice(0, 2).map((a) => `<tr><td style="border-top:1px solid #e3e7ef;padding:16px 0"><a href="${esc(link(a))}" style="color:#0b1730;text-decoration:none;font-size:17px;line-height:1.4;font-weight:bold">${esc(shortTitle(a.title))}&nbsp;<span style="color:#c98a12">&rarr;</span></a></td></tr>`).join("");
  return `<a href="${esc(link(lead))}" style="text-decoration:none"><img src="${SITE_URL}/mail/bell.jpg" width="532" alt="A gold bell" style="display:block;width:100%;height:auto;border:0;border-radius:14px;margin:0 0 22px"></a>
<h1 style="margin:0 0 12px;${SERIF};font-size:27px;line-height:1.25;font-weight:bold"><a href="${esc(link(lead))}" style="color:#0b1730;text-decoration:none">${esc(shortTitle(lead.title))}</a></h1>
<p style="margin:0 0 20px;font-size:17px;line-height:1.55;color:#3b4663">${esc(firstLine(lead.dek))}</p>
<p style="margin:0 0 28px"><a href="${esc(link(lead))}" style="display:inline-block;background:#f5b72e;color:#0b1730;padding:14px 26px;border-radius:12px;text-decoration:none;font-weight:bold;font-size:16px">Read it</a></p>
${more ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px">${more}</table>` : ""}
<p style="margin:0;border-top:1px solid #e3e7ef;padding:18px 0 4px;font-size:16px"><a href="${esc(cta.href)}" style="color:#0b1730;font-weight:bold">${esc(cta.label)}</a></p>`;
}
