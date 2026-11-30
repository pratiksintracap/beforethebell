"use server";

import { requireOwner } from "@/lib/land/server/session";
import { run, type ActionState } from "@/lib/land/server/action";
import { sendDigest } from "@/lib/land/server/digest";

export async function sendDigestAction(_: ActionState, __: FormData): Promise<ActionState> {
  const me = await requireOwner();
  return run(() => sendDigest(me), "Sent");
}
