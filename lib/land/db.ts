import "server-only";
import { getDb as btbDb } from "@/lib/db";

/*
 * Land Desk's tables live in Before the Bell's database (lib/land/schema.ts). Every land query runs inside
 * withContext(), one transaction per call, as it did on land.sintracap.in. The context says who is acting; access is
 * checked before this is called (lib/land/server/session.ts: desk members only). No investor-facing code imports this.
 */

type BtbDb = Awaited<ReturnType<typeof btbDb>>;
export type DB = BtbDb;
export type Tx = Parameters<Parameters<BtbDb["transaction"]>[0]>[0];
export type DbContext = { role: "owner"; userId: number } | { role: "agent" };

export async function withContext<T>(_ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const db = await btbDb();
  return db.transaction(fn);
}
