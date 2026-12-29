import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { PortalConfig } from "../types/catalog";

interface Props {
  mapConfig: PortalConfig["map"];
  geojsonText: string;
  rows: Record<string, unknown>[];
}

function buildSafePopupElement(props: Record<string, unknown>): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "text-xs space-y-0.5 max-w-xs";
  for (const [k, v] of Object.entries(props).slice(0, 8)) {
    const row = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = `${k}: `;
    const span = document.createElement("span");
    span.textContent = String(v ?? "");
    row.appendChild(strong);
    row.appendChild(span);
    wrapper.appendChild(row);
  }
  return wrapper;
}

export function LeafletMap({ mapConfig, geojsonText, rows }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setError(null);

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const map = L.map(el, {
      center: mapConfig.default_center,
      zoom: mapConfig.default_zoom,
      attributionControl: false,
    });
    mapRef.current = map;

    L.tileLayer(mapConfig.tile_url, {
      maxZoom: 19,
    }).addTo(map);

    const bounds: L.LatLngExpression[] = [];

    if (geojsonText.trim()) {
      try {
        const parsed = JSON.parse(geojsonText);
        const layer = L.geoJSON(parsed, {
          pointToLayer: (_feat, latlng) => {
            bounds.push(latlng);
            return L.circleMarker(latlng, {
              radius: 7,
              fillColor: "#1d4e6e",
              color: "#ffffff",
              weight: 2,
              opacity: 1,
              fillOpacity: 0.85,
            });
          },
          onEachFeature: (feature, featureLayer) => {
            if (feature.properties && typeof feature.properties === "object") {
              featureLayer.bindPopup(buildSafePopupElement(feature.properties as Record<string, unknown>));
            }
          },
        }).addTo(map);
        const lb = layer.getBounds();
        if (lb.isValid()) {
          map.fitBounds(lb, { padding: [24, 24] });
        }
      } catch (err) {
        setError(`GeoJSON inválido: ${(err as Error).message}`);
      }
    } else if (rows.length > 0) {
      const sample = rows[0];
      const latKey = Object.keys(sample).find((k) => /^(lat|latitud|latitude)$/i.test(k));
      const lonKey = Object.keys(sample).find((k) => /^(lon|lng|longitud|longitude)$/i.test(k));
      if (latKey && lonKey) {
        for (const r of rows.slice(0, 500)) {
          const lat = Number(r[latKey]);
          const lon = Number(r[lonKey]);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            bounds.push([lat, lon]);
            L.circleMarker([lat, lon], {
              radius: 6,
              fillColor: "#1d4e6e",
              color: "#ffffff",
              weight: 1.5,
              fillOpacity: 0.85,
            })
              .bindPopup(buildSafePopupElement(r))
              .addTo(map);
          }
        }
        if (bounds.length > 0) {
          map.fitBounds(L.latLngBounds(bounds), { padding: [24, 24] });
        }
      }
    }

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [mapConfig, geojsonText, rows]);

  const isOsm = /openstreetmap\.org/i.test(mapConfig.tile_url);
  const plainAttribution = mapConfig.attribution.replace(/<[^>]*>/g, "").replace(/&copy;/gi, "©").trim();

  return (
    <div className="space-y-1.5">
      {error && (
        <div className="rounded-[3px] border border-[#e6bfb2] bg-[var(--dm-danger-soft)] p-3 text-xs text-[var(--dm-danger)]">
          {error}
        </div>
      )}
      <div
        ref={containerRef}
        className="w-full h-[360px] rounded-[3px] border border-[var(--dm-border)] overflow-hidden z-0"
      />
      <div className="text-[11px] text-[var(--dm-text-subtle)] text-right">
        Mapa:{" "}
        {isOsm ? (
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-[var(--dm-interactive)]"
          >
            © OpenStreetMap contributors
          </a>
        ) : (
          <span>{plainAttribution || "Cartografía abierta"}</span>
        )}
      </div>
    </div>
  );
}
