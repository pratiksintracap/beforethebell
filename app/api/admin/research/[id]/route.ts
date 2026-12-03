import { NextResponse, type NextRequest, after } from "next/server";
import { requirePerm } from "@/lib/auth";
import { aiReady } from "@/lib/ai";
import { deskDeal } from "@/lib/desk";
import { resultUrl } from "@/lib/form";
import { finishRun, KIND_LABEL, RESEARCH_KINDS, startRun, type ResearchKind } from "@/lib/research";

// Desk only: starts one research run on a deal (prospective investors, competitive report or diligence first pass) and
// returns at once; the result lands on the deal page a few minutes later.
export const maxDuration = 300;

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
  if (!aiReady()) return go("The AI analyst is not set up (no API key).", true);
  const run = await startRun(id, kind, { id: me.id, name: me.name });
  if (!run) return go(`${KIND_LABEL[kind]} is already running on this deal. It shows here when done.`);
  after(() => finishRun(run, id, kind, { id: me.id, name: me.name }));
  return go(`${KIND_LABEL[kind]} started. It takes two to five minutes; this page refreshes itself when it is done.`);
}
