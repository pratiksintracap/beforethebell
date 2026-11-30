import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { zipSync } from "fflate";
import { withContext } from "@/lib/land/db";
import { brokers, deals, documents, outputs, owners, parcels, pitches, benchmarks } from "@/lib/land/schema";
import { ctxOf, NotFoundError, ValidationError, type Actor } from "../actors";
import { logActivity } from "../activity";
import { getDeal, STAGE_LABEL, type DealView } from "../deals";
import { getObject, putObject } from "../storage";
import { tierFor } from "../intel";
import { CATALOGUE, MODULE_LABEL, MODULES } from "../vetting/catalogue";
import { cutFillCost } from "../vetting/site";
import { DOC_LABEL, type DocType } from "../documents";
import { buildTerms, scan, type Hit, type OtherDeal } from "./leak";
import { blocksToText, renderPdf, type Block } from "./pdf";
import { isArea, toKml, type Area } from "@/lib/land/geo";
import { formatAcres, formatHR, formatRs, sqmToAcres } from "@/lib/land/units";
import { FIRM } from "@/lib/land/brand";

export type OutputKind = "teaser" | "im" | "site_map" | "kml" | "data_room";
const KIND_TIER: Record<OutputKind, "teaser" | "im" | "data_room"> = { teaser: "teaser", im: "im", site_map: "im", kml: "im", data_room: "data_room" };
export const KIND_LABEL: Record<OutputKind, string> = { teaser: "Teaser", im: "Land IM", site_map: "Site map", kml: "KML boundary", data_room: "Data room pack" };

const r = (x: number) => Math.round(x * 100) / 100;
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** The public-facing project name: never the village. "Bhiwandi taluka logistics land, ~25 acres". */
function projectLabel(v: DealView) {
  const where = v.deal.taluka ? `${v.deal.taluka} taluka` : v.deal.corridor ?? v.deal.district ?? "Maharashtra";
  return `${where} logistics land, ~${Math.round(v.usable.grossAcres)} acres`;
}

/** Ask rate as a range rounded to Rs 25 lakh, so the teaser signals price without fixing it. */
function priceBand(rate: number | null): string {
  if (!rate) return "On request";
  const step = 2_500_000;
  const lo = Math.floor((rate * 0.97) / step) * step;
  const hi = Math.ceil((rate * 1.03) / step) * step;
  return `${formatRs(lo)} – ${formatRs(hi)} per acre (indicative)`;
}

function access(v: DealView): string {
  const rd = v.site.road;
  const parts = [rd.widthM != null ? `${rd.widthM} m ${rd.type && rd.type !== "unknown" ? rd.type + " road" : "road"}` : null, rd.frontageM != null ? `${rd.frontageM} m frontage` : null];
  return parts.filter(Boolean).join(", ") || "To be confirmed";
}

function topDistances(v: DealView, n = 5): string[] {
  const kinds = new Map<string, { name: string; km: number }>();
  for (const d of v.distances) if (!kinds.has(d.kind)) kinds.set(d.kind, d);
  return [...kinds.values()].slice(0, n).map((d) => `${d.name}: ~${d.km.toFixed(1)} km straight line`);
}

function checkSummary(v: DealView) {
  return MODULES.filter((m) => m !== "commercial").map((m) => {
    const cs = v.checks.filter((c) => c.module === m);
    const g = cs.filter((c) => c.status === "green").length;
    return [MODULE_LABEL[m], `${g} of ${cs.length} items verified`] as [string, string];
  });
}

function shapesFor(v: DealView, labelled: boolean) {
  return v.parcels
    .filter((p) => isArea(p.polygon) && p.aggStatus !== "dropped")
    .map((p, i) => ({
      label: labelled ? `P${i + 1}` : "",
      geom: p.polygon as Area,
      tone: (["token_paid", "registered"].includes(p.aggStatus) ? "secured" : ["agreed", "in_talks"].includes(p.aggStatus) ? "talks" : p.aggStatus === "holdout" ? "out" : "open") as "secured" | "talks" | "open" | "out",
    }));
}

function teaserBlocks(v: DealView): Block[] {
  const z = v.site.zoning;
  return [
    { t: "title", text: projectLabel(v), sub: `Investment opportunity · ${new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" })}` },
    {
      t: "kv",
      rows: [
        ["Location", [v.deal.taluka ? `${v.deal.taluka} taluka` : null, v.deal.district ? `${v.deal.district} district` : null, v.deal.state].filter(Boolean).join(", ")],
        ["Corridor", v.deal.corridor ?? "—"],
        ["Land area", `${r(v.usable.grossAcres)} acres gross · ${r(v.usable.netAcres)} acres net usable`],
        ["Zone", z.zone ?? "To be confirmed"],
        ["Road access", access(v)],
        ["Price", priceBand(v.deal.askRatePerAcre ? Number(v.deal.askRatePerAcre) : null)],
      ],
    },
    { t: "h", text: "Connectivity" },
    { t: "bullets", items: topDistances(v).length ? topDistances(v) : ["Distances shared with the IM"] },
    { t: "h", text: "Diligence status" },
    { t: "kv", rows: checkSummary(v) },
    { t: "p", text: "Village, survey numbers and full diligence are shared after an NDA. Figures are indicative and subject to verification.", muted: true },
    { t: "p", text: `Contact: ${FIRM.name} · ${FIRM.email} · ${FIRM.website.replace("https://", "")}`, muted: true },
  ];
}

function imBlocks(v: DealView): Block[] {
  const z = v.site.zoning;
  const rd = v.site.road;
  const c = v.site.contour;
  const u = v.site.utilities;
  const live = v.parcels.filter((p) => p.aggStatus !== "dropped");
  const cf = cutFillCost(v.site);
  const secured = live.filter((p) => ["token_paid", "registered"].includes(p.aggStatus)).reduce((s, p) => s + Number(p.area712Sqm ?? 0), 0);
  const blocks: Block[] = [
    { t: "title", text: projectLabel(v), sub: `Land information memorandum · ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}` },
    { t: "h", text: "Summary" },
    {
      t: "kv",
      rows: [
        ["Location", [v.deal.village ? `${v.deal.village} village` : null, v.deal.taluka ? `${v.deal.taluka} taluka` : null, v.deal.district ? `${v.deal.district} district` : null, v.deal.state].filter(Boolean).join(", ")],
        ["Corridor", v.deal.corridor ?? "—"],
        ["Gross area", `${r(v.usable.grossAcres)} acres (${formatHR(v.usable.grossSqm)}) across ${live.length} survey numbers`],
        ["Net usable area", `${r(v.usable.netAcres)} acres`],
        ["Aggregation", `${formatAcres(secured)} secured (token or registered) of ${formatAcres(v.usable.grossSqm)}`],
        ["Asking price", v.deal.askRatePerAcre ? `${formatRs(v.deal.askRatePerAcre)} per acre` : "On request"],
      ],
    },
    { t: "h", text: "Site plan" },
    { t: "drawing", shapes: shapesFor(v, true), caption: "Boundaries as mapped; green = secured, amber = agreed or in talks, grey = identified, red = holdout. Drawn to scale, north up. KML provided separately." },
    { t: "h", text: "Survey numbers" },
    {
      t: "table",
      head: ["Ref", "Survey no.", "Area (7/12)", "Acres", "Tenure", "NA", "Status"],
      widths: [0.6, 1.2, 1.3, 0.9, 1.3, 1, 1.2],
      rows: live.map((p, i) => [
        `P${i + 1}`,
        p.surveyNo,
        formatHR(p.area712Sqm ? Number(p.area712Sqm) : null),
        p.area712Sqm ? sqmToAcres(Number(p.area712Sqm)).toFixed(2) : "—",
        titleCase(p.tenure),
        titleCase(p.naStatus),
        titleCase(p.aggStatus),
      ]),
    },
    { t: "h", text: "Net usable area" },
    {
      t: "table",
      head: ["Line", "Area", "Note"],
      widths: [2, 1, 2],
      rows: [
        ["Gross (7/12)", formatAcres(v.usable.grossSqm), ""],
        ...v.usable.deductions.map((d) => [`less ${d.label}`, formatAcres(d.sqm), d.note ?? ""]),
        ["Net usable", formatAcres(v.usable.netSqm), v.usable.unknowns.length ? `Still to confirm: ${v.usable.unknowns.join("; ")}` : ""],
      ],
    },
    { t: "h", text: "Title" },
    {
      t: "p",
      text: v.checks
        .filter((x) => x.module === "title")
        .map((x) => `${CATALOGUE.find((k) => k.key === x.itemKey)?.label}: ${x.status === "green" ? "verified" : x.status === "red" ? "issue" : "pending"}${x.value && !NAMED_ITEMS.has(x.itemKey) ? ` — ${x.value}` : ""}`)
        .join("\n"),
    },
    { t: "h", text: "Road access and connectivity" },
    {
      t: "kv",
      rows: [
        ["Approach road", access(v)],
        ["Legal access", rd.legalAccess ? titleCase(rd.legalAccess) : "To be confirmed"],
        ["40 ft trailers", rd.trailerAccess ? `${titleCase(rd.trailerAccess)}${rd.trailerNotes ? ` — ${rd.trailerNotes}` : ""}` : "To be confirmed"],
        ["DP/RP roads", rd.dpRoad ? titleCase(rd.dpRoad) : "To be confirmed"],
      ],
    },
    { t: "bullets", items: topDistances(v, 8) },
    { t: "h", text: "Contour and site level" },
    {
      t: "kv",
      rows: [
        ["Indicative levels", c.indicative?.minM != null ? `${c.indicative.minM}–${c.indicative.maxM} m above sea level (public elevation data; indicative)` : "—"],
        ["Level vs road", c.levelDiffToRoadM != null ? `${c.levelDiffToRoadM >= 0 ? "+" : ""}${c.levelDiffToRoadM} m` : "To be confirmed"],
        ["Cut and fill", cf ? `${c.cutFillCum?.toLocaleString("en-IN")} m³, est. ${formatRs(cf.cost)}` : "To be confirmed"],
        ["Flood risk", c.floodRisk ? titleCase(c.floodRisk) : "To be confirmed"],
        ["Nalas / water bodies", c.nala ? titleCase(c.nala) : "To be confirmed"],
        ["Forest / ESZ / CRZ", c.ecoZone ? titleCase(c.ecoZone) : "To be confirmed"],
      ],
    },
    { t: "h", text: "Zoning and permissions" },
    {
      t: "kv",
      rows: [
        ["Zone", z.zone ?? "To be confirmed"],
        ["Authority / plan", [z.authority, z.plan].filter(Boolean).join(" — ") || "To be confirmed"],
        ["NA status", `${live.filter((p) => ["granted", "not_needed"].includes(p.naStatus)).length} of ${live.length} survey numbers granted or not needed`],
        ["FSI", z.fsi != null ? String(z.fsi) : "To be confirmed"],
      ],
    },
    { t: "h", text: "Utilities" },
    {
      t: "kv",
      rows: [
        ["Water", u.water ? titleCase(u.water) : "To be confirmed"],
        ["HT lines", u.ht ? (u.ht === "yes" ? `Yes${u.htKv ? `, ${u.htKv} kV` : ""}` : titleCase(u.ht)) : "To be confirmed"],
        ["Pipelines", u.pipeline ? titleCase(u.pipeline) : "To be confirmed"],
        ["Power", u.substationKm != null ? `${u.substation ?? "Substation"} ~${u.substationKm} km${u.substationKv ? `, ${u.substationKv} kV` : ""}` : "To be confirmed"],
      ],
    },
    { t: "h", text: "Diligence status" },
    { t: "kv", rows: checkSummary(v) },
    { t: "p", text: "Owner details and documents are provided in the data room after an LOI. Figures are indicative and subject to verification by the buyer.", muted: true },
  ];
  return blocks;
}

/** Checklist findings that can carry owner names: shown in the IM by status only. */
const NAMED_ITEMS = new Set(["t_owners", "t_minors", "t_litigation", "t_counsel"]);

function siteMapBlocks(v: DealView): Block[] {
  return [
    { t: "title", text: projectLabel(v), sub: "Site map" },
    { t: "drawing", shapes: shapesFor(v, true), height: 560, caption: "Boundaries as mapped, drawn to scale, north up. Open the KML in Google Earth for the satellite view." },
    {
      t: "table",
      head: ["Ref", "Survey no.", "Acres (7/12)"],
      rows: v.parcels.filter((p) => isArea(p.polygon) && p.aggStatus !== "dropped").map((p, i) => [`P${i + 1}`, p.surveyNo, p.area712Sqm ? sqmToAcres(Number(p.area712Sqm)).toFixed(2) : "—"]),
    },
  ];
}

async function otherDeals(actor: Actor, dealId: string): Promise<OtherDeal[]> {
  return withContext(ctxOf(actor), async (tx) => {
    const ds = await tx.select({ id: deals.id, name: deals.name, village: deals.village, ask: deals.askRatePerAcre, entry: deals.entryRatePerAcre, broker: brokers.name }).from(deals).leftJoin(brokers, eq(brokers.id, deals.brokerId)).where(ne(deals.id, dealId));
    if (!ds.length) return [];
    const ids = ds.map((d) => d.id);
    const ps = await tx.select({ id: parcels.id, dealId: parcels.dealId, surveyNo: parcels.surveyNo, rate: parcels.agreedRatePerAcre }).from(parcels).where(inArray(parcels.dealId, ids));
    const os = ps.length ? await tx.select({ parcelId: owners.parcelId, name: owners.name }).from(owners).where(inArray(owners.parcelId, ps.map((p) => p.id))) : [];
    const bm = await tx.select({ dealId: benchmarks.dealId, rate: benchmarks.ratePerAcre }).from(benchmarks).where(inArray(benchmarks.dealId, ids));
    return ds.map((d) => {
      const mine = ps.filter((p) => p.dealId === d.id);
      const pid = new Set(mine.map((p) => p.id));
      const rates = [d.ask, d.entry, ...mine.map((p) => p.rate), ...bm.filter((b) => b.dealId === d.id).map((b) => b.rate)].filter(Boolean).map(Number);
      return { name: d.name, village: d.village, surveyNos: mine.map((p) => p.surveyNo), ownerNames: os.filter((o) => pid.has(o.parcelId)).map((o) => o.name), brokerName: d.broker, rates };
    });
  });
}

export type BuildResult = { ok: true; outputId: string; filename: string } | { ok: false; hits: Hit[] };

/**
 * Builds one output, runs the leak guard and the tier check, stores it and records it in the pitch history.
 * With a pitch, the output must be allowed at that fund's stage (teaser before NDA, IM after NDA, data room after LOI).
 */
export async function buildOutput(actor: Actor, dealId: string, kind: OutputKind, pitchId?: string | null): Promise<BuildResult> {
  const v = await getDeal(actor, dealId);
  const tier = KIND_TIER[kind];
  if (pitchId) {
    const p = v.pitches.find((x) => x.pitch.id === pitchId);
    if (!p) throw new NotFoundError();
    const allowed = tierFor(p.pitch.stage);
    const order = ["teaser", "im", "data_room"];
    if (order.indexOf(tier) > order.indexOf(allowed))
      throw new ValidationError(`${p.fundName} is at "${p.pitch.stage.replace(/_/g, " ")}": that stage allows up to the ${allowed.replace("_", " ")}. Move the pitch forward first.`);
  }
  const self = { village: v.deal.village, surveyNos: v.parcels.map((p) => p.surveyNo), ownerNames: v.parcels.flatMap((p) => p.owners.map((o) => o.name)) };
  const terms = buildTerms(await otherDeals(actor, dealId), self, tier === "data_room" ? "data_room" : tier);
  const label = projectLabel(v);
  const stamp = new Date().toISOString().slice(0, 10);
  let data: Buffer;
  let filename: string;
  let text: string;
  const conf = tier === "teaser" ? "Confidential" : "Strictly confidential · under NDA";
  if (kind === "teaser" || kind === "im" || kind === "site_map") {
    const blocks = kind === "teaser" ? teaserBlocks(v) : kind === "im" ? imBlocks(v) : siteMapBlocks(v);
    text = blocksToText(blocks, [label]);
    const hits = scan(text, terms);
    if (hits.length) return { ok: false, hits };
    data = await renderPdf({ blocks, confidentiality: conf, docTitle: `${label} — ${KIND_LABEL[kind]}` });
    filename = `${label.replace(/[^\w~ -]+/g, "").replace(/\s+/g, " ")} - ${KIND_LABEL[kind]} ${stamp}.pdf`;
  } else if (kind === "kml") {
    const places = v.parcels.filter((p) => isArea(p.polygon) && p.aggStatus !== "dropped").map((p, i) => ({ name: `P${i + 1} — ${p.surveyNo}`, geom: p.polygon as Area }));
    if (!places.length) throw new ValidationError("No mapped boundaries to export");
    const kml = toKml(label, places);
    text = kml;
    const hits = scan(text, terms);
    if (hits.length) return { ok: false, hits };
    data = Buffer.from(kml, "utf8");
    filename = `${label.replace(/[^\w~ -]+/g, "")} - boundary ${stamp}.kml`;
  } else {
    const r = await dataRoom(actor, v, label);
    text = r.indexText;
    const hits = scan(text, terms);
    if (hits.length) return { ok: false, hits };
    data = r.zip;
    filename = `${label.replace(/[^\w~ -]+/g, "")} - data room ${stamp}.zip`;
  }
  const { key } = await putObject(data);
  const id = await withContext(ctxOf(actor), async (tx) => {
    const prev = await tx.select({ version: outputs.version }).from(outputs).where(and(eq(outputs.dealId, dealId), eq(outputs.kind, kind))).orderBy(desc(outputs.version)).limit(1);
    const [o] = await tx
      .insert(outputs)
      .values({
        dealId,
        pitchId: pitchId ?? null,
        kind,
        version: (prev[0]?.version ?? 0) + 1,
        filename,
        storageKey: key,
        sizeBytes: data.length,
        leakCheck: { terms: terms.length, hits: 0, tier, at: new Date().toISOString() },
      })
      .returning({ id: outputs.id });
    if (pitchId && kind === "im") {
      const [p] = await tx.select({ stage: pitches.stage }).from(pitches).where(eq(pitches.id, pitchId));
      if (p?.stage === "nda") await tx.update(pitches).set({ stage: "im_sent", stageChangedAt: new Date() }).where(eq(pitches.id, pitchId));
    }
    await logActivity(tx, actor, "output.built", "output", o.id, { dealId, kind, pitchId: pitchId ?? null, terms: terms.length });
    return o.id;
  });
  return { ok: true, outputId: id, filename };
}

async function dataRoom(actor: Actor, v: DealView, label: string) {
  const docs = v.documents.filter((d) => d.type !== "chat_export" && d.type !== "photo" ? true : d.type === "photo");
  const pmap = new Map(v.parcels.map((p) => [p.id, p.surveyNo]));
  const entries: Record<string, Uint8Array> = {};
  const index: string[][] = [["Folder", "File", "Type", "Survey no.", "Confirmed", "Summary"]];
  const used = new Set<string>();
  for (const d of docs.filter((x) => x.type !== "chat_export")) {
    const folder = folderFor(d.type as DocType);
    const sn = d.parcelId ? pmap.get(d.parcelId) : null;
    let name = `${folder}/${sn ? `${sn.replace(/[\/\\]/g, "-")} - ` : ""}${d.filename}`;
    let k = 2;
    while (used.has(name)) name = name.replace(/(\.[^.]+)?$/, ` (${k++})$1`);
    used.add(name);
    entries[name] = new Uint8Array(await getObject(d.storageKey));
    index.push([folder, name.split("/").pop()!, DOC_LABEL[d.type as DocType], sn ?? "", d.confirmed ? "yes" : "no", (d.summary ?? "").replace(/\s+/g, " ").slice(0, 400)]);
    if (d.summary) entries[`${folder}/${name.split("/").pop()!.replace(/\.[^.]+$/, "")} - English summary.txt`] = new TextEncoder().encode(d.summary);
  }
  const places = v.parcels.filter((p) => isArea(p.polygon)).map((p) => ({ name: p.surveyNo, geom: p.polygon as Area }));
  if (places.length) entries["00 Index/boundary.kml"] = new TextEncoder().encode(toKml(label, places));
  const csv = index.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  entries["00 Index/index.csv"] = new TextEncoder().encode(csv);
  const readme = `${label}\nData room prepared by ${FIRM.name} on ${new Date().toLocaleDateString("en-IN")}.\n${index.length - 1} documents. English summaries are aids only; the original documents govern.\nStage: ${STAGE_LABEL[v.deal.stage as keyof typeof STAGE_LABEL]}.\n`;
  entries["00 Index/README.txt"] = new TextEncoder().encode(readme);
  const summaries = docs.map((d) => d.summary ?? "").join("\n");
  return { zip: Buffer.from(zipSync(entries, { level: 6 })), indexText: [readme, csv, summaries].join("\n") };
}

function folderFor(t: DocType): string {
  if (["seven_twelve", "mutation_extract", "index_ii", "title_deed", "search_report", "title_opinion", "encumbrance", "litigation"].includes(t)) return "01 Title";
  if (["na_order", "zone_certificate", "dp_rp_extract"].includes(t)) return "02 Zoning";
  if (["fmb_village_map", "mojani_map", "cad_layout", "kml", "contour_survey"].includes(t)) return "03 Survey";
  if (["mou_agreement", "token_receipt", "kyc"].includes(t)) return "04 Transaction";
  if (t === "photo") return "05 Photos";
  return "06 Other";
}

export async function readOutput(actor: Actor, id: string) {
  const o = await withContext(ctxOf(actor), async (tx) => (await tx.select().from(outputs).where(eq(outputs.id, id)))[0]);
  if (!o) throw new NotFoundError();
  return { output: o, data: await getObject(o.storageKey) };
}
