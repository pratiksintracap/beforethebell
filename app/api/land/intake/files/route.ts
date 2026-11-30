import { NextResponse } from "next/server";
import { owner } from "../../_guard";
import { addFiles } from "@/lib/land/server/documents";

export const maxDuration = 60;

/** Files whose deal isn't known yet: they wait in the intake queue. */
export async function POST(req: Request) {
  return owner(async (me) => {
    const fd = await req.formData();
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return NextResponse.json({ error: "No file" }, { status: 400 });
    return NextResponse.json(await addFiles(me, null, await Promise.all(files.map(async (f) => ({ filename: f.name, data: Buffer.from(await f.arrayBuffer()), source: "upload" as const })))));
  });
}
