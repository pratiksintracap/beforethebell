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
// Each name has its own page, /secondaries/<name>-unlisted-shares, with an enquiry form anyone can send (28 Dec 2026).
// An indicative price and a lot size show only when the desk sets them (setting "secondary_terms"); none is set in code.
// What a page says about the company comes from public news only (setting "secondary_facts"); none of that is in code either.
// Never add the seller or a fee here.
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

/** What the desk has chosen to show for a name: setting "secondary_terms", id to {price, lot, asOf}. Empty until the desk sets it. */
export type Terms = { price?: string; lot?: string; asOf?: string };
export function parseTerms(raw: string | null | undefined): Record<string, Terms> {
  try {
    const o = JSON.parse(raw || "{}") as Record<string, Record<string, unknown>>;
    const t = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    return Object.fromEntries(Object.entries(o).filter(([, v]) => v && typeof v === "object").map(([id, v]) => [id, { price: t(v.price, 20), lot: t(v.lot, 30), asOf: t(v.asOf, 20) }]));
  } catch { return {}; }
}
const terms = cachedPublic(async () => {
  const [r] = await (await getDb()).select().from(settings).where(eq(settings.key, "secondary_terms"));
  return parseTerms(r?.value);
}, "secondary-terms");

/** What a name's page says about the company, from public news reports only: setting "secondary_facts", id to
 *  {about, rows, listing, asOf, sources}. Never the seller's own figures, and never who is selling. Empty until the desk sets it. */
export type Facts = { about: string; rows: [string, string][]; listing: string; asOf: string; sources: string };
export function parseFacts(raw: string | null | undefined): Record<string, Facts> {
  try {
    const o = JSON.parse(raw || "{}") as Record<string, Record<string, unknown>>;
    const t = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const out: Record<string, Facts> = {};
    for (const [id, v] of Object.entries(o)) {
      if (!v || typeof v !== "object") continue;
      const rows = (Array.isArray(v.rows) ? v.rows : []).filter((r): r is unknown[] => Array.isArray(r) && r.length === 2)
        .map((r) => [t(r[0], 30), t(r[1], 170)] as [string, string]).filter(([l, x]) => l && x).slice(0, 8);
      const f = { about: t(v.about, 420), rows, listing: t(v.listing, 340), asOf: t(v.asOf, 20), sources: t(v.sources, 120) };
      if (f.about || f.rows.length) out[id] = f;
    }
    return out;
  } catch { return {}; }
}
const facts = cachedPublic(async () => {
  const [r] = await (await getDb()).select().from(settings).where(eq(settings.key, "secondary_facts"));
  return parseFacts(r?.value);
}, "secondary-facts");

/** The address of a name's own page: "Acme Foods" becomes "acme-foods-unlisted-shares". */
export const slugOf = (name: string) => `${name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "company"}-unlisted-shares`;

/** The cards on show, in order. */
export async function listSecondaries() {
  const [n, l, t, f] = await Promise.all([names(), logos(), terms(), facts()]);
  return ITEMS.filter((x) => n[x.id]).map((x) => ({ ...x, name: n[x.id], slug: slugOf(n[x.id]), logo: Number.isInteger(l[x.id]?.img) ? `/api/deal-art/${l[x.id].img}` : null, dark: !!l[x.id]?.dark,
    price: t[x.id]?.price || "", lot: t[x.id]?.lot || "", asOf: t[x.id]?.asOf || "", facts: f[x.id] ?? null }));
}
export type Secondary = Awaited<ReturnType<typeof listSecondaries>>[number];

export const KNOW = [["Growing, not yet profitable", "Most of these companies still make a loss."], ["No listing date", "None has given us a target date, so plan to hold for longer."], ["The company may need to agree", "Some can refuse a transfer or buy the shares first."]];

export const SECONDARY_NOTE = "Before the Bell is not a stock exchange or a trading platform, and is not registered with SEBI. An enquiry is not an order, and nothing here is an offer or advice. Names and logos belong to their companies, which have not endorsed or arranged these sales.";

/** The two facts on a card: the indicative price and lot when the desk has set them, otherwise the round and the listing. */
export const factsHtml = (x: Secondary) => (x.price
  ? `<div class="fc-f"><span><i>Indicative price</i>₹${esc(x.price)}</span><span><i>${x.lot ? "Lot" : "Listing"}</i>${x.lot ? esc(x.lot) : "No date yet"}</span></div>`
  : `<div class="fc-f"><span><i>Round</i>Secondary</span><span><i>Listing</i>No date yet</span></div>`);

/** The cards on /secondaries, in one shelf: `lead` holds the rounds with a listing date, then the other companies. Each card opens the name's own page, where anyone can send an enquiry. */
export function secondariesHtml(list: Secondary[], lead = "") {
  if (!list.length && !lead) return "";
  const cards = list.map((x) => `<article class="card ax-deal ax-fc ax-sec"><div class="fc-top"><span class="fc-tags"><small class="fc-st">Existing shares</small></span>${x.logo ? chipHtml(x.logo, x.name, x.dark) : objHtml(objById(x.id), "fc-pic")}</div><h3><a href="/secondaries/${x.slug}">${esc(x.name)}</a></h3><p class="fc-sub">${esc(x.title)}<br>${esc(x.sector)}</p>${factsHtml(x)}<div class="acts"><a class="btn primary" href="/secondaries/${x.slug}#enquire">Ask for details</a></div></article>`).join("");
  return `<section class="sec tight" id="secondaries"><div class="wrap"><div class="shelf">${lead}${cards}</div>${list.length ? `<div class="ax-know"><h3>Before you buy shares with no listing date</h3><ul>${KNOW.map(([a, b]) => `<li><b>${a}</b>${b}</li>`).join("")}</ul></div><p class="fine">${SECONDARY_NOTE}</p>` : ""}</div></section>`;
}

/** A short row of links to every name's page, for the foot of articles and guides: it helps a reader, and it tells a search
 *  engine these pages exist. Empty when no name is on show. */
export async function secondaryLinksHtml(skip = "", prices = true) {
  const list = (await listSecondaries()).filter((x) => x.id !== skip);
  if (!list.length) return "";
  // On an article or a guide the row names the companies only; the price stays on the name's own page.
  return `<nav class="sx-more" aria-label="Unlisted shares on the desk"><h2>${skip ? "Other unlisted shares on the desk" : "Unlisted shares on the desk"}</h2><ul>${list.map((x) =>
    `<li><a href="/secondaries/${x.slug}"><b>${esc(x.name)}${prices ? "" : " unlisted shares"}</b><span>${prices ? (x.price ? `₹${esc(x.price)} a share` : "Price on request") : esc(x.title)}</span></a></li>`).join("")}</ul></nav>`;
}
