"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/land/server/session";
import { run, type ActionState } from "@/lib/land/server/action";
import { deleteBenchmark, saveBroker, saveInfra, saveNode, saveRedFlag } from "@/lib/land/server/intel";

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));
const done = () => revalidatePath("/admin/land/intel");

export async function saveBrokerAction(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => saveBroker(me, id, form(fd)));
  done();
  return r;
}
export async function saveRedFlagAction(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const v = form(fd) as Record<string, unknown>;
  if (id) v.resolved = fd.get("resolved") === "on";
  const r = await run(() => saveRedFlag(me, id, v));
  done();
  return r;
}
export async function saveInfraAction(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => saveInfra(me, id, form(fd)));
  done();
  return r;
}
export async function saveNodeAction(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => saveNode(me, id, form(fd)));
  done();
  return r;
}
export async function deleteBenchmarkAction(id: string): Promise<void> {
  const me = await requireOwner();
  await deleteBenchmark(me, id);
  done();
}
