import { dealHref } from "@/lib/stages";
import { BOARDS, ISSUES } from "@/lib/board";
import { requireDesk } from "@/lib/auth";
import { isSuper } from "@/lib/perm";
import { notFound, redirect } from "next/navigation";
import { DeskWorkspace } from "@/components/DeskWorkspace";
import { officeScope } from "@/lib/desk";
import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { calls, dealLinks, deals, dealUpdates, documents, interests, ndas, offices, questions, users } from "@/db/schema";
import { saveDeal, saveDocument, answerQuestion, addQuestion, saveCall, requestPublish, addPromoter, removePromoter, createDealLink, removeEmptyDeal } from "@/lib/admin-actions";
import { SITE_URL } from "@/lib/site";
import { saveDealUpdate, removeDealUpdate } from "@/lib/closing-actions";
import { can } from "@/lib/perm";
import { toText } from "@/lib/pipes";
import { peerCompareFor } from "@/lib/peers";
import { PHASES, phaseInfo, isPublic } from "@/lib/phase";
import { Field as IN, Area as TA } from "@/components/ui";
import { RUBRIC, rubricTotal, DESK_BAR } from "@/lib/score";
import ART from "@/lib/deal-art.json";
import { DealPictureUpload } from "@/components/DealPictureUpload";
import { dealInterest, STAGE_LABEL, type Stage } from "@/lib/interest";

const fmtD = (d: Date | null) => d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—";

export default async function EditDeal({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ link?: string }> }) {
  const me = await requireDesk();
  const id = Number((await params).id);
  const { link: fresh } = await searchParams;
  const db = await getDb();
  const [d] = await db.select().from(deals).where(eq(deals.id, id));
  if (!d) notFound();
  if (d.listed || d.debt || d.land) redirect(dealHref(d)); // listed companies and debt deals have their own desk-only pages
  const signedOffices = await db.select({ id: offices.id, name: offices.name }).from(ndas).innerJoin(offices, eq(offices.id, ndas.officeId)).where(eq(ndas.dealId, id));
  const [links, approvedOffices] = await Promise.all([
    db.select().from(dealLinks).where(eq(dealLinks.dealId, id)).orderBy(desc(dealLinks.createdAt)).limit(50),
    db.select({ id: offices.id, name: offices.name }).from(offices).where(and(eq(offices.approval, "approved"), officeScope(me))).orderBy(asc(offices.name)),
  ]);
  const officeName = new Map(approvedOffices.map((o) => [o.id, o.name]));
  const promoters = await db.select().from(users).where(and(eq(users.role, "promoter"), eq(users.promoterDealId, id), eq(users.disabled, false)));
  const [updates, holderRows] = await Promise.all([
    db.select().from(dealUpdates).where(eq(dealUpdates.dealId, id)).orderBy(desc(dealUpdates.createdAt)),
    db.select({ o: interests.officeId }).from(interests).where(and(eq(interests.dealId, id), eq(interests.status, "Allotted"))),
  ]);
  const holderN = new Set(holderRows.map((r) => r.o)).size;
  const [docs, qs, cs] = await Promise.all([
    db.select().from(documents).where(eq(documents.dealId, id)).orderBy(asc(documents.sort), asc(documents.id)),
    db.select().from(questions).where(eq(questions.dealId, id)).orderBy(desc(questions.askedAt)),
    db.select().from(calls).where(eq(calls.dealId, id)).orderBy(desc(calls.createdAt)),
  ]);
  const r = d.room;
  const pub = can(me, "deals.publish"), del = can(me, "delete");
  const interest = await dealInterest(d.id);
  const fmt = (x: Date | null) => x ? x.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) : "";
  const artKey = Object.entries(ART as Record<string, string>).find(([, v]) => v === d.art)?.[0] || "";
  return (
    <>
      <p className="crumb"><a href="/admin/deals">← All deals</a> · <a href={`/deals/${d.slug}`}>Public overview</a> · <a href={`/room/${d.slug}`}>Room</a> · <a href={`/admin/pipeline?deal=${d.slug}`}>Pipeline</a> · <a href="#promoters">Promoter access</a></p>
      <h1 style={{ fontSize: 30, margin: "6px 0 6px" }}>{d.company}</h1>
      <DeskWorkspace d={d} me={me} back={`/admin/deals/${d.id}`} />
      <h2 id="interest" style={{ marginTop: 14 }}>Who is how interested</h2>
      <p className="fine">The three layers, read back: who looked, who opened the pitch deck, who signed the NDA, who went into the data bank and who asked for an allocation. An office counts in every layer it has passed.{interest.anon ? ` The overview was also opened ${interest.anon} ${interest.anon === 1 ? "time" : "times"} by visitors not signed in.` : ""}</p>
      <div className="funnel-row">{(["viewed", "deck", "nda", "databank", "asked"] as Stage[]).map((k) => <div key={k}><b>{interest.counts[k]}</b><span>{STAGE_LABEL[k]}</span></div>)}</div>
      {interest.rows.length > 0 && <div className="cmpwrap"><table className="cmp plain"><thead><tr><th>Office</th><th>Furthest</th><th>Looked</th><th>Deck</th><th>Data bank</th><th>Last</th></tr></thead><tbody>
        {interest.rows.map((x) => <tr key={x.officeId}><td><b>{x.name}</b></td><td><span className={`pill ${x.stage === "asked" || x.stage === "databank" ? "ok" : x.stage === "nda" ? "mid" : ""}`}>{STAGE_LABEL[x.stage]}</span></td><td>{x.views || "—"}</td><td>{x.decks ? `${x.decks}×` : "—"}</td><td>{x.banks ? `${x.banks}×` : "—"}</td><td className="mono">{fmt(x.last)}</td></tr>)}
      </tbody></table></div>}
      <p className="fine" style={{ marginBottom: 16 }}>Lists take one item per line, with fields separated by a vertical bar ( | ). Statuses are done, in progress or pending. Never put the floor valuation, fees or confidential process detail anywhere here.</p>

      <form method="post" action={`/api/admin/peers/${d.id}`} className="adm-aidraft">
        <button className="btn sm" type="submit">Queue a peer comparison draft</button>
        <span className="fine">The research assistant (weekday mornings) uses the figures in this room and looks up listed peers on the web. The draft waits in the Peer comparison box below until you save.</span>
      </form>
      <form action={saveDeal} className="form adm-form">
        <input type="hidden" name="id" value={d.id} />
        <div className="adm-vis"><span className="k">Phase · {phaseInfo(d.phase).label}</span>
        {pub ? <>
        <div className="ph-pick" role="radiogroup" aria-label="Phase">{PHASES.map((p) => (
          <label key={p.id} className={`chk ph-opt${d.listed && p.id !== "preparing" ? " off" : ""}`}><input type="radio" name="phase" value={p.id} defaultChecked={d.phase === p.id} disabled={d.listed && p.id !== "preparing"} /> <b>{p.label}</b> <span className="fine">{p.desk}</span></label>))}</div>
        <label className="chk"><input type="checkbox" name="announce" defaultChecked={!isPublic(d.phase)} /> When this save makes it public or opens the room, tell every approved office (in the app, and by email once email is set up)</label>
        </> : <p className="notice adm-locked"><b>{phaseInfo(d.phase).label}</b> · {phaseInfo(d.phase).desk} Moving a deal between phases is done by a super admin; use <a href="#ask-publish">Ask to publish</a> below the form when it is ready.</p>}
        </div>
        <h2>On the shelf and the public overview</h2>
        <div className="row"><IN name="company" label="Company (shown only to registered offices)" value={d.company} /><IN name="title" label="Public title (anonymised)" value={d.title} /></div>
        <TA name="headline" label="One-line description (anonymised, public)" value={d.headline} rows={2} />
        <div className="row"><label>Structure<select name="category" defaultValue={d.category}><option>Pre-IPO primary</option><option>Pre-IPO secondary</option><option>Growth round</option><option>SME IPO anchor</option></select></label></div>
        <div className="row"><IN name="asOf" label="Score and tracker as of" value={d.asOf} ph="12 Oct 2026" /></div>
        <div className="score-rubric" id="score">
          <span className="k">Desk Score · {rubricTotal(d.scoreParts) != null ? <>{rubricTotal(d.scoreParts)!.toFixed(1)} from the rubric</> : d.score != null ? <>{d.score.toFixed(1)}, entered by hand (not yet scored on the rubric)</> : "not set"}</span>
          <p className="fine">Mark each area 0–10 against the checklist and give a one-line reason. When every area is marked, the weighted total becomes the Desk Score. The bar for the desk is {DESK_BAR.toFixed(1)}: a total below it is not saved, because such a company is not listed. The marks and reasons stay with the desk; the site shows only the total and what the score weighs.</p>
          <table className="tbl rubric"><thead><tr><th>Area</th><th>Weight</th><th>Mark</th><th>Reason (desk only)</th></tr></thead><tbody>
            {RUBRIC.map((r) => { const p = d.scoreParts?.[r.key]; return (
              <tr key={r.key}><td><b>{r.label}</b><details><summary className="fine">Checklist</summary><p className="fine">{r.guide}</p></details></td><td className="mono">{Math.round(r.weight * 100)}%</td>
                <td><input name={`sp_${r.key}`} inputMode="decimal" defaultValue={p?.v ?? ""} placeholder="0–10" style={{ width: 70 }} /></td>
                <td><input name={`sn_${r.key}`} defaultValue={p?.note ?? ""} placeholder="e.g. FY24–26 audited, cash conversion 82%" /></td></tr>); })}
          </tbody></table>
          <div className="row"><IN name="score" label="Score entered by hand (only until the rubric is complete)" value={d.score ?? ""} ph="8.4" hint={`${DESK_BAR.toFixed(1)} to 10. Leave empty to show 'assessment in progress'.`} /><span /></div>
        </div>
        <div className="row"><IN name="listingLabel" label="Target listing (label)" value={d.listingLabel} ph="Sept 2028" /><IN name="listingMonth" label="Target listing month" value={d.listingMonth} ph="2028-09" hint="YYYY-MM; leave empty if not set" /></div>
        <div className="row"><label>Listing on<select name="board" defaultValue={d.board ?? ""}><option value="">Not decided</option>{BOARDS.map((b) => <option key={b.id} value={b.id}>{b.long}</option>)}</select></label><label>Round sells<select name="issue" defaultValue={d.issue ?? ""}><option value="">Not set</option>{ISSUES.map((b) => <option key={b.id} value={b.id}>{b.long}</option>)}</select></label><IN name="listingNote" label="Listing note" value={d.listingNote} ph="exchange, merchant banker" /><IN name="sort" label="Order on the shelf" value={d.sort} /></div>
        <div className="row"><IN name="roundLabel" label="Round (registered offices)" value={d.roundLabel} /><IN name="preMoney" label="Pre-money" value={d.preMoney} /></div>
        <div className="row"><IN name="roundCr" label="Round size, ₹ crore (allocation book)" value={d.roundCr ?? ""} ph="50" hint="Used for coverage in the Pipeline; read from the round label when empty" /><span /></div>
        <div className="row"><IN name="peLabel" label="P/E trailing · forward" value={d.peLabel} /></div>
        <IN name="dataRoomUrl" label="Data bank: Google Drive folder link (layer 3, opens only from the NDA room)" value={d.dataRoomUrl} ph="https://drive.google.com/drive/folders/…" hint="Share the folder as 'Anyone with the link · Viewer' with downloading, printing and copying switched off (Drive: Share → Settings). Offices reach it only through the room, and every open is logged by name and office. Leave empty to show 'coming'." />
        <div className="row"><label>Card picture<select name="artKey" defaultValue={artKey}><option value="">{artKey ? "Keep current picture" : d.art?.startsWith("<img") ? "Your uploaded picture (keep)" : "Keep current picture"}</option>{Object.keys(ART).map((k) => <option key={k} value={k}>Built-in: {k}</option>)}</select></label>
          <IN name="ndaVersion" label="NDA version" value={d.ndaVersion} hint="Change it when the NDA text changes" /></div>
                <TA name="publicRisks" label="Short risk list (kept for the desk; no longer shown publicly, the room's risks are under In the room)" value={toText.list(d.publicRisks)} rows={3} />

        <h2>In the room</h2>
        <TA name="lede" label="Lede under the company name" value={r.lede} rows={2} />
        <TA name="why" label="Why it is on the desk" value={r.why} rows={2} />
        <TA name="founders" label="Founders and management: name | role | LinkedIn URL" value={toText.founders(r.founders)} rows={3} hint="One person per line, e.g. Anil Mehta | Founder and MD | https://www.linkedin.com/in/anilmehta. Shown with the company name to approved investors, on the overview and in the room. The link is optional." />
        <div className="row"><IN name="round" label="Round line" value={r.round} /><input type="hidden" name="ticket" value={r.ticket ?? ""} /></div>
        <IN name="committed" label="Committed so far (optional)" value={r.committed} />
        <div className="row"><IN name="fillCr" label="Round fill: ₹ Cr committed (shows a bar in the room; blank for none)" value={r.fill ? String(r.fill.committedCr) : ""} ph="12" />
          <label className="chk" style={{ alignSelf: "end" }}><input type="checkbox" name="fillAnchor" defaultChecked={!!r.fill?.anchor} /> The lead (anchor) investor is in</label></div>
        <IN name="fillNote" label="Line under the fill bar (optional)" value={r.fill?.note} ph="Individual tickets close the balance" />
        <TA name="snapshot" label="Snapshot: label | value | note" value={toText.cells(r.snapshot)} rows={6} />
        <TA name="risks" label="Key risks: title | text" value={toText.risks(r.risks)} rows={7} />
        <TA name="feed" label="What changed: date | text (newest first) · desk only, not shown to investors" value={toText.feed(r.feed)} rows={5} />
        <TA name="fin" label="Financials table: first line Year | FY25 | FY26 ..., then label | values" value={toText.fin(r.fin)} rows={6} />
        <div className="row"><IN name="finUnit" label="Financials unit" value={r.fin?.unit} ph="₹ Cr" /><IN name="peers" label="Listed peers" value={r.peers} /></div>
        <TA name="finNote" label="Note under the financials (sources, audit status)" value={r.fin?.note || ""} rows={2} />
        <TA name="pe" label="P/E chart: label | note | number" value={toText.pe(r.pe || [])} rows={3} />
        <TA name="multiples" label="Multiples: label | value | note" value={toText.cells(r.multiples)} rows={4} />
        <span id="compare" />
        <TA name="compare" label="Peer comparison (JSON) · the Peers tab in the room" value={(() => { const pc = r.compareDraft ?? peerCompareFor(d.slug, r.compare); return pc ? JSON.stringify(pc, null, 1) : ""; })()} rows={10}
          hint={r.compareDraft ? "An AI draft is waiting here. Check the figures and wording, then save the deal to put it in the room; until then the room shows nothing new." : r.compare ? "The desk's own edit is live in the room. Clear the box to go back to the researched comparison." : "This is the desk's researched comparison. Edit and save to make it this room's own; leave it unchanged to keep following the researched one. Clear it to hide the Peers tab only if no researched comparison exists."} />
        <TA name="terms" label="Terms: label | text" value={toText.terms(r.terms)} rows={8} />
        <TA name="path" label="IPO path: status | milestone | note" value={toText.path(r.path)} rows={6} />
        <TA name="checks" label="Desk diligence tracker: status | check | note | date" value={toText.checks(r.checks)} rows={9} />
        <TA name="mine" label="Office checklist (one per line)" value={toText.list(r.mine)} rows={4} />
        <div className="row"><TA name="alerts" label="Alert options" value={toText.list(r.alerts)} rows={4} /><TA name="passReasons" label="Pass reasons" value={toText.list(r.passReasons)} rows={4} /></div>
        <details><summary>Advanced: charts, stake, allocation slider and scenario (JSON)</summary>
          <TA name="highlight" label="Highlight donut (optional)" value={r.highlight ? JSON.stringify(r.highlight, null, 1) : ""} rows={4} />
          <TA name="stake" label="Stake bar: sizeCr, postCr (optional)" value={r.stake ? JSON.stringify(r.stake) : ""} rows={1} />
          <TA name="interest" label="Allocation slider" value={JSON.stringify(r.interest, null, 1)} rows={5} />
          <TA name="scenario" label="Scenario calculator (optional)" value={r.scenario ? JSON.stringify(r.scenario, null, 1) : ""} rows={5} />
        </details>

        <h2 id="ipo">Road to listing (offices that hold shares see this)</h2>
        <p className="fine">Fill each date as it happens; holders are told when a step is added. Dates as YYYY-MM-DD.</p>
        <div className="row3"><IN name="ipo_closed" label="Round closed, shares allotted" value={d.ipo.closed} ph="2026-11-20" /><IN name="ipo_drhp" label="Draft offer document filed" value={d.ipo.drhp} /><IN name="ipo_sebi" label="SEBI observations / exchange approval" value={d.ipo.sebi} /></div>
        <div className="row3"><IN name="ipo_rhp" label="Price band announced" value={d.ipo.rhp} /><IN name="ipo_priceBand" label="Price band" value={d.ipo.priceBand} ph="₹420–440" /><IN name="ipo_listing" label="Listing date" value={d.ipo.listing} /></div>
        <div className="row3"><IN name="ipo_listPrice" label="Listing-day close, ₹ per share" value={d.ipo.listPrice ?? ""} /><IN name="ipo_lastPrice" label="Latest price, ₹ per share" value={d.ipo.lastPrice ?? ""} /><IN name="ipo_lastAt" label="Latest price as of" value={d.ipo.lastAt} /></div>
        <IN name="ipo_note" label="One line for holders (optional)" value={d.ipo.note} ph="SEBI observations received; RHP expected in March" />
        <h3 id="issue" style={{ fontSize: 16, margin: "14px 0 4px" }}>The public issue (the IPO leg)</h3>
        <p className="fine">Once &ldquo;Price band announced&rdquo; above has a date, approved offices see this issue under IPOs on their dashboard and can register interest until it closes; partners see it on the partner desk. Nothing shows before that date. The <a href="/admin/ipo">IPO book</a> has the interest registered.</p>
        <div className="row3"><IN name="ipo_opens" label="Issue opens" value={d.ipo.opens} ph="2027-03-10" /><IN name="ipo_closes" label="Issue closes" value={d.ipo.closes} ph="2027-03-12" /><IN name="ipo_issueCr" label="Issue size, ₹ Cr" value={d.ipo.issueCr ?? ""} ph="50" /></div>
        <div className="row3"><IN name="ipo_exchange" label="Exchange" value={d.ipo.exchange} ph="BSE SME" /><IN name="ipo_lot" label="Lot size, in words" value={d.ipo.lot} ph="1,200 shares a lot, about ₹1.3 lakh" /><IN name="ipo_applyUrl" label="Where to apply (https link)" value={d.ipo.applyUrl} ph="https://…" /></div>
        <label className="chk"><input type="checkbox" name="promoterDemand" defaultChecked={d.promoterDemand} /> Show the promoter the total amount indicated (founder portal). Off: they see activity counts only.</label>
        <div className="adm-save"><button className="btn primary" type="submit">Save deal</button></div>
      </form>
      <section className="adm-card" id="picture"><h2 style={{ fontSize: 18, margin: "0 0 4px" }}>Card picture</h2><p className="fine" style={{ margin: 0 }}>Upload a photo for this deal&apos;s card. To use a built-in illustration instead, pick one under Card picture above and save the deal.</p><DealPictureUpload dealId={d.id} /></section>
      <h2 id="updates">Updates to holders ({holderN} {holderN === 1 ? "office holds" : "offices hold"} shares)</h2>
      <p className="fine">A note from the company to the offices that were allotted shares: the quarter against plan, orders, where the listing stands. The promoter drafts it in the founder portal, or write one here. Only holders see it, under their Portfolio, once published.</p>
      {updates.map((x) => (
        <form key={x.id} action={saveDealUpdate} className="form adm-card"><input type="hidden" name="dealId" value={d.id} /><input type="hidden" name="id" value={x.id} />
          <p className="fine"><span className={`pill ${x.status === "published" ? "ok" : "mid"}`}>{x.status === "published" ? "Published" : "Draft"}</span> {x.fromPromoter ? "From the promoter" : "From the desk"}{x.draftedBy ? ` · ${x.draftedBy}` : ""} · {fmtD(x.publishedAt ?? x.createdAt)}</p>
          <div className="row"><label>Title<input name="title" defaultValue={x.title} required maxLength={160} /></label><label>Period<input name="period" defaultValue={x.period ?? ""} maxLength={40} /></label></div>
          <label>Update<textarea name="body" rows={6} defaultValue={x.body} required maxLength={6000} /></label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn sm" type="submit">{x.status === "published" ? "Save changes" : "Save draft"}</button>
            {x.status !== "published" && can(me, "deals.publish") && <button className="btn sm primary" type="submit" name="publish" value="1">Publish to holders</button>}
            {x.status === "published" && <input type="hidden" name="publish" value="1" />}
            {isSuper(me) && <button className="btn sm ghost" type="submit" formAction={removeDealUpdate} formNoValidate>Remove</button>}
          </div></form>))}
      <details className="adm-card"><summary><b>Write an update</b></summary>
        <form action={saveDealUpdate} className="form"><input type="hidden" name="dealId" value={d.id} />
          <div className="row"><label>Title<input name="title" required maxLength={160} /></label><label>Period<input name="period" maxLength={40} placeholder="Q2 FY27" /></label></div>
          <label>Update<textarea name="body" rows={5} required maxLength={6000} /></label>
          <div style={{ display: "flex", gap: 8 }}><button className="btn sm" type="submit">Save draft</button>{can(me, "deals.publish") && <button className="btn sm primary" type="submit" name="publish" value="1">Publish to holders</button>}</div></form></details>

      {!pub && (
        <form action={requestPublish} className="form adm-card" id="ask-publish"><input type="hidden" name="id" value={d.id} />
          <b>Ask a super admin to {d.phase === "preparing" || d.phase === "coming" ? "announce this deal" : d.phase === "announced" ? "open the room" : "review this deal"}</b>
          <label>Note (optional)<input name="note" maxLength={600} placeholder="e.g. Numbers updated to FY26 audited; ready to go live" /></label>
          <div><button className="btn sm primary" type="submit">Send the request</button></div>
        </form>)}

      <h2 id="share">Send this deal to an office</h2>
      <p className="fine">A personal link that opens this deal&apos;s NDA. An office on the desk goes straight there once signed in. Someone new registers with their details filled in and their office approved, then lands on the NDA. Send it on WhatsApp or email yourself; the message names the sector, not the company.</p>
      <form action={createDealLink} className="form adm-card" id="make-link"><input type="hidden" name="dealId" value={d.id} />
        <label>An office on the desk<select name="officeId" defaultValue=""><option value="">— or someone new, below —</option>{approvedOffices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
        <div className="row3"><label>Name<input name="name" maxLength={120} /></label><label>Email<input name="email" type="email" maxLength={200} /></label><label>Family office<input name="officeName" maxLength={160} /></label></div>
        <div><button className="btn sm primary" type="submit">Make the link</button></div>
      </form>
      {links.length > 0 && <div className="cmpwrap"><table className="cmp plain dl-t"><thead><tr><th>For</th><th>Made</th><th>Opened</th><th>Link</th></tr></thead><tbody>
        {links.map((l) => {
          const url = `${SITE_URL}/go/${l.token}`;
          const who = l.officeId ? officeName.get(l.officeId) ?? `Office #${l.officeId}` : `${l.name}${l.officeName ? `, ${l.officeName}` : ""}`;
          const text = `${l.officeId ? "" : `${(l.name || "").split(" ")[0]}, `}a company the desk would like you to see: ${d.title} (${d.category}), target listing ${d.listingLabel}. It opens here: ${url}`;
          return <tr key={l.id} className={l.token === fresh ? "dl-new" : ""}><td><b>{who}</b>{!l.officeId && <small className="fine"><br />new · {l.registeredAt ? "registered, approved" : "not registered yet"}</small>}</td>
            <td>{l.createdAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} · {l.createdBy}</td>
            <td>{l.opens ? `${l.opens}× · last ${l.openedAt?.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}` : "Not yet"}</td>
            <td><div className="dl-acts"><input readOnly value={url} aria-label={`Link for ${who}`} /><button type="button" className="btn sm" data-copy={url}>Copy</button>
              <a className="btn sm" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener">WhatsApp</a></div></td></tr>; })}
      </tbody></table></div>}

      {isSuper(me) && !d.published && (
        <details className="adm-card" id="remove" style={{ marginBottom: 24 }}><summary><b>Remove this deal</b> <span className="fine">· only for a deal added by mistake or twice</span></summary>
          <form action={removeEmptyDeal} className="form" style={{ marginTop: 10 }}><input type="hidden" name="id" value={d.id} />
            <p className="fine">Works only while the deal is unpublished and has no history: no NDA, document, question, call, allocation request, task, desk note or file, link or view. Otherwise it tells you what is still attached. This cannot be undone.</p>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" name="sure" required /> Remove {d.company} (deal #{d.id}) for good</label>
            <div><button className="btn sm" type="submit">Remove deal</button></div></form>
        </details>)}

      <h2 id="promoters">Promoter access (founder portal)</h2>
      <p className="fine">The company&apos;s promoters sign in to see how the round is going: overview views, NDAs, room activity and questions, never which offices. They draft answers and suggest documents; nothing reaches offices until the desk posts it.{d.promoterDemand ? " They also see the total amount indicated." : " They do not see amounts (tick the box under Road to listing to show the total)."}</p>
      <ul className="feed">{promoters.length ? promoters.map((p) => (
        <li key={p.id}><b>{p.name}</b> · {p.email} · last sign-in {p.lastLoginAt ? p.lastLoginAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) : "never"}
          <form action={removePromoter} style={{ display: "inline" }}><input type="hidden" name="id" value={p.id} /> <button className="btn sm ghost" type="submit">Remove access</button></form></li>))
        : <li className="empty-li">No promoter has access yet.</li>}</ul>
      <form action={addPromoter} className="form adm-card" id="add-promoter"><input type="hidden" name="dealId" value={d.id} />
        <div className="row3"><label>Name<input name="name" required maxLength={120} /></label><label>Email<input name="email" type="email" required maxLength={200} /></label>
          <label>Temporary password<input name="password" minLength={8} maxLength={200} autoComplete="off" placeholder="8 characters or more" /></label></div>
        <div><button className="btn sm primary" type="submit">Give founder portal access</button> <a className="btn sm ghost" href={`/founder?deal=${d.slug}`}>See what they see</a></div>
      </form>

      <h2 id="docs">Documents</h2>
      <p className="fine">Paste a link to the file (for example a Google Drive file shared with “anyone with the link”, or any secure URL). Investors only reach it through the site, and every open is logged. Status “on request” shows the file exists but is shared only with offices that indicate interest.
        Choose who sees each file: <b>every approved investor, before the NDA</b> (the pitch deck, IM or teaser: shown on the deal&apos;s public overview to approved investors, layer 2), every office that signed this NDA (layer 3), only offices that requested an allocation (for a draft term sheet, say: others see it listed as opening after their request), or only the offices you pick (hold Ctrl or Cmd to pick several).</p>
      {[...docs, null].map((doc, i) => (
        <form key={doc?.id ?? "new"} action={saveDocument} className="form adm-row">
          <input type="hidden" name="dealId" value={d.id} /><input type="hidden" name="id" value={doc?.id ?? 0} />
          {doc?.status === "proposed" && <span className="pill mid" title={`Suggested by ${doc.proposedBy ?? "the promoter"} from the founder portal`}>From the promoter</span>}
          <input name="title" defaultValue={doc?.title} placeholder={doc ? "" : "New document title"} required={!doc} />
          <input name="kind" defaultValue={doc?.kind ?? ""} placeholder="PDF · 48 pp" style={{ maxWidth: 130 }} />
          <select name="status" defaultValue={doc?.status ?? "available"}><option value="available">Available</option><option value="on_request">On request</option><option value="requested">Requested from company</option>{doc?.status === "proposed" && <option value="proposed">Proposed by the promoter (hidden)</option>}</select>
          <input name="url" defaultValue={doc?.url ?? ""} placeholder="https://… link to the file" />
          <select name="audience" defaultValue={doc?.audience ?? "nda"} title="Who sees it">
            <option value="approved">Every approved investor, before the NDA (pitch deck, IM)</option><option value="nda">All offices with the NDA</option><option value="allocation">Only offices that requested an allocation</option><option value="offices">Only the offices selected</option></select>
          <select name="officeIds" multiple defaultValue={(doc?.officeIds ?? []).map(String)} title="Selected offices (hold Ctrl/Cmd to pick several)" className="adm-multi">
            {signedOffices.length ? signedOffices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>) : <option disabled value="">No office has signed this NDA yet</option>}</select>
          <input name="sort" defaultValue={doc?.sort ?? 100 + i} style={{ maxWidth: 60 }} />
          {doc && del && <label className="chk"><input type="checkbox" name="delete" /> delete</label>}
          <button className="btn sm" type="submit">{doc ? "Save" : "Add"}</button>
        </form>
      ))}

      <h2 id="qa">Q&amp;A</h2>
      {qs.map((q) => (
        <form key={q.id} action={answerQuestion} className="form adm-card">
          <input type="hidden" name="id" value={q.id} /><input type="hidden" name="back" value={`/admin/deals/${d.id}#qa`} />
          <label>Question{q.officeId ? (q.private ? " (private to the office that asked)" : " (from an office)") : ""}<input name="question" defaultValue={q.question} /></label>
          <div className="row"><label>Answer<textarea name="answer" rows={2} defaultValue={q.answer ?? q.draftAnswer ?? ""} />{!q.answer && q.draftAnswer && <span className="hint">{q.draftBy ? "Drafted by the assistant, not posted: check it, then save to post it." : "Drafted by the promoter; save to post it."}</span>}</label><label>Answered by<input name="by" defaultValue={q.answeredBy ?? (q.draftBy ? "Desk" : "Promoter")} /></label></div>
          <label className="chk"><input type="checkbox" name="hidden" defaultChecked={q.hidden} /> Hide from the room</label>
          <div><button className="btn sm" type="submit">Save</button></div>
        </form>
      ))}
      <form action={addQuestion} className="form adm-card"><input type="hidden" name="dealId" value={d.id} />
        <label>Add a question and answer to the room<input name="question" placeholder="Question" /></label>
        <div className="row"><label>Answer<textarea name="answer" rows={2} /></label><label>Answered by<input name="by" defaultValue="Promoter" /></label></div>
        <div><button className="btn sm" type="submit">Add</button></div></form>

      <h2 id="calls">Calls and promoter sessions</h2>
      {[...cs, null].map((c) => (
        <form key={c?.id ?? "new"} action={saveCall} className="form adm-card">
          <input type="hidden" name="id" value={c?.id ?? 0} /><input type="hidden" name="dealId" value={d.id} /><input type="hidden" name="back" value={`/admin/deals/${d.id}#calls`} />
          {c?.kind === "request" ? <p className="fine">Requested by an office · {c.slot} · {c.attendees}{c.questions ? ` · “${c.questions}”` : ""}</p> : <p className="fine">{c ? "Group session" : "Schedule a group session for every office with this NDA"}</p>}
          <div className="row"><label>Title<input name="title" defaultValue={c?.title ?? ""} placeholder="Promoter session" /></label>
            <label>Status<select name="status" defaultValue={c?.status ?? "Scheduled"}><option>Requested</option><option>Scheduled</option><option>Held</option><option>Declined</option></select></label></div>
          <div className="row"><label>When<input name="scheduledFor" defaultValue={c?.scheduledFor ?? ""} placeholder="16 Oct 2026, 4:00 pm" /></label><label>Written summary<textarea name="summary" rows={2} defaultValue={c?.summary ?? ""} /></label></div>
          <div><button className="btn sm" type="submit">{c ? "Save" : "Add session"}</button></div>
        </form>
      ))}
    </>
  );
}
