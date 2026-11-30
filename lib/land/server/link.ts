import "server-only";
import { eq } from "drizzle-orm";
import { deals as deskDeals } from "@/db/schema";
import { deals } from "@/lib/land/schema";
import type { Tx } from "@/lib/land/db";
import type { DealStage } from "@/lib/stages";

/*
 * Every land deal has one row in Before the Bell's deals table (land = true, land_deal_id = its id), so it sits on the
 * desk pipeline with an owner, tasks, notes and the day report like any other deal. The row is desk only: a database
 * check keeps it in preparation and lib/deal-guard.ts keeps it off every investor surface. Land Desk owns the detail
 * and the stage; this keeps the row in step whenever a land deal is created, renamed, moved or archived.
 */

export const LAND_TO_PIPELINE: Record<string, DealStage> = {
  sourcing_dd: "sourced",
  pre_lock: "diligence",
  aggregation: "diligence",
  token: "diligence",
  title_dd_zoning: "diligence",
  post_dd_investment: "interest",
  exit: "closed",
  dropped: "archived",
};

const EMPTY_ROOM = { lede: "", why: "", round: "", ticket: "", snapshot: [], risks: [], feed: [], multiples: [], terms: [], path: [], checks: [], mine: [],
  interest: { min: 0, max: 0, step: 0, def: 0, note: "" }, alerts: [], passReasons: [] };

export async function syncDeskDeal(tx: Tx, landDealId: string, opts: { ownerId?: number | null } = {}) {
  const [d] = await tx.select().from(deals).where(eq(deals.id, landDealId));
  if (!d) return;
  const stage: DealStage = d.archived ? "archived" : LAND_TO_PIPELINE[d.stage] ?? "sourced";
  const acres = d.targetAcres ? `${Number(d.targetAcres).toLocaleString("en-IN", { maximumFractionDigits: 2 })} ac` : null;
  const place = [d.village, d.taluka].filter(Boolean).join(", ");
  const headline = [d.summary?.trim(), [place, acres].filter(Boolean).join(" · ")].filter(Boolean)[0]?.slice(0, 600) ?? "";
  const fields = { company: d.name, title: d.corridor || "Land", category: "Land", headline, listingLabel: "Land" };
  const [row] = await tx.select({ id: deskDeals.id, pipelineStage: deskDeals.pipelineStage }).from(deskDeals).where(eq(deskDeals.landDealId, landDealId));
  if (row) {
    await tx.update(deskDeals).set({ ...fields, ...(row.pipelineStage !== stage ? { pipelineStage: stage, stageAt: new Date() } : {}), updatedAt: new Date() })
      .where(eq(deskDeals.id, row.id));
    return row.id;
  }
  // Land deals have no public page; the slug is meaningless on purpose.
  const [created] = await tx.insert(deskDeals).values({
    slug: `land-${landDealId}`, ...fields, phase: "preparing", land: true, landDealId, sort: 700,
    pipelineStage: stage, stageAt: d.stageChangedAt ?? new Date(), ownerId: opts.ownerId ?? null, room: EMPTY_ROOM,
  }).returning({ id: deskDeals.id });
  return created.id;
}

/** The desk pipeline row for a land deal (for links to tasks and notes), if it has one. */
export async function deskDealId(tx: Tx, landDealId: string) {
  const [row] = await tx.select({ id: deskDeals.id }).from(deskDeals).where(eq(deskDeals.landDealId, landDealId));
  return row?.id ?? null;
}
