import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { unzipSync } from "fflate";
import { z } from "zod";
import { withContext, type Tx } from "@/lib/land/db";
import { chasers, deals, documents, parcels } from "@/lib/land/schema";
import { ctxOf, NotFoundError, ValidationError, type Actor } from "./actors";
import { logActivity } from "./activity";
import { checkFileContent, deleteObject, getObject, MAX_UPLOAD_BYTES, putObject } from "./storage";
import { recompute, setPolygons } from "./deals";
import { parseKml } from "@/lib/land/geo";

export const DOC_TYPES = [
  "seven_twelve", "mutation_extract", "index_ii", "title_deed", "na_order", "zone_certificate", "dp_rp_extract", "fmb_village_map",
  "mojani_map", "cad_layout", "kml", "contour_survey", "search_report", "title_opinion", "encumbrance", "litigation", "kyc",
  "mou_agreement", "token_receipt", "photo", "chat_export", "other",
] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const DOC_LABEL: Record<DocType, string> = {
  seven_twelve: "7/12 extract",
  mutation_extract: "Mutation (ferfar) extract",
  index_ii: "Index-II",
  title_deed: "Title / sale deed",
  na_order: "NA order",
  zone_certificate: "Zone certificate",
  dp_rp_extract: "DP / RP extract",
  fmb_village_map: "FMB / village map",
  mojani_map: "Mojani (measurement) map",
  cad_layout: "Surveyor's layout (DWG/DXF)",
  kml: "KML boundary",
  contour_survey: "Contour survey",
  search_report: "Title search report",
  title_opinion: "Counsel's title opinion",
  encumbrance: "Encumbrance certificate",
  litigation: "Court / litigation papers",
  kyc: "Seller KYC",
  mou_agreement: "MoU / agreement to sell",
  token_receipt: "Token receipt",
  photo: "Site photo",
  chat_export: "WhatsApp chat",
  other: "Other",
};

/** Best guess from the file name; Claude or Pratik corrects it during the inventory pass. */
export function guessType(filename: string): DocType {
  const f = filename.toLowerCase();
  const ext = f.split(".").pop() ?? "";
  if (ext === "kml" || ext === "kmz") return "kml";
  if (ext === "dwg" || ext === "dxf") return "cad_layout";
  if (/_chat\.txt$|whatsapp chat/.test(f)) return "chat_export";
  if (/7[\s_-]?12|saat ?bara|satbara|७\/१२/.test(f)) return "seven_twelve";
  if (/ferfar|mutation|फेरफार/.test(f)) return "mutation_extract";
  if (/index[\s_-]?(ii|2)\b/.test(f)) return "index_ii";
  if (/\bna\b.*order|n\.a\.|non[\s_-]?agri|bin ?shet/.test(f)) return "na_order";
  if (/zone|zoning/.test(f)) return "zone_certificate";
  if (/\bdp\b|\brp\b|development plan|regional plan/.test(f)) return "dp_rp_extract";
  if (/fmb|village map|gaon nakasha|tippan/.test(f)) return "fmb_village_map";
  if (/mojani|measurement|tilr|moj/.test(f)) return "mojani_map";
  if (/contour|levels?\b|topo/.test(f)) return "contour_survey";
  if (/search report|title search/.test(f)) return "search_report";
  if (/title opinion|tsr|legal opinion/.test(f)) return "title_opinion";
  if (/encumbrance|\bec\b/.test(f)) return "encumbrance";
  if (/sale deed|conveyance|deed/.test(f)) return "title_deed";
  if (/aadhar|aadhaar|pan card|kyc/.test(f)) return "kyc";
  if (/mou|agreement/.test(f)) return "mou_agreement";
  if (/token|receipt/.test(f)) return "token_receipt";
  if (["jpg", "jpeg", "png", "heic", "webp"].includes(ext)) return "photo";
  return "other";
}

type Incoming = { filename: string; data: Buffer; source: "chat" | "drive" | "email" | "upload" | "agent"; sourceRef?: string | null };
export type IntakeResult = { added: { id: string; filename: string; type: DocType }[]; duplicates: string[]; rejected: string[]; expandedFrom?: string; kml?: { matched: string[]; unmatched: string[] } };

/**
 * Adds files to a deal (or, with dealId null, to the intake queue). A WhatsApp export (.zip) is opened and each
 * file inside is added on its own, so the inventory lists real documents. Files already on the deal (same content)
 * are reported as duplicates, not stored twice. KML boundaries are applied to matching survey numbers.
 */
export async function addFiles(actor: Actor, dealId: string | null, files: Incoming[]): Promise<IntakeResult> {
  const res: IntakeResult = { added: [], duplicates: [], rejected: [] };
  const flat: Incoming[] = [];
  for (const f of files) {
    if (f.data.length > MAX_UPLOAD_BYTES * 20) {
      res.rejected.push(`${f.filename}: too large`);
      continue;
    }
    if (/\.zip$/i.test(f.filename)) {
      try {
        const entries = unzipSync(new Uint8Array(f.data));
        res.expandedFrom = f.filename;
        for (const [name, bytes] of Object.entries(entries)) {
          if (name.endsWith("/") || name.startsWith("__MACOSX") || /(^|\/)\./.test(name)) continue;
          flat.push({ ...f, filename: name.split("/").pop()!, data: Buffer.from(bytes), sourceRef: f.sourceRef ?? f.filename });
        }
      } catch {
        res.rejected.push(`${f.filename}: not a readable zip`);
      }
    } else flat.push(f);
  }
  const kmlTexts: string[] = [];
  await withContext(ctxOf(actor), async (tx) => {
    if (dealId) {
      const [d] = await tx.select({ id: deals.id }).from(deals).where(eq(deals.id, dealId));
      if (!d) throw new NotFoundError();
    }
    const existing = dealId
      ? await tx.select({ sha: documents.sha256 }).from(documents).where(eq(documents.dealId, dealId))
      : await tx.select({ sha: documents.sha256 }).from(documents).where(isNull(documents.dealId));
    const have = new Set(existing.map((e) => e.sha));
    const ps = dealId ? await tx.select({ id: parcels.id, surveyNo: parcels.surveyNo }).from(parcels).where(eq(parcels.dealId, dealId)) : [];
    for (const f of flat) {
      if (f.data.length > MAX_UPLOAD_BYTES) {
        res.rejected.push(`${f.filename}: larger than ${Math.round(MAX_UPLOAD_BYTES / 1048576)} MB`);
        continue;
      }
      const contentType = checkFileContent(f.filename, f.data);
      if (!contentType) {
        res.rejected.push(`${f.filename}: file type not accepted or content does not match its extension`);
        continue;
      }
      const sha = createHash("sha256").update(f.data).digest("hex");
      if (have.has(sha)) {
        res.duplicates.push(f.filename);
        continue;
      }
      have.add(sha);
      const type = guessType(f.filename);
      const parcelId = matchParcel(f.filename, ps);
      const { key } = await putObject(f.data);
      const [row] = await tx
        .insert(documents)
        .values({
          dealId,
          parcelId,
          filename: f.filename,
          type,
          contentType,
          sizeBytes: f.data.length,
          sha256: sha,
          storageKey: key,
          source: f.source,
          sourceRef: f.sourceRef ?? null,
          intakeStatus: dealId ? "matched" : "new",
        })
        .returning({ id: documents.id });
      res.added.push({ id: row.id, filename: f.filename, type });
      if (type === "kml" && /\.kml$/i.test(f.filename)) kmlTexts.push(f.data.toString("utf8"));
      if (type === "kml" && /\.kmz$/i.test(f.filename)) {
        try {
          const inner = unzipSync(new Uint8Array(f.data));
          const k = Object.entries(inner).find(([n]) => n.toLowerCase().endsWith(".kml"));
          if (k) kmlTexts.push(Buffer.from(k[1]).toString("utf8"));
        } catch {
          /* unreadable kmz: kept as a file */
        }
      }
    }
    await logActivity(tx, actor, "documents.added", "deal", dealId, {
      dealId,
      added: res.added.length,
      duplicates: res.duplicates.length,
      rejected: res.rejected.length,
      from: res.expandedFrom ?? null,
      source: files[0]?.source ?? null,
    });
    if (dealId) {
      await closeChasers(tx, dealId, res.added);
      await recompute(tx, dealId);
    }
  });
  if (dealId && kmlTexts.length) {
    const shapes = (await Promise.all(kmlTexts.map(parseKml))).flat();
    if (shapes.length) res.kml = await setPolygons(actor, dealId, shapes);
  }
  return res;
}

/**
 * A file named after a survey number ("7-12 gat 45-2.pdf", "Sr No 46.pdf") is linked to that parcel.
 * Separators count as equal ("45-2" = "45/2"), the "7/12" in a name is ignored, and only one match links.
 */
function matchParcel(filename: string, ps: { id: string; surveyNo: string }[]): string | null {
  const tok = (s: string) => "/" + s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "/").replace(/^\/+|\/+$/g, "") + "/";
  const name = tok(filename.replace(/\.[a-z0-9]+$/i, "").replace(/7\s*[\/\-_ ]\s*12/g, " "));
  const hits = ps.filter((p) => {
    const k = tok(p.surveyNo);
    return k.length > 2 && name.includes(k);
  });
  return hits.length === 1 ? hits[0].id : null;
}

/** A document arriving that an open chaser was waiting for marks the chaser received. */
async function closeChasers(tx: Tx, dealId: string, added: { type: DocType }[]) {
  const types = new Set(added.map((a) => a.type));
  if (!types.size) return;
  const open = await tx.select().from(chasers).where(and(eq(chasers.dealId, dealId), eq(chasers.status, "requested")));
  for (const c of open)
    if (types.has(c.docType as DocType) && !c.surveyNo) await tx.update(chasers).set({ status: "received", updatedAt: new Date() }).where(eq(chasers.id, c.id));
}

export const docUpdate = z.object({
  type: z.enum(DOC_TYPES).optional(),
  parcelId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable().optional()),
  dealId: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()),
  language: z.preprocess((v) => (v === "" ? null : v), z.string().max(10).nullable().optional()),
  summary: z.preprocess((v) => (v === "" ? null : v), z.string().max(20000).nullable().optional()),
  extracted: z.record(z.string(), z.unknown()).nullable().optional(),
  confirmed: z.coerce.boolean().optional(),
  intakeNote: z.string().max(2000).optional(),
});

export async function updateDocument(actor: Actor, id: string, raw: unknown) {
  const r = docUpdate.safeParse(raw);
  if (!r.success) throw new ValidationError(r.error.issues[0].message);
  const i = r.data;
  await withContext(ctxOf(actor), async (tx) => {
    const [cur] = await tx.select().from(documents).where(eq(documents.id, id));
    if (!cur) throw new NotFoundError();
    const dealId = i.dealId ?? cur.dealId;
    await tx
      .update(documents)
      .set({
        ...(i.type ? { type: i.type } : {}),
        ...(i.parcelId !== undefined ? { parcelId: i.parcelId } : {}),
        ...(i.dealId ? { dealId: i.dealId, intakeStatus: "matched" as const } : {}),
        ...(i.language !== undefined ? { language: i.language } : {}),
        ...(i.summary !== undefined ? { summary: i.summary } : {}),
        ...(i.extracted !== undefined ? { extracted: i.extracted } : {}),
        ...(i.confirmed !== undefined ? { confirmed: i.confirmed } : {}),
        ...(i.intakeNote !== undefined ? { intakeNote: i.intakeNote } : {}),
      })
      .where(eq(documents.id, id));
    await logActivity(tx, actor, "document.updated", "document", id, { dealId, fields: Object.keys(i) });
    if (cur.dealId) await recompute(tx, cur.dealId);
    if (i.dealId && i.dealId !== cur.dealId) await recompute(tx, i.dealId);
  });
}

export async function ignoreIntake(actor: Actor, id: string) {
  await withContext(ctxOf(actor), async (tx) => {
    await tx.update(documents).set({ intakeStatus: "ignored" }).where(and(eq(documents.id, id), isNull(documents.dealId)));
    await logActivity(tx, actor, "document.ignored", "document", id);
  });
}

export async function deleteDocument(actor: Actor, id: string) {
  const key = await withContext(ctxOf(actor), async (tx) => {
    const [cur] = await tx.select().from(documents).where(eq(documents.id, id));
    if (!cur) throw new NotFoundError();
    await tx.delete(documents).where(eq(documents.id, id));
    await logActivity(tx, actor, "document.deleted", "document", id, { dealId: cur.dealId, filename: cur.filename });
    if (cur.dealId) await recompute(tx, cur.dealId);
    return cur.storageKey;
  });
  await deleteObject(key).catch(() => undefined);
}

export async function readDocument(actor: Actor, id: string) {
  const d = await withContext(ctxOf(actor), async (tx) => (await tx.select().from(documents).where(eq(documents.id, id)))[0]);
  if (!d) throw new NotFoundError();
  return { doc: d, data: await getObject(d.storageKey) };
}

export async function intakeQueue(actor: Actor) {
  return withContext(ctxOf(actor), (tx) =>
    tx.select().from(documents).where(and(isNull(documents.dealId), eq(documents.intakeStatus, "new"))).orderBy(desc(documents.uploadedAt)),
  );
}
