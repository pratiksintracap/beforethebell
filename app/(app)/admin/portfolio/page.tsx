// Portfolio companies: where the group holds a stake, and the value we add to each. Actions move identified →
// following up → executing → done; the owner gets a 9 AM reminder from the due day. Holdings: super admins only.
import { requireDesk } from "@/lib/auth";
import { can, isSuper } from "@/lib/perm";
import { deskMembers } from "@/lib/desk";
import { listPortfolio, PORTFOLIO_KINDS, PORTFOLIO_STAGES, OPEN_STAGES, kindName, stageName, type PortfolioAction, type PortfolioCompany } from "@/lib/stakes";
import { savePortfolioAction, savePortfolioCompany } from "@/lib/stakes-actions";
import { fmtDay } from "@/components/DeskBits";
import { istDay, stageLabel } from "@/lib/stages";

export const dynamic = "force-dynamic";
type Opt = { id: number; name: string };

export default async function Portfolio({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const me = await requireDesk();
  const { show = "open" } = await searchParams;
  const [list, members] = await Promise.all([listPortfolio(), deskMembers()]);
  const ms: Opt[] = members.map((m) => ({ id: m.id, name: m.name }));
  const sup = isSuper(me), work = can(me, "workflow");
  const today = istDay();
  const back = `/admin/portfolio${show === "all" ? "?show=all" : ""}`;
  const active = list.filter((c) => c.status !== "exited");
  const openActs = active.flatMap((c) => c.actions.filter((a) => OPEN_STAGES.includes(a.stage as never)));
  const overdue = openActs.filter((a) => a.dueOn && a.dueOn < today).length;
  return (
    <>
      <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap", margin: "6px 0 6px" }}>
        <h1 style={{ fontSize: 30, margin: 0 }}>Portfolio</h1>
        {work && active.length > 0 && <a className="btn sm primary" href="#add-action">+ Add a value-add action</a>}
        {sup && <a className="btn sm" href="#add-company">+ Add a company</a>}
      </div>
      <p className="fine" style={{ marginBottom: 10 }}>Companies we hold a stake in, and the value we add to each: capital, debt, clients, introductions, coverage, hiring. Each action moves from identified to following up to executing to done. Whoever owns an action gets a 9 AM reminder from its due day.{sup ? " Holdings are shown to super admins only." : ""}</p>
      <div className="adm-filter">
        <a href="/admin/portfolio" className={show !== "all" ? "on" : ""}>Open actions · {openActs.length}{overdue ? ` (${overdue} overdue)` : ""}</a>
        <a href="/admin/portfolio?show=all" className={show === "all" ? "on" : ""}>Everything, incl. done and dropped</a>
      </div>
      {!list.length && <div className="chart" style={{ marginTop: 18 }}><ul className="dt-list"><li className="empty-li">No portfolio companies yet.</li></ul></div>}
      {list.map((c) => {
        const acts = show === "all" ? c.actions : c.actions.filter((a) => OPEN_STAGES.includes(a.stage as never));
        const owner = ms.find((m) => m.id === c.ownerId)?.name;
        return (
          <section key={c.id} id={`p${c.id}`} className="chart" style={{ marginTop: 18 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
              <h2 style={{ fontSize: 21, margin: 0 }}>{c.company}</h2>
              {sup && c.holdingPct != null && <span className="pill">{c.holdingPct}% held</span>}
              {c.status === "exited" && <span className="pill mid">Exited</span>}
              <span className="fine">{[owner && `Looked after by ${owner}`, c.contact && `Contact: ${c.contact}`].filter(Boolean).join(" · ")}</span>
            </div>
            {c.note && <p className="fine" style={{ margin: "6px 0 0" }}>{c.note}</p>}
            {c.deals.length > 0 && <p className="fine" style={{ margin: "6px 0 0" }}>On the desk: {c.deals.map((d, i) => <span key={d.id}>{i ? " · " : ""}<a href={`/admin/deals/${d.id}#desk`}>{d.company}</a> ({stageLabel(d.stage ?? "sourced")}{d.openTasks ? `, ${d.openTasks} open ${d.openTasks === 1 ? "task" : "tasks"}` : ""})</span>)}</p>}
            <ul className="dt-list" style={{ marginTop: 10 }}>
              {acts.length ? acts.map((a) => <ActionRow key={a.id} a={a} members={ms} back={back} today={today} work={work} del={sup} cos={list} />)
                : <li className="empty-li">{show === "all" ? "No actions yet." : "No open actions. Add the next way we can help."}</li>}
            </ul>
            {sup && <details className="dt-edit" style={{ marginTop: 8 }}><summary>Edit company</summary><CompanyForm c={c} members={ms} back={back} /></details>}
          </section>);
      })}
      {work && active.length > 0 && <div className="chart" style={{ marginTop: 22 }} id="add-action"><span className="k">Add a value-add action</span>
        <ActionForm members={ms} back={back} me={me.id} cos={active} /></div>}
      {sup && <div className="chart" style={{ marginTop: 22 }} id="add-company"><span className="k">Add a portfolio company</span>
        <CompanyForm members={ms} back={back} /></div>}
    </>
  );
}

function ActionRow({ a, members, back, today, work, del, cos }: { a: PortfolioAction; members: Opt[]; back: string; today: string; work: boolean; del: boolean; cos: PortfolioCompany[] }) {
  const open = OPEN_STAGES.includes(a.stage as never);
  const over = open && !!a.dueOn && a.dueOn < today, due = open && a.dueOn === today;
  const who = members.find((m) => m.id === a.ownerId)?.name ?? "—";
  return (
    <li className={`dt ${open ? "" : "done"} ${over ? "over" : ""}`}>
      <span className={`pill ${a.stage === "executing" ? "ok" : a.stage === "following" ? "mid" : ""}`} style={{ alignSelf: "flex-start", whiteSpace: "nowrap" }}>{stageName(a.stage)}</span>
      <div className="dt-main">
        <b>{a.title}</b>
        <small className="fine">{kindName(a.kind)} · {who}{a.dueOn && open ? <> · <span className={over ? "pill bad" : due ? "pill mid" : ""}>{over ? "overdue, " : due ? "due today, " : "next by "}{fmtDay(a.dueOn)}</span></> : ""}</small>
        {a.nextStep && open && <small className="dt-notes">Next: {a.nextStep}</small>}
        {a.outcome && <small className="dt-notes">Outcome: {a.outcome}</small>}
        {a.note && <small className="dt-notes">{a.note}</small>}
        {work && <details className="dt-edit"><summary>Update</summary>
          <ActionForm a={a} members={members} back={back} cos={cos} />
          {del && <form action={savePortfolioAction} style={{ marginTop: 6 }}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="delete" value="on" /><input type="hidden" name="back" value={back} />
            <button className="btn sm ghost" type="submit">Delete action</button></form>}
        </details>}
      </div>
    </li>
  );
}

function ActionForm({ a, members, back, me, cos }: { a?: PortfolioAction; members: Opt[]; back: string; me?: number; cos: PortfolioCompany[] }) {
  return (
    <form action={savePortfolioAction} className="form dt-form">
      {a && <input type="hidden" name="id" value={a.id} />}<input type="hidden" name="back" value={back} />
      <label>Value-add<input name="title" required maxLength={300} defaultValue={a?.title} placeholder="e.g. Introduce Senco Gold as a client" /></label>
      <div className="row">
        <label>Company<select name="portfolioId" defaultValue={a?.portfolioId ?? ""} required>{!a && <option value="">Pick one</option>}{cos.map((c) => <option key={c.id} value={c.id}>{c.company}</option>)}</select></label>
        <label>Type<select name="kind" defaultValue={a?.kind ?? "intros"}>{PORTFOLIO_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
      </div>
      <div className="row">
        <label>Stage<select name="stage" defaultValue={a?.stage ?? "identified"}>{PORTFOLIO_STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label>Owner<select name="ownerId" defaultValue={a?.ownerId ?? me ?? ""}>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Next step by (9 AM reminder)<input type="date" name="dueOn" defaultValue={a?.dueOn ?? ""} /></label>
      </div>
      <label>Next step<input name="nextStep" maxLength={1000} defaultValue={a?.nextStep ?? ""} placeholder="e.g. Set up the call with their marketing head" /></label>
      {a && <label>Outcome (when done or dropped)<input name="outcome" maxLength={2000} defaultValue={a.outcome ?? ""} /></label>}
      <label>Notes<textarea name="note" rows={2} maxLength={4000} defaultValue={a?.note ?? ""} /></label>
      <div><button className="btn sm primary" type="submit">{a ? "Save" : "Add action"}</button></div>
    </form>
  );
}

function CompanyForm({ c, members, back }: { c?: PortfolioCompany; members: Opt[]; back: string }) {
  return (
    <form action={savePortfolioCompany} className="form dt-form">
      {c && <input type="hidden" name="id" value={c.id} />}<input type="hidden" name="back" value={back} />
      <div className="row">
        <label>Company<input name="company" required maxLength={200} defaultValue={c?.company} /></label>
        <label>Our holding (%)<input name="holdingPct" inputMode="decimal" defaultValue={c?.holdingPct ?? ""} placeholder="e.g. 10" /></label>
      </div>
      <div className="row">
        <label>Its deals on the desk (name match)<input name="dealMatch" maxLength={120} defaultValue={c?.dealMatch ?? ""} placeholder="e.g. Vascon Engineers" /></label>
        <label>Looked after by<select name="ownerId" defaultValue={c?.ownerId ?? ""}><option value="">—</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      </div>
      <div className="row">
        <label>Contact at the company<input name="contact" maxLength={300} defaultValue={c?.contact ?? ""} /></label>
        <label>Status<select name="status" defaultValue={c?.status ?? "active"}><option value="active">Active</option><option value="exited">Exited</option></select></label>
        <label>Order<input name="sort" inputMode="numeric" defaultValue={c?.sort ?? 100} /></label>
      </div>
      <label>Notes<textarea name="note" rows={2} maxLength={4000} defaultValue={c?.note ?? ""} /></label>
      <div><button className="btn sm primary" type="submit">{c ? "Save company" : "Add company"}</button></div>
    </form>
  );
}
