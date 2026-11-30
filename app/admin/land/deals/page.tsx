import Link from "next/link";
import { requireOwner } from "@/lib/land/server/session";
import { listDeals, STAGE_LABEL, STAGES, type Stage } from "@/lib/land/server/deals";
import { Counts, Dot } from "@/components/land/ui";
import { formatINR } from "@/lib/land/units";

export default async function DealsPage({ searchParams }: { searchParams: Promise<{ corridor?: string }> }) {
  const me = await requireOwner();
  const { corridor } = await searchParams;
  const all = await listDeals(me);
  const archived = await listDeals(me, { archived: true });
  const corridors = [...new Set(all.map((d) => d.corridor).filter(Boolean))] as string[];
  const deals = corridor ? all.filter((d) => d.corridor === corridor) : all;
  const live = deals.filter((d) => d.stage !== "dropped");
  const dropped = deals.filter((d) => d.stage === "dropped");
  const stages = STAGES.filter((s) => s !== "dropped");
  const totalNet = live.reduce((s, d) => s + d.netAcres, 0);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Deals</h1>
          <p className="muted">
            {live.length} live · {totalNet.toFixed(0)} net acres under review{dropped.length ? ` · ${dropped.length} dropped` : ""}
          </p>
        </div>
        <div className="actions">
          {corridors.length > 1 && (
            <form className="actions">
              <select name="corridor" defaultValue={corridor ?? ""} aria-label="Corridor">
                <option value="">All corridors</option>
                {corridors.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <button className="secondary" type="submit">Filter</button>
            </form>
          )}
          <Link href="/admin/land/deals/new"><button type="button">New deal</button></Link>
        </div>
      </div>
      {live.length > 0 && (
        <p className="summary-line">
          {stages.map((s) => {
            const n = live.filter((d) => d.stage === s).length;
            return n ? <span key={s}><strong>{n}</strong> at {STAGE_LABEL[s]}</span> : null;
          })}
          {live.some((d) => d.stalled) && <span><strong>{live.filter((d) => d.stalled).length}</strong> stalled over 3 weeks</span>}
          {live.some((d) => d.verdict === "red") && <span><strong>{live.filter((d) => d.verdict === "red").length}</strong> with a red flag</span>}
        </p>
      )}
      {deals.length === 0 ? (
        <div className="empty">No deals yet. Add one, or send a WhatsApp export to Claude in chat and it will be loaded here.</div>
      ) : (
        <div className="board">
          {stages.map((s) => {
            const col = live.filter((d) => d.stage === s);
            return (
              <section className="col" key={s} aria-label={STAGE_LABEL[s]}>
                <h3>
                  {STAGE_LABEL[s as Stage]} <span>{col.length}</span>
                </h3>
                {col.map((d) => (
                  <Link key={d.id} href={`/admin/land/deals/${d.id}`} className={`card-deal ${d.stalled ? "stalled" : ""}`}>
                    <strong>
                      <Dot status={d.verdict} /> {d.name.replace(/^RE · /, "")}
                    </strong>
                    <div className="meta">
                      <span>{d.netAcres ? `${d.netAcres.toFixed(1)} net ac` : d.targetAcres ? `${Number(d.targetAcres)} ac target` : "area —"}</span>
                      {d.brokerName && <span>via {d.brokerName}</span>}
                    </div>
                    <div className="meta">
                      <Counts counts={d.counts} />
                      {d.stalled && <span title="Over 3 weeks at this stage">{d.daysAtStage}d</span>}
                      {d.pitchCount > 0 && <span>{d.pitchCount} fund{d.pitchCount > 1 ? "s" : ""}</span>}
                    </div>
                  </Link>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {dropped.length > 0 && (
        <details className="panel" style={{ marginTop: "1.25rem" }}>
          <summary>Dropped ({dropped.length})</summary>
          <table>
            <tbody>
              {dropped.map((d) => (
                <tr key={d.id}>
                  <td><Link href={`/admin/land/deals/${d.id}`}>{d.name}</Link></td>
                  <td className="muted">{d.brokerName ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {archived.length > 0 && (
        <details className="panel" style={{ marginTop: "1.25rem" }}>
          <summary>Archived ({archived.length})</summary>
          <table>
            <tbody>
              {archived.map((d) => (
                <tr key={d.id}>
                  <td><Link href={`/admin/land/deals/${d.id}`}>{d.name}</Link></td>
                  <td className="muted">{d.stage === "dropped" ? "Dropped" : STAGE_LABEL[d.stage as Stage]}</td>
                  <td className="muted">{d.brokerName ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <p className="small muted">Price figures use {formatINR(1e7)} = 1 crore. Straight-line distances only.</p>
    </>
  );
}
