import type { DealView } from "@/lib/land/server/deals";
import { DOC_LABEL, DOC_TYPES, type DocType } from "@/lib/land/server/documents";
import { ActionForm } from "@/components/land/ActionForm";
import { UploadBox } from "@/components/land/UploadBox";
import { dateTime } from "@/components/land/ui";
import { deleteDocumentAction, updateDocumentAction } from "../../actions";

const size = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);

export function Documents({ v }: { v: DealView }) {
  const byType = DOC_TYPES.map((t) => ({ t, docs: v.documents.filter((d) => d.type === t) })).filter((g) => g.docs.length);
  const unconfirmed = v.documents.filter((d) => !d.confirmed && d.type !== "photo" && d.type !== "chat_export").length;
  const pmap = new Map(v.parcels.map((p) => [p.id, p.surveyNo]));
  return (
    <>
      <section className="panel">
        <h2>Add documents</h2>
        <UploadBox endpoint={`/api/land/deals/${v.deal.id}/files`} hint="A WhatsApp export (.zip) is opened and each file listed. KML boundaries are applied to matching survey numbers. Large exports: send them to Claude in chat." />
      </section>
      <section className="panel">
        <h2>Inventory</h2>
        {v.documents.length === 0 ? (
          <p className="muted">No documents yet.</p>
        ) : (
          <>
            <p className="muted">
              {v.documents.length} files · {byType.map((g) => `${g.docs.length} ${DOC_LABEL[g.t].toLowerCase()}`).join(" · ")}
              {unconfirmed ? ` · ${unconfirmed} not yet confirmed` : ""}
            </p>
            {byType.map((g) => (
              <div key={g.t} style={{ marginBottom: "1rem" }}>
                <h3>{DOC_LABEL[g.t]} <span className="muted small">{g.docs.length}</span></h3>
                <ul className="xref">
                  {g.docs.map((d) => (
                    <li key={d.id}>
                      <a href={`/api/land/documents/${d.id}`}>{d.filename}</a>{" "}
                      <span className="small muted">
                        · {size(d.sizeBytes)} · {d.source} · {dateTime(d.uploadedAt)}
                        {d.parcelId ? ` · survey ${pmap.get(d.parcelId)}` : ""}
                        {d.language && d.language !== "en" ? ` · ${d.language}` : ""}
                      </span>
                      {d.confirmed ? <span className="tag">confirmed</span> : d.type !== "photo" && d.type !== "chat_export" ? <span className="tag override">unconfirmed</span> : null}
                      {d.summary && <div className="small" style={{ whiteSpace: "pre-wrap", marginTop: "0.25rem" }}>{d.summary}</div>}
                      <details>
                        <summary className="small">Edit</summary>
                        <ActionForm action={updateDocumentAction.bind(null, v.deal.id, d.id)} className="compact">
                          <input type="hidden" name="$confirm" value="1" />
                          <label>Type<select name="type" defaultValue={d.type}>{DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_LABEL[t as DocType]}</option>)}</select></label>
                          <label>Survey no.<select name="parcelId" defaultValue={d.parcelId ?? ""}><option value="">— whole deal —</option>{v.parcels.map((p) => <option key={p.id} value={p.id}>{p.surveyNo}</option>)}</select></label>
                          <label>Language<select name="language" defaultValue={d.language ?? ""}><option value="">—</option><option value="mr">Marathi</option><option value="hi">Hindi</option><option value="gu">Gujarati</option><option value="en">English</option></select></label>
                          <label className="inline"><input type="checkbox" name="confirmed" defaultChecked={d.confirmed} /> Confirmed (facts checked)</label>
                          <label className="wide">English summary / translation<textarea name="summary" defaultValue={d.summary ?? ""} /></label>
                          <div><button type="submit">Save</button></div>
                        </ActionForm>
                        <form action={deleteDocumentAction.bind(null, v.deal.id, d.id)}><button className="link" type="submit">Delete file</button></form>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </>
        )}
      </section>
    </>
  );
}
