import "server-only";
import { eq } from "drizzle-orm";
import { cachedPublic } from "@/lib/cache";
import { getDb } from "@/lib/db";
import { settings } from "@/db/schema";
import { esc } from "@/lib/render";
import { initials } from "@/lib/obj3d";

// Secondaries: existing shares in well-known unlisted companies, on /secondaries and the home page. The company's name is open to
// everyone (Pratik, 26 Dec 2026); MIS and detailed financials go out only under an NDA. The names live in the database
// (setting "secondaries"): remove an id there to take that card down, empty it to hide the section.
// Each name has its own page, /secondaries/<name>-unlisted-shares, with an enquiry form anyone can send (28 Dec 2026).
// An indicative valuation and a lot size show only when the desk sets them (setting "secondary_terms"); none is set in code.
// The valuation shows only to a visitor who is signed in and approved (lib/deals canSeeNames); everyone else sees the names and
// is asked to register. The price per share is never shown: the desk gives it on enquiry (Pratik, 2 Jan 2027).
// What a page says about the company comes from public news only (setting "secondary_facts"); none of that is in code either.
// Never add the seller or a fee here.
// `own` marks the five that have a 3D piece of their own (used on the home rail); elsewhere a name shows its logo, or a letter plate until the desk uploads one.
// `group` is the filter a name sits under on the price board.
type Item = { id: string; title: string; sector: string; group: string; own?: boolean };
export const GROUPS: [string, string][] = [["consumer", "Consumer brands"], ["food", "Food"], ["fintech", "Fintech"], ["software", "Software and media"], ["logistics", "Logistics and mobility"], ["health", "Health and education"]];
const ITEMS: Item[] = [
  { id: "milk", title: "Milk and groceries at the door", sector: "Consumer · daily subscription", group: "consumer", own: true },
  { id: "ring", title: "Everyday fine jewellery", sector: "Consumer · stores and online", group: "consumer", own: true },
  { id: "food", title: "Restaurant and kitchen brands", sector: "Food · delivery and outlets", group: "food", own: true },
  { id: "case", title: "Travel luggage", sector: "Consumer · stores and online", group: "consumer", own: true },
  { id: "pet", title: "Pet care", sector: "Consumer · app and clinics", group: "consumer", own: true },
  { id: "kitchen", title: "Cloud kitchen brands", sector: "Food · delivery", group: "food" },
  { id: "card", title: "Mobile-first credit card", sector: "Fintech · cards", group: "fintech" },
  { id: "neo", title: "Banking app", sector: "Fintech · accounts and cards", group: "fintech" },
  { id: "sleep", title: "Mattresses and chairs", sector: "Consumer · stores and online", group: "consumer" },
  { id: "well", title: "Health and wellness brands", sector: "Consumer · online", group: "consumer" },
  { id: "brands", title: "House of online brands", sector: "Consumer · brands", group: "consumer" },
  { id: "stay", title: "Managed student and co-living housing", sector: "Housing · managed", group: "health" },
  { id: "kirana", title: "Wholesale groceries for kirana shops", sector: "B2B · marketplace", group: "logistics" },
  { id: "cloud", title: "Cloud calling for businesses", sector: "Software · customer contact", group: "software" },
  { id: "story", title: "Stories and audio in Indian languages", sector: "Consumer internet · media", group: "software" },
  { id: "wear", title: "Men's innerwear and apparel", sector: "Consumer · online and stores", group: "consumer" },
  { id: "campus", title: "Career-focused higher education", sector: "Education · campuses", group: "health" },
  { id: "rural", title: "Loans for rural households", sector: "Fintech · lending", group: "fintech" },
  { id: "parcel", title: "Delivery and logistics network", sector: "Logistics · B2B", group: "logistics" },
  { id: "pharma", title: "Generic medicine pharmacies", sector: "Healthcare · stores and app", group: "health" },
  { id: "cycle", title: "Bicycles and e-cycles", sector: "Consumer · stores and online", group: "consumer" },
  { id: "water", title: "Water purifiers on subscription", sector: "Consumer · subscription", group: "consumer" },
  { id: "bus", title: "Office commute by bus", sector: "Mobility · app", group: "logistics" },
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

/** What the desk has set for a name: setting "secondary_terms", id to {price, val, lot, asOf}. Empty until the desk sets it.
 *  val is the indicative valuation in ₹ crore, as the desk writes it ("8,268"); it is what the public pages show. */
export type Terms = { price?: string; val?: string; lot?: string; asOf?: string };
export function parseTerms(raw: string | null | undefined): Record<string, Terms> {
  try {
    const o = JSON.parse(raw || "{}") as Record<string, Record<string, unknown>>;
    const t = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    return Object.fromEntries(Object.entries(o).filter(([, v]) => v && typeof v === "object").map(([id, v]) => [id, { price: t(v.price, 20), val: t(v.val, 20), lot: t(v.lot, 30), asOf: t(v.asOf, 20) }]));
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
    val: t[x.id]?.val || "", lot: t[x.id]?.lot || "", asOf: t[x.id]?.asOf || "", facts: f[x.id] ?? null }));
}
export type Secondary = Awaited<ReturnType<typeof listSecondaries>>[number];

export const KNOW = [["Growing, not yet profitable", "Most of these companies still make a loss."], ["You may hold for years", "There may be no easy way to sell these shares for a long time."], ["The company may need to agree", "Some can refuse a transfer or buy the shares first."]];

export const SECONDARY_NOTE = "Before the Bell is not a stock exchange or a trading platform, and is not registered with SEBI. An enquiry is not an order, and nothing here is an offer or advice. Names and logos belong to their companies, which have not endorsed or arranged these sales.";

const CHEV = `<svg class="ub-go" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** A name's small plate: its own logo when the desk has uploaded one, otherwise dark metal with gold initials. */
export const plateHtml = (x: Secondary) => (x.logo
  ? `<span class="ub-pl${x.dark ? " dk" : ""}"><img src="${x.logo}" alt="" loading="lazy" decoding="async"></span>`
  : `<span class="ub-pl mo" aria-hidden="true">${initials(x.name)}</span>`);

/** Who is looking: "yes" is signed in and approved, "wait" is signed in and not yet approved, "no" is not signed in. */
export type Viewer = "yes" | "wait" | "no";

/** The tape across the top of /secondaries: every name with its indicative valuation, moving slowly. The list is written
 *  twice so the loop has no seam; the copy is hidden from screen readers and from the keyboard. */
export function tapeHtml(list: Secondary[], see: Viewer = "no") {
  if (see !== "yes") return "";
  const priced = list.filter((x) => x.val);
  if (priced.length < 4) return "";
  const run = (copy: boolean) => `<ul${copy ? ' aria-hidden="true"' : ""}>${priced.map((x) => `<li><a href="/secondaries/${x.slug}"${copy ? ' tabindex="-1"' : ""}>${esc(x.name)}<b>₹${esc(x.val)} Cr</b></a></li>`).join("")}</ul>`;
  return `<div class="ub-tape" role="group" aria-label="Indicative valuations"><div class="ub-run" style="--n:${priced.length}">${run(false)}${run(true)}</div></div>`;
}

/** A sale of existing shares that the desk runs as a deal (it has a page under /deals), shown as a row on the same board. */
/** A sale the desk runs as a deal, as a row of the board. val is its pre-money in ₹ crore ("1,200"), passed only for a visitor
 *  who may see it; gated says the deal has one, so that anyone else is asked to sign in, like the names above. */
export type BoardRound = { slug: string; name: string; sub: string; logo?: string | null; val?: string; gated?: boolean };
/** "₹1,200 Cr" as the desk writes a pre-money, to the figure the board shows; anything else gives "". */
export const crOf = (s?: string | null) => (String(s ?? "").match(/^\s*₹?\s*([\d,]+(?:\.\d+)?)\s*(?:Cr|crore)\b/i)?.[1] ?? "");

/** The price board on /secondaries: one row a name, with what the company does and its indicative valuation. Each row opens the
 *  name's own page. The search box and the filter above it (components/BoardFilter) hide rows by data-n and data-g.
 *  Nothing on the board says when a company may list: the desk does not comment on that (Pratik, 30 Dec 2026). */
export function boardHtml(list: Secondary[], rounds: BoardRound[] = [], see: Viewer = "no") {
  if (!list.length && !rounds.length) return "";
  const asOf = list.find((x) => x.asOf)?.asOf ?? "";
  const gate = see === "wait" ? "On approval" : "Sign in";
  const row = (o: { href: string; g: string; name: string; sub: string; plate: string; val?: string; own?: boolean }) => `<li data-g="${o.g}" data-n="${esc(`${o.name} ${o.sub}`.toLowerCase())}"><a href="${o.href}" aria-label="${esc(o.name)} unlisted shares${see === "yes" ? (o.val ? `, valued at ₹${esc(o.val)} crore` : ", valuation on request") : ""}">${o.plate}<span class="ub-n"><b>${esc(o.name)}</b><small>${esc(o.sub)}</small></span><span class="ub-p">${see !== "yes" && o.own ? `<b class="rq">${gate}</b>` : o.val ? `<b>₹${esc(o.val)} Cr</b><small>valuation</small>` : `<b class="rq">On request</b>`}</span>${CHEV}</a></li>`;
  const rows = rounds.map((r) => row({ href: `/deals/${r.slug}`, g: "", name: r.name, sub: r.sub, val: r.val, own: r.gated, plate: r.logo ? `<span class="ub-pl"><img src="${esc(r.logo)}" alt="" loading="lazy" decoding="async"></span>` : `<span class="ub-pl mo" aria-hidden="true">${initials(r.name)}</span>` })).join("")
    + list.map((x) => row({ href: `/secondaries/${x.slug}`, g: x.group, name: x.name, sub: x.title, plate: plateHtml(x), val: x.val, own: true })).join("");
  const ask = see === "yes" ? "" : see === "wait"
    ? `<div class="ub-gate"><p><b>Your office is with the desk for approval.</b> Valuations open once it is approved.</p></div>`
    : `<div class="ub-gate"><p><b>Valuations are shown to approved investors.</b> Register your office, or sign in if you already have.</p><span><a class="btn gold" href="/register">Register</a><a class="btn ghost" href="/login">Sign in</a></span></div>`;
  return `${ask}<div class="ub-board" id="board"><div class="ub-hd"><span>Company</span><span>Indicative valuation${asOf ? `, ${esc(asOf)}` : ""}</span></div><ol class="ub" id="ub-rows">${rows}</ol><p class="ub-none" id="ub-none" hidden>No company here matches that. <a href="#ask">Ask the desk for it</a>.</p></div>${see === "yes" ? `<p class="fine ub-fine">Indicative valuations are not quotes. The price per share is agreed for each sale.</p>` : ""}`;
}

/** How a purchase runs, in the order it happens, and what to know first. */
export const stepsHtml = () => `<section class="sec tight"><div class="wrap"><h2 class="pl-h">How a purchase works</h2><ol class="ub-steps"><li><b>Send an enquiry</b>Pick a company and say how much you want to buy. It is not an order.</li><li><b>The desk calls you</b>Within two working days, with what is available and the price. Detailed financials come after you sign an NDA.</li><li><b>Sign and take the shares</b>The sale is done under a share purchase agreement and the shares are transferred into your name.</li></ol><div class="ax-know"><h3>Before you buy</h3><ul>${KNOW.map(([a, b]) => `<li><b>${a}</b>${b}</li>`).join("")}</ul></div><p class="fine">${SECONDARY_NOTE}</p></div></section>`;

/** A short row of links to every name's page, for the foot of articles and guides: it helps a reader, and it tells a search
 *  engine these pages exist. Empty when no name is on show. */
export async function secondaryLinksHtml(skip = "", prices = true) {
  const list = (await listSecondaries()).filter((x) => x.id !== skip);
  if (!list.length) return "";
  // On an article or a guide the row names the companies only; the valuation stays on the name's own page.
  return `<nav class="sx-more" aria-label="Unlisted shares on the desk"><h2>${skip ? "Other unlisted shares on the desk" : "Unlisted shares on the desk"}</h2><ul>${list.map((x) =>
    `<li><a href="/secondaries/${x.slug}"><b>${esc(x.name)}${prices ? "" : " unlisted shares"}</b><span>${prices ? (x.val ? `₹${esc(x.val)} Cr valuation` : "Valuation on request") : esc(x.title)}</span></a></li>`).join("")}</ul></nav>`;
}
