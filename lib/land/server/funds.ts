import { z } from "zod";

/*
 * A fund's buy-box: what land it will look at. Every field is optional; an empty field never rules a deal out.
 * Matching is advice for Pratik, not a filter: deals outside a buy-box still show, with the reasons.
 */

export const buyBoxSchema = z.object({
  minAcres: z.coerce.number().nonnegative().optional(),
  maxAcres: z.coerce.number().nonnegative().optional(),
  corridors: z.array(z.string()).optional(), // e.g. ["Bhiwandi", "Chakan", "Talegaon"]
  states: z.array(z.string()).optional(),
  maxRatePerAcre: z.coerce.number().nonnegative().optional(),
  minRoadWidthM: z.coerce.number().nonnegative().optional(),
  needsNa: z.boolean().optional(), // only NA / converted land
  needsIndustrialZone: z.boolean().optional(),
  needsCleanTitle: z.boolean().optional(), // counsel's opinion clean before LOI
  maxKmToHighway: z.coerce.number().nonnegative().optional(),
  shapes: z.array(z.enum(["outright", "forward_sale", "jv", "lease"])).optional(),
  notes: z.string().optional(),
});
export type BuyBox = z.infer<typeof buyBoxSchema>;

export function parseBuyBox(raw: unknown): BuyBox {
  const r = buyBoxSchema.safeParse(raw ?? {});
  return r.success ? r.data : {};
}

export type DealFacts = {
  netAcres: number;
  corridor: string | null;
  district: string | null;
  taluka: string | null;
  state: string;
  askRatePerAcre: number | null;
  roadWidthM: number | null;
  allNa: boolean;
  zoneIndustrial: boolean | null; // null = unknown
  titleClean: boolean | null;
  kmToHighway: number | null;
};

export type Fit = { fit: "fits" | "check" | "outside"; reasons: string[]; unknowns: string[] };

export function matchFund(b: BuyBox, d: DealFacts): Fit {
  const reasons: string[] = [];
  const unknowns: string[] = [];
  const where = [d.corridor, d.district, d.taluka].filter(Boolean).join(" ").toLowerCase();
  if (b.minAcres != null && d.netAcres < b.minAcres) reasons.push(`${d.netAcres.toFixed(1)} net ac below ${b.minAcres} ac minimum`);
  if (b.maxAcres != null && d.netAcres > b.maxAcres) reasons.push(`${d.netAcres.toFixed(1)} net ac above ${b.maxAcres} ac maximum`);
  if (b.corridors?.length && !b.corridors.some((c) => where.includes(c.toLowerCase()))) reasons.push(`outside its corridors (${b.corridors.join(", ")})`);
  if (b.states?.length && !b.states.some((s) => s.toLowerCase() === d.state.toLowerCase())) reasons.push(`outside its states`);
  if (b.maxRatePerAcre != null) {
    if (d.askRatePerAcre == null) unknowns.push("asking rate");
    else if (d.askRatePerAcre > b.maxRatePerAcre) reasons.push(`ask above its ceiling per acre`);
  }
  if (b.minRoadWidthM != null) {
    if (d.roadWidthM == null) unknowns.push("road width");
    else if (d.roadWidthM < b.minRoadWidthM) reasons.push(`road ${d.roadWidthM} m, needs ${b.minRoadWidthM} m`);
  }
  if (b.needsNa && !d.allNa) unknowns.push("NA on all parcels");
  if (b.needsIndustrialZone) {
    if (d.zoneIndustrial == null) unknowns.push("zone");
    else if (!d.zoneIndustrial) reasons.push("not in an industrial/logistics zone");
  }
  if (b.needsCleanTitle && d.titleClean !== true) unknowns.push("counsel's clean title opinion");
  if (b.maxKmToHighway != null) {
    if (d.kmToHighway == null) unknowns.push("distance to highway");
    else if (d.kmToHighway > b.maxKmToHighway) reasons.push(`${d.kmToHighway.toFixed(1)} km from a highway, limit ${b.maxKmToHighway} km`);
  }
  return { fit: reasons.length ? "outside" : unknowns.length ? "check" : "fits", reasons, unknowns };
}
