"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/land/server/session";
import { run, str, type ActionState } from "@/lib/land/server/action";
import { saveContact, saveFund } from "@/lib/land/server/intel";

const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

export async function addFundAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  let id = "";
  const r = await run(async () => {
    id = await saveFund(me, null, { name: str(fd, "name"), website: str(fd, "website") });
  });
  if (r?.error) return r;
  redirect(`/admin/land/funds/${id}`);
}

export async function saveFundAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const num = (k: string) => (str(fd, k).trim() ? Number(str(fd, k)) : undefined);
  const rate = str(fd, "maxRateCr").trim() ? Number(str(fd, "maxRateCr")) * 1e7 : undefined;
  const buyBox = {
    minAcres: num("minAcres"),
    maxAcres: num("maxAcres"),
    corridors: list(str(fd, "corridors")),
    states: list(str(fd, "states")),
    maxRatePerAcre: rate,
    minRoadWidthM: num("minRoadWidthM"),
    maxKmToHighway: num("maxKmToHighway"),
    needsNa: fd.get("needsNa") === "on",
    needsIndustrialZone: fd.get("needsIndustrialZone") === "on",
    needsCleanTitle: fd.get("needsCleanTitle") === "on",
    shapes: fd.getAll("shapes").map(String) as ("outright" | "forward_sale" | "jv" | "lease")[],
    notes: str(fd, "bbNotes") || undefined,
  };
  const r = await run(() => saveFund(me, id, { name: str(fd, "name"), website: str(fd, "website"), buyBoxSource: str(fd, "buyBoxSource"), notes: str(fd, "notes") }, buyBox));
  revalidatePath(`/admin/land/funds/${id}`);
  revalidatePath("/admin/land/funds");
  return r;
}

export async function saveContactAction(fundId: string, contactId: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => saveContact(me, fundId, contactId, Object.fromEntries(fd.entries())), "Saved");
  revalidatePath(`/admin/land/funds/${fundId}`);
  return r;
}
