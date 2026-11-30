import { NextResponse } from "next/server";
import { owner } from "../../../_guard";
import { addFiles } from "@/lib/land/server/documents";

export const maxDuration = 60;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return owner(async (me) => {
    const fd = await req.formData();
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return NextResponse.json({ error: "No file" }, { status: 400 });
    const r = await addFiles(me, id, await Promise.all(files.map(async (f) => ({ filename: f.name, data: Buffer.from(await f.arrayBuffer()), source: "upload" as const }))));
    return NextResponse.json(r);
  });
}
