import type { DealView } from "@/lib/land/server/deals";
import { PITCH_LABEL, tierFor } from "@/lib/land/server/intel";
import { KIND_LABEL, type OutputKind } from "@/lib/land/server/outputs/build";
import { ActionForm } from "@/components/land/ActionForm";
import { PendingButton } from "@/components/land/PendingButton";
import { dateTime } from "@/components/land/ui";
import { buildOutputAction } from "../../actions";

const KINDS: { kind: OutputKind; note: string }[] = [
  { kind: "teaser", note: "One page. Taluka-level location, acres, zone, access, price band. No village, survey numbers or owners." },
  { kind: "im", note: "Full memo: site plan, survey numbers, net usable area, title, access, contour, zoning, utilities. No owner names." },
  { kind: "site_map", note: "Parcel plan to scale, north up, with survey number table." },
  { kind: "kml", note: "Boundaries for Google Earth." },
  { kind: "data_room", note: "Indexed documents with English summaries, KML and index. After LOI." },
];

export function Outputs({ v }: { v: DealView }) {
  return (
    <>
      <section className="panel">
        <h2>Build an output</h2>
        <p className="small muted">
          Every file is checked before it is saved: anything from another deal (names, villages, survey numbers, owners, prices) blocks it, and so does
          anything the chosen fund&apos;s stage doesn&apos;t yet allow. Choosing a fund records the file in that fund&apos;s pitch history.
        </p>
        <ActionForm action={buildOutputAction.bind(null, v.deal.id)} className="compact">
          <label>
            Output
            <select name="kind">{KINDS.map((k) => <option key={k.kind} value={k.kind}>{KIND_LABEL[k.kind]}</option>)}</select>
          </label>
          <label>
            For fund (optional)
            <select name="pitchId" defaultValue="">
              <option value="">— no fund (internal copy) —</option>
              {v.pitches.map(({ pitch: p, fundName }) => (
                <option key={p.id} value={p.id}>{fundName} · {PITCH_LABEL[p.stage as keyof typeof PITCH_LABEL]} (up to {tierFor(p.stage).replace("_", " ")})</option>
              ))}
            </select>
          </label>
          <div><PendingButton pendingText="Building…">Build</PendingButton></div>
        </ActionForm>
        <ul className="small muted" style={{ marginTop: "0.75rem" }}>
          {KINDS.map((k) => <li key={k.kind}><strong>{KIND_LABEL[k.kind]}:</strong> {k.note}</li>)}
        </ul>
      </section>
      <section className="panel">
        <h2>Built so far</h2>
        {v.outputs.length === 0 ? (
          <p className="muted">Nothing built yet.</p>
        ) : (
          <table>
            <thead><tr><th>File</th><th>Version</th><th>For</th><th>Built</th><th>Leak check</th></tr></thead>
            <tbody>
              {v.outputs.map((o) => {
                const fund = o.pitchId ? v.pitches.find((p) => p.pitch.id === o.pitchId)?.fundName : null;
                const lc = o.leakCheck as { terms?: number; tier?: string };
                return (
                  <tr key={o.id}>
                    <td><a href={`/api/land/outputs/${o.id}`}>{o.filename}</a></td>
                    <td>v{o.version}</td>
                    <td>{fund ?? <span className="muted">internal</span>}</td>
                    <td className="small">{dateTime(o.createdAt)}</td>
                    <td className="small">Passed · {lc.terms ?? 0} terms scanned at {lc.tier?.replace("_", " ")} level</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
