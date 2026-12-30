import "server-only";
import { onPrimary } from "@/lib/board";
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { cachedPublic } from "@/lib/cache";
import { deals, ndas, settings } from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDesk } from "@/lib/perm";
import { notListed, investorVisible } from "@/lib/deal-guard";
import { nameMayOpen, parseIds } from "@/lib/public-name";

/** nameOpen: the desk lets everyone see this company's name (setting "public_names"). Left out anywhere else, so names stay hidden. */
export type Deal = typeof deals.$inferSelect & { nameOpen?: boolean; logo?: string | null };

// Investor-facing: listed companies (After the Bell) are excluded in SQL and again in memory. Desk pages that need
// them read the table directly (lib/desk.ts).
const allDeals = cachedPublic(async () => {
  const db = await getDb();
  const [rows, set, logos] = await Promise.all([db.select().from(deals).where(notListed).orderBy(asc(deals.sort), asc(deals.id)), db.select().from(settings).where(eq(settings.key, "public_names")), db.select().from(settings).where(eq(settings.key, "deal_logos"))]);
  const open = parseIds(set[0]?.value);
  let logo: Record<string, number> = {};
  try { logo = JSON.parse(logos[0]?.value || "{}"); } catch { /* no logos */ }
  return rows.filter(investorVisible).map((d): Deal => {
    const nameOpen = open.includes(d.id) && nameMayOpen(d);
    // The logo names the company as surely as its name does, so it shows only while the name is open.
    return { ...d, nameOpen, logo: nameOpen && Number.isInteger(logo[d.id]) ? `/api/deal-art/${logo[d.id]}` : null };
  });
}, "deals-v4");
export async function listDeals(includeUnpublished = false) {
  const rows = await allDeals();
  return includeUnpublished ? rows : rows.filter((d) => d.published);
}

/** In preparation and ticked "show as coming": shown publicly by sector, structure and listing year only. */
export async function listUpcoming() {
  return (await allDeals()).filter((d) => !d.published && d.preview);
}

export async function getDeal(slug: string) {
  return (await allDeals()).find((d) => d.slug === slug) ?? null;
}

/** Where a company's page moved when the desk changed its address (setting "slug_moves", old to new), so old links still work. */
const slugMoves = cachedPublic(async () => (await (await getDb()).select().from(settings).where(eq(settings.key, "slug_moves")))[0]?.value ?? "", "slug-moves");
export async function movedSlug(slug: string): Promise<string | null> {
  try {
    const m = JSON.parse((await slugMoves()) || "{}") as Record<string, string>;
    const to = Object.hasOwn(m, slug) ? m[slug] : null;
    return to && to !== slug && (await getDeal(to)) ? to : null;
  } catch { return null; }
}

export async function signedDealIds(officeId: number | null | undefined) {
  if (!officeId) return new Set<number>();
  const db = await getDb();
  const rows = await db.select({ dealId: ndas.dealId }).from(ndas).where(and(eq(ndas.officeId, officeId), isNull(ndas.revokedAt)));
  return new Set(rows.map((r) => r.dealId));
}

export type Access =
  | { state: "anon" }                 // not signed in
  | { state: "no-office" }            // signed in without an office (should not happen for members)
  | { state: "blocked" }              // office rejected by the desk
  | { state: "pending-approval" }     // registered, waiting for the desk to approve the office
  | { state: "closed" }               // the deal's room is not open
  | { state: "need-nda" }             // registered, NDA with this company not yet signed
  | { state: "pending-pan" }          // NDA signed, desk still verifying PAN (only when REQUIRE_PAN_VERIFIED=1)
  | { state: "open"; admin?: boolean };

export async function roomAccess(user: SessionUser | null, deal: Deal): Promise<Access> {
  if (!user) return { state: "anon" };
  if (isDesk(user)) return { state: "open", admin: true };
  if (!user.office) return { state: "no-office" };
  const st = await getSettings();
  if (user.office.status === "rejected" || user.office.approval === "rejected") return { state: "blocked" };
  if (st.requireApproval && user.office.approval !== "approved") return { state: "pending-approval" };
  if (!deal.open) return { state: "closed" };
  const signed = await signedDealIds(user.office.id);
  if (!signed.has(deal.id)) return { state: "need-nda" };
  return { state: "open" };
}

export function trackerCounts(d: Deal) {
  const c = { done: 0, "in-progress": 0, pending: 0 };
  for (const k of d.room.checks) c[k.status]++;
  return { done: c.done, prog: c["in-progress"], pend: c.pending, total: d.room.checks.length };
}

/** What ud.js needs for the shortlist and compare (public, anonymised fields only). */
export function publicData(list: Deal[]) {
  return list.map((d) => ({ slug: d.slug, sector: d.title, category: d.category,
    // No listing date for a sale of existing shares: the desk does not comment on it.
    listing: !onPrimary(d) ? "" : d.listingMonth ? `${d.listingLabel} (target)` : d.listingLabel, status: d.status }));
}

/** Whether this visitor sees company names and round terms (registered and, if required, approved). */
export async function canSeeNames(user: SessionUser | null) {
  if (!user) return false;
  if (isDesk(user)) return true;
  if (!user.office || user.office.approval === "rejected") return false;
  const st = await getSettings();
  return !st.requireApproval || user.office.approval === "approved";
}

type DocLike = { audience: string; officeIds: number[] | null };
/** Documents every approved investor sees before any NDA: the pitch deck, IM or teaser (layer 2 of the journey). */
export const isPreNda = (doc: { audience: string }) => doc.audience === "approved";
/** Whether this office sees a document's link: "yes", "after-allocation" (listed, opens once they request an allocation) or "no" (not listed). */
export function docAccess(doc: DocLike, officeId: number | null | undefined, requestedAllocation: boolean, isAdmin = false): "yes" | "after-allocation" | "no" {
  if (isAdmin) return "yes";
  if (doc.audience === "approved") return "yes";
  if (doc.audience === "offices") return officeId && (doc.officeIds || []).includes(officeId) ? "yes" : "no";
  if (doc.audience === "allocation") return requestedAllocation ? "yes" : "after-allocation";
  return "yes";
}
