import "server-only";
// The investor pack for one deal: a PDF the desk sends to an investor who has shown interest, so every investor gets the
// same complete picture the same day. Built from the room (the desk's approved investor content), the competitive report
// (market and listed peers), an investor-facing Q&A the assistant writes from the desk's research, and how far diligence
// has got (statuses only, never the desk's notes or the AI's flags). The desk reads it before it goes anywhere.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { dealResearch, deals } from "@/db/schema";
import type { CompetitiveReport, Job } from "@/lib/research";
import { DD, ddItems, ddProgress, type DdSheet } from "@/lib/dd";
import type { RoomContent } from "@/lib/types";
import { DESK_EMAIL, SITE_URL } from "@/lib/site";

type DealRow = typeof deals.$inferSelect;
export type PackText = { oneLiner: string; highlights: string[]; faq: { q: string; a: string }[]; market: string };

const SYSTEM = `You write the text of an investor pack for one company on Before the Bell, the pre-IPO deal desk of SintraCap Advisors LLP, Mumbai.
It goes to an investor who has asked to see the deal. It must be accurate, plain and fair: an investor should trust it more for its honesty.
Write from the deal room (what the desk has approved for investors) and the desk's research. The research includes frank internal views; turn them into fair investor-facing statements and never copy internal commentary ("weak answer", "story sale", the desk's tactics).
Never mention fees, commissions, minimum tickets, who referred the deal, or who is selling (never name a selling fund). Say "provisional" or "unaudited" where that is the case, and "company projections" for forecasts. No promises of returns, no superlatives.
Return ONLY one JSON object:
{ "oneLiner": string (<= 160 chars: what the company does and its edge),
  "highlights": string[] (4-6 investment highlights, one sentence each, each with a number),
  "market": string (2-3 sentences on the market and where the company sits),
  "faq": { "q": string, "a": string }[] (6-8 questions a careful investor asks, answered factually in 1-3 sentences; include the hard ones: audit status, margins against peers, customer concentration, listing timeline, use of money, exit) }`;

/** The research assistant's instructions for the pack text. */
export async function packJob(d: DealRow): Promise<Job> {
  const db = await getDb();
  const [comp] = await db.select({ data: dealResearch.data }).from(dealResearch)
    .where(and(eq(dealResearch.dealId, d.id), eq(dealResearch.kind, "competitive"), eq(dealResearch.status, "done"))).orderBy(desc(dealResearch.createdAt)).limit(1);
  const r = (d.room ?? {}) as RoomContent;
  const room = { company: d.company, structure: d.category, round: d.roundLabel ?? r.round, preMoney: d.preMoney, listing: d.listingLabel, lede: r.lede, why: r.why,
    snapshot: r.snapshot, fin: r.fin, terms: r.terms, risks: r.risks, path: r.path, feed: r.feed?.slice(0, 6) };
  return { system: SYSTEM, maxSearches: 0, prompt: `Deal room:\n${JSON.stringify(room).slice(0, 16000)}\n\nDesk research (internal):\n${JSON.stringify(comp?.data ?? {}).slice(0, 14000)}\n\nWrite the pack text now. Output the JSON object only.` };
}

/** The pack text, checked and trimmed, from the assistant's answer. */
export function applyPack(out: Record<string, unknown>): PackText & Record<string, unknown> {
  const s = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const list = (v: unknown, n: number) => (Array.isArray(v) ? v.map((x) => s(x, n)).filter(Boolean) : []);
  return {
    oneLiner: s(out.oneLiner, 220), highlights: list(out.highlights, 300), market: s(out.market, 900),
    faq: (Array.isArray(out.faq) ? out.faq : []).map((x) => ({ q: s((x as Record<string, unknown>)?.q, 240), a: s((x as Record<string, unknown>)?.a, 700) })).filter((x) => x.q && x.a),
  };
}

// ---------------------------------------------------------------- the PDF
const safe = (t: string) => String(t ?? "").replace(/₹\s*/g, "Rs ").replace(/\(Rs Cr/g, "(Rs Cr").replace(/Rs (?=Cr\b)/g, "Rs ").replace(/[→]/g, "->").replace(/[≈]/g, "~").replace(/[^\x20-\x7E\xA0-\xFF‘’“”–—•]/g, "");
function wrap(text: string, font: PDFFont, size: number, width: number) {
  const out: string[] = [];
  for (const para of safe(text).split(/\n/)) {
    let line = "";
    for (const w of para.split(/\s+/).filter(Boolean)) { const t = line ? `${line} ${w}` : w; if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; } else line = t; }
    out.push(line);
  }
  return out;
}

export async function packPdf(dealId: number) {
  const db = await getDb();
  const [d] = await db.select().from(deals).where(eq(deals.id, dealId));
  if (!d) return null;
  const rows = await db.select().from(dealResearch).where(eq(dealResearch.dealId, dealId)).orderBy(desc(dealResearch.createdAt));
  const pack = rows.find((x) => x.kind === "pack" && x.status === "done")?.data as PackText | undefined;
  if (!pack) return null;
  const comp = rows.find((x) => x.kind === "competitive" && x.status === "done")?.data as CompetitiveReport | undefined;
  const sheet = rows.find((x) => x.kind === "dd" && x.status === "sheet")?.data as DdSheet | undefined;
  const r = (d.room ?? {}) as RoomContent;
  const today = new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);

  const doc = await PDFDocument.create();
  doc.setTitle(`${d.company} · Investor pack`); doc.setAuthor("Before the Bell · SintraCap Advisors LLP");
  const reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold), ser = await doc.embedFont(StandardFonts.TimesRomanBold);
  const W = 595, H = 842, M = 48, CW = W - 2 * M;
  const NAVY = rgb(0.055, 0.11, 0.24), INK = rgb(0.11, 0.14, 0.2), INK2 = rgb(0.3, 0.34, 0.44), INK3 = rgb(0.47, 0.5, 0.58), BLUE = rgb(0.17, 0.36, 1), RULE = rgb(0.87, 0.89, 0.93), TINT = rgb(0.95, 0.96, 0.985), GREEN = rgb(0.05, 0.54, 0.37);
  let page: PDFPage = doc.addPage([W, H]); let y = H - M; let n = 1;
  const foot = () => {
    page.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.5, color: RULE });
    page.drawText(safe(`Confidential · prepared for the named recipient only · not an offer to the public · ${today}`), { x: M, y: 28, size: 7, font: reg, color: INK3 });
    const p = `${n}`; page.drawText(p, { x: W - M - reg.widthOfTextAtSize(p, 7.5), y: 28, size: 7.5, font: reg, color: INK3 });
  };
  const next = () => { foot(); page = doc.addPage([W, H]); n++; y = H - M; page.drawText(safe(`${d.company} · Investor pack`), { x: M, y: y - 8, size: 8, font: bold, color: INK3 }); y -= 26; };
  const need = (h: number) => { if (y - h < 56) next(); };
  const text = (t: string, o: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; x?: number; w?: number; lead?: number } = {}) => {
    const size = o.size ?? 10, font = o.font ?? reg, lead = o.lead ?? size * 1.45, x = o.x ?? M, w = o.w ?? CW;
    for (const ln of wrap(t, font, size, w)) { need(lead); page.drawText(ln, { x, y: y - size, size, font, color: o.color ?? INK }); y -= lead; }
  };
  const h2 = (t: string) => { need(60); y -= 14; page.drawText(safe(t), { x: M, y: y - 14, size: 14, font: ser, color: NAVY }); y -= 20; page.drawLine({ start: { x: M, y }, end: { x: M + 36, y }, thickness: 2, color: BLUE }); y -= 12; };
  const bullets = (items: string[], color = BLUE) => { for (const b of items) { need(16); page.drawCircle({ x: M + 4, y: y - 6.5, size: 2.2, color }); const y0 = y; text(b, { x: M + 14, w: CW - 14, size: 10 }); if (y === y0) y -= 14; y -= 3; } };

  // Cover band
  page.drawRectangle({ x: 0, y: H - 190, width: W, height: 190, color: NAVY });
  page.drawText("BEFORE THE BELL", { x: M, y: H - 52, size: 9, font: bold, color: rgb(0.62, 0.7, 0.9) });
  page.drawText(safe("Investor pack"), { x: W - M - reg.widthOfTextAtSize("Investor pack", 9), y: H - 52, size: 9, font: reg, color: rgb(0.62, 0.7, 0.9) });
  let cy = H - 92;
  for (const ln of wrap(d.company, ser, 28, CW)) { page.drawText(ln, { x: M, y: cy, size: 28, font: ser, color: rgb(1, 1, 1) }); cy -= 32; }
  for (const ln of wrap(pack.oneLiner || r.lede || "", reg, 11, CW)) { page.drawText(ln, { x: M, y: cy, size: 11, font: reg, color: rgb(0.85, 0.88, 0.95) }); cy -= 15; }
  y = H - 210;
  // Key terms strip
  const terms: [string, string][] = ([["Round", d.roundLabel ?? r.round ?? ""], ["Structure", d.category], ["Pre-money", d.preMoney ?? ""], ["Target listing", d.listingLabel ?? ""]] as [string, string][]).filter(([, v]) => v);
  if (terms.length) {
    const cw = CW / terms.length;
    page.drawRectangle({ x: M, y: y - 52, width: CW, height: 52, color: TINT });
    terms.forEach(([k, v], i) => {
      page.drawText(safe(k.toUpperCase()), { x: M + 12 + i * cw, y: y - 18, size: 7, font: bold, color: INK3 });
      wrap(v, bold, 10.5, cw - 18).slice(0, 2).forEach((ln, j) => page.drawText(ln, { x: M + 12 + i * cw, y: y - 33 - j * 12, size: 10.5, font: bold, color: INK }));
    });
    y -= 70;
  }
  if (r.snapshot?.length) {
    const cells = r.snapshot.slice(0, 8), per = 4, cw = CW / per;
    cells.forEach((c, i) => {
      const cx = M + (i % per) * cw, cyy = y - Math.floor(i / per) * 46;
      page.drawText(safe(c.v), { x: cx, y: cyy - 18, size: 15, font: bold, color: NAVY });
      page.drawText(safe(c.k), { x: cx, y: cyy - 31, size: 8, font: reg, color: INK3 });
    });
    y -= Math.ceil(cells.length / per) * 46 + 6;
  }
  h2("Investment highlights"); bullets(pack.highlights);
  if (r.why) { h2("Why it is on the desk"); text(r.why); }

  if (r.fin?.rows?.length) {
    h2(`Financials${r.fin.unit ? ` (${r.fin.unit})` : ""}`);
    const cols = r.fin.cols, lw = 150, cw = (CW - lw) / Math.max(1, cols.length);
    need(20); cols.forEach((c, i) => page.drawText(safe(c), { x: M + lw + i * cw + cw - 8 - bold.widthOfTextAtSize(safe(c), 8.5), y: y - 10, size: 8.5, font: bold, color: INK3 })); y -= 18;
    r.fin.rows.forEach((row, ri) => {
      need(18); if (ri % 2 === 0) page.drawRectangle({ x: M, y: y - 14, width: CW, height: 17, color: TINT });
      page.drawText(safe(row.label).slice(0, 34), { x: M + 6, y: y - 10, size: 9, font: reg, color: INK });
      row.vals.forEach((v, i) => page.drawText(safe(v), { x: M + lw + i * cw + cw - 8 - reg.widthOfTextAtSize(safe(v), 9), y: y - 10, size: 9, font: reg, color: INK }));
      y -= 17;
    });
    if (r.fin.note) { y -= 4; text(r.fin.note, { size: 8, color: INK3 }); }
  }

  if (comp?.competitors?.length) {
    h2("Market and listed peers");
    if (pack.market) { text(pack.market); y -= 6; }
    const heads = ["Company", "Revenue (Rs Cr)", "Growth", "EBITDA", "PAT", "Market cap (Rs Cr)"], xs = [0, 190, 280, 335, 390, 440];
    need(20); heads.forEach((h, i) => page.drawText(h, { x: M + xs[i], y: y - 10, size: 7.5, font: bold, color: INK3 })); y -= 17;
    const f = (v: number | null | undefined, pc = false) => (v == null ? "-" : pc ? `${+v.toFixed(1)}%` : Math.round(v).toLocaleString("en-IN"));
    comp.competitors.slice(0, 10).forEach((c, ri) => {
      need(17); if (ri % 2 === 0) page.drawRectangle({ x: M, y: y - 13, width: CW, height: 16, color: TINT });
      const vals = [safe(c.name).slice(0, 36) + (c.listed ? "" : " (unlisted)"), f(c.revenueCr), f(c.growthPct, true), f(c.ebitdaPct, true), f(c.patPct, true), c.mcapCr != null ? f(c.mcapCr) : "-"];
      vals.forEach((v, i) => page.drawText(v, { x: M + xs[i] + (i === 0 ? 6 : 0), y: y - 9.5, size: 8.5, font: i === 0 ? bold : reg, color: INK })); y -= 16;
    });
    y -= 4; text("Peer figures from public filings and market data for the latest full year; check before relying on them.", { size: 7.5, color: INK3 });
  }

  if (r.terms?.length) { h2("Terms"); for (const t of r.terms) { need(16); page.drawText(safe(t.k), { x: M, y: y - 10, size: 9, font: bold, color: INK2 }); const y0 = y; text(t.v, { x: M + 150, w: CW - 150, size: 9.5 }); if (y === y0) y -= 14; y -= 2; } }

  if (pack.faq.length) {
    h2("Questions investors ask");
    for (const q of pack.faq) { need(40); text(q.q, { font: bold, size: 10 }); y -= 1; text(q.a, { size: 9.5, color: INK2 }); y -= 8; }
  }

  if (r.risks?.length) { h2("Risks"); for (const k of r.risks) { need(30); text(k.t, { font: bold, size: 10 }); text(k.d, { size: 9.5, color: INK2 }); y -= 6; } }

  // Diligence: section-level status only.
  const secondary = /secondary/i.test(`${d.category} ${d.roundLabel ?? ""}`);
  const prog = ddProgress(sheet ?? null, secondary);
  h2("Diligence so far");
  text(`${prog.closed} of ${prog.total} checklist items reviewed by the desk; ${prog.inHand} more received and under review. Documents are shared in the data room after an NDA.`, { size: 9.5, color: INK2 }); y -= 6;
  for (const s of ddItems(secondary)) {
    const done = s.items.filter((i) => ["ok", "na"].includes(sheet?.items[i.key]?.status ?? "")).length;
    const got = s.items.filter((i) => ["received", "issue"].includes(sheet?.items[i.key]?.status ?? "")).length;
    need(18);
    page.drawText(safe(s.label), { x: M, y: y - 10, size: 9.5, font: reg, color: INK });
    const bx = M + 230, bw = 170;
    page.drawRectangle({ x: bx, y: y - 11, width: bw, height: 6, color: RULE });
    if (done) page.drawRectangle({ x: bx, y: y - 11, width: bw * (done / s.items.length), height: 6, color: GREEN });
    if (got) page.drawRectangle({ x: bx + bw * (done / s.items.length), y: y - 11, width: bw * (got / s.items.length), height: 6, color: rgb(0.85, 0.65, 0.2) });
    const lab = `${done} reviewed${got ? ` · ${got} in review` : ""} of ${s.items.length}`;
    page.drawText(lab, { x: bx + bw + 10, y: y - 10, size: 8.5, font: reg, color: INK3 });
    y -= 17;
  }
  void DD;

  y -= 14; need(70);
  page.drawRectangle({ x: M, y: y - 58, width: CW, height: 58, color: TINT });
  page.drawText("Next step", { x: M + 14, y: y - 20, size: 10, font: bold, color: NAVY });
  page.drawText(safe("A call with the promoters, and the data room under NDA. Reply to the email this came with, or write to"), { x: M + 14, y: y - 35, size: 9, font: reg, color: INK2 });
  page.drawText(safe(`${DESK_EMAIL} · ${SITE_URL.replace(/^https?:\/\//, "")}`), { x: M + 14, y: y - 48, size: 9, font: bold, color: BLUE });
  y -= 70;
  text("This pack is for information only and is not an offer or solicitation to the public. Figures marked provisional or projected are the company's and are unaudited. Investors should make their own assessment and take their own advice. Before the Bell is operated by SintraCap Advisors LLP, Mumbai.", { size: 7.5, color: INK3 });
  foot();
  return { bytes: await doc.save(), company: d.company };
}
