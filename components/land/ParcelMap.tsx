"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { Feature, FeatureCollection } from "geojson";

export type MapData = {
  parcels: FeatureCollection; // properties: { label, status, block }
  pin: { lat: number; lng: number } | null;
  points: { name: string; lat: number; lng: number; kind: string }[];
};

const COLOUR: Record<string, string> = {
  registered: "#1f7a4d",
  token_paid: "#2e9b63",
  agreed: "#7cb342",
  in_talks: "#d99a1e",
  identified: "#8a94a6",
  holdout: "#b3261e",
  dropped: "#5b6472",
};

/** Satellite map with parcel outlines coloured by aggregation status. Loads Leaflet only in the browser. */
export function ParcelMap({ data, height = 480 }: { data: MapData; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    (async () => {
      const L = await import("leaflet");
      if (cancelled || !el.current) return;
      map = L.map(el.current, { zoomControl: true, attributionControl: true });
      const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 19,
        attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
      }).addTo(map);
      const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" });
      L.control.layers({ Satellite: sat, Streets: osm }, {}, { position: "topright" }).addTo(map);
      const group = L.featureGroup().addTo(map);
      if (data.parcels.features.length) {
        L.geoJSON(data.parcels, {
          style: (f?: Feature) => {
            const c = COLOUR[String(f?.properties?.status)] ?? "#8a94a6";
            return { color: c, weight: 2.5, fillColor: c, fillOpacity: 0.3 };
          },
          onEachFeature: (f, layer) => {
            const p = f.properties as { label: string; status: string; block?: number; acres?: string };
            layer.bindTooltip(`${p.label}${p.acres ? ` · ${p.acres}` : ""}`, { sticky: true });
            layer.bindPopup(`<strong>${p.label}</strong><br>${p.status.replace(/_/g, " ")}${p.block ? `<br>Block ${p.block}` : ""}`);
          },
        }).addTo(group);
      }
      if (data.pin) L.circleMarker([data.pin.lat, data.pin.lng], { radius: 7, color: "#fff", weight: 2, fillColor: "#b3261e", fillOpacity: 1 }).bindTooltip("Deal location").addTo(group);
      for (const p of data.points)
        L.circleMarker([p.lat, p.lng], { radius: 5, color: "#1b2b6b", weight: 1.5, fillColor: "#a9b8ff", fillOpacity: 0.9 }).bindTooltip(`${p.name} (${p.kind.replace(/_/g, " ")})`).addTo(map);
      const b = group.getBounds();
      if (b.isValid()) map.fitBounds(b.pad(0.25), { maxZoom: 17 });
      else map.setView([19.25, 73.1], 9); // Thane–Bhiwandi belt
    })();
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [data]);
  return <div ref={el} className="map" style={{ height }} role="application" aria-label="Parcel map" />;
}

export function MapLegend() {
  return (
    <div className="legend">
      {Object.entries(COLOUR).map(([k, c]) => (
        <span key={k}><i style={{ background: c }} />{k.replace(/_/g, " ")}</span>
      ))}
    </div>
  );
}
