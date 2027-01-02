import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { track, readRefCode, type EventKind } from "@/lib/track";
import { allowIp } from "@/lib/rate";
import { RS_COOKIE } from "@/lib/source";
import { getUser } from "@/lib/auth";
import { cleanTerm } from "@/lib/search-miss";

export const dynamic = "force-dynamic";
// Page-level funnel steps the server cannot see on its own: a visit to the register page (once a day per browser)
// and a visit through an office's invite link. Sent by site.js as a beacon; best effort.
const PAGE_KINDS: EventKind[] = ["register_started", "referral_visit"];

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { k?: string; q?: string };
  // A search on the unlisted shares list that matched no company: the name goes to the desk's log.
  if (body.k === "search_miss") {
    const q = cleanTerm(body.q);
    if (!q) return NextResponse.json({ ok: false }, { status: 400 });
    if (!(await allowIp("miss", 20, 3600))) return NextResponse.json({ ok: false }, { status: 429 });
    const u = await getUser().catch(() => null);
    await track("search_miss", { meta: { q }, userId: u?.id ?? null, officeId: u?.officeId ?? null });
    return NextResponse.json({ ok: true });
  }
  // A page opened from a tagged link (an emailer, a post): the campaign, the link's own code and the page, once the
  // visitor has scrolled, tapped or typed. No name or address is sent; the desk matches the code to the office it mailed.
  if (body.k === "campaign_visit") {
    const b = body as { c?: string; t?: string; p?: string; first?: boolean };
    const c = String(b.c ?? "").replace(/[^\w.-]/g, "").slice(0, 60), t = String(b.t ?? "").replace(/[^\w.-]/g, "").slice(0, 40);
    const p = String(b.p ?? "/").replace(/[^\w./-]/g, "").slice(0, 120) || "/";
    if (!c) return NextResponse.json({ ok: false }, { status: 400 });
    if (!(await allowIp("cvisit", 200, 3600))) return NextResponse.json({ ok: false }, { status: 429 });
    await track("campaign_visit", { meta: { c, t, p, first: !!b.first } });
    if (t) { const { alertEmailerVisit } = await import("@/lib/emailer"); await alertEmailerVisit(c, t, p).catch(() => false); }
    return NextResponse.json({ ok: true });
  }
  const kind = PAGE_KINDS.find((k) => k === body.k);
  if (!kind) return NextResponse.json({ ok: false }, { status: 400 });
  const jar = await cookies();
  if (jar.get(RS_COOKIE)?.value === kind) return NextResponse.json({ ok: true, dup: true });
  if (!(await allowIp("track", 60, 3600))) return NextResponse.json({ ok: false }, { status: 429 });
  const ref = kind === "referral_visit" ? await readRefCode() : null;
  if (kind === "referral_visit" && !ref) return NextResponse.json({ ok: false }, { status: 400 });
  await track(kind, { meta: ref ? { ref } : undefined });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(RS_COOKIE, kind, { maxAge: 86400, sameSite: "lax", httpOnly: true, path: "/" });
  return res;
}
