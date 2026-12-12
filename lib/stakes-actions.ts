"use server";
// Portfolio companies: a super admin adds companies and their holdings; anyone on the desk adds and moves value-add actions.
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { portfolioActions, portfolioCompanies } from "@/db/schema";
import { requireAdmin, requirePerm, log, changes } from "@/lib/auth";
import { done, fail, deskBack, str, num, isoDay } from "@/lib/form";
import { deskMembers } from "@/lib/desk";
import { isPortfolioKind, isPortfolioStage, stageName } from "@/lib/stakes";

const PAGE = "/admin/portfolio";
const back = (f: FormData, msg: string): never => done(deskBack(f, PAGE), msg);
const refuse = (f: FormData, msg: string): never => fail(deskBack(f, PAGE), msg);
const pct = (v: string) => { const x = Number(v.replace("%", "")); return v.trim() && Number.isFinite(x) && x >= 0 && x <= 100 ? x : null; };

export async function savePortfolioCompany(f: FormData) {
  const me = await requireAdmin();
  const db = await getDb();
  const id = num(f, "id");
  const company = str(f, "company", 200);
  if (!company) return refuse(f, "Name the company.");
  const members = await deskMembers();
  const ownerId = num(f, "ownerId") || null;
  if (ownerId && !members.some((m) => m.id === ownerId)) return refuse(f, "The owner must be on the desk.");
  const vals = { company, holdingPct: pct(str(f, "holdingPct", 10)), dealMatch: str(f, "dealMatch", 120) || null, contact: str(f, "contact", 300) || null,
    ownerId, note: str(f, "note", 4000) || null, status: str(f, "status", 20) === "exited" ? "exited" : "active", sort: num(f, "sort") || 100 };
  if (id) {
    const [prev] = await db.select().from(portfolioCompanies).where(eq(portfolioCompanies.id, id));
    if (!prev) return refuse(f, "Company not found.");
    await db.update(portfolioCompanies).set({ ...vals, updatedAt: new Date() }).where(eq(portfolioCompanies.id, id));
    await log(me, `Desk edited the portfolio company ${company}`, null, { entity: "portfolio", entityId: id, detail: { changes: changes(prev, vals) } });
    revalidatePath(PAGE);
    return back(f, "Saved.");
  }
  const [dup] = await db.select({ id: portfolioCompanies.id }).from(portfolioCompanies).where(eq(portfolioCompanies.company, company));
  if (dup) return refuse(f, `${company} is already in the portfolio.`);
  const [row] = await db.insert(portfolioCompanies).values(vals).returning({ id: portfolioCompanies.id });
  await log(me, `Desk added ${company} to the portfolio`, null, { entity: "portfolio", entityId: row.id });
  revalidatePath(PAGE);
  return back(f, `${company} added to the portfolio.`);
}

export async function savePortfolioAction(f: FormData) {
  const me = await requirePerm("workflow");
  const db = await getDb();
  const id = num(f, "id");
  if (f.get("delete") === "on") {
    const admin = await requireAdmin();
    const [prev] = await db.select().from(portfolioActions).where(eq(portfolioActions.id, id));
    if (!prev) return refuse(f, "Action not found.");
    await db.delete(portfolioActions).where(eq(portfolioActions.id, id));
    await log(admin, `Desk deleted the portfolio action "${prev.title}"`, null, { entity: "portfolio_action", entityId: id });
    revalidatePath(PAGE);
    return back(f, "Action deleted.");
  }
  const portfolioId = num(f, "portfolioId");
  const [co] = portfolioId ? await db.select().from(portfolioCompanies).where(eq(portfolioCompanies.id, portfolioId)) : [];
  if (!co) return refuse(f, "Pick a portfolio company.");
  const title = str(f, "title", 300);
  if (!title) return refuse(f, "Say what the value-add is.");
  const members = await deskMembers();
  const ownerId = num(f, "ownerId") || me.id;
  if (!members.some((m) => m.id === ownerId)) return refuse(f, "The owner must be on the desk.");
  const kind = str(f, "kind", 20), stage = str(f, "stage", 20);
  const vals = { portfolioId, title, kind: isPortfolioKind(kind) ? kind : "other", stage: isPortfolioStage(stage) ? stage : "identified", ownerId,
    nextStep: str(f, "nextStep", 1000) || null, dueOn: isoDay(str(f, "dueOn", 10)), outcome: str(f, "outcome", 2000) || null, note: str(f, "note", 4000) || null };
  const closed = vals.stage === "done" || vals.stage === "dropped";
  if (id) {
    const [prev] = await db.select().from(portfolioActions).where(eq(portfolioActions.id, id));
    if (!prev) return refuse(f, "Action not found.");
    await db.update(portfolioActions).set({ ...vals, updatedAt: new Date(), remindedOn: prev.dueOn !== vals.dueOn ? null : prev.remindedOn,
      doneAt: closed ? prev.doneAt ?? new Date() : null }).where(eq(portfolioActions.id, id));
    const moved = prev.stage !== vals.stage ? ` (${stageName(prev.stage)} → ${stageName(vals.stage)})` : "";
    await log(me, `Desk updated the ${co.company} action "${title}"${moved}`, null, { entity: "portfolio_action", entityId: id,
      detail: { changes: changes(prev, vals, ["title", "kind", "stage", "ownerId", "nextStep", "dueOn", "outcome"]) } });
    revalidatePath(PAGE);
    return back(f, "Action saved.");
  }
  const [row] = await db.insert(portfolioActions).values({ ...vals, createdBy: me.name, doneAt: closed ? new Date() : null }).returning({ id: portfolioActions.id });
  await log(me, `Desk added a ${co.company} action: "${title}"`, null, { entity: "portfolio_action", entityId: row.id });
  revalidatePath(PAGE);
  return back(f, "Action added.");
}
