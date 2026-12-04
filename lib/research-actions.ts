"use server";
// Desk actions on Research and diligence (components/DealResearch.tsx): save a section of the diligence checklist, and add
// a prospective investor the research found to the CRM and to the deal's interest list as "To pitch".
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { dealInterest, dealResearch, offices } from "@/db/schema";
import { requirePerm, log } from "@/lib/auth";
import { deskDeal } from "@/lib/desk";
import { istDay } from "@/lib/stages";
import { done, fail, deskBack, str } from "@/lib/form";
import { DD, isDdStatus, type DdSheet } from "@/lib/dd";
import type { InvestorsReport } from "@/lib/research";

export async function saveDdSection(f: FormData) {
  const me = await requirePerm("workflow");
  const dealId = Number(f.get("dealId")) || 0, sec = str(f, "section", 40);
  const back = deskBack(f, `/admin/deals/${dealId}#dd`);
  const section = DD.find((s) => s.id === sec);
  if (!section || !(await deskDeal(dealId))) return fail(back, "Deal or section not found.");
  const db = await getDb();
  const [row] = await db.select().from(dealResearch).where(and(eq(dealResearch.dealId, dealId), eq(dealResearch.kind, "dd"), eq(dealResearch.status, "sheet")));
  const sheet: DdSheet = (row?.data as DdSheet | undefined) ?? { items: {} };
  const changed: string[] = [];
  for (const i of section.items) {
    const st = f.get(`s_${i.key}`), note = str(f, `n_${i.key}`, 600);
    if (!isDdStatus(st)) continue;
    const prev = sheet.items[i.key];
    if (prev?.status === st && (prev?.note ?? "") === note) continue;
    sheet.items[i.key] = { status: st, note: note || undefined, by: me.name, at: istDay() };
    changed.push(i.label);
  }
  if (!changed.length) return done(back, "Nothing changed.");
  if (row) await db.update(dealResearch).set({ data: sheet as unknown as Record<string, unknown>, finishedAt: new Date(), who: me.name }).where(eq(dealResearch.id, row.id));
  else await db.insert(dealResearch).values({ dealId, kind: "dd", status: "sheet", data: sheet as unknown as Record<string, unknown>, userId: me.id, who: me.name, finishedAt: new Date() });
  await log(me, `Diligence · ${section.label}: ${changed.join(", ")} updated`, dealId, { entity: "deal", entityId: dealId });
  return done(back, `${section.label} saved.`);
}

/** Adds one investor from a research run to the CRM (a desk-added office, no email sent) and to this deal as "To pitch". */
export async function addProspect(f: FormData) {
  const me = await requirePerm("workflow");
  const dealId = Number(f.get("dealId")) || 0, runId = Number(f.get("runId")) || 0, idx = Number(f.get("i"));
  const back = deskBack(f, `/admin/deals/${dealId}#research`);
  const db = await getDb();
  const [run] = await db.select().from(dealResearch).where(and(eq(dealResearch.id, runId), eq(dealResearch.dealId, dealId), eq(dealResearch.kind, "investors")));
  const p = (run?.data as InvestorsReport | undefined)?.investors?.[idx];
  if (!p) return fail(back, "That suggestion is no longer there. Run the research again.");
  const t = p.type.toLowerCase();
  const investorType = /family/.test(t) ? "family_office" : /fund|aif|pms|lender/.test(t) ? "fund" : /wealth|platform|partner/.test(t) ? "broker" : "individual";
  let [o] = await db.select({ id: offices.id, name: offices.name }).from(offices).where(sql`lower(${offices.name}) = ${p.name.toLowerCase()}`);
  if (!o) {
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.contact ?? "") ? p.contact!.toLowerCase() : null;
    [o] = await db.insert(offices).values({
      name: p.name, investorType, origin: "desk", approval: "approved", approvedAt: new Date(), status: "registered",
      contactEmail: email, city: p.city || null, ticket: p.ticket || null, website: p.website || null,
      notes: [p.why, p.evidence ? `Comparable deal: ${p.evidence}` : "", p.contact && !email ? `Contact: ${p.contact}` : "", p.source ? `Source: ${p.source}` : ""].filter(Boolean).join("\n"),
      addedBy: me.name, addedById: me.id, source: { s: "desk", m: "found by deal research" },
    }).returning({ id: offices.id, name: offices.name });
    await log(me, `Desk added the investor ${p.name} from deal research (no email sent)`, dealId, { entity: "investor", entityId: o.id, officeId: o.id });
  }
  const [dup] = await db.select({ id: dealInterest.id }).from(dealInterest).where(and(eq(dealInterest.dealId, dealId), eq(dealInterest.officeId, o.id)));
  if (dup) return done(back, `${o.name} is already on this deal's interest list.`);
  const [row] = await db.insert(dealInterest).values({ dealId, officeId: o.id, name: o.name, status: "target", contact: p.contact || null,
    note: `Suggested by research: ${p.why}`.slice(0, 2000), lastOn: null, createdBy: me.name }).returning({ id: dealInterest.id });
  await log(me, `Desk interest · ${o.name}: To pitch (from research)`, dealId, { entity: "interest", entityId: row.id });
  return done(back, `${o.name} added to the CRM and to this deal as To pitch.`);
}

// ---------------------------------------------------------------- outreach (lib/outreach.ts)
export async function outreachAct(f: FormData) {
  const me = await requirePerm("workflow");
  const { approveOutreach, saveOutreach, skipRest } = await import("@/lib/outreach");
  const { outreach } = await import("@/db/schema");
  const id = Number(f.get("id")) || 0, dealId = Number(f.get("dealId")) || 0, act = str(f, "act", 20);
  const back = deskBack(f, `/admin/deals/${dealId}#rs-outreach`);
  const edit = { subject: str(f, "subject", 200), body: String(f.get("body") ?? "").slice(0, 4000), toEmail: str(f, "toEmail", 200) };
  if (act === "save") { const r = await saveOutreach(id, edit); return "error" in r ? fail(back, r.error!) : done(back, `Saved the email to ${r.name}.`); }
  if (act === "approve") {
    const saved = await saveOutreach(id, edit); if ("error" in saved) return fail(back, saved.error!);
    const r = await approveOutreach(id, me, edit);
    return "error" in r ? fail(back, r.error!) : done(back, r.sent ? `Sent to ${r.name}.` : `Approved. It goes to ${r.name} at 9 AM on the next working day.`);
  }
  if (act === "skip") {
    const db = await getDb();
    const [row] = await db.select().from(outreach).where(eq(outreach.id, id));
    if (!row) return fail(back, "That email is gone.");
    await skipRest(row.interestId, `stopped by ${me.name}`);
    await log(me, `Outreach stopped · ${row.toName}`, row.dealId, { entity: "deal", entityId: row.dealId });
    return done(back, `No more emails to ${row.toName} on this deal.`);
  }
  if (act === "approveAll") {
    const db = await getDb();
    const rows = await db.select().from(outreach).where(and(eq(outreach.dealId, dealId), eq(outreach.status, "draft")));
    let sent = 0, queued = 0, noEmail = 0;
    for (const r of rows) {
      if (!r.toEmail) { noEmail++; continue; }
      const x = await approveOutreach(r.id, me);
      if ("error" in x) continue; if (x.sent) sent++; else queued++;
    }
    return done(back, `${sent} sent${queued ? `, ${queued} approved for 9 AM` : ""}${noEmail ? `. ${noEmail} still need an email address` : ""}.`);
  }
  return fail(back, "Unknown action.");
}
