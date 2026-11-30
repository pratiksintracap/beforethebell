import "server-only";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { withContext } from "@/lib/land/db";
import { benchmarks, brokers, chasers, checks, deals, fundContacts, funds, infraProjects, nodes, owners, parcels, pitches, redFlags } from "@/lib/land/schema";
import { ctxOf, NotFoundError, ValidationError, type Actor } from "./actors";
import { logActivity } from "./activity";
import { buyBoxSchema, matchFund, parseBuyBox, type DealFacts } from "./funds";
import { getDeal } from "./deals";
import { centroid, isArea, km, surveyKey, type Area } from "@/lib/land/geo";
import { parseINR } from "@/lib/land/units";

const blank = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");
const opt = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (blank(v) ? undefined : typeof v === "string" ? v.trim() : v), s.optional());
const str = (max = 500) => opt(z.string().max(max));
function parse<T extends z.ZodTypeAny>(s: T, v: unknown): z.infer<T> {
  const r = s.safeParse(v);
  if (!r.success) throw new ValidationError(`${r.error.issues[0].path.join(".") || "Input"}: ${r.error.issues[0].message}`);
  return r.data;
}

// ---------------- Brokers ----------------

export async function listBrokers(actor: Actor) {
  return withContext(ctxOf(actor), async (tx) => {
    const bs = await tx.select().from(brokers).orderBy(asc(brokers.name));
    const ds = await tx.select({ id: deals.id, name: deals.name, brokerId: deals.brokerId, stage: deals.stage, village: deals.village }).from(deals);
    const ch = await tx
      .select({ dealId: chasers.dealId, status: chasers.status, askFrom: chasers.askFrom, promisedOn: chasers.promisedOn })
      .from(chasers);
    const reds = await tx.select({ dealId: checks.dealId }).from(checks).where(eq(checks.status, "red"));
    return bs.map((b) => {
      const mine = ds.filter((d) => d.brokerId === b.id);
      const ids = new Set(mine.map((d) => d.id));
      const promised = ch.filter((c) => ids.has(c.dealId) && c.promisedOn);
      const delivered = promised.filter((c) => c.status === "received");
      return {
        ...b,
        deals: mine,
        dropped: mine.filter((d) => d.stage === "dropped").length,
        promised: promised.length,
        delivered: delivered.length,
        dealsWithRed: new Set(reds.filter((r) => ids.has(r.dealId)).map((r) => r.dealId)).size,
      };
    });
  });
}

const brokerInput = z.object({ name: str(200), firm: str(200), phone: str(40), email: str(200), area: str(200), notes: str(4000) });

export async function saveBroker(actor: Actor, id: string | null, raw: unknown) {
  const i = parse(brokerInput, raw);
  if (!i.name) throw new ValidationError("Name is required");
  await withContext(ctxOf(actor), async (tx) => {
    const v = { name: i.name!, firm: i.firm ?? null, phone: i.phone ?? null, email: i.email ?? null, area: i.area ?? null, notes: i.notes ?? null };
    if (id) await tx.update(brokers).set(v).where(eq(brokers.id, id));
    else await tx.insert(brokers).values(v);
    await logActivity(tx, actor, id ? "broker.updated" : "broker.added", "broker", id, { name: i.name });
  });
}

// ---------------- Benchmarks ----------------

const benchInput = z.object({
  village: str(100),
  taluka: str(100),
  corridor: str(100),
  kind: z.enum(["asking", "agreed", "registered", "fund_bid"]),
  rate: z.preprocess((v) => (blank(v) ? undefined : parseINR(String(v)) ?? NaN), z.number().positive()),
  observedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dealId: opt(z.string().uuid()),
  source: str(500),
  notes: str(2000),
});

export async function listBenchmarks(actor: Actor) {
  return withContext(ctxOf(actor), (tx) =>
    tx
      .select({ b: benchmarks, dealName: deals.name })
      .from(benchmarks)
      .leftJoin(deals, eq(deals.id, benchmarks.dealId))
      .orderBy(asc(benchmarks.corridor), asc(benchmarks.village), desc(benchmarks.observedOn)),
  );
}

export async function addBenchmark(actor: Actor, raw: unknown) {
  const i = parse(benchInput, raw);
  if (!i.village) throw new ValidationError("Village is required");
  await withContext(ctxOf(actor), async (tx) => {
    await tx.insert(benchmarks).values({
      village: i.village!,
      taluka: i.taluka ?? null,
      corridor: i.corridor ?? null,
      kind: i.kind,
      ratePerAcre: String(i.rate),
      observedOn: i.observedOn,
      dealId: i.dealId ?? null,
      source: i.source ?? null,
      notes: i.notes ?? null,
    });
    await logActivity(tx, actor, "benchmark.added", "benchmark", null, { village: i.village, kind: i.kind, dealId: i.dealId ?? null });
  });
}

export async function deleteBenchmark(actor: Actor, id: string) {
  await withContext(ctxOf(actor), async (tx) => {
    await tx.delete(benchmarks).where(eq(benchmarks.id, id));
    await logActivity(tx, actor, "benchmark.deleted", "benchmark", id);
  });
}

// ---------------- Red-flag library ----------------

const flagInput = z.object({
  dealId: opt(z.string().uuid()),
  village: str(100),
  surveyNo: str(60),
  ownerName: str(200),
  category: str(100),
  description: str(4000),
  resolution: str(4000),
  resolved: opt(z.coerce.boolean()),
});

export async function listRedFlags(actor: Actor) {
  return withContext(ctxOf(actor), (tx) =>
    tx.select({ f: redFlags, dealName: deals.name }).from(redFlags).leftJoin(deals, eq(deals.id, redFlags.dealId)).orderBy(desc(redFlags.createdAt)),
  );
}

export async function saveRedFlag(actor: Actor, id: string | null, raw: unknown) {
  const i = parse(flagInput, raw);
  if (!id && (!i.category || !i.description)) throw new ValidationError("Category and description are required");
  await withContext(ctxOf(actor), async (tx) => {
    const v = {
      ...(i.dealId ? { dealId: i.dealId } : {}),
      ...(i.village ? { village: i.village } : {}),
      ...(i.surveyNo ? { surveyNo: i.surveyNo } : {}),
      ...(i.ownerName ? { ownerName: i.ownerName } : {}),
      ...(i.category ? { category: i.category } : {}),
      ...(i.description ? { description: i.description } : {}),
      resolution: i.resolution ?? null,
      resolved: i.resolved ?? false,
    };
    if (id) await tx.update(redFlags).set(v).where(eq(redFlags.id, id));
    else await tx.insert(redFlags).values(v as typeof redFlags.$inferInsert);
    await logActivity(tx, actor, id ? "redflag.updated" : "redflag.added", "red_flag", id, { dealId: i.dealId ?? null });
  });
}

// ---------------- Infra projects and reference points ----------------

const infraInput = z.object({
  name: str(200),
  kind: str(100),
  status: str(100),
  authority: str(100),
  lat: opt(z.coerce.number().min(-90).max(90)),
  lng: opt(z.coerce.number().min(-180).max(180)),
  sourceUrl: opt(z.string().url()),
  notes: str(4000),
});

export async function listInfra(actor: Actor) {
  return withContext(ctxOf(actor), (tx) => tx.select().from(infraProjects).orderBy(asc(infraProjects.name)));
}

export async function saveInfra(actor: Actor, id: string | null, raw: unknown) {
  const i = parse(infraInput, raw);
  if (!i.name || !i.kind) throw new ValidationError("Name and type are required");
  await withContext(ctxOf(actor), async (tx) => {
    const v = {
      name: i.name!,
      kind: i.kind!,
      status: i.status ?? null,
      authority: i.authority ?? null,
      geometry: i.lat != null && i.lng != null ? { type: "Point", coordinates: [i.lng, i.lat] } : null,
      sourceUrl: i.sourceUrl ?? null,
      notes: i.notes ?? null,
      updatedAt: new Date(),
    };
    if (id) await tx.update(infraProjects).set(v).where(eq(infraProjects.id, id));
    else await tx.insert(infraProjects).values(v);
    await logActivity(tx, actor, id ? "infra.updated" : "infra.added", "infra", id, { name: i.name });
  });
}

export async function listNodes(actor: Actor) {
  return withContext(ctxOf(actor), (tx) => tx.select().from(nodes).orderBy(asc(nodes.kind), asc(nodes.name)));
}

export async function saveNode(actor: Actor, id: string | null, raw: unknown) {
  const i = parse(z.object({ name: str(200), kind: str(60), lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }), raw);
  if (!i.name || !i.kind) throw new ValidationError("Name and type are required");
  await withContext(ctxOf(actor), async (tx) => {
    if (id) await tx.update(nodes).set({ name: i.name!, kind: i.kind!, lat: i.lat, lng: i.lng }).where(eq(nodes.id, id));
    else await tx.insert(nodes).values({ name: i.name!, kind: i.kind!, lat: i.lat, lng: i.lng });
    await logActivity(tx, actor, "node.saved", "node", id, { name: i.name });
  });
}

/** Infra projects within `radiusKm` of a deal (points only; lines and areas are checked by their first point). */
export async function infraNear(actor: Actor, loc: { lat: number; lng: number } | null, radiusKm = 15) {
  if (!loc) return [];
  const all = await listInfra(actor);
  return all
    .map((p) => {
      const g = p.geometry as { type: string; coordinates: unknown } | null;
      const pt = g?.type === "Point" ? (g.coordinates as number[]) : null;
      return pt ? { ...p, km: km(loc, { lng: pt[0], lat: pt[1] }) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x && x.km <= radiusKm)
    .sort((a, b) => a.km - b.km);
}

// ---------------- Funds ----------------

export async function listFunds(actor: Actor) {
  return withContext(ctxOf(actor), async (tx) => {
    const fs = await tx.select().from(funds).orderBy(asc(funds.name));
    const cs = await tx.select().from(fundContacts);
    const ps = await tx
      .select({ p: pitches, dealName: deals.name })
      .from(pitches)
      .innerJoin(deals, eq(deals.id, pitches.dealId))
      .orderBy(desc(pitches.stageChangedAt));
    return fs.map((f) => ({ ...f, buyBox: parseBuyBox(f.buyBox), contacts: cs.filter((c) => c.fundId === f.id), pitches: ps.filter((x) => x.p.fundId === f.id) }));
  });
}

export async function getFund(actor: Actor, id: string) {
  const all = await listFunds(actor);
  const f = all.find((x) => x.id === id);
  if (!f) throw new NotFoundError();
  return f;
}

const fundInput = z.object({ name: str(200), website: opt(z.string().url()), buyBoxSource: str(1000), notes: str(4000) });

export async function saveFund(actor: Actor, id: string | null, raw: unknown, buyBoxRaw?: unknown): Promise<string> {
  const i = parse(fundInput, raw);
  const bb = buyBoxRaw === undefined ? undefined : parse(buyBoxSchema, buyBoxRaw);
  if (!id && !i.name) throw new ValidationError("Name is required");
  return withContext(ctxOf(actor), async (tx) => {
    const v = {
      ...(i.name ? { name: i.name } : {}),
      website: i.website ?? null,
      buyBoxSource: i.buyBoxSource ?? null,
      notes: i.notes ?? null,
      ...(bb ? { buyBox: bb } : {}),
    };
    let fid = id;
    if (id) await tx.update(funds).set(v).where(eq(funds.id, id));
    else fid = (await tx.insert(funds).values({ name: i.name!, ...v }).returning({ id: funds.id }))[0].id;
    await logActivity(tx, actor, id ? "fund.updated" : "fund.added", "fund", fid, { name: i.name ?? null });
    return fid!;
  });
}

const contactInput = z.object({ name: str(200), role: str(200), email: opt(z.string().email()), phone: str(40), preferredRoute: str(1000), notes: str(2000) });

export async function saveContact(actor: Actor, fundId: string, id: string | null, raw: unknown) {
  const i = parse(contactInput, raw);
  if (!i.name) throw new ValidationError("Name is required");
  await withContext(ctxOf(actor), async (tx) => {
    const v = { name: i.name!, role: i.role ?? null, email: i.email ?? null, phone: i.phone ?? null, preferredRoute: i.preferredRoute ?? null, notes: i.notes ?? null };
    if (id) await tx.update(fundContacts).set(v).where(eq(fundContacts.id, id));
    else await tx.insert(fundContacts).values({ fundId, ...v });
    await logActivity(tx, actor, "fund.contact", "fund", fundId, { name: i.name });
  });
}

// ---------------- Pitches ----------------

export const PITCH_STAGES = ["teaser_sent", "nda", "im_sent", "site_visit", "loi", "term_sheet", "closed", "passed"] as const;
export const PITCH_LABEL: Record<(typeof PITCH_STAGES)[number], string> = {
  teaser_sent: "Teaser sent",
  nda: "NDA",
  im_sent: "IM sent",
  site_visit: "Site visit",
  loi: "LOI",
  term_sheet: "Term sheet",
  closed: "Closed",
  passed: "Passed",
};
/** Which output each pitch stage unlocks. */
export function tierFor(stage: string): "teaser" | "im" | "data_room" {
  if (["loi", "term_sheet", "closed"].includes(stage)) return "data_room";
  if (["nda", "im_sent", "site_visit"].includes(stage)) return "im";
  return "teaser";
}

export async function startPitch(actor: Actor, dealId: string, fundId: string, contactId?: string) {
  await withContext(ctxOf(actor), async (tx) => {
    const [dupe] = await tx.select({ id: pitches.id }).from(pitches).where(and(eq(pitches.dealId, dealId), eq(pitches.fundId, fundId)));
    if (dupe) throw new ValidationError("This deal is already on that fund's track");
    const [p] = await tx.insert(pitches).values({ dealId, fundId, contactId: contactId || null }).returning({ id: pitches.id });
    await logActivity(tx, actor, "pitch.started", "pitch", p.id, { dealId, fundId });
  });
}

export async function setPitchStage(actor: Actor, pitchId: string, stage: string, passReason?: string, notes?: string) {
  const s = parse(z.enum(PITCH_STAGES), stage);
  if (s === "passed" && !passReason?.trim()) throw new ValidationError("Record the fund's reason for passing");
  await withContext(ctxOf(actor), async (tx) => {
    const [p] = await tx.select().from(pitches).where(eq(pitches.id, pitchId));
    if (!p) throw new NotFoundError();
    await tx
      .update(pitches)
      .set({ stage: s, stageChangedAt: new Date(), passReason: s === "passed" ? passReason!.trim() : p.passReason, notes: notes?.trim() || p.notes })
      .where(eq(pitches.id, pitchId));
    await logActivity(tx, actor, "pitch.stage", "pitch", pitchId, { dealId: p.dealId, fundId: p.fundId, from: p.stage, to: s, reason: passReason ?? null });
  });
}

// ---------------- Matching and cross-references ----------------

/** How the deal sits against each fund's buy-box, with past pitch outcomes alongside. */
export async function fundMatches(actor: Actor, dealId: string) {
  const v = await getDeal(actor, dealId);
  const fs = await listFunds(actor);
  const zone = v.site.zoning.zone;
  const counsel = v.checks.find((c) => c.itemKey === "t_counsel");
  const highway = v.distances.filter((d) => d.kind === "highway" || d.kind === "expressway_interchange").sort((a, b) => a.km - b.km)[0];
  const facts: DealFacts = {
    netAcres: v.usable.netAcres,
    corridor: v.deal.corridor,
    district: v.deal.district,
    taluka: v.deal.taluka,
    state: v.deal.state,
    askRatePerAcre: v.deal.askRatePerAcre ? Number(v.deal.askRatePerAcre) : null,
    roadWidthM: v.site.road.widthM ?? null,
    allNa: v.parcels.length > 0 && v.parcels.every((p) => p.naStatus === "granted" || p.naStatus === "not_needed"),
    zoneIndustrial: zone ? /industr|logist|warehous/i.test(zone) : null,
    titleClean: counsel?.status === "green" ? true : counsel?.status === "red" ? false : null,
    kmToHighway: highway?.km ?? null,
  };
  return fs.map((f) => {
    const fit = matchFund(f.buyBox, facts);
    const pastPasses = f.pitches.filter((x) => x.p.stage === "passed" && x.p.dealId !== dealId).map((x) => ({ deal: x.dealName, reason: x.p.passReason }));
    const onTrack = f.pitches.find((x) => x.p.dealId === dealId);
    return { fund: { id: f.id, name: f.name }, contacts: f.contacts, ...fit, pastPasses, onTrack: onTrack?.p ?? null };
  });
}

export type CrossRef = { kind: "survey" | "owner" | "broker" | "adjacent" | "redflag"; detail: string; dealId: string | null; dealName: string | null };

/** Other deals touching the same land, owners or broker; and red flags already found nearby. Shown by name (internal only). */
export async function crossRefs(actor: Actor, dealId: string): Promise<CrossRef[]> {
  return withContext(ctxOf(actor), async (tx) => {
    const [d] = await tx.select().from(deals).where(eq(deals.id, dealId));
    if (!d) throw new NotFoundError();
    const out: CrossRef[] = [];
    const mine = await tx.select().from(parcels).where(eq(parcels.dealId, dealId));
    const others = await tx
      .select({ p: parcels, dealName: deals.name, dealVillage: deals.village, dealId: deals.id })
      .from(parcels)
      .innerJoin(deals, eq(deals.id, parcels.dealId))
      .where(ne(parcels.dealId, dealId));
    const v = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
    for (const p of mine) {
      const pv = v(p.village ?? d.village);
      for (const o of others) {
        if (surveyKey(o.p.surveyNo) === surveyKey(p.surveyNo) && v(o.p.village ?? o.dealVillage) === pv && pv)
          out.push({ kind: "survey", detail: `Survey no. ${p.surveyNo} (${p.village ?? d.village}) is also on ${o.dealName}`, dealId: o.dealId, dealName: o.dealName });
      }
    }
    const pids = mine.map((p) => p.id);
    if (pids.length) {
      const mineOwners = await tx.select().from(owners).where(inArray(owners.parcelId, pids));
      const names = [...new Set(mineOwners.map((o) => o.nameNormalised).filter((n) => n.split(" ").length >= 2))];
      if (names.length) {
        const hits = await tx
          .select({ name: owners.name, n: owners.nameNormalised, dealId: deals.id, dealName: deals.name })
          .from(owners)
          .innerJoin(parcels, eq(parcels.id, owners.parcelId))
          .innerJoin(deals, eq(deals.id, parcels.dealId))
          .where(and(inArray(owners.nameNormalised, names), ne(parcels.dealId, dealId)));
        for (const h of hits) out.push({ kind: "owner", detail: `Owner ${h.name} also appears on ${h.dealName}`, dealId: h.dealId, dealName: h.dealName });
      }
    }
    if (d.brokerId) {
      const same = await tx.select({ id: deals.id, name: deals.name, stage: deals.stage }).from(deals).where(and(eq(deals.brokerId, d.brokerId), ne(deals.id, dealId)));
      for (const s of same) out.push({ kind: "broker", detail: `Same broker brought ${s.name}`, dealId: s.id, dealName: s.name });
    }
    // Adjacent: other deals whose centre is within 1 km.
    const myGeoms = mine.map((p) => p.polygon).filter(isArea) as Area[];
    const myLoc = centroid(myGeoms) ?? (d.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng } : null);
    if (myLoc) {
      const byDeal = new Map<string, { name: string; geoms: Area[]; lat: number | null; lng: number | null }>();
      const allDeals = await tx.select({ id: deals.id, name: deals.name, lat: deals.lat, lng: deals.lng }).from(deals).where(ne(deals.id, dealId));
      for (const ad of allDeals) byDeal.set(ad.id, { name: ad.name, geoms: [], lat: ad.lat, lng: ad.lng });
      for (const o of others) if (isArea(o.p.polygon)) byDeal.get(o.dealId)?.geoms.push(o.p.polygon as Area);
      for (const [id, x] of byDeal) {
        const loc = centroid(x.geoms) ?? (x.lat != null && x.lng != null ? { lat: x.lat, lng: x.lng } : null);
        if (loc) {
          const dist = km(myLoc, loc);
          if (dist <= 1) out.push({ kind: "adjacent", detail: `${x.name} is ${dist < 0.1 ? "next door" : `${(dist * 1000).toFixed(0)} m away`}`, dealId: id, dealName: x.name });
        }
      }
    }
    // Red flags found before in the same village, or on the same owners / survey numbers.
    if (d.village) {
      const fl = await tx
        .select({ f: redFlags, dealName: deals.name })
        .from(redFlags)
        .leftJoin(deals, eq(deals.id, redFlags.dealId))
        .where(and(sql`lower(${redFlags.village}) = lower(${d.village})`, sql`${redFlags.dealId} is distinct from ${dealId}`));
      for (const f of fl)
        out.push({ kind: "redflag", detail: `${f.f.category} in ${f.f.village}: ${f.f.description}${f.f.resolved ? ` (resolved: ${f.f.resolution ?? "yes"})` : ""}`, dealId: f.f.dealId, dealName: f.dealName });
    }
    // One line per (kind, deal, detail)
    const seen = new Set<string>();
    return out.filter((x) => {
      const k = `${x.kind}|${x.detail}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  });
}
