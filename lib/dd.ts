// The desk's basic diligence checklist for a pre-IPO or unlisted deal. Pure data, no server imports, so the console and
// the AI first pass (lib/research.ts) share the same list. Each item has match words: a data-room document or desk file
// whose title contains one of them is shown next to the item as "possibly in the room".

export type DdItem = { key: string; label: string; hint: string; match?: RegExp; secondaryOnly?: boolean };
export type DdSection = { id: string; label: string; items: DdItem[] };

export const DD: DdSection[] = [
  { id: "corp", label: "Corporate and cap table", items: [
    { key: "incorp", label: "Incorporation documents", hint: "Certificate of incorporation, MOA and AOA as amended", match: /\b(moa|aoa|incorporation|articles of association|memorandum of association)\b/i },
    { key: "mca", label: "MCA master data and filings", hint: "Company is active; AOC-4 and MGT-7 filed for the last three years", match: /\b(mca|aoc|mgt|roc)\b/i },
    { key: "captable", label: "Cap table, fully diluted", hint: "Every holder, ESOP pool, CCPS and warrants with conversion terms", match: /cap ?table|shareholding|share ?holding/i },
    { key: "allotments", label: "Past allotments complied", hint: "PAS-3 and private placement filings, valuation reports for each round", match: /\b(pas-?3|allotment|valuation report)\b/i },
    { key: "minutes", label: "Board and shareholder minutes", hint: "Last three years; look for disputes, related-party approvals, resignations", match: /minutes/i },
    { key: "charges", label: "Charges on assets", hint: "MCA charge register matches the debt schedule", match: /charge/i },
  ]},
  { id: "promoters", label: "Promoters and governance", items: [
    { key: "kyc", label: "Promoter KYC and background", hint: "DIN, other directorships, past ventures and how they ended", match: /\b(kyc|din|promoter profile)\b/i },
    { key: "promoterlit", label: "Promoter litigation and defaults", hint: "Court cases, wilful defaulter or SEBI debarment lists, credit report", match: /cibil|credit report|litigation/i },
    { key: "rpt", label: "Related-party transactions", hint: "Size against revenue, pricing, group companies trading with the company", match: /related.?party|rpt/i },
    { key: "board", label: "Board and key managers", hint: "Independent directors, CFO and company secretary in place for listing" },
    { key: "auditor", label: "Statutory auditor", hint: "Peer-reviewed firm (needed for an IPO); any change or resignation and why", match: /auditor/i },
  ]},
  { id: "fin", label: "Financials", items: [
    { key: "audited", label: "Audited financials, three years", hint: "Signed accounts with notes, auditor's report and CARO", match: /audited|annual report|financial statements|\bfy ?2\d/i },
    { key: "current", label: "Current year numbers", hint: "Provisional or monthly MIS for the year to date", match: /\bmis\b|provisional|h1|q[1-4]/i },
    { key: "qualifications", label: "Audit qualifications", hint: "Qualified opinions, emphasis of matter, CARO remarks" },
    { key: "revenue", label: "Revenue quality and concentration", hint: "Top 10 customers' share, contract terms, one-off income", match: /customer|revenue/i },
    { key: "wc", label: "Working capital", hint: "Receivable and inventory ageing, write-offs, cash conversion", match: /ageing|aging|receivable|inventory/i },
    { key: "debt", label: "Debt and covenants", hint: "Lender list, sanction letters, covenants, personal guarantees, overdues", match: /sanction|loan|debt|borrowing/i },
    { key: "contingent", label: "Contingent liabilities", hint: "Guarantees given, disputed taxes, pending claims" },
    { key: "projections", label: "Projections and assumptions", hint: "Model with the drivers; compare against the last three years' actuals", match: /projection|model|forecast|business plan/i },
  ]},
  { id: "tax", label: "Tax and statutory", items: [
    { key: "gst", label: "GST returns reconciled", hint: "GSTR-1 and 3B turnover against the books", match: /\bgst/i },
    { key: "itax", label: "Income tax", hint: "Returns filed, assessments open, demands and appeals", match: /income tax|\bitr\b|assessment/i },
    { key: "labour", label: "TDS, PF and ESI", hint: "Deposited on time; no notices", match: /\b(tds|pf|esi|epf)\b/i },
  ]},
  { id: "biz", label: "Business and operations", items: [
    { key: "model", label: "Business model and unit economics", hint: "How it makes money, margins by product or segment", match: /\b(im|information memorandum|pitch|deck|teaser)\b/i },
    { key: "contracts", label: "Key customer and supplier contracts", hint: "Terms, exclusivity, termination rights, dependence on one supplier", match: /agreement|contract|purchase order|\bpo\b/i },
    { key: "licences", label: "Licences and approvals", hint: "Factory, pollution, FSSAI, BIS, defence or sector licences as relevant", match: /licen[cs]e|approval|certificate|consent to operate|fssai|\bbis\b/i },
    { key: "assets", label: "Plant, property and leases", hint: "Title or lease of each site; capacity and utilisation; a site visit", match: /lease|title|property|plant|site visit/i },
    { key: "ip", label: "Brand and IP", hint: "Trademarks and patents held by the company, not the promoter", match: /trademark|patent/i },
    { key: "people", label: "Key people", hint: "Second line of management, attrition, key-person risk" },
  ]},
  { id: "legal", label: "Legal and regulatory", items: [
    { key: "litigation", label: "Litigation by and against the company", hint: "Material cases, amounts, status; search e-courts and NCLT", match: /litigation|legal|case/i },
    { key: "notices", label: "Regulatory notices", hint: "SEBI, RBI, pollution board, labour or sector regulators" },
    { key: "insurance", label: "Insurance", hint: "Assets, stock, liability and key-person cover", match: /insurance|policy/i },
    { key: "media", label: "Adverse media", hint: "News and web search on the company and promoters" },
  ]},
  { id: "txn", label: "The deal and the listing", items: [
    { key: "terms", label: "Instrument and terms", hint: "Price, equity or CCPS, conversion, ratchet if the IPO slips, information rights", match: /term ?sheet|sha|ssa|subscription/i },
    { key: "valuation", label: "Valuation support", hint: "Registered valuer or merchant banker report; peers and last round", match: /valuation/i },
    { key: "proceeds", label: "Use of the money", hint: "What the round pays for and when" },
    { key: "ipoplan", label: "IPO plan", hint: "Merchant banker appointed, SME or main board, financial year it lists on, timeline", match: /\bipo\b|drhp|merchant bank/i },
    { key: "lockin", label: "Lock-in and exit", hint: "Six-month lock-in for pre-IPO holders after listing; what happens if the IPO does not come" },
    { key: "sellertitle", label: "Seller's title to the shares", hint: "Shares in demat, no pledge, ROFR or transfer limits in the articles", match: /demat|isin|cml|transfer/i, secondaryOnly: true },
  ]},
  { id: "refs", label: "References", items: [
    { key: "custref", label: "Customer or channel calls", hint: "Two or three calls with customers or distributors" },
    { key: "invref", label: "Existing investors and lenders", hint: "What earlier investors and the lead bank say" },
  ]},
];

export const DD_STATUS = [
  { id: "pending", label: "Not started" },
  { id: "requested", label: "Asked for" },
  { id: "received", label: "Received" },
  { id: "ok", label: "Checked, fine" },
  { id: "issue", label: "Issue" },
  { id: "na", label: "Not relevant" },
] as const;
export type DdStatus = (typeof DD_STATUS)[number]["id"];
export const isDdStatus = (v: unknown): v is DdStatus => DD_STATUS.some((x) => x.id === v);

/** The hand-kept sheet: one entry per item key. */
export type DdSheet = { items: Record<string, { status: DdStatus; note?: string; by?: string; at?: string }> };
/** The AI first pass: what it found per item, plus questions for the company. */
export type DdAi = { summary: string; items: Record<string, { verdict: "ok" | "gap" | "flag" | "unknown"; finding: string; source?: string }>; questions: string[]; redFlags: string[] };

export const ddItems = (secondary: boolean) => DD.map((s) => ({ ...s, items: s.items.filter((i) => !i.secondaryOnly || secondary) }));

/** Progress for a sheet: items closed (checked, issue noted or not relevant) out of all. */
export function ddProgress(sheet: DdSheet | null, secondary: boolean) {
  const all = ddItems(secondary).flatMap((s) => s.items);
  const st = (k: string) => sheet?.items[k]?.status ?? "pending";
  const closed = all.filter((i) => ["ok", "issue", "na"].includes(st(i.key))).length;
  const issues = all.filter((i) => st(i.key) === "issue").length;
  const inHand = all.filter((i) => st(i.key) === "received").length;
  return { total: all.length, closed, issues, inHand, pct: Math.round((closed / all.length) * 100) };
}
