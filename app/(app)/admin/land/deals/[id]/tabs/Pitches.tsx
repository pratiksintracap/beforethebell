import Link from "next/link";
import type { DealView } from "@/lib/land/server/deals";
import type { OwnerActor } from "@/lib/land/server/actors";
import { fundMatches, PITCH_LABEL, PITCH_STAGES, tierFor } from "@/lib/land/server/intel";
import { ActionForm } from "@/components/land/ActionForm";
import { Badge, date } from "@/components/land/ui";
import { setPitchStageAction, startPitchAction } from "../../actions";

export async function Pitches({ v, me }: { v: DealView; me: OwnerActor }) {
  const matches = await fundMatches(me, v.deal.id);
  const notOn = matches.filter((m) => !m.onTrack);
  return (
    <>
      <section className="panel">
        <h2>Fund tracks</h2>
        <p className="small muted">Each fund moves Teaser → NDA → IM → Site visit → LOI → Term sheet. The stage decides what the Outputs tab will release to that fund.</p>
        {v.pitches.length === 0 ? (
          <p className="muted">Not pitched to any fund yet.</p>
        ) : (
          <table>
            <thead><tr><th>Fund</th><th>Stage</th><th>Since</th><th>Can receive</th><th>Move to</th></tr></thead>
            <tbody>
              {v.pitches.map(({ pitch: p, fundName }) => (
                <tr key={p.id}>
                  <td><Link href={`/admin/land/funds/${p.fundId}`}>{fundName}</Link>{p.passReason ? <div className="small muted">Passed: {p.passReason}</div> : null}{p.notes ? <div className="small muted">{p.notes}</div> : null}</td>
                  <td><Badge status={p.stage} label={PITCH_LABEL[p.stage as keyof typeof PITCH_LABEL]} /></td>
                  <td className="small">{date(p.stageChangedAt)}</td>
                  <td className="small">{{ teaser: "Teaser", im: "Teaser, IM, site map, KML", data_room: "Everything incl. data room" }[tierFor(p.stage)]}</td>
                  <td>
                    <ActionForm action={setPitchStageAction.bind(null, v.deal.id, p.id)} className="stack">
                      <select name="stage" defaultValue={p.stage}>{PITCH_STAGES.map((s) => <option key={s} value={s}>{PITCH_LABEL[s]}</option>)}</select>
                      <input name="passReason" placeholder="Reason, if passed" />
                      <input name="notes" placeholder="Note" />
                      <button className="secondary" type="submit">Update</button>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="panel">
        <h2>Add a fund</h2>
        {notOn.length === 0 ? (
          <p className="muted">Every fund on file is already on this deal. Add more under Funds.</p>
        ) : (
          <>
            <ul className="xref">
              {notOn.map((m) => (
                <li key={m.fund.id}>
                  <Badge status={m.fit} /> {m.fund.name}
                  {m.reasons.length > 0 && <span className="small muted"> — outside: {m.reasons.join("; ")}</span>}
                  {m.unknowns.length > 0 && <span className="small muted"> — to confirm: {m.unknowns.join(", ")}</span>}
                </li>
              ))}
            </ul>
            <ActionForm action={startPitchAction.bind(null, v.deal.id)} className="compact">
              <label>
                Fund
                <select name="fundId" required>{notOn.map((m) => <option key={m.fund.id} value={m.fund.id}>{m.fund.name} ({m.fit})</option>)}</select>
              </label>
              <label>
                Contact
                <select name="contactId" defaultValue="">
                  <option value="">—</option>
                  {notOn.flatMap((m) => m.contacts.map((c) => <option key={c.id} value={c.id}>{m.fund.name}: {c.name}</option>))}
                </select>
              </label>
              <div><button type="submit">Start at &quot;Teaser sent&quot;</button></div>
            </ActionForm>
          </>
        )}
      </section>
    </>
  );
}
