import { NextResponse, type NextRequest } from "next/server";
import { requirePerm } from "@/lib/auth";
import { queueRun } from "@/lib/research";

// Desk only: asks for a draft of a deal's peer comparison. The site makes no AI call: the research assistant (a scheduled
// Claude task, weekday mornings) drafts it and saves it into the room's own comparison box, with a desk note.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requirePerm("deals.edit");
  const id = Number((await params).id);
  const back = (msg: string) => NextResponse.redirect(new URL(`/admin/deals/${id}?msg=${encodeURIComponent(msg)}#compare`, req.url), 303);
  const run = await queueRun(id, "peers", { id: me.id, name: me.name });
  return back(run ? "Peer comparison queued. The research assistant drafts it on the next weekday morning; it waits in the Peer comparison box below until you save, and a desk note says when it is in."
    : "A peer comparison draft is already queued for this deal.");
}
