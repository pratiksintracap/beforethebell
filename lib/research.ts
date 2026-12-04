import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, ne } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { aiUsage, dealInterest, dealResearch, deals, deskFiles, deskNotes, documents, offices } from "@/db/schema";
import { DD, type DdAi, type DdSheet } from "@/lib/dd";

// Research and diligence on one deal, for the desk only. Three AI runs, each started from the deal page and finished in the
// background (two to five minutes): prospective investors found on the web, a competitive report, and a first pass over the
// diligence checklist. Results are kept in deal_research and never reach an investor-facing page.

export type ResearchKind = "investors" | "competitive" | "dd_ai" | "outreach" | "pack";
export const RESEARCH_KINDS: ResearchKind[] = ["investors", "competitive", "dd_ai", "outreach", "pack"];
const MODEL = () => process.env.AI_MODEL || "claude-sonnet-5-5";

export type Prospect = { name: string; type: string; city?: string; ticket?: string; why: string; evidence?: string; contact?: string; website?: string; source?: string; fit: number };
export type InvestorsReport = { summary: string; approach: string[]; investors: Prospect[]; sources?: { title: string; url?: string }[] };
export type Competitor = { name: string; listed: boolean; ticker?: string; revenueCr?: number | null; growthPct?: number | null; ebitdaPct?: number | null; patPct?: number | null; mcapCr?: number | null; valuationNote?: string; positioning: string; source?: string };
export type CompetitiveReport = {
  summary: string; market: { size?: string; growth?: string; drivers: string[]; headwinds: string[] };
  competitors: Competitor[]; subject: { strengths: string[]; weaknesses: string[] };
  angles: string[]; objections: { objection: string; answer: string }[]; risks: string[]; sources: { title: string; url?: string }[];
};

type DealRow = typeof deals.$inferSelect;

/** What the AI is told about the deal: the room, the desk's notes and the titles of what is in the data room. */
export async function dealBrief(d: DealRow) {
  const db = await getDb();
  const [notes, docs, files] = await Promise.all([
    db.select({ body: deskNotes.body, at: deskNotes.createdAt }).from(deskNotes).where(eq(deskNotes.dealId, d.id)).orderBy(desc(deskNotes.createdAt)).limit(25),
    db.select({ title: documents.title }).from(documents).where(eq(documents.dealId, d.id)),
    db.select({ title: deskFiles.title, kind: deskFiles.kind }).from(deskFiles).where(eq(deskFiles.dealId, d.id)),
  ]);
  const r = (d.room ?? {}) as Record<string, unknown>;
  const { compareDraft: _c, compare: _p, ...room } = r; void _c; void _p;
  return {
    company: d.company, sector: d.title, structure: d.category, round: d.roundLabel, roundCr: d.roundCr, preMoney: d.preMoney, pe: d.peLabel,
    listing: d.listingLabel, kind: d.debt ? "debt" : d.listed ? "listed (block or placement)" : d.land ? "land" : "unlisted equity",
    room: JSON.stringify(room).slice(0, 14000),
    deskNotes: notes.map((n) => `${n.at.toISOString().slice(0, 10)}: ${n.body.slice(0, 600)}`),
    dataRoom: docs.map((x) => x.title), deskFiles: files.map((x) => `${x.title}${x.kind ? ` (${x.kind})` : ""}`),
  };
}

export async function runModel(system: string, prompt: string, maxSearches: number, userId: number) {
  const client = new Anthropic();
  const messages: Anthropic.Messages.MessageParam[] = [{ role: "user", content: prompt }];
  let input = 0, output = 0, searches = 0, text = "", stop = "";
  for (let turn = 0; turn < 8; turn++) {
    const msg = await client.messages.stream({ model: MODEL(), max_tokens: 32000, system, messages,
      ...(maxSearches > 0 ? { tools: [{ type: "web_search_20250305" as const, name: "web_search" as const, max_uses: maxSearches, user_location: { type: "approximate" as const, country: "IN", timezone: "Asia/Kolkata" } }] } : {}) }).finalMessage();
    input += msg.usage.input_tokens; output += msg.usage.output_tokens;
    searches += (msg.usage as { server_tool_use?: { web_search_requests?: number } }).server_tool_use?.web_search_requests ?? 0;
    text = msg.content.filter((b): b is Anthropic.Messages.TextBlock => b.type === "text").map((b) => b.text).join("");
    stop = msg.stop_reason ?? "";
    if (msg.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: msg.content }); continue; }
    break;
  }
  const db = await getDb();
  await db.insert(aiUsage).values({ userId, inputTokens: input, outputTokens: output, searches }).catch(() => 0);
  // The answer is one JSON object, sometimes after a line of prose or inside a code fence: try each opening brace.
  const end = text.lastIndexOf("}");
  for (let i = text.indexOf("{"); i >= 0 && i < end; i = text.indexOf("{", i + 1)) {
    try { return JSON.parse(text.slice(i, end + 1)) as Record<string, unknown>; } catch { /* try the next brace */ }
  }
  throw new Error(stop === "max_tokens" ? "The research ran out of room before it finished. Run it again." : "The research did not come back in the expected shape. Run it again.");
}

/** Drops citation markup the model sometimes writes into its text ("<cite index="3-1">…</cite>"), keeping the words. */
const uncite = (t: string) => t.replace(/<\/cite>\)?/g, "").replace(/\(?<?cite(\s+index="[^"]*")?\s*>/g, "").replace(/\s{2,}/g, " ");
function cleanDeep<T>(v: T): T {
  if (typeof v === "string") return uncite(v) as T;
  if (Array.isArray(v)) return v.map(cleanDeep) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanDeep(x)])) as T;
  return v;
}
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const str = (v: unknown, n = 600) => (typeof v === "string" ? uncite(v).slice(0, n) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// ---------------------------------------------------------------- prospective investors
const INVESTORS = `You find prospective investors for one deal on an Indian pre-IPO and private-markets deal desk (SintraCap / Before the Bell, Mumbai).
Search the web for real investors who have recently done comparable deals in India: same sector, similar ticket, same stage (pre-IPO, SME IPO-bound, growth, secondary, or private credit for debt).
Good sources: Venture Intelligence and VCCEdge style news, Economic Times, Mint, Entrackr, Inc42, VCCircle, BSE/NSE shareholding of recent IPOs (pre-IPO allottees and anchor lists), DRHPs' pre-IPO placement sections, fund websites.
Cover a mix: family offices, pre-IPO and SME funds (Cat II/III AIFs), PMS houses, HNI syndicates and angel networks, strategic or corporate buyers, and wealth platforms that distribute deals. For a debt deal: NBFCs, private credit funds and banks that lend at that size.
Fit the ticket to the round: funds rarely write below ₹10 Cr; rounds under ₹15 Cr suit family offices, HNIs, PMS and syndicates.
Leave out every name in the "already in our CRM" list. Never invent a deal, a person or an email; give a contact only if it is published (a website contact page, a published deals email).
Return ONLY one JSON object:
{ "summary": string (3-4 sentences: who will buy this and why, and what will make it hard),
  "approach": string[] (4-6 concrete steps to sell this round, specific to the deal),
  "investors": { "name": string, "type": "Family office"|"Fund / AIF"|"PMS"|"Syndicate / angel network"|"Strategic"|"Wealth platform"|"Lender", "city": string, "ticket": string, "why": string (<= 200 chars), "evidence": string (a comparable deal they did, with year), "contact": string, "website": string, "source": string (url), "fit": number (1-100) }[]  (15-20 rows, best fit first),
  "sources": { "title": string, "url": string }[] }`;

async function runInvestors(d: DealRow, userId: number): Promise<InvestorsReport> {
  const db = await getDb();
  const [brief, crm, list] = await Promise.all([
    dealBrief(d),
    db.select({ name: offices.name }).from(offices).where(ne(offices.approval, "rejected")).limit(600),
    db.select({ name: dealInterest.name, firm: dealInterest.firm }).from(dealInterest).where(eq(dealInterest.dealId, d.id)),
  ]);
  const known = [...new Set([...crm.map((x) => x.name), ...list.flatMap((x) => [x.name, x.firm ?? ""])].filter(Boolean))];
  const out = await runModel(INVESTORS, `Today is ${new Date().toISOString().slice(0, 10)}.\nThe deal:\n${JSON.stringify(brief)}\n\nAlready in our CRM (leave these out): ${known.join("; ").slice(0, 12000)}\n\nFind the investors now. Output the JSON object only.`, 20, userId);
  const investors = arr(out.investors).map((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    return { name: str(o.name, 160), type: str(o.type, 40), city: str(o.city, 80), ticket: str(o.ticket, 80), why: str(o.why, 400), evidence: str(o.evidence, 400), contact: str(o.contact, 200), website: str(o.website, 300), source: str(o.source, 400), fit: Math.max(1, Math.min(100, Math.round(num(o.fit) ?? 50))) };
  }).filter((x) => x.name.length > 1 && !known.some((k) => k.toLowerCase() === x.name.toLowerCase())).sort((a, b) => b.fit - a.fit);
  return { summary: str(out.summary, 1200), approach: arr(out.approach).map((x) => str(x, 400)).filter(Boolean), investors, sources: arr(out.sources).map((x) => ({ title: str((x as Record<string, unknown>)?.title, 200), url: str((x as Record<string, unknown>)?.url, 400) })) };
}

// ---------------------------------------------------------------- competitive report
const COMPETITIVE = `You write a competitive research report on one company for the desk of an Indian pre-IPO deal desk. It is for the bankers who must sell the round, not for investors, so be frank.
Search the web for the company's market, its listed and unlisted competitors in India, and their latest numbers (screener.in, NSE/BSE filings, Tracxn or Tofler summaries, news). The company's own figures come only from the deal data given; never invent them.
Competitor figures: latest full financial year (FY to March), in ₹ crore and percent; null when not verified. For unlisted competitors give the last known funding valuation in valuationNote if public.
Return ONLY one JSON object:
{ "summary": string (4-6 sentences: where the company stands and the single biggest selling point and concern),
  "market": { "size": string, "growth": string, "drivers": string[] (3-5), "headwinds": string[] (2-4) },
  "competitors": { "name": string, "listed": boolean, "ticker": string, "revenueCr": number|null, "growthPct": number|null, "ebitdaPct": number|null, "patPct": number|null, "mcapCr": number|null, "valuationNote": string, "positioning": string (<= 160 chars), "source": string (url) }[] (6-10, listed first),
  "subject": { "strengths": string[] (3-6), "weaknesses": string[] (3-6) },
  "angles": string[] (4-6 pitch angles that will land with Indian family offices and funds, each one sentence, grounded in the numbers),
  "objections": { "objection": string, "answer": string }[] (5-8 objections an investor will raise, with the best honest answer; say when the answer is weak),
  "risks": string[] (4-6),
  "sources": { "title": string, "url": string }[] }`;

async function runCompetitive(d: DealRow, userId: number): Promise<CompetitiveReport> {
  const brief = await dealBrief(d);
  const out = await runModel(COMPETITIVE, `Today is ${new Date().toISOString().slice(0, 10)}.\nThe deal:\n${JSON.stringify(brief)}\n\nWrite the report now. Output the JSON object only.`, 18, userId);
  const m = (out.market ?? {}) as Record<string, unknown>, sub = (out.subject ?? {}) as Record<string, unknown>;
  const list = (v: unknown, n = 400) => arr(v).map((x) => str(x, n)).filter(Boolean);
  return {
    summary: str(out.summary, 1600),
    market: { size: str(m.size, 300), growth: str(m.growth, 300), drivers: list(m.drivers), headwinds: list(m.headwinds) },
    competitors: arr(out.competitors).map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      return { name: str(o.name, 120), listed: o.listed === true, ticker: str(o.ticker, 40), revenueCr: num(o.revenueCr), growthPct: num(o.growthPct), ebitdaPct: num(o.ebitdaPct), patPct: num(o.patPct), mcapCr: num(o.mcapCr), valuationNote: str(o.valuationNote, 200), positioning: str(o.positioning, 240), source: str(o.source, 400) };
    }).filter((x) => x.name),
    subject: { strengths: list(sub.strengths), weaknesses: list(sub.weaknesses) },
    angles: list(out.angles), risks: list(out.risks),
    objections: arr(out.objections).map((x) => ({ objection: str((x as Record<string, unknown>)?.objection, 300), answer: str((x as Record<string, unknown>)?.answer, 600) })).filter((x) => x.objection),
    sources: arr(out.sources).map((x) => ({ title: str((x as Record<string, unknown>)?.title, 200), url: str((x as Record<string, unknown>)?.url, 400) })),
  };
}

// ---------------------------------------------------------------- diligence first pass
const DD_AI = `You do a first pass over a basic diligence checklist for one company on an Indian pre-IPO deal desk. It is for the desk, not investors.
For each checklist item, say what the deal data, the desk's notes and the data-room titles show, and search the web for public facts: MCA status and filings (via Tofler, Zauba, The Company Check), litigation and NCLT cases, SEBI or RBI orders, adverse news on the company and its promoters, credit rating actions, GST registration status.
verdict: "ok" = evidence it is fine; "gap" = nothing seen yet, must be asked for; "flag" = something worrying found (say what and cite it); "unknown" = cannot tell from outside.
Never treat the absence of news as proof that an item is fine. Be specific and short.
Return ONLY one JSON object:
{ "summary": string (3-5 sentences: how far diligence can go and the main concerns),
  "items": { "<item key>": { "verdict": "ok"|"gap"|"flag"|"unknown", "finding": string (<= 220 chars), "source": string (url or "deal data") } },
  "questions": string[] (8-12 questions to send the company, most important first),
  "redFlags": string[] (0-6, only real findings with their source) }`;

async function runDd(d: DealRow, userId: number): Promise<DdAi> {
  const brief = await dealBrief(d);
  const items = DD.flatMap((s) => s.items.map((i) => `${i.key}: ${s.label} / ${i.label} (${i.hint})`));
  const out = await runModel(DD_AI, `Today is ${new Date().toISOString().slice(0, 10)}.\nThe deal:\n${JSON.stringify(brief)}\n\nThe checklist (key: section / item (what to check)):\n${items.join("\n")}\n\nDo the first pass now. Output the JSON object only.`, 15, userId);
  const raw = (out.items ?? {}) as Record<string, Record<string, unknown>>;
  const keys = new Set(DD.flatMap((s) => s.items.map((i) => i.key)));
  const res: DdAi["items"] = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!keys.has(k) || !v) continue;
    const verdict = ["ok", "gap", "flag", "unknown"].includes(String(v.verdict)) ? (v.verdict as DdAi["items"][string]["verdict"]) : "unknown";
    res[k] = { verdict, finding: str(v.finding, 400), source: str(v.source, 400) };
  }
  return { summary: str(out.summary, 1600), items: res, questions: arr(out.questions).map((x) => str(x, 400)).filter(Boolean), redFlags: arr(out.redFlags).map((x) => str(x, 400)).filter(Boolean) };
}

// ---------------------------------------------------------------- running and reading
export const KIND_LABEL: Record<ResearchKind, string> = { investors: "Prospective investors", competitive: "Competitive report", dd_ai: "Diligence first pass", outreach: "Outreach drafts", pack: "Investor pack" };

/** Starts a run row; returns null when one of the same kind is already running (started in the last 10 minutes). */
export async function startRun(dealId: number, kind: ResearchKind, by: { id: number; name: string }) {
  const db = await getDb();
  const [busy] = await db.select({ id: dealResearch.id, at: dealResearch.createdAt }).from(dealResearch)
    .where(and(eq(dealResearch.dealId, dealId), eq(dealResearch.kind, kind), eq(dealResearch.status, "running"))).orderBy(desc(dealResearch.createdAt)).limit(1);
  if (busy && Date.now() - +busy.at < 10 * 60e3) return null;
  const [row] = await db.insert(dealResearch).values({ dealId, kind, status: "running", userId: by.id, who: by.name }).returning({ id: dealResearch.id });
  return row.id;
}

export async function finishRun(runId: number, dealId: number, kind: ResearchKind, by: { id: number; name: string }) {
  const db = await getDb();
  try {
    const [d] = await db.select().from(deals).where(eq(deals.id, dealId));
    if (!d) throw new Error("Deal not found");
    const data: Record<string, unknown> = kind === "investors" ? await runInvestors(d, by.id) : kind === "competitive" ? await runCompetitive(d, by.id)
      : kind === "outreach" ? await (await import("@/lib/outreach")).draftOutreach(d, by) : kind === "pack" ? await (await import("@/lib/pack")).writePack(d, by.id) : await runDd(d, by.id);
    await db.update(dealResearch).set({ status: "done", data, finishedAt: new Date() }).where(eq(dealResearch.id, runId));
    const what = kind === "investors" ? `${(data as InvestorsReport).investors.length} prospective investors found` : kind === "competitive" ? `competitive report written (${(data as CompetitiveReport).competitors.length} competitors)`
      : kind === "outreach" ? `outreach emails drafted for ${data.drafted} investors, waiting for approval` : kind === "pack" ? "investor pack written" : "diligence first pass done";
    await db.insert(deskNotes).values({ dealId, body: `Research: ${what}. See Research and diligence on the deal page.`, userId: by.id, who: `${by.name} (AI research)` }).catch(() => 0);
  } catch (e) {
    await db.update(dealResearch).set({ status: "failed", error: (e as Error).message.slice(0, 500), finishedAt: new Date() }).where(eq(dealResearch.id, runId));
  }
}

export type ResearchRow = typeof dealResearch.$inferSelect;
/** The latest run of each kind on a deal (done, running or failed), the last good one when the latest failed, and the checklist sheet. */
export async function researchFor(dealId: number) {
  const db = await getDb();
  const rows = (await db.select().from(dealResearch).where(eq(dealResearch.dealId, dealId)).orderBy(desc(dealResearch.createdAt)).limit(60)).map((r) => ({ ...r, data: cleanDeep(r.data) }));
  const latest = (k: string) => rows.find((r) => r.kind === k) ?? null;
  const lastDone = (k: string) => rows.find((r) => r.kind === k && r.status === "done") ?? null;
  const sheetRow = rows.find((r) => r.kind === "dd" && r.status === "sheet") ?? null;
  return {
    investors: { latest: latest("investors"), done: lastDone("investors") },
    competitive: { latest: latest("competitive"), done: lastDone("competitive") },
    dd: { latest: latest("dd_ai"), done: lastDone("dd_ai"), sheet: (sheetRow?.data as DdSheet | undefined) ?? null, sheetId: sheetRow?.id ?? null },
    outreach: { latest: latest("outreach"), done: lastDone("outreach") },
    pack: { latest: latest("pack"), done: lastDone("pack") },
    running: rows.some((r) => r.status === "running" && Date.now() - +r.createdAt < 10 * 60e3),
  };
}
