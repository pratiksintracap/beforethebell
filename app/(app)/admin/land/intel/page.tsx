import Link from "next/link";
import { requireOwner } from "@/lib/land/server/session";
import { listBenchmarks, listBrokers, listInfra, listNodes, listRedFlags } from "@/lib/land/server/intel";
import { listDeals, STAGE_LABEL, type Stage } from "@/lib/land/server/deals";
import { ActionForm } from "@/components/land/ActionForm";
import { Tabs, date, inr } from "@/components/land/ui";
import { addBenchmarkAction } from "../deals/actions";
import { deleteBenchmarkAction, saveBrokerAction, saveInfraAction, saveNodeAction, saveRedFlagAction } from "./actions";

const TABS = [
  { key: "prices", label: "Village prices" },
  { key: "brokers", label: "Brokers" },
  { key: "flags", label: "Red-flag library" },
  { key: "infra", label: "Infrastructure" },
  { key: "points", label: "Reference points" },
];

export default async function IntelPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await requireOwner();
  const { tab = "prices" } = await searchParams;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Intelligence</h1>
          <p className="muted">Shared across every deal: each new deal is checked against it.</p>
        </div>
      </div>
      <Tabs base="/admin/land/intel" tabs={TABS} current={tab} />
      {tab === "prices" && <Prices me={me} />}
      {tab === "brokers" && <Brokers me={me} />}
      {tab === "flags" && <Flags me={me} />}
      {tab === "infra" && <Infra me={me} />}
      {tab === "points" && <Points me={me} />}
    </>
  );
}

type Me = Awaited<ReturnType<typeof requireOwner>>;

async function Prices({ me }: { me: Me }) {
  const [rows, deals] = await Promise.all([listBenchmarks(me), listDeals(me)]);
  const villages = new Map<string, number[]>();
  for (const { b } of rows) if (b.kind === "agreed" || b.kind === "registered") villages.set(b.village, [...(villages.get(b.village) ?? []), Number(b.ratePerAcre)]);
  return (
    <>
      <section className="panel">
        <h2>Rates per acre</h2>
        {rows.length === 0 ? <p className="muted">No prices recorded yet. Deals add their asking and agreed rates here as they come in.</p> : (
          <table>
            <thead><tr><th>Village</th><th>Corridor</th><th>Kind</th><th className="num">Rate / acre</th><th>Seen</th><th>Source</th><th /></tr></thead>
            <tbody>
              {rows.map(({ b, dealName }) => (
                <tr key={b.id}>
                  <td>{b.village}{b.taluka ? <div className="small muted">{b.taluka}</div> : null}</td>
                  <td>{b.corridor ?? "—"}</td>
                  <td>{b.kind.replace("_", " ")}</td>
                  <td className="num">{inr(b.ratePerAcre)}</td>
                  <td className="small">{date(b.observedOn)}</td>
                  <td className="small">{dealName ? <Link href={`/admin/land/deals/${b.dealId}`}>{dealName}</Link> : b.source ?? "—"}</td>
                  <td><form action={deleteBenchmarkAction.bind(null, b.id)}><button className="link" type="submit">Delete</button></form></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {villages.size > 0 && <p className="small muted" style={{ marginTop: "0.5rem" }}>Village medians use agreed and registered rates where they exist, otherwise all rates.</p>}
      </section>
      <section className="panel">
        <h2>Add a price</h2>
        <ActionForm action={addBenchmarkAction.bind(null, null)} className="compact">
          <label>Village<input name="village" required /></label>
          <label>Taluka<input name="taluka" /></label>
          <label>Corridor<input name="corridor" /></label>
          <label>Kind<select name="kind"><option value="asking">Asking</option><option value="agreed">Agreed</option><option value="registered">Registered</option><option value="fund_bid">Fund bid</option></select></label>
          <label>Rate per acre<input name="rate" required placeholder="2.9 Cr" /></label>
          <label>Seen on<input name="observedOn" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></label>
          <label>Deal (optional)<select name="dealId" defaultValue=""><option value="">—</option>{deals.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
          <label className="wide">Source<input name="source" placeholder="Broker quote, registry search, fund feedback…" /></label>
          <div><button type="submit">Add</button></div>
        </ActionForm>
      </section>
    </>
  );
}

async function Brokers({ me }: { me: Me }) {
  const rows = await listBrokers(me);
  return (
    <section className="panel">
      <h2>Brokers and aggregators</h2>
      {rows.length === 0 ? <p className="muted">None yet. They are added when a deal names one.</p> : (
        <table>
          <thead><tr><th>Name</th><th>Deals</th><th>Documents promised → delivered</th><th>Deals with a red flag</th><th>Dropped</th></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <td>
                  {b.name}{b.firm ? <div className="small muted">{b.firm}</div> : null}
                  <details><summary className="small">Edit</summary>
                    <ActionForm action={saveBrokerAction.bind(null, b.id)} className="compact">
                      <label>Name<input name="name" defaultValue={b.name} /></label>
                      <label>Firm<input name="firm" defaultValue={b.firm ?? ""} /></label>
                      <label>Phone<input name="phone" defaultValue={b.phone ?? ""} /></label>
                      <label>Area<input name="area" defaultValue={b.area ?? ""} /></label>
                      <label className="wide">Notes<textarea name="notes" defaultValue={b.notes ?? ""} /></label>
                      <div><button type="submit">Save</button></div>
                    </ActionForm>
                  </details>
                </td>
                <td className="small">{b.deals.map((d) => <div key={d.id}><Link href={`/admin/land/deals/${d.id}`}>{d.name}</Link> <span className="muted">{STAGE_LABEL[d.stage as Stage]}</span></div>)}{b.deals.length > 1 && <div className="warn-text">Several deals: check for overlap</div>}</td>
                <td>{b.promised ? `${b.delivered} of ${b.promised}` : "—"}</td>
                <td>{b.dealsWithRed}</td>
                <td>{b.dropped}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

async function Flags({ me }: { me: Me }) {
  const rows = await listRedFlags(me);
  return (
    <>
      <section className="panel">
        <h2>Red flags found ({rows.length})</h2>
        <p className="small muted">Automatic reds are added here, and anything you record. A new deal in the same village sees these on its overview.</p>
        {rows.length === 0 ? <p className="muted">None yet.</p> : (
          <ul className="xref">
            {rows.map(({ f, dealName }) => (
              <li key={f.id}>
                <span className="kind">{f.category}</span>{f.village ? `${f.village}: ` : ""}{f.description}
                {dealName && <span className="small muted"> · <Link href={`/admin/land/deals/${f.dealId}`}>{dealName}</Link></span>}
                {f.resolved ? <span className="tag">resolved</span> : null}
                {f.resolution && <div className="small muted">Resolution: {f.resolution}</div>}
                <details><summary className="small">Record resolution</summary>
                  <ActionForm action={saveRedFlagAction.bind(null, f.id)} className="compact">
                    <label className="wide">How it was resolved<input name="resolution" defaultValue={f.resolution ?? ""} /></label>
                    <label className="inline"><input type="checkbox" name="resolved" defaultChecked={f.resolved} /> Resolved</label>
                    <div><button type="submit">Save</button></div>
                  </ActionForm>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel">
        <h2>Record a red flag</h2>
        <ActionForm action={saveRedFlagAction.bind(null, null)} className="compact">
          <label>Category<input name="category" required placeholder="Tenancy, heirs, nala, HT line…" /></label>
          <label>Village<input name="village" /></label>
          <label>Survey no.<input name="surveyNo" /></label>
          <label>Owner<input name="ownerName" /></label>
          <label className="wide">What was found<textarea name="description" required /></label>
          <div><button type="submit">Add</button></div>
        </ActionForm>
      </section>
    </>
  );
}

async function Infra({ me }: { me: Me }) {
  const rows = await listInfra(me);
  return (
    <>
      <section className="panel">
        <h2>Projects</h2>
        {rows.length === 0 ? <p className="muted">None yet: expressways, ring roads, MIDC notifications, rail, airports.</p> : (
          <table>
            <thead><tr><th>Project</th><th>Type</th><th>Status</th><th>Authority</th><th>Location</th></tr></thead>
            <tbody>
              {rows.map((p) => {
                const g = p.geometry as { type: string; coordinates: number[] } | null;
                return (
                  <tr key={p.id}>
                    <td>{p.sourceUrl ? <a href={p.sourceUrl} target="_blank" rel="noreferrer noopener">{p.name}</a> : p.name}{p.notes ? <div className="small muted">{p.notes}</div> : null}</td>
                    <td>{p.kind}</td><td>{p.status ?? "—"}</td><td>{p.authority ?? "—"}</td>
                    <td className="small">{g?.type === "Point" ? `${g.coordinates[1].toFixed(4)}, ${g.coordinates[0].toFixed(4)}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      <section className="panel">
        <h2>Add a project</h2>
        <ActionForm action={saveInfraAction.bind(null, null)} className="compact">
          <label>Name<input name="name" required /></label>
          <label>Type<input name="kind" required placeholder="Expressway, ring road, MIDC…" /></label>
          <label>Status<input name="status" placeholder="Proposed, notified, under construction…" /></label>
          <label>Authority<input name="authority" /></label>
          <label>Latitude<input name="lat" inputMode="decimal" /></label>
          <label>Longitude<input name="lng" inputMode="decimal" /></label>
          <label className="wide">Source link<input name="sourceUrl" type="url" /></label>
          <label className="wide">Notes<input name="notes" /></label>
          <div><button type="submit">Add</button></div>
        </ActionForm>
      </section>
    </>
  );
}

async function Points({ me }: { me: Me }) {
  const rows = await listNodes(me);
  return (
    <section className="panel">
      <h2>Reference points for distances</h2>
      <p className="small muted">Coordinates are approximate (to about a kilometre). Correct any you know better; every deal&apos;s distances update.</p>
      <table>
        <thead><tr><th>Name</th><th>Type</th><th>Latitude, longitude</th></tr></thead>
        <tbody>
          {rows.map((n) => (
            <tr key={n.id}>
              <td>{n.name}</td>
              <td>{n.kind.replace(/_/g, " ")}</td>
              <td>
                <ActionForm action={saveNodeAction.bind(null, n.id)} className="actions">
                  <input type="hidden" name="name" value={n.name} /><input type="hidden" name="kind" value={n.kind} />
                  <input name="lat" defaultValue={n.lat} style={{ width: "7rem" }} aria-label="Latitude" />
                  <input name="lng" defaultValue={n.lng} style={{ width: "7rem" }} aria-label="Longitude" />
                  <button className="secondary" type="submit">Save</button>
                </ActionForm>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <details style={{ marginTop: "0.75rem" }}>
        <summary>Add a reference point</summary>
        <ActionForm action={saveNodeAction.bind(null, null)} className="compact">
          <label>Name<input name="name" required /></label>
          <label>Type<select name="kind"><option value="highway">Highway</option><option value="expressway_interchange">Expressway interchange</option><option value="port">Port</option><option value="airport">Airport</option><option value="rail">Rail</option><option value="midc">MIDC</option></select></label>
          <label>Latitude<input name="lat" required inputMode="decimal" /></label>
          <label>Longitude<input name="lng" required inputMode="decimal" /></label>
          <div><button type="submit">Add</button></div>
        </ActionForm>
      </details>
    </section>
  );
}
