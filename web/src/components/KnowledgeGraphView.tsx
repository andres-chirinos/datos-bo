import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import type { CatalogEdgeRow, CatalogNodeRow } from "../types/catalog";
import { isSafeHttpUrl } from "../lib/urlSafety";
import {
  describeEntityTypeEs,
  describePredicateEs,
  scrubLayer1TextEs,
} from "../lib/humanLabels";
import { buildCanonicalNodePath } from "../lib/routing";

interface Props {
  nodes: CatalogNodeRow[];
  edges: CatalogEdgeRow[];
}

interface PositionedNode {
  id: string;
  label: string;
  bundleSlug: string;
  okfType: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  isExternal?: boolean;
  externalUrl?: string;
}

const TYPE_COLORS: Record<string, string> = {
  Classification: "#b13507",
  Crosswalk: "#2c8465",
  Dataset: "#002147",
  View: "#004ac6",
  Variable: "#4c6a9c",
  Concept: "#6d3e91",
  External: "#858d96",
};

function computeClusteredLayout(
  nodes: CatalogNodeRow[],
  edges: CatalogEdgeRow[],
  includeExternal: boolean
): { positioned: PositionedNode[]; visibleEdges: Array<{ id: string; source: string; target: string; predicate: string; kind: string }> } {
  const nodeKeySet = new Set(nodes.map((n) => n.node_key));

  // Filter edges connecting visible nodes (plus optional external IRIs when toggled)
  const visibleEdges: Array<{ id: string; source: string; target: string; predicate: string; kind: string }> = [];
  const externalMap = new Map<string, { label: string; iri: string }>();

  for (const e of edges) {
    if (e.target_node_key && nodeKeySet.has(e.source_node_key) && nodeKeySet.has(e.target_node_key)) {
      visibleEdges.push({
        id: e.edge_id,
        source: e.source_node_key,
        target: e.target_node_key,
        predicate: e.predicate,
        kind: e.target_kind,
      });
    } else if (
      includeExternal &&
      e.target_kind === "external_iri" &&
      e.target_iri &&
      isSafeHttpUrl(e.target_iri) &&
      nodeKeySet.has(e.source_node_key) &&
      externalMap.size < 20
    ) {
      const extId = `ext:${e.target_iri}`;
      if (!externalMap.has(extId)) {
        externalMap.set(extId, {
          label:
            scrubLayer1TextEs(e.target_label) ||
            e.target_iri.replace(/^https?:\/\//, "").slice(0, 26),
          iri: e.target_iri,
        });
      }
      visibleEdges.push({
        id: e.edge_id,
        source: e.source_node_key,
        target: extId,
        predicate: e.predicate,
        kind: "external_iri",
      });
    }
  }

  // Deterministic 3-ring concentric layout:
  // Ring 0 (center): Classification & Crosswalk hubs
  // Ring 1 (mid): Dataset & View nodes sorted by bundle_slug
  // Ring 2 (outer): Variable, Concept, and optional external IRIs
  const cx = 480;
  const cy = 310;

  const hubs = nodes
    .filter((n) => n.okf_type === "Classification" || n.okf_type === "Crosswalk")
    .sort((a, b) => a.node_key.localeCompare(b.node_key));
  const primaries = nodes
    .filter((n) => n.okf_type === "Dataset" || n.okf_type === "View")
    .sort((a, b) => a.bundle_slug.localeCompare(b.bundle_slug) || a.node_key.localeCompare(b.node_key));
  const satellites = nodes
    .filter(
      (n) =>
        n.okf_type !== "Classification" &&
        n.okf_type !== "Crosswalk" &&
        n.okf_type !== "Dataset" &&
        n.okf_type !== "View"
    )
    .sort((a, b) => a.bundle_slug.localeCompare(b.bundle_slug) || a.node_key.localeCompare(b.node_key));

  const positioned: PositionedNode[] = [];

  const placeRing = (
    list: CatalogNodeRow[],
    rx: number,
    ry: number,
    radius: number,
    angleOffset = 0
  ) => {
    const count = list.length;
    if (count === 0) return;
    list.forEach((n, idx) => {
      const angle = angleOffset + (2 * Math.PI * idx) / count;
      const x = count === 1 && rx < 100 ? cx : cx + rx * Math.cos(angle);
      const y = count === 1 && ry < 100 ? cy : cy + ry * Math.sin(angle);
      positioned.push({
        id: n.node_key,
        label: scrubLayer1TextEs(n.title || n.concept_id) || n.concept_id,
        bundleSlug: n.bundle_slug,
        okfType: n.okf_type,
        x,
        y,
        radius,
        color: TYPE_COLORS[n.okf_type] || "#4c6a9c",
      });
    });
  };

  placeRing(hubs, hubs.length <= 1 ? 0 : 75, hubs.length <= 1 ? 0 : 60, 12, -Math.PI / 4);
  placeRing(primaries, 245, 175, 9, 0);
  placeRing(satellites, 395, 265, 6.5, Math.PI / Math.max(satellites.length, 4));

  if (includeExternal && externalMap.size > 0) {
    const extEntries = Array.from(externalMap.entries());
    extEntries.forEach(([extId, meta], idx) => {
      const angle = (2 * Math.PI * idx) / extEntries.length;
      positioned.push({
        id: extId,
        label: meta.label,
        bundleSlug: "externo",
        okfType: "External",
        x: cx + 455 * Math.cos(angle),
        y: cy + 295 * Math.sin(angle),
        radius: 5,
        color: TYPE_COLORS.External,
        isExternal: true,
        externalUrl: meta.iri,
      });
    });
  }

  return { positioned, visibleEdges };
}

export default function KnowledgeGraphView({ nodes, edges }: Props) {
  const navigate = useNavigate();
  const [fullscreen, setFullscreen] = useState(false);
  const [includeExternal, setIncludeExternal] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  const { positioned, visibleEdges } = useMemo(
    () => computeClusteredLayout(nodes, edges, includeExternal),
    [edges, includeExternal, nodes]
  );

  const posById = useMemo(() => new Map(positioned.map((n) => [n.id, n])), [positioned]);

  const neighborSet = useMemo(() => {
    if (!hoveredId) return null;
    const set = new Set<string>([hoveredId]);
    for (const e of visibleEdges) {
      if (e.source === hoveredId) set.add(e.target);
      if (e.target === hoveredId) set.add(e.source);
    }
    return set;
  }, [hoveredId, visibleEdges]);

  const hoveredNode = hoveredId ? posById.get(hoveredId) || null : null;
  const hoveredEdges = useMemo(() => {
    if (!hoveredId) return [];
    return visibleEdges.filter((e) => e.source === hoveredId || e.target === hoveredId);
  }, [hoveredId, visibleEdges]);

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const width = 960;
  const height = 620;
  const vbW = width / zoom;
  const vbH = height / zoom;
  const vbX = (width - vbW) / 2 - pan.x;
  const vbY = (height - vbH) / 2 - pan.y;

  const content = (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-50 bg-[var(--dm-bg)] flex flex-col p-4 sm:p-6"
          : "owid-paper-sheet overflow-hidden flex flex-col"
      }
    >
      {/* Graph toolbar */}
      <div className="px-4 py-2.5 bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-bold text-[var(--dm-primary)]">
            Grafo de Conocimiento
          </span>
          <span className="text-[var(--dm-text-muted)] tabular-nums">
            {positioned.length} nodos · {visibleEdges.length} relaciones
          </span>
          {fullscreen && (
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--dm-text)]">
              <input
                type="checkbox"
                checked={includeExternal}
                onChange={(e) => setIncludeExternal(e.target.checked)}
                className="accent-[var(--dm-interactive)]"
              />
              Incluir enlaces externos (IRI)
            </label>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z * 1.25).toFixed(2))))}
            title="Acercar"
            className="p-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)]"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z / 1.25).toFixed(2))))}
            title="Alejar"
            className="p-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)]"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetView}
            title="Centrar grafo"
            className="p-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className="ml-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-interactive)] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white font-bold inline-flex items-center gap-1.5"
          >
            {fullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" /> Salir (Esc)
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" /> Pantalla completa
              </>
            )}
          </button>
        </div>
      </div>

      {/* Interactive SVG Paper Canvas */}
      <div
        className={`relative bg-[#fbfaf6] select-none overflow-hidden ${
          fullscreen ? "flex-1 border border-[var(--dm-border)]" : "h-[480px]"
        }`}
      >
        {positioned.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-[var(--dm-text-muted)]">
            No hay conceptos en el filtro activo para construir el grafo.
          </div>
        ) : (
          <svg
            viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
            className={`w-full h-full ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
            onPointerDown={(e) => {
              if ((e.target as Element).tagName === "circle") return;
              setDragging({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
            }}
            onPointerMove={(e) => {
              if (!dragging) return;
              const dx = (e.clientX - dragging.startX) / zoom;
              const dy = (e.clientY - dragging.startY) / zoom;
              setPan({ x: dragging.origX + dx, y: dragging.origY + dy });
            }}
            onPointerUp={() => setDragging(null)}
            onPointerLeave={() => setDragging(null)}
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) =>
                Math.max(0.5, Math.min(3, Number((z * (e.deltaY < 0 ? 1.1 : 0.9)).toFixed(2))))
              );
            }}
          >
            {/* Subtle archival grid dots */}
            <defs>
              <pattern id="paper-dots" width="24" height="24" patternUnits="userSpaceOnUse">
                <circle cx="1" cy="1" r="0.8" fill="#dbd7cc" />
              </pattern>
            </defs>
            <rect x={vbX - 400} y={vbY - 400} width={vbW + 800} height={vbH + 800} fill="url(#paper-dots)" />

            {/* Edges */}
            {visibleEdges.map((edge) => {
              const s = posById.get(edge.source);
              const t = posById.get(edge.target);
              if (!s || !t) return null;
              const active = hoveredId && (edge.source === hoveredId || edge.target === hoveredId);
              const dimmed = hoveredId && !active;
              const isSemantic = edge.predicate.includes("exactMatch") || edge.predicate.includes("closeMatch");
              return (
                <line
                  key={edge.id}
                  x1={s.x}
                  y1={s.y}
                  x2={t.x}
                  y2={t.y}
                  stroke={active ? "#004ac6" : isSemantic ? "#4c6a9c" : "#c8c4b8"}
                  strokeWidth={active ? 2.2 : isSemantic ? 1.3 : 1}
                  strokeDasharray={edge.predicate.includes("closeMatch") ? "3 3" : undefined}
                  strokeOpacity={dimmed ? 0.14 : active ? 0.95 : 0.65}
                />
              );
            })}

            {/* Nodes */}
            {positioned.map((n) => {
              const isHovered = hoveredId === n.id;
              const dimmed = neighborSet !== null && !neighborSet.has(n.id);
              const showLabel =
                isHovered ||
                zoom >= 1.25 ||
                n.okfType === "Classification" ||
                n.okfType === "Crosswalk" ||
                n.okfType === "View" ||
                positioned.length <= 24;
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x}, ${n.y})`}
                  opacity={dimmed ? 0.2 : 1}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredId(n.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => {
                    if (n.isExternal && isSafeHttpUrl(n.externalUrl)) {
                      window.open(n.externalUrl, "_blank", "noopener,noreferrer");
                    } else if (!n.isExternal) {
                      setFullscreen(false);
                      const matched = nodes.find((row) => row.node_key === n.id);
                      if (matched) {
                        navigate(buildCanonicalNodePath(matched));
                      } else {
                        const colonIdx = n.id.indexOf(":");
                        if (colonIdx > 0) {
                          navigate(
                            buildCanonicalNodePath({
                              bundle_slug: n.id.slice(0, colonIdx),
                              concept_id: n.id.slice(colonIdx + 1),
                              okf_type: n.okfType,
                            })
                          );
                        }
                      }
                    }
                  }}
                >
                  <circle
                    r={isHovered ? n.radius + 3 : n.radius}
                    fill={n.color}
                    stroke={isHovered ? "#004ac6" : "#ffffff"}
                    strokeWidth={isHovered ? 2.5 : 1.5}
                  />
                  {showLabel && (
                    <text
                      y={n.radius + 11}
                      textAnchor="middle"
                      fontSize={n.okfType === "Classification" ? 10 : 8.5}
                      fontWeight={isHovered || n.okfType === "Classification" ? 700 : 500}
                      fill="#1c242b"
                    >
                      {n.label.length > 24 ? `${n.label.slice(0, 23)}…` : n.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}

        {/* Hover Inspector Card */}
        {hoveredNode && (
          <div className="absolute bottom-3 left-3 max-w-sm bg-white/95 border border-[var(--dm-border)] rounded-[3px] p-3 text-xs pointer-events-none space-y-1">
            <div className="flex items-center gap-2">
              <span
                className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: hoveredNode.color }}
              />
              <span className="font-bold text-[var(--dm-primary)] truncate">
                {hoveredNode.label}
              </span>
            </div>
            <div className="text-[11px] text-[var(--dm-text-muted)]">
              {describeEntityTypeEs(hoveredNode.okfType)} · {hoveredNode.bundleSlug}
            </div>
            {hoveredEdges.length > 0 && (
              <div className="text-[10.5px] text-[var(--dm-text-muted)] pt-1 border-t border-[var(--dm-border-subtle)] tabular-nums">
                {hoveredEdges.length} conexión(es):{" "}
                {Array.from(
                  new Set(hoveredEdges.map((e) => describePredicateEs(e.predicate)))
                )
                  .slice(0, 3)
                  .join(", ")}
              </div>
            )}
            <div className="text-[10.5px] font-bold text-[var(--dm-interactive)]">
              Clic para abrir ficha →
            </div>
          </div>
        )}
      </div>

      {/* Compact Legend */}
      <div className="px-4 py-2 bg-white border-t border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--dm-text-muted)]">
        <div className="flex flex-wrap items-center gap-3">
          {(["Classification", "Crosswalk", "Dataset", "View", "Variable", "Concept"] as const).map(
            (t) => (
              <span key={t} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: TYPE_COLORS[t] }}
                />
                {describeEntityTypeEs(t)}
              </span>
            )
          )}
        </div>
        <span>Arrastra para mover · Rueda para zoom · Clic para abrir ficha</span>
      </div>
    </div>
  );

  return content;
}
