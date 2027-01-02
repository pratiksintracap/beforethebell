"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { emailerStats } from "@/lib/emailer";

/** Asks the mail service again what happened to this emailer's emails (up to 45 a press), then reloads the page. */
export async function refreshEmailer(f: FormData) {
  await requireAdmin();
  const campaign = String(f.get("campaign") ?? "").replace(/[^a-z0-9-]/g, "").slice(0, 50);
  if (campaign) await emailerStats(campaign, true);
  revalidatePath("/admin/emailer");
}
