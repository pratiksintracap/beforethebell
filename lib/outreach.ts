import "server-only";
import { and, asc, eq, inArray, lte } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { dealInterest, dealResearch, deals, offices, outreach, users } from "@/db/schema";
import { dealBrief, type CompetitiveReport, type InvestorsReport, type Job } from "@/lib/research";
import { inSendingHours, nextWorkingDay } from "@/lib/prospects";
import { emailReady, esc, sendRaw } from "@/lib/email";
import { istDay } from "@/lib/stages";
import { DESK_EMAIL, SITE_URL } from "@/lib/site";
import { log } from "@/lib/auth";

// Investor outreach on one deal. The assistant drafts three emails for every investor at "To pitch": a first email that
// says why this investor (the comparable deal the research found), and two short follow-ups. A person on the desk reads
// and approves each one; nothing is sent otherwise. Approved in sending hours it goes at once, otherwise at 9 AM. The
// follow-ups become drafts 3 and 7 working days after the first email, and are dropped once the investor's status on
// the deal moves past Pitched (they replied, met, or passed). Replies go to the person who approved the email.

type DealRow = typeof deals.$inferSelect;
export type OutreachRow = typeof outreach.$inferSelect;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STILL_WAITING = ["target", "pitched"];
const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const plain = (v: unknown, n: number) => str(v, n).replace(/<[^>]*>/g, "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n")
  .replace(/\n*(regards|best regards|warm regards|sincerely|thanks and regards|best),?\s*\n[\s\S]*$/i, "").trim();

const SYSTEM = `You write investor outreach emails for Before the Bell, the pre-IPO deal desk of SintraCap Advisors LLP, Mumbai.
For each investor, write three plain-text emails: a first email and two follow-ups that will go in the same thread if they do not reply.
First email (90-150 words): open with why this investor specifically (the comparable deal or focus given), then the company in two or three sentences with the two or three numbers that matter, the round in one line, and one clear ask: a 20-minute call, or the data room under NDA. Subject line: specific and plain, under 70 characters, no hype.
Follow-up 1 (40-80 words): one new fact or angle not in the first email, and the same ask.
Follow-up 2 (30-60 words): a short last note; say we will not write again on this deal unless they want to look.
Rules: Indian business English, warm and direct. No "I hope this finds you well", no exclamation marks, no superlatives, no promises of returns. Use only facts in the deal data. Never mention fees, commissions, minimum tickets, or who brought us the deal or who is selling (never name a selling fund). If the profits are unaudited say "provisional". No links, no sign-off (it is added when sent), no placeholders like [Name]: if no person's name is known, open with "Dear <firm> team,".
Return ONLY one JSON object: { "emails": { "i": number (the investor's "i" exactly as given), "subject": string, "first": string, "follow1": string, "follow2": string }[] }`;

/** Investors at "To pitch" on the deal who have no emails yet (at most 25). */
async function toWrite(d: DealRow) {
  const db = await getDb();
  const targets = await db.select().from(dealInterest).where(and(eq(dealInterest.dealId, d.id), eq(dealInterest.status, "target")));
  const have = targets.length ? new Set((await db.select({ id: outreach.interestId }).from(outreach).where(inArray(outreach.interestId, targets.map((t) => t.id)))).map((x) => x.id)) : new Set<number>();
  const todo = targets.filter((t) => !have.has(t.id)).slice(0, 25);
  const officeIds = todo.map((t) => t.officeId).filter((x): x is number => !!x);
  const offs = officeIds.length ? await db.select({ id: offices.id, email: offices.contactEmail, contact: offices.contactName, type: offices.investorType, city: offices.city, notes: offices.notes }).from(offices).where(inArray(offices.id, officeIds)) : [];
  return { todo, off: new Map(offs.map((o) => [o.id, o])) };
}

/** The research assistant's instructions for drafting emails to every investor at "To pitch" who has none yet. */
export async function outreachJob(d: DealRow): Promise<Job | { skip: string }> {
  const db = await getDb();
  const { todo, off } = await toWrite(d);
  if (!todo.length) return { skip: "Every investor at To pitch already has emails." };
  const runs = await db.select({ kind: dealResearch.kind, data: dealResearch.data }).from(dealResearch).where(and(eq(dealResearch.dealId, d.id), eq(dealResearch.status, "done")));
  const inv = runs.filter((r) => r.kind === "investors").at(-1)?.data as InvestorsReport | undefined;
  const comp = runs.filter((r) => r.kind === "competitive").at(-1)?.data as CompetitiveReport | undefined;
  const found = new Map((inv?.investors ?? []).map((p) => [p.name.toLowerCase(), p]));
  const people = todo.map((t) => {
    const o = t.officeId ? off.get(t.officeId) : undefined, p = found.get(t.name.toLowerCase());
    return { i: t.id, firm: t.name, person: o?.contact || null, type: p?.type || o?.type || null, city: p?.city || o?.city || null,
      whyThem: p?.why || t.note || null, comparableDeal: p?.evidence || null, ticket: p?.ticket || null };
  });
  const brief = await dealBrief(d);
  return { system: SYSTEM, maxSearches: 0, prompt: `The deal:\n${JSON.stringify(brief)}\n\n${comp ? `Pitch angles the desk can use:\n${comp.angles.join("\n")}\n\n` : ""}The investors (use each one's "i" as given):\n${JSON.stringify(people)}\n\nWrite the emails now. Output the JSON object only.` };
}

/** Stores the assistant's emails as drafts (first email) and planned follow-ups. Returns how many investors were drafted. */
export async function applyOutreach(d: DealRow, out: Record<string, unknown>) {
  const db = await getDb();
  const { todo, off } = await toWrite(d);
  const byId = new Map(todo.map((t) => [t.id, t]));
  const emails = (Array.isArray(out.emails) ? out.emails : []) as Record<string, unknown>[];
  let drafted = 0;
  for (const e of emails) {
    const t = byId.get(Number(e.i));
    if (!t) continue;
    byId.delete(t.id);
    const subject = str(e.subject, 140), first = plain(e.first, 3000), f1 = plain(e.follow1, 2000), f2 = plain(e.follow2, 2000);
    if (!subject || !first) continue;
    const o = t.officeId ? off.get(t.officeId) : undefined;
    const email = o?.email && EMAIL.test(o.email) ? o.email : t.contact && EMAIL.test(t.contact.trim()) ? t.contact.trim().toLowerCase() : null;
    const base = { dealId: d.id, interestId: t.id, officeId: t.officeId, toName: o?.contact ? `${o.contact} (${t.name})` : t.name, toEmail: email };
    await db.insert(outreach).values([
      { ...base, step: 1, subject, body: first, status: "draft" },
      ...(f1 ? [{ ...base, step: 2, subject: `Re: ${subject}`, body: f1, status: "planned" }] : []),
      ...(f2 ? [{ ...base, step: 3, subject: `Re: ${subject}`, body: f2, status: "planned" }] : []),
    ]).onConflictDoNothing();
    drafted++;
  }
  return { drafted, note: drafted < todo.length ? `${todo.length - drafted} could not be drafted; run it again for them.` : "" };
}

/** The email as sent: plain paragraphs, the approver's sign-off, the desk's links as proper links. No tracking. */
export function outreachHtml(body: string, signer: { name: string; title?: string | null; email: string }) {
  const paras = body.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).map((x) => `<p style="margin:0 0 14px">${esc(x).replace(/\n/g, "<br>")}</p>`).join("");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14.5px;line-height:1.55;color:#1c2333">${paras}
<p style="margin:18px 0 0">Regards,<br><b>${esc(signer.name)}</b>${signer.title ? `<br>${esc(signer.title)}` : ""}<br>Before the Bell · SintraCap Advisors LLP, Mumbai<br>
<a href="${SITE_URL}">${SITE_URL.replace(/^https?:\/\//, "")}</a> · <a href="mailto:${esc(signer.email)}">${esc(signer.email)}</a></p>
<p style="margin:16px 0 0;font-size:12px;color:#6b7590">Confidential and meant only for you. Not an offer to the public. If this is not relevant, reply to say so and we will not write again.</p></div>`;
}

async function signerFor(row: OutreachRow) {
  const db = await getDb();
  const [u] = row.approverId ? await db.select({ name: users.name, email: users.email, title: users.officeRole }).from(users).where(eq(users.id, row.approverId)) : [];
  return u?.email ? { name: u.name, title: u.title, email: u.email } : { name: "The desk", title: null, email: DESK_EMAIL };
}

/** Sends one approved email if the investor is still waiting. Returns true when it went. */
async function sendOne(row: OutreachRow) {
  const db = await getDb();
  const [i] = await db.select().from(dealInterest).where(eq(dealInterest.id, row.interestId));
  if (!i) { await db.update(outreach).set({ status: "skipped", skipReason: "investor removed from the deal", updatedAt: new Date() }).where(eq(outreach.id, row.id)); return false; }
  if (row.step > 1 && !STILL_WAITING.includes(i.status)) { await skipRest(row.interestId, "they replied or moved on"); return false; }
  if (!row.toEmail || !EMAIL.test(row.toEmail)) return false;
  const signer = await signerFor(row);
  const n = await sendRaw([row.toEmail], row.subject, outreachHtml(row.body, signer), [], signer.email, { kind: "investor-outreach", step: `step ${row.step}`, officeId: row.officeId ?? undefined });
  if (!n) return false;
  const today = istDay();
  await db.update(outreach).set({ status: "sent", sentAt: new Date(), updatedAt: new Date() }).where(eq(outreach.id, row.id));
  if (row.step === 1) {
    await db.update(outreach).set({ dueOn: nextWorkingDay(today, 3), updatedAt: new Date() }).where(and(eq(outreach.interestId, row.interestId), eq(outreach.step, 2), eq(outreach.status, "planned")));
    await db.update(outreach).set({ dueOn: nextWorkingDay(today, 7), updatedAt: new Date() }).where(and(eq(outreach.interestId, row.interestId), eq(outreach.step, 3), eq(outreach.status, "planned")));
  }
  await db.update(dealInterest).set({ status: i.status === "target" ? "pitched" : i.status, channel: "email", lastOn: today, contact: i.contact || row.toEmail, updatedAt: new Date() }).where(eq(dealInterest.id, i.id));
  return true;
}

export async function skipRest(interestId: number, reason: string) {
  const db = await getDb();
  await db.update(outreach).set({ status: "skipped", skipReason: reason, updatedAt: new Date() })
    .where(and(eq(outreach.interestId, interestId), inArray(outreach.status, ["planned", "draft", "approved"])));
}

/** A person approves one email (after any edits). Sends now in sending hours, otherwise it waits for 9 AM. */
export async function approveOutreach(id: number, me: { id: number; name: string; officeId: number | null }, edit?: { subject?: string; body?: string; toEmail?: string }) {
  if (!emailReady()) return { error: "Sending is not set up on this site." };
  const db = await getDb();
  const [row] = await db.select().from(outreach).where(eq(outreach.id, id));
  if (!row || row.status !== "draft") return { error: "That email is not waiting for approval." };
  const toEmail = (edit?.toEmail ?? row.toEmail ?? "").trim().toLowerCase();
  if (!EMAIL.test(toEmail)) return { error: `Add an email address for ${row.toName} first.` };
  const subject = edit?.subject?.trim() || row.subject, body = plain(edit?.body ?? row.body, 3000) || row.body;
  await db.update(outreach).set({ status: "approved", subject, body, toEmail, approvedBy: me.name, approverId: me.id, updatedAt: new Date() }).where(eq(outreach.id, id));
  // The address is kept for this investor's later emails, and on their CRM record when it had none.
  await db.update(outreach).set({ toEmail }).where(and(eq(outreach.interestId, row.interestId), inArray(outreach.status, ["planned", "draft"])));
  if (row.officeId) {
    const [o] = await db.select({ email: offices.contactEmail }).from(offices).where(eq(offices.id, row.officeId));
    if (o && !o.email) await db.update(offices).set({ contactEmail: toEmail }).where(eq(offices.id, row.officeId));
  }
  await log(me, `Outreach approved · ${row.toName} (email ${row.step} of 3)`, row.dealId, { entity: "deal", entityId: row.dealId });
  if (!inSendingHours()) return { sent: false, name: row.toName };
  const ok = await sendOne({ ...row, status: "approved", subject, body, toEmail, approverId: me.id });
  return ok ? { sent: true, name: row.toName } : { error: "Approved, but it could not be sent just now; it will be tried again at 9 AM." };
}

export async function saveOutreach(id: number, edit: { subject: string; body: string; toEmail: string }) {
  const db = await getDb();
  const [row] = await db.select().from(outreach).where(eq(outreach.id, id));
  if (!row || !["draft", "planned"].includes(row.status)) return { error: "That email can no longer be edited." };
  const toEmail = edit.toEmail.trim().toLowerCase();
  if (toEmail && !EMAIL.test(toEmail)) return { error: "That email address does not look right." };
  await db.update(outreach).set({ subject: edit.subject.trim().slice(0, 140) || row.subject, body: plain(edit.body, 3000) || row.body, toEmail: toEmail || null, updatedAt: new Date() }).where(eq(outreach.id, id));
  if (toEmail) await db.update(outreach).set({ toEmail }).where(and(eq(outreach.interestId, row.interestId), inArray(outreach.status, ["planned", "draft"])));
  return { ok: true, name: row.toName };
}

/** The 9 AM run: follow-ups that fall due become drafts (or are dropped if the investor replied), then approved emails go. */
export async function runOutreach(now = new Date()) {
  const db = await getDb();
  const today = istDay(now);
  const due = await db.select().from(outreach).where(and(eq(outreach.status, "planned"), lte(outreach.dueOn, today)));
  let drafted = 0, dropped = 0, sent = 0;
  if (due.length) {
    const st = new Map((await db.select({ id: dealInterest.id, status: dealInterest.status }).from(dealInterest).where(inArray(dealInterest.id, [...new Set(due.map((r) => r.interestId))]))).map((x) => [x.id, x.status]));
    for (const r of due) {
      if (!STILL_WAITING.includes(st.get(r.interestId) ?? "")) { await skipRest(r.interestId, "they replied or moved on"); dropped++; continue; }
      await db.update(outreach).set({ status: "draft", updatedAt: now }).where(eq(outreach.id, r.id)); drafted++;
    }
  }
  if (emailReady() && inSendingHours(now)) {
    const ready = await db.select().from(outreach).where(eq(outreach.status, "approved")).orderBy(asc(outreach.updatedAt)).limit(40);
    for (const r of ready) if (await sendOne(r)) sent++;
  }
  return { drafted, dropped, sent };
}

export async function outreachFor(dealId: number) {
  const db = await getDb();
  return db.select().from(outreach).where(eq(outreach.dealId, dealId)).orderBy(asc(outreach.interestId), asc(outreach.step));
}

/** Drafts waiting for a person, across deals, for the dashboard's waiting list. */
export async function outreachToApprove() {
  const db = await getDb();
  return db.select({ id: outreach.id, dealId: outreach.dealId, toName: outreach.toName, step: outreach.step, subject: outreach.subject, at: outreach.updatedAt, company: deals.company })
    .from(outreach).innerJoin(deals, eq(deals.id, outreach.dealId)).where(eq(outreach.status, "draft")).orderBy(asc(outreach.updatedAt));
}
