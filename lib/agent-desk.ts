import { dealCheck } from "@/lib/agent-dealcheck";
import { isBoard, isIssue } from "@/lib/board";
import ART from "@/lib/deal-art.json";
import "server-only";
import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { audit, deals, deskNotes, leads, offices, questions, tasks, users } from "@/db/schema";
import { asStage, dealKind, istDay, stageLabel } from "@/lib/stages";
import { log } from "@/lib/auth";
import { deskDeals, deskMembers } from "@/lib/desk";
import { addProspect, prospectNames, updateProspect } from "@/lib/prospects";
import { debtBook, deskInbox, inboxAction, prepList, scorecard } from "@/lib/agent-inbox";
import { booksAction, complianceGaps, listedBook, newOffices } from "@/lib/agent-books";
import { gunzipSync } from "node:zlib";
import { poolMark, poolNext, poolStats, upsertPool, type PoolRow } from "@/lib/pool";

// The desk's scheduled assistant (morning brief, meeting follow-ups, weekly pipeline review) reads the desk through this
// endpoint and can make two small changes: add a task, or move a deal to another pipeline stage. Every change is logged
// under "Claude (assistant)". Requests arrive sealed through the repository's agent workflow (lib/agent-exchange.ts).
// It never returns investor documents, the NDAs or KYC files themselves, PAN or contact details. The onboarding and compliance
// reads (lib/agent-books.ts) return an office's own profile and which steps are complete, nothing more.

const WHO = { id: 0, name: "Claude (assistant)", officeId: null };

/** Open portfolio value-add actions whose next step is due today or earlier (no holdings). */
async function portfolioDue(today: string) {
  const { portfolioActions, portfolioCompanies } = await import("@/db/schema");
  const db = await getDb();
  const desk = await deskMembers();
  const rows = await db.select({ id: portfolioActions.id, title: portfolioActions.title, stage: portfolioActions.stage, nextStep: portfolioActions.nextStep, dueOn: portfolioActions.dueOn,
    ownerId: portfolioActions.ownerId, company: portfolioCompanies.company }).from(portfolioActions).innerJoin(portfolioCompanies, eq(portfolioCompanies.id, portfolioActions.portfolioId))
    .where(and(inArray(portfolioActions.stage, ["identified", "following", "executing"]), lte(portfolioActions.dueOn, today))).orderBy(portfolioActions.dueOn);
  return rows.map((r) => ({ ...r, owner: desk.find((u) => u.id === r.ownerId)?.name ?? null, overdue: (r.dueOn ?? today) < today }));
}

/** What the assistant reads: tasks due, the pipeline with quiet and unowned deals, the last day's leads. */
export async function deskBrief() {
  const db = await getDb();
  const today = istDay();
  const quietSince = new Date(Date.now() - 14 * 864e5);
  const since24 = new Date(Date.now() - 864e5);
  const desk = await deskMembers();
  const nameOf = (id: number | null) => desk.find((u) => u.id === id)?.name ?? null;

  const [open, dl, lastTouch, fresh, unanswered] = await Promise.all([
    db.select({ id: tasks.id, title: tasks.title, notes: tasks.notes, dueOn: tasks.dueOn, assigneeId: tasks.assigneeId, dealId: tasks.dealId }).from(tasks)
      .where(and(eq(tasks.status, "open"), lte(tasks.dueOn, today))).orderBy(tasks.dueOn),
    deskDeals().then((all) => all.filter((d) => d.pipelineStage !== "archived").map((d) => ({ id: d.id, company: d.company, stage: d.pipelineStage, stageAt: d.stageAt, ownerId: d.ownerId, listed: d.listed, debt: d.debt, land: d.land, ipoOnly: d.ipoOnly, updatedAt: d.updatedAt }))),
    db.select({ dealId: audit.dealId, last: sql<Date>`max(${audit.at})` }).from(audit).groupBy(audit.dealId),
    db.select({ kind: leads.kind, name: leads.name, company: leads.company, at: leads.createdAt }).from(leads).where(gte(leads.createdAt, since24)).orderBy(desc(leads.createdAt)),
    db.select({ id: questions.id, dealId: questions.dealId }).from(questions).where(isNull(questions.answer)),
  ]);
  const last = new Map(lastTouch.map((r) => [r.dealId, new Date(r.last)]));
  const company = (id: number | null) => dl.find((d) => d.id === id)?.company ?? null;
  const pipeline = dl.map((d) => {
    const touched = [last.get(d.id), d.updatedAt, d.stageAt].filter(Boolean).sort((a, b) => +b! - +a!)[0] as Date;
    return { id: d.id, company: d.company, stage: d.stage, stageLabel: stageLabel(d.stage), owner: nameOf(d.ownerId), kind: dealKind(d),
      lastActivity: touched.toISOString().slice(0, 10), quiet: d.stage !== "closed" && touched < quietSince };
  });
  const newOffices = await db.select({ name: offices.name, at: offices.createdAt }).from(offices).where(gte(offices.createdAt, since24));

  return {
    today,
    tasksDue: open.map((t) => ({ ...t, assignee: nameOf(t.assigneeId), company: company(t.dealId), overdue: (t.dueOn ?? today) < today })),
    pipeline,
    unownedDeals: pipeline.filter((p) => !p.owner && p.stage !== "closed").map((p) => p.company),
    quietDeals: pipeline.filter((p) => p.quiet).map((p) => ({ company: p.company, stage: p.stageLabel, lastActivity: p.lastActivity })),
    last24h: { leads: fresh, newOffices: newOffices.map((o) => o.name) },
    unansweredQuestions: unanswered.length,
    portfolioDue: await portfolioDue(today),
    deskMembers: desk.map((u) => u.name),
    stages: ["sourced", "diligence", "live", "interest", "docs", "escrow", "closed", "archived"],
  };
}

// { action: "task", title, notes?, dueOn?: "YYYY-MM-DD", company?, assignee? } or { action: "stage", company, stage, note }
// or the sourcing actions: { action: "prospects" } | { action: "prospect", company, ... } | { action: "prospect_update", company, status?, note? }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function deskAction(b: Record<string, any>): Promise<Record<string, unknown>> {
  const db = await getDb();
  const s = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
  const findDeal = async (name: string) => {
    if (!name) return null;
    // "#123" names a deal by id, for when two deals share a company name.
    const byId = /^#(\d+)$/.exec(name.trim());
    if (byId) { const d = (await deskDeals()).find((x) => x.id === Number(byId[1])); return d ? { id: d.id, company: d.company, stage: d.pipelineStage } : null; }
    const n = name.toLowerCase();
    const rows = (await deskDeals()).filter((d) => d.company.toLowerCase().includes(n)).map((d) => ({ id: d.id, company: d.company, stage: d.pipelineStage }));
    const exact = rows.filter((d) => d.company.toLowerCase() === n);
    return rows.length === 1 ? rows[0] : exact.length === 1 ? exact[0] : rows.length > 1 ? "ambiguous" : null;
  };
  // The one-off move of NBFC Desk's data into /credit (lib/credit/server/import.ts). Resumable: call until done.
  if (b.action === "credit_import") {
    const { creditImport } = await import("@/lib/credit/server/import");
    return creditImport();
  }
  // The one-off move of Land Desk (land.sintracap.in) into /admin/land (lib/land/server/import.ts). Resumable: call until done.
  if (b.action === "land_import") {
    const { landImport } = await import("@/lib/land/server/import");
    return landImport();
  }
  // A Land Desk bundle (lib/land/server/agent/inbox.ts): a deal read from WhatsApp, 7/12s, layouts; or intel.
  // { action: "land_bundle", manifest: { v: 1, id, kind: "deal" | "intel" | "intake", ... }, files?: [{ path, b64 }] }
  if (b.action === "land_bundle") {
    const { processJsonBundle } = await import("@/lib/land/server/agent/inbox");
    try {
      return { ok: true, ...(await processJsonBundle(b.manifest, b.files, { runId: `exchange-${new Date().toISOString()}` })) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (b.action === "task") {
    const title = s(b.title, 200);
    if (!title) return ({ error: "A title is needed." });
    const d = await findDeal(s(b.company, 120));
    if (d === "ambiguous") return ({ error: "More than one deal matches that company; use a fuller name." });
    const dueOn = /^\d{4}-\d{2}-\d{2}$/.test(s(b.dueOn, 10)) ? s(b.dueOn, 10) : istDay();
    const [a] = b.assignee ? await db.select({ id: users.id }).from(users).where(and(inArray(users.role, ["admin", "analyst"]), sql`lower(${users.name}) like ${"%" + s(b.assignee, 80).toLowerCase() + "%"}`)) : [];
    const [t] = await db.insert(tasks).values({ title, notes: s(b.notes, 2000) || null, dueOn, dealId: d?.id ?? null, assigneeId: a?.id ?? null, createdBy: WHO.name }).returning({ id: tasks.id });
    await log(WHO, `Assistant added a task: ${title}`, d?.id ?? null, { entity: "task", entityId: t.id });
    return ({ ok: true, taskId: t.id, company: d?.company ?? null });
  }
  // { action: "task_move", taskId, company } — puts a task on a different deal (company "" takes it off any deal).
  if (b.action === "task_move") {
    const id = Number(b.taskId);
    const [t] = Number.isInteger(id) && id > 0 ? await db.select({ id: tasks.id, title: tasks.title, dealId: tasks.dealId }).from(tasks).where(eq(tasks.id, id)) : [];
    if (!t) return ({ error: "No task with that id." });
    const name = s(b.company, 120);
    const d = name ? await findDeal(name) : null;
    if (name && (!d || d === "ambiguous")) return ({ error: "Name one deal." });
    const to = d && d !== "ambiguous" ? d : null;
    await db.update(tasks).set({ dealId: to?.id ?? null }).where(eq(tasks.id, id));
    await log(WHO, `Assistant moved the task "${t.title}" to ${to ? to.company : "no deal"}`, to?.id ?? null, { entity: "task", entityId: id, detail: { changes: { dealId: [t.dealId, to?.id ?? null] } } });
    return ({ ok: true, taskId: id, company: to?.company ?? null });
  }
  // { action: "owner", company, owner } — who on the desk owns a deal.
  // { action: "phase", company, phase, listing? } — puts a pre-IPO deal on the site (announced / open) or takes it down,
  // exactly like the one-click phase change on the deals list: no announcement is sent. Only when Pratik asks for it.
  // Listed, debt and IPO-only deals never go on the shelf.
  if (b.action === "phase") {
    const { isPhase, phaseInfo } = await import("@/lib/phase");
    const { revalidateTag } = await import("next/cache");
    const { PUBLIC_TAG } = await import("@/lib/cache");
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const to = s(b.phase, 20);
    if (!isPhase(to)) return ({ error: "Phase must be preparing, coming, announced, open or closed." });
    const [cur] = (await deskDeals()).filter((x) => x.id === d.id);
    if (!cur || cur.listed || cur.debt || cur.land || cur.ipoOnly) return ({ error: "Only pre-IPO deals go on the shelf." });
    const listing = s(b.listing, 60);
    if (cur.phase === to && !listing) return ({ ok: true, unchanged: true });
    await db.update(deals).set({ phase: to, ...(listing ? { listingLabel: listing } : {}), updatedAt: new Date() }).where(eq(deals.id, d.id));
    await log(WHO, `Assistant moved ${d.company} to ${phaseInfo(to).label.toLowerCase()} (no announcement sent)${listing ? `; listing set to ${listing}` : ""}`, d.id,
      { entity: "deal", entityId: d.id, detail: { changes: { phase: [cur.phase, to], ...(listing ? { listingLabel: [cur.listingLabel, listing] } : {}) } } });
    try { revalidateTag(PUBLIC_TAG); } catch { /* outside a request: the public cache refreshes on its own */ }
    return ({ ok: true, company: d.company, from: cur.phase, to, shown: phaseInfo(to).desk });
  }
  // { action: "card", company, title?, headline?, slug? } — the public card's anonymised title, one-line headline and link.
  if (b.action === "card") {
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const title = s(b.title, 120), headline = s(b.headline, 600);
    const slug = s(b.slug, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!title && !headline && !slug) return ({ error: "Give a title, a headline or a slug." });
    const all = await deskDeals();
    const [cur] = all.filter((x) => x.id === d.id);
    if (slug && all.some((x) => x.slug === slug && x.id !== d.id)) return ({ error: "That slug is taken." });
    await db.update(deals).set({ ...(title ? { title } : {}), ...(headline ? { headline } : {}), ...(slug ? { slug } : {}), updatedAt: new Date() }).where(eq(deals.id, d.id));
    if (slug && cur && cur.slug !== slug) {
      const { settings } = await import("@/db/schema");
      const [row] = await db.select().from(settings).where(eq(settings.key, "slug_moves"));
      const old = JSON.parse(row?.value || "{}") as Record<string, string>;
      const moves = Object.fromEntries([...Object.entries(old).map(([k, v]) => [k, v === cur.slug ? slug : v]), [cur.slug, slug]].filter(([k]) => k !== slug));
      const value = JSON.stringify(moves);
      await db.insert(settings).values({ key: "slug_moves", value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    }
    await log(WHO, `Assistant updated the card text of ${d.company}`, d.id, { entity: "deal", entityId: d.id,
      detail: { changes: { ...(title ? { title: [cur?.title, title] } : {}), ...(headline ? { headline: [cur?.headline, headline] } : {}), ...(slug ? { slug: [cur?.slug, slug] } : {}) } } });
    try { const { revalidateTag } = await import("next/cache"); const { PUBLIC_TAG } = await import("@/lib/cache"); revalidateTag(PUBLIC_TAG); } catch { /* refreshes on its own */ }
    return ({ ok: true, company: d.company });
  }
  // { action: "interest", company, name, firm?, status?, amountCr?, channel?, contact?, note?, lastOn? } — records who is
  // interested in a deal (as Pratik relays it from calls, WhatsApp, email). Matched by deal + name, so a resend updates.
  // { action: "interest_list", company } — a deal's interest list as the desk has it (read-only).
  if (b.action === "interest_list") {
    const { dealInterest } = await import("@/db/schema");
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const rows = await db.select({ name: dealInterest.name, firm: dealInterest.firm, status: dealInterest.status, amountCr: dealInterest.amountCr, note: dealInterest.note, lastOn: dealInterest.lastOn })
      .from(dealInterest).where(eq(dealInterest.dealId, d.id));
    return ({ company: d.company, interest: rows });
  }
  if (b.action === "interest") {
    const { dealInterest } = await import("@/db/schema");
    const { CHANNELS, interestLabel, isInterestStatus } = await import("@/lib/deal-interest");
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const name = s(b.name, 160);
    if (!name) return ({ error: "Give a name." });
    const amt = parseFloat(String(b.amountCr ?? "").replace(/[₹,\s]/g, ""));
    const chan = s(b.channel, 20).toLowerCase();
    const vals = {
      ...(b.firm !== undefined ? { firm: s(b.firm, 160) || null } : {}),
      ...(isInterestStatus(b.status) ? { status: String(b.status) } : {}),
      ...(b.amountCr !== undefined ? { amountCr: isFinite(amt) && amt > 0 ? amt : null } : {}),
      ...((CHANNELS as readonly string[]).includes(chan) ? { channel: chan } : {}),
      ...(b.contact !== undefined ? { contact: s(b.contact, 160) || null } : {}),
      ...(b.note !== undefined ? { note: s(b.note, 2000) || null } : {}),
      lastOn: /^\d{4}-\d{2}-\d{2}$/.test(s(b.lastOn, 10)) ? s(b.lastOn, 10) : istDay(),
    };
    const [prev] = await db.select().from(dealInterest).where(and(eq(dealInterest.dealId, d.id), sql`lower(${dealInterest.name}) = ${name.toLowerCase()}`));
    if (prev) {
      await db.update(dealInterest).set({ ...vals, updatedAt: new Date() }).where(eq(dealInterest.id, prev.id));
      const st = (vals as { status?: string }).status;
      await log(WHO, `Assistant interest · ${prev.name}${st && st !== prev.status ? `: ${interestLabel(prev.status)} → ${interestLabel(st)}` : " updated"}`, d.id, { entity: "interest", entityId: prev.id });
      return ({ ok: true, updated: true, company: d.company, name: prev.name });
    }
    const [row] = await db.insert(dealInterest).values({ dealId: d.id, name, status: "pitched", ...vals, createdBy: WHO.name }).returning({ id: dealInterest.id, status: dealInterest.status });
    await log(WHO, `Assistant interest · ${name}: ${interestLabel(row.status)}`, d.id, { entity: "interest", entityId: row.id });
    return ({ ok: true, added: true, company: d.company, name });
  }
  // { action: "room_replace", company, find, replace } — a wording fix in a deal's room (also when it is live), as Pratik
  // asks. Replaces one exact piece of text found in exactly one place in the room; anything else is refused.
  if (b.action === "room_replace") {
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const find = String(b.find ?? ""), repl = String(b.replace ?? "");
    if (find.length < 4 || find.length > 2000 || repl.length > 4000) return ({ error: "Give the exact text to find (4–2000 characters)." });
    const [cur] = (await deskDeals()).filter((x) => x.id === d.id);
    if (!cur) return ({ error: "Deal not found." });
    let hits = 0; const where: string[] = [];
    const walk = (v: unknown, path: string): unknown => {
      if (typeof v === "string") { const n = v.split(find).length - 1; if (n) { hits += n; where.push(path); return v.split(find).join(repl); } return v; }
      if (Array.isArray(v)) return v.map((x, i) => walk(x, `${path}[${i}]`));
      if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, path ? `${path}.${k}` : k)]));
      return v;
    };
    const room = walk(cur.room, "");
    if (hits !== 1) return ({ error: hits ? `That text appears ${hits} times; give a longer piece.` : "That text is not in the room." });
    await db.update(deals).set({ room: room as typeof cur.room, updatedAt: new Date() }).where(eq(deals.id, d.id));
    await log(WHO, `Assistant edited the room text of ${d.company} (${where[0]})`, d.id, { entity: "deal", entityId: d.id, detail: { changes: { [`room.${where[0]}`]: [find, repl] } } });
    try { const { revalidateTag } = await import("next/cache"); const { PUBLIC_TAG } = await import("@/lib/cache"); revalidateTag(PUBLIC_TAG); } catch { /* refreshes on its own */ }
    return ({ ok: true, company: d.company, field: where[0] });
  }
  // { action: "match", company } — registered investors ranked by fit for a deal (lib/investor-match.ts), for outreach.
  if (b.action === "match") {
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const [cur] = (await deskDeals()).filter((x) => x.id === d.id);
    const { matchInvestors } = await import("@/lib/investor-match");
    const m = cur ? await matchInvestors(cur, Math.min(Number(b.n) || 15, 30)) : [];
    return ({ ok: true, company: d.company, matches: m.map((x) => ({ office: x.name, type: x.type, city: x.city, ticket: x.ticket, score: x.score, reasons: x.reasons, flags: x.flags,
      contactName: x.contact.name, contactEmail: x.contact.email, inRoom: x.inRoom, onInterestList: x.onList, approved: x.approval === "approved" })) });
  }
  // { action: "art", company, key } — sets a deal's card picture to one of the built-in drawings (lib/deal-art.json).
  // A picture the desk uploaded is never replaced this way.
  if (b.action === "art") {
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const key = s(b.key, 80);
    const svg = (ART as Record<string, string>)[key];
    if (!svg) return ({ error: `Unknown picture. Built-ins: ${Object.keys(ART).join(", ")}` });
    const [cur] = (await deskDeals()).filter((x) => x.id === d.id);
    if (cur?.art?.startsWith("<img")) return ({ error: "This deal has an uploaded picture; change it from the admin page." });
    await db.update(deals).set({ art: svg, updatedAt: new Date() }).where(eq(deals.id, d.id));
    await log(WHO, `Assistant set the card picture of ${d.company} to ${key}`, d.id, { entity: "deal", entityId: d.id });
    return ({ ok: true, company: d.company, art: key });
  }
  if (b.action === "owner") {
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const want = s(b.owner, 80).toLowerCase();
    const who = (await deskMembers()).filter((u) => want && u.name.toLowerCase().includes(want));
    if (who.length !== 1) return ({ error: "Name one desk member." });
    await db.update(deals).set({ ownerId: who[0].id, updatedAt: new Date() }).where(eq(deals.id, d.id));
    await log(WHO, `Assistant made ${who[0].name} owner of ${d.company}`, d.id, { entity: "deal", entityId: d.id });
    return ({ ok: true, company: d.company, owner: who[0].name });
  }
  // { action: "listing", company, label?, month?: "YYYY-MM", note?, scenarioMonths? } — a pre-IPO deal's target listing:
  // the card label, the month the progress bar runs to, the note under it, and the months in the room's exit scenario.
  // { action: "research", company, kind: "investors"|"competitive"|"dd_ai"|"outreach"|"pack"|"peers" } — queues a request for
  // the research assistant (prospective investors, competitive report, diligence first pass, outreach drafts, investor pack,
  // or the room's peer comparison draft); it is done on the assistant's next run (ai_jobs below).
  // { action: "research_get", company, kind? } — the latest finished run of each kind, and the diligence checklist sheet.
  if (b.action === "research" || b.action === "research_get") {
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const R = await import("@/lib/research");
    if (b.action === "research_get") {
      const r = await R.researchFor(d.id);
      const pick = (x: { latest: { status: string; createdAt: Date; error: string | null } | null; done: { data: unknown; finishedAt: Date | null } | null }) =>
        ({ status: x.latest?.status ?? "none", startedAt: x.latest?.createdAt ?? null, error: x.latest?.error ?? null, finishedAt: x.done?.finishedAt ?? null, data: x.done?.data ?? null });
      const k = s(b.kind, 20);
      return ({ deal: d.company, ...(k ? { [k]: pick((r as unknown as Record<string, Parameters<typeof pick>[0]>)[k === "dd_ai" ? "dd" : k]) } : { investors: pick(r.investors), competitive: pick(r.competitive), dd: { ...pick(r.dd), sheet: r.dd.sheet } }) });
    }
    const kind = s(b.kind, 20) as import("@/lib/research").JobKind;
    if (![...R.RESEARCH_KINDS, "peers"].includes(kind)) return ({ error: "kind is investors, competitive, dd_ai, outreach, pack or peers." });
    const team = await deskMembers();
    const by = team.find((u) => u.role === "admin") ?? team[0];
    const run = await R.queueRun(d.id, kind, { id: by.id, name: "Assistant" });
    if (!run) return ({ ok: true, queued: true, note: "Already queued." });
    return ({ ok: true, queued: kind, deal: d.company, runId: run, note: "The research assistant runs it on its next weekday-morning run (or now, if this is that run: read ai_jobs)." });
  }
  // The research assistant's queue. The site makes no AI calls for research or peer drafts; the scheduled assistant does them.
  // { action: "ai_jobs", limit? } — waiting requests, oldest first: [{ id, kind, label, company, requestedBy, requestedAt,
  //   job: { system, prompt, maxSearches } }] and how many wait in all. Do each job exactly as its system text says.
  // { action: "ai_job_save", id, data } — the answer (one JSON object, as the job asks) for one request; it is checked and
  //   stored as the deal's research (or the room's peer comparison draft). { action: "ai_job_save", id, error } marks it failed.
  if (b.action === "ai_jobs") {
    const R = await import("@/lib/research");
    return R.queuedJobs(Math.min(10, Math.max(1, Number(b.limit) || 6)));
  }
  if (b.action === "ai_job_save") {
    const R = await import("@/lib/research");
    const id = Number(b.id);
    if (!Number.isInteger(id) || id <= 0) return ({ error: "Give the job id." });
    if (b.error) { await R.failJob(id, `Research assistant: ${s(b.error, 400)}`); return ({ ok: true, id, failed: true }); }
    const team = await deskMembers();
    const by = team.find((u) => u.role === "admin") ?? team[0];
    return R.saveJob(id, b.data, { id: by.id, name: "Assistant" });
  }
  // { action: "sell_sheet" } — every live pre-IPO deal with the numbers a salesperson needs (terms, price, financials,
  // multiples), for the desk's sell sheet. Desk only; read-only.
  if (b.action === "sell_sheet") {
    const all = (await deskDeals()).filter((d) => !d.listed && !d.debt && !d.land && !d.ipoOnly && d.pipelineStage !== "archived");
    return ({ deals: all.map((d) => { const r = d.room; return {
      id: d.id, company: d.company, sector: d.title, category: d.category, board: d.board, issue: d.issue, priority: d.priority, stage: d.pipelineStage,
      published: d.published, phase: d.phase, headline: d.headline, roundLabel: d.roundLabel, roundCr: d.roundCr, preMoney: d.preMoney, peLabel: d.peLabel,
      minTicket: d.minTicket, listingLabel: d.listingLabel, listingMonth: d.listingMonth, listingNote: d.listingNote, dataRoom: d.dataRoomUrl,
      round: r.round, ticket: r.ticket, committed: r.committed, fill: r.fill, stake: r.stake, fin: r.fin, pe: r.pe, multiples: r.multiples, snapshot: r.snapshot,
      terms: r.terms, scenario: r.scenario, price: r.interest?.price, sharesCr: r.interest?.sharesCr ?? r.scenario?.sharesCr, postCr: r.interest?.postCr ?? r.scenario?.postCr,
    }; }) });
  }
  // { action: "priority", company, priority: "p1"|"p2"|"p3"|"none" } — the desk's own priority on a deal (desk only).
  if (b.action === "priority") {
    const { isPriority, priorityLabel } = await import("@/lib/board");
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: `Name one deal (${s(b.company, 120)}).` });
    const v = b.priority === null || b.priority === "" || b.priority === "none" ? null : String(b.priority).toLowerCase();
    if (v !== null && !isPriority(v)) return ({ error: "priority is p1, p2, p3 or none." });
    const cur = (await deskDeals()).find((x) => x.id === d.id);
    if ((cur?.priority ?? null) === v) return ({ ok: true, company: d.company, unchanged: true });
    await db.update(deals).set({ priority: v }).where(eq(deals.id, d.id));
    await log(WHO, `Assistant set ${d.company} to ${priorityLabel(v) ?? "no priority"}${b.why ? ` (${s(b.why, 200)})` : ""}`, d.id, { entity: "deal", entityId: d.id, detail: { changes: { priority: [priorityLabel(cur?.priority) ?? "none", priorityLabel(v) ?? "none"] } } });
    return ({ ok: true, company: d.company, priority: priorityLabel(v) });
  }
  if (b.action === "listing") {
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const [cur] = (await deskDeals()).filter((x) => x.id === d.id);
    if (!cur || cur.listed || cur.debt) return ({ error: "Only pre-IPO deals have a target listing." });
    const set: Record<string, unknown> = {}, changes: Record<string, [unknown, unknown]> = {};
    const label = s(b.label, 60), month = s(b.month, 7), note = b.note === undefined ? undefined : s(b.note, 200);
    if (label) { set.listingLabel = label; changes.listingLabel = [cur.listingLabel, label]; }
    if (month) { if (!/^\d{4}-\d{2}$/.test(month)) return ({ error: "Month must be YYYY-MM." }); set.listingMonth = month; changes.listingMonth = [cur.listingMonth, month]; }
    if (note !== undefined) { set.listingNote = note || null; changes.listingNote = [cur.listingNote, note || null]; }
    if (b.board !== undefined) { const v = b.board === null || b.board === "" || b.board === "none" ? null : String(b.board); if (v !== null && !isBoard(v)) return ({ error: "board is main, sme or none." }); set.board = v; changes.board = [cur.board, v]; }
    if (b.issue !== undefined) { const v = b.issue === null || b.issue === "" || b.issue === "none" ? null : String(b.issue); if (v !== null && !isIssue(v)) return ({ error: "issue is primary, secondary, mixed or none." }); set.issue = v; changes.issue = [cur.issue, v]; }
    const months = Number(b.scenarioMonths);
    if (b.scenarioMonths !== undefined) {
      if (!Number.isInteger(months) || months < 1 || months > 120) return ({ error: "scenarioMonths must be a whole number of months." });
      if (!cur.room?.scenario) return ({ error: "This deal's room has no exit scenario." });
      set.room = { ...cur.room, scenario: { ...cur.room.scenario, months } }; changes["scenario.months"] = [cur.room.scenario.months, months];
    }
    if (!Object.keys(set).length) return ({ error: "Nothing to change." });
    await db.update(deals).set({ ...set, updatedAt: new Date() }).where(eq(deals.id, d.id));
    const { revalidateTag } = await import("next/cache");
    const { PUBLIC_TAG } = await import("@/lib/cache");
    revalidateTag(PUBLIC_TAG);
    await log(WHO, `Assistant updated the target listing of ${d.company}`, d.id, { entity: "deal", entityId: d.id, detail: { changes } });
    return ({ ok: true, company: d.company, changes });
  }
  // { action: "task_done", taskId? , match?, note? } — finishes an open task, by id or by a title fragment that matches one open task.
  if (b.action === "task_done") {
    const id = Number(b.taskId), m = s(b.match, 120).toLowerCase();
    const open = await db.select({ id: tasks.id, title: tasks.title, dealId: tasks.dealId, notes: tasks.notes }).from(tasks).where(eq(tasks.status, "open"));
    const hits = Number.isInteger(id) && id > 0 ? open.filter((t) => t.id === id) : m ? open.filter((t) => t.title.toLowerCase().includes(m)) : [];
    if (hits.length !== 1) return ({ error: hits.length ? `Several open tasks match: ${hits.map((t) => `#${t.id} ${t.title}`).join(" | ")}` : "No open task matches." });
    const t = hits[0], note = s(b.note, 500);
    await db.update(tasks).set({ status: "done", doneAt: new Date(), doneBy: WHO.name, ...(note ? { notes: [t.notes, note].filter(Boolean).join("\n") } : {}) }).where(eq(tasks.id, t.id));
    await log(WHO, `Assistant finished the task "${t.title}"${note ? `: ${note}` : ""}`, t.dealId, { entity: "task", entityId: t.id });
    return ({ ok: true, taskId: t.id, title: t.title });
  }
  // { action: "portfolio_list" } — portfolio companies (with holdings: the relay is Pratik's) and their value-add actions.
  // { action: "portfolio_set", company, holdingPct?, dealMatch?, contact?, owner?, note?, status?, sort? } — add or update a company.
  // { action: "portfolio_action", company, title, kind?, stage?, owner?, nextStep?, dueOn?, outcome?, note?, id? } — add a value-add
  //   action, or update one (matched by id, else by company + title). Kinds and stages: lib/stakes.ts.
  if (b.action === "portfolio_list") {
    const P = await import("@/lib/stakes");
    const team = await deskMembers();
    const nm = (id: number | null) => team.find((u) => u.id === id)?.name ?? null;
    return ({ companies: (await P.listPortfolio()).map((c) => ({ id: c.id, company: c.company, holdingPct: c.holdingPct, status: c.status, owner: nm(c.ownerId), contact: c.contact, note: c.note,
      deals: c.deals.map((d) => `#${d.id} ${d.company}`), actions: c.actions.map((a) => ({ id: a.id, title: a.title, kind: a.kind, stage: a.stage, owner: nm(a.ownerId), nextStep: a.nextStep, dueOn: a.dueOn, outcome: a.outcome })) })),
      kinds: P.PORTFOLIO_KINDS.map((k) => k.id), stages: P.PORTFOLIO_STAGES.map((x) => x.id) });
  }
  if (b.action === "portfolio_set" || b.action === "portfolio_action") {
    const P = await import("@/lib/stakes");
    const { portfolioCompanies, portfolioActions } = await import("@/db/schema");
    const team = await deskMembers();
    const pick = (v: unknown) => { const w = s(v, 80).toLowerCase(); const m = w ? team.filter((u) => u.name.toLowerCase().includes(w)) : []; return m.length === 1 ? m[0] : null; };
    const has = (k: string) => b[k] !== undefined;
    if (b.action === "portfolio_set") {
      const name = s(b.company, 200);
      if (!name) return ({ error: "Give company." });
      const found = await P.findPortfolio(name);
      if (found === "ambiguous") return ({ error: "Several portfolio companies match; use the full name or #id." });
      const pct = has("holdingPct") ? (b.holdingPct === null || b.holdingPct === "" ? null : Number(b.holdingPct)) : undefined;
      if (pct !== undefined && pct !== null && !(pct >= 0 && pct <= 100)) return ({ error: "holdingPct must be 0–100." });
      const vals = { ...(pct !== undefined ? { holdingPct: pct } : {}), ...(has("dealMatch") ? { dealMatch: s(b.dealMatch, 120) || null } : {}), ...(has("contact") ? { contact: s(b.contact, 300) || null } : {}),
        ...(has("note") ? { note: s(b.note, 4000) || null } : {}), ...(has("status") ? { status: s(b.status, 20) === "exited" ? "exited" : "active" } : {}), ...(has("sort") ? { sort: Number(b.sort) || 100 } : {}),
        ...(has("owner") ? { ownerId: pick(b.owner)?.id ?? null } : {}) };
      if (found) {
        await db.update(portfolioCompanies).set({ ...vals, ...(has("newName") && s(b.newName, 200) ? { company: s(b.newName, 200) } : {}), updatedAt: new Date() }).where(eq(portfolioCompanies.id, found.id));
        await log(WHO, `Assistant updated the portfolio company ${found.company}`, null, { entity: "portfolio", entityId: found.id });
        return ({ ok: true, updated: true, id: found.id, company: found.company });
      }
      const [row] = await db.insert(portfolioCompanies).values({ company: name, ...vals }).returning({ id: portfolioCompanies.id });
      await log(WHO, `Assistant added ${name} to the portfolio`, null, { entity: "portfolio", entityId: row.id });
      return ({ ok: true, added: true, id: row.id, company: name });
    }
    const co = await P.findPortfolio(s(b.company, 200));
    if (!co || co === "ambiguous") return ({ error: co ? "Several portfolio companies match; use the full name or #id." : "No portfolio company by that name." });
    const title = s(b.title, 300);
    const id = Number(b.id);
    const [prev] = Number.isInteger(id) && id > 0 ? await db.select().from(portfolioActions).where(eq(portfolioActions.id, id))
      : title ? await db.select().from(portfolioActions).where(and(eq(portfolioActions.portfolioId, co.id), sql`lower(${portfolioActions.title}) = ${title.toLowerCase()}`)) : [];
    if (!prev && !title) return ({ error: "Give title." });
    const kind = s(b.kind, 20), stage = s(b.stage, 20);
    if (kind && !P.isPortfolioKind(kind)) return ({ error: `kind is one of ${P.PORTFOLIO_KINDS.map((k) => k.id).join(", ")}` });
    if (stage && !P.isPortfolioStage(stage)) return ({ error: `stage is one of ${P.PORTFOLIO_STAGES.map((k) => k.id).join(", ")}` });
    const owner = has("owner") ? pick(b.owner) : null;
    if (has("owner") && !owner) return ({ error: "owner must name one desk member." });
    const due = s(b.dueOn, 10);
    const vals = { ...(title ? { title } : {}), ...(kind ? { kind } : {}), ...(stage ? { stage } : {}), ...(owner ? { ownerId: owner.id } : {}),
      ...(has("nextStep") ? { nextStep: s(b.nextStep, 1000) || null } : {}), ...(has("dueOn") ? { dueOn: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null } : {}),
      ...(has("outcome") ? { outcome: s(b.outcome, 2000) || null } : {}), ...(has("note") ? { note: s(b.note, 4000) || null } : {}) };
    const closed = stage === "done" || stage === "dropped";
    if (prev) {
      await db.update(portfolioActions).set({ ...vals, updatedAt: new Date(), ...(has("dueOn") && vals.dueOn !== prev.dueOn ? { remindedOn: null } : {}),
        ...(stage ? { doneAt: closed ? prev.doneAt ?? new Date() : null } : {}) }).where(eq(portfolioActions.id, prev.id));
      await log(WHO, `Assistant updated the ${co.company} action "${vals.title ?? prev.title}"${stage && stage !== prev.stage ? ` (${P.stageName(prev.stage)} → ${P.stageName(stage)})` : ""}`, null, { entity: "portfolio_action", entityId: prev.id });
      return ({ ok: true, updated: true, id: prev.id, company: co.company });
    }
    const by = team.find((u) => u.role === "admin") ?? team[0];
    const [row] = await db.insert(portfolioActions).values({ portfolioId: co.id, title, kind: kind || "other", stage: stage || "identified", ownerId: owner?.id ?? co.ownerId ?? by?.id ?? null,
      nextStep: vals.nextStep ?? null, dueOn: vals.dueOn ?? null, outcome: vals.outcome ?? null, note: vals.note ?? null, createdBy: WHO.name, doneAt: closed ? new Date() : null }).returning({ id: portfolioActions.id });
    await log(WHO, `Assistant added a ${co.company} action: "${title}"`, null, { entity: "portfolio_action", entityId: row.id });
    return ({ ok: true, added: true, id: row.id, company: co.company });
  }
  // { action: "deal_rename", company, newName } — corrects a deal's company name: the deal, its headline, and the titles and
  // notes of its open tasks (where the old name appears). History and desk notes keep what they said; a desk note records the change.
  if (b.action === "deal_rename") {
    const d = await findDeal(s(b.company, 200)), to = s(b.newName, 200);
    if (!d || d === "ambiguous") return ({ error: "Name one deal (or use #id)." });
    if (!to) return ({ error: "Give newName." });
    const from = d.company, swap = (v: string | null) => (v ? v.split(from).join(to) : v);
    await db.update(deals).set({ company: to, headline: sql`replace(${deals.headline}, ${from}, ${to})` }).where(eq(deals.id, d.id));
    const open = await db.select({ id: tasks.id, title: tasks.title, notes: tasks.notes }).from(tasks).where(and(eq(tasks.dealId, d.id), eq(tasks.status, "open")));
    let n = 0;
    for (const t of open) if (t.title.includes(from) || (t.notes ?? "").includes(from)) { await db.update(tasks).set({ title: swap(t.title)!, notes: swap(t.notes) }).where(eq(tasks.id, t.id)); n++; }
    await db.insert(deskNotes).values({ dealId: d.id, body: `Company name corrected: ${from} → ${to}.`, userId: null, who: WHO.name }).catch(() => 0);
    await log(WHO, `Assistant renamed the deal ${from} to ${to}`, d.id, { entity: "deal", entityId: d.id });
    return ({ ok: true, id: d.id, from, to, tasksUpdated: n });
  }
  // { action: "task_due", taskId, dueOn: "YYYY-MM-DD" } — moves an open task's due date.
  if (b.action === "task_due") {
    const id = Number(b.taskId), due = s(b.dueOn, 10);
    if (!Number.isInteger(id) || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return ({ error: "Give taskId and dueOn as YYYY-MM-DD." });
    const [t] = await db.select({ id: tasks.id, title: tasks.title, dueOn: tasks.dueOn, status: tasks.status }).from(tasks).where(eq(tasks.id, id));
    if (!t || t.status !== "open") return ({ error: "No open task with that id." });
    await db.update(tasks).set({ dueOn: due }).where(eq(tasks.id, id));
    await log(WHO, `Assistant moved the due date of "${t.title}" from ${t.dueOn ?? "none"} to ${due}`, null, { entity: "task", entityId: id });
    return ({ ok: true, taskId: id, from: t.dueOn, to: due });
  }
  // { action: "tasks_reassign", from, to, except?, ids?, dryRun? } — moves every open task assigned to one desk member to another,
  // leaving out tasks whose title, notes or deal name contain `except` (case-insensitive). dryRun lists them only.
  if (b.action === "tasks_reassign") {
    const team = await deskMembers();
    const pick = (v: unknown) => { const w = s(v, 80).toLowerCase(); const m = w ? team.filter((u) => u.name.toLowerCase().includes(w)) : []; return m.length === 1 ? m[0] : null; };
    const from = pick(b.from), to = pick(b.to);
    if (!from || !to || from.id === to.id) return ({ error: "Name two different desk members in from and to." });
    const ex = s(b.except, 80).toLowerCase();
    const open = await db.select({ id: tasks.id, title: tasks.title, notes: tasks.notes, dueOn: tasks.dueOn, company: deals.company }).from(tasks)
      .leftJoin(deals, eq(deals.id, tasks.dealId)).where(and(eq(tasks.status, "open"), eq(tasks.assigneeId, from.id)));
    const kept = ex ? open.filter((t) => [t.title, t.notes, t.company].some((x) => (x ?? "").toLowerCase().includes(ex))) : [];
    const only = Array.isArray(b.ids) ? new Set((b.ids as unknown[]).map(Number)) : null;   // optional: just these task ids
    const move = open.filter((t) => !kept.includes(t) && (!only || only.has(t.id)));
    const brief = (l: typeof open) => l.map((t) => ({ id: t.id, title: t.title, deal: t.company, dueOn: t.dueOn }));
    if (!b.dryRun && move.length) {
      await db.update(tasks).set({ assigneeId: to.id }).where(inArray(tasks.id, move.map((t) => t.id)));
      for (const t of move) await log(WHO, `Assistant reassigned the task "${t.title}" from ${from.name} to ${to.name}`, null, { entity: "task", entityId: t.id });
    }
    return ({ ok: true, dryRun: !!b.dryRun, from: from.name, to: to.name, moved: brief(move), kept: brief(kept) });
  }
  // { action: "investor_add", name, type?, contactName?, email?, phone?, city?, ticket?, website?, notes?, addedBy? } —
  // an investor the desk is in touch with, added as an approved desk office (no account, no email). Private to the
  // desk member named in addedBy (default: the super admin), like a hand-added investor.
  if (b.action === "investor_add") {
    const name = s(b.name, 200);
    if (name.length < 2) return ({ error: "Give the investor's name." });
    const team = await deskMembers();
    const want = s(b.addedBy, 80).toLowerCase();
    const by = want ? team.filter((u) => u.name.toLowerCase().includes(want)) : team.filter((u) => u.role === "admin");
    if (by.length < 1) return ({ error: "Name one desk member in addedBy." });
    const owner = by[0];
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s(b.email, 200)) ? s(b.email, 200).toLowerCase() : "";
    const same = await db.select({ id: offices.id, name: offices.name }).from(offices)
      .where(email ? eq(offices.contactEmail, email) : sql`lower(${offices.name}) = ${name.toLowerCase()}`);
    if (same.length) return ({ exists: true, id: same[0].id, name: same[0].name });
    const t = s(b.type, 40).toLowerCase();
    const investorType = /family/.test(t) ? "family_office" : /fund|aif|pms/.test(t) ? "fund" : /partner|broker|wealth/.test(t) ? "broker" : "individual";
    const [row] = await db.insert(offices).values({
      name, investorType, origin: "desk", approval: "approved", approvedAt: new Date(), status: "registered",
      contactName: s(b.contactName, 160) || null, contactEmail: email || null, contactPhone: s(b.phone, 40) || null,
      city: s(b.city, 120) || null, ticket: s(b.ticket, 80) || null, website: s(b.website, 300) || null, notes: s(b.notes, 4000) || null,
      addedBy: owner.name, addedById: owner.id, source: { s: "desk", m: "added by the assistant" },
    }).returning({ id: offices.id });
    await log(WHO, `Assistant added the investor ${name} for ${owner.name} (no registration link sent)`, null, { entity: "investor", entityId: row.id, officeId: row.id });
    return ({ ok: true, id: row.id, name, addedFor: owner.name });
  }
  // { action: "listed_add", company, dealType?, side?, sizeCr?, exchange?, ticker?, sector?, summary?, owner? } — adds a
  // listed-company deal to After the Bell (desk only; never on the site), as Pratik asks.
  if (b.action === "listed_add") {
    const company = s(b.company, 200);
    if (company.length < 2) return ({ error: "Give the company's name." });
    const { LISTED_TYPES } = await import("@/lib/stages");
    const dealType = LISTED_TYPES.find((t) => t.toLowerCase() === s(b.dealType, 40).toLowerCase()) ?? "Other";
    const side = ["Buy side", "Sell side", "Both"].find((t) => t.toLowerCase() === s(b.side, 20).toLowerCase());
    const size = parseFloat(String(b.sizeCr ?? "").replace(/[₹,\s]/g, ""));
    const info = { dealType, ...(side ? { side } : {}), ...(s(b.exchange, 60) ? { exchange: s(b.exchange, 60) } : {}),
      ...(s(b.ticker, 30) ? { ticker: s(b.ticker, 30).toUpperCase() } : {}), ...(s(b.sector, 120) ? { sector: s(b.sector, 120) } : {}),
      sizeCr: isFinite(size) && size > 0 ? size : null };
    const team = await deskMembers();
    const want = s(b.owner, 80).toLowerCase();
    const owner = (want ? team.filter((u) => u.name.toLowerCase().includes(want)) : team.filter((u) => u.role === "admin"))[0];
    const slug = `atb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const [row] = await db.insert(deals).values({
      slug, company, title: info.sector || "Listed company", category: dealType, headline: s(b.summary, 600),
      listingLabel: [info.exchange, info.ticker].filter(Boolean).join(": ") || "Listed", phase: "preparing", listed: true, listedInfo: info, sort: 500,
      pipelineStage: "sourced", stageAt: new Date(), ownerId: owner?.id ?? null,
      room: { lede: "", why: "", round: "", ticket: "", snapshot: [], risks: [], feed: [], multiples: [], terms: [], path: [], checks: [], mine: [], interest: { min: 0, max: 0, step: 0, def: 0, note: "" }, alerts: [], passReasons: [] },
    }).returning({ id: deals.id });
    await log(WHO, `Assistant added the listed company ${company} (After the Bell)`, row.id, { entity: "deal", entityId: row.id });
    return ({ ok: true, id: row.id, company });
  }
  // { action: "listed_update", company, dealType?, side?, sizeCr?, price?, headline? } — edits an After the Bell deal's terms.
  if (b.action === "listed_update") {
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const cur = (await deskDeals()).find((x) => x.id === d.id);
    if (!cur?.listed) return ({ error: "Only After the Bell deals." });
    const { LISTED_TYPES } = await import("@/lib/stages");
    const info = { ...(cur.listedInfo ?? {}) };
    if (b.dealType !== undefined) { const t = LISTED_TYPES.find((x) => x.toLowerCase() === s(b.dealType, 40).toLowerCase()); if (!t) return ({ error: `dealType is one of ${LISTED_TYPES.join(", ")}.` }); info.dealType = t; }
    if (b.side !== undefined) { const v = ["Buy side", "Sell side", "Both"].find((x) => x.toLowerCase() === s(b.side, 20).toLowerCase()); if (!v) return ({ error: "side is Buy side, Sell side or Both." }); info.side = v; }
    if (b.sizeCr !== undefined) { const n = parseFloat(String(b.sizeCr).replace(/[₹,\s]/g, "")); info.sizeCr = isFinite(n) && n > 0 ? n : null; }
    if (b.price !== undefined) info.price = s(b.price, 60) || undefined;
    const set: Record<string, unknown> = { listedInfo: info, updatedAt: new Date() };
    if (b.headline !== undefined) set.headline = s(b.headline, 600);
    await db.update(deals).set(set).where(eq(deals.id, d.id));
    await log(WHO, `Assistant updated the terms of ${d.company} (After the Bell)`, d.id, { entity: "deal", entityId: d.id, detail: { changes: { listedInfo: [JSON.stringify(cur.listedInfo ?? {}), JSON.stringify(info)] } } });
    return ({ ok: true, company: d.company, listedInfo: info });
  }
  // { action: "interest_move", from, to, name } — moves one investor on a deal's interest list to another deal (put on the
  // wrong one). Refused if the target deal already lists that name.
  if (b.action === "interest_move") {
    const { dealInterest } = await import("@/db/schema");
    const from = await findDeal(s(b.from, 120)), to = await findDeal(s(b.to, 120));
    if (!from || from === "ambiguous" || !to || to === "ambiguous") return ({ error: "Name one deal in from and one in to." });
    const name = s(b.name, 160).toLowerCase();
    const [row] = await db.select().from(dealInterest).where(and(eq(dealInterest.dealId, from.id), sql`lower(${dealInterest.name}) = ${name}`));
    if (!row) return ({ error: `${b.name} is not on ${from.company}'s interest list.` });
    const [dup] = await db.select({ id: dealInterest.id }).from(dealInterest).where(and(eq(dealInterest.dealId, to.id), sql`lower(${dealInterest.name}) = ${name}`));
    if (dup) return ({ error: `${to.company} already lists ${row.name}.` });
    await db.update(dealInterest).set({ dealId: to.id, updatedAt: new Date() }).where(eq(dealInterest.id, row.id));
    await log(WHO, `Assistant moved ${row.name} from ${from.company} to ${to.company}`, to.id, { entity: "interest", entityId: row.id });
    return ({ ok: true, name: row.name, from: from.company, to: to.company });
  }
  // { action: "remove_empty", id } — deletes a deal added twice or by mistake, only while it is unpublished and has no
  // history of any kind (no task, note, file, NDA, document, question, view or link). Anything else is refused.
  if (b.action === "remove_empty") {
    const id = Number(b.id);
    const d = Number.isInteger(id) && id > 0 ? (await deskDeals()).find((x) => x.id === id) : undefined;
    if (!d) return ({ error: "No deal with that id." });
    if (d.published) return ({ error: "Published deals are not removed." });
    const tables = ["ndas", "sign_codes", "documents", "questions", "calls", "interests", "passes", "deal_prefs", "desk_notes", "desk_files", "tasks", "deal_links", "deal_views", "broadcasts", "tickets", "ai_chats", "events", "deal_images"];
    const busy: string[] = [];
    for (const t of tables) {
      const r = await db.execute(sql.raw(`select count(*)::int as n from "${t}" where deal_id = ${id}`)) as unknown as { rows: { n: number }[] };
      if (Number(r.rows[0]?.n ?? 0)) busy.push(t);
    }
    const [{ p }] = (await db.execute(sql`select count(*)::int as p from users where promoter_deal_id = ${id}`) as unknown as { rows: { p: number }[] }).rows;
    if (busy.length || Number(p)) return ({ error: `Not empty: ${[...busy, ...(Number(p) ? ["promoter login"] : [])].join(", ")}.` });
    await db.delete(deals).where(eq(deals.id, id));
    await log(WHO, `Assistant removed the empty deal #${id}: ${d.company}`, null, { entity: "deal", entityId: id });
    return ({ ok: true, removed: id, company: d.company });
  }
  if (b.action === "stage") {
    const d = await findDeal(s(b.company, 120));
    const stage = asStage(s(b.stage, 20));
    if (!d || d === "ambiguous" || !stage) return ({ error: "Name one deal and a valid stage." });
    if (stage === d.stage) return ({ ok: true, unchanged: true });
    await db.update(deals).set({ pipelineStage: stage, stageAt: new Date(), updatedAt: new Date() }).where(eq(deals.id, d.id));
    await log(WHO, `Assistant moved ${d.company} from ${stageLabel(d.stage)} to ${stageLabel(stage)}${b.note ? `: ${s(b.note, 300)}` : ""}`, d.id,
      { entity: "deal", entityId: d.id, detail: { changes: { pipelineStage: [d.stage, stage] } } });
    return ({ ok: true, company: d.company, from: d.stage, to: stage });
  }
  // Deal sourcing (lib/prospects.ts): list what is already logged, add a find, or move one along.
  if (b.action === "prospects") return ({ ok: true, prospects: await prospectNames() });
  // { action: "prospect_details", status? } — the full rows (email sent, why it fits, contact) for writing follow-ups.
  if (b.action === "prospect_details") {
    const { prospects } = await import("@/db/schema");
    const st = s(b.status, 20) || "emailed";
    const rows = await db.select({ company: prospects.company, status: prospects.status, kind: prospects.kind, sector: prospects.sector, city: prospects.city,
      revenueCr: prospects.revenueCr, patCr: prospects.patCr, fy: prospects.fy, why: prospects.why, contactName: prospects.contactName, contactRole: prospects.contactRole,
      contactEmail: prospects.contactEmail, website: prospects.website, emailSubject: prospects.emailSubject, emailBody: prospects.emailBody, sends: prospects.sends,
      emailedAt: prospects.emailedAt, repliedAt: prospects.repliedAt, notes: prospects.notes }).from(prospects).where(eq(prospects.status, st));
    return ({ ok: true, count: rows.length, prospects: rows });
  }
  // The sourcing pool (lib/pool.ts): the next companies to check, and marking one skipped with the reason.
  // Loading the pool: rows as an array, or gzipped JSON in base64 so a large file fits in a few sealed requests.
  if (b.action === "pool_load") {
    let rows: PoolRow[] = [];
    try { rows = b.gz ? JSON.parse(gunzipSync(Buffer.from(String(b.gz), "base64"), { maxOutputLength: 4 * 1024 * 1024 }).toString("utf8")) : b.rows; } catch { return ({ error: "Unreadable rows." }); }
    if (!Array.isArray(rows) || rows.length > 1500) return ({ error: "Send at most 1,500 rows in one action." });
    let loaded = 0;
    for (let i = 0; i < rows.length; i += 400) loaded += await upsertPool(rows.slice(i, i + 400), s(b.source, 120) || "assistant");
    if (loaded) await log(WHO, `Assistant loaded ${loaded} companies into the sourcing pool`, null, { entity: "pool" });
    return ({ ok: true, loaded, pool: await poolStats() });
  }
  if (b.action === "pool_next") return ({ ok: true, pool: await poolStats(), companies: await poolNext(Number(b.n) || 40) });
  if (b.action === "pool_skip") return ({ ok: await poolMark(s(b.company, 200), `skipped: ${s(b.reason, 200) || "not a fit"}`) });
  if (b.action === "prospect") {
    const r = await addProspect(b, WHO.name);
    if ("ok" in r || "exists" in r) await poolMark(s(b.poolCompany, 200) || s(b.company, 200), "prospect");
    if ("ok" in r) await log(WHO, `Assistant found a prospect: ${s(b.company, 200)}`, null, { entity: "prospect", entityId: r.id });
    return r;
  }
  if (b.action === "prospect_update") {
    const r = await updateProspect(b, WHO.name);
    if ("ok" in r && r.from !== r.to) await log(WHO, `Assistant moved the prospect ${r.company} to ${r.to}${"taskId" in r ? " and added a call task" : ""}`, null, { entity: "prospect" });
    return r;
  }
  // The inbox, the debt book and the weekly scorecard (lib/agent-inbox.ts).
  if (b.action === "deal_check") return dealCheck(s(b.company, 120));
  if (b.action === "inbox") return deskInbox();
  if (b.action === "debt") return debtBook();
  if (b.action === "scorecard") return scorecard();
  // Day report setup: who must send one, who receives it, the cut-off, and who sent today's reports.
  if (b.action === "report_settings") {
    const { reportSettings, deskPeople, reportLog } = await import("@/lib/day-report");
    const [cfg, ppl] = await Promise.all([reportSettings(), deskPeople()]);
    const day = istDay(), log = await reportLog(day, day);
    return ({ ...cfg, from: ppl.filter((p) => cfg.from.includes(p.id)).map((p) => ({ id: p.id, name: p.name })),
      desk: ppl.map((p) => ({ id: p.id, name: p.name, role: p.role })), today: [...log.entries()].map(([k, v]) => ({ k, at: v.at })) });
  }
  // Which secondaries are on the site, and their names: {names: {milk: "…"}}. Send {} to take the section down.
  if (b.action === "secondaries") {
    const { SECONDARY_IDS } = await import("@/lib/secondaries");
    const { settings } = await import("@/db/schema");
    const given = b.names && typeof b.names === "object" ? (b.names as Record<string, unknown>) : null;
    if (!given) return ({ ok: false, error: "names is required" });
    const clean = Object.fromEntries(SECONDARY_IDS.filter((id) => typeof given[id] === "string" && given[id]).map((id) => [id, s(given[id], 80)]));
    const value = JSON.stringify(clean), db = await getDb();
    await db.insert(settings).values({ key: "secondaries", value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    await log(WHO, `Set the secondaries shown on the site: ${Object.keys(clean).length}`);
    try { const { revalidateTag } = await import("next/cache"); const { PUBLIC_TAG } = await import("@/lib/cache"); revalidateTag(PUBLIC_TAG); } catch { /* outside a request */ }
    return ({ ok: true, shown: Object.keys(clean) });
  }
  // { action: "secondary_terms", id: "milk", val?: "8,268", price?: "1,250", lot?: "100 shares", asOf?: "28 Dec 2026" } — the indicative valuation
  // (₹ crore, shown on the public pages), the price per share (kept for the desk, not shown) and the lot the desk
  // chooses to show on a name's card and page. Send the id alone to take them off. Never the seller.
  if (b.action === "secondary_terms") {
    const { SECONDARY_IDS, parseTerms } = await import("@/lib/secondaries");
    const { settings } = await import("@/db/schema");
    const id = s(b.id, 20);
    if (!SECONDARY_IDS.includes(id)) return ({ error: "Unknown id." });
    const db = await getDb();
    const [row] = await db.select().from(settings).where(eq(settings.key, "secondary_terms"));
    const map = parseTerms(row?.value);
    const next = { price: s(b.price, 20), val: s(b.val, 20), lot: s(b.lot, 30), asOf: s(b.asOf, 20) };
    if (next.price || next.val || next.lot) map[id] = next; else delete map[id];
    const value = JSON.stringify(map);
    await db.insert(settings).values({ key: "secondary_terms", value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    await log(WHO, `${map[id] ? "Set" : "Removed"} the indicative terms on a secondary (${id})`);
    try { const { revalidateTag } = await import("next/cache"); const { PUBLIC_TAG } = await import("@/lib/cache"); revalidateTag(PUBLIC_TAG); } catch { /* outside a request */ }
    return ({ ok: true, id, shown: map[id] ?? null });
  }
  // { action: "secondary_facts", id: "milk", about, rows: [["Founded", "2015"], …], listing, asOf, sources } — what the name's page says
  // about the company, from public news only. Send the id alone to take it off. Never the seller's figures, never the seller.
  if (b.action === "secondary_facts") {
    const { SECONDARY_IDS, parseFacts } = await import("@/lib/secondaries");
    const { settings } = await import("@/db/schema");
    const id = s(b.id, 20);
    if (!SECONDARY_IDS.includes(id)) return ({ error: "Unknown id." });
    const db = await getDb();
    const [row] = await db.select().from(settings).where(eq(settings.key, "secondary_facts"));
    const map = parseFacts(row?.value);
    const next = parseFacts(JSON.stringify({ [id]: { about: b.about, rows: b.rows, listing: b.listing, asOf: b.asOf, sources: b.sources } }))[id];
    if (next) map[id] = next; else delete map[id];
    const value = JSON.stringify(map);
    await db.insert(settings).values({ key: "secondary_facts", value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    await log(WHO, `${next ? "Set" : "Removed"} the company facts on a secondary (${id})`);
    try { const { revalidateTag } = await import("next/cache"); const { PUBLIC_TAG } = await import("@/lib/cache"); revalidateTag(PUBLIC_TAG); } catch { /* outside a request */ }
    return ({ ok: true, id, shown: next ?? null });
  }
  // { action: "secondary_logo", id: "milk", url: "https://…", dark?: true } — puts the company's own logo, read once from its own
  // website, on its card; dark sets a dark plate behind a white logo. An empty url takes the logo off. Where the site draws
  // its logo inside the page, not as a file, give the drawing itself as svg: "<svg …>" (a picture only, under 300 KB).
  if (b.action === "secondary_logo") {
    const { SECONDARY_IDS } = await import("@/lib/secondaries");
    const { settings, dealImages } = await import("@/db/schema");
    const { fetchLogo, svgOk } = await import("@/lib/logo-fetch");
    const id = s(b.id, 20), url = s(b.url, 500), svg = typeof b.svg === "string" ? b.svg.trim() : "";
    if (!SECONDARY_IDS.includes(id)) return ({ error: "Unknown id." });
    if (!url && svg && (svg.length > 300_000 || !svg.startsWith("<svg") || !svgOk(svg))) return ({ error: "That SVG is too large or holds more than a drawing." });
    const got = url ? await fetchLogo(url) : svg ? { mime: "image/svg+xml", data: Buffer.from(svg, "utf8").toString("base64"), bytes: Buffer.byteLength(svg) } : null;
    if (got && "error" in got) return ({ error: got.error });
    const db = await getDb();
    const [row] = await db.select().from(settings).where(eq(settings.key, "secondary_logos"));
    const map = JSON.parse(row?.value || "{}") as Record<string, { img: number; dark: boolean }>;
    if (got) map[id] = { img: (await db.insert(dealImages).values({ dealId: 0, mime: got.mime, data: got.data }).returning({ id: dealImages.id }))[0].id, dark: b.dark === true };
    else delete map[id];
    const value = JSON.stringify(map);
    await db.insert(settings).values({ key: "secondary_logos", value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    await log(WHO, `${got ? "Set" : "Removed"} a logo on the secondaries (${id})`);
    try { const { revalidateTag } = await import("next/cache"); const { PUBLIC_TAG } = await import("@/lib/cache"); revalidateTag(PUBLIC_TAG); } catch { /* outside a request */ }
    return ({ ok: true, logos: map, mime: got?.mime, bytes: got?.bytes });
  }
  // { action: "emailer_send", campaign: "desk-jan-2027", subject, html (with {{GREETING}}), recipients: [{ email, greeting }] }
  // sends a one-off emailer from desk@beforethebell.in, one email per address, at most 40 a call; an address already
  // sent this campaign is skipped. Only ever called after Pratik has approved the email, the list and the send.
  if (b.action === "emailer_send") {
    const { sendEmailer } = await import("@/lib/emailer");
    const list = Array.isArray(b.recipients) ? b.recipients.map((r: Record<string, unknown>) => ({ email: s(r?.email, 200), greeting: s(r?.greeting, 80) })) : [];
    const out = await sendEmailer({ campaign: s(b.campaign, 50), subject: s(b.subject, 200), html: String(b.html ?? ""), recipients: list });
    if ("ok" in out && out.sent) await log(WHO, `Emailer ${out.campaign}: sent ${out.sent} (${out.total} so far)`);
    return out;
  }
  // { action: "emailer_stats", campaign, refresh?: true } — delivery, opens, clicks, visits, registrations and enquiries for one emailer.
  if (b.action === "emailer_stats") {
    const { emailerStats, emailerCampaigns } = await import("@/lib/emailer");
    if (!b.campaign) return ({ campaigns: await emailerCampaigns() });
    return await emailerStats(s(b.campaign, 50), b.refresh === true) as unknown as Record<string, unknown>;
  }
  // { action: "emailer_mark", campaign, events: [{ email, event }] } — records the delivered / opened / clicked / bounced /
  // suppressed state the mail service's dashboard shows, when the site's key cannot read reports itself.
  if (b.action === "emailer_mark") {
    const { markEmailer } = await import("@/lib/emailer");
    if (!b.campaign || !Array.isArray(b.events)) return ({ error: "campaign and events are needed" });
    return await markEmailer(s(b.campaign, 50), b.events as { email?: string; event?: string }[]) as unknown as Record<string, unknown>;
  }
  // { action: "indexnow", paths?: ["/secondaries", …] } — tells Bing and the other IndexNow search engines that pages have
  // changed, so they are crawled soon. With no paths it sends the price board, every name's page and the guides.
  // Google does not take IndexNow; it reads the sitemap.
  if (b.action === "indexnow") {
    const { listSecondaries } = await import("@/lib/secondaries");
    const { INVESTOR_GUIDES } = await import("@/lib/investor-guides");
    const { SITE_URL } = await import("@/lib/site");
    const KEY = "d499b03ea0f067af14eecdb5d6c221a3"; // public/<KEY>.txt
    const given = Array.isArray(b.paths) ? b.paths.map((p) => s(p, 200)).filter((p) => p.startsWith("/")) : [];
    const paths = given.length ? given : ["/", "/secondaries", "/pre-ipo-investing", ...(await listSecondaries()).map((x) => `/secondaries/${x.slug}`), ...INVESTOR_GUIDES.map((g) => `/pre-ipo-investing/${g.slug}`)];
    try {
      const res = await fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ host: new URL(SITE_URL).host, key: KEY, keyLocation: `${SITE_URL}/${KEY}.txt`, urlList: paths.slice(0, 500).map((p) => SITE_URL + p) }) });
      await log(WHO, `Told search engines about ${paths.length} changed pages (IndexNow ${res.status})`);
      return ({ ok: res.ok, status: res.status, sent: paths.length });
    } catch (e) { return ({ error: `IndexNow did not answer: ${String(e).slice(0, 120)}` }); }
  }
  // { action: "deal_logo", company, url } — the company's own logo, read once from its own website, in place of the 3D picture.
  // It shows only while the company's name is open to everyone. An empty url takes it off.
  if (b.action === "deal_logo") {
    const { settings, dealImages } = await import("@/db/schema");
    const { fetchLogo } = await import("@/lib/logo-fetch");
    const d = await findDeal(s(b.company, 120)), url = s(b.url, 500);
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const got = url ? await fetchLogo(url) : null;
    if (got && "error" in got) return ({ error: got.error });
    const db = await getDb();
    const [row] = await db.select().from(settings).where(eq(settings.key, "deal_logos"));
    const map = JSON.parse(row?.value || "{}") as Record<string, number>;
    if (got) map[d.id] = (await db.insert(dealImages).values({ dealId: 0, mime: got.mime, data: got.data }).returning({ id: dealImages.id }))[0].id;
    else delete map[d.id];
    const value = JSON.stringify(map);
    await db.insert(settings).values({ key: "deal_logos", value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    await log(WHO, `${got ? "Set" : "Removed"} the logo of ${d.company}`, d.id, { entity: "deal", entityId: d.id });
    try { const { revalidateTag } = await import("next/cache"); const { PUBLIC_TAG } = await import("@/lib/cache"); revalidateTag(PUBLIC_TAG); } catch { /* outside a request */ }
    return ({ ok: true, company: d.company, mime: got?.mime, bytes: got?.bytes });
  }
  // { action: "public_name", company, on: true|false } — whether everyone may see this company's name. Pure secondaries only.
  if (b.action === "public_name") {
    const { nameMayOpen, parseIds } = await import("@/lib/public-name");
    const { settings } = await import("@/db/schema");
    const d = await findDeal(s(b.company, 120));
    if (!d || d === "ambiguous") return ({ error: "Name one deal." });
    const cur = (await deskDeals()).find((x) => x.id === d.id);
    if (typeof b.on !== "boolean" || !cur) return ({ error: "on must be true or false." });
    if (b.on && (!nameMayOpen(cur) || cur.listed)) return ({ error: "Only an unlisted, all-secondary round may show its name to everyone." });
    const db = await getDb();
    const [row] = await db.select().from(settings).where(eq(settings.key, "public_names"));
    const ids = parseIds(row?.value).filter((x) => x !== d.id);
    if (b.on) ids.push(d.id);
    const value = JSON.stringify(ids);
    await db.insert(settings).values({ key: "public_names", value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    await log(WHO, `${b.on ? "Opened" : "Hid"} the name of ${d.company} ${b.on ? "to everyone" : "from visitors"} on the site`, d.id, { entity: "deal", entityId: d.id });
    try { const { revalidateTag } = await import("next/cache"); const { PUBLIC_TAG } = await import("@/lib/cache"); revalidateTag(PUBLIC_TAG); } catch { /* outside a request */ }
    return ({ ok: true, company: d.company, public: b.on });
  }
  if (b.action === "prep") return prepList();
  if (b.action === "offices_new") return newOffices();
  if (b.action === "listed") return listedBook();
  if (b.action === "compliance") return complianceGaps();
  if (b.action === "book_export") return (await import("@/lib/agent-export")).bookExport(b);
  // Moving the database between regions (lib/db-move.ts): loaded only when asked for.
  if (typeof b.action === "string" && b.action.startsWith("dbmove_")) return (await import("@/lib/db-move")).moveAction(b);
  const r = (await inboxAction(b)) ?? (await booksAction(b));
  if (r) {
    const l = r.log as { text: string; dealId: number | null } | undefined;
    if (l) { await log(WHO, l.text, l.dealId); delete r.log; }
    return r;
  }
  return ({ error: "Unknown action." });
}
