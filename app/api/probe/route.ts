import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { listDeals } from "@/lib/deals";
import { getSettings } from "@/lib/settings";
import { DB_TARGET } from "@/lib/db-target";

// Preview branch only (never merged): how long the database and the shared-data cache take from this region. Timings only.
export const dynamic = "force-dynamic";
export async function GET() {
  const t = async (fn: () => Promise<unknown>, n: number) => { const a: number[] = []; for (let i = 0; i < n; i++) { const s = performance.now(); await fn(); a.push(Math.round((performance.now() - s) * 10) / 10); } return a; };
  const s0 = performance.now(); const db = await getDb(); const ready = Math.round(performance.now() - s0);
  return NextResponse.json({ target: DB_TARGET, region: process.env.VERCEL_REGION, readyMs: ready,
    dbSelect1: await t(() => db.execute(sql`select 1`), 6), dbCountSettings: await t(() => db.execute(sql`select count(*) from settings`), 3),
    cacheListDeals: await t(() => listDeals(), 4), cacheSettings: await t(() => getSettings(), 4) }, { headers: { "Cache-Control": "no-store" } });
}
