import "server-only";
import type { Tx } from "@/lib/land/db";
import { activityLog } from "@/lib/land/schema";
import type { Actor } from "./actors";

/** Append-only activity log, written in the same transaction as the change it records. */
export async function logActivity(
  tx: Tx,
  actor: Actor | { kind: "system"; role: "auth" | "system"; userId?: number | null },
  action: string,
  entityType: string,
  entityId: string | null,
  details?: Record<string, unknown> & { dealId?: string | null },
) {
  const { dealId, ...rest } = details ?? {};
  await tx.insert(activityLog).values({
    actorUserId: actor.kind === "owner" ? actor.userId : actor.kind === "system" ? (actor.userId ?? null) : null,
    actor: actor.kind === "system" ? actor.role : actor.kind,
    action,
    entityType,
    entityId,
    dealId: dealId ?? null,
    details: Object.keys(rest).length ? rest : null,
  });
}
