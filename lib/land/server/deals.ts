import "server-only";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { withContext, type Tx } from "@/lib/land/db";
import {
  activityLog,
  benchmarks,
  brokers,
  chasers,
  checks,
  deals,
  documents,
  funds,
  nodes,
  outputs,
  owners,
  parcels,
  pitches,
  redFlags,
  titleEntries,
} from "@/lib/land/schema";
import { ctxOf, NotFoundError, ValidationError, type Actor } from "./actors";
import { logActivity } from "./activity";
import { syncDeskDeal } from "./link";
import { CATALOGUE, MODULE_LABEL, evaluate, verdict, type ParcelCtx, type Status } from "./vetting/catalogue";
import { netUsable, parseSite, siteSchema, type Site } from "./vetting/site";
import { parseBuyBox } from "./funds";
import { areaSqm, centroid, isArea, km, surveyKey, type Area } from "@/lib/land/geo";
import { normaliseName, parseArea, parseINR } from "@/lib/land/units";

export const STAGES = ["sourcing_dd", "pre_lock", "aggregation", "token", "title_dd_zoning", "post_dd_investment", "exit", "dropped"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  sourcing_dd: "Sourcing & DD",
  pre_lock: "Pre-lock",
  aggregation: "Aggregation",
  token: "Token",
  title_dd_zoning: "Title DD + Zoning",
  post_dd_investment: "Post-DD Investment",
  exit: "Exit",
  dropped: "Dropped",
};
export const STALL_DAYS = 21;

const blank = (v: unknown) => (typeof v === "string" ? v.trim() : v) === "" || v == null;
const opt = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (blank(v) ? undefined : typeof v === "string" ? v.trim() : v), s.optional());
const money = z.preprocess((v) => (blank(v) ? undefined : typeof v === "number" ? v : parseINR(String(v)) ?? NaN), z.number().nonnegative().optional());
const areaIn = z.preprocess((v) => (blank(v) ? undefined : typeof v === "number" ? v : parseArea(String(v)) ?? NaN), z.number().nonnegative().optional());
const str = (max = 500) => opt(z.string().max(max));

function fail(e: z.ZodError): never {
  const i = e.issues[0];
  throw new ValidationError(`${i.path.join(".") || "Input"}: ${i.message}`);
}
function parse<T extends z.ZodTypeAny>(s: T, v: unknown): z.infer<T> {
  const r = s.safeParse(v);
  if (!r.success) fail(r.error);
  return r.data;
}
const numStr = (n: number | undefined | null) => (n == null ? null : String(n));
const toNum = (v: string | null | undefined) => (v == null ? null : Number(v));

// ---------------- Inputs ----------------

export const dealInput = z.object({
  name: str(200),
  corridor: str(100),
  district: str(100),
  taluka: str(100),
  village: str(100),
  state: str(100),
  targetAcres: opt(z.coerce.number().nonnegative()),
  brokerId: opt(z.string().uuid()),
  brokerName: str(200), // creates the broker if no brokerId
  introducedOn: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  summary: str(4000),
  askRatePerAcre: money,
  role: opt(z.enum(["advisory", "capital", "both", "undecided"])),
  feePct: opt(z.coerce.number().min(0).max(100)),
  feePayer: str(200),
  feeBase: str(200),
  feeStatus: opt(z.enum(["not_discussed", "in_discussion", "agreed"])),
  ownCapital: money,
  investorCapital: money,
  entryRatePerAcre: money,
  investors: str(1000),
  lat: opt(z.coerce.number().min(-90).max(90)),
  lng: opt(z.coerce.number().min(-180).max(180)),
});
export type DealInput = z.infer<typeof dealInput>;

/** "RE · Corridor-Village-Acres", the naming convention used across Claude projects. */
export function dealName(i: { corridor?: string | null; village?: string | null; targetAcres?: number | null }) {
  const parts = [i.corridor, i.village].filter(Boolean).map((s) => s!.replace(/\s+/g, ""));
  return `RE · ${parts.join("-") || "New"}${i.targetAcres ? `-${Math.round(i.targetAcres)}ac` : ""}`;
}

export const parcelInput = z.object({
  surveyNo: str(60),
  village: str(100),
  area712: areaIn,
  potKharaba: areaIn,
  areaMeasured: areaIn,
  tenure: opt(z.enum(["unknown", "class_1", "class_2", "government", "tribal", "inam_watan", "tenancy"])),
  zone: str(200),
  naStatus: opt(z.enum(["unknown", "not_needed", "needed", "applied", "granted"])),
  mojaniStatus: opt(z.enum(["unknown", "not_applied", "applied", "done", "disputed"])),
  aggStatus: opt(z.enum(["identified", "in_talks", "agreed", "token_paid", "registered", "holdout", "dropped"])),
  agreedRatePerAcre: money,
  holdoutRisk: opt(z.enum(["low", "medium", "high"])),
  holdoutReason: str(1000),
  encumbrances: str(2000),
  notes: str(4000),
});

export const ownerInput = z.object({
  name: str(200),
  share: str(100),
  relation: str(200),
  isMinor: opt(z.coerce.boolean()),
  deceased: opt(z.coerce.boolean()),
  consent: opt(z.enum(["unknown", "not_approached", "in_talks", "consented", "refused"])),
  signing: opt(z.enum(["not_signed", "mou", "token", "agreement_to_sell", "sale_deed", "poa"])),
  kycDone: opt(z.coerce.boolean()),
  contactRoute: str(300),
  notes: str(2000),
});

export const titleInput = z.object({
  entryNo: str(60),
  entryDate: opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  kind: str(80),
  fromParties: str(1000),
  toParties: str(1000),
  certified: opt(z.enum(["yes", "no", "unknown"])),
  documentId: opt(z.string().uuid()),
  notes: str(2000),
});

// ---------------- Reads ----------------

export type DealRow = Awaited<ReturnType<typeof listDeals>>[number];

export async function listDeals(actor: Actor, opts: { archived?: boolean } = {}) {
  return withContext(ctxOf(actor), async (tx) => {
    const rows = await tx
      .select({
        id: deals.id,
        name: deals.name,
        corridor: deals.corridor,
        village: deals.village,
        taluka: deals.taluka,
        district: deals.district,
        targetAcres: deals.targetAcres,
        stage: deals.stage,
        stageChangedAt: deals.stageChangedAt,
        role: deals.role,
        introducedOn: deals.introducedOn,
        updatedAt: deals.updatedAt,
        brokerId: deals.brokerId,
        brokerName: brokers.name,
        site: deals.site,
      })
      .from(deals)
      .leftJoin(brokers, eq(brokers.id, deals.brokerId))
      .where(eq(deals.archived, opts.archived ?? false))
      .orderBy(desc(deals.updatedAt));
    const ids = rows.map((r) => r.id);
    if (!ids.length) return [];
    const area = await tx
      .select({ dealId: parcels.dealId, n: sql<number>`count(*)::int`, sqm: sql<string>`coalesce(sum(${parcels.area712Sqm}),0)` })
      .from(parcels)
      .where(and(inArray(parcels.dealId, ids), ne(parcels.aggStatus, "dropped")))
      .groupBy(parcels.dealId);
    const st = await tx
      .select({ dealId: checks.dealId, status: checks.status, n: sql<number>`count(*)::int` })
      .from(checks)
      .where(inArray(checks.dealId, ids))
      .groupBy(checks.dealId, checks.status);
    const pit = await tx
      .select({ dealId: pitches.dealId, n: sql<number>`count(*)::int` })
      .from(pitches)
      .where(inArray(pitches.dealId, ids))
      .groupBy(pitches.dealId);
    return rows.map((r) => {
      const a = area.find((x) => x.dealId === r.id);
      const counts = { green: 0, amber: 0, red: 0 } as Record<Status, number>;
      for (const s of st.filter((x) => x.dealId === r.id)) counts[s.status] = s.n;
      const grossSqm = Number(a?.sqm ?? 0);
      const usable = netUsable(grossSqm, parseSite(r.site));
      const days = Math.floor((Date.now() - r.stageChangedAt.getTime()) / 864e5);
      return {
        ...r,
        site: undefined,
        parcelCount: a?.n ?? 0,
        grossSqm,
        netAcres: usable.netAcres,
        counts,
        verdict: counts.red ? "red" : counts.amber ? "amber" : ("green" as Status),
        pitchCount: pit.find((x) => x.dealId === r.id)?.n ?? 0,
        daysAtStage: days,
        stalled: r.stage !== "dropped" && r.stage !== "exit" && days > STALL_DAYS,
      };
    });
  });
}

export async function getDeal(actor: Actor, id: string) {
  return withContext(ctxOf(actor), async (tx) => {
    const [d] = await tx.select().from(deals).where(eq(deals.id, id));
    if (!d) throw new NotFoundError();
    const [broker] = d.brokerId ? await tx.select().from(brokers).where(eq(brokers.id, d.brokerId)) : [];
    const ps = await tx.select().from(parcels).where(eq(parcels.dealId, id)).orderBy(asc(parcels.surveyNo));
    const pids = ps.map((p) => p.id);
    const os = pids.length ? await tx.select().from(owners).where(inArray(owners.parcelId, pids)).orderBy(asc(owners.createdAt)) : [];
    const te = pids.length ? await tx.select().from(titleEntries).where(inArray(titleEntries.parcelId, pids)).orderBy(asc(titleEntries.entryDate)) : [];
    const docs = await tx.select().from(documents).where(eq(documents.dealId, id)).orderBy(desc(documents.uploadedAt));
    const cs = await tx.select().from(checks).where(eq(checks.dealId, id));
    const pt = await tx
      .select({ pitch: pitches, fundName: funds.name })
      .from(pitches)
      .innerJoin(funds, eq(funds.id, pitches.fundId))
      .where(eq(pitches.dealId, id))
      .orderBy(desc(pitches.stageChangedAt));
    const ch = await tx.select().from(chasers).where(eq(chasers.dealId, id)).orderBy(desc(chasers.createdAt));
    const outs = await tx.select().from(outputs).where(eq(outputs.dealId, id)).orderBy(desc(outputs.createdAt));
    const log = await tx.select().from(activityLog).where(eq(activityLog.dealId, id)).orderBy(desc(activityLog.at)).limit(60);
    const site = parseSite(d.site);
    const live = ps.filter((p) => p.aggStatus !== "dropped");
    const grossSqm = live.reduce((s, p) => s + Number(p.area712Sqm ?? 0), 0);
    const usable = netUsable(grossSqm, site);
    const loc = dealLocation(d, live);
    const ns = await tx.select().from(nodes).orderBy(asc(nodes.name));
    const distances = loc ? ns.map((n) => ({ name: n.name, kind: n.kind, km: km(loc, n) })).sort((a, b) => a.km - b.km) : [];
    const statuses = cs.map((c) => c.status as Status);
    return {
      deal: d,
      broker: broker ?? null,
      parcels: ps.map((p) => ({ ...p, owners: os.filter((o) => o.parcelId === p.id), titleEntries: te.filter((t) => t.parcelId === p.id) })),
      documents: docs,
      checks: cs,
      pitches: pt,
      chasers: ch,
      outputs: outs,
      activity: log,
      site,
      usable,
      location: loc,
      distances,
      verdict: verdict(statuses.length ? statuses : ["amber"]),
    };
  });
}
export type DealView = Awaited<ReturnType<typeof getDeal>>;

function dealLocation(d: { lat: number | null; lng: number | null }, ps: { polygon: unknown }[]) {
  const gs = ps.map((p) => p.polygon).filter(isArea) as Area[];
  return centroid(gs) ?? (d.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng } : null);
}

// ---------------- Writes ----------------

async function touch(tx: Tx, dealId: string) {
  await tx.update(deals).set({ updatedAt: new Date() }).where(eq(deals.id, dealId));
}

async function brokerFor(tx: Tx, i: DealInput): Promise<string | null | undefined> {
  if (i.brokerId) return i.brokerId;
  if (!i.brokerName) return undefined;
  const [hit] = await tx.select({ id: brokers.id }).from(brokers).where(sql`lower(${brokers.name}) = lower(${i.brokerName})`);
  if (hit) return hit.id;
  const [b] = await tx.insert(brokers).values({ name: i.brokerName }).returning({ id: brokers.id });
  return b.id;
}

function dealValues(i: DealInput) {
  return {
    corridor: i.corridor ?? null,
    district: i.district ?? null,
    taluka: i.taluka ?? null,
    village: i.village ?? null,
    ...(i.state ? { state: i.state } : {}),
    targetAcres: numStr(i.targetAcres),
    introducedOn: i.introducedOn ?? null,
    summary: i.summary ?? null,
    askRatePerAcre: numStr(i.askRatePerAcre),
    role: i.role ?? "undecided",
    feePct: numStr(i.feePct),
    feePayer: i.feePayer ?? null,
    feeBase: i.feeBase ?? null,
    feeStatus: i.feeStatus ?? "not_discussed",
    ownCapital: numStr(i.ownCapital),
    investorCapital: numStr(i.investorCapital),
    entryRatePerAcre: numStr(i.entryRatePerAcre),
    investors: i.investors ?? null,
    lat: i.lat ?? null,
    lng: i.lng ?? null,
  };
}

export async function createDeal(actor: Actor, raw: unknown): Promise<string> {
  const i = parse(dealInput, raw);
  return withContext(ctxOf(actor), async (tx) => {
    const name = i.name ?? dealName(i);
    const [dupe] = await tx.select({ id: deals.id }).from(deals).where(sql`lower(${deals.name}) = lower(${name})`);
    if (dupe) throw new ValidationError(`A deal named "${name}" already exists`);
    const brokerId = await brokerFor(tx, i);
    const [d] = await tx.insert(deals).values({ name, ...dealValues(i), brokerId: brokerId ?? null }).returning({ id: deals.id });
    await tx.insert(checks).values(CATALOGUE.map((c) => ({ dealId: d.id, module: c.module, itemKey: c.key, status: "amber" as const, auto: !!c.rule })));
    await logActivity(tx, actor, "deal.created", "deal", d.id, { dealId: d.id, name });
    await recompute(tx, d.id);
    await syncDeskDeal(tx, d.id, { ownerId: actor.kind === "owner" ? actor.userId : null });
    return d.id;
  });
}

export async function updateDeal(actor: Actor, id: string, raw: unknown) {
  const i = parse(dealInput, raw);
  await withContext(ctxOf(actor), async (tx) => {
    const [cur] = await tx.select().from(deals).where(eq(deals.id, id));
    if (!cur) throw new NotFoundError();
    const brokerId = await brokerFor(tx, i);
    const name = i.name ?? cur.name;
    if (name.toLowerCase() !== cur.name.toLowerCase()) {
      const [dupe] = await tx.select({ id: deals.id }).from(deals).where(sql`lower(${deals.name}) = lower(${name})`);
      if (dupe) throw new ValidationError(`A deal named "${name}" already exists`);
    }
    await tx
      .update(deals)
      .set({ name, ...dealValues(i), ...(brokerId !== undefined ? { brokerId } : {}), updatedAt: new Date() })
      .where(eq(deals.id, id));
    await logActivity(tx, actor, "deal.updated", "deal", id, { dealId: id });
    await recompute(tx, id);
    await syncDeskDeal(tx, id);
  });
}

export async function setStage(actor: Actor, id: string, stage: string, reason?: string) {
  const s = parse(z.enum(STAGES), stage);
  if (s === "dropped" && !reason?.trim()) throw new ValidationError("Give a reason for dropping the deal");
  await withContext(ctxOf(actor), async (tx) => {
    const [cur] = await tx.select({ stage: deals.stage }).from(deals).where(eq(deals.id, id));
    if (!cur) throw new NotFoundError();
    if (cur.stage === s) return;
    await tx
      .update(deals)
      .set({ stage: s, stageChangedAt: new Date(), droppedReason: s === "dropped" ? reason!.trim() : null, updatedAt: new Date() })
      .where(eq(deals.id, id));
    await logActivity(tx, actor, "deal.stage", "deal", id, { dealId: id, from: cur.stage, to: s, reason: reason ?? null });
    await syncDeskDeal(tx, id);
  });
}

/** Archived deals leave the board and the digest but keep their record, documents and cross-references. */
export async function setArchived(actor: Actor, id: string, archived: boolean) {
  await withContext(ctxOf(actor), async (tx) => {
    const [cur] = await tx.select({ archived: deals.archived }).from(deals).where(eq(deals.id, id));
    if (!cur) throw new NotFoundError();
    if (cur.archived === archived) return;
    await tx.update(deals).set({ archived, updatedAt: new Date() }).where(eq(deals.id, id));
    await logActivity(tx, actor, archived ? "deal.archived" : "deal.unarchived", "deal", id, { dealId: id });
    await syncDeskDeal(tx, id);
  });
}

/** Merges site inputs for one section (road, contour, zoning, utilities) or top-level fields. */
export async function updateSite(actor: Actor, id: string, patch: Partial<Site>) {
  await withContext(ctxOf(actor), async (tx) => {
    const [cur] = await tx.select({ site: deals.site }).from(deals).where(eq(deals.id, id));
    if (!cur) throw new NotFoundError();
    const base = parseSite(cur.site);
    const merged = { ...base, ...patch } as Record<string, unknown>;
    for (const k of ["road", "contour", "zoning", "utilities"] as const) if (patch[k]) merged[k] = { ...base[k], ...patch[k] };
    const r = siteSchema.safeParse(merged);
    if (!r.success) fail(r.error);
    await tx.update(deals).set({ site: r.data, updatedAt: new Date() }).where(eq(deals.id, id));
    await logActivity(tx, actor, "deal.site", "deal", id, { dealId: id, sections: Object.keys(patch) });
    await recompute(tx, id);
  });
}

// Parcels ------------------------------------------------------------

function parcelValues(i: z.infer<typeof parcelInput>) {
  return {
    village: i.village ?? null,
    area712Sqm: numStr(i.area712),
    potKharabaSqm: numStr(i.potKharaba),
    areaMeasuredSqm: numStr(i.areaMeasured),
    tenure: i.tenure ?? "unknown",
    zone: i.zone ?? null,
    naStatus: i.naStatus ?? "unknown",
    mojaniStatus: i.mojaniStatus ?? "unknown",
    aggStatus: i.aggStatus ?? "identified",
    agreedRatePerAcre: numStr(i.agreedRatePerAcre),
    holdoutRisk: i.holdoutRisk ?? null,
    holdoutReason: i.holdoutReason ?? null,
    encumbrances: i.encumbrances ?? null,
    notes: i.notes ?? null,
  };
}

export async function addParcel(actor: Actor, dealId: string, raw: unknown): Promise<string> {
  const i = parse(parcelInput, raw);
  if (!i.surveyNo) throw new ValidationError("Survey / gat number is required");
  return withContext(ctxOf(actor), async (tx) => {
    const [dupe] = await tx.select({ id: parcels.id }).from(parcels).where(and(eq(parcels.dealId, dealId), eq(parcels.surveyNo, i.surveyNo!)));
    if (dupe) throw new ValidationError(`Survey no. ${i.surveyNo} is already on this deal`);
    const [p] = await tx.insert(parcels).values({ dealId, surveyNo: i.surveyNo!, ...parcelValues(i) }).returning({ id: parcels.id });
    await logActivity(tx, actor, "parcel.added", "parcel", p.id, { dealId, surveyNo: i.surveyNo });
    await touch(tx, dealId);
    await recompute(tx, dealId);
    return p.id;
  });
}

export async function updateParcel(actor: Actor, parcelId: string, raw: unknown) {
  const i = parse(parcelInput, raw);
  await withContext(ctxOf(actor), async (tx) => {
    const [cur] = await tx.select().from(parcels).where(eq(parcels.id, parcelId));
    if (!cur) throw new NotFoundError();
    await tx
      .update(parcels)
      .set({ ...(i.surveyNo ? { surveyNo: i.surveyNo } : {}), ...parcelValues(i), updatedAt: new Date() })
      .where(eq(parcels.id, parcelId));
    await logActivity(tx, actor, "parcel.updated", "parcel", parcelId, { dealId: cur.dealId, surveyNo: cur.surveyNo });
    await touch(tx, cur.dealId);
    await recompute(tx, cur.dealId);
  });
}

export async function deleteParcel(actor: Actor, parcelId: string) {
  await withContext(ctxOf(actor), async (tx) => {
    const [cur] = await tx.select().from(parcels).where(eq(parcels.id, parcelId));
    if (!cur) throw new NotFoundError();
    await tx.delete(parcels).where(eq(parcels.id, parcelId));
    await logActivity(tx, actor, "parcel.deleted", "parcel", parcelId, { dealId: cur.dealId, surveyNo: cur.surveyNo });
    await touch(tx, cur.dealId);
    await recompute(tx, cur.dealId);
  });
}

/** Sets parcel boundaries from a KML. Polygons are matched to survey numbers by placemark name; unmatched ones are reported. */
export async function setPolygons(actor: Actor, dealId: string, shapes: { name: string; geom: Area }[], opts: { createMissing?: boolean } = {}) {
  return withContext(ctxOf(actor), async (tx) => {
    const ps = await tx.select().from(parcels).where(eq(parcels.dealId, dealId));
    const byKey = new Map(ps.map((p) => [surveyKey(p.surveyNo), p]));
    const matched: string[] = [];
    const unmatched: string[] = [];
    const created: string[] = [];
    for (const s of shapes) {
      const p = byKey.get(surveyKey(s.name));
      const sqm = areaSqm(s.geom);
      if (p) {
        await tx.update(parcels).set({ polygon: s.geom, areaMappedSqm: sqm.toFixed(2), updatedAt: new Date() }).where(eq(parcels.id, p.id));
        matched.push(p.surveyNo);
      } else if (opts.createMissing && s.name) {
        await tx.insert(parcels).values({ dealId, surveyNo: s.name, polygon: s.geom, areaMappedSqm: sqm.toFixed(2) });
        created.push(s.name);
      } else unmatched.push(s.name || "(unnamed shape)");
    }
    await logActivity(tx, actor, "parcel.polygons", "deal", dealId, { dealId, matched, created, unmatched });
    await touch(tx, dealId);
    await recompute(tx, dealId);
    return { matched, created, unmatched };
  });
}

// Owners ------------------------------------------------------------

function ownerValues(i: z.infer<typeof ownerInput>) {
  return {
    share: i.share ?? null,
    relation: i.relation ?? null,
    isMinor: i.isMinor ?? false,
    deceased: i.deceased ?? false,
    consent: i.consent ?? "unknown",
    signing: i.signing ?? "not_signed",
    kycDone: i.kycDone ?? false,
    contactRoute: i.contactRoute ?? null,
    notes: i.notes ?? null,
  };
}

async function dealOfParcel(tx: Tx, parcelId: string) {
  const [p] = await tx.select({ dealId: parcels.dealId, surveyNo: parcels.surveyNo }).from(parcels).where(eq(parcels.id, parcelId));
  if (!p) throw new NotFoundError();
  return p;
}

export async function addOwner(actor: Actor, parcelId: string, raw: unknown) {
  const i = parse(ownerInput, raw);
  if (!i.name) throw new ValidationError("Owner name is required");
  await withContext(ctxOf(actor), async (tx) => {
    const p = await dealOfParcel(tx, parcelId);
    const [o] = await tx.insert(owners).values({ parcelId, name: i.name!, nameNormalised: normaliseName(i.name!), ...ownerValues(i) }).returning({ id: owners.id });
    await logActivity(tx, actor, "owner.added", "owner", o.id, { dealId: p.dealId, surveyNo: p.surveyNo });
    await touch(tx, p.dealId);
    await recompute(tx, p.dealId);
  });
}

export async function updateOwner(actor: Actor, ownerId: string, raw: unknown) {
  const i = parse(ownerInput, raw);
  await withContext(ctxOf(actor), async (tx) => {
    const [o] = await tx.select().from(owners).where(eq(owners.id, ownerId));
    if (!o) throw new NotFoundError();
    const p = await dealOfParcel(tx, o.parcelId);
    await tx
      .update(owners)
      .set({ ...(i.name ? { name: i.name, nameNormalised: normaliseName(i.name) } : {}), ...ownerValues(i) })
      .where(eq(owners.id, ownerId));
    await logActivity(tx, actor, "owner.updated", "owner", ownerId, { dealId: p.dealId });
    await touch(tx, p.dealId);
    await recompute(tx, p.dealId);
  });
}

export async function deleteOwner(actor: Actor, ownerId: string) {
  await withContext(ctxOf(actor), async (tx) => {
    const [o] = await tx.select().from(owners).where(eq(owners.id, ownerId));
    if (!o) throw new NotFoundError();
    const p = await dealOfParcel(tx, o.parcelId);
    await tx.delete(owners).where(eq(owners.id, ownerId));
    await logActivity(tx, actor, "owner.deleted", "owner", ownerId, { dealId: p.dealId, name: o.name });
    await recompute(tx, p.dealId);
  });
}

// Title chain ------------------------------------------------------------

export async function addTitleEntry(actor: Actor, parcelId: string, raw: unknown) {
  const i = parse(titleInput, raw);
  if (!i.kind) throw new ValidationError("Say what the entry is (sale, inheritance, partition…)");
  await withContext(ctxOf(actor), async (tx) => {
    const p = await dealOfParcel(tx, parcelId);
    await tx.insert(titleEntries).values({
      parcelId,
      entryNo: i.entryNo ?? null,
      entryDate: i.entryDate ?? null,
      kind: i.kind!,
      fromParties: i.fromParties ?? null,
      toParties: i.toParties ?? null,
      certified: i.certified === "yes" ? true : i.certified === "no" ? false : null,
      documentId: i.documentId ?? null,
      notes: i.notes ?? null,
    });
    await logActivity(tx, actor, "title.added", "parcel", parcelId, { dealId: p.dealId, surveyNo: p.surveyNo, entryNo: i.entryNo ?? null });
    await touch(tx, p.dealId);
    await recompute(tx, p.dealId);
  });
}

export async function deleteTitleEntry(actor: Actor, entryId: string) {
  await withContext(ctxOf(actor), async (tx) => {
    const [e] = await tx.select().from(titleEntries).where(eq(titleEntries.id, entryId));
    if (!e) throw new NotFoundError();
    const p = await dealOfParcel(tx, e.parcelId);
    await tx.delete(titleEntries).where(eq(titleEntries.id, entryId));
    await logActivity(tx, actor, "title.deleted", "parcel", e.parcelId, { dealId: p.dealId });
    await recompute(tx, p.dealId);
  });
}

// Checklist ------------------------------------------------------------

export const checkInput = z.object({
  status: z.enum(["green", "amber", "red"]),
  value: str(2000),
  evidence: str(2000),
  documentId: opt(z.string().uuid()),
  overrideReason: str(2000),
});

/** Sets a checklist line by hand. It stops following its rule until reset. Clearing a rule's red needs a reason. */
export async function setCheck(actor: Actor, dealId: string, itemKey: string, raw: unknown) {
  const i = parse(checkInput, raw);
  await withContext(ctxOf(actor), async (tx) => {
    const [cur] = await tx.select().from(checks).where(and(eq(checks.dealId, dealId), eq(checks.itemKey, itemKey)));
    if (!cur) throw new NotFoundError();
    if (cur.status === "red" && i.status !== "red" && !i.overrideReason) throw new ValidationError("Clearing a red needs a written reason");
    await tx
      .update(checks)
      .set({
        status: i.status,
        value: i.value ?? cur.value,
        evidence: i.evidence ?? cur.evidence,
        documentId: i.documentId ?? cur.documentId,
        overrideReason: i.overrideReason ?? (i.status === "red" ? null : cur.overrideReason),
        auto: false,
        updatedAt: new Date(),
      })
      .where(eq(checks.id, cur.id));
    await logActivity(tx, actor, cur.status === "red" && i.status !== "red" ? "check.override" : "check.set", "check", cur.id, {
      dealId,
      item: itemKey,
      from: cur.status,
      to: i.status,
      reason: i.overrideReason ?? null,
    });
  });
}

/** Puts a checklist line back under its rule. */
export async function resetCheck(actor: Actor, dealId: string, itemKey: string) {
  await withContext(ctxOf(actor), async (tx) => {
    await tx.update(checks).set({ auto: true, overrideReason: null }).where(and(eq(checks.dealId, dealId), eq(checks.itemKey, itemKey)));
    await logActivity(tx, actor, "check.reset", "check", null, { dealId, item: itemKey });
    await recompute(tx, dealId);
  });
}

/**
 * Re-runs every rule for a deal and updates the lines that follow their rule. Called inside every write that
 * can change the outcome, in the same transaction.
 */
export async function recompute(tx: Tx, dealId: string) {
  const [d] = await tx.select().from(deals).where(eq(deals.id, dealId));
  if (!d) return;
  const ps = (await tx.select().from(parcels).where(eq(parcels.dealId, dealId))).filter((p) => p.aggStatus !== "dropped");
  const pids = ps.map((p) => p.id);
  const os = pids.length ? await tx.select().from(owners).where(inArray(owners.parcelId, pids)) : [];
  const te = pids.length ? await tx.select().from(titleEntries).where(inArray(titleEntries.parcelId, pids)) : [];
  const docs = await tx.select({ type: documents.type, parcelId: documents.parcelId, confirmed: documents.confirmed }).from(documents).where(eq(documents.dealId, dealId));
  const site = parseSite(d.site);
  const grossSqm = ps.reduce((s, p) => s + Number(p.area712Sqm ?? 0), 0);
  const usable = netUsable(grossSqm, site);
  const nodeCount = (await tx.select({ n: sql<number>`count(*)::int` }).from(nodes))[0]?.n ?? 0;
  const fs = await tx.select({ buyBox: funds.buyBox }).from(funds);
  const mins = fs.map((f) => parseBuyBox(f.buyBox).minAcres).filter((x): x is number => x != null);
  const villageMedianRate = d.village ? await villageMedian(tx, d.village, dealId) : null;
  const pctx: ParcelCtx[] = ps.map((p) => ({
    id: p.id,
    surveyNo: p.surveyNo,
    area712Sqm: toNum(p.area712Sqm),
    areaMappedSqm: toNum(p.areaMappedSqm),
    tenure: p.tenure,
    naStatus: p.naStatus,
    mojaniStatus: p.mojaniStatus,
    aggStatus: p.aggStatus,
    holdoutRisk: p.holdoutRisk,
    encumbrances: p.encumbrances,
    hasPolygon: isArea(p.polygon),
    owners: os.filter((o) => o.parcelId === p.id),
    titleEntries: te.filter((t) => t.parcelId === p.id).map((t) => ({ entryDate: t.entryDate, certified: t.certified })),
    docTypes: docs.filter((x) => x.parcelId === p.id).map((x) => x.type),
  }));
  const results = evaluate({
    site,
    usable,
    parcels: pctx,
    dealDocTypes: docs.map((x) => x.type),
    confirmedDocTypes: docs.filter((x) => x.confirmed).map((x) => x.type),
    hasLocation: !!dealLocation(d, ps),
    nodeCount,
    targetAcres: toNum(d.targetAcres),
    askRatePerAcre: toNum(d.askRatePerAcre),
    villageMedianRate,
    smallestBuyBoxAcres: mins.length ? Math.min(...mins) : null,
    areaTolerancePct: Number(process.env.AREA_TOLERANCE_PCT ?? 3),
    today: new Date(),
  });
  const cs = await tx.select().from(checks).where(eq(checks.dealId, dealId));
  // Items added to the catalogue after the deal was created get their row now.
  const missing = CATALOGUE.filter((c) => !cs.some((x) => x.itemKey === c.key));
  if (missing.length) await tx.insert(checks).values(missing.map((c) => ({ dealId, module: c.module, itemKey: c.key, status: "amber" as const, auto: !!c.rule })));
  for (const c of await tx.select().from(checks).where(eq(checks.dealId, dealId))) {
    if (!c.auto || c.overrideReason) continue;
    const r = results.get(c.itemKey);
    const status = r?.status ?? "amber";
    const value = r?.value ?? null;
    if (c.status !== status || c.value !== value) {
      await tx.update(checks).set({ status, value, updatedAt: new Date() }).where(eq(checks.id, c.id));
      // A new automatic red goes into the shared red-flag library, so later deals in the same village see it.
      if (status === "red" && c.status !== "red") {
        const item = CATALOGUE.find((x) => x.key === c.itemKey);
        await tx.insert(redFlags).values({
          dealId,
          village: d.village,
          category: item ? MODULE_LABEL[item.module] : c.itemKey,
          description: `${item?.label ?? c.itemKey}: ${value ?? "red"}`,
        });
      }
    }
  }
}

async function villageMedian(tx: Tx, village: string, _dealId: string): Promise<number | null> {
  const rows = await tx
    .select({ r: benchmarks.ratePerAcre, kind: benchmarks.kind })
    .from(benchmarks)
    .where(sql`lower(${benchmarks.village}) = lower(${village})`);
  const firm = rows.filter((x) => x.kind === "agreed" || x.kind === "registered");
  const use = (firm.length ? firm : rows).map((x) => Number(x.r)).sort((a, b) => a - b);
  if (!use.length) return null;
  const m = Math.floor(use.length / 2);
  return use.length % 2 ? use[m] : (use[m - 1] + use[m]) / 2;
}
