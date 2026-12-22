import Link from "next/link";
import type { DealView } from "@/lib/land/server/deals";
import type { OwnerActor } from "@/lib/land/server/actors";
import { crossRefs, fundMatches, infraNear } from "@/lib/land/server/intel";
import { listBrokers } from "@/lib/land/server/intel";
import { ActionForm } from "@/components/land/ActionForm";
import { PendingButton } from "@/components/land/PendingButton";
import { Badge, Dot, label } from "@/components/land/ui";
import { DealFields } from "../../DealFields";
import { updateDealAction, updateSiteAction } from "../../actions";
import { CATALOGUE, MODULE_LABEL, MODULES } from "@/lib/land/server/vetting/catalogue";
import { formatAcres, formatINR } from "@/lib/land/units";

export async function Overview({ v, me }: { v: DealView; me: OwnerActor }) {
  const [xr, matches, infra, brokers] = await Promise.all([crossRefs(me, v.deal.id), fundMatches(me, v.deal.id), infraNear(me, v.location), listBrokers(me)]);
  const reds = v.checks.filter((c) => c.status === "red");
  return (
    <>
      <div className="grid-2">
        <section className="panel">
          <h2>Checklist by module</h2>
          <table>
            <tbody>
              {MODULES.map((m) => {
                const cs = v.checks.filter((c) => c.module === m);
                const g = cs.filter((c) => c.status === "green").length;
                const r = cs.filter((c) => c.status === "red").length;
                return (
                  <tr key={m}>
                    <td><Dot status={r ? "red" : g === cs.length ? "green" : "amber"} /> <Link href={`/admin/land/deals/${v.deal.id}?tab=vetting#${m}`}>{MODULE_LABEL[m]}</Link></td>
                    <td className="num small muted">{g} of {cs.length} green{r ? ` · ${r} red` : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {reds.length > 0 && (
            <>
              <h3 style={{ marginTop: "1rem" }}>Red flags</h3>
              <ul className="xref">
                {reds.map((c) => (
                  <li key={c.id}><Dot status="red" /> {CATALOGUE.find((k) => k.key === c.itemKey)?.label}{c.value ? <span className="muted"> — {c.value}</span> : null}</li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section className="panel">
          <h2>Net usable area</h2>
          <table>
            <tbody>
              <tr><td>Gross (7/12, live survey numbers)</td><td className="num">{formatAcres(v.usable.grossSqm)}</td></tr>
              {v.usable.deductions.map((d) => (
                <tr key={d.label}><td>less {d.label}{d.note ? <span className="small muted"> ({d.note})</span> : null}</td><td className="num">{formatAcres(d.sqm)}</td></tr>
              ))}
              <tr><td><strong>Net usable</strong></td><td className="num"><strong>{formatAcres(v.usable.netSqm)}</strong></td></tr>
            </tbody>
          </table>
          {v.usable.unknowns.length > 0 && <p className="small muted" style={{ marginTop: "0.6rem" }}>Still to confirm (net may fall): {v.usable.unknowns.join("; ")}.</p>}
          <ActionForm action={updateSiteAction.bind(null, v.deal.id, "otherDeductionSqm")} className="compact">
            <label>Other deduction (m²)<input name="otherDeductionSqm" inputMode="decimal" defaultValue={v.site.otherDeductionSqm ?? ""} /></label>
            <label>What it is<input name="otherDeductionNote" defaultValue={v.site.otherDeductionNote ?? ""} /></label>
            <div><button className="secondary" type="submit">Save</button></div>
          </ActionForm>
        </section>
      </div>

      <div className="grid-2">
        <section className="panel">
          <h2>Fund fit</h2>
          {matches.length === 0 ? (
            <p className="muted">No funds yet. Add them under Funds.</p>
          ) : (
            <ul className="xref">
              {matches.map((m) => (
                <li key={m.fund.id}>
                  <Badge status={m.fit} /> <Link href={`/admin/land/funds/${m.fund.id}`}>{m.fund.name}</Link>
                  {m.onTrack && <span className="tag">{label(m.onTrack.stage)}</span>}
                  {m.reasons.length > 0 && <div className="small muted">Outside: {m.reasons.join("; ")}</div>}
                  {m.unknowns.length > 0 && <div className="small muted">To confirm: {m.unknowns.join(", ")}</div>}
                  {m.pastPasses.length > 0 && <div className="small muted">Passed before on {m.pastPasses.map((p) => `${p.deal}${p.reason ? ` (${p.reason})` : ""}`).join("; ")}</div>}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel">
          <h2>Across deals</h2>
          {xr.length === 0 ? (
            <p className="muted">No overlap with other deals, and no red flags recorded nearby.</p>
          ) : (
            <ul className="xref">
              {xr.map((x, i) => (
                <li key={i}>
                  <span className="kind">{x.kind === "redflag" ? "red flag" : x.kind}</span>
                  {x.dealId && x.kind !== "redflag" ? <Link href={`/admin/land/deals/${x.dealId}`}>{x.detail}</Link> : x.detail}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="grid-2">
        <section className="panel">
          <h2>Distances</h2>
          {v.distances.length === 0 ? (
            <p className="muted">Map a boundary or set the deal&apos;s location to compute distances.</p>
          ) : (
            <table>
              <tbody>
                {v.distances.slice(0, 8).map((d) => (
                  <tr key={d.name}><td>{d.name}</td><td className="num">{d.km.toFixed(1)} km</td></tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="small muted" style={{ marginTop: "0.5rem" }}>Straight line; road distance is usually 1.2–1.5× this.</p>
        </section>
        <section className="panel">
          <h2>Infrastructure within 15 km</h2>
          {infra.length === 0 ? (
            <p className="muted">None recorded. Add projects under Intelligence.</p>
          ) : (
            <ul className="xref">
              {infra.map((p) => (
                <li key={p.id}>{p.name} <span className="muted small">({p.kind}{p.status ? `, ${p.status}` : ""}) · {p.km.toFixed(1)} km</span></li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel">
        <h2>Deal details and economics</h2>
        <dl className="facts" style={{ marginBottom: "1rem" }}>
          <dt>Role</dt><dd>{label(v.deal.role)}{v.deal.feePct ? ` · ${v.deal.feePct}% fee${v.deal.feePayer ? ` paid by ${v.deal.feePayer}` : ""} (${label(v.deal.feeStatus).toLowerCase()})` : ""}</dd>
          <dt>Capital</dt><dd>{[v.deal.ownCapital && `own ${formatINR(v.deal.ownCapital)}`, v.deal.investorCapital && `investors ${formatINR(v.deal.investorCapital)}`].filter(Boolean).join(" · ") || "—"}{v.deal.entryRatePerAcre ? ` · entry ${formatINR(v.deal.entryRatePerAcre)}/ac` : ""}</dd>
          {v.deal.summary && (<><dt>Summary</dt><dd>{v.deal.summary}</dd></>)}
        </dl>
        <details>
          <summary>Edit details</summary>
          <ActionForm action={updateDealAction.bind(null, v.deal.id)} className="compact">
            <DealFields d={v.deal} brokers={brokers.map((b) => ({ id: b.id, name: b.name }))} />
            <div className="wide"><PendingButton pendingText="Saving…">Save details</PendingButton></div>
          </ActionForm>
        </details>
      </section>
    </>
  );
}
