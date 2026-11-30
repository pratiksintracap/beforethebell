import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { withContext } from "@/lib/land/db";
import { brokers, chasers, checks, deals, documents, parcels } from "@/lib/land/schema";
import { ctxOf, NotFoundError, ValidationError, type Actor } from "./actors";
import { logActivity } from "./activity";
import { DOC_LABEL, DOC_TYPES, type DocType } from "./documents";

/*
 * Missing-document chasers. Drafted from the checklist gaps (and from documents a broker promised in a WhatsApp
 * chat, added by Claude). Drafts only: nothing is ever sent from Land Desk. Pratik copies the text into WhatsApp
 * or email.
 */

type Need = { docType: DocType; surveyNo: string | null; askFrom: string };

/** What the deal still needs, from its documents and checklist. */
export async function missingDocs(actor: Actor, dealId: string): Promise<Need[]> {
  return withContext(ctxOf(actor), async (tx) => {
    const ps = (await tx.select().from(parcels).where(eq(parcels.dealId, dealId))).filter((p) => p.aggStatus !== "dropped");
    const docs = await tx.select({ type: documents.type, parcelId: documents.parcelId }).from(documents).where(eq(documents.dealId, dealId));
    const cs = await tx.select().from(checks).where(eq(checks.dealId, dealId));
    const has = (t: DocType, pid?: string) => docs.some((d) => d.type === t && (!pid || d.parcelId === pid));
    const st = (k: string) => cs.find((c) => c.itemKey === k)?.status;
    const out: Need[] = [];
    for (const p of ps) {
      if (!has("seven_twelve", p.id)) out.push({ docType: "seven_twelve", surveyNo: p.surveyNo, askFrom: "broker" });
      if (!has("mutation_extract", p.id)) out.push({ docType: "mutation_extract", surveyNo: p.surveyNo, askFrom: "broker" });
      if (!["granted", "not_needed"].includes(p.naStatus) && p.naStatus !== "needed" && !has("na_order", p.id) && p.naStatus !== "unknown") out.push({ docType: "na_order", surveyNo: p.surveyNo, askFrom: "broker" });
    }
    if (!has("index_ii") && ps.length) out.push({ docType: "index_ii", surveyNo: null, askFrom: "broker" });
    if (!has("fmb_village_map") && st("b_fmb") !== "green") out.push({ docType: "fmb_village_map", surveyNo: null, askFrom: "broker" });
    if (!has("kml") && st("b_polygons") !== "green") out.push({ docType: "kml", surveyNo: null, askFrom: "broker" });
    if (!has("zone_certificate") && st("z_zone") !== "green") out.push({ docType: "zone_certificate", surveyNo: null, askFrom: "broker" });
    if (!has("cad_layout")) out.push({ docType: "cad_layout", surveyNo: null, askFrom: "surveyor" });
    if (!has("contour_survey")) out.push({ docType: "contour_survey", surveyNo: null, askFrom: "surveyor" });
    if (!has("search_report")) out.push({ docType: "search_report", surveyNo: null, askFrom: "counsel" });
    if (!has("title_opinion") && st("t_counsel") !== "green") out.push({ docType: "title_opinion", surveyNo: null, askFrom: "counsel" });
    return out;
  });
}

function draftFor(dealLabel: string, who: string, items: Need[], recipientName: string | null): string {
  const hi = recipientName ? `Hi ${recipientName.split(" ")[0]},` : "Hi,";
  const lines = items.map((n) => `• ${DOC_LABEL[n.docType]}${n.surveyNo ? ` — survey no. ${n.surveyNo}` : ""}`);
  if (who === "counsel")
    return `${hi}\n\nFor ${dealLabel}, could you please share:\n${lines.join("\n")}\n\nThe 7/12s and mutation extracts we have are in the shared folder. Thank you.\n\nPratik`;
  if (who === "surveyor")
    return `${hi}\n\nFor ${dealLabel}, please send:\n${lines.join("\n")}\n\nFor the layout, please send the DXF (or a PDF) along with the DWG. Thanks.\n\nPratik`;
  return `${hi}\n\nTo take ${dealLabel} forward we need these documents:\n${lines.join("\n")}\n\nWithout the full set we can't present the land to buyers. Please send them on this chat as clear scans or PDFs.\n\nThanks,\nPratik`;
}

/** Adds an open chaser for each missing document not already being chased, and refreshes the drafts. */
export async function refreshChasers(actor: Actor, dealId: string) {
  const needs = await missingDocs(actor, dealId);
  return withContext(ctxOf(actor), async (tx) => {
    const [d] = await tx.select({ name: deals.name, village: deals.village, brokerName: brokers.name }).from(deals).leftJoin(brokers, eq(brokers.id, deals.brokerId)).where(eq(deals.id, dealId));
    if (!d) throw new NotFoundError();
    const cur = await tx.select().from(chasers).where(eq(chasers.dealId, dealId));
    let added = 0;
    for (const n of needs) {
      const dupe = cur.find((c) => c.docType === n.docType && (c.surveyNo ?? null) === n.surveyNo && c.status !== "not_available");
      if (dupe) continue;
      await tx.insert(chasers).values({ dealId, docType: n.docType, surveyNo: n.surveyNo, askFrom: n.askFrom });
      added++;
    }
    // One combined draft per recipient, stored on each open line for that recipient.
    const open = await tx.select().from(chasers).where(and(eq(chasers.dealId, dealId), inArray(chasers.status, ["open", "requested"])));
    const label = d.village ? `the ${d.village} land` : d.name;
    for (const who of [...new Set(open.map((c) => c.askFrom ?? "broker"))]) {
      const mine = open.filter((c) => (c.askFrom ?? "broker") === who);
      const text = draftFor(label, who, mine.map((c) => ({ docType: c.docType as DocType, surveyNo: c.surveyNo, askFrom: who })), who === "broker" ? d.brokerName : null);
      await tx.update(chasers).set({ draft: text, updatedAt: new Date() }).where(inArray(chasers.id, mine.map((c) => c.id)));
    }
    await logActivity(tx, actor, "chasers.refreshed", "deal", dealId, { dealId, added });
    return { added, open: open.length };
  });
}

const chaserInput = z.object({
  docType: z.enum(DOC_TYPES),
  surveyNo: z.string().max(60).optional(),
  askFrom: z.string().max(60).optional(),
  promisedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** A document the broker promised (from a WhatsApp chat): tracked for his delivery record. */
export async function addPromised(actor: Actor, dealId: string, raw: unknown) {
  const r = chaserInput.safeParse(raw);
  if (!r.success) throw new ValidationError(r.error.issues[0].message);
  await withContext(ctxOf(actor), async (tx) => {
    await tx.insert(chasers).values({ dealId, docType: r.data.docType, surveyNo: r.data.surveyNo ?? null, askFrom: r.data.askFrom ?? "broker", promisedOn: r.data.promisedOn ?? null, status: "requested" });
    await logActivity(tx, actor, "chaser.promised", "deal", dealId, { dealId, docType: r.data.docType });
  });
}

export async function setChaserStatus(actor: Actor, id: string, status: string) {
  const s = z.enum(["open", "requested", "received", "not_available"]).safeParse(status);
  if (!s.success) throw new ValidationError("Unknown status");
  await withContext(ctxOf(actor), async (tx) => {
    const [c] = await tx.select().from(chasers).where(eq(chasers.id, id));
    if (!c) throw new NotFoundError();
    await tx.update(chasers).set({ status: s.data, updatedAt: new Date() }).where(eq(chasers.id, id));
    await logActivity(tx, actor, "chaser.status", "chaser", id, { dealId: c.dealId, to: s.data });
  });
}

export async function openChasers(actor: Actor) {
  return withContext(ctxOf(actor), (tx) =>
    tx
      .select({ c: chasers, dealName: deals.name })
      .from(chasers)
      .innerJoin(deals, eq(deals.id, chasers.dealId))
      .where(and(inArray(chasers.status, ["open", "requested"]), eq(deals.archived, false), ne(deals.stage, "dropped")))
      .orderBy(desc(chasers.updatedAt)),
  );
}
