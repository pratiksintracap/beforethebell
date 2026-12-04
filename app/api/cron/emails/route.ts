import { type NextRequest } from "next/server";
import { runDue } from "@/lib/onboarding";
import { runDigest } from "@/lib/digest";
import { refreshEmailStatus } from "@/lib/email-status";
import { runInviteFollowUps } from "@/lib/invite-followup";
import { runTaskReminders } from "@/lib/task-reminders";
import { runDeskWeekly } from "@/lib/desk-weekly";
import { runPartnerDigest } from "@/lib/partner-digest";
import { runWatchAlerts } from "@/lib/watch-alerts";
import { runProspectSends } from "@/lib/prospects";
import { runOutreach } from "@/lib/outreach";
import { runDayReportEmails } from "@/lib/day-report";
import { runOnePager } from "@/lib/onepager";
import { runLandDigest } from "@/lib/land/server/digest";

// Vercel calls this daily at 03:30 UTC (09:00 IST); see vercel.json. Protected by CRON_SECRET.
// Sends each desk member's start-of-day report to the report recipients (lib/day-report.ts), the onboarding emails that are due, desk task reminders, the Monday desk summary, the Monday note to partner firms, IPO news on companies offices follow, the Monday articles digest, the Monday Land Desk pipeline digest, the one invitation reminder (3 days on), investor outreach follow-ups that fall due and approved outreach, and refreshes delivery status for recent emails.
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorised", { status: 401 });
  const onboarding = await runDue();
  const digest = await runDigest({ force: req.nextUrl.searchParams.get("digest") === "force" }).catch((e) => ({ error: String(e) }));
  const followups = await runInviteFollowUps().catch((e) => ({ error: String(e) }));
  const tasks = await runTaskReminders().catch((e) => ({ error: String(e) }));
  const weekly = await runDeskWeekly(new Date(), req.nextUrl.searchParams.get("weekly") === "force").catch((e) => ({ error: String(e) }));
  const partners = await runPartnerDigest(new Date(), req.nextUrl.searchParams.get("partners") === "force").catch((e) => ({ error: String(e) }));
  const watch = await runWatchAlerts().catch((e) => ({ error: String(e) }));
  const sourcing = await runProspectSends().catch((e) => ({ error: String(e) }));
  const outreach = await runOutreach().catch((e) => ({ error: String(e) }));
  const dayReport = await runDayReportEmails("start").catch((e) => ({ error: String(e) }));
  const onePager = await runOnePager().catch((e) => ({ error: String(e) }));
  const land = await runLandDigest(new Date(), req.nextUrl.searchParams.get("land") === "force").catch((e) => ({ error: String(e) }));
  const status = await refreshEmailStatus().catch((e) => ({ error: String(e) }));
  return Response.json({ onboarding, digest, followups, tasks, weekly, partners, watch, sourcing, outreach, dayReport, onePager, land, status });
}
