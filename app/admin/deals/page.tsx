import { sql } from "drizzle-orm";
import { boardLabel, issueTag, priorityLabel, priorityRank } from "@/lib/board";
import { requireDesk } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listDeals } from "@/lib/deals";
import { createDeal, setDealPhase } from "@/lib/admin-actions";
import { PHASES } from "@/lib/phase";
import { PhaseTag } from "@/components/ui";
import { can } from "@/lib/perm";
import { offereeCounts, offereeLevel } from "@/lib/offerees";
import { OFFEREE_LIMIT } from "@/lib/investor";

export default async function AdminDeals() {
  const me = await requireDesk();
  const every = await listDeals(true);
  const deals = every.filter((d) => d.pipelineStage !== "archived").sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority)), archived = every.filter((d) => d.pipelineStage === "archived");
  const db = await getDb();
  const off = await offereeCounts();
  // Funnel per deal over the last 30 days: overview views → offices that opened the room → NDAs → allocation requests.
  type Row = { deal_id: number; n: number };
  const q = async (s: ReturnType<typeof sql>) => new Map(((await db.execute(s)) as unknown as { rows: Row[] }).rows.map((r) => [Number(r.deal_id), Number(r.n)]));
  const [views, rooms, ndaN, asks] = await Promise.all([
    q(sql`select deal_id, count(*)::int as n from deal_views where at > now() - interval '30 days' group by deal_id`),
    q(sql`select deal_id, count(distinct office_id)::int as n from audit where deal_id is not null and office_id is not null and action like 'Opened the room:%' and at > now() - interval '30 days' group by deal_id`),
    q(sql`select deal_id, count(*)::int as n from ndas where revoked_at is null group by deal_id`),
    q(sql`select deal_id, count(*)::int as n from interests group by deal_id`),
  ]);
  return (
    <>
      <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap", margin: "6px 0 16px" }}><h1 style={{ fontSize: 30, margin: 0 }}>Deals</h1><a className="btn sm primary" href="#add">+ Add a deal</a><span className="fine">Every deal has one phase: in preparation → coming to the desk → announced → room open → round closed. Changing it here sends no announcement; use the deal page for that.</span></div>
      <div className="cmpwrap"><table className="cmp plain"><thead><tr><th>Company</th><th>Public title</th><th>Structure</th><th>Listing</th><th>Desk Score</th><th title="Last 30 days">Overview views</th><th title="Offices, last 30 days">Rooms opened</th><th>NDAs</th><th title={`Offices shown the company this financial year, excluding SEBI-registered AIFs. Companies Act limit: ${OFFEREE_LIMIT} per year.`}>Offerees {off.fy}</th><th>Allocation requests</th><th>Phase</th><th /></tr></thead><tbody>
        {deals.map((d) => { return (
          <tr key={d.id}><th scope="row">{priorityLabel(d.priority) && <><span className={`pill pri ${d.priority}`}>{priorityLabel(d.priority)}</span> </>}{d.company}</th><td>{d.title}</td><td>{d.category}{boardLabel(d.board) && <> <span className="pill">{boardLabel(d.board)}</span></>}{issueTag(d.issue, d.category) && <> <span className="pill">{issueTag(d.issue, d.category)}</span></>}</td><td>{d.listingLabel}</td><td>{d.score != null ? d.score.toFixed(1) : "—"}</td><td>{views.get(d.id) ?? 0}</td><td>{rooms.get(d.id) ?? 0}</td><td>{ndaN.get(d.id) ?? 0}</td><td>{(() => { const n = off.counts.get(d.id) ?? 0, l = offereeLevel(n); return <span className={l === "ok" ? "" : "pill " + (l === "over" ? "bad" : "mid")}>{n} / {OFFEREE_LIMIT}</span>; })()}</td><td>{asks.get(d.id) ?? 0}</td>
            <td><PhaseTag phase={d.phase} /></td>
            <td><div style={{ display: "flex", gap: 6 }}><a className="btn sm primary" href={`/admin/deals/${d.id}`}>Edit</a><a className="btn sm" href={`/admin/pipeline?deal=${d.slug}`}>Pipeline</a><a className="btn sm" href={`/room/${d.slug}`}>Room</a>
              {can(me, "deals.publish") && <form action={setDealPhase} className="ph-move"><input type="hidden" name="id" value={d.id} />
                <select name="phase" defaultValue={d.phase} aria-label={`Phase of ${d.company}`}>{PHASES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
                <button className="btn sm ghost" type="submit">Move</button></form>}</div></td></tr>); })}
      </tbody></table></div>
      {archived.length > 0 && (
        <details className="adm-card" id="archived" style={{ marginTop: 16 }}>
          <summary><b>Archived ({archived.length})</b> <span className="fine">Dropped, listed elsewhere or not a deal. Kept with their history, off the site and the working lists. Open one and move it to any stage to bring it back.</span></summary>
          <ul className="dt-list" style={{ marginTop: 10 }}>{archived.map((d) => (
            <li key={d.id}><a href={`/admin/deals/${d.id}`}><b>{d.company}</b></a> <span className="fine">· {d.title} · {d.category}</span></li>))}</ul>
        </details>)}
      <div className="chart" style={{ marginTop: 22 }} id="add"><span className="k">Add a deal</span>
        <form action={createDeal} className="form"><div className="row">
          <label>Company (legal name)<input name="company" required /></label><label>Public title (anonymised sector)<input name="title" required placeholder="e.g. Specialty chemicals" /></label></div>
          <label>Web address slug<input name="slug" required placeholder="e.g. specialty-chemicals-pre-ipo" /><span className="hint">Shown in the link; keep it anonymised.</span></label>
          <div><button className="btn" type="submit">Create, in preparation</button><span className="hint" style={{ marginLeft: 10 }}>Not on the site until you move it out of In preparation.</span></div></form></div>
    </>
  );
}
