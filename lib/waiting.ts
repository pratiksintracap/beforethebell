import "server-only";
import { and, eq, inArray, isNull, lt } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { calls, dealInterest, deals, interests, offices, questions, tickets } from "@/db/schema";
import { ticketNo } from "@/lib/tickets";
import { outreachToApprove } from "@/lib/outreach";

// Waiting on us: everything an investor (or a would-be investor) has asked the desk for that the desk has not answered yet,
// oldest first. The dashboard shows it so nothing an interested investor asked for sits for days.
export type Waiting = { kind: string; who: string; what: string; deal: string | null; since: Date; days: number; href: string };

const DAY = 864e5;
const FOLLOW_UP_DAYS = 4; // a warm investor not contacted for this many days needs a follow-up

export async function waitingOnUs(limit = 40): Promise<Waiting[]> {
  const db = await getDb();
  const [qs, cs, ints, tks, pend, warm, ob] = await Promise.all([
    db.select({ id: questions.id, q: questions.question, at: questions.askedAt, dealId: questions.dealId, officeId: questions.officeId }).from(questions).where(and(isNull(questions.answer), eq(questions.hidden, false))),
    db.select({ id: calls.id, at: calls.createdAt, dealId: calls.dealId, officeId: calls.officeId, slot: calls.slot }).from(calls).where(eq(calls.status, "Requested")),
    db.select({ id: interests.id, at: interests.createdAt, dealId: interests.dealId, officeId: interests.officeId, amt: interests.amountCr }).from(interests).where(eq(interests.status, "Indicated")),
    db.select({ id: tickets.id, at: tickets.updatedAt, dealId: tickets.dealId, officeId: tickets.officeId, subject: tickets.subject }).from(tickets).where(eq(tickets.status, "open")),
    db.select({ id: offices.id, name: offices.name, at: offices.createdAt }).from(offices).where(eq(offices.approval, "pending")),
    db.select().from(dealInterest).where(and(inArray(dealInterest.status, ["interested", "meeting", "soft"]), lt(dealInterest.lastOn, new Date(Date.now() + 5.5 * 36e5 - FOLLOW_UP_DAYS * DAY).toISOString().slice(0, 10)))),
    outreachToApprove(),
  ]);
  const dealIds = [...new Set([...qs, ...cs, ...ints, ...tks, ...warm].map((x) => x.dealId).filter((x): x is number => !!x))];
  const officeIds = [...new Set([...qs, ...cs, ...ints, ...tks].map((x) => x.officeId).filter((x): x is number => !!x))];
  const [dn, on] = await Promise.all([
    dealIds.length ? db.select({ id: deals.id, company: deals.company }).from(deals).where(inArray(deals.id, dealIds)) : [],
    officeIds.length ? db.select({ id: offices.id, name: offices.name }).from(offices).where(inArray(offices.id, officeIds)) : [],
  ]);
  const deal = new Map(dn.map((x) => [x.id, x.company])), office = new Map(on.map((x) => [x.id, x.name]));
  const now = Date.now();
  const days = (d: Date) => Math.max(0, Math.floor((now - +d) / DAY));
  const out: Waiting[] = [
    ...qs.map((x) => ({ kind: "Question", who: office.get(x.officeId ?? 0) ?? "An investor", what: x.q.slice(0, 140), deal: deal.get(x.dealId) ?? null, since: x.at, days: days(x.at), href: "/admin/activity#qs" })),
    ...cs.map((x) => ({ kind: "Call request", who: office.get(x.officeId ?? 0) ?? "An investor", what: x.slot ? `Asked for a call: ${x.slot}` : "Asked for a call with the company", deal: deal.get(x.dealId) ?? null, since: x.at, days: days(x.at), href: "/admin/activity#calls" })),
    ...ints.map((x) => ({ kind: "Allocation request", who: office.get(x.officeId) ?? "An investor", what: `Asked for ₹${+Number(x.amt).toFixed(2)} Cr`, deal: deal.get(x.dealId) ?? null, since: x.at, days: days(x.at), href: "/admin/activity" })),
    ...tks.map((x) => ({ kind: "Support ticket", who: office.get(x.officeId ?? 0) ?? "An investor", what: x.subject.slice(0, 140), deal: x.dealId ? deal.get(x.dealId) ?? null : null, since: x.at, days: days(x.at), href: `/admin/tickets/${ticketNo(x.id)}` })),
    ...pend.map((x) => ({ kind: "Approval", who: x.name, what: "Registered and waiting to be approved", deal: null, since: x.at, days: days(x.at), href: `/admin/offices?show=pending#o${x.id}` })),
    ...warm.map((x) => {
      const since = new Date(`${x.lastOn}T00:00:00+05:30`);
      return { kind: "Follow up", who: x.firm && x.firm.toLowerCase() !== x.name.toLowerCase() ? `${x.name} (${x.firm})` : x.name, what: `${x.status === "soft" ? "Soft commit" : x.status === "meeting" ? "Had a call" : "Interested"}, last contact ${x.lastOn}${x.note ? ` · ${x.note.slice(0, 90)}` : ""}`, deal: deal.get(x.dealId) ?? null, since, days: days(since), href: `/admin/deals/${x.dealId}#desk-interest` };
    }),
  ];
  out.push(...ob.map((x) => ({ kind: "Email to approve", who: x.toName, what: `${x.step === 1 ? "First email" : `Follow-up ${x.step - 1}`}: ${x.subject}`, deal: x.company, since: x.at, days: days(x.at), href: `/admin/deals/${x.dealId}#rs-outreach` })));
  return out.sort((a, b) => +a.since - +b.since).slice(0, limit);
}
