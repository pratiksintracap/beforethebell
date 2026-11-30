import { z } from "zod";
import { SQM_PER_ACRE } from "@/lib/land/units";

/*
 * Site inputs per deal (stored in deals.site). Everything is optional: an empty field means "not known yet",
 * which keeps the matching checklist line amber.
 */

const num = z.coerce.number().finite().nonnegative().optional();
const tri = z.enum(["yes", "no", "unknown"]).optional();

export const siteSchema = z.object({
  road: z
    .object({
      frontageM: num,
      widthM: num,
      type: z.enum(["NH", "SH", "MDR", "ODR", "village", "private", "none", "unknown"]).optional(),
      legalAccess: z.enum(["on_record", "in_use_only", "none", "unknown"]).optional(),
      trailerAccess: z.enum(["ok", "constrained", "no", "unknown"]).optional(),
      trailerNotes: z.string().max(2000).optional(),
      dpRoad: z.enum(["none", "adds", "cuts", "unknown"]).optional(),
      dpRoadCutSqm: num,
      notes: z.string().max(4000).optional(),
    })
    .partial()
    .default({}),
  contour: z
    .object({
      levelDiffToRoadM: z.coerce.number().finite().optional(), // + = site above road, − = below
      cutFillCum: num,
      cutFillRatePerCum: num,
      floodRisk: z.enum(["low", "medium", "high", "unknown"]).optional(),
      nala: tri,
      nalaBufferSqm: num,
      ecoZone: z.enum(["none", "forest", "esz", "crz", "wetland", "unknown"]).optional(),
      indicative: z
        .object({ minM: num, maxM: num, slopePct: num, source: z.string().optional(), at: z.string().optional() })
        .partial()
        .optional(),
      notes: z.string().max(4000).optional(),
    })
    .partial()
    .default({}),
  zoning: z
    .object({
      zone: z.string().max(200).optional(),
      authority: z.enum(["MMRDA", "PMRDA", "MIDC", "Collector", "Gram Panchayat", "Municipal Corporation", "Other", "unknown"]).optional(),
      plan: z.string().max(200).optional(), // e.g. "Bhiwandi Surrounding Notified Area RP"
      convertible: tri,
      fsi: num,
      setbackSqm: num,
      openSpacePct: num,
      naPremium: num,
      notes: z.string().max(4000).optional(),
    })
    .partial()
    .default({}),
  utilities: z
    .object({
      water: z.enum(["borewell", "midc", "gram_panchayat", "tanker", "none", "unknown"]).optional(),
      ht: tri,
      htKv: num,
      htLengthM: num,
      htCorridorSqm: num, // overrides length × right-of-way width when entered
      pipeline: tri,
      pipelineCorridorSqm: num,
      substation: z.string().max(200).optional(),
      substationKm: num,
      substationKv: num,
      loadMva: num,
      notes: z.string().max(4000).optional(),
    })
    .partial()
    .default({}),
  otherDeductionSqm: num,
  otherDeductionNote: z.string().max(500).optional(),
});

export type Site = z.infer<typeof siteSchema>;

export function parseSite(raw: unknown): Site {
  const r = siteSchema.safeParse(raw ?? {});
  return r.success ? r.data : siteSchema.parse({});
}

/**
 * Overhead line right-of-way widths (metres), from the Ministry of Power guidelines on compensation for
 * transmission-line corridors (2015). Used only when no corridor area is entered by hand.
 */
export const HT_ROW_WIDTH_M: Record<number, number> = { 11: 7, 22: 11, 33: 15, 66: 18, 110: 22, 132: 27, 220: 35, 400: 52, 765: 67 };

export function htRowWidth(kv: number | undefined): number | null {
  if (!kv) return null;
  const known = Object.keys(HT_ROW_WIDTH_M).map(Number).sort((a, b) => a - b);
  const pick = known.find((k) => k >= kv) ?? known[known.length - 1];
  return HT_ROW_WIDTH_M[pick];
}

/** Default levelling rate (₹ per m³ of cut/fill moved and compacted) when none is entered. Indicative only. */
export const DEFAULT_CUT_FILL_RATE = 450;

export type UsableLine = { label: string; sqm: number; note?: string };
export type Usable = {
  grossSqm: number;
  deductions: UsableLine[];
  netSqm: number;
  netAcres: number;
  grossAcres: number;
  unknowns: string[]; // inputs still missing, so the net figure may fall further
};

/**
 * Net usable area = gross (sum of live parcels per 7/12) less HT and pipeline corridors, DP/RP road cuts,
 * nala buffers, setbacks and any other deduction entered. Every line is shown, so the figure can be checked.
 */
export function netUsable(grossSqm: number, site: Site): Usable {
  const d: UsableLine[] = [];
  const unknowns: string[] = [];
  const u = site.utilities;
  if (u.ht === "yes") {
    const w = htRowWidth(u.htKv);
    const sqm = u.htCorridorSqm ?? (w && u.htLengthM ? w * u.htLengthM : undefined);
    if (sqm != null) d.push({ label: "HT line corridor", sqm, note: u.htCorridorSqm != null ? "entered" : `${u.htLengthM} m × ${w} m right of way (${u.htKv} kV)` });
    else unknowns.push("HT line voltage and length inside the plot");
  } else if (!u.ht || u.ht === "unknown") unknowns.push("whether an HT line crosses the plot");
  if (u.pipeline === "yes") {
    if (u.pipelineCorridorSqm != null) d.push({ label: "Pipeline corridor", sqm: u.pipelineCorridorSqm });
    else unknowns.push("pipeline corridor area");
  } else if (!u.pipeline || u.pipeline === "unknown") unknowns.push("whether a pipeline crosses the plot");
  if (site.road.dpRoad === "cuts") {
    if (site.road.dpRoadCutSqm != null) d.push({ label: "DP/RP road or widening", sqm: site.road.dpRoadCutSqm });
    else unknowns.push("area lost to the DP/RP road");
  } else if (!site.road.dpRoad || site.road.dpRoad === "unknown") unknowns.push("DP/RP road lines over the plot");
  if (site.contour.nala === "yes") {
    if (site.contour.nalaBufferSqm != null) d.push({ label: "Nala and buffer", sqm: site.contour.nalaBufferSqm });
    else unknowns.push("nala buffer area");
  } else if (!site.contour.nala || site.contour.nala === "unknown") unknowns.push("whether a nala runs through the plot");
  if (site.zoning.setbackSqm != null) d.push({ label: "Setbacks", sqm: site.zoning.setbackSqm });
  else unknowns.push("setback area");
  if (site.otherDeductionSqm) d.push({ label: site.otherDeductionNote || "Other", sqm: site.otherDeductionSqm });
  const total = d.reduce((s, l) => s + l.sqm, 0);
  const netSqm = Math.max(0, grossSqm - total);
  return { grossSqm, deductions: d, netSqm, netAcres: netSqm / SQM_PER_ACRE, grossAcres: grossSqm / SQM_PER_ACRE, unknowns };
}

/** Levelling cost estimate from the contour survey's cut/fill volume. */
export function cutFillCost(site: Site): { cost: number; rate: number; perAcre?: number } | null {
  const v = site.contour.cutFillCum;
  if (v == null) return null;
  const rate = site.contour.cutFillRatePerCum ?? DEFAULT_CUT_FILL_RATE;
  return { cost: v * rate, rate };
}
