// Land deals (Land Desk): desk-only like listed and debt deals. The database refuses to publish one, no investor-facing
// read returns it, no investor-facing file can reach the land_ tables, and every land page, action and route checks the desk login.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { deals } from "@/db/schema";
import { listDeals, listUpcoming, getDeal, publicData } from "@/lib/deals";
import { investorWhere, investorVisible } from "@/lib/deal-guard";
import { deskDeals } from "@/lib/desk";
import { dealHref, dealKind, bookOf } from "@/lib/stages";
import { matchInvestors } from "@/lib/investor-match";

const SECRET = "Vadunavghar Secret Survey 9/11";
const room = { lede: "", why: "", round: "", ticket: "", snapshot: [], risks: [], feed: [], multiples: [], terms: [], path: [], checks: [], mine: [],
  interest: { min: 0, max: 0, step: 0, def: 0, note: "" }, alerts: [], passReasons: [] };
const CHECK = (e: unknown) => /deals_land_desk_only|check constraint/i.test(`${e} ${(e as { cause?: unknown })?.cause ?? ""}`);
const base = { company: SECRET, title: "Bhiwandi", category: "Land", headline: "", listingLabel: "Land", room };
const LAND_ID = "11111111-2222-4333-8444-555555555555";

test("land deals are refused publication by the database", async () => {
  const db = await getDb();
  await assert.rejects(db.insert(deals).values({ ...base, slug: "land-pub", land: true, phase: "announced" }), CHECK);
  await assert.rejects(db.insert(deals).values({ ...base, slug: "land-open", land: true, phase: "open" }), CHECK);
  const [row] = await db.insert(deals).values({ ...base, slug: "land-ok", land: true, landDealId: LAND_ID, phase: "preparing" }).returning({ id: deals.id });
  await assert.rejects(db.update(deals).set({ phase: "coming" }).where(eq(deals.id, row.id)), CHECK);
});

test("investor-facing reads never return a land deal; the desk sees it in its own book", async () => {
  const db = await getDb();
  const [row] = await db.select().from(deals).where(eq(deals.slug, "land-ok"));
  for (const list of [await listDeals(true), await listDeals(false), await listUpcoming()]) {
    assert.equal(list.some((d) => d.id === row.id), false);
    assert.equal(JSON.stringify(publicData(list)).includes(SECRET), false);
  }
  assert.equal(await getDeal("land-ok"), null);
  assert.equal((await db.select().from(deals).where(investorWhere(eq(deals.id, row.id)))).length, 0);
  assert.equal(investorVisible(row), false);
  assert.ok((await deskDeals({ kind: "land" })).some((d) => d.id === row.id));
  assert.equal((await deskDeals({ kind: "equity" })).some((d) => d.id === row.id), false);
  assert.equal(dealHref(row), `/admin/land/deal/${row.id}`);
  assert.equal(dealKind(row), "land");
  assert.equal(bookOf(row), "land");
  assert.deepEqual(await matchInvestors(row, 5), []);
});

const root = process.cwd();
const walk = (dir: string): string[] => readdirSync(path.join(root, dir)).flatMap((f) => {
  const p = path.join(dir, f);
  return statSync(path.join(root, p)).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p.split(path.sep).join("/")] : [];
});
// Land data may be read only from the desk: Land Desk's own code, its admin pages and API routes, the daily cron that
// sends its Monday digest, and the desk assistant's exchange.
const MAY_READ_LAND = [/^lib\/land\//, /^app\/\(app\)\/admin\/land\//, /^app\/api\/land\//, /^components\/land\//, /^app\/api\/cron\/emails\/route\.ts$/, /^lib\/agent-desk\.ts$/];

test("no investor-facing file reaches Land Desk's code or tables", () => {
  const bad: string[] = [];
  for (const f of [...walk("app"), ...walk("lib"), ...walk("components")]) {
    if (MAY_READ_LAND.some((r) => r.test(f))) continue;
    const src = readFileSync(path.join(root, f), "utf8");
    if (/from\s+"@\/lib\/land\/|import\("@\/lib\/land\/|\bland_(deals|parcels|owners|documents|blobs)\b/.test(src)) bad.push(f);
  }
  assert.deepEqual(bad, [], `Files outside the desk reaching Land Desk:\n${bad.join("\n")}`);
});

test("every Land Desk page, action and route checks the desk login", () => {
  const bad: string[] = [];
  for (const f of [...walk("app/(app)/admin/land"), ...walk("app/api/land")]) {
    if (!/(page|route|actions)\.tsx?$/.test(f)) continue;
    const src = readFileSync(path.join(root, f), "utf8");
    if (!/requireOwner\(|requireDesk\(|\bowner\(|redirect\("\/admin\/land\/deals"\)/.test(src)) bad.push(f);
  }
  assert.deepEqual(bad, [], `Land pages, actions or routes without a desk check:\n${bad.join("\n")}`);
  // The layout guards every page under /admin/land as well.
  assert.match(readFileSync(path.join(root, "app/(app)/admin/land/layout.tsx"), "utf8"), /requireOwner\(\)/);
});
