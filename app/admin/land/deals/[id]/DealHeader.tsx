import Link from "next/link";
import type { DealView } from "@/lib/land/server/deals";
import { STAGE_LABEL, STAGES, STALL_DAYS, type Stage } from "@/lib/land/server/deals";
import { Verdict } from "@/components/land/ui";
import { ActionForm } from "@/components/land/ActionForm";
import { setArchivedAction, setStageAction } from "../actions";
import { formatAcres, formatINR } from "@/lib/land/units";

export function DealHeader({ v }: { v: DealView }) {
  const d = v.deal;
  const days = Math.floor((Date.now() - new Date(d.stageChangedAt).getTime()) / 864e5);
  const secured = v.parcels.filter((p) => ["token_paid", "registered"].includes(p.aggStatus)).reduce((s, p) => s + Number(p.area712Sqm ?? 0), 0);
  const where = [d.village, d.taluka, d.district].filter(Boolean).join(", ");
  return (
    <>
      <p className="small muted" style={{ margin: 0 }}><Link href="/admin/land/deals">Deals</Link></p>
      <div className="deal-head">
        <div>
          <h1>{d.name}</h1>
          <p className="muted" style={{ margin: 0 }}>
            {where || "Location not set"}
            {d.corridor ? ` · ${d.corridor} corridor` : ""}
            {v.broker ? ` · via ${v.broker.name}` : ""}
          </p>
        </div>
        <div className="actions">
          <Verdict status={v.verdict} />
          <ActionForm action={setStageAction.bind(null, d.id)} className="actions">
            <select name="stage" defaultValue={d.stage} aria-label="Stage">
              {STAGES.map((s) => (
                <option key={s} value={s}>{STAGE_LABEL[s]}</option>
              ))}
            </select>
            <input name="reason" placeholder="Reason (if dropping)" aria-label="Reason for dropping" style={{ width: "11rem" }} />
            <button className="secondary" type="submit">Set stage</button>
          </ActionForm>
          <form action={setArchivedAction.bind(null, d.id, !d.archived)}>
            <button className="secondary" type="submit">{d.archived ? "Unarchive" : "Archive"}</button>
          </form>
        </div>
      </div>
      <div className="kpis">
        {v.parcels.length === 0 ? (
          <>
            <div className="stat"><span className="small muted">Target</span><strong>{d.targetAcres ? `${Number(d.targetAcres)} ac` : "—"}</strong><span className="small muted">as quoted; no survey nos. yet</span></div>
            <div className="stat"><span className="small muted">Net usable</span><strong>—</strong><span className="small muted">needs 7/12 areas</span></div>
            <div className="stat"><span className="small muted">Secured</span><strong>—</strong><span className="small muted">needs survey nos.</span></div>
          </>
        ) : (
          <>
            <div className="stat"><span className="small muted">Gross</span><strong>{v.usable.grossAcres.toFixed(2)} ac</strong>{d.targetAcres ? <span className="small muted">target {Number(d.targetAcres)} ac</span> : null}</div>
            <div className="stat"><span className="small muted">Net usable</span><strong>{v.usable.netAcres.toFixed(2)} ac</strong>{v.usable.unknowns.length > 0 && <span className="small muted">{v.usable.unknowns.length} inputs pending</span>}</div>
            <div className="stat"><span className="small muted">Secured</span><strong>{formatAcres(secured, 1)}</strong></div>
          </>
        )}
        <div className="stat"><span className="small muted">Ask / acre</span><strong>{d.askRatePerAcre ? formatINR(d.askRatePerAcre) : "—"}</strong></div>
        <div className="stat">
          <span className="small muted">At stage</span>
          <strong>{days} days</strong>
          {days > STALL_DAYS && d.stage !== "dropped" && d.stage !== "exit" && <span className="small warn-text">Stalled at {STAGE_LABEL[d.stage as Stage]}</span>}
        </div>
      </div>
      {d.archived && <div className="msg">Archived — hidden from the board and the Monday digest. Records and cross-references are kept.</div>}
      {d.stage === "dropped" && d.droppedReason && <div className="msg error">Dropped: {d.droppedReason}</div>}
    </>
  );
}
