import "server-only";
import { headers } from "next/headers";
import { getUser, requireDesk } from "@/lib/auth";
import { isDesk } from "@/lib/perm";
import type { OwnerActor } from "./actors";

/*
 * Land Desk inside Before the Bell: every desk member (super admin or analyst) signs in with their Before the Bell
 * desk login and may work every land deal. Nobody else reaches any land page, action, file or route.
 */

const actorOf = (u: { id: number; name: string; email: string }): OwnerActor => ({ kind: "owner", userId: u.id, name: u.name, email: u.email });

export async function currentActor(): Promise<OwnerActor | null> {
  const u = await getUser();
  return u && isDesk(u) ? actorOf(u) : null;
}

export async function requestIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

/** Pages and server actions: signed-out people go to the desk login; anyone who is not desk staff is turned away. */
export async function requireOwner(): Promise<OwnerActor> {
  return actorOf(await requireDesk());
}
