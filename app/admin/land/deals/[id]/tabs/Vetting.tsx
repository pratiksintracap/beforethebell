import type { DealView } from "@/lib/land/server/deals";
import { CATALOGUE, MODULE_LABEL, MODULES, type Module } from "@/lib/land/server/vetting/catalogue";
import { DEFAULT_CUT_FILL_RATE, HT_ROW_WIDTH_M, type Site } from "@/lib/land/server/vetting/site";
import { ActionForm } from "@/components/land/ActionForm";
import { Dot } from "@/components/land/ui";
import { resetCheckAction, setCheckAction, updateSiteAction } from "../../actions";
import { DOC_LABEL, type DocType } from "@/lib/land/server/documents";

const v = (x: unknown) => (x == null ? "" : String(x));

function Select({ name, value, options }: { name: string; value?: string; options: [string, string][] }) {
  return (
    <select name={name} defaultValue={value ?? ""}>
      <option value="">—</option>
      {options.map(([k, l]) => (
        <option key={k} value={k}>{l}</option>
      ))}
    </select>
  );
}

const TRI: [string, string][] = [["yes", "Yes"], ["no", "No"], ["unknown", "Not known"]];

function SiteForm({ v: view, module }: { v: DealView; module: Module }) {
  const s: Site = view.site;
  const id = view.deal.id;
  if (module === "road")
    return (
      <ActionForm action={updateSiteAction.bind(null, id, "road")} className="compact">
        <label>Road width (m)<input name="widthM" inputMode="decimal" defaultValue={v(s.road.widthM)} /></label>
        <label>Frontage (m)<input name="frontageM" inputMode="decimal" defaultValue={v(s.road.frontageM)} /></label>
        <label>Road type<Select name="type" value={s.road.type} options={[["NH", "National highway"], ["SH", "State highway"], ["MDR", "Major district road"], ["ODR", "Other district road"], ["village", "Village road"], ["private", "Private road"], ["none", "No road"], ["unknown", "Not known"]]} /></label>
        <label>Legal access<Select name="legalAccess" value={s.road.legalAccess} options={[["on_record", "On record"], ["in_use_only", "In use, not on record"], ["none", "None"], ["unknown", "Not known"]]} /></label>
        <label>40 ft trailers<Select name="trailerAccess" value={s.road.trailerAccess} options={[["ok", "Clear"], ["constrained", "Constrained"], ["no", "Not possible"], ["unknown", "Not known"]]} /></label>
        <label>DP/RP road<Select name="dpRoad" value={s.road.dpRoad} options={[["none", "None over the plot"], ["adds", "Improves access"], ["cuts", "Cuts the plot"], ["unknown", "Not known"]]} /></label>
        <label>Area cut by DP road (m²)<input name="dpRoadCutSqm" inputMode="decimal" defaultValue={v(s.road.dpRoadCutSqm)} /></label>
        <label className="wide">Trailer access notes<input name="trailerNotes" defaultValue={v(s.road.trailerNotes)} placeholder="Turning radius at entry, gradient, low bridge at …" /></label>
        <div><button className="secondary" type="submit">Save road inputs</button></div>
      </ActionForm>
    );
  if (module === "contour")
    return (
      <ActionForm action={updateSiteAction.bind(null, id, "contour")} className="compact">
        <label>Level vs road (m, + above)<input name="levelDiffToRoadM" inputMode="decimal" defaultValue={v(s.contour.levelDiffToRoadM)} /></label>
        <label>Cut + fill volume (m³)<input name="cutFillCum" inputMode="decimal" defaultValue={v(s.contour.cutFillCum)} /></label>
        <label>Rate (₹/m³, default {DEFAULT_CUT_FILL_RATE})<input name="cutFillRatePerCum" inputMode="decimal" defaultValue={v(s.contour.cutFillRatePerCum)} /></label>
        <label>Flood risk<Select name="floodRisk" value={s.contour.floodRisk} options={[["low", "Low"], ["medium", "Medium"], ["high", "High"], ["unknown", "Not known"]]} /></label>
        <label>Nala on plot<Select name="nala" value={s.contour.nala} options={TRI} /></label>
        <label>Nala + buffer (m²)<input name="nalaBufferSqm" inputMode="decimal" defaultValue={v(s.contour.nalaBufferSqm)} /></label>
        <label>Forest / ESZ / CRZ<Select name="ecoZone" value={s.contour.ecoZone} options={[["none", "None"], ["forest", "Forest"], ["esz", "Eco-sensitive zone"], ["crz", "CRZ"], ["wetland", "Wetland"], ["unknown", "Not known"]]} /></label>
        <label>Indicative min level (m)<input name="indicative.minM" inputMode="decimal" defaultValue={v(s.contour.indicative?.minM)} /></label>
        <label>Indicative max level (m)<input name="indicative.maxM" inputMode="decimal" defaultValue={v(s.contour.indicative?.maxM)} /></label>
        <label>Indicative slope (%)<input name="indicative.slopePct" inputMode="decimal" defaultValue={v(s.contour.indicative?.slopePct)} /></label>
        <label>Elevation source<input name="indicative.source" defaultValue={v(s.contour.indicative?.source)} placeholder="e.g. SRTM 30 m" /></label>
        <div><button className="secondary" type="submit">Save contour inputs</button></div>
      </ActionForm>
    );
  if (module === "zoning")
    return (
      <ActionForm action={updateSiteAction.bind(null, id, "zoning")} className="compact">
        <label>Zone<input name="zone" defaultValue={v(s.zoning.zone)} placeholder="Industrial (I-1), Agricultural…" /></label>
        <label>Authority<Select name="authority" value={s.zoning.authority} options={["MMRDA", "PMRDA", "MIDC", "Collector", "Gram Panchayat", "Municipal Corporation", "Other", "unknown"].map((a) => [a, a === "unknown" ? "Not known" : a])} /></label>
        <label>Plan<input name="plan" defaultValue={v(s.zoning.plan)} placeholder="Regional / development plan" /></label>
        <label>Convertible to industrial<Select name="convertible" value={s.zoning.convertible} options={TRI} /></label>
        <label>FSI<input name="fsi" inputMode="decimal" defaultValue={v(s.zoning.fsi)} /></label>
        <label>Setbacks (m²)<input name="setbackSqm" inputMode="decimal" defaultValue={v(s.zoning.setbackSqm)} /></label>
        <label>Open space (%)<input name="openSpacePct" inputMode="decimal" defaultValue={v(s.zoning.openSpacePct)} /></label>
        <label>NA premium estimate (₹)<input name="naPremium" inputMode="decimal" defaultValue={v(s.zoning.naPremium)} /></label>
        <div><button className="secondary" type="submit">Save zoning inputs</button></div>
      </ActionForm>
    );
  if (module === "utilities")
    return (
      <ActionForm action={updateSiteAction.bind(null, id, "utilities")} className="compact">
        <label>Water<Select name="water" value={s.utilities.water} options={[["borewell", "Borewell"], ["midc", "MIDC"], ["gram_panchayat", "Gram panchayat"], ["tanker", "Tanker"], ["none", "None"], ["unknown", "Not known"]]} /></label>
        <label>HT line crosses<Select name="ht" value={s.utilities.ht} options={TRI} /></label>
        <label>HT voltage (kV)<input name="htKv" inputMode="decimal" defaultValue={v(s.utilities.htKv)} /></label>
        <label>HT length inside plot (m)<input name="htLengthM" inputMode="decimal" defaultValue={v(s.utilities.htLengthM)} /></label>
        <label>HT corridor area (m², overrides)<input name="htCorridorSqm" inputMode="decimal" defaultValue={v(s.utilities.htCorridorSqm)} /></label>
        <label>Pipeline crosses<Select name="pipeline" value={s.utilities.pipeline} options={TRI} /></label>
        <label>Pipeline corridor (m²)<input name="pipelineCorridorSqm" inputMode="decimal" defaultValue={v(s.utilities.pipelineCorridorSqm)} /></label>
        <label>Nearest substation<input name="substation" defaultValue={v(s.utilities.substation)} /></label>
        <label>Substation distance (km)<input name="substationKm" inputMode="decimal" defaultValue={v(s.utilities.substationKm)} /></label>
        <label>Substation voltage (kV)<input name="substationKv" inputMode="decimal" defaultValue={v(s.utilities.substationKv)} /></label>
        <label>Load available (MVA)<input name="loadMva" inputMode="decimal" defaultValue={v(s.utilities.loadMva)} /></label>
        <p className="wide small muted" style={{ margin: 0 }}>
          Corridor widths used when only voltage and length are given: {Object.entries(HT_ROW_WIDTH_M).map(([k, w]) => `${k} kV ${w} m`).join(", ")} (Ministry of Power right-of-way norms).
        </p>
        <div><button className="secondary" type="submit">Save utility inputs</button></div>
      </ActionForm>
    );
  return null;
}

export function Vetting({ v: view }: { v: DealView }) {
  const docs = view.documents;
  return (
    <>
      <p className="muted">
        Lines marked <span className="tag">auto</span> follow the deal&apos;s data. Setting one by hand stops that; clearing a red needs a written reason, which is logged.
        Anything unknown stays amber. Boundary, title and survey numbers are edited on their own tabs.
      </p>
      {MODULES.map((m) => {
        const items = CATALOGUE.filter((c) => c.module === m);
        return (
          <section className="panel" key={m} id={m}>
            <h2>{MODULE_LABEL[m]}</h2>
            <ul className="checks">
              {items.map((item) => {
                const c = view.checks.find((x) => x.itemKey === item.key);
                if (!c) return null;
                const doc = c.documentId ? docs.find((d) => d.id === c.documentId) : null;
                return (
                  <li key={item.key}>
                    <Dot status={c.status} />
                    <div>
                      <div className="label">
                        {item.label}
                        {c.auto && item.rule ? <span className="tag">auto</span> : <span className="tag">by hand</span>}
                        {c.overrideReason && <span className="tag override">override</span>}
                      </div>
                      {c.value && <div className="value">{c.value}</div>}
                      {c.evidence && <div className="value">Evidence: {c.evidence}</div>}
                      {doc && <div className="value">Document: <a href={`/api/land/documents/${doc.id}`}>{doc.filename}</a></div>}
                      {c.overrideReason && <div className="value">Override reason: {c.overrideReason}</div>}
                      {item.help && <div className="small muted">{item.help}</div>}
                    </div>
                    <details>
                      <summary>Edit</summary>
                      <ActionForm action={setCheckAction.bind(null, view.deal.id, item.key)} className="compact">
                        <label>
                          Status
                          <select name="status" defaultValue={c.status}>
                            <option value="green">Green — verified</option>
                            <option value="amber">Amber — open</option>
                            <option value="red">Red — problem</option>
                          </select>
                        </label>
                        <label className="wide">Finding<input name="value" defaultValue={c.value ?? ""} /></label>
                        <label className="wide">Evidence (document, page, source)<input name="evidence" defaultValue={c.evidence ?? ""} /></label>
                        <label>
                          Linked document
                          <select name="documentId" defaultValue={c.documentId ?? ""}>
                            <option value="">—</option>
                            {docs.map((d) => (
                              <option key={d.id} value={d.id}>{DOC_LABEL[d.type as DocType]}: {d.filename}</option>
                            ))}
                          </select>
                        </label>
                        <label className="wide">Reason (needed to clear a red)<input name="overrideReason" defaultValue={c.overrideReason ?? ""} /></label>
                        <div className="actions">
                          <button type="submit">Save</button>
                        </div>
                      </ActionForm>
                      {item.rule && !c.auto && (
                        <form action={resetCheckAction.bind(null, view.deal.id, item.key)}>
                          <button className="link" type="submit">Put back under the automatic rule</button>
                        </form>
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
            {["road", "contour", "zoning", "utilities"].includes(m) && (
              <details style={{ marginTop: "0.75rem" }}>
                <summary>Site inputs for {MODULE_LABEL[m].toLowerCase()}</summary>
                <SiteForm v={view} module={m} />
              </details>
            )}
          </section>
        );
      })}
    </>
  );
}
