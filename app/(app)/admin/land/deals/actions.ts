"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/land/server/session";
import { run, str, type ActionState } from "@/lib/land/server/action";
import {
  addOwner,
  addParcel,
  addTitleEntry,
  createDeal,
  deleteOwner,
  deleteParcel,
  deleteTitleEntry,
  resetCheck,
  setArchived,
  setCheck,
  setPolygons,
  setStage,
  updateDeal,
  updateOwner,
  updateParcel,
  updateSite,
} from "@/lib/land/server/deals";
import { deleteDocument, updateDocument } from "@/lib/land/server/documents";
import { addBenchmark, saveRedFlag, setPitchStage, startPitch } from "@/lib/land/server/intel";
import { refreshChasers, setChaserStatus, addPromised } from "@/lib/land/server/chasers";
import { buildOutput, type OutputKind } from "@/lib/land/server/outputs/build";
import { parseKml } from "@/lib/land/geo";
import { ValidationError } from "@/lib/land/server/actors";
import type { Site } from "@/lib/land/server/vetting/site";

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));
const back = (id: string) => revalidatePath(`/admin/land/deals/${id}`);

export async function createDealAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  let id = "";
  const r = await run(async () => {
    id = await createDeal(me, form(fd));
  }, "Created");
  if (r?.error) return r;
  redirect(`/admin/land/deals/${id}`);
}

export async function updateDealAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => updateDeal(me, id, form(fd)));
  back(id);
  return r;
}

export async function setStageAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => setStage(me, id, str(fd, "stage"), str(fd, "reason")), "Stage updated");
  back(id);
  revalidatePath("/admin/land/deals");
  return r;
}

export async function setArchivedAction(id: string, archived: boolean): Promise<void> {
  const me = await requireOwner();
  await setArchived(me, id, archived);
  back(id);
  revalidatePath("/admin/land/deals");
}

/** Site inputs for one section; numbers arrive as strings and are coerced by the schema. */
export async function updateSiteAction(id: string, section: keyof Site, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const values: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) {
    if (typeof v !== "string" || k.startsWith("$")) continue;
    if (v.trim() === "") continue;
    if (k.startsWith("indicative.")) {
      values.indicative = { ...((values.indicative as object) ?? {}), [k.slice(11)]: v };
    } else values[k] = v;
  }
  const patch = (section === "otherDeductionSqm" || section === "otherDeductionNote" ? values : { [section]: values }) as Partial<Site>;
  const r = await run(() => updateSite(me, id, patch));
  back(id);
  return r;
}

export async function addParcelAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => addParcel(me, id, form(fd)), "Survey number added");
  back(id);
  return r;
}

export async function updateParcelAction(dealId: string, parcelId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => updateParcel(me, parcelId, form(fd)));
  back(dealId);
  return r;
}

export async function deleteParcelAction(dealId: string, parcelId: string): Promise<void> {
  const me = await requireOwner();
  await deleteParcel(me, parcelId);
  back(dealId);
}

export async function addOwnerAction(dealId: string, parcelId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => addOwner(me, parcelId, form(fd)), "Owner added");
  back(dealId);
  return r;
}

export async function updateOwnerAction(dealId: string, ownerId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => updateOwner(me, ownerId, form(fd)));
  back(dealId);
  return r;
}

export async function deleteOwnerAction(dealId: string, ownerId: string): Promise<void> {
  const me = await requireOwner();
  await deleteOwner(me, ownerId);
  back(dealId);
}

export async function addTitleAction(dealId: string, parcelId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => addTitleEntry(me, parcelId, form(fd)), "Entry added");
  back(dealId);
  return r;
}

export async function deleteTitleAction(dealId: string, entryId: string): Promise<void> {
  const me = await requireOwner();
  await deleteTitleEntry(me, entryId);
  back(dealId);
}

export async function setCheckAction(dealId: string, itemKey: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => setCheck(me, dealId, itemKey, form(fd)));
  back(dealId);
  return r;
}

export async function resetCheckAction(dealId: string, itemKey: string): Promise<void> {
  const me = await requireOwner();
  await resetCheck(me, dealId, itemKey);
  back(dealId);
}

export async function kmlAction(dealId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const file = fd.get("kml");
  if (!(file instanceof File) || !file.size) return { error: "Choose a KML file", at: Date.now() };
  let msg = "";
  const r = await run(async () => {
    const shapes = await parseKml(await file.text());
    if (!shapes.length) throw new ValidationError("No boundaries found in that file");
    const res = await setPolygons(me, dealId, shapes, { createMissing: fd.get("createMissing") === "on" });
    msg = `Matched ${res.matched.length}${res.created.length ? `, added ${res.created.length}` : ""}${res.unmatched.length ? `; not matched: ${res.unmatched.join(", ")}` : ""}`;
  });
  back(dealId);
  return r?.error ? r : { ok: msg, at: Date.now() };
}

export async function updateDocumentAction(dealId: string, docId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const v = form(fd) as Record<string, unknown>;
  if ("confirmed" in v || fd.get("$confirm")) v.confirmed = fd.get("confirmed") === "on";
  const r = await run(() => updateDocument(me, docId, v));
  back(dealId);
  return r;
}

export async function deleteDocumentAction(dealId: string, docId: string): Promise<void> {
  const me = await requireOwner();
  await deleteDocument(me, docId);
  back(dealId);
}

export async function startPitchAction(dealId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => startPitch(me, dealId, str(fd, "fundId"), str(fd, "contactId") || undefined), "Added to the fund's track");
  back(dealId);
  return r;
}

export async function setPitchStageAction(dealId: string, pitchId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => setPitchStage(me, pitchId, str(fd, "stage"), str(fd, "passReason"), str(fd, "notes")));
  back(dealId);
  return r;
}

export async function buildOutputAction(dealId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  let msg = "";
  const r = await run(async () => {
    const res = await buildOutput(me, dealId, str(fd, "kind") as OutputKind, str(fd, "pitchId") || null);
    if (!res.ok)
      throw new ValidationError(`Blocked by the leak guard: ${res.hits.map((h) => `"${h.text}" (${h.why})`).join("; ")}. Remove it from the deal record or fix the source, then try again.`);
    msg = `Built ${res.filename}`;
  });
  back(dealId);
  return r?.error ? r : { ok: msg, at: Date.now() };
}

export async function refreshChasersAction(dealId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const me = await requireOwner();
  let msg = "";
  const r = await run(async () => {
    const x = await refreshChasers(me, dealId);
    msg = x.added ? `${x.added} new item${x.added > 1 ? "s" : ""} to chase` : "Nothing new to chase";
  });
  back(dealId);
  revalidatePath("/admin/land/chasers");
  return r?.error ? r : { ok: msg, at: Date.now() };
}

export async function setChaserAction(dealId: string, chaserId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => setChaserStatus(me, chaserId, str(fd, "status")));
  back(dealId);
  revalidatePath("/admin/land/chasers");
  return r;
}

export async function addPromisedAction(dealId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => addPromised(me, dealId, form(fd)), "Added");
  back(dealId);
  return r;
}

export async function addBenchmarkAction(dealId: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => addBenchmark(me, { ...form(fd), ...(dealId ? { dealId } : {}) }), "Benchmark added");
  if (dealId) back(dealId);
  revalidatePath("/admin/land/intel");
  return r;
}

export async function addRedFlagAction(dealId: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireOwner();
  const r = await run(() => saveRedFlag(me, null, { ...form(fd), ...(dealId ? { dealId } : {}) }), "Added to the red-flag library");
  if (dealId) back(dealId);
  revalidatePath("/admin/land/intel");
  return r;
}
