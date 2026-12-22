import { requireDesk } from "@/lib/auth";
import { callList } from "@/lib/call-list";
import { can, isSuper, mask, ROLE_LABEL, type DeskRole } from "@/lib/perm";
import { getSettings } from "@/lib/settings";
import { desc, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { audit, calls, interests, leads, ndas, notifications, offices, questions, users } from "@/db/schema";
import { markDeskRead } from "@/lib/admin-actions";
import { myDesk, deskMembers, names } from "@/lib/desk";
import { dealHref, stageLabel } from "@/lib/stages";
import { TYPE_LABEL, type InvestorType } from "@/lib/investor";
import { TaskRow } from "@/components/DeskBits";
import { waitingOnUs } from "@/lib/waiting";
import { funnel } from "@/lib/funnel";

const fmtT = (d: Date) => d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function AdminHome() {
  const me = await requireDesk();
  const seeContacts = can(me, "contacts.view", { analystContacts: (await getSettings()).analystContacts });
  const db = await getDb();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const count = async (t: any, where?: ReturnType<typeof sql>) => (await db.select({ n: sql<number>`count(*)::int` }).from(t).where(where))[0].n as number;
  const [o, appr, nd, intr, q, c, l, admins, recent, alerts] = await Promise.all([
    count(offices, sql`origin = 'registered'`), count(offices, sql`approval = 'pending'`), count(ndas), count(interests, sql`status = 'Indicated'`),
    count(questions, sql`answer is null and hidden = false`), count(calls, sql`status = 'Requested'`), count(leads, sql`status = 'New'`),
    db.select().from(users).where(sql`role in ('admin', 'analyst') and disabled = false`),
    // An analyst sees office activity and their own desk actions, not other desk members'.
    db.select().from(audit).where(isSuper(me) ? undefined : sql`office_id is not null or user_id = ${me.id}`).orderBy(desc(audit.at)).limit(25),
    db.select().from(notifications).where(sql`to_admin = true`).orderBy(desc(notifications.createdAt)).limit(12),
  ]);
  const unread = alerts.filter((a) => !a.readAt).length;
  const [desk, members, nm, added] = await Promise.all([myDesk(me), deskMembers(), names(me), count(offices, isSuper(me) ? sql`origin = 'desk'` : sql`origin = 'desk' and added_by_id = ${me.id}`)]);
  const opts = { members: members.map((m) => ({ id: m.id, name: m.name })), deals: [...nm.deal.values()].map((x) => ({ id: x.id, name: x.company })), offices: [...nm.office.entries()].map(([id, name]) => ({ id, name })) };
  const myOver = desk.myTasks.filter((t) => t.dueOn && t.dueOn < new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10)).length;
  // Who to call today: offices ranked by what they did lately (lib/call-list), the same list as the phone desk.
  const [toCall, waiting, fun] = await Promise.all([callList(me, { limit: 10 }), waitingOnUs(40), funnel(12)]);
  const late = waiting.filter((w) => w.days >= 2).length;
  const hour = new Date(Date.now() + 5.5 * 36e5).getUTCHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dateLine = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
  const tiles: [string, number, string][] = [
    ["Offices awaiting approval", appr, "/admin/offices?show=pending"], ["Investors registered", o, "/admin/offices?show=registered"], ["Added by the desk", added, "/admin/offices?show=desk"], ["NDAs signed", nd, "/admin/offices"],
    ["New allocation requests", intr, "/admin/activity"], ["Questions to answer", q, "/admin/activity#qs"], ["Calls requested", c, "/admin/activity#calls"], ["New founder leads", l, "/admin/activity#leads"],
  ];
  return (
    <>
      <header className="dh">
        <div><p className="dh-date">{dateLine}</p><h1>{hello}, {me.name.split(" ")[0]}</h1>
          <p className="dh-sub">{waiting.length ? <><b>{waiting.length}</b> {waiting.length === 1 ? "thing is" : "things are"} waiting on the desk{late ? <>, <b className="bad">{late}</b> for two days or more</> : ""}.</> : "Nothing is waiting on the desk."} {desk.myTasks.length ? <>You have <b>{desk.myTasks.length}</b> open {desk.myTasks.length === 1 ? "task" : "tasks"}{myOver ? <>, <b className="bad">{myOver} overdue</b></> : ""}.</> : null}</p></div>
        <nav className="dh-act" aria-label="Quick links"><a className="btn sm" href="/admin/board">Deal pipeline</a><a className="btn sm" href="/admin/tasks">Tasks</a><a className="btn sm primary" href="/desk/call">Call list</a></nav>
      </header>
      <div className="adm-tiles">{tiles.map(([t, v, h]) => <a key={t} href={h} className={`snapcell${v ? " has" : ""}`}><b>{v}</b><span className="k">{t}</span></a>)}</div>
      <section className="chart wait" id="waiting" aria-label="Waiting on us">
        <div className="wait-h"><span className="k">Waiting on us · {waiting.length}</span><span className="fine">Oldest first. Questions, call and allocation requests, tickets, approvals, and interested investors not contacted for four days.</span></div>
        {waiting.length ? <ul className="wait-l">{waiting.slice(0, 12).map((w, i) => (
          <li key={i}><span className={`wait-d${w.days >= 3 ? " bad" : w.days >= 1 ? " mid" : ""}`}><b>{w.days}</b>{w.days === 1 ? "day" : "days"}</span>
            <div><a href={w.href}><b>{w.who}</b></a><span className="pill">{w.kind}</span>{w.deal ? <span className="fine"> · {w.deal}</span> : null}<small>{w.what}</small></div></li>))}</ul>
          : <p className="rs-empty">Nothing waiting. Every question, request and warm investor has been answered.</p>}
        {waiting.length > 12 && <p className="fine">and {waiting.length - 12} more: see <a href="/admin/activity">Requests and Q&amp;A</a>.</p>}
      </section>
      {fun.length > 0 && <section className="chart fun" id="funnel" aria-label="Deal funnel">
        <div className="wait-h"><span className="k">Deal funnel</span><span className="fine">From each deal&apos;s interest list. Busiest first; the green number is what moved in the last 7 days.</span></div>
        <div className="cmpwrap"><table className="cmp plain fun-t"><thead><tr><th>Deal</th><th>To pitch</th><th>Pitched</th><th>Engaged</th><th>Call</th><th>Soft</th><th>Committed</th><th>Passed</th><th>Book</th></tr></thead><tbody>
          {fun.map((f) => {
            const cell = (v: number, of: number) => <td><b>{v}</b>{of > 0 && v > 0 && <i className="fun-bar" style={{ width: `${Math.max(6, Math.round((v / of) * 100))}%` }} aria-hidden="true" />}</td>;
            return (<tr key={f.id}>
              <th scope="row"><a href={`/admin/deals/${f.id}#desk-interest`}>{f.company}</a>{f.hint && <div><span className="pill mid">{f.hint}</span></div>}</th>
              <td>{f.target || "—"}</td>
              <td><b>{f.pitched}</b>{f.weekPitched > 0 && <em className="fun-wk">+{f.weekPitched}</em>}</td>
              <td><b>{f.engaged}</b>{f.weekMoved > 0 && <em className="fun-wk">+{f.weekMoved}</em>}{f.pitched > 0 && <i className="fun-bar" style={{ width: `${Math.max(f.engaged ? 6 : 0, Math.round((f.engaged / f.pitched) * 100))}%` }} aria-hidden="true" />}</td>
              {cell(f.call, f.pitched)}{cell(f.soft, f.pitched)}{cell(f.committed, f.pitched)}
              <td className="fine">{f.passed || "—"}</td>
              <td className="fine">{f.softCr || f.committedCr ? `₹${+(f.softCr).toFixed(2)} Cr soft${f.committedCr ? `, ₹${f.committedCr} Cr firm` : ""}` : "—"}{f.roundCr ? ` of ₹${f.roundCr} Cr` : ""}</td>
            </tr>);
          })}
        </tbody></table></div>
      </section>}
      <section className="chart my-desk" aria-label="Your desk" style={{ marginBottom: 22 }}>
        <span className="k">Your desk · {me.name} · {ROLE_LABEL[me.role as DeskRole]}</span>
        <div className="md-grid">
          <div><h3 className="md-h">Your open deals <em>{desk.mine.length}</em></h3>
            <ul className="feed">{desk.mine.length ? desk.mine.map((d) => <li key={d.id}><a href={d.listed || d.debt || d.land ? dealHref(d) : `/admin/deals/${d.id}#desk`}><b>{d.company}</b></a> · {stageLabel(d.pipelineStage)}{d.listed ? " · listed" : ""}</li>)
              : <li className="empty-li">No deals in your name. Set yourself as owner on a deal, or see the <a href="/admin/board">deal pipeline</a>.</li>}</ul>
            {desk.unowned.length > 0 && <p className="fine">{desk.unowned.length} {desk.unowned.length === 1 ? "deal has" : "deals have"} no owner: <a href="/admin/board?who=none">assign</a>.</p>}</div>
          <div><h3 className="md-h">Waiting for approval <em>{desk.pending.length}</em></h3>
            <ul className="feed">{desk.pending.length ? desk.pending.map((o) => <li key={o.id}><a href={`/admin/offices?show=pending#o${o.id}`}><b>{o.name}</b></a> · {TYPE_LABEL[o.investorType as InvestorType] || "Family office"} · {fmtT(o.createdAt)}</li>)
              : <li className="empty-li">Nobody waiting.</li>}</ul>
            {can(me, "offices.approve") ? null : <p className="fine">A super admin approves offices.</p>}</div>
          <div><h3 className="md-h">Your tasks <em>{desk.myTasks.length}</em>{myOver ? <span className="pill bad">{myOver} overdue</span> : null}</h3>
            <ul className="dt-list">{desk.myTasks.length ? desk.myTasks.slice(0, 8).map((t) => <TaskRow key={t.id} t={t} back="/admin" del={can(me, "delete")} {...opts} />) : <li className="empty-li">No open tasks.</li>}</ul>
            <a className="btn sm" href="/admin/tasks">All tasks</a>{isSuper(me) && desk.overdueAll ? <span className="fine"> · {desk.overdueAll} overdue across the desk: <a href="/admin/tasks?who=all">see</a></span> : null}</div>
        </div>
      </section>
      <div className="chart" style={{ marginTop: 24 }}><span className="k">Desk alerts{unread ? ` · ${unread} new` : ""}</span>
        <ul className="feed">{alerts.length ? alerts.map((a) => <li key={a.id} className={a.readAt ? "" : "new"}><span className="mono">{fmtT(a.createdAt)}</span>{a.link ? <a href={a.link}><b>{a.title}</b></a> : <b>{a.title}</b>}{a.body ? <> · <span className="fine">{a.body.slice(0, 160)}</span></> : null}</li>) : <li className="empty-li">No alerts yet.</li>}</ul>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><a className="btn sm" href="/notifications">All alerts</a>{unread > 0 && <form action={markDeskRead}><button className="btn sm ghost" type="submit">Mark all read</button></form>}<a className="btn sm" href="/admin/notify">Notify offices</a></div></div>
      <div className="chart" style={{ marginTop: 24 }}><span className="k">Who to call today</span>
        <p className="fine" style={{ margin: "4px 0 8px" }}>Ranked by what each office did on the site in the last two weeks: allocation requests, call requests, decks read more than once, NDAs signed without opening the room, questions. Anyone the desk noted in the last two days drops down.</p>
        {toCall.length ? <div className="cmpwrap"><table className="cmp plain"><thead><tr><th>Office</th><th>Why now</th><th>Score</th></tr></thead><tbody>
          {toCall.map((r) => <tr key={r.officeId}><th scope="row"><a href={`/desk/investors/${r.officeId}`}>{r.name}</a>{r.contacted ? <><br /><small className="fine">noted {fmtT(r.contacted)}</small></> : null}</th>
            <td>{r.reasons[0].text}{r.reasons.length > 1 ? <><br /><small className="fine">{r.reasons.slice(1, 3).map((x) => x.text).join(" · ")}</small></> : null}</td><td>{r.score}</td></tr>)}
        </tbody></table></div> : <p className="fine">Nobody stands out today.</p>}
        <a className="btn sm" href="/desk/call">With call and WhatsApp buttons</a></div>
      <div className="two" style={{ marginTop: 24 }}>
        <div className="chart"><span className="k">Recent activity</span>
          <ul className="feed">{recent.map((a) => <li key={a.id}><span className="mono">{fmtT(a.at)}</span>{a.who ? `${a.who}: ` : ""}{a.action}</li>)}</ul>
          <a className="btn sm" href="/admin/log">Full log</a></div>
        <div className="chart"><span className="k">Desk team</span>
          <ul className="feed">{admins.map((a) => <li key={a.id}><b>{a.name}</b> · {ROLE_LABEL[a.role as DeskRole] ?? a.role}{a.id === me.id ? " · you" : ""}</li>)}</ul>
          {isSuper(me) ? <a className="btn sm" href="/admin/team">Manage the desk team</a>
            : <p className="fine">You are signed in as an analyst. Publishing, allocations, messages to all offices and settings go to a super admin.</p>}</div>
      </div>
    </>
  );
}
