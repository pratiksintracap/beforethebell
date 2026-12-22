import type { FeatureCollection } from "geojson";
import type { DealView } from "@/lib/land/server/deals";
import type { OwnerActor } from "@/lib/land/server/actors";
import { listInfra, listNodes } from "@/lib/land/server/intel";
import { ParcelMap, MapLegend, type MapData } from "@/components/land/ParcelMap";
import { ActionForm } from "@/components/land/ActionForm";
import { kmlAction } from "../../actions";
import { blocks, isArea, km, type Area } from "@/lib/land/geo";
import { formatAcres, sqmToAcres } from "@/lib/land/units";

export async function MapTab({ v, me }: { v: DealView; me: OwnerActor }) {
  const [ns, infra] = await Promise.all([listNodes(me), listInfra(me)]);
  const mapped = v.parcels.filter((p) => isArea(p.polygon));
  const live = mapped.filter((p) => p.aggStatus !== "dropped");
  const bl = blocks(live.map((p) => ({ id: p.id, geom: p.polygon as Area, sqm: Number(p.area712Sqm ?? p.areaMappedSqm ?? 0) })));
  const blockOf = new Map<string, number>();
  bl.forEach((b, i) => b.ids.forEach((id) => blockOf.set(id, i + 1)));
  const securedIds = new Set(live.filter((p) => ["token_paid", "registered"].includes(p.aggStatus)).map((p) => p.id));
  const securedBlocks = blocks(live.filter((p) => securedIds.has(p.id)).map((p) => ({ id: p.id, geom: p.polygon as Area, sqm: Number(p.area712Sqm ?? p.areaMappedSqm ?? 0) })));
  const fc: FeatureCollection = {
    type: "FeatureCollection",
    features: mapped.map((p) => ({
      type: "Feature",
      geometry: p.polygon as Area,
      properties: { label: p.surveyNo, status: p.aggStatus, block: blockOf.get(p.id), acres: p.areaMappedSqm ? `${sqmToAcres(Number(p.areaMappedSqm)).toFixed(2)} ac mapped` : undefined },
    })),
  };
  const near = (lat: number, lng: number) => (v.location ? km(v.location, { lat, lng }) <= 60 : true);
  const infraPts = infra
    .map((p) => {
      const g = p.geometry as { type: string; coordinates: number[] } | null;
      return g?.type === "Point" ? { name: p.name, lat: g.coordinates[1], lng: g.coordinates[0], kind: p.kind } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  const data: MapData = {
    parcels: fc,
    pin: mapped.length ? null : v.location,
    points: [...ns.map((n) => ({ name: n.name, lat: n.lat, lng: n.lng, kind: n.kind })), ...infraPts].filter((p) => near(p.lat, p.lng)),
  };
  const unmapped = v.parcels.filter((p) => !isArea(p.polygon) && p.aggStatus !== "dropped");
  return (
    <>
      <section className="panel">
        <ParcelMap data={data} />
        <MapLegend />
        <p className="small muted" style={{ marginTop: "0.4rem" }}>Blue dots are reference points and infrastructure within 60 km. Satellite imagery dates vary; check recent changes on site.</p>
      </section>
      <div className="grid-2">
        <section className="panel">
          <h2>Contiguity</h2>
          {live.length === 0 ? (
            <p className="muted">No boundaries mapped yet.</p>
          ) : (
            <>
              <p>
                {bl.length === 1 ? "All mapped survey numbers form one block" : `${bl.length} separate blocks`} ({formatAcres(bl.reduce((s, b) => s + b.sqm, 0))} mapped).
                {bl.length > 1 && ` Largest block: ${formatAcres(bl[0].sqm)}.`}
              </p>
              {bl.length > 1 && (
                <ul className="xref">
                  {bl.map((b, i) => (
                    <li key={i}>Block {i + 1}: {b.ids.map((id) => live.find((p) => p.id === id)?.surveyNo).join(", ")} · {formatAcres(b.sqm)}</li>
                  ))}
                </ul>
              )}
              <p className="small muted">
                Largest contiguous secured block (token or registered): {securedBlocks.length ? formatAcres(securedBlocks[0].sqm) : "none yet"}. Parcels within 3 m count as touching.
              </p>
            </>
          )}
          {unmapped.length > 0 && <p className="small warn-text">Not mapped: {unmapped.map((p) => p.surveyNo).join(", ")}</p>}
        </section>
        <section className="panel">
          <h2>Boundaries from KML</h2>
          <p className="small muted">Name each shape in Google Earth with its survey number (e.g. &quot;45/2A&quot;). Shapes are matched by name; areas are computed and checked against the 7/12.</p>
          <ActionForm action={kmlAction.bind(null, v.deal.id)} className="stack">
            <input type="file" name="kml" accept=".kml,application/vnd.google-earth.kml+xml" required />
            <label className="inline"><input type="checkbox" name="createMissing" /> Add shapes that don&apos;t match as new survey numbers</label>
            <div><button type="submit">Apply boundaries</button></div>
          </ActionForm>
          {mapped.length > 0 && <p style={{ marginTop: "0.75rem" }}><a href={`/api/land/deals/${v.deal.id}/kml`}>Download all boundaries (KML, internal)</a></p>}
        </section>
      </div>
    </>
  );
}
