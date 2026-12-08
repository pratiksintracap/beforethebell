// Research and diligence on one deal (desk only): prospective investors found on the web, a competitive report with a
// competitor table, and the basic diligence checklist with an AI first pass. Runs start from here (app/api/admin/research)
// and are queued for the research assistant (a scheduled Claude task, weekday mornings), which saves each result back here.
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { deskFiles, documents, offices } from "@/db/schema";
import { researchFor, type CompetitiveReport, type InvestorsReport, type ResearchRow } from "@/lib/research";
import { DD_STATUS, ddItems, ddProgress, type DdAi } from "@/lib/dd";
import { saveDdSection, addProspect, outreachAct } from "@/lib/research-actions";
import { outreachFor, type OutreachRow } from "@/lib/outreach";
import type { PackText } from "@/lib/pack";
import { dealInterest } from "@/db/schema";
import type { DeskDeal } from "@/lib/desk";

const ago = (d: Date) => {
  const m = Math.round((Date.now() - +d) / 60e3);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
};
const cr = (v: number | null | undefined) => (v == null ? "—" : `₹${v >= 100 ? Math.round(v).toLocaleString("en-IN") : +v.toFixed(1)} Cr`);
const pc = (v: number | null | undefined) => (v == null ? "—" : `${+v.toFixed(1)}%`);
const VERDICT: Record<string, [string, string]> = { ok: ["Looks fine", "ok"], gap: ["Ask for it", "mid"], flag: ["Flag", "bad"], unknown: ["Can't tell", ""] };

function Status({ latest, done }: { latest: ResearchRow | null; done: ResearchRow | null }) {
  if (latest?.status === "queued") return <span className="rs-st run"><i aria-hidden="true" />Queued {ago(latest.createdAt)} by {latest.who} · the research assistant runs it on the next weekday morning{done ? ` · showing the run from ${ago(done.createdAt)}` : ""}</span>;
  if (latest?.status === "failed") return <span className="rs-st bad">Last run failed: {latest.error}{done ? ` · showing the run from ${ago(done.createdAt)}` : ""}</span>;
  if (done) return <span className="rs-st">Last run {ago(done.finishedAt ?? done.createdAt)} by {done.who}</span>;
  return <span className="rs-st">Not run yet</span>;
}

function RunButton({ id, kind, back, again, ready, label }: { id: number; kind: string; back: string; again: boolean; ready: boolean; label?: string }) {
  return (
    <form method="post" action={`/api/admin/research/${id}`} className="rs-run">
      <input type="hidden" name="kind" value={kind} /><input type="hidden" name="back" value={back} />
      <button className="btn sm primary" type="submit" disabled={!ready}>{label ?? (again ? "Queue again" : "Queue")}</button>
    </form>
  );
}

export async function DealResearch({ d, back, work }: { d: DeskDeal; back: string; work: boolean }) {
  const db = await getDb();
  const [r, docs, files, mail, targets] = await Promise.all([
    researchFor(d.id),
    db.select({ title: documents.title }).from(documents).where(eq(documents.dealId, d.id)),
    db.select({ title: deskFiles.title }).from(deskFiles).where(eq(deskFiles.dealId, d.id)),
    outreachFor(d.id),
    db.select({ id: dealInterest.id }).from(dealInterest).where(and(eq(dealInterest.dealId, d.id), eq(dealInterest.status, "target"))),
  ]);
  const pack = r.pack.done?.data as PackText | undefined;
  const withMail = new Set(mail.map((m) => m.interestId));
  const toWrite = targets.filter((t) => !withMail.has(t.id)).length;
  const byInvestor = [...mail.reduce((m, x) => m.set(x.interestId, [...(m.get(x.interestId) ?? []), x]), new Map<number, OutreachRow[]>()).values()];
  const drafts = mail.filter((m) => m.status === "draft");
  const sentCount = mail.filter((m) => m.status === "sent").length;
  const ready = work;
  const inv = r.investors.done?.data as InvestorsReport | undefined;
  const comp = r.competitive.done?.data as CompetitiveReport | undefined;
  const ai = r.dd.done?.data as DdAi | undefined;
  const secondary = /secondary/i.test(`${d.category} ${d.roundLabel ?? ""}`);
  const prog = ddProgress(r.dd.sheet, secondary);
  const titles = [...docs.map((x) => x.title), ...files.map((x) => x.title)];
  const known = inv?.investors.length
    ? new Set((await db.select({ name: offices.name }).from(offices).where(sql`lower(${offices.name}) in (${sql.join(inv.investors.map((x) => sql`${x.name.toLowerCase()}`), sql`, `)})`)).map((x) => x.name.toLowerCase()))
    : new Set<string>();
  const flags = ai ? Object.values(ai.items).filter((x) => x.verdict === "flag").length : 0;
  const b = (h: string) => `${back.split("#")[0]}#${h}`;

  return (
    <section className="rs" id="research" aria-label="Research and diligence">
      <div className="rs-head">
        <div><h2>Research and diligence</h2><p className="fine">Desk only. Queue a run and the research assistant (weekday mornings) reads this deal&apos;s room, the desk notes and the data-room titles, and searches the web. Check anything before it goes to an investor.</p></div>
      </div>

      <div className="rs-cards">
        <a className="rs-card" href="#rs-investors">
          <span className="rs-ic inv" aria-hidden="true" />
          <b>Prospective investors</b>
          <span className="rs-big">{inv ? inv.investors.length : "—"}</span>
          <small>{inv ? "new names found, outside your CRM" : "Find investors who did deals like this"}</small>
        </a>
        <a className="rs-card" href="#rs-competitive">
          <span className="rs-ic comp" aria-hidden="true" />
          <b>Competitive report</b>
          <span className="rs-big">{comp ? comp.competitors.length : "—"}</span>
          <small>{comp ? `competitors · ${comp.objections.length} investor objections answered` : "Market, peer table, pitch angles"}</small>
        </a>
        <a className="rs-card" href="#dd">
          <span className="rs-ic dd" aria-hidden="true" />
          <b>Diligence checklist</b>
          <span className="rs-big">{prog.pct}%</span>
          <small>{prog.closed} of {prog.total} closed{prog.issues ? ` · ${prog.issues} issues` : ""}{flags ? ` · ${flags} AI flags` : ""}</small>
          <span className="rs-bar" aria-hidden="true"><i style={{ width: `${prog.pct}%` }} /></span>
        </a>
      </div>

      {/* ---------------------------------------------------------------- prospective investors */}
      <details className="rs-panel" id="rs-investors" open={!!inv}>
        <summary><b>Prospective investors</b><Status latest={r.investors.latest} done={r.investors.done} /></summary>
        <div className="rs-bar-row"><p className="fine">Names on the web who did comparable deals, ranked by fit. Anyone already in the CRM is left out. <b>Add</b> puts them in the CRM (no email goes out) and on this deal&apos;s interest list as To pitch. For investors already on the platform, see Who to pitch below.</p>
          {work && <RunButton id={d.id} kind="investors" back={b("rs-investors")} again={!!inv} ready={ready} />}</div>
        {inv ? <>
          {inv.summary && <p className="rs-sum">{inv.summary}</p>}
          {inv.approach.length > 0 && <div className="rs-box"><span className="k">How to sell this round</span><ol className="rs-ol">{inv.approach.map((x, i) => <li key={i}>{x}</li>)}</ol></div>}
          <div className="cmpwrap"><table className="cmp plain rs-t"><thead><tr><th>Investor</th><th>Fit</th><th>Why them</th><th>Ticket</th><th>Reach</th>{work && <th></th>}</tr></thead><tbody>
            {inv.investors.map((p, i) => (
              <tr key={i}>
                <th scope="row">{p.name}<div className="fine">{[p.type, p.city].filter(Boolean).join(" · ")}</div></th>
                <td><span className={`rs-fit${p.fit >= 75 ? " hi" : p.fit >= 50 ? " mid" : ""}`}>{p.fit}</span></td>
                <td className="fine rs-why">{p.why}{p.evidence && <div><b>Did:</b> {p.evidence}</div>}{p.source && <a href={p.source} target="_blank" rel="noopener noreferrer">source</a>}</td>
                <td className="fine">{p.ticket || "—"}</td>
                <td className="fine">{p.contact && <div>{p.contact}</div>}{p.website && <a href={p.website.startsWith("http") ? p.website : `https://${p.website}`} target="_blank" rel="noopener noreferrer">website</a>}</td>
                {work && <td>{known.has(p.name.toLowerCase()) ? <span className="pill ok">In CRM</span>
                  : <form action={addProspect}><input type="hidden" name="dealId" value={d.id} /><input type="hidden" name="runId" value={r.investors.done!.id} /><input type="hidden" name="i" value={i} /><input type="hidden" name="back" value={b("rs-investors")} /><button className="btn sm" type="submit">Add</button></form>}</td>}
              </tr>))}
          </tbody></table></div>
        </> : <p className="rs-empty">No run yet. Run it to get 15–20 investors who did deals like this one, with the deal that makes them a fit.</p>}
      </details>

      {/* ---------------------------------------------------------------- competitive report */}
      <details className="rs-panel" id="rs-competitive" open={!!comp}>
        <summary><b>Competitive report</b><Status latest={r.competitive.latest} done={r.competitive.done} /></summary>
        <div className="rs-bar-row"><p className="fine">Market, listed and unlisted competitors with their latest numbers, where the company is stronger and weaker, pitch angles, and the objections investors will raise with the best answer to each. For the desk; the investor-facing peer comparison is drafted separately below.</p>
          {work && <RunButton id={d.id} kind="competitive" back={b("rs-competitive")} again={!!comp} ready={ready} />}</div>
        {comp ? <>
          <p className="rs-sum">{comp.summary}</p>
          <div className="rs-grid2">
            <div className="rs-box"><span className="k">Market</span>
              <dl className="rs-dl">{comp.market.size && <><dt>Size</dt><dd>{comp.market.size}</dd></>}{comp.market.growth && <><dt>Growth</dt><dd>{comp.market.growth}</dd></>}</dl>
              {comp.market.drivers.length > 0 && <><h4>Tailwinds</h4><ul className="rs-ul up">{comp.market.drivers.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
              {comp.market.headwinds.length > 0 && <><h4>Headwinds</h4><ul className="rs-ul down">{comp.market.headwinds.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
            </div>
            <div className="rs-box"><span className="k">{d.company} against the field</span>
              <h4>Stronger</h4><ul className="rs-ul up">{comp.subject.strengths.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <h4>Weaker</h4><ul className="rs-ul down">{comp.subject.weaknesses.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          </div>
          <div className="cmpwrap"><table className="cmp plain rs-t num"><thead><tr><th>Competitor</th><th>Revenue</th><th>Growth</th><th>EBITDA</th><th>PAT</th><th>Market cap / value</th><th>Positioning</th></tr></thead><tbody>
            {comp.competitors.map((c, i) => (
              <tr key={i}><th scope="row">{c.source ? <a href={c.source} target="_blank" rel="noopener noreferrer">{c.name}</a> : c.name}<div className="fine">{c.listed ? `Listed${c.ticker ? ` · ${c.ticker}` : ""}` : "Unlisted"}</div></th>
                <td>{cr(c.revenueCr)}</td><td>{pc(c.growthPct)}</td><td>{pc(c.ebitdaPct)}</td><td>{pc(c.patPct)}</td>
                <td>{c.mcapCr != null ? cr(c.mcapCr) : <span className="fine">{c.valuationNote || "—"}</span>}</td>
                <td className="fine rs-why">{c.positioning}</td></tr>))}
          </tbody></table></div>
          <div className="rs-grid2">
            <div className="rs-box"><span className="k">Pitch angles</span><ol className="rs-ol">{comp.angles.map((x, i) => <li key={i}>{x}</li>)}</ol></div>
            <div className="rs-box"><span className="k">Risks</span><ul className="rs-ul down">{comp.risks.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          </div>
          {comp.objections.length > 0 && <div className="rs-box"><span className="k">Objections and answers</span>
            <dl className="rs-qa">{comp.objections.map((o, i) => <div key={i}><dt>{o.objection}</dt><dd>{o.answer}</dd></div>)}</dl></div>}
          {comp.sources.length > 0 && <p className="fine rs-src">Sources: {comp.sources.slice(0, 12).map((s, i) => <span key={i}>{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}</a> : s.title}{i < Math.min(comp.sources.length, 12) - 1 ? " · " : ""}</span>)}</p>}
        </> : <p className="rs-empty">No report yet. Run it before the first investor call on this deal.</p>}
      </details>

      {/* ---------------------------------------------------------------- outreach */}
      <details className="rs-panel" id="rs-outreach" open={drafts.length > 0 || toWrite > 0}>
        <summary><b>Outreach</b><span className="rs-st">{drafts.length ? <><b className="rs-due">{drafts.length} to approve</b> · </> : null}{sentCount} sent · {byInvestor.length} investors{toWrite ? ` · ${toWrite} at To pitch without emails` : ""}</span></summary>
        <div className="rs-bar-row"><p className="fine">The assistant writes a first email and two follow-ups for each investor at To pitch, using why the research picked them. Nothing goes out until someone here approves it: in working hours it sends at once, otherwise at 9 AM. Follow-ups come up for approval 3 and 7 working days after the first email, and stop once you move the investor past Pitched. Replies come to whoever approved.</p>
          {work && <div className="rs-acts">
            {toWrite > 0 && <RunButton id={d.id} kind="outreach" back={b("rs-outreach")} again={false} ready={ready} label={`Write emails for ${toWrite}`} />}
            {drafts.some((x) => x.toEmail) && <form action={outreachAct}><input type="hidden" name="act" value="approveAll" /><input type="hidden" name="dealId" value={d.id} /><input type="hidden" name="back" value={b("rs-outreach")} /><button className="btn sm" type="submit">Approve all with an address ({drafts.filter((x) => x.toEmail).length})</button></form>}
          </div>}</div>
        <p className="fine"><Status latest={r.outreach.latest} done={r.outreach.done} /></p>
        {byInvestor.length ? <div className="ob-list">{byInvestor.map((rows) => {
          const first = rows[0], draft = rows.find((x) => x.status === "draft");
          return (
            <div key={first.interestId} className="ob-card">
              <div className="ob-h"><b>{first.toName}</b><span className="fine">{first.toEmail || <span className="bad">no email address yet</span>}</span>
                <span className="ob-steps">{rows.map((x) => <span key={x.id} className={`ob-step s-${x.status}`} title={x.skipReason ?? ""}>{x.step === 1 ? "Email" : `Follow-up ${x.step - 1}`}: {x.status === "sent" ? `sent ${x.sentAt ? ago(x.sentAt) : ""}` : x.status === "planned" ? (x.dueOn ? `due ${x.dueOn}` : "after the first") : x.status === "approved" ? "approved, 9 AM" : x.status === "draft" ? "to approve" : "stopped"}</span>)}</span></div>
              {draft && work && <form action={outreachAct} className="ob-form">
                <input type="hidden" name="id" value={draft.id} /><input type="hidden" name="dealId" value={d.id} /><input type="hidden" name="back" value={b("rs-outreach")} />
                <label>To<input name="toEmail" type="email" defaultValue={draft.toEmail ?? ""} placeholder="name@firm.com" /></label>
                <label>Subject<input name="subject" defaultValue={draft.subject} maxLength={140} /></label>
                <label>Email<textarea name="body" defaultValue={draft.body} rows={Math.min(14, 4 + draft.body.split("\n").length)} /></label>
                <div className="ob-btns"><button className="btn sm primary" name="act" value="approve" type="submit">Approve and send</button><button className="btn sm" name="act" value="save" type="submit">Save</button><button className="btn sm ghost" name="act" value="skip" type="submit">Stop emails to them</button></div>
              </form>}
              {!draft && rows.filter((x) => x.status === "planned" || x.status === "sent").length > 0 && <details className="ob-prev"><summary className="fine">Read the emails</summary>{rows.filter((x) => x.status !== "skipped").map((x) => <div key={x.id}><p className="fine"><b>{x.subject}</b> · {x.status}</p><p className="ob-body">{x.body}</p></div>)}</details>}
            </div>);
        })}</div> : <p className="rs-empty">{toWrite ? "Write the emails to start." : "Add investors at To pitch first: from the research list above (Add), or on the interest list below."}</p>}
      </details>

      {/* ---------------------------------------------------------------- investor pack */}
      <details className="rs-panel" id="rs-pack" open={!!pack}>
        <summary><b>Investor pack</b><Status latest={r.pack.latest} done={r.pack.done} /></summary>
        <div className="rs-bar-row"><p className="fine">One PDF for any investor who asks: the story, highlights, financials, listed peers, terms, the questions investors ask with fair answers, risks, and how far diligence has got (statuses only; never desk notes). Built from the room and the competitive report{comp ? "" : " (run the competitive report first for the peer table)"}. Read it before you send it.</p>
          {work && <RunButton id={d.id} kind="pack" back={b("rs-pack")} again={!!pack} ready={ready} label={pack ? "Rebuild" : "Build the pack"} />}</div>
        {pack ? <>
          <p><a className="btn sm primary" href={`/api/admin/pack/${d.id}`} target="_blank" rel="noopener">Open the PDF</a></p>
          <div className="rs-grid2">
            <div className="rs-box"><span className="k">Highlights</span><ul className="rs-ul up">{pack.highlights.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
            <div className="rs-box"><span className="k">Questions investors ask</span><dl className="rs-qa">{pack.faq.map((q, i) => <div key={i}><dt>{q.q}</dt><dd>{q.a}</dd></div>)}</dl></div>
          </div>
        </> : <p className="rs-empty">No pack yet.</p>}
      </details>

      {/* ---------------------------------------------------------------- diligence */}
      <details className="rs-panel" id="dd" open>
        <summary><b>Diligence checklist</b><span className="rs-st">{prog.closed} of {prog.total} closed · {prog.inHand} received, not yet checked{prog.issues ? ` · ${prog.issues} issues` : ""}</span></summary>
        <div className="rs-bar-row"><p className="fine">The basic checklist for every deal. Set each item as it moves; the AI first pass reads what we have and searches public records (MCA, courts, regulators, news) and suggests a verdict next to each item. Its verdict never changes your status.</p>
          {work && <RunButton id={d.id} kind="dd_ai" back={b("dd")} again={!!ai} ready={ready} />}</div>
        <p className="fine"><Status latest={r.dd.latest} done={r.dd.done} /></p>
        {ai && <div className="rs-grid2">
          <div className="rs-box"><span className="k">AI first pass</span><p className="rs-sum" style={{ margin: "4px 0 8px" }}>{ai.summary}</p>
            {ai.redFlags.length > 0 && <><h4>Red flags</h4><ul className="rs-ul down">{ai.redFlags.map((x, i) => <li key={i}>{x}</li>)}</ul></>}</div>
          <div className="rs-box"><span className="k">Questions for the company</span><ol className="rs-ol">{ai.questions.map((x, i) => <li key={i}>{x}</li>)}</ol>
            <details><summary className="fine" style={{ cursor: "pointer" }}>Copy as text</summary><textarea readOnly rows={6} className="rs-copy" defaultValue={ai.questions.map((x, i) => `${i + 1}. ${x}`).join("\n")} /></details></div>
        </div>}
        <div className="dd-secs">{ddItems(secondary).map((s) => {
          const sp = s.items.filter((i) => ["ok", "issue", "na"].includes(r.dd.sheet?.items[i.key]?.status ?? "")).length;
          return (
            <form key={s.id} action={saveDdSection} className="dd-sec">
              <input type="hidden" name="dealId" value={d.id} /><input type="hidden" name="section" value={s.id} /><input type="hidden" name="back" value={b("dd")} />
              <div className="dd-sh"><b>{s.label}</b><span className="fine">{sp}/{s.items.length}</span></div>
              {s.items.map((i) => {
                const cur = r.dd.sheet?.items[i.key];
                const hit = i.match ? titles.filter((t) => i.match!.test(t)).slice(0, 2) : [];
                const v = ai?.items[i.key];
                return (
                  <div key={i.key} className={`dd-row st-${cur?.status ?? "pending"}`}>
                    <div className="dd-l"><b>{i.label}</b><small>{i.hint}</small>
                      {hit.length > 0 && <small className="dd-hit">Possibly in the room: {hit.join(" · ")}</small>}
                      {v && <small className="dd-ai"><span className={`pill ${VERDICT[v.verdict][1]}`}>{VERDICT[v.verdict][0]}</span> {v.finding}{v.source && /^https?:/.test(v.source) && <> <a href={v.source} target="_blank" rel="noopener noreferrer">source</a></>}</small>}
                      {cur?.by && <small className="fine">Set by {cur.by}{cur.at ? ` on ${cur.at}` : ""}</small>}
                    </div>
                    <div className="dd-r">
                      <select name={`s_${i.key}`} defaultValue={cur?.status ?? "pending"} disabled={!work} aria-label={`${i.label} status`}>{DD_STATUS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                      <input name={`n_${i.key}`} defaultValue={cur?.note ?? ""} placeholder="Note" maxLength={600} disabled={!work} aria-label={`${i.label} note`} />
                    </div>
                  </div>);
              })}
              {work && <div className="dd-save"><button className="btn sm" type="submit">Save {s.label.toLowerCase()}</button></div>}
            </form>);
        })}</div>
      </details>
    </section>
  );
}
