import { useEffect, useRef, useState } from "react";
import embed from "vega-embed";
import { expressionInterpreter } from "vega-interpreter";
import { sanitizeVegaLiteSpec } from "../lib/viewContract";
import { escapeHtml } from "../lib/urlSafety";

interface Props {
  specText: string;
  rows: Record<string, unknown>[];
}

/**
 * Our World in Data (OWID) inspired publication-grade Vega-Lite paper theme:
 * crisp white archival sheet, horizontal dotted gridlines, no outer chart box,
 * Playfair Display titles, Lato labels, and muted editorial ink palette.
 */
export const OWID_PAPER_VEGA_CONFIG: Record<string, unknown> = {
  background: "#ffffff",
  font: "Lato, system-ui, -apple-system, sans-serif",
  padding: { top: 8, left: 6, right: 12, bottom: 6 },
  view: { stroke: "transparent" },
  title: {
    font: "Playfair Display, Georgia, serif",
    fontSize: 18,
    fontWeight: 600,
    color: "#1c242b",
    anchor: "start",
    subtitleFont: "Lato, system-ui, sans-serif",
    subtitleFontSize: 12.5,
    subtitleColor: "#5b6570",
    subtitlePadding: 6,
  },
  axis: {
    labelFont: "Lato, system-ui, sans-serif",
    labelFontSize: 11.5,
    labelColor: "#5b6570",
    titleFont: "Lato, system-ui, sans-serif",
    titleFontSize: 12,
    titleFontWeight: 700,
    titleColor: "#1c242b",
    titlePadding: 10,
    domainColor: "#b8b4a8",
    tickColor: "#b8b4a8",
  },
  axisY: {
    domain: false,
    ticks: false,
    grid: true,
    gridColor: "#e2dfd6",
    gridDash: [2, 3],
    labelPadding: 8,
  },
  axisX: {
    grid: false,
    domain: true,
    domainWidth: 1,
    tickSize: 4,
    labelPadding: 6,
  },
  legend: {
    orient: "top",
    direction: "horizontal",
    titleFont: "Lato, system-ui, sans-serif",
    titleFontSize: 11,
    titleColor: "#5b6570",
    labelFont: "Lato, system-ui, sans-serif",
    labelFontSize: 11.5,
    labelColor: "#1c242b",
    symbolSize: 80,
    offset: 12,
  },
  range: {
    category: [
      "#4c6a9c",
      "#b13507",
      "#2c8465",
      "#cf0a66",
      "#883039",
      "#3c4e66",
      "#d4a017",
      "#6d3e91",
      "#00847e",
    ],
    ordinal: ["#dce4ef", "#9fb4d4", "#6888b8", "#4c6a9c", "#2d4873", "#002147"],
    ramp: ["#f2f0e9", "#c8d6e8", "#7b9cc7", "#4c6a9c", "#1d3d6e", "#002147"],
  },
  mark: { color: "#4c6a9c" },
  bar: { color: "#4c6a9c", cornerRadiusEnd: 1 },
  line: { strokeWidth: 2.2, color: "#4c6a9c" },
  area: { color: "#4c6a9c", fillOpacity: 0.16, line: { color: "#4c6a9c", strokeWidth: 2 } },
  point: { filled: true, size: 55, color: "#4c6a9c" },
};

function mergeConfig(
  base: Record<string, unknown>,
  override: unknown
): Record<string, unknown> {
  if (!override || typeof override !== "object" || Array.isArray(override)) {
    return base;
  }
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override as Record<string, unknown>)) {
    const existing = out[k];
    if (
      existing &&
      typeof existing === "object" &&
      !Array.isArray(existing) &&
      v &&
      typeof v === "object" &&
      !Array.isArray(v)
    ) {
      out[k] = mergeConfig(existing as Record<string, unknown>, v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function VegaChart({ specText, rows }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setError(null);

    const { spec, error: parseErr } = sanitizeVegaLiteSpec(specText);
    if (parseErr) {
      setError(parseErr);
      return;
    }
    if (!spec) {
      el.innerHTML = "";
      return;
    }

    let viewCleanup: (() => void) | undefined;
    const fullSpec = {
      width: "container",
      height: 360,
      ...spec,
      config: mergeConfig(OWID_PAPER_VEGA_CONFIG, spec.config),
      data: { values: rows },
    };

    const denyAllLoader = {
      load: () => Promise.reject(new Error("Cargas externas bloqueadas por sandbox Datos Bolivia")),
      http: () => Promise.reject(new Error("Peticiones HTTP bloqueadas por sandbox Datos Bolivia")),
      file: () => Promise.reject(new Error("Lectura de archivos bloqueada por sandbox Datos Bolivia")),
      sanitize: () => Promise.reject(new Error("URLs externas bloqueadas por sandbox Datos Bolivia")),
    };

    embed(el, fullSpec as never, {
      renderer: "svg",
      actions: { export: true, source: false, compiled: false, editor: false },
      ast: true,
      expr: expressionInterpreter,
      loader: denyAllLoader as never,
      tooltip: { sanitize: (v: unknown) => escapeHtml(v) },
    })
      .then((res) => {
        viewCleanup = () => res.view.finalize();
      })
      .catch((err) => {
        setError(`Error renderizando Vega-Lite: ${(err as Error).message}`);
      });

    return () => {
      if (viewCleanup) viewCleanup();
    };
  }, [specText, rows]);

  if (error) {
    return (
      <div className="rounded-[3px] border border-[#e6bfb2] bg-[var(--dm-danger-soft)] p-3 text-xs text-[var(--dm-danger)]">
        {error}
      </div>
    );
  }

  return <div ref={containerRef} className="w-full min-h-[360px]" />;
}
