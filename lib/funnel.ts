import "server-only";
import { and, gte, inArray, ne } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { dealInterest, deals, outreach } from "@/db/schema";

// The selling funnel for each deal, from the desk's interest list: to pitch → pitched → engaged (replied with interest) →
// call held → soft commit → committed, with passes on the side and what moved in the last seven days. The hint says
// where a deal is stuck: few replies means the price or story; replies that never reach a call means our follow-up.
export type FunnelRow = {
  id: number; company: string; roundCr: number | null;
  target: number; pitched: number; engaged: number; call: number; soft: number; committed: number; passed: number;
  softCr: number; committedCr: number; weekPitched: number; weekMoved: number; hint: string | null;
};

const ENGAGED = ["interested", "meeting", "soft", "committed"], CALL = ["meeting", "soft", "committed"], SOFT = ["soft", "committed"];

export async function funnel(limit = 12): Promise<FunnelRow[]> {
  const db = await getDb();
  const rows = await db.select({ dealId: dealInterest.dealId, status: dealInterest.status, amt: dealInterest.amountCr, updatedAt: dealInterest.updatedAt, createdAt: dealInterest.createdAt })
    .from(dealInterest);
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.dealId))];
  const week = new Date(Date.now() - 7 * 864e5);
  const [ds, sent] = await Promise.all([
    db.select({ id: deals.id, company: deals.company, roundCr: deals.roundCr, stage: deals.pipelineStage }).from(deals).where(and(inArray(deals.id, ids), ne(deals.pipelineStage, "archived"))),
    db.select({ dealId: outreach.dealId }).from(outreach).where(and(inArray(outreach.dealId, ids), gte(outreach.sentAt, week))),
  ]);
  const out: FunnelRow[] = ds.map((d) => {
    const l = rows.filter((r) => r.dealId === d.id);
    const c = (set: string[]) => l.filter((r) => set.includes(r.status)).length;
    const sum = (set: string[]) => l.filter((r) => set.includes(r.status)).reduce((a, r) => a + (r.amt ?? 0), 0);
    const pitched = l.filter((r) => r.status !== "target").length, engaged = c(ENGAGED), call = c(CALL), passed = c(["passed"]);
    const weekPitched = sent.filter((x) => x.dealId === d.id).length + l.filter((r) => r.status === "pitched" && r.createdAt >= week).length;
    const weekMoved = l.filter((r) => ENGAGED.includes(r.status) && r.updatedAt >= week).length;
    const hint = pitched >= 8 && engaged / pitched < 0.12 ? "Few replies: look at price or story"
      : engaged >= 3 && call === 0 ? "Interest but no calls: follow up"
      : c(["target"]) >= 5 && pitched < 3 ? "Investors listed but not pitched" : null;
    return { id: d.id, company: d.company, roundCr: d.roundCr, target: c(["target"]), pitched, engaged, call, soft: c(SOFT), committed: c(["committed"]), passed,
      softCr: +sum(SOFT).toFixed(2), committedCr: +sum(["committed"]).toFixed(2), weekPitched, weekMoved, hint };
  });
  return out.filter((r) => r.pitched + r.target > 0)
    .sort((a, b) => (b.weekPitched + b.weekMoved * 3) - (a.weekPitched + a.weekMoved * 3) || b.engaged - a.engaged || b.pitched - a.pitched).slice(0, limit);
}
