import "server-only";
import { createHmac } from "node:crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { emailLog, events, leads, offices, users } from "@/db/schema";
import { esc, sendRaw } from "@/lib/email";
import { notifyDesk } from "@/lib/notify";

// A one-off emailer from the desk (desk@beforethebell.in) to a list the desk has approved, sent through the site's
// own mailer so that deliveries, opens and clicks are recorded, and each link carries the campaign and an opaque
// code for the office it went to. The list itself is never in the code: it arrives with the request.

const CAMPAIGN = /^[a-z0-9][a-z0-9-]{2,40}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Never mailed, whatever list is handed in (standing instructions from the desk).
const NEVER = /chandrakant|soni@|@alteria|@equentis|pesb|puneestock/i;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The code a recipient's links carry (utm_content): opaque, and the same every time for one campaign and address. */
export function linkCode(campaign: string, email: string) {
  const key = process.env.SESSION_SECRET || process.env.DATABASE_URL || "pehla-round-local-dev";
  return "r" + createHmac("sha256", key).update(`emailer|${campaign}|${email.toLowerCase()}`).digest("hex").slice(0, 9);
}

/** The email for one recipient: their greeting in place of {{GREETING}}, and their code on every tagged link. */
export function personalise(html: string, campaign: string, email: string, greeting: string) {
  return html.replace(/\{\{GREETING\}\}/g, esc(greeting || "Hello,")).split(`utm_campaign=${campaign}`).join(`utm_campaign=${campaign}&utm_content=${linkCode(campaign, email)}`);
}

export type Recipient = { email: string; greeting?: string };

/** Sends the emailer to each address once. An address already sent this campaign is skipped, so a batch can be retried. */
export async function sendEmailer(o: { campaign: string; subject: string; html: string; recipients: Recipient[] }) {
  if (!CAMPAIGN.test(o.campaign)) return { error: "campaign must be lower-case letters, digits and dashes" };
  if (!o.subject || o.html.length < 200 || !o.html.includes("{{GREETING}}")) return { error: "subject and html (with {{GREETING}}) are needed" };
  const db = await getDb();
  const done = new Set((await db.select({ to: emailLog.to }).from(emailLog).where(and(eq(emailLog.kind, "emailer"), eq(emailLog.step, o.campaign)))).map((r) => r.to.toLowerCase()));
  const sent: string[] = [], skipped: string[] = [], refused: string[] = [], failed: string[] = [];
  for (const r of o.recipients.slice(0, 40)) {
    const email = String(r.email ?? "").trim().toLowerCase();
    if (!EMAIL.test(email) || NEVER.test(email)) { refused.push(email); continue; }
    if (done.has(email)) { skipped.push(email); continue; }
    if (sent.length + failed.length > 0) await pause(550); // Resend takes about two requests a second
    const n = await sendRaw([email], o.subject, personalise(o.html, o.campaign, email, String(r.greeting ?? "")), [], undefined, { kind: "emailer", step: o.campaign });
    if (n) { sent.push(email); done.add(email); } else failed.push(email);
  }
  return { ok: true, campaign: o.campaign, sent: sent.length, skipped: skipped.length, refused, failed, total: done.size };
}

const RANK: Record<string, number> = { bounced: -1, complained: -1, suppressed: -1, sent: 0, delivery_delayed: 0, delivered: 1, opened: 2, clicked: 3 };

/** Records what the mail service's own dashboard shows for each address of an emailer, for when the site's key may
 *  send but not read reports. Only known states are taken, and an address is never moved back from a later state
 *  (clicked) to an earlier one (delivered). */
export async function markEmailer(campaign: string, list: { email?: string; event?: string }[]) {
  const db = await getDb();
  const rows = await db.select().from(emailLog).where(and(eq(emailLog.kind, "emailer"), eq(emailLog.step, campaign)));
  const byTo = new Map(rows.map((r) => [r.to.toLowerCase(), r]));
  let set = 0; const unknown: string[] = [];
  for (const e of list.slice(0, 600)) {
    const email = String(e.email ?? "").trim().toLowerCase(), event = String(e.event ?? "").trim().toLowerCase();
    const r = byTo.get(email);
    if (!r || !(event in RANK)) { unknown.push(email); continue; }
    const was = RANK[r.lastEvent || "sent"] ?? 0, now = RANK[event];
    if (r.lastEvent === event || (was > 0 && now >= 0 && now < was)) continue;
    await db.update(emailLog).set({ lastEvent: event, lastEventAt: new Date(), checkedAt: new Date() }).where(eq(emailLog.id, r.id));
    set++;
  }
  return { ok: true, campaign, set, unknown };
}

/** What happened to one emailer: delivery, opens and clicks as Resend reports them, the visits its links brought
 *  (counted only once a person scrolls, taps or types, so mail scanners are left out), and the registrations and
 *  enquiries that followed. `refresh` asks Resend again for up to 45 emails that have no final state yet. */
export async function emailerStats(campaign: string, refresh = false) {
  const db = await getDb();
  const key = process.env.RESEND_API_KEY;
  const where = and(eq(emailLog.kind, "emailer"), eq(emailLog.step, campaign));
  let rows = await db.select().from(emailLog).where(where).orderBy(emailLog.id);
  let checked = 0;
  // What the mail service answered, by HTTP status, so a key that may send but not read is seen at once.
  const answers: Record<string, number> = {}; let said = "";
  if (refresh && key) {
    const due = rows.filter((r) => r.resendId && !["clicked", "bounced", "complained"].includes(r.lastEvent ?? ""))
      .sort((a, b) => +(a.checkedAt ?? 0) - +(b.checkedAt ?? 0)).slice(0, 45);
    for (const r of due) {
      try {
        const res = await fetch(`https://api.resend.com/emails/${r.resendId}`, { headers: { authorization: `Bearer ${key}` } });
        answers[res.status] = (answers[res.status] ?? 0) + 1;
        const j = await res.json().catch(() => ({})) as { last_event?: string; message?: string };
        if (!res.ok && !said) said = String(j.message ?? "").slice(0, 160);
        await db.update(emailLog).set({ checkedAt: new Date(), ...(res.ok && typeof j.last_event === "string" ? { lastEvent: j.last_event, lastEventAt: new Date() } : {}) }).where(eq(emailLog.id, r.id));
        checked++;
      } catch { /* next time */ }
      await pause(520);
    }
    rows = await db.select().from(emailLog).where(where).orderBy(emailLog.id);
  }
  const [visits, regs, asks, os, us] = await Promise.all([
    db.select({ meta: events.meta, at: events.at }).from(events).where(and(eq(events.kind, "campaign_visit"), sql`${events.meta}->>'c' = ${campaign}`)).orderBy(desc(events.at)).limit(3000),
    db.select({ officeId: events.officeId, source: events.source, at: events.at }).from(events).where(and(eq(events.kind, "register_completed"), sql`${events.source}->>'c' = ${campaign}`)),
    db.select({ name: leads.name, company: leads.company, data: leads.data, at: leads.createdAt }).from(leads).where(sql`${leads.data}->>'campaign' = ${campaign}`).orderBy(desc(leads.createdAt)),
    db.select({ id: offices.id, name: offices.name, contactEmail: offices.contactEmail }).from(offices),
    db.select({ email: users.email, officeId: users.officeId }).from(users),
  ]);
  const officeName = new Map(os.map((o) => [o.id, o.name]));
  const firmByEmail = new Map<string, string>();
  for (const o of os) if (o.contactEmail) firmByEmail.set(o.contactEmail.toLowerCase(), o.name);
  for (const u of us) if (u.email && u.officeId && officeName.has(u.officeId)) firmByEmail.set(u.email.toLowerCase(), officeName.get(u.officeId)!);
  const byCode = new Map<string, { visits: number; pages: Map<string, number>; last: Date }>();
  const pages = new Map<string, number>();
  let landings = 0;
  for (const v of visits) {
    const t = String(v.meta?.t ?? ""), p = String(v.meta?.p ?? "/");
    pages.set(p, (pages.get(p) ?? 0) + 1);
    if (v.meta?.first) landings++;
    const c = byCode.get(t) ?? { visits: 0, pages: new Map<string, number>(), last: v.at };
    c.visits++; c.pages.set(p, (c.pages.get(p) ?? 0) + 1); if (v.at > c.last) c.last = v.at;
    byCode.set(t, c);
  }
  const tally = { sent: rows.length, delivered: 0, opened: 0, clicked: 0, bounced: 0 };
  const people = rows.map((r) => {
    const rank = RANK[r.lastEvent || "sent"] ?? 0;
    if (rank < 0) tally.bounced++; if (rank >= 1) tally.delivered++; if (rank >= 2) tally.opened++; if (rank >= 3) tally.clicked++;
    const v = byCode.get(linkCode(campaign, r.to));
    return { to: r.to, firm: firmByEmail.get(r.to.toLowerCase()) ?? "", status: r.lastEvent ?? "sent", sentAt: r.sentAt, visits: v?.visits ?? 0,
      pages: v ? [...v.pages.entries()].sort((a, b) => b[1] - a[1]).map(([p, n]) => (n > 1 ? `${p} ×${n}` : p)) : [], lastVisit: v?.last ?? null };
  });
  const known = new Set(rows.map((r) => linkCode(campaign, r.to)));
  return {
    campaign, ...tally, checked, answers, said, subject: rows[0]?.subject ?? "", firstSent: rows[0]?.sentAt ?? null,
    pageViews: visits.length, landings, visitors: [...byCode.keys()].filter((t) => known.has(t)).length,
    forwarded: [...byCode.entries()].filter(([t]) => !known.has(t)).reduce((n, [, c]) => n + c.visits, 0),
    topPages: [...pages.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([p, n]) => ({ p, n })),
    registrations: regs.map((r) => ({ office: r.officeId ? officeName.get(r.officeId) ?? "" : "", at: r.at })),
    enquiries: asks.map((l) => ({ name: l.name, company: l.company, side: l.data?.side ?? "", at: l.at })),
    people,
  };
}

/** A page path in words the desk can read at a glance. */
export function pageInWords(p: string) {
  const name = (slug: string) => slug.replace(/-unlisted-shares$/, "").split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  if (p === "/" || p === "") return "the home page";
  if (p === "/secondaries") return "the Unlisted shares list";
  if (p.startsWith("/secondaries/")) return `${name(p.slice(13))} (unlisted shares)`;
  if (p === "/deals") return "the Primary rounds page";
  if (p.startsWith("/deals/")) return `a primary round (${name(p.slice(7))})`;
  if (p === "/register") return "the Register page";
  if (p.startsWith("/articles")) return p === "/articles" ? "Articles" : "an article";
  return p;
}

/** Tells the desk at once when an office that was sent an emailer comes to the site: who, and the page they opened.
 *  At most one alert per office in half an hour, so a visitor clicking around is one alert, not ten. A visit whose
 *  link code is not one the desk mailed (a forward, a test) is not alerted. Call it after the visit is recorded. */
export async function alertEmailerVisit(campaign: string, code: string, path: string) {
  if (!campaign || !code) return false;
  const db = await getDb();
  const rows = await db.select({ to: emailLog.to }).from(emailLog).where(and(eq(emailLog.kind, "emailer"), eq(emailLog.step, campaign)));
  const to = rows.find((r) => linkCode(campaign, r.to) === code)?.to;
  if (!to) return false;
  const recent = await db.select({ n: sql<number>`count(*)::int` }).from(events)
    .where(and(eq(events.kind, "campaign_visit"), sql`${events.meta}->>'c' = ${campaign}`, sql`${events.meta}->>'t' = ${code}`, gt(events.at, new Date(Date.now() - 30 * 60e3))));
  if ((recent[0]?.n ?? 0) > 1) return false;
  const [o] = await db.select({ name: offices.name }).from(offices).where(sql`lower(${offices.contactEmail}) = ${to.toLowerCase()}`).limit(1);
  const [u] = o ? [] : await db.select({ name: offices.name }).from(users).innerJoin(offices, eq(users.officeId, offices.id)).where(sql`lower(${users.email}) = ${to.toLowerCase()}`).limit(1);
  const who = o?.name ?? u?.name ?? to;
  await notifyDesk({ title: `${who} is on the site`, body: `${who} (${to}) came from the emailer and opened ${pageInWords(path)}.`, link: "/admin/emailer" });
  return true;
}

/** Every emailer campaign sent so far, newest first. */
export async function emailerCampaigns() {
  const db = await getDb();
  const rows = await db.select({ step: emailLog.step, n: sql<number>`count(*)::int`, first: sql<Date>`min(${emailLog.sentAt})` }).from(emailLog)
    .where(and(eq(emailLog.kind, "emailer"), gt(emailLog.sentAt, new Date(Date.now() - 365 * 864e5)))).groupBy(emailLog.step);
  return rows.filter((r) => r.step).sort((a, b) => +new Date(b.first) - +new Date(a.first)).map((r) => ({ campaign: r.step!, sent: r.n, first: new Date(r.first) }));
}
