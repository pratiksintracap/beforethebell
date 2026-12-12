import "server-only";
// Portfolio companies (desk only): companies the group holds a stake in, and the value-add actions the desk runs for
// them. Holding percentages are shown to super admins only; everyone on the desk sees and works the actions.
import { and, asc, eq, ilike, inArray, isNull, ne, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { deals, portfolioActions, portfolioCompanies, tasks } from "@/db/schema";

export const PORTFOLIO_STAGES = [
  { id: "identified", label: "Identified", note: "An idea worth pursuing." },
  { id: "following", label: "Following up", note: "Talking to the company or the counterparty." },
  { id: "executing", label: "Executing", note: "Agreed; being delivered." },
  { id: "done", label: "Done", note: "Delivered." },
  { id: "dropped", label: "Dropped", note: "Not going ahead." },
] as const;
export type PortfolioStage = (typeof PORTFOLIO_STAGES)[number]["id"];
export const OPEN_STAGES: PortfolioStage[] = ["identified", "following", "executing"];
export const isPortfolioStage = (v: unknown): v is PortfolioStage => PORTFOLIO_STAGES.some((x) => x.id === v);
export const stageName = (id: string) => PORTFOLIO_STAGES.find((x) => x.id === id)?.label ?? id;

export const PORTFOLIO_KINDS = [
  { id: "capital", label: "Equity capital" },
  { id: "debt", label: "Debt" },
  { id: "clients", label: "Clients and distribution" },
  { id: "investors", label: "Investor relations and coverage" },
  { id: "intros", label: "Introductions and partnerships" },
  { id: "team", label: "Hiring and team" },
  { id: "strategy", label: "Strategy, M&A and listing" },
  { id: "other", label: "Other" },
] as const;
export type PortfolioKind = (typeof PORTFOLIO_KINDS)[number]["id"];
export const isPortfolioKind = (v: unknown): v is PortfolioKind => PORTFOLIO_KINDS.some((x) => x.id === v);
export const kindName = (id: string) => PORTFOLIO_KINDS.find((x) => x.id === id)?.label ?? id;

export type PortfolioCompany = typeof portfolioCompanies.$inferSelect;
export type PortfolioAction = typeof portfolioActions.$inferSelect;
export type LinkedDeal = { id: number; company: string; stage: string | null; openTasks: number };

/** Every portfolio company with its actions and the desk deals its name matches (archived deals left out). */
export async function listPortfolio() {
  const db = await getDb();
  const cos = await db.select().from(portfolioCompanies).orderBy(asc(portfolioCompanies.sort), asc(portfolioCompanies.company));
  if (!cos.length) return [];
  const acts = await db.select().from(portfolioActions).where(inArray(portfolioActions.portfolioId, cos.map((c) => c.id)));
  const matches = cos.filter((c) => c.dealMatch?.trim());
  const ds = matches.length
    ? await db.select({ id: deals.id, company: deals.company, stage: deals.pipelineStage }).from(deals)
      .where(and(or(...matches.map((c) => ilike(deals.company, `%${c.dealMatch!.trim()}%`))), or(isNull(deals.pipelineStage), ne(deals.pipelineStage, "archived"))))
    : [];
  const open = ds.length ? await db.select({ dealId: tasks.dealId }).from(tasks).where(and(eq(tasks.status, "open"), inArray(tasks.dealId, ds.map((d) => d.id)))) : [];
  const count = new Map<number, number>();
  for (const t of open) if (t.dealId) count.set(t.dealId, (count.get(t.dealId) ?? 0) + 1);
  const order = (a: PortfolioAction) => OPEN_STAGES.indexOf(a.stage as PortfolioStage) === -1 ? 9 : OPEN_STAGES.indexOf(a.stage as PortfolioStage);
  return cos.map((c) => ({
    ...c,
    actions: acts.filter((a) => a.portfolioId === c.id)
      .sort((a, b) => order(a) - order(b) || (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") || +b.updatedAt - +a.updatedAt),
    deals: (c.dealMatch?.trim() ? ds.filter((d) => d.company.toLowerCase().includes(c.dealMatch!.trim().toLowerCase())) : [])
      .map((d) => ({ ...d, openTasks: count.get(d.id) ?? 0 })) as LinkedDeal[],
  }));
}

/** Find one portfolio company by a loose name ("Vascon Warehousing", "#3"). */
export async function findPortfolio(name: string) {
  const db = await getDb();
  const all = await db.select().from(portfolioCompanies);
  const q = name.trim().toLowerCase();
  if (/^#\d+$/.test(q)) return all.find((c) => c.id === Number(q.slice(1))) ?? null;
  const exact = all.filter((c) => c.company.toLowerCase() === q);
  if (exact.length === 1) return exact[0];
  const hits = all.filter((c) => c.company.toLowerCase().includes(q) || q.includes(c.company.toLowerCase()) || (c.dealMatch && q.includes(c.dealMatch.toLowerCase())));
  return hits.length === 1 ? hits[0] : hits.length > 1 ? "ambiguous" as const : null;
}
