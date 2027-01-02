// The home page, as HTML: five tabs, plus "How a round works". Everything is rendered on the server and works as plain links;
// HOME_SCRIPT adds the tabs, the deal sheets and the film. Primary rounds never carry a company name; a secondary does when the desk opens it (publicTitle).
import { publicTitle } from "@/lib/public-name";
import { boardLabel, onPrimary, onSecondary } from "@/lib/board";
import { esc } from "@/lib/render";
import type { Deal } from "@/lib/deals";
import { chipHtml, dealPic, logoFigure, monoHtml, objById, objFor, objHtml } from "@/lib/obj3d";
import { DESK_EMAIL, GRIEVANCE } from "@/lib/site";
import { FOOT_LINKS, FOOT_LINE, FOOT_COMPANY, FOOT_DISCLAIMER, MORE_LINKS, TAB_ICONS } from "@/lib/shell";

const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "2027-07" from the listing month, or read from a label such as "Jul 2027" or "Late 2027". Null when no year is set. */
export function listingKey(d: Pick<Deal, "listingMonth" | "listingLabel">): string | null {
  if (d.listingMonth && /^\d{4}-\d\d$/.test(d.listingMonth)) return d.listingMonth;
  const y = d.listingLabel.match(/20\d\d/)?.[0];
  if (!y) return null;
  const m = MON.findIndex((x) => new RegExp(`\\b${x}`, "i").test(d.listingLabel));
  return `${y}-${String(m >= 0 ? m + 1 : 12).padStart(2, "0")}`;
}
export function monthsAway(key: string, now = new Date()) {
  const [y, m] = key.split("-").map(Number), ist = new Date(now.getTime() + 5.5 * 3600e3);
  return (y - ist.getUTCFullYear()) * 12 + (m - 1 - ist.getUTCMonth());
}

type Item = { d: Deal; key: string | null; open: boolean; when: string };
type Note = { date: string; href: string; title: string; external: boolean };

const ic = (p: string) => `<svg class="bx-ic" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const art = (d: Deal, cls = "") => (d.logo ? logoFigure({ id: "", name: d.company, logo: d.logo }) : objHtml(objFor(d.title), cls));
const TABS = [["home", "Home", TAB_ICONS.home], ["deals", "Primary", TAB_ICONS.deals], ["secondaries", "Secondary", TAB_ICONS.second], ["/founders", "Promoters", TAB_ICONS.chart], ["join", "Register", TAB_ICONS.join]];
const STEPS = [["Register", "One short form"], ["Sign the NDA", "On screen"], ["Read the room", "Numbers, terms, risks"], ["Meet the promoter", "Calls and written answers"], ["Invest, or pass", "We handle the paperwork"]];
const LOOK = [
  ['<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>', "Found by us", "Not on any platform"],
  ['<path d="M4 20V11M10 20V7M16 20V4M3 20h18"/>', "Profitable", "Audited, not forecast"],
  ['<path d="M5 21V4M5 5h12l-3 4 3 4H5"/>', "IPO-bound", "Within about 3 years"],
  ['<path d="M4 7l6 6 4-4 6 6M20 10v5h-5"/>', "Priced below peers", "Working shown"],
  ['<circle cx="9" cy="9" r="5"/><path d="M14.5 10a5 5 0 1 1-4.6 6.4"/>', "Our money in", "In every primary round"],
];
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const BELL = '<svg viewBox="0 0 40 42" aria-hidden="true"><path d="M20 2a3 3 0 0 0-3 3v1C10.5 7.5 7 13 7 19v9l-4 5v2h34v-2l-4-5v-9c0-6-3.5-11.5-10-13V5a3 3 0 0 0-3-3zM15 37a5 5 0 0 0 10 0z"/></svg>';

export function homeApp(published: Deal[], upcoming: Deal[], notes: Note[], secondaries: { id: string; slug: string; logo?: string | null; dark?: boolean; own?: boolean; val?: string; name: string; title: string; sector: string }[] = [], now = new Date()) {
  const item = (d: Deal, open: boolean): Item => {
    const key = listingKey(d);
    return { d, key, open, when: key ? d.listingLabel.replace("September", "Sept") : "To be set" };
  };
  const list = [...published.filter((d) => d.open).map((d) => item(d, true)), ...upcoming.map((d) => item(d, false))]
    .sort((a, b) => (a.key ?? "9999").localeCompare(b.key ?? "9999"));
  const href = (x: Item) => (x.open ? `/deals/${esc(x.d.slug)}` : onPrimary(x.d) ? "/deals#coming" : "/secondaries#coming");
  const at = (x: Item) => `href="${href(x)}" data-sheet="${list.indexOf(x)}"`;
  const kind = (x: Item) => esc([boardLabel(x.d.board)?.replace("Board", "board"), x.d.category].filter(Boolean).join(" · "));
  // Fact-led cards: a small picture or the company's logo, then what an investor reads first.
  const st = (open: boolean) => `<small class="fc-st${open ? " on" : ""}">${open ? "Open now" : "Opening next"}</small>`;
  // A sale of existing shares is never a round, and its card carries no label: the section is titled Unlisted shares
  // and the blocks are the desk's own to offer, not "someone's existing shares" (Pratik, 2 Jan 2027).
  const card = (x: Item) => `<a class="bx-deal bx-fc" ${at(x)} data-open="${x.open ? 1 : 0}"><span class="fc-top">${onPrimary(x.d) ? st(x.open) : ""}${dealPic(x.d)}</span><b>${esc(publicTitle(x.d))}</b>${x.d.nameOpen ? `<span class="fc-sub">${esc(x.d.title)}</span>` : ""}${onPrimary(x.d) ? `<span class="fc-f"><span><i>Round</i>${esc(x.d.category)}</span><span><i>Lists on</i>${esc(boardLabel(x.d.board)?.replace("Board", "board") ?? "To be set")}</span></span><span class="fc-when"><i>Target listing</i><em>${esc(x.when)}</em></span>` : `<span class="fc-f"><span><i>Valuation</i>For approved investors</span></span><span class="fc-when ask">Ask for details${ARROW}</span>`}</a>`;
  const note = (n: Note) => `<a class="bx-note" href="${esc(n.href)}"${n.external ? ' target="_blank" rel="noopener"' : ""}><span>${esc(n.date)}</span>${esc(n.title)}</a>`;

  const prim = list.filter((x) => onPrimary(x.d)), second = list.filter((x) => onSecondary(x.d));
  const nameCard = (x: (typeof secondaries)[number]) => `<a class="bx-deal bx-fc" href="/secondaries/${x.slug}"><span class="fc-top">${x.logo ? chipHtml(x.logo, x.name, x.dark) : (x.own ? objHtml(objById(x.id), "fc-pic") : monoHtml(x.name))}</span><b>${esc(x.name)}</b><span class="fc-sub">${esc(x.title)}</span><span class="fc-f"><span><i>Valuation</i>For approved investors</span></span><span class="fc-when ask">Ask for details${ARROW}</span></a>`;
  // The home rail shows the first eight names; the Secondary view below shows them all.
  const sec = second.map(card).join("") + secondaries.map(nameCard).join(""), secRail = second.map(card).join("") + secondaries.slice(0, 8).map(nameCard).join("");
  const rail = (id: string, title: string, sub: string, cards: string) => !cards ? "" : `<div class="bx-sect"><div class="bx-hd"><div><h2>${title}</h2><p>${sub}</p></div><a href="#${id}">See all${ARROW}</a></div><div class="bx-rail" tabindex="0" role="group" aria-label="${title}">${cards}</div></div>`;
  const PRIM = "New shares. Your money goes into the company.", SECO = "Blocks of shares in unlisted Indian companies, available from our desk.";

  // Only a primary round carries a target listing; a sale of existing shares never shows one.
  const lead = list.find((x) => onPrimary(x.d) && x.key && monthsAway(x.key, now) > 0);
  const n = lead ? monthsAway(lead.key!, now) : 0, shown = Math.min(12, n);
  const first = lead ? Number(lead.key!.split("-")[1]) - 1 - (shown - 1) : 0;
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  const next = !lead ? "" : `<a class="bx-next" ${at(lead)}><span class="nx-t"><span class="nx-k">Next to list</span><strong>${esc(lead.when)}</strong><b>${esc(publicTitle(lead.d))}</b><small>${n} ${n === 1 ? "month" : "months"} to its target listing</small></span>${objHtml(objFor(lead.d.title))}<ol class="bx-bells" style="--n:${shown}" aria-hidden="true">${Array.from({ length: shown }, (_, i) => `<li>${BELL}${cap(MON[(first + i + 24) % 12])}</li>`).join("")}</ol><span class="nx-go">See this company${ARROW}</span></a>`;
  const PROOF = [[LOOK[0][0], "Found by us", "Not on any platform"], ['<path d="M5 12.5l4.5 4.5L19 7.5"/>', "Checked on site", "Audited numbers, not forecasts"], [LOOK[4][0], "Our money in", "On the same terms"]];
  const leadBlock = `<div class="bx-lead"><h1>India’s next listings, before the bell.</h1><p>Primary rounds in profitable companies, found and checked by our desk before you see them. Plus blocks of shares in unlisted companies, from our desk.</p><div class="bx-cta"><a class="bx-btn" href="/register">Register${ARROW}</a><a class="bx-btn ghost" href="#deals">See the rounds</a></div><p class="bx-pk">In every primary round</p><ul class="bx-proof">${PROOF.map(([a, b, c]) => `<li>${ic(a)}<b>${b}</b><span>${c}</span></li>`).join("")}</ul></div>`;
  const FILM = `<a class="bx-film" href="/film/before-the-bell.mp4" data-film><i></i><span>Watch the film<small>48 seconds</small></span></a>`;

  const sheets = list.map((x, i) => `<template id="bx-s${i}"><button type="button" class="bx-cl" data-close aria-label="Close">×</button>${art(x.d)}<div class="bx-in"><h2>${esc(publicTitle(x.d))}</h2>${x.d.headline ? `<p>${esc(x.d.headline)}</p>` : ""}<div class="bx-facts">${onPrimary(x.d) ? `<div><span>Target listing</span>${esc(x.when)}</div>` : ""}<div><span>Status</span>${x.open ? "Open now" : "Opening next"}</div><div><span>Round</span>${esc(x.d.category)}</div>${x.d.nameOpen ? `<div><span>Numbers and documents</span>Open on approval</div>` : `<div><span>Company name</span>Opens on approval</div>`}</div><a class="bx-btn" href="${x.open ? href(x) : "/register"}">${x.open ? (onPrimary(x.d) ? "See this round" : "See details") : "Tell me when it opens"}</a></div></template>`).join("");

  return `<header class="bx-top"><div class="bx-brand"><svg viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="10" fill="#1b2a52"/><path d="M11 23v-6a7 7 0 0 1 14 0v6l2 2H9zM16.5 28h3" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="26" cy="10" r="3.2" fill="#2ed39a"/></svg>Before the Bell</div><a href="/login">Sign in</a></header>
<main>
<section class="bx-view" id="bx-v-home">${leadBlock}${next}${rail("deals", "Primary rounds", PRIM, prim.map(card).join(""))}${rail("secondaries", "Unlisted shares", SECO, secRail)}${notes.length ? `<div class="bx-card bx-arts"><div class="bx-hd" style="margin:0"><h2>Articles</h2><a href="#articles">All articles</a></div>${notes.slice(0, 3).map(note).join("")}</div>` : ""}<div class="bx-side"><a class="bx-link" href="#how"><span><b>New here?</b>How a round works, in five steps</span>${ARROW}</a><div class="bx-card bx-raise"><h2>Run a company?</h2><div><a class="bx-btn ink" href="/raise">Raise equity${ARROW}</a><a class="bx-btn ink" href="/private-credit">Raise debt${ARROW}</a></div></div></div></section>
<section class="bx-view" id="bx-v-deals"><div class="bx-hi"><h2 class="bx-h">Primary rounds</h2><p>${PRIM}</p></div><div class="bx-chips" role="group" aria-label="Filter">${[["all", "All"], ["1", "Open"], ["0", "Opening next"]].map(([a, b]) => `<button type="button" data-f="${a}" aria-pressed="${a === "all"}">${b}</button>`).join("")}</div><div class="bx-grid">${prim.map(card).join("")}</div><p class="bx-more"><a href="/deals">Full list with details</a></p></section>
<section class="bx-view" id="bx-v-secondaries"><div class="bx-hi"><h2 class="bx-h">Unlisted shares</h2><p>${SECO} Detailed financials open under an NDA.</p></div>${sec ? `<div class="bx-grid">${sec}</div>` : `<p>Nothing is on offer right now.</p>`}<p class="bx-more"><a href="/secondaries">What to know before you buy</a></p></section>
<section class="bx-view" id="bx-v-how"><div class="bx-hi"><h2 class="bx-h">How a round works</h2></div>${FILM}<div class="bx-card"><ol class="bx-steps">${STEPS.map(([a, b], i) => `<li><i>${i + 1}</i><p><b>${a}</b><span>${b}</span></p></li>`).join("")}</ol></div><h2 class="bx-sub">What we look for</h2><ul class="bx-five">${LOOK.map(([a, b, c]) => `<li>${ic(a)}<b>${b}</b><span>${c}</span></li>`).join("")}</ul><h2 class="bx-sub">Not another unlisted-share platform</h2><div class="bx-vs"><div class="bx-x"><h3>Unlisted platforms</h3><ul><li>The same forty names</li><li>Price set by the seller</li><li>A forwarded PDF</li><li>Questions lost in a chat</li></ul></div><div class="bx-y"><h3>Before the Bell</h3><ul><li>Found by us</li><li>Below listed peers</li><li>Checked on site</li><li>Answers in writing</li></ul></div></div><p class="bx-more"><a href="/how-it-works">How it works in detail</a></p></section>
<section class="bx-view" id="bx-v-articles"><div class="bx-hi"><h2 class="bx-h">Articles</h2></div><div class="bx-card">${notes.map(note).join("")}</div><p class="bx-more"><a href="/articles">All articles</a><a href="/ipo-calendar">IPO calendar</a><a href="/pre-ipo-investing">Pre-IPO investing guide</a></p></section>
<section class="bx-view" id="bx-v-join"><div class="bx-hi"><h2 class="bx-h">See the companies by name</h2></div><div class="bx-card bx-stack"><p>Register once. After we approve your office, each round opens with its name, numbers and pitch deck.</p><a class="bx-btn" href="/register">Register</a><a class="bx-btn ink" href="/login">Sign in</a></div><div class="bx-co"><a href="/about">About us<span>Who runs the desk</span></a><a href="/partners">Partners<span>For advisers</span></a><a href="/founders">List your company<span>For founders</span></a><a href="/sell">Sell shares<span>Pre-IPO holdings</span></a></div></section>
<div class="bx-foot"><p>${FOOT_LINE}</p><details><summary>More pages and legal details</summary><div>${FOOT_LINKS.map(([h, t]) => `<a href="${h}">${t}</a>`).join("")}<a href="#" data-show-disclaimer="">Disclaimer</a><a href="mailto:${DESK_EMAIL}">${DESK_EMAIL}</a></div><p>${FOOT_COMPANY} Grievance officer: ${esc(GRIEVANCE.name)}, <a href="mailto:${GRIEVANCE.email}">${GRIEVANCE.email}</a>.</p><p>${FOOT_DISCLAIMER}</p></details></div>
</main>
<nav aria-label="Main" style="--tabs:${TABS.length}">${TABS.map(([a, b, c]) => (a[0] === "/" ? `<a href="${a}">${ic(c)}${b}</a>` : `<a href="#${a}" data-tab="${a}">${ic(c)}${b}</a>`)).join("")}<div class="bx-morelinks">${MORE_LINKS.map(([h, t]) => `<a href="${h}">${t}</a>`).join("")}</div></nav>
${sheets}<dialog id="bx-sheet" aria-label="Deal"></dialog><dialog id="bx-vid" aria-label="Film"><button type="button" class="bx-cl" data-close aria-label="Close">×</button><video controls playsinline preload="none" poster="/film/poster-room.jpg" src="/film/before-the-bell.mp4"></video></dialog>`;
}

/** The dark "target listing" panel on a company's page: one bell a month in the last year, a line before that. */
export function countdownHtml(d: Deal, now = new Date()) {
  if (!onPrimary(d)) return "";
  const key = listingKey(d);
  if (!key) return `<div class="ax-count"><span>Target listing</span><strong>To be set</strong></div>`;
  const n = monthsAway(key, now), m = Number(key.split("-")[1]) - 1;
  const road = n > 12 ? `<div class="ax-road"><i style="width:${Math.min(96, Math.max(6, 100 - (n / 48) * 100)).toFixed(0)}%"></i></div>`
    : n > 0 ? `<ol class="ax-bells" style="--n:${n}" aria-hidden="true">${Array.from({ length: n }, (_, i) => { const x = MON[(m - n + 1 + i + 24) % 12]; return `<li>${BELL}${x[0].toUpperCase() + x.slice(1)}</li>`; }).join("")}</ol>` : "";
  return `<div class="ax-count"><span>Target listing</span><strong>${esc(d.listingLabel.replace("September", "Sept"))}</strong>${road}${n > 0 ? `<p><b>${n} ${n === 1 ? "month" : "months"}</b> to go</p>` : ""}</div>`;
}

/** Tabs (kept in the address as #deals, #how …), deal sheets, filter and film. Runs before first paint. */
export const HOME_SCRIPT = `(function(){var R=document.querySelector(".bx");if(!R)return;
var T=["home","deals","secondaries","how","articles","join"],$=function(i){return document.getElementById("bx-"+i)};
function show(){var v=location.hash.slice(1);if(v==="notes")v="articles";if(T.indexOf(v)<0)v="home";T.forEach(function(t){$("v-"+t).hidden=t!==v});
R.querySelectorAll("[data-tab]").forEach(function(a){a.dataset.tab===v?a.setAttribute("aria-current","page"):a.removeAttribute("aria-current")})}
function filter(f){R.querySelectorAll(".bx-chips button").forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.f===f))});
R.querySelectorAll(".bx-grid .bx-deal[data-open]").forEach(function(c){c.hidden=f!=="all"&&c.dataset.open!==f})}
show();
addEventListener("hashchange",function(){show();scrollTo(0,0)});
R.addEventListener("click",function(e){if(e.target.tagName==="DIALOG"){e.target.close();return}
var b=e.target.closest("a,button");if(!b||e.metaKey||e.ctrlKey||e.shiftKey)return;var s=b.dataset;
if("close" in s){b.closest("dialog").close();return}
if("film" in s&&$("vid").showModal){e.preventDefault();$("vid").showModal();$("vid").querySelector("video").play().catch(function(){});return}
if(s.sheet!==undefined&&$("sheet").showModal){e.preventDefault();$("sheet").replaceChildren($("s"+s.sheet).content.cloneNode(true));window.btbObjects&&window.btbObjects($("sheet"));$("sheet").showModal();return}
if(s.f)filter(s.f);else if(s.tab==="deals")filter("all")});
$("vid").addEventListener("close",function(){$("vid").querySelector("video").pause()})})();`;
