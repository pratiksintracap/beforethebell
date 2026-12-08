import { NextResponse, type NextRequest } from "next/server";
import { requirePerm } from "@/lib/auth";
import { deskDeal } from "@/lib/desk";
import { resultUrl } from "@/lib/form";
import { KIND_LABEL, queueRun, RESEARCH_KINDS, type ResearchKind } from "@/lib/research";

// Desk only: asks for one research run on a deal (prospective investors, competitive report, diligence first pass, outreach
// drafts or the investor pack). The site makes no AI call: the request waits until the research assistant (a scheduled
// Claude task, weekday mornings) picks it up through the relay and saves the result here.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requirePerm("workflow");
  const id = Number((await params).id);
  const f = await req.formData();
  const kind = String(f.get("kind") ?? "") as ResearchKind;
  const want = String(f.get("back") ?? "");
  const back = /^\/(admin|desk)(\/|$|\?)/.test(want) ? want : `/admin/deals/${id}#research`;
  const go = (msg: string, err = false) => NextResponse.redirect(new URL(resultUrl(back, msg, err ? "err" : "ok"), req.url), 303);
  if (!RESEARCH_KINDS.includes(kind)) return go("Unknown research.", true);
  if (!(await deskDeal(id))) return go("Deal not found.", true);
  const run = await queueRun(id, kind, { id: me.id, name: me.name });
  if (!run) return go(`${KIND_LABEL[kind]} is already queued on this deal. The research assistant runs it on the next weekday morning.`);
  return go(`${KIND_LABEL[kind]} queued. The research assistant runs it on the next weekday morning and it shows here when done.`);
}
