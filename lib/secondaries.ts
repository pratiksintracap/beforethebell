import "server-only";
import { eq } from "drizzle-orm";
import { cachedPublic } from "@/lib/cache";
import { getDb } from "@/lib/db";
import { settings } from "@/db/schema";
import { esc } from "@/lib/render";
import { chipHtml, objById, objHtml } from "@/lib/obj3d";

// Secondaries: existing shares in well-known unlisted companies, on /secondaries and the home page. The company's name is open to
// everyone (Pratik, 26 Dec 2026); MIS and detailed financials go out only under an NDA. The names live in the database
// (setting "secondaries"): remove an id there to take that card down, empty it to hide the section.
// Never add the seller, a price, a minimum or a fee here.
type Item = { id: string; title: string; sector: string };
const ITEMS: Item[] = [
  { id: "milk", title: "Milk and groceries at the door", sector: "Consumer · daily subscription" },
  { id: "ring", title: "Everyday fine jewellery", sector: "Consumer · stores and online" },
  { id: "food", title: "Restaurant and kitchen brands", sector: "Food · delivery and outlets" },
  { id: "case", title: "Travel luggage", sector: "Consumer · stores and online" },
  { id: "pet", title: "Pet care", sector: "Consumer · app and clinics" },
];
export const SECONDARY_IDS = ITEMS.map((x) => x.id);

const stored = cachedPublic(async () => {
  const [r] = await (await getDb()).select().from(settings).where(eq(settings.key, "secondaries"));
  return r?.value ?? "";
}, "secondaries");
async function names(): Promise<Record<string, string>> {
  try { return JSON.parse((await stored()) || "{}"); } catch { return {}; }
}

/** The companies' own logos, uploaded by the desk: setting "secondary_logos", id to picture number (see /api/deal-art), and whether the logo is white and needs a dark plate. */
const logos = cachedPublic(async (): Promise<Record<string, { img: number; dark: boolean }>> => {
  const [r] = await (await getDb()).select().from(settings).where(eq(settings.key, "secondary_logos"));
  try { return JSON.parse(r?.value || "{}"); } catch { return {}; }
}, "secondary-logos");

/** The cards on show, in order. */
export async function listSecondaries() {
  const [n, l] = await Promise.all([names(), logos()]);
  return ITEMS.filter((x) => n[x.id]).map((x) => ({ ...x, name: n[x.id], logo: Number.isInteger(l[x.id]?.img) ? `/api/deal-art/${l[x.id].img}` : null, dark: !!l[x.id]?.dark }));
}
export type Secondary = Awaited<ReturnType<typeof listSecondaries>>[number];

const KNOW = [["Growing, not yet profitable", "Most of these companies still make a loss."], ["No listing date", "None has given us a target date, so plan to hold for longer."], ["The company may need to agree", "Some can refuse a transfer or buy the shares first."]];

/** The cards on /secondaries, in one shelf: `lead` holds the rounds with a listing date, then the other companies. An approved investor asks with one tap, which opens a ticket with the desk; others register first. */
export function secondariesHtml(list: Secondary[], canAsk: boolean, signedIn: boolean, lead = "") {
  if (!list.length && !lead) return "";
  const cards = list.map((x) => `<article class="card ax-deal ax-fc ax-sec"><div class="fc-top"><span class="fc-tags"><small class="fc-st">Existing shares</small></span>${x.logo ? chipHtml(x.logo, x.name, x.dark) : objHtml(objById(x.id), "fc-pic")}</div><h3>${esc(x.name)}</h3><p class="fc-sub">${esc(x.title)}<br>${esc(x.sector)}</p><div class="fc-f"><span><i>Round</i>Secondary</span><span><i>Listing</i>No date yet</span></div>${canAsk ? `<form method="post" action="/api/tickets" data-api=""><input type="hidden" name="category" value="deal"><input type="hidden" name="subject" value="Secondary: ${esc(x.name)}"><input type="hidden" name="body" value="We would like the details of the ${esc(x.name)} secondary shares."><button class="btn primary" type="submit">Ask for details</button></form>` : signedIn ? "" : `<div class="acts"><a class="btn primary" href="/register?next=${encodeURIComponent("/secondaries")}">Ask for details</a></div>`}</article>`).join("");
  const cta = !canAsk && signedIn ? `<p class="fine">You can ask for details once your office is approved.</p>` : "";
  return `<section class="sec tight" id="secondaries"><div class="wrap"><div class="shelf">${lead}${cards}</div>${cta}${list.length ? `<div class="ax-know"><h3>Before you buy shares with no listing date</h3><ul>${KNOW.map(([a, b]) => `<li><b>${a}</b>${b}</li>`).join("")}</ul></div>` : ""}${list.some((x) => x.logo) ? `<p class="fine">Names and logos belong to their companies, which have not endorsed or arranged these sales.</p>` : ""}</div></section>`;
}
