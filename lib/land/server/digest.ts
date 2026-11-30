import "server-only";
import { and, desc, eq, gt } from "drizzle-orm";
import { withContext } from "@/lib/land/db";
import { activityLog, checks, deals, pitches, funds } from "@/lib/land/schema";
import type { Actor } from "./actors";
import { listDeals, STAGE_LABEL, STAGES, type Stage } from "./deals";
import { openChasers } from "./chasers";
import { CATALOGUE } from "./vetting/catalogue";
import { sendRaw } from "@/lib/email";
import { getDb } from "@/lib/db";
import { users as btbUsers } from "@/db/schema";
import { eq as eqUsers } from "drizzle-orm";
import { BRAND_NAME } from "@/lib/land/brand";

/*
 * Monday pipeline digest, emailed to the super admins at 9 AM IST (run from the daily /api/cron/emails on Mondays).
 * Deal names and stages only, plus what changed: it goes to the owner's own mailbox.
 */

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);

export async function buildDigest(actor: Actor) {
  const since = new Date(Date.now() - 7 * 864e5);
  const all = await listDeals(actor);
  const chs = await openChasers(actor);
  const { moves, reds, pitchMoves } = await withContext(actor.kind === "owner" ? { role: "owner", userId: actor.userId } : { role: "agent" }, async (tx) => {
    const moves = await tx
      .select({ a: activityLog, name: deals.name })
      .from(activityLog)
      .innerJoin(deals, eq(deals.id, activityLog.dealId))
      .where(and(eq(activityLog.action, "deal.stage"), gt(activityLog.at, since)))
      .orderBy(desc(activityLog.at));
    const reds = await tx
      .select({ c: checks, name: deals.name })
      .from(checks)
      .innerJoin(deals, eq(deals.id, checks.dealId))
      .where(and(eq(checks.status, "red"), gt(checks.updatedAt, since)));
    const pitchMoves = await tx
      .select({ p: pitches, deal: deals.name, fund: funds.name })
      .from(pitches)
      .innerJoin(deals, eq(deals.id, pitches.dealId))
      .innerJoin(funds, eq(funds.id, pitches.fundId))
      .where(gt(pitches.stageChangedAt, since));
    return { moves, reds, pitchMoves };
  });
  const live = all.filter((d) => d.stage !== "dropped");
  const byStage = STAGES.filter((s) => s !== "dropped").map((s) => ({ stage: s, deals: live.filter((d) => d.stage === s) }));
  const stalled = live.filter((d) => d.stalled);
  const label = (k: string) => CATALOGUE.find((c) => c.key === k)?.label ?? k;
  const sections: { title: string; lines: string[] }[] = [
    { title: "Pipeline", lines: byStage.filter((g) => g.deals.length).map((g) => `${STAGE_LABEL[g.stage as Stage]}: ${g.deals.length} — ${g.deals.map((d) => d.name).join(", ")}`) },
    { title: "Moved this week", lines: moves.map((m) => `${m.name}: ${STAGE_LABEL[(m.a.details as { from: Stage })?.from] ?? "?"} → ${STAGE_LABEL[(m.a.details as { to: Stage })?.to] ?? "?"}`) },
    { title: `Stalled (over 3 weeks at the same stage)`, lines: stalled.map((d) => `${d.name}: ${d.daysAtStage} days at ${STAGE_LABEL[d.stage as Stage]}`) },
    { title: "New red flags", lines: reds.map((r) => `${r.name}: ${label(r.c.itemKey)}${r.c.value ? ` — ${r.c.value}` : ""}`) },
    { title: "Fund responses", lines: pitchMoves.map((p) => `${p.fund} on ${p.deal}: ${p.p.stage.replace(/_/g, " ")}${p.p.passReason ? ` (${p.p.passReason})` : ""}`) },
    { title: "Documents pending", lines: Object.entries(chs.reduce<Record<string, number>>((m, c) => ((m[c.dealName] = (m[c.dealName] ?? 0) + 1), m), {})).map(([n, k]) => `${n}: ${k} open`) },
  ];
  const text = sections.map((s) => `${s.title}\n${s.lines.length ? s.lines.map((l) => `  - ${l}`).join("\n") : "  - none"}`).join("\n\n");
  const appUrl = `${process.env.NEXT_PUBLIC_SITE_URL ?? "https://beforethebell.in"}/admin/land/deals`;
  const html = `<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;font-size:14px;color:#1d2230;max-width:640px">
<h2 style="color:#1b2b6b;margin:0 0 4px">${BRAND_NAME} — weekly pipeline</h2>
<p style="color:#5b6472;margin:0 0 16px">${live.length} live deals · week to ${new Date().toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" })}</p>
${sections
  .map((s) => `<h3 style="font-size:14px;color:#1b2b6b;margin:18px 0 6px">${esc(s.title)}</h3>${s.lines.length ? `<ul style="margin:0;padding-left:18px">${s.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : `<p style="color:#5b6472;margin:0">None</p>`}`)
  .join("")}
<p style="margin-top:20px"><a href="${appUrl}" style="color:#1b2b6b">Open ${BRAND_NAME}</a></p></div>`;
  return { text, html, liveCount: live.length };
}

export async function sendDigest(actor: Actor) {
  const d = await buildDigest(actor);
  // The super admins (Before the Bell desk) get it.
  const to = (await (await getDb()).select({ email: btbUsers.email }).from(btbUsers).where(eqUsers(btbUsers.role, "admin"))).map((u) => u.email);
  if (!to.length) throw new Error("No super admin to send the digest to");
  await sendRaw(to, `${BRAND_NAME}: weekly pipeline (${d.liveCount} live deals)`, d.html);
  return { to, ...d };
}



/** The daily cron's Monday run (IST). force: send on any day. */
export async function runLandDigest(now = new Date(), force = false) {
  const ist = new Date(now.getTime() + 5.5 * 36e5);
  if (!force && ist.getUTCDay() !== 1) return { skipped: "not Monday" };
  const r = await sendDigest({ kind: "agent", runId: "cron-digest" });
  return { sent: r.to.length, live: r.liveCount };
}
