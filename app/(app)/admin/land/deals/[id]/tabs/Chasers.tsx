import type { DealView } from "@/lib/land/server/deals";
import { DOC_LABEL, DOC_TYPES, type DocType } from "@/lib/land/server/documents";
import { ActionForm } from "@/components/land/ActionForm";
import { CopyButton } from "@/components/land/CopyButton";
import { Badge, date } from "@/components/land/ui";
import { addPromisedAction, refreshChasersAction, setChaserAction } from "../../actions";

export function Chasers({ v }: { v: DealView }) {
  const open = v.chasers.filter((c) => c.status === "open" || c.status === "requested");
  const done = v.chasers.filter((c) => c.status === "received" || c.status === "not_available");
  const drafts = [...new Map(open.filter((c) => c.draft).map((c) => [c.askFrom ?? "broker", c.draft!])).entries()];
  return (
    <>
      <section className="panel">
        <div className="page-head" style={{ marginBottom: "0.5rem" }}>
          <h2 style={{ border: 0, margin: 0, padding: 0 }}>Documents to chase</h2>
          <ActionForm action={refreshChasersAction.bind(null, v.deal.id)} className="actions">
            <button type="submit" className="secondary">Check for gaps and redraft</button>
          </ActionForm>
        </div>
        <p className="small muted">Drafts only. Nothing is sent from Land Desk: copy the text into WhatsApp or email.</p>
        {drafts.map(([who, text]) => (
          <div key={who} style={{ marginBottom: "1rem" }}>
            <div className="actions"><strong>To the {who}</strong><CopyButton text={text} /></div>
            <pre className="draft">{text}</pre>
          </div>
        ))}
        {open.length === 0 ? (
          <p className="muted">Nothing open. Use &quot;Check for gaps&quot; after adding documents or survey numbers.</p>
        ) : (
          <table>
            <thead><tr><th>Document</th><th>Survey no.</th><th>From</th><th>Promised</th><th>Status</th></tr></thead>
            <tbody>
              {open.map((c) => (
                <tr key={c.id}>
                  <td>{DOC_LABEL[c.docType as DocType]}</td>
                  <td>{c.surveyNo ?? "—"}</td>
                  <td>{c.askFrom ?? "broker"}</td>
                  <td>{c.promisedOn ? date(c.promisedOn) : "—"}</td>
                  <td>
                    <ActionForm action={setChaserAction.bind(null, v.deal.id, c.id)} className="actions">
                      <select name="status" defaultValue={c.status}>
                        <option value="open">To ask</option>
                        <option value="requested">Asked</option>
                        <option value="received">Received</option>
                        <option value="not_available">Not available</option>
                      </select>
                      <button className="secondary" type="submit">Set</button>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <details style={{ marginTop: "0.75rem" }}>
          <summary>Record a document the broker promised</summary>
          <ActionForm action={addPromisedAction.bind(null, v.deal.id)} className="compact">
            <label>Document<select name="docType">{DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_LABEL[t]}</option>)}</select></label>
            <label>Survey no.<input name="surveyNo" /></label>
            <label>Promised on<input type="date" name="promisedOn" /></label>
            <div><button type="submit">Add</button></div>
          </ActionForm>
        </details>
      </section>
      {done.length > 0 && (
        <section className="panel">
          <h2>Closed</h2>
          <ul className="xref">
            {done.map((c) => (
              <li key={c.id}>{DOC_LABEL[c.docType as DocType]}{c.surveyNo ? ` — ${c.surveyNo}` : ""} <Badge status={c.status} /></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
