import "server-only";
import { NextResponse } from "next/server";
import { currentActor } from "@/lib/land/server/session";
import { NotFoundError, ValidationError, type OwnerActor } from "@/lib/land/server/actors";

/** Route handlers: owner only (401 otherwise); expected errors become plain JSON messages. */
export async function owner<T>(fn: (me: OwnerActor) => Promise<T>): Promise<T | NextResponse> {
  const me = await currentActor().catch(() => null);
  if (!me) return NextResponse.json({ error: "Sign in again" }, { status: 401 });
  try {
    return await fn(me);
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof NotFoundError) return NextResponse.json({ error: "Not found" }, { status: 404 });
    console.error("[api]", e);
    return NextResponse.json({ error: "Something went wrong. Nothing was changed." }, { status: 500 });
  }
}

const INLINE = /^(application\/pdf|image\/(png|jpeg|webp))$/;
export function fileResponse(data: Buffer, filename: string, contentType: string) {
  const safe = filename.replace(/[^\w.\- ()~,]+/g, "_");
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `${INLINE.test(contentType) ? "inline" : "attachment"}; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
