import { requireOwner } from "@/lib/land/server/session";
import { intakeQueue, DOC_LABEL, type DocType } from "@/lib/land/server/documents";
import { listDeals } from "@/lib/land/server/deals";
import { ActionForm } from "@/components/land/ActionForm";
import { UploadBox } from "@/components/land/UploadBox";
import { dateTime } from "@/components/land/ui";
import { assignAction, ignoreAction } from "./actions";

export default async function IntakePage() {
  const me = await requireOwner();
  const [queue, deals] = await Promise.all([intakeQueue(me), listDeals(me)]);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Intake</h1>
          <p className="muted">Files that arrived without a deal (from email, Drive or Claude). Assign each to its deal, or ignore it.</p>
        </div>
      </div>
      <section className="panel">
        <h2>Drop files with no deal yet</h2>
        <UploadBox endpoint="/api/land/intake/files" />
      </section>
      <section className="panel">
        <h2>Waiting ({queue.length})</h2>
        {queue.length === 0 ? (
          <p className="muted">Nothing waiting.</p>
        ) : (
          <table>
            <thead><tr><th>File</th><th>Type (guess)</th><th>From</th><th>Arrived</th><th>Assign to</th></tr></thead>
            <tbody>
              {queue.map((d) => (
                <tr key={d.id}>
                  <td><a href={`/api/land/documents/${d.id}`}>{d.filename}</a>{d.sourceRef ? <div className="small muted">{d.sourceRef}</div> : null}</td>
                  <td>{DOC_LABEL[d.type as DocType]}</td>
                  <td>{d.source}</td>
                  <td className="small">{dateTime(d.uploadedAt)}</td>
                  <td>
                    <ActionForm action={assignAction.bind(null, d.id)} className="actions">
                      <select name="dealId" required defaultValue="">
                        <option value="" disabled>Choose deal</option>
                        {deals.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                      <button className="secondary" type="submit">Assign</button>
                    </ActionForm>
                    <form action={ignoreAction.bind(null, d.id)}><button className="link" type="submit">Ignore</button></form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
