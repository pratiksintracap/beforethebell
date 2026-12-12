// The deal pipeline: every deal on the desk (pre-IPO, listed and debt) by the desk's own stage. Desk only.
import { boardLabel, issueLabel, issueMatch, priorityLabel, priorityRank, PRIORITIES } from "@/lib/board";
import { requireDesk } from "@/lib/auth";
import { can, isSuper } from "@/lib/perm";
import { listPortfolio } from "@/lib/stakes";
import { deskDeals, deskMembers, listTasks } from "@/lib/desk";
import { setDealStage } from "@/lib/desk-actions";
import { ACTIVE_STAGES, DEAL_STAGES, dealHref } from "@/lib/stages";
import { fmtT } from "@/components/DeskBits";
import { interestFor, isWarm, who as interestWho } from "@/lib/deal-interest";

export const dynamic = "force-dynamic";

export default async function Board({ searchParams }: { searchParams: Promise<{ who?: string; kind?: string; view?: string; s?: string; lb?: string; is?: string; pr?: string; st?: string }> }) {
  const me = await requireDesk();
  const { who, kind, view, s: find = "", lb, is, pr, st } = await searchParams;
  const prOk = (d: { priority: string | null }) => !pr || (pr === "none" ? !d.priority : d.priority === pr);
  const isOk = (d: { issue: string | null; listed: boolean; debt: boolean; land: boolean }, v = is) => !v || (v === "none" ? !d.issue && !d.listed && !d.debt && !d.land : issueMatch(d.issue, v));
  const lbOk = (d: { board: string | null; listed: boolean; debt: boolean; land: boolean }, v = lb) => !v || (v === "none" ? !d.board && !d.listed && !d.debt && !d.land : d.board === v);
  const terms = find.toLowerCase().split(/\s+/).filter(Boolean);
  // Search: every word must appear somewhere in the deal's name, sector, type, headline, listing or debt terms.
  const hay = (d: (typeof all)[number]) => [d.company, d.title, d.category, d.headline, d.listingLabel, d.preMoney, JSON.stringify(d.debtInfo ?? {})].join(" ").toLowerCase();
  const board = view === "board";
  const [all, members, open, pf] = await Promise.all([deskDeals(), deskMembers(), listTasks({ status: "open", me }), listPortfolio()]);
  // Deals of our portfolio companies (matched by the company's deal-name match on the Portfolio page). Holdings: super admins only.
  const sup = isSuper(me);
  const pfOf = new Map<number, { company: string; pct: number | null }>();
  for (const c of pf) if (c.status !== "exited") for (const d of c.deals) pfOf.set(d.id, { company: c.company, pct: c.holdingPct });
  const pfPill = (id: number) => { const x = pfOf.get(id); return x ? <> <a href="/admin/portfolio" className="pill ok" title={`Portfolio company: ${x.company}`}>Portfolio{sup && x.pct != null ? ` · ${x.pct}%` : ""}</a></> : null; };
  const kindOk = (d: (typeof all)[number], k = kind) => !k || (k === "portfolio" ? pfOf.has(d.id) : k === "listed" ? d.listed : k === "debt" ? d.debt : k === "land" ? d.land : !d.listed && !d.debt && !d.land);
  const stages = st ? ACTIVE_STAGES.filter((x) => x.id === st) : ACTIVE_STAGES;
  const interest = await interestFor(all.map((d) => d.id));
  // Who is warm on a deal: interested or further, not passed. Names first, then a count of the rest.
  const warmLine = (id: number) => { const l = (interest.get(id) ?? []).filter((x) => isWarm(x.status)); const pitched = (interest.get(id) ?? []).filter((x) => x.status === "pitched").length;
    return l.length ? `${l.slice(0, 3).map(interestWho).join(", ")}${l.length > 3 ? ` +${l.length - 3}` : ""}` : pitched ? `${pitched} pitched, none warm yet` : ""; };
  const ownerFilter = who === "me" ? me.id : who === "none" ? null : who ? Number(who) : undefined;
  const list = all.filter((d) => (ownerFilter === undefined || d.ownerId === ownerFilter) && kindOk(d) && terms.every((t) => hay(d).includes(t)) && lbOk(d) && isOk(d) && prOk(d)).sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority));
  // Live deals in each book under the current owner filter and search (archived ones left out), for the type chips.
  const kindCount = (k: string) => all.filter((d) => d.pipelineStage !== "archived" && (ownerFilter === undefined || d.ownerId === ownerFilter) && terms.every((t) => hay(d).includes(t))
    && kindOk(d, k)).length;
  const name = new Map(members.map((m) => [m.id, m.name]));
  const work = can(me, "workflow");
  const q = (k: string, v: string) => { const p = new URLSearchParams(); if (who) p.set("who", who); if (kind) p.set("kind", kind); if (board) p.set("view", "board"); if (find) p.set("s", find); if (lb) p.set("lb", lb); if (is) p.set("is", is); if (pr) p.set("pr", pr); if (st) p.set("st", st); if (v) p.set(k, v); else p.delete(k); const s = p.toString(); return `/admin/board${s ? `?${s}` : ""}`; };
  const back = q("x", "");
  const archivedN = list.filter((d) => d.pipelineStage === "archived").length;
  return (
    <>
      <h1 style={{ fontSize: 30, margin: "6px 0 4px" }}>Deal pipeline</h1>
      <p className="fine" style={{ marginBottom: 10 }}>Every deal by the desk&apos;s own stage. Moving a card changes nothing on the site: publishing and opening a room stay in the deal itself.{archivedN ? <> <a href="/admin/deals#archived">Archived ({archivedN})</a> are kept on the Deals page.</> : null}</p>
      {/* One bar: search, view and exports. Then the two main tabs (book, stage). Owner, priority, listing and round sit in one row of dropdowns. */}
      <form action="/admin/board" className="adm-filter" role="search" style={{ alignItems: "center" }}>
        {[["who", who], ["kind", kind], ["view", board ? "board" : ""], ["lb", lb], ["is", is], ["pr", pr], ["st", st]].filter(([, v]) => v).map(([k, v]) => <input key={k} type="hidden" name={k!} value={v!} />)}
        <input type="search" name="s" defaultValue={find} placeholder="Search deals: name, sector, lender, terms…" aria-label="Search deals" style={{ flex: "1 1 240px", maxWidth: 380 }} />
        <button className="btn sm" type="submit">Search</button>
        {find && <><span className="fine">{list.length} match{list.length === 1 ? "" : "es"}</span> <a href={q("s", "")}>Clear</a></>}
        <span style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>
          {[["", "List"], ["board", "Board"]].map(([k, l]) => <a key={`v${k}`} href={q("view", k)} className={(view || "") === k ? "on" : ""}>{l}</a>)}
          <a href={`/admin/board/export${(() => { const p = new URLSearchParams(); if (who) p.set("who", who); if (kind) p.set("kind", kind); if (find) p.set("s", find); const x = p.toString(); return x ? `?${x}` : ""; })()}`} className="btn sm" download>Excel</a>
          <a href={`/admin/board/export${(() => { const p = new URLSearchParams(); if (who) p.set("who", who); if (kind) p.set("kind", kind); if (find) p.set("s", find); p.set("format", "pdf"); const x = p.toString(); return x ? `?${x}` : ""; })()}`} className="btn sm" download>PDF</a>
        </span>
      </form>
      <div className="adm-filter" aria-label="Book"><span className="fine" style={{ minWidth: 48 }}>Book</span>{[["", "All"], ["private", "Before the Bell"], ["listed", "After the Bell"], ["debt", "Debt"], ["land", "Land"], ["portfolio", "Portfolio cos."]].map(([k, l]) =>
        <a key={`k${k}`} href={q("kind", k)} className={(kind || "") === k ? "on" : ""}>{l} {kindCount(k)}</a>)}</div>
      <div className="adm-filter" aria-label="Stage"><span className="fine" style={{ minWidth: 48 }}>Stage</span>{[{ id: "", label: "All" }, ...ACTIVE_STAGES].map((x) =>
        <a key={`st${x.id}`} href={q("st", x.id)} className={(st || "") === x.id ? "on" : ""}>{x.label}{x.id ? ` ${list.filter((d) => d.pipelineStage === x.id).length}` : ""}</a>)}</div>
      <form action="/admin/board" className="adm-filter" style={{ alignItems: "center" }} aria-label="More filters">
        {[["kind", kind], ["view", board ? "board" : ""], ["s", find], ["st", st]].filter(([, v]) => v).map(([k, v]) => <input key={k} type="hidden" name={k!} value={v!} />)}
        <span className="fine" style={{ minWidth: 48 }}>Filter</span>
        <select name="who" defaultValue={who || ""} aria-label="Owner"><option value="">Any owner</option><option value="me">Mine</option><option value="none">No owner</option>{members.filter((m) => m.id !== me.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <select name="pr" defaultValue={pr || ""} aria-label="Priority"><option value="">Any priority</option>{PRIORITIES.map((x) => <option key={x.id} value={x.id}>{x.long}</option>)}<option value="none">No priority</option></select>
        <select name="lb" defaultValue={lb || ""} aria-label="Listing"><option value="">Any listing</option><option value="main">Main Board</option><option value="sme">SME</option><option value="none">Listing not decided</option></select>
        <select name="is" defaultValue={is || ""} aria-label="Round"><option value="">Any round</option><option value="primary">Primary</option><option value="secondary">Secondary</option><option value="none">Round not set</option></select>
        <button className="btn sm" type="submit">Apply</button>
        {(who || pr || lb || is || kind || st || find) && <a href="/admin/board">Clear all</a>}
      </form>
      {!board && <div className="pl-sections">
        {stages.map((s) => { const cs = list.filter((d) => d.pipelineStage === s.id); return (
          <section key={s.id} className={`pl-sec pl-${s.id}${cs.length ? "" : " empty"}`} aria-label={s.label}>
            <h2>{s.label} <em>{cs.length}</em>{!cs.length && <small className="fine"> · {s.hint}</small>}</h2>
            {cs.length > 0 && <div className="cmpwrap"><table className="cmp plain pl-table"><thead><tr><th>Deal</th><th>Type</th><th>Owner</th><th>Interest</th><th>Open tasks</th><th>In this stage since</th>{work && <th>Move to</th>}</tr></thead>
              <tbody>{cs.map((d) => { const t = open.filter((x) => x.dealId === d.id).length; return (
                <tr key={d.id}>
                  <th scope="row">{priorityLabel(d.priority) && <><span className={`pill pri ${d.priority}`}>{priorityLabel(d.priority)}</span> </>}<a href={dealHref(d)}>{d.company}</a>{pfPill(d.id)}<br />{d.listed ? <span className="pill">Listed · desk only</span> : d.debt ? <span className="pill">Debt · desk only</span> : d.land ? <span className="pill">Land · desk only</span> : d.published ? <span className="pill ok">On the site</span> : <span className="pill">Desk only</span>}</th>
                  <td>{d.listed ? [d.listedInfo?.dealType, d.listedInfo?.ticker].filter(Boolean).join(" · ") || "Listed company" : d.debt ? [d.debtInfo?.facility, d.debtInfo?.amountCr ? `₹${d.debtInfo.amountCr} Cr` : ""].filter(Boolean).join(" · ") || "Debt" : <>{d.category}{boardLabel(d.board) && <> <span className="pill">{boardLabel(d.board)}</span></>}{issueLabel(d.issue) && <> <span className="pill">{issueLabel(d.issue)}</span></>}</>}</td>
                  <td>{d.ownerId ? name.get(d.ownerId) ?? "—" : <span className="fine">No owner</span>}</td>
                  <td className="fine" style={{ maxWidth: 260 }}>{warmLine(d.id) ? <a href={`${dealHref(d)}#desk-interest`}>{warmLine(d.id)}</a> : "—"}</td>
                  <td>{t ? <a href={dealHref(d)}>{t}</a> : "—"}</td>
                  <td>{d.stageAt ? fmtT(d.stageAt) : "—"}</td>
                  {work && <td><form action={setDealStage} className="inline deal-move"><input type="hidden" name="id" value={d.id} /><input type="hidden" name="back" value={back} />
                    <label className="sr-only" htmlFor={`ss${d.id}`}>Stage for {d.company}</label>
                    <select id={`ss${d.id}`} name="stage" defaultValue={d.pipelineStage}>{DEAL_STAGES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                    <button className="btn sm" type="submit">Move</button></form></td>}
                </tr>); })}</tbody></table></div>}
          </section>); })}
      </div>}
      {board && <div className="pl-board deal-board">
        {stages.map((s) => { const cs = list.filter((d) => d.pipelineStage === s.id); return (
          <section key={s.id} className={`pl-col pl-${s.id}`} aria-label={s.label}>
            <header><b>{s.label}</b><em>{cs.length}</em></header>
            <ul>{cs.length ? cs.map((d) => { const t = open.filter((x) => x.dealId === d.id).length; return (
              <li key={d.id} className="pl-card">
                <div className="pl-top"><a href={dealHref(d)}><b>{d.company}</b></a>{pfPill(d.id)}{d.listed ? <span className="pill">Listed</span> : d.debt ? <span className="pill">Debt</span> : d.land ? <span className="pill">Land</span> : d.published ? <span className="pill ok">On the site</span> : <span className="pill">Desk only</span>}</div>
                <small className="fine">{d.listed ? [d.listedInfo?.dealType, d.listedInfo?.ticker].filter(Boolean).join(" · ") || "Listed company" : d.debt ? [d.debtInfo?.facility, d.debtInfo?.amountCr ? `₹${d.debtInfo.amountCr} Cr` : ""].filter(Boolean).join(" · ") || "Debt" : <>{d.category}{boardLabel(d.board) ? ` · ${boardLabel(d.board)}` : ""}{issueLabel(d.issue) ? ` · ${issueLabel(d.issue)}` : ""}</>}</small>
                <small className="fine">{d.ownerId ? name.get(d.ownerId) ?? "—" : "No owner"}{t ? ` · ${t} open task${t === 1 ? "" : "s"}` : ""}{d.stageAt ? ` · since ${fmtT(d.stageAt)}` : ""}</small>
                {warmLine(d.id) && <small className="fine">Interest: {warmLine(d.id)}</small>}
                {work && <form action={setDealStage} className="inline deal-move"><input type="hidden" name="id" value={d.id} /><input type="hidden" name="back" value={back} />
                  <label className="sr-only" htmlFor={`st${d.id}`}>Stage for {d.company}</label>
                  <select id={`st${d.id}`} name="stage" defaultValue={d.pipelineStage}>{DEAL_STAGES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                  <button className="btn sm" type="submit">Move</button></form>}
              </li>); }) : <li className="pl-empty">{s.hint}</li>}</ul>
          </section>); })}
      </div>}
    </>
  );
}
