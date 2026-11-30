import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { requireDesk } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { deals } from "@/db/schema";

/** A land deal reached from the desk pipeline, tasks or notes (by its Before the Bell deal id): open its Land Desk page. */
export default async function LandByDeskId({ params }: { params: Promise<{ id: string }> }) {
  await requireDesk();
  const id = Number((await params).id);
  const db = await getDb();
  const [d] = Number.isInteger(id) ? await db.select({ land: deals.land, landDealId: deals.landDealId }).from(deals).where(eq(deals.id, id)) : [];
  if (!d?.land || !d.landDealId) notFound();
  redirect(`/admin/land/deals/${d.landDealId}?desk=${id}`);
}
