/*
 * Land units used in Maharashtra records, and money formatting.
 *  - 7/12 extracts record area as hectare.are.square-metre ("H.R.", e.g. 1.20.50 = 1 ha + 20 are + 50 m²).
 *  - Funds think in acres. 1 acre = 4,046.8564224 m²; 1 hectare = 10,000 m²; 1 are = 100 m²; 1 guntha = 101.17 m².
 */

export const SQM_PER_ACRE = 4046.8564224;
export const SQM_PER_HECTARE = 10_000;
export const SQM_PER_GUNTHA = SQM_PER_ACRE / 40;

export const acresToSqm = (acres: number) => acres * SQM_PER_ACRE;
export const sqmToAcres = (sqm: number) => sqm / SQM_PER_ACRE;

/** Parses an area typed as H.R. ("1.20.50", "1-20-50", "1.20"), acres ("4.5 ac"), guntha ("12 g") or m² ("5000 sqm"). */
export function parseArea(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/,/g, "");
  if (!s) return null;
  let m = s.match(/^(\d+(?:\.\d+)?)\s*(ac|acre|acres)$/);
  if (m) return acresToSqm(Number(m[1]));
  m = s.match(/^(\d+(?:\.\d+)?)\s*(g|guntha|gunthas)$/);
  if (m) return Number(m[1]) * SQM_PER_GUNTHA;
  m = s.match(/^(\d+(?:\.\d+)?)\s*(sqm|sq m|m2|m²)$/);
  if (m) return Number(m[1]);
  m = s.match(/^(\d+(?:\.\d+)?)\s*(ha|hectare|hectares)$/);
  if (m) return Number(m[1]) * SQM_PER_HECTARE;
  // H.R.: hectares . ares [. square metres]
  m = s.match(/^(\d+)\s*[.\-]\s*(\d{1,2})(?:\s*[.\-]\s*(\d{1,2}))?\s*(h\.?r\.?)?$/);
  if (m) return Number(m[1]) * SQM_PER_HECTARE + Number(m[2]) * 100 + Number(m[3] ?? 0);
  return null;
}

/** 12,345 m² → "1.23.45 H.R." */
export function formatHR(sqm: number | null | undefined): string {
  if (sqm == null || !Number.isFinite(sqm)) return "—";
  const total = Math.round(sqm);
  const ha = Math.floor(total / SQM_PER_HECTARE);
  const are = Math.floor((total % SQM_PER_HECTARE) / 100);
  const m2 = total % 100;
  return `${ha}.${String(are).padStart(2, "0")}.${String(m2).padStart(2, "0")} H.R.`;
}

export function formatAcres(sqm: number | null | undefined, digits = 2): string {
  if (sqm == null || !Number.isFinite(sqm)) return "—";
  return `${sqmToAcres(sqm).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ac`;
}

/** ₹ in Indian style: crores above ₹1 Cr, lakhs above ₹1 lakh. */
export function formatINR(value: number | string | null | undefined, opts: { exact?: boolean } = {}): string {
  if (value == null || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (!opts.exact && Math.abs(n) >= 1e7) return `₹${(n / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Cr`;
  if (!opts.exact && Math.abs(n) >= 1e5) return `₹${(n / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 2 })} L`;
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

/** Same, with "Rs" instead of ₹ — for PDF fonts that may lack the rupee glyph. */
export function formatRs(value: number | string | null | undefined): string {
  return formatINR(value).replace("₹", "Rs ");
}

/** Parses "3.2 Cr", "45 L", "4,50,00,000" into rupees. */
export function parseINR(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/[₹,\s]|rs\.?/g, "");
  if (!s) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)(cr|crore|crores|l|lakh|lakhs|lac|lacs)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!m[2]) return n;
  return m[2].startsWith("c") ? n * 1e7 : n * 1e5;
}

export function normaliseName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\b(shri|shree|smt|sau|kum|mr|mrs|ms|late|kai)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
