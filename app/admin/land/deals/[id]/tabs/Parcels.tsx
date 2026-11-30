import type { DealView } from "@/lib/land/server/deals";
import { ActionForm } from "@/components/land/ActionForm";
import { Badge, label } from "@/components/land/ui";
import { addOwnerAction, addParcelAction, deleteOwnerAction, deleteParcelAction, updateOwnerAction, updateParcelAction } from "../../actions";
import { formatAcres, formatHR, formatINR } from "@/lib/land/units";

type P = DealView["parcels"][number];
const v = (x: unknown) => (x == null ? "" : String(x));
const hr = (sqm: string | null) => (sqm ? formatHR(Number(sqm)).replace(" H.R.", "") : "");

function opts(list: [string, string][]) {
  return list.map(([k, l]) => <option key={k} value={k}>{l}</option>);
}
const TENURE: [string, string][] = [["unknown", "Not yet read"], ["class_1", "Class I"], ["class_2", "Class II / restricted"], ["tenancy", "Tenancy (32M / kul)"], ["tribal", "Tribal (s.36)"], ["government", "Government / gairan"], ["inam_watan", "Inam / watan"]];
const NA: [string, string][] = [["unknown", "Not known"], ["not_needed", "Not needed"], ["needed", "Needed"], ["applied", "Applied"], ["granted", "Granted"]];
const MOJ: [string, string][] = [["unknown", "Not known"], ["not_applied", "Not applied"], ["applied", "Applied"], ["done", "Done"], ["disputed", "Disputed"]];
const AGG: [string, string][] = [["identified", "Identified"], ["in_talks", "In talks"], ["agreed", "Agreed"], ["token_paid", "Token paid"], ["registered", "Registered"], ["holdout", "Holdout"], ["dropped", "Dropped"]];
const CONSENT: [string, string][] = [["unknown", "Not known"], ["not_approached", "Not approached"], ["in_talks", "In talks"], ["consented", "Consented"], ["refused", "Refused"]];
const SIGN: [string, string][] = [["not_signed", "Not signed"], ["mou", "MoU"], ["token", "Token"], ["agreement_to_sell", "Agreement to sell"], ["sale_deed", "Sale deed"], ["poa", "POA"]];

function ParcelFields({ p }: { p?: P }) {
  return (
    <>
      <label>Survey / gat no.<input name="surveyNo" defaultValue={p?.surveyNo ?? ""} required={!p} placeholder="45/2A" /></label>
      <label>Village (if different)<input name="village" defaultValue={v(p?.village)} /></label>
      <label>Area per 7/12 (H.R. or ac)<input name="area712" defaultValue={hr(p?.area712Sqm ?? null)} placeholder="1.20.50 or 3 ac" /></label>
      <label>Pot kharaba (H.R.)<input name="potKharaba" defaultValue={hr(p?.potKharabaSqm ?? null)} /></label>
      <label>Area per mojani (H.R.)<input name="areaMeasured" defaultValue={hr(p?.areaMeasuredSqm ?? null)} /></label>
      <label>Tenure<select name="tenure" defaultValue={p?.tenure ?? "unknown"}>{opts(TENURE)}</select></label>
      <label>NA<select name="naStatus" defaultValue={p?.naStatus ?? "unknown"}>{opts(NA)}</select></label>
      <label>Mojani<select name="mojaniStatus" defaultValue={p?.mojaniStatus ?? "unknown"}>{opts(MOJ)}</select></label>
      <label>Aggregation<select name="aggStatus" defaultValue={p?.aggStatus ?? "identified"}>{opts(AGG)}</select></label>
      <label>Agreed rate / acre<input name="agreedRatePerAcre" defaultValue={p?.agreedRatePerAcre ? `${Number(p.agreedRatePerAcre) / 1e7} Cr` : ""} /></label>
      <label>Holdout risk<select name="holdoutRisk" defaultValue={p?.holdoutRisk ?? ""}><option value="">—</option>{opts([["low", "Low"], ["medium", "Medium"], ["high", "High"]])}</select></label>
      <label>Zone<input name="zone" defaultValue={v(p?.zone)} /></label>
      <label className="wide">Holdout reason<input name="holdoutReason" defaultValue={v(p?.holdoutReason)} /></label>
      <label className="wide">Encumbrances / other rights (from 7/12)<input name="encumbrances" defaultValue={v(p?.encumbrances)} /></label>
      <label className="wide">Notes<textarea name="notes" defaultValue={v(p?.notes)} /></label>
    </>
  );
}

function OwnerFields({ o }: { o?: P["owners"][number] }) {
  return (
    <>
      <label>Name<input name="name" defaultValue={o?.name ?? ""} required={!o} /></label>
      <label>Share<input name="share" defaultValue={v(o?.share)} placeholder="0.40 H.R. or 1/3" /></label>
      <label>Relation<input name="relation" defaultValue={v(o?.relation)} placeholder="Legal heir of …" /></label>
      <label>Consent<select name="consent" defaultValue={o?.consent ?? "unknown"}>{opts(CONSENT)}</select></label>
      <label>Signing<select name="signing" defaultValue={o?.signing ?? "not_signed"}>{opts(SIGN)}</select></label>
      <label>Contact route<input name="contactRoute" defaultValue={v(o?.contactRoute)} /></label>
      <label className="inline"><input type="checkbox" name="isMinor" value="true" defaultChecked={o?.isMinor} /> Minor</label>
      <label className="inline"><input type="checkbox" name="deceased" value="true" defaultChecked={o?.deceased} /> Deceased</label>
      <label className="inline"><input type="checkbox" name="kycDone" value="true" defaultChecked={o?.kycDone} /> KYC done</label>
    </>
  );
}

export function Parcels({ v: view }: { v: DealView }) {
  const id = view.deal.id;
  const total = view.parcels.filter((p) => p.aggStatus !== "dropped").reduce((s, p) => s + Number(p.area712Sqm ?? 0), 0);
  return (
    <>
      <section className="panel">
        <h2>Survey numbers</h2>
        {view.parcels.length === 0 ? (
          <div className="empty">No survey numbers yet. Add them below, or upload a KML and choose &quot;add shapes that don&apos;t match&quot; on the Map tab.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Survey no.</th><th className="num">7/12 area</th><th className="num">Acres</th><th className="num">Mapped</th><th>Tenure</th><th>NA</th><th>Status</th><th>Owners</th><th className="num">Rate/ac</th></tr>
              </thead>
              <tbody>
                {view.parcels.map((p) => {
                  const a = p.area712Sqm ? Number(p.area712Sqm) : null;
                  const m = p.areaMappedSqm ? Number(p.areaMappedSqm) : null;
                  const gap = a && m ? ((m - a) / a) * 100 : null;
                  const consented = p.owners.filter((o) => o.consent === "consented").length;
                  return (
                    <tr key={p.id}>
                      <td><a href={`#p-${p.id}`}>{p.surveyNo}</a>{p.village ? <div className="small muted">{p.village}</div> : null}</td>
                      <td className="num">{a ? formatHR(a) : "—"}</td>
                      <td className="num">{a ? formatAcres(a).replace(" ac", "") : "—"}</td>
                      <td className="num">{m ? formatAcres(m).replace(" ac", "") : "—"}{gap != null && Math.abs(gap) > 3 ? <div className="small warn-text">{gap > 0 ? "+" : ""}{gap.toFixed(1)}%</div> : null}</td>
                      <td>{label(p.tenure)}</td>
                      <td>{label(p.naStatus)}</td>
                      <td><Badge status={p.aggStatus} />{p.holdoutRisk === "high" ? <div className="small warn-text">high holdout risk</div> : null}</td>
                      <td>{p.owners.length ? `${consented}/${p.owners.length} consented` : "—"}</td>
                      <td className="num">{p.agreedRatePerAcre ? formatINR(p.agreedRatePerAcre) : "—"}</td>
                    </tr>
                  );
                })}
                <tr><td><strong>Total (live)</strong></td><td className="num"><strong>{formatHR(total)}</strong></td><td className="num"><strong>{formatAcres(total).replace(" ac", "")}</strong></td><td colSpan={6} /></tr>
              </tbody>
            </table>
          </div>
        )}
        <details style={{ marginTop: "0.75rem" }}>
          <summary>Add a survey number</summary>
          <ActionForm action={addParcelAction.bind(null, id)} className="compact">
            <ParcelFields />
            <div className="wide"><button type="submit">Add</button></div>
          </ActionForm>
        </details>
      </section>

      {view.parcels.map((p) => (
        <section className="panel" key={p.id} id={`p-${p.id}`}>
          <h2>Survey no. {p.surveyNo} <span className="small muted">· {p.owners.length} owner{p.owners.length === 1 ? "" : "s"}</span></h2>
          {p.owners.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Owner</th><th>Share</th><th>Consent</th><th>Signing</th><th>Flags</th><th /></tr></thead>
                <tbody>
                  {p.owners.map((o) => (
                    <tr key={o.id}>
                      <td>{o.name}{o.relation ? <div className="small muted">{o.relation}</div> : null}</td>
                      <td>{o.share ?? "—"}</td>
                      <td><Badge status={o.consent} /></td>
                      <td>{label(o.signing)}</td>
                      <td className="small">{[o.isMinor && "minor", o.deceased && "deceased", o.kycDone && "KYC done"].filter(Boolean).join(", ") || "—"}</td>
                      <td>
                        <details>
                          <summary className="small">Edit</summary>
                          <ActionForm action={updateOwnerAction.bind(null, id, o.id)} className="compact"><OwnerFields o={o} /><div><button type="submit">Save</button></div></ActionForm>
                          <form action={deleteOwnerAction.bind(null, id, o.id)}><button className="link" type="submit">Remove owner</button></form>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <details>
            <summary>Add an owner or legal heir</summary>
            <ActionForm action={addOwnerAction.bind(null, id, p.id)} className="compact"><OwnerFields /><div><button type="submit">Add owner</button></div></ActionForm>
          </details>
          <details>
            <summary>Edit survey number</summary>
            <ActionForm action={updateParcelAction.bind(null, id, p.id)} className="compact"><ParcelFields p={p} /><div className="wide"><button type="submit">Save</button></div></ActionForm>
            <form action={deleteParcelAction.bind(null, id, p.id)}><button className="link" type="submit">Delete this survey number</button></form>
          </details>
        </section>
      ))}
    </>
  );
}
