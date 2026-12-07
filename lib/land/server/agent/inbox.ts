import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { unzipSync } from "fflate";
import { withContext } from "@/lib/land/db";
import { activityLog, deals, funds, parcels, pitches } from "@/lib/land/schema";
import { ValidationError, type AgentActor } from "../actors";
import { logActivity } from "../activity";
import { addOwner, addParcel, addTitleEntry, createDeal, setArchived, setCheck, setStage, updateDeal, updateParcel, updateSite } from "../deals";
import { addFiles, updateDocument } from "../documents";
import { addBenchmark, saveBroker, saveContact, saveFund, saveInfra, saveNode, saveRedFlag, setPitchStage, startPitch } from "../intel";
import { addPromised, refreshChasers } from "../chasers";
import { surveyKey } from "@/lib/land/geo";

/*
 * The agent inbox: work Claude prepares in chat (deals read from WhatsApp exports, translated documents, fund
 * research) arrives as a sealed ZIP through the repository's inbox workflow and is applied here. Each bundle holds
 * manifest.json plus the files it names. A bundle id is applied once; re-sending it is reported, not repeated.
 *
 * kind "deal" — creates the deal (matched by name) or updates it:
 *   { v: 1, id, kind: "deal", deal: {…deal form fields}, stage?, droppedReason?,
 *     parcels?: [{ surveyNo, …parcel fields, owners?: [{…}], titleEntries?: [{…}] }],
 *     site?: { road?, contour?, zoning?, utilities? },
 *     files?: [{ path, type?, surveyNo?, language?, summary?, extracted?, confirmed? }],
 *     checks?: [{ itemKey, status, value?, evidence?, overrideReason? }],
 *     promised?: [{ docType, surveyNo?, promisedOn? }],
 *     benchmarks?: [{ kind, rate, observedOn, source? }], redFlags?: [{ category, description, surveyNo?, ownerName? }],
 *     pitches?: [{ fund, stage?, passReason? }], archived?: true|false, note? }
 * kind "intel" — shared intelligence: { brokers?, funds?: [{ name, website?, buyBox?, buyBoxSource?, contacts? }],
 *     benchmarks?, redFlags?, infra?, nodes? }
 * kind "intake" — files whose deal isn't known yet: { files: [{ path }] } → the intake queue.
 */

type FileSpec = { path: string; type?: string; surveyNo?: string; language?: string; summary?: string; extracted?: Record<string, unknown>; confirmed?: boolean };
type Manifest = { v: 1; id: string; kind: "deal" | "intel" | "intake"; note?: string } & Record<string, unknown>;

export function readBundle(zip: Buffer): { manifest: Manifest; files: Map<string, Buffer> } {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(zip));
  } catch {
    throw new ValidationError("The bundle isn't a valid ZIP");
  }
  const raw = entries["manifest.json"];
  if (!raw) throw new ValidationError("The bundle has no manifest.json");
  const manifest = JSON.parse(Buffer.from(raw).toString("utf8")) as Manifest;
  if (manifest?.v !== 1 || typeof manifest.id !== "string" || !/^[A-Za-z0-9._-]{3,80}$/.test(manifest.id)) throw new ValidationError("Bad manifest id or version");
  const files = new Map<string, Buffer>();
  for (const [k, v] of Object.entries(entries)) if (k !== "manifest.json" && !k.endsWith("/")) files.set(k, Buffer.from(v));
  return { manifest, files };
}

async function alreadyImported(id: string) {
  const rows = await withContext({ role: "agent" }, (tx) =>
    tx.select({ id: activityLog.id }).from(activityLog).where(and(eq(activityLog.action, "agent.imported"), eq(activityLog.entityId, id))).limit(1),
  );
  return rows.length > 0;
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

async function applyDeal(a: AgentActor, m: Manifest, files: Map<string, Buffer>) {
  const input = rec(m.deal);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) throw new ValidationError("deal.name is required (use the RE · Corridor-Village-Acres name)");
  const [cur] = await withContext({ role: "agent" }, (tx) => tx.select().from(deals).where(sql`lower(${deals.name}) = lower(${name})`));
  let dealId: string;
  if (cur) {
    // Fields given replace the old ones; fields left out are kept.
    const base: Record<string, unknown> = Object.fromEntries(Object.entries(cur).map(([k, v]) => [k, v == null ? undefined : v instanceof Date ? undefined : v]));
    delete base.site;
    await updateDeal(a, cur.id, { ...base, ...input });
    dealId = cur.id;
  } else dealId = await createDeal(a, input);
  const result: Record<string, unknown> = { dealId, deal: cur ? "updated" : "created" };

  if (m.site) await updateSite(a, dealId, rec(m.site));

  // Parcels: matched by survey number.
  const ps = await withContext({ role: "agent" }, (tx) => tx.select({ id: parcels.id, surveyNo: parcels.surveyNo }).from(parcels).where(eq(parcels.dealId, dealId)));
  const byKey = new Map(ps.map((p) => [surveyKey(p.surveyNo), p.id]));
  let pAdded = 0, pUpdated = 0;
  for (const p of arr<Record<string, unknown>>(m.parcels)) {
    const sn = String(p.surveyNo ?? "").trim();
    if (!sn) continue;
    let pid = byKey.get(surveyKey(sn));
    if (pid) {
      await updateParcel(a, pid, p);
      pUpdated++;
    } else {
      pid = await addParcel(a, dealId, p);
      byKey.set(surveyKey(sn), pid);
      pAdded++;
    }
    for (const o of arr<Record<string, unknown>>(p.owners)) await addOwner(a, pid, o);
    for (const t of arr<Record<string, unknown>>(p.titleEntries)) await addTitleEntry(a, pid, t);
  }
  Object.assign(result, { parcelsAdded: pAdded, parcelsUpdated: pUpdated });

  // Files, with Claude's classification, translation and extracted fields.
  const specs = arr<FileSpec>(m.files);
  const incoming = specs.map((f) => {
    const data = files.get(f.path);
    if (!data) throw new ValidationError(`${f.path} is named in the manifest but isn't in the bundle`);
    return { filename: f.path.split("/").pop()!, data, source: "agent" as const, sourceRef: typeof m.note === "string" ? m.note.slice(0, 200) : m.id };
  });
  if (incoming.length) {
    const r = await addFiles(a, dealId, incoming);
    Object.assign(result, { filesAdded: r.added.length, filesDuplicate: r.duplicates.length, filesRejected: r.rejected, kml: r.kml ?? null });
    for (const added of r.added) {
      const spec = specs.find((s) => s.path.split("/").pop() === added.filename);
      if (!spec) continue;
      const parcelId = spec.surveyNo ? byKey.get(surveyKey(spec.surveyNo)) : undefined;
      await updateDocument(a, added.id, {
        ...(spec.type ? { type: spec.type } : {}),
        ...(parcelId ? { parcelId } : {}),
        ...(spec.language ? { language: spec.language } : {}),
        ...(spec.summary ? { summary: spec.summary } : {}),
        ...(spec.extracted ? { extracted: spec.extracted } : {}),
        ...(spec.confirmed != null ? { confirmed: spec.confirmed } : {}),
      });
    }
  }

  for (const c of arr<Record<string, unknown>>(m.checks)) await setCheck(a, dealId, String(c.itemKey), c);
  for (const p of arr<Record<string, unknown>>(m.promised)) await addPromised(a, dealId, p);
  for (const b of arr<Record<string, unknown>>(m.benchmarks)) await addBenchmark(a, { village: cur?.village ?? input.village, taluka: input.taluka, corridor: input.corridor, dealId, ...b });
  for (const f of arr<Record<string, unknown>>(m.redFlags)) await saveRedFlag(a, null, { village: input.village ?? cur?.village, dealId, ...f });
  for (const p of arr<Record<string, unknown>>(m.pitches)) {
    const fundName = String(p.fund ?? "");
    const [f] = await withContext({ role: "agent" }, (tx) => tx.select({ id: funds.id }).from(funds).where(sql`lower(${funds.name}) = lower(${fundName})`));
    if (!f) continue;
    const [existing] = await withContext({ role: "agent" }, (tx) => tx.select({ id: pitches.id }).from(pitches).where(and(eq(pitches.dealId, dealId), eq(pitches.fundId, f.id))));
    if (!existing) await startPitch(a, dealId, f.id);
    const [pid] = await withContext({ role: "agent" }, (tx) => tx.select({ id: pitches.id }).from(pitches).where(and(eq(pitches.dealId, dealId), eq(pitches.fundId, f.id))));
    if (p.stage && pid) await setPitchStage(a, pid.id, String(p.stage), p.passReason as string | undefined);
  }
  if (typeof m.stage === "string") await setStage(a, dealId, m.stage, m.droppedReason as string | undefined);
  if (typeof m.archived === "boolean") {
    await setArchived(a, dealId, m.archived);
    result.archived = m.archived;
  }
  await refreshChasers(a, dealId);
  return result;
}

async function applyIntel(a: AgentActor, m: Manifest) {
  const r: Record<string, number> = {};
  for (const b of arr<Record<string, unknown>>(m.brokers)) {
    await saveBroker(a, null, b);
    r.brokers = (r.brokers ?? 0) + 1;
  }
  for (const f of arr<Record<string, unknown>>(m.funds)) {
    const name = String(f.name ?? "");
    const [cur] = await withContext({ role: "agent" }, (tx) => tx.select({ id: funds.id }).from(funds).where(sql`lower(${funds.name}) = lower(${name})`));
    const id = await saveFund(a, cur?.id ?? null, f, f.buyBox ?? undefined);
    for (const c of arr<Record<string, unknown>>(f.contacts)) await saveContact(a, id, null, c);
    r.funds = (r.funds ?? 0) + 1;
  }
  for (const b of arr<Record<string, unknown>>(m.benchmarks)) {
    await addBenchmark(a, b);
    r.benchmarks = (r.benchmarks ?? 0) + 1;
  }
  for (const f of arr<Record<string, unknown>>(m.redFlags)) {
    await saveRedFlag(a, null, f);
    r.redFlags = (r.redFlags ?? 0) + 1;
  }
  for (const i of arr<Record<string, unknown>>(m.infra)) {
    await saveInfra(a, null, i);
    r.infra = (r.infra ?? 0) + 1;
  }
  for (const n of arr<Record<string, unknown>>(m.nodes)) {
    await saveNode(a, null, n);
    r.nodes = (r.nodes ?? 0) + 1;
  }
  return r;
}

export async function processBundle(zip: Buffer, meta: { runId: string }) {
  const { manifest, files } = readBundle(zip);
  return processManifest(manifest, files, meta);
}

/**
 * The same bundle sent through Before the Bell's agent exchange (agent action "land_bundle"): the manifest as JSON and
 * any files base64-encoded beside it. The exchange caps a request at 256 KB, so bigger files go in later requests that
 * name the same deal.
 */
export async function processJsonBundle(manifest: unknown, files: unknown, meta: { runId: string }) {
  const m = manifest as Manifest;
  if (m?.v !== 1 || typeof m.id !== "string" || !/^[A-Za-z0-9._-]{3,80}$/.test(m.id)) throw new ValidationError("Bad manifest id or version");
  const map = new Map<string, Buffer>();
  for (const f of arr<{ path?: unknown; b64?: unknown }>(files)) {
    if (typeof f.path !== "string" || typeof f.b64 !== "string") throw new ValidationError("Each file needs a path and b64");
    map.set(f.path, Buffer.from(f.b64, "base64"));
  }
  return processManifest(m, map, meta);
}

async function processManifest(manifest: Manifest, files: Map<string, Buffer>, meta: { runId: string }) {
  if (await alreadyImported(manifest.id)) return { id: manifest.id, status: "already imported" };
  const a: AgentActor = { kind: "agent", runId: meta.runId };
  let result: Record<string, unknown>;
  switch (manifest.kind) {
    case "deal":
      result = await applyDeal(a, manifest, files);
      break;
    case "intel":
      result = await applyIntel(a, manifest);
      break;
    case "intake": {
      const r = await addFiles(
        a,
        null,
        arr<FileSpec>(manifest.files).map((f) => {
          const data = files.get(f.path);
          if (!data) throw new ValidationError(`${f.path} isn't in the bundle`);
          return { filename: f.path.split("/").pop()!, data, source: "agent" as const, sourceRef: manifest.id };
        }),
      );
      result = { queued: r.added.length, duplicates: r.duplicates.length, rejected: r.rejected };
      break;
    }
    default:
      throw new ValidationError(`Unknown bundle kind ${manifest.kind}`);
  }
  await withContext({ role: "agent" }, (tx) =>
    logActivity(tx, a, "agent.imported", "agent_bundle", manifest.id, { kind: manifest.kind, runId: meta.runId, note: manifest.note ?? null, ...result, dealId: (result.dealId as string) ?? null }),
  );
  return { id: manifest.id, status: "imported", ...result };
}


