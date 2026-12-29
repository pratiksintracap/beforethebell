import "server-only";
import { and, desc, eq, gte, inArray, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { audit, dealInterest, deskNotes, tasks } from "@/db/schema";
import { deskDeals, deskMembers } from "@/lib/desk";
import { dealKind, istDay, stageLabel } from "@/lib/stages";

type Row = Record<string, unknown>;
const cut = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : v ?? null);
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

// { action: "book_export", part: "deals" } — every deal on the desk, archived and closed ones included, with its stage,
//   priority and owner, every open task, tasks finished in the last 30 days, and every interest-list entry.
// { action: "book_export", part: "notes", ids: [1, 2, …] } — the latest notes and activity lines on those deals.
// Read-only, for the desk's own review papers.
export async function bookExport(b: Row): Promise<Row> {
  const db = await getDb();
  if (b.part === "notes") {
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 60);
    if (!ids.length) return { error: "Give deal ids." };
    const [notes, trail] = await Promise.all([
      db.select({ dealId: deskNotes.dealId, body: deskNotes.body, who: deskNotes.who, at: deskNotes.createdAt }).from(deskNotes).where(inArray(deskNotes.dealId, ids)).orderBy(desc(deskNotes.createdAt)),
      db.select({ dealId: audit.dealId, action: audit.action, who: audit.who, at: audit.at }).from(audit).where(and(inArray(audit.dealId, ids), gte(audit.at, new Date(Date.now() - 45 * 864e5)))).orderBy(desc(audit.at)),
    ]);
    return { deals: ids.map((id) => ({ id,
      notes: notes.filter((n) => n.dealId === id).slice(0, 6).map((n) => ({ on: day(n.at), who: n.who, body: n.body.slice(0, 1400) })),
      activity: trail.filter((a) => a.dealId === id).slice(0, 10).map((a) => ({ on: day(a.at), who: a.who, what: a.action.slice(0, 220) })) })) };
  }
  const [all, team] = await Promise.all([deskDeals(), deskMembers()]);
  const nameOf = (id: number | null) => team.find((u) => u.id === id)?.name ?? null;
  const since = new Date(Date.now() - 30 * 864e5);
  const [open, interest] = await Promise.all([
    db.select().from(tasks).where(or(eq(tasks.status, "open"), gte(tasks.doneAt, since))).orderBy(tasks.dueOn),
    db.select({ dealId: dealInterest.dealId, name: dealInterest.name, firm: dealInterest.firm, status: dealInterest.status, amountCr: dealInterest.amountCr, note: dealInterest.note, lastOn: dealInterest.lastOn }).from(dealInterest),
  ]);
  return { today: istDay(),
    deals: all.map((d) => ({ id: d.id, company: d.company, kind: dealKind(d), stage: d.pipelineStage, stageLabel: stageLabel(d.pipelineStage), stageAt: day(d.stageAt), updated: day(d.updatedAt),
      priority: d.priority, owner: nameOf(d.ownerId), phase: d.phase, published: d.published, sector: d.title, category: d.category, headline: cut(d.headline, 500),
      roundLabel: d.roundLabel, roundCr: d.roundCr, preMoney: d.preMoney, listing: d.listingLabel, debt: d.debtInfo ?? null, listed: d.listedInfo ?? null })),
    tasks: open.map((t) => ({ id: t.id, title: t.title, notes: cut(t.notes, 300), dueOn: t.dueOn, status: t.status, assignee: nameOf(t.assigneeId), dealId: t.dealId, doneOn: day(t.doneAt) })),
    interest: interest.map((i) => ({ ...i, note: cut(i.note, 300) })),
  };
}
