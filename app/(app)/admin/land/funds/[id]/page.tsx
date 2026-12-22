import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/land/server/session";
import { getFund, PITCH_LABEL } from "@/lib/land/server/intel";
import { NotFoundError } from "@/lib/land/server/actors";
import { ActionForm } from "@/components/land/ActionForm";
import { Badge, date } from "@/components/land/ui";
import { saveContactAction, saveFundAction } from "../actions";

export default async function FundPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireOwner();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const f = await getFund(me, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const b = f.buyBox;
  return (
    <>
      <p className="small muted" style={{ margin: 0 }}><Link href="/admin/land/funds">Funds</Link></p>
      <div className="page-head"><div><h1>{f.name}</h1>{f.website && <p className="muted"><a href={f.website} rel="noreferrer noopener" target="_blank">{f.website}</a></p>}</div></div>
      <section className="panel">
        <h2>Buy-box</h2>
        <p className="small muted">Empty fields never rule a deal out. Record where each criterion comes from (fund call, website, past LOI) in &quot;Source&quot;.</p>
        <ActionForm action={saveFundAction.bind(null, f.id)} className="compact">
          <input type="hidden" name="name" value={f.name} />
          <label>Website<input name="website" type="url" defaultValue={f.website ?? ""} /></label>
          <label>Minimum acres<input name="minAcres" inputMode="decimal" defaultValue={b.minAcres ?? ""} /></label>
          <label>Maximum acres<input name="maxAcres" inputMode="decimal" defaultValue={b.maxAcres ?? ""} /></label>
          <label>Ceiling per acre (₹ Cr)<input name="maxRateCr" inputMode="decimal" defaultValue={b.maxRatePerAcre ? b.maxRatePerAcre / 1e7 : ""} /></label>
          <label>Minimum road width (m)<input name="minRoadWidthM" inputMode="decimal" defaultValue={b.minRoadWidthM ?? ""} /></label>
          <label>Max km to highway<input name="maxKmToHighway" inputMode="decimal" defaultValue={b.maxKmToHighway ?? ""} /></label>
          <label className="wide">Corridors (comma separated)<input name="corridors" defaultValue={(b.corridors ?? []).join(", ")} placeholder="Bhiwandi, Chakan, Talegaon" /></label>
          <label>States<input name="states" defaultValue={(b.states ?? []).join(", ")} placeholder="Maharashtra" /></label>
          <label className="inline"><input type="checkbox" name="needsIndustrialZone" defaultChecked={b.needsIndustrialZone} /> Industrial / logistics zone only</label>
          <label className="inline"><input type="checkbox" name="needsNa" defaultChecked={b.needsNa} /> NA land only</label>
          <label className="inline"><input type="checkbox" name="needsCleanTitle" defaultChecked={b.needsCleanTitle} /> Clean title opinion before LOI</label>
          <fieldset className="wide" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="small muted">Deal shapes</legend>
            <div className="actions">
              {[["outright", "Outright purchase"], ["forward_sale", "Forward sale (built)"], ["jv", "JV / development"], ["lease", "Long lease"]].map(([k, l]) => (
                <label key={k} className="inline"><input type="checkbox" name="shapes" value={k} defaultChecked={b.shapes?.includes(k as never)} /> {l}</label>
              ))}
            </div>
          </fieldset>
          <label className="wide">Buy-box notes<textarea name="bbNotes" defaultValue={b.notes ?? ""} /></label>
          <label className="wide">Source of these criteria<input name="buyBoxSource" defaultValue={f.buyBoxSource ?? ""} placeholder="e.g. call with … on 12 Nov 2026; company website, Nov 2026" /></label>
          <label className="wide">Notes<textarea name="notes" defaultValue={f.notes ?? ""} /></label>
          <div><button type="submit">Save</button></div>
        </ActionForm>
      </section>
      <div className="grid-2">
        <section className="panel">
          <h2>Contacts</h2>
          {f.contacts.length === 0 && <p className="muted">None yet.</p>}
          <ul className="xref">
            {f.contacts.map((c) => (
              <li key={c.id}>
                <strong>{c.name}</strong>{c.role ? `, ${c.role}` : ""}
                <div className="small muted">{[c.email, c.phone].filter(Boolean).join(" · ")}</div>
                {c.preferredRoute && <div className="small">Route: {c.preferredRoute}</div>}
              </li>
            ))}
          </ul>
          <details>
            <summary>Add a contact</summary>
            <ActionForm action={saveContactAction.bind(null, f.id, null)} className="compact">
              <label>Name<input name="name" required /></label>
              <label>Role<input name="role" /></label>
              <label>Email<input name="email" type="email" /></label>
              <label>Phone<input name="phone" /></label>
              <label className="wide">Preferred route<input name="preferredRoute" placeholder="e.g. send land proposals to … with their form" /></label>
              <div><button type="submit">Add</button></div>
            </ActionForm>
          </details>
        </section>
        <section className="panel">
          <h2>Pitch history</h2>
          {f.pitches.length === 0 ? <p className="muted">No deals pitched yet.</p> : (
            <ul className="xref">
              {f.pitches.map(({ p, dealName }) => (
                <li key={p.id}>
                  <Link href={`/admin/land/deals/${p.dealId}?tab=pitches`}>{dealName}</Link> <Badge status={p.stage} label={PITCH_LABEL[p.stage as keyof typeof PITCH_LABEL]} /> <span className="small muted">{date(p.stageChangedAt)}</span>
                  {p.passReason && <div className="small muted">Reason: {p.passReason}</div>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
