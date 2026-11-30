import * as turf from "@turf/turf";
import type { Feature, Geometry, MultiPolygon, Polygon, Position } from "geojson";

/*
 * Map maths on WGS84 coordinates ([lng, lat]).
 *  - Areas are geodesic (turf), in square metres.
 *  - Distances are straight-line (great-circle), in km. Road distance is usually 1.2–1.5× this; screens say so.
 *  - Contiguity: parcels within TOUCH_TOLERANCE_M of each other count as one block (hand-mapped boundaries never
 *    meet exactly).
 */

export type Area = Polygon | MultiPolygon;
export const TOUCH_TOLERANCE_M = 3;

export function isArea(g: unknown): g is Area {
  const t = (g as { type?: string } | null)?.type;
  return t === "Polygon" || t === "MultiPolygon";
}

export function areaSqm(g: Area): number {
  return turf.area(g);
}

export function centroid(gs: Area[]): { lat: number; lng: number } | null {
  if (!gs.length) return null;
  const fc = turf.featureCollection(gs.map((g) => turf.feature(g)));
  const [lng, lat] = turf.centroid(fc).geometry.coordinates;
  return { lat, lng };
}

export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  return turf.distance([a.lng, a.lat], [b.lng, b.lat], { units: "kilometers" });
}

/** Groups parcels into contiguous blocks. Returns blocks of parcel ids, largest area first. */
export function blocks(parcels: { id: string; geom: Area; sqm: number }[]): { ids: string[]; sqm: number }[] {
  const n = parcels.length;
  const parent = parcels.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const buffered = parcels.map((p) => turf.buffer(turf.feature(p.geom), TOUCH_TOLERANCE_M / 2, { units: "meters" }));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = buffered[i];
      const b = buffered[j];
      if (a && b && turf.booleanIntersects(a, b)) parent[find(i)] = find(j);
    }
  const groups = new Map<number, { ids: string[]; sqm: number }>();
  parcels.forEach((p, i) => {
    const r = find(i);
    const g = groups.get(r) ?? { ids: [], sqm: 0 };
    g.ids.push(p.id);
    g.sqm += p.sqm;
    groups.set(r, g);
  });
  return [...groups.values()].sort((a, b) => b.sqm - a.sqm);
}

/** Bounding box [minLng, minLat, maxLng, maxLat] for a set of geometries. */
export function bbox(gs: Geometry[]): [number, number, number, number] | null {
  if (!gs.length) return null;
  const b = turf.bbox(turf.featureCollection(gs.map((g) => turf.feature(g))));
  return [b[0], b[1], b[2], b[3]];
}

// ---------------- KML ----------------

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
const ring = (r: Position[]) => r.map(([x, y]) => `${x.toFixed(7)},${y.toFixed(7)},0`).join(" ");

function polygonKml(p: Position[][]): string {
  const [outer, ...holes] = p;
  return `<Polygon><outerBoundaryIs><LinearRing><coordinates>${ring(outer)}</coordinates></LinearRing></outerBoundaryIs>${holes
    .map((h) => `<innerBoundaryIs><LinearRing><coordinates>${ring(h)}</coordinates></LinearRing></innerBoundaryIs>`)
    .join("")}</Polygon>`;
}

function geomKml(g: Area): string {
  return g.type === "Polygon" ? polygonKml(g.coordinates) : `<MultiGeometry>${g.coordinates.map(polygonKml).join("")}</MultiGeometry>`;
}

/** A KML file for Google Earth. Placemark names are exactly what the caller passes (outputs pass neutral labels). */
export function toKml(docName: string, places: { name: string; description?: string; geom: Area }[], opts: { outlineColour?: string } = {}): string {
  const colour = opts.outlineColour ?? "ff0063f5"; // aabbggrr
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(docName)}</name>
<Style id="p"><LineStyle><color>${colour}</color><width>2.5</width></LineStyle><PolyStyle><color>330063f5</color></PolyStyle></Style>
${places
  .map((p) => `<Placemark><name>${esc(p.name)}</name>${p.description ? `<description>${esc(p.description)}</description>` : ""}<styleUrl>#p</styleUrl>${geomKml(p.geom)}</Placemark>`)
  .join("\n")}
</Document></kml>
`;
}

/** Reads polygons out of a KML string. Names are kept so they can be matched to survey numbers. */
export async function parseKml(text: string): Promise<{ name: string; geom: Area }[]> {
  const { DOMParser } = await import("@xmldom/xmldom");
  const { kml } = await import("@tmcw/togeojson");
  const doc = new DOMParser().parseFromString(text, "text/xml");
  const fc = kml(doc as unknown as Document);
  const out: { name: string; geom: Area }[] = [];
  for (const f of fc.features as Feature[]) {
    const g = f.geometry;
    if (!g) continue;
    const name = String((f.properties as Record<string, unknown> | null)?.name ?? "").trim();
    if (isArea(g)) out.push({ name, geom: dropZ(g) });
    else if (g.type === "GeometryCollection") {
      const polys = g.geometries.filter(isArea).map(dropZ);
      if (polys.length === 1) out.push({ name, geom: polys[0] });
      else if (polys.length > 1) out.push({ name, geom: { type: "MultiPolygon", coordinates: polys.flatMap((p) => (p.type === "Polygon" ? [p.coordinates] : p.coordinates)) } });
    } else if (g.type === "LineString" && g.coordinates.length >= 4) {
      // A closed path drawn as a line in Google Earth: treat as a boundary.
      const c = g.coordinates.map((p) => [p[0], p[1]]);
      const first = c[0];
      const last = c[c.length - 1];
      if (Math.abs(first[0] - last[0]) < 1e-6 && Math.abs(first[1] - last[1]) < 1e-6) out.push({ name, geom: { type: "Polygon", coordinates: [c] } });
    }
  }
  return out;
}

function dropZ<T extends Area>(g: T): T {
  const strip = (r: Position[]) => r.map((p) => [p[0], p[1]]);
  if (g.type === "Polygon") return { type: "Polygon", coordinates: g.coordinates.map(strip) } as T;
  return { type: "MultiPolygon", coordinates: (g as MultiPolygon).coordinates.map((p) => p.map(strip)) } as T;
}

/** Normalises a survey number for matching: "Gat No. 45/2-A" → "45/2a". */
export function surveyKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b(gat|survey|s\.?\s?no|sr\.?\s?no|no|number|hissa|h\.?\s?no)\b\.?/g, " ")
    .replace(/[\s\-_.]+/g, "")
    .replace(/[^\p{L}\p{N}/]/gu, "");
}
