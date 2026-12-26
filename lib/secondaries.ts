import "server-only";
import { eq } from "drizzle-orm";
import { cachedPublic } from "@/lib/cache";
import { getDb } from "@/lib/db";
import { settings } from "@/db/schema";
import { esc } from "@/lib/render";

// Secondaries: existing shares in well-known unlisted companies, on /deals and the home page. The company's name is open to
// everyone (Pratik, 26 Dec 2026); MIS and detailed financials go out only under an NDA. The names live in the database
// (setting "secondaries"): remove an id there to take that card down, empty it to hide the section.
// Never add the seller, a price, a minimum or a fee here.
type Item = { id: string; title: string; sector: string; art: string };
const ITEMS: Item[] = [
  { id: "milk", title: "Milk and groceries at the door", sector: "Consumer · daily subscription", art: "<svg viewBox=\"0 0 400 175\" preserveAspectRatio=\"xMidYMid meet\"><path class=\"i\" d=\"M40 150 H360\"/><path class=\"b f\" d=\"M150 150 V84 L162 62 V44 H190 V62 L202 84 V150 Z\"/><path class=\"i\" d=\"M158 36 H194 V44 H158 Z M150 104 H202\"/><path class=\"i\" d=\"M228 150 V98 H276 V150 M228 98 L236 82 H268 L276 98 M240 118 H264\"/><path class=\"i\" d=\"M96 150 V120 Q96 108 108 108 H118 Q130 108 130 120 V150 M96 128 H130\"/><path class=\"b\" d=\"M300 66 V78 M294 72 H306\"/></svg>" },
  { id: "ring", title: "Everyday fine jewellery", sector: "Consumer · stores and online", art: "<svg viewBox=\"0 0 400 175\" preserveAspectRatio=\"xMidYMid meet\"><path class=\"i\" d=\"M40 150 H360\"/><circle class=\"i\" cx=\"200\" cy=\"108\" r=\"38\"/><circle class=\"i\" cx=\"200\" cy=\"108\" r=\"30\"/><path class=\"b f\" d=\"M180 40 H220 L232 54 L200 80 L168 54 Z\"/><path class=\"b\" d=\"M168 54 H232 M188 40 L184 54 L200 80 L216 54 L212 40\"/><path class=\"i\" d=\"M66 46 Q92 128 118 46\"/><circle class=\"b f\" cx=\"92\" cy=\"98\" r=\"8\"/><path class=\"b\" d=\"M280 56 V70 M273 63 H287 M306 96 V106 M301 101 H311\"/><path class=\"i\" d=\"M270 150 V128 H330 V150\"/></svg>" },
  { id: "food", title: "Restaurant and kitchen brands", sector: "Food · delivery and outlets", art: "<svg viewBox=\"0 0 400 175\" preserveAspectRatio=\"xMidYMid meet\"><path class=\"i\" d=\"M40 150 H360\"/><path class=\"b f\" d=\"M136 132 A64 64 0 0 1 264 132 Z\"/><path class=\"i\" d=\"M124 132 H276 V142 H124 Z\"/><circle class=\"b\" cx=\"200\" cy=\"60\" r=\"7\"/><path class=\"i\" d=\"M176 46 Q170 36 176 26 M224 46 Q230 36 224 26\"/><path class=\"i\" d=\"M76 150 V108 H108 V150 M72 108 H112 M84 108 V96 H100 V108\"/><path class=\"i\" d=\"M298 150 L304 100 H336 L342 150 M308 100 Q320 78 332 100\"/></svg>" },
  { id: "case", title: "Travel luggage", sector: "Consumer · stores and online", art: "<svg viewBox=\"0 0 400 175\" preserveAspectRatio=\"xMidYMid meet\"><path class=\"i\" d=\"M40 150 H360\"/><rect class=\"b f\" x=\"158\" y=\"58\" width=\"78\" height=\"84\" rx=\"10\"/><path class=\"i\" d=\"M180 58 V30 H214 V58 M176 74 V126 M197 74 V126 M218 74 V126 M172 142 V150 M222 142 V150\"/><rect class=\"i\" x=\"262\" y=\"98\" width=\"62\" height=\"46\" rx=\"8\"/><path class=\"i\" d=\"M282 98 V88 H304 V98 M262 118 H324\"/><path class=\"i\" d=\"M60 72 L112 56 L122 60 L98 76 L104 92 L96 94 L84 80 L66 84 Z\"/></svg>" },
  { id: "pet", title: "Pet care", sector: "Consumer · app and clinics", art: "<svg viewBox=\"0 0 400 175\" preserveAspectRatio=\"xMidYMid meet\"><path class=\"i\" d=\"M40 150 H360\"/><path class=\"b f\" d=\"M200 86 C182 86 166 108 170 124 C174 138 188 132 200 132 C212 132 226 138 230 124 C234 108 218 86 200 86 Z\"/><ellipse class=\"b f\" cx=\"164\" cy=\"84\" rx=\"10\" ry=\"14\"/><ellipse class=\"b f\" cx=\"186\" cy=\"64\" rx=\"10\" ry=\"15\"/><ellipse class=\"b f\" cx=\"214\" cy=\"64\" rx=\"10\" ry=\"15\"/><ellipse class=\"b f\" cx=\"236\" cy=\"84\" rx=\"10\" ry=\"14\"/><path class=\"i\" d=\"M78 150 L86 122 H124 L132 150 M90 132 H120\"/><path class=\"i\" d=\"M288 150 V104 H336 V150 M304 118 V136 M295 127 H313 M288 104 L312 86 L336 104\"/></svg>" },
];
export const SECONDARY_IDS = ITEMS.map((x) => x.id);

const stored = cachedPublic(async () => {
  const [r] = await (await getDb()).select().from(settings).where(eq(settings.key, "secondaries"));
  return r?.value ?? "";
}, "secondaries");
async function names(): Promise<Record<string, string>> {
  try { return JSON.parse((await stored()) || "{}"); } catch { return {}; }
}

/** The cards on show, in order. */
export async function listSecondaries() {
  const n = await names();
  return ITEMS.filter((x) => n[x.id]).map((x) => ({ ...x, name: n[x.id] }));
}
export type Secondary = Awaited<ReturnType<typeof listSecondaries>>[number];

const KNOW = [["Growing, not yet profitable", "Most of these companies still make a loss."], ["No listing date", "None has given us a target date, so plan to hold for longer."], ["The company may need to agree", "Some can refuse a transfer or buy the shares first."]];

/** The section on /deals. An approved investor asks with one tap, which opens a ticket with the desk; others register first. */
export function secondariesHtml(list: Secondary[], canAsk: boolean, signedIn: boolean) {
  if (!list.length) return "";
  const cards = list.map((x) => `<article class="card ax-deal ax-sec"><figure class="deal-art" aria-hidden="true">${x.art}</figure><div class="body"><h3>${esc(x.name)}</h3><p class="ax-kind">${esc(x.title)}<br>${esc(x.sector)}</p><p class="ax-tags"><span>Secondary</span><span>No listing date</span></p>${canAsk ? `<form method="post" action="/api/tickets" data-api=""><input type="hidden" name="category" value="deal"><input type="hidden" name="subject" value="Secondary: ${esc(x.name)}"><input type="hidden" name="body" value="We would like the details of the ${esc(x.name)} secondary shares."><button class="btn primary" type="submit">Ask for details</button></form>` : signedIn ? "" : `<div class="acts"><a class="btn primary" href="/register?next=${encodeURIComponent("/deals#secondaries")}">Ask for details</a></div>`}</div></article>`).join("");
  const cta = !canAsk && signedIn ? `<p class="fine">You can ask for details once your office is approved.</p>` : "";
  return `<section class="sec tight" id="secondaries"><div class="wrap"><div class="sec-head"><div><h2>Secondaries: well-known names</h2><p>Existing shares in consumer brands, bought from a current shareholder. Detailed financials open under an NDA.</p></div></div><div class="shelf">${cards}</div>${cta}<div class="ax-know"><h3>How these differ from our pre-IPO rounds</h3><ul>${KNOW.map(([a, b]) => `<li><b>${a}</b>${b}</li>`).join("")}</ul></div></div></section>`;
}
