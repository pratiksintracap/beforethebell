import type { DealView } from "@/lib/land/server/deals";
import { ActionForm } from "@/components/land/ActionForm";
import { Dot } from "@/components/land/ui";
import { addTitleAction, deleteTitleAction } from "../../actions";
import { DOC_LABEL, type DocType } from "@/lib/land/server/documents";

const KINDS = ["Sale", "Inheritance (varas)", "Partition", "Gift", "Exchange", "Charge / mortgage", "Release of charge", "Tenancy (32M / kul)", "Court order", "NA permission", "Acquisition", "Correction", "Other"];

export function Title({ v }: { v: DealView }) {
  const titleDocs = v.documents.filter((d) => ["mutation_extract", "index_ii", "title_deed", "seven_twelve"].includes(d.type));
  const counsel = v.checks.find((c) => c.itemKey === "t_counsel");
  return (
    <>
      <p className="muted">
        Build each survey number&apos;s chain from its mutation (ferfar) entries and registered documents, oldest first, back at least 30 years.
        Claude drafts these from the extracts; counsel confirms the legal effect.
        {counsel && <> Counsel&apos;s opinion: <Dot status={counsel.status} /> {counsel.value ?? "not yet received"}.</>}
      </p>
      {v.parcels.length === 0 && <div className="empty">Add survey numbers first.</div>}
      {v.parcels.map((p) => {
        const dates = p.titleEntries.map((e) => e.entryDate).filter(Boolean) as string[];
        const first = dates.sort()[0];
        const years = first ? (Date.now() - new Date(first).getTime()) / (365.25 * 864e5) : 0;
        return (
          <section className="panel" key={p.id}>
            <h2>
              Survey no. {p.surveyNo}{" "}
              <span className="small muted">· {p.titleEntries.length} entries{first ? ` · back to ${first.slice(0, 4)} (${Math.floor(years)} years)` : ""}</span>
              {first && years < 30 ? <span className="tag override">under 30 years</span> : null}
            </h2>
            {p.titleEntries.length > 0 && (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Entry</th><th>Kind</th><th>From</th><th>To</th><th>Certified</th><th /></tr></thead>
                  <tbody>
                    {p.titleEntries.map((e) => {
                      const doc = e.documentId ? v.documents.find((d) => d.id === e.documentId) : null;
                      return (
                        <tr key={e.id}>
                          <td>{e.entryDate ?? "—"}</td>
                          <td>{e.entryNo ?? "—"}{doc ? <div className="small"><a href={`/api/land/documents/${doc.id}`}>{doc.filename}</a></div> : null}</td>
                          <td>{e.kind}</td>
                          <td className="small">{e.fromParties ?? "—"}</td>
                          <td className="small">{e.toParties ?? "—"}</td>
                          <td>{e.certified == null ? "—" : e.certified ? "Yes" : <span className="warn-text">Pending</span>}</td>
                          <td><form action={deleteTitleAction.bind(null, v.deal.id, e.id)}><button className="link" type="submit" aria-label="Delete entry">Delete</button></form></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <details>
              <summary>Add an entry</summary>
              <ActionForm action={addTitleAction.bind(null, v.deal.id, p.id)} className="compact">
                <label>Date<input type="date" name="entryDate" /></label>
                <label>Mutation / document no.<input name="entryNo" /></label>
                <label>Kind<select name="kind" defaultValue="Sale">{KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
                <label>Certified<select name="certified" defaultValue="unknown"><option value="unknown">Not known</option><option value="yes">Yes</option><option value="no">Pending</option></select></label>
                <label className="wide">From<input name="fromParties" /></label>
                <label className="wide">To<input name="toParties" /></label>
                <label className="wide">
                  Source document
                  <select name="documentId" defaultValue="">
                    <option value="">—</option>
                    {titleDocs.map((d) => <option key={d.id} value={d.id}>{DOC_LABEL[d.type as DocType]}: {d.filename}</option>)}
                  </select>
                </label>
                <label className="wide">Notes<input name="notes" /></label>
                <div><button type="submit">Add entry</button></div>
              </ActionForm>
            </details>
          </section>
        );
      })}
    </>
  );
}
