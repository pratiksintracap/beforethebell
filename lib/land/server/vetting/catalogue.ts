import { formatAcres, formatINR, sqmToAcres } from "@/lib/land/units";
import { cutFillCost, type Site, type Usable } from "./site";

/*
 * The vetting checklist. Every deal gets one row per item. Items with a rule are set automatically from the deal's
 * data each time it changes, until Pratik sets them by hand (or overrides a red with a written reason).
 * Items with no rule are set by hand. Anything unknown stays amber.
 */

export type Status = "green" | "amber" | "red";
export type Module = "boundary" | "contour" | "title" | "road" | "zoning" | "utilities" | "commercial";

export type ParcelCtx = {
  id: string;
  surveyNo: string;
  area712Sqm: number | null;
  areaMappedSqm: number | null;
  tenure: string;
  naStatus: string;
  mojaniStatus: string;
  aggStatus: string;
  holdoutRisk: string | null;
  encumbrances: string | null;
  hasPolygon: boolean;
  owners: { name: string; consent: string; isMinor: boolean; deceased: boolean }[];
  titleEntries: { entryDate: string | null; certified: boolean | null }[];
  docTypes: string[]; // types of documents linked to this parcel
};

export type VetCtx = {
  site: Site;
  usable: Usable;
  parcels: ParcelCtx[]; // live parcels only (not dropped)
  dealDocTypes: string[]; // every document type on the deal
  confirmedDocTypes: string[];
  hasLocation: boolean;
  nodeCount: number;
  targetAcres: number | null;
  askRatePerAcre: number | null;
  villageMedianRate: number | null; // from shared benchmarks
  smallestBuyBoxAcres: number | null; // smallest minimum acres among funds' buy-boxes
  areaTolerancePct: number;
  today: Date;
};

export type Rule = (c: VetCtx) => { status: Status; value: string } | null;
export type Item = { key: string; module: Module; label: string; help?: string; redFlag?: boolean; rule?: Rule };

const yrs = (from: string, today: Date) => (today.getTime() - new Date(from).getTime()) / (365.25 * 864e5);
const list = (xs: string[], n = 6) => (xs.length > n ? `${xs.slice(0, n).join(", ")} +${xs.length - n} more` : xs.join(", "));
const none = (c: VetCtx) => c.parcels.length === 0;
const noParcels = { status: "amber" as const, value: "No survey numbers added yet" };

const RESTRICTED: Record<string, string> = {
  class_2: "Class II (restricted tenure)",
  tribal: "tribal land (s.36 MLRC)",
  tenancy: "tenancy (32M / kul)",
  government: "government / gairan land",
  inam_watan: "inam / watan",
};

export const CATALOGUE: Item[] = [
  // ---------------- Boundary & survey ----------------
  {
    key: "b_polygons",
    module: "boundary",
    label: "Boundary mapped for every survey number",
    rule: (c) => {
      if (none(c)) return noParcels;
      const missing = c.parcels.filter((p) => !p.hasPolygon).map((p) => p.surveyNo);
      return missing.length ? { status: "amber", value: `Not mapped: ${list(missing)}` } : { status: "green", value: `All ${c.parcels.length} mapped` };
    },
  },
  {
    key: "b_area_match",
    module: "boundary",
    label: "Mapped area matches the 7/12",
    help: "Flags a gap above the tolerance (3% unless changed). A gap above 10% is red.",
    rule: (c) => {
      if (none(c)) return noParcels;
      const rows = c.parcels.filter((p) => p.area712Sqm && p.areaMappedSqm);
      if (!rows.length) return { status: "amber", value: "Needs both the 7/12 area and a mapped boundary" };
      const gaps = rows
        .map((p) => ({ s: p.surveyNo, g: ((p.areaMappedSqm! - p.area712Sqm!) / p.area712Sqm!) * 100 }))
        .filter((x) => Math.abs(x.g) > c.areaTolerancePct);
      const worst = Math.max(0, ...gaps.map((x) => Math.abs(x.g)));
      const missing = c.parcels.length - rows.length;
      const txt = gaps.map((x) => `${x.s} ${x.g > 0 ? "+" : ""}${x.g.toFixed(1)}%`);
      if (worst > 10) return { status: "red", value: `Gap above 10%: ${list(txt)}` };
      if (gaps.length) return { status: "amber", value: `Gap above ${c.areaTolerancePct}%: ${list(txt)}` };
      return { status: missing ? "amber" : "green", value: `Within ${c.areaTolerancePct}% on ${rows.length}${missing ? `; ${missing} not yet comparable` : ""}` };
    },
  },
  {
    key: "b_cad",
    module: "boundary",
    label: "Surveyor's layout (DWG/DXF) received and read",
    rule: (c) =>
      c.confirmedDocTypes.includes("cad_layout")
        ? { status: "green", value: "Layout received and confirmed" }
        : c.dealDocTypes.includes("cad_layout")
          ? { status: "amber", value: "Layout received, not yet confirmed" }
          : null,
  },
  { key: "b_fmb", module: "boundary", label: "Boundary matches the FMB / village map" },
  {
    key: "b_mojani",
    module: "boundary",
    label: "Government measurement (mojani) status",
    rule: (c) => {
      if (none(c)) return noParcels;
      const disputed = c.parcels.filter((p) => p.mojaniStatus === "disputed").map((p) => p.surveyNo);
      if (disputed.length) return { status: "red", value: `Disputed: ${list(disputed)}` };
      const done = c.parcels.filter((p) => p.mojaniStatus === "done").length;
      return done === c.parcels.length
        ? { status: "green", value: "Done for all survey numbers" }
        : { status: "amber", value: `Done for ${done} of ${c.parcels.length}` };
    },
  },

  // ---------------- Contour & level ----------------
  {
    key: "c_indicative",
    module: "contour",
    label: "Indicative slope and low points (public elevation data)",
    help: "Indicative only. Never a substitute for the surveyor's contour.",
    rule: (c) => {
      const i = c.site.contour.indicative;
      if (!i || i.minM == null || i.maxM == null) return null;
      return { status: "green", value: `Indicative: ${i.minM}–${i.maxM} m above sea level${i.slopePct != null ? `, ~${i.slopePct}% slope` : ""} (${i.source ?? "public data"})` };
    },
  },
  {
    key: "c_survey",
    module: "contour",
    label: "Surveyor's contour survey received",
    rule: (c) =>
      c.dealDocTypes.includes("contour_survey")
        ? { status: c.confirmedDocTypes.includes("contour_survey") ? "green" : "amber", value: c.confirmedDocTypes.includes("contour_survey") ? "Received and confirmed" : "Received, not yet confirmed" }
        : null,
  },
  {
    key: "c_level",
    module: "contour",
    label: "Site level against the road",
    rule: (c) => {
      const d = c.site.contour.levelDiffToRoadM;
      if (d == null) return null;
      if (d < -1.5) return { status: "amber", value: `Site ${Math.abs(d)} m below road: filling and drainage needed` };
      return { status: "green", value: d >= 0 ? `Site ${d} m above road` : `Site ${Math.abs(d)} m below road` };
    },
  },
  {
    key: "c_cutfill",
    module: "contour",
    label: "Levelling (cut and fill) cost",
    rule: (c) => {
      const r = cutFillCost(c.site);
      if (!r) return null;
      const perAcre = c.usable.netAcres > 0 ? r.cost / c.usable.netAcres : null;
      return { status: "green", value: `${formatINR(r.cost)} at ₹${r.rate}/m³${perAcre ? ` (${formatINR(perAcre)} per net acre)` : ""}` };
    },
  },
  {
    key: "c_flood",
    module: "contour",
    label: "Flood risk",
    rule: (c) => {
      const f = c.site.contour.floodRisk;
      if (!f || f === "unknown") return null;
      return { status: f === "high" ? "red" : f === "medium" ? "amber" : "green", value: `${f[0].toUpperCase()}${f.slice(1)} flood risk` };
    },
  },
  {
    key: "c_eco",
    module: "contour",
    label: "Forest, eco-sensitive zone, CRZ, wetland",
    redFlag: true,
    rule: (c) => {
      const e = c.site.contour.ecoZone;
      if (!e || e === "unknown") return null;
      return e === "none" ? { status: "green", value: "None affecting the plot" } : { status: "red", value: `Affected: ${e.toUpperCase()}` };
    },
  },
  {
    key: "c_nala",
    module: "contour",
    label: "Nalas and water bodies",
    rule: (c) => {
      const n = c.site.contour.nala;
      if (!n || n === "unknown") return null;
      if (n === "no") return { status: "green", value: "None on the plot" };
      return c.site.contour.nalaBufferSqm != null
        ? { status: "green", value: `Nala present; ${formatAcres(c.site.contour.nalaBufferSqm)} deducted with buffer` }
        : { status: "amber", value: "Nala present; buffer area not measured" };
    },
  },

  // ---------------- Title & ownership ----------------
  {
    key: "t_712",
    module: "title",
    label: "Current 7/12 for every survey number",
    rule: (c) => {
      if (none(c)) return noParcels;
      const missing = c.parcels.filter((p) => !p.docTypes.includes("seven_twelve")).map((p) => p.surveyNo);
      return missing.length ? { status: "amber", value: `Missing: ${list(missing)}` } : { status: "green", value: `All ${c.parcels.length} on file` };
    },
  },
  {
    key: "t_chain",
    module: "title",
    label: "30-year title chain from mutation entries and Index-II",
    rule: (c) => {
      if (none(c)) return noParcels;
      const short = c.parcels
        .filter((p) => {
          const dates = p.titleEntries.map((e) => e.entryDate).filter(Boolean) as string[];
          if (!dates.length) return true;
          return yrs(dates.sort()[0], c.today) < 30;
        })
        .map((p) => p.surveyNo);
      return short.length ? { status: "amber", value: `Chain under 30 years or not built: ${list(short)}` } : { status: "green", value: "30 years covered on every survey number (counsel to confirm)" };
    },
  },
  {
    key: "t_tenure",
    module: "title",
    label: "Tenure: no tenancy, Class II, tribal or government restriction",
    help: "Red until a conversion path is confirmed. Override with the path (e.g. Class II conversion with nazrana) once known.",
    redFlag: true,
    rule: (c) => {
      if (none(c)) return noParcels;
      const bad = c.parcels.filter((p) => RESTRICTED[p.tenure]).map((p) => `${p.surveyNo} (${RESTRICTED[p.tenure]})`);
      if (bad.length) return { status: "red", value: `Restricted: ${list(bad, 4)}` };
      const unknown = c.parcels.filter((p) => p.tenure === "unknown").map((p) => p.surveyNo);
      return unknown.length ? { status: "amber", value: `Tenure not yet read: ${list(unknown)}` } : { status: "green", value: "All Class I" };
    },
  },
  {
    key: "t_owners",
    module: "title",
    label: "Every co-owner and legal heir identified and consenting",
    rule: (c) => {
      if (none(c)) return noParcels;
      const noOwners = c.parcels.filter((p) => !p.owners.length).map((p) => p.surveyNo);
      if (noOwners.length) return { status: "amber", value: `Owners not entered: ${list(noOwners)}` };
      const all = c.parcels.flatMap((p) => p.owners);
      const ok = all.filter((o) => o.consent === "consented").length;
      const refused = all.filter((o) => o.consent === "refused").map((o) => o.name);
      if (refused.length) return { status: "amber", value: `${ok} of ${all.length} consented; refused: ${list(refused, 3)}` };
      return ok === all.length ? { status: "green", value: `All ${all.length} owners consented` } : { status: "amber", value: `${ok} of ${all.length} owners consented` };
    },
  },
  {
    key: "t_minors",
    module: "title",
    label: "Minors and deceased owners handled",
    help: "A minor's share needs court permission to sell; a deceased owner's heirs must be brought on record.",
    rule: (c) => {
      if (none(c)) return noParcels;
      const m = c.parcels.flatMap((p) => p.owners.filter((o) => o.isMinor || o.deceased).map((o) => `${o.name} (${o.isMinor ? "minor" : "deceased"}, ${p.surveyNo})`));
      return m.length ? { status: "amber", value: list(m, 4) } : { status: "green", value: "None on record" };
    },
  },
  {
    key: "t_encumbrance",
    module: "title",
    label: "No charges or other-rights entries (encumbrances)",
    rule: (c) => {
      if (none(c)) return noParcels;
      const e = c.parcels.filter((p) => p.encumbrances?.trim()).map((p) => `${p.surveyNo}: ${p.encumbrances!.trim().slice(0, 60)}`);
      if (e.length) return { status: "amber", value: list(e, 3) };
      return c.dealDocTypes.includes("search_report") ? { status: "green", value: "None found; search report on file" } : { status: "amber", value: "None recorded; search report not yet on file" };
    },
  },
  {
    key: "t_pending",
    module: "title",
    label: "No uncertified (pending) mutation entries",
    rule: (c) => {
      const p = c.parcels.filter((x) => x.titleEntries.some((e) => e.certified === false)).map((x) => x.surveyNo);
      if (!c.parcels.some((x) => x.titleEntries.length)) return null;
      return p.length ? { status: "amber", value: `Pending entries on ${list(p)}` } : { status: "green", value: "All entries certified" };
    },
  },
  { key: "t_litigation", module: "title", label: "No court cases on the land or the sellers", redFlag: true },
  { key: "t_counsel", module: "title", label: "Counsel's title opinion (clean / qualified / adverse)", redFlag: true },

  // ---------------- Road access ----------------
  {
    key: "r_frontage",
    module: "road",
    label: "Road frontage and width",
    rule: (c) => {
      const r = c.site.road;
      if (r.widthM == null) return null;
      const desc = `${r.widthM} m ${r.type && r.type !== "unknown" ? r.type + " road" : "road"}${r.frontageM != null ? `, ${r.frontageM} m frontage` : ""}`;
      if (r.widthM < 9) return { status: "amber", value: `${desc}: narrow for container traffic` };
      return { status: r.widthM >= 12 ? "green" : "amber", value: desc };
    },
  },
  {
    key: "r_legal",
    module: "road",
    label: "Legal access on record (not just access in use)",
    redFlag: true,
    rule: (c) => {
      const a = c.site.road.legalAccess;
      if (!a || a === "unknown") return null;
      return a === "on_record"
        ? { status: "green", value: "Access on record" }
        : a === "in_use_only"
          ? { status: "amber", value: "Access used but not on record: right of way to be secured" }
          : { status: "red", value: "No legal access" };
    },
  },
  {
    key: "r_distances",
    module: "road",
    label: "Distance to highways, Samruddhi, JNPT, airport, rail",
    rule: (c) => (c.hasLocation && c.nodeCount ? { status: "green", value: "Computed from the map (see Road access)" } : { status: "amber", value: c.hasLocation ? "No reference points loaded" : "Deal has no location yet" }),
  },
  {
    key: "r_trailer",
    module: "road",
    label: "40 ft trailer access (turning, gradient, bridges, narrow stretches)",
    rule: (c) => {
      const t = c.site.road.trailerAccess;
      if (!t || t === "unknown") return null;
      const n = c.site.road.trailerNotes ? `: ${c.site.road.trailerNotes}` : "";
      return { status: t === "ok" ? "green" : t === "constrained" ? "amber" : "red", value: `${t === "ok" ? "Clear" : t === "constrained" ? "Constrained" : "Not possible"}${n}` };
    },
  },
  {
    key: "r_dp",
    module: "road",
    label: "DP/RP road lines and widening",
    rule: (c) => {
      const d = c.site.road.dpRoad;
      if (!d || d === "unknown") return null;
      if (d === "none") return { status: "green", value: "No proposed road over the plot" };
      if (d === "adds") return { status: "green", value: "Proposed road improves access" };
      return c.site.road.dpRoadCutSqm != null
        ? { status: "amber", value: `Proposed road cuts ${formatAcres(c.site.road.dpRoadCutSqm)}` }
        : { status: "amber", value: "Proposed road cuts the plot; area not measured" };
    },
  },

  // ---------------- Zoning & permissions ----------------
  {
    key: "z_zone",
    module: "zoning",
    label: "Zone allows warehousing (or can be converted)",
    redFlag: true,
    rule: (c) => {
      const z = c.site.zoning;
      if (z.convertible === "no") return { status: "red", value: `${z.zone ?? "Zone"}: cannot be converted to industrial/logistics` };
      if (!z.zone) return null;
      if (/industr|logist|warehous|\bi[\s-]?zone\b|\bi-?\d\b/i.test(z.zone)) return { status: "green", value: z.zone };
      return { status: "amber", value: `${z.zone}${z.convertible === "yes" ? ": convertible" : ": conversion path to confirm"}` };
    },
  },
  {
    key: "z_na",
    module: "zoning",
    label: "NA (non-agricultural) permission",
    rule: (c) => {
      if (none(c)) return noParcels;
      const pending = c.parcels.filter((p) => !["granted", "not_needed"].includes(p.naStatus));
      const applied = pending.filter((p) => p.naStatus === "applied").length;
      if (!pending.length) return { status: "green", value: "Granted or not needed on all" };
      return { status: "amber", value: `Pending on ${pending.length} of ${c.parcels.length}${applied ? ` (${applied} applied)` : ""}` };
    },
  },
  {
    key: "z_authority",
    module: "zoning",
    label: "Planning authority",
    rule: (c) => (c.site.zoning.authority && c.site.zoning.authority !== "unknown" ? { status: "green", value: `${c.site.zoning.authority}${c.site.zoning.plan ? ` — ${c.site.zoning.plan}` : ""}` } : null),
  },
  {
    key: "z_fsi",
    module: "zoning",
    label: "Permissible FSI, setbacks and open space",
    rule: (c) => {
      const z = c.site.zoning;
      if (z.fsi == null) return null;
      const built = c.usable.netSqm * (1 - (z.openSpacePct ?? 0) / 100) * z.fsi;
      return { status: z.setbackSqm != null ? "green" : "amber", value: `FSI ${z.fsi}; ~${Math.round(built * 10.7639).toLocaleString("en-IN")} sq ft buildable${z.setbackSqm == null ? "; setbacks not entered" : ""}` };
    },
  },

  // ---------------- Utilities ----------------
  {
    key: "u_water",
    module: "utilities",
    label: "Water source",
    rule: (c) => {
      const w = c.site.utilities.water;
      if (!w || w === "unknown") return null;
      return w === "none" ? { status: "amber", value: "No source identified" } : { status: "green", value: w.replace("_", " ") };
    },
  },
  {
    key: "u_ht",
    module: "utilities",
    label: "HT lines crossing the plot",
    rule: (c) => {
      const u = c.site.utilities;
      if (!u.ht || u.ht === "unknown") return null;
      if (u.ht === "no") return { status: "green", value: "None" };
      const line = c.usable.deductions.find((d) => d.label === "HT line corridor");
      return line ? { status: "amber", value: `${u.htKv ?? "?"} kV line; ${formatAcres(line.sqm)} lost to corridor` } : { status: "amber", value: "Crosses the plot; corridor not measured" };
    },
  },
  {
    key: "u_pipeline",
    module: "utilities",
    label: "Pipelines crossing the plot",
    rule: (c) => {
      const u = c.site.utilities;
      if (!u.pipeline || u.pipeline === "unknown") return null;
      if (u.pipeline === "no") return { status: "green", value: "None" };
      return { status: "amber", value: u.pipelineCorridorSqm != null ? `${formatAcres(u.pipelineCorridorSqm)} lost to corridor` : "Crosses the plot; corridor not measured" };
    },
  },
  {
    key: "u_power",
    module: "utilities",
    label: "Power: nearest substation, distance, voltage, load",
    rule: (c) => {
      const u = c.site.utilities;
      if (u.substationKm == null) return null;
      return { status: "green", value: `${u.substation ?? "Substation"} ${u.substationKm} km${u.substationKv ? `, ${u.substationKv} kV` : ""}${u.loadMva ? `, ~${u.loadMva} MVA available` : ""} (entered by hand)` };
    },
  },

  // ---------------- Commercial ----------------
  {
    key: "k_buybox",
    module: "commercial",
    label: "Net usable acres meet the smallest fund buy-box",
    redFlag: true,
    rule: (c) => {
      if (c.smallestBuyBoxAcres == null) return { status: "amber", value: "No fund buy-box with a minimum size entered yet" };
      if (none(c)) return noParcels;
      const n = c.usable.netAcres;
      return n >= c.smallestBuyBoxAcres
        ? { status: "green", value: `${n.toFixed(2)} net acres vs ${c.smallestBuyBoxAcres} ac minimum` }
        : { status: "red", value: `${n.toFixed(2)} net acres, below the smallest buy-box (${c.smallestBuyBoxAcres} ac)` };
    },
  },
  {
    key: "k_price",
    module: "commercial",
    label: "Asking price against village benchmarks",
    rule: (c) => {
      if (c.askRatePerAcre == null) return null;
      if (c.villageMedianRate == null) return { status: "amber", value: `Ask ${formatINR(c.askRatePerAcre)}/ac; no village benchmark yet` };
      const diff = ((c.askRatePerAcre - c.villageMedianRate) / c.villageMedianRate) * 100;
      const txt = `Ask ${formatINR(c.askRatePerAcre)}/ac vs village median ${formatINR(c.villageMedianRate)}/ac (${diff > 0 ? "+" : ""}${diff.toFixed(0)}%)`;
      return { status: diff > 15 ? "amber" : "green", value: txt };
    },
  },
  {
    key: "k_aggregation",
    module: "commercial",
    label: "Share of target block secured",
    rule: (c) => {
      if (none(c)) return noParcels;
      const total = c.parcels.reduce((s, p) => s + (p.area712Sqm ?? 0), 0);
      const secured = c.parcels.filter((p) => ["token_paid", "registered"].includes(p.aggStatus)).reduce((s, p) => s + (p.area712Sqm ?? 0), 0);
      const target = c.targetAcres;
      const base = target ? target : sqmToAcres(total);
      const pct = base ? (sqmToAcres(secured) / base) * 100 : 0;
      return { status: pct >= 100 ? "green" : "amber", value: `${sqmToAcres(secured).toFixed(2)} ac secured (token or registered), ${pct.toFixed(0)}% of ${base.toFixed(2)} ac${target ? " target" : ""}` };
    },
  },
  {
    key: "k_holdouts",
    module: "commercial",
    label: "No high-risk holdouts breaking the block",
    rule: (c) => {
      if (none(c)) return noParcels;
      const h = c.parcels.filter((p) => p.holdoutRisk === "high" || p.aggStatus === "holdout").map((p) => p.surveyNo);
      return h.length ? { status: "amber", value: `High risk: ${list(h)}` } : { status: "green", value: "None flagged" };
    },
  },
];

export const MODULE_LABEL: Record<Module, string> = {
  boundary: "Boundary & survey",
  contour: "Contour & level",
  title: "Title & ownership",
  road: "Road access",
  zoning: "Zoning & permissions",
  utilities: "Utilities",
  commercial: "Commercial",
};

export const MODULES = Object.keys(MODULE_LABEL) as Module[];
export const ITEM = new Map(CATALOGUE.map((i) => [i.key, i]));

/** Runs every rule. Returns the automatic status/value for items that have a rule and enough data. */
export function evaluate(c: VetCtx): Map<string, { status: Status; value: string }> {
  const out = new Map<string, { status: Status; value: string }>();
  for (const item of CATALOGUE) {
    const r = item.rule?.(c);
    if (r) out.set(item.key, r);
  }
  return out;
}

export function verdict(statuses: Status[]): Status {
  if (statuses.includes("red")) return "red";
  if (statuses.includes("amber")) return "amber";
  return "green";
}
