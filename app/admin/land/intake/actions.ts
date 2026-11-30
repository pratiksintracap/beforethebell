"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/land/server/session";
import { run, str, type ActionState } from "@/lib/land/server/action";
import { ignoreIntake, updateDocument } from "@/lib/land/server/documents";

export async function assignAction(docId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => updateDocument(me, docId, { dealId: str(fd, "dealId") }), "Assigned");
  revalidatePath("/admin/land/intake");
  return r;
}

export async function ignoreAction(docId: string): Promise<void> {
  const me = await requireOwner();
  await ignoreIntake(me, docId);
  revalidatePath("/admin/land/intake");
}
