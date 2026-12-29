import { useId, useState } from "react";
import type { ViewPreviewChartKind, ViewPreviewItem } from "../types/catalog";

const CHART_PALETTE = [
  "#1d4e6e", // Cobalt interactive
  "#b84a39", // Terracotta accent
  "#2c8465", // Deep emerald
  "#c88a04", // Ochre gold
  "#6d3e91", // Plum ink
  "#1d4e6e", // Navy primary
];

// Simplified geodetic outline of Bolivia [lon, lat] (clockwise from NW Bolpebra)
const BOLIVIA_BORDER_COORDS: ReadonlyArray<readonly [number, number]> = [
  [-69.57, -10.95],
  [-68.67, -10.98],
  [-67.15, -10.28],
  [-65.38, -9.68],
  [-65.25, -10.9],
  [-64.3, -12.45],
  [-62.15, -13.15],
  [-60.45, -13.65],
  [-60.15, -15.2],
  [-58.3, -16.3],
  [-57.5, -17.65],
  [-57.45, -18.25],
  [-57.8, -20.16],
  [-58.18, -20.16],
  [-59.75, -19.32],
  [-61.8, -19.65],
  [-62.64, -22.25],
  [-64.35, -22.89],
  [-65.18, -22.05],
  [-67.18, -22.82],
  [-67.86, -22.83],
  [-68.55, -20.75],
  [-68.96, -18.0],
  [-69.47, -17.5],
  [-69.05, -15.95],
  [-69.3, -14.75],
  [-68.67, -12.5],
  [-69.57, -10.95],
];

const BOLIVIA_BBOX = {
  minLon: -69.9,
  maxLon: -57.1,
  minLat: -23.15,
  maxLat: -9.45,
};

export function formatCompactEs(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  if (Number.isInteger(n)) return String(n);
  return abs >= 10 ? n.toFixed(1) : n.toFixed(2);
}

export function describeChartKindEs(kind?: ViewPreviewChartKind, isCross = false): string {
  const suffix = isCross ? " · cruce" : "";
  switch (kind) {
    case "line":
      return `Serie temporal${suffix}`;
    case "area":
      return `Área histórica${suffix}`;
    case "map":
      return `Mapa de Bolivia${suffix}`;
    case "scatter":
      return `Dispersión${suffix}`;
    case "donut":
      return `Composición${suffix}`;
    case "bar":
      return `Columnas${suffix}`;
    case "hbar":
      return `Ranking${suffix}`;
    default:
      return isCross ? "Cruce multi-dataset" : "Gráfica interactiva";
  }
}

function formatDateAxis(raw: string): string {
  const clean = raw.trim();
  if (/^\d{4}-\d{2}/.test(clean)) {
    return clean.slice(0, 7);
  }
  return clean.slice(0, 10);
}

function projectBolivia(lon: number, lat: number, w: number, h: number, pad = 10): [number, number] {
  // Equirectangular projection with cos(-16.5 deg) longitude correction so Bolivia keeps natural proportions
  const cosLat = Math.cos((-16.5 * Math.PI) / 180);
  const geoW = (BOLIVIA_BBOX.maxLon - BOLIVIA_BBOX.minLon) * cosLat;
  const geoH = BOLIVIA_BBOX.maxLat - BOLIVIA_BBOX.minLat;
  const scale = Math.min((w - pad * 2) / geoW, (h - pad * 2) / geoH);
  const drawW = geoW * scale;
  const drawH = geoH * scale;
  const offX = (w - drawW) / 2;
  const offY = (h - drawH) / 2;
  const x = offX + (lon - BOLIVIA_BBOX.minLon) * cosLat * scale;
  const y = offY + (BOLIVIA_BBOX.maxLat - lat) * scale;
  return [x, y];
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): [number, number] {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function describeDonutArc(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startDeg: number,
  endDeg: number
): string {
  const span = Math.min(endDeg - startDeg, 359.9);
  const end = startDeg + span;
  const [ox1, oy1] = polarToCartesian(cx, cy, rOuter, startDeg);
  const [ox2, oy2] = polarToCartesian(cx, cy, rOuter, end);
  const [ix2, iy2] = polarToCartesian(cx, cy, rInner, end);
  const [ix1, iy1] = polarToCartesian(cx, cy, rInner, startDeg);
  const large = span > 180 ? 1 : 0;
  return [
    `M ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${ox2.toFixed(2)} ${oy2.toFixed(2)}`,
    `L ${ix2.toFixed(2)} ${iy2.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function TimeSeriesChart({
  preview,
  compact,
  filledArea,
}: {
  preview: ViewPreviewItem;
  compact: boolean;
  filledArea: boolean;
}) {
  const gradId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const nonEmptySeries = preview.series.filter((s) => s.points.length > 0);
  const allPts = nonEmptySeries.flatMap((s) => s.points);
  if (allPts.length === 0) return null;

  const ys = allPts.map((p) => p.y);
  const rawMin = Math.min(...ys);
  const rawMax = Math.max(...ys);
  const minY = filledArea ? Math.min(0, rawMin) : rawMin;
  const maxY = rawMax;
  const spanY = maxY - minY || 1;

  const w = 310;
  const h = compact ? 74 : 152;
  const padL = 38;
  const padR = !compact ? (nonEmptySeries.length > 1 ? 56 : 30) : 12;
  const padT = 12;
  const padB = compact ? 16 : 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xDomain = Array.from(new Set(allPts.map((p) => p.x))).sort((a, b) => a.localeCompare(b));
  const xIndex = new Map(xDomain.map((xVal, idx) => [xVal, idx]));
  const xDenom = Math.max(xDomain.length - 1, 1);

  const xAt = (pos: number) => padL + (xDomain.length > 1 ? (pos / xDenom) * plotW : plotW / 2);
  const yAt = (val: number) => padT + plotH - ((val - minY) / spanY) * plotH;

  const firstX = formatDateAxis(xDomain[0] || "");
  const midX = formatDateAxis(xDomain[Math.floor(xDomain.length / 2)] || "");
  const lastX = formatDateAxis(xDomain[xDomain.length - 1] || "");

  // Two-pass vertical label relaxation (classic OWID Grapher style) preventing bottom-edge pileups
  const rawEndLabels = nonEmptySeries.map((s, sIdx) => {
    const lastPt = s.points[s.points.length - 1];
    return {
      name: s.name,
      y: yAt(lastPt.y),
      val: lastPt.y,
      color: filledArea ? "#b84a39" : CHART_PALETTE[sIdx % CHART_PALETTE.length],
    };
  });
  const sortedLabels = [...rawEndLabels].sort((a, b) => a.y - b.y);
  const minGap = 11.5;
  const topBound = padT + 4;
  const bottomBound = padT + plotH - 1;
  for (let i = 0; i < sortedLabels.length; i++) {
    sortedLabels[i].y = Math.max(topBound, Math.min(bottomBound, sortedLabels[i].y));
    if (i > 0 && sortedLabels[i].y - sortedLabels[i - 1].y < minGap) {
      sortedLabels[i].y = sortedLabels[i - 1].y + minGap;
    }
  }
  if (sortedLabels.length > 0 && sortedLabels[sortedLabels.length - 1].y > bottomBound) {
    sortedLabels[sortedLabels.length - 1].y = bottomBound;
    for (let i = sortedLabels.length - 2; i >= 0; i--) {
      if (sortedLabels[i + 1].y - sortedLabels[i].y < minGap) {
        sortedLabels[i].y = Math.max(topBound, sortedLabels[i + 1].y - minGap);
      }
    }
  }

  const activeXKey = hoverIdx !== null ? xDomain[hoverIdx] : null;
  const activeValues =
    activeXKey !== null
      ? nonEmptySeries
          .map((s, sIdx) => {
            // Find exact match or closest preceding point
            let match = s.points.find((p) => p.x === activeXKey);
            if (!match) {
              for (let i = s.points.length - 1; i >= 0; i--) {
                if (s.points[i].x <= activeXKey) {
                  match = s.points[i];
                  break;
                }
              }
            }
            return match
              ? {
                  name: s.name,
                  y: match.y,
                  pos: xIndex.get(match.x) ?? hoverIdx!,
                  color: filledArea ? "#b84a39" : CHART_PALETTE[sIdx % CHART_PALETTE.length],
                }
              : null;
          })
          .filter((v): v is NonNullable<typeof v> => v !== null)
      : [];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (compact || xDomain.length < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * w;
    const clamped = Math.max(padL, Math.min(w - padR, relX));
    const idx = Math.round(((clamped - padL) / plotW) * xDenom);
    setHoverIdx(Math.max(0, Math.min(xDomain.length - 1, idx)));
  };

  const zeroY = minY < 0 && maxY > 0 ? yAt(0) : null;
  const midY = (maxY + minY) / 2;

  return (
    <div
      className={`bg-[#fbfaf6] border-y border-[var(--dm-border-subtle)] ${
        compact ? "px-3 py-2 space-y-1" : "px-4 py-3 space-y-1.5"
      }`}
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className={`w-full ${compact ? "h-[74px]" : "h-[154px]"} overflow-visible select-none`}
        role="img"
        aria-label={preview.y_title || "Gráfica temporal preprocesada"}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {filledArea && (
          <defs>
            <linearGradient id={`area-grad-${gradId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#b84a39" stopOpacity="0.26" />
              <stop offset="100%" stopColor="#b84a39" stopOpacity="0.02" />
            </linearGradient>
          </defs>
        )}

        {/* OWID horizontal dotted gridlines */}
        <line x1={padL} y1={padT} x2={w - padR} y2={padT} stroke="#ddd9ce" strokeDasharray="2 3" />
        <line
          x1={padL}
          y1={padT + plotH / 2}
          x2={w - padR}
          y2={padT + plotH / 2}
          stroke="#ddd9ce"
          strokeDasharray="2 3"
        />
        <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="#b8b4a8" />

        {zeroY !== null && (
          <line
            x1={padL}
            y1={zeroY}
            x2={w - padR}
            y2={zeroY}
            stroke="#94a3b8"
            strokeWidth="0.9"
            strokeDasharray="3 2"
          />
        )}

        {/* Y-axis labels */}
        <text x={padL - 5} y={padT + 3} textAnchor="end" fontSize="8.5" fill="#5b6570">
          {formatCompactEs(maxY)}
        </text>
        {!compact && (
          <text x={padL - 5} y={padT + plotH / 2 + 3} textAnchor="end" fontSize="8.5" fill="#7c858f">
            {formatCompactEs(midY)}
          </text>
        )}
        <text x={padL - 5} y={padT + plotH + 2} textAnchor="end" fontSize="8.5" fill="#5b6570">
          {formatCompactEs(minY)}
        </text>

        {/* Series curves */}
        {nonEmptySeries.map((s, sIdx) => {
          const color = filledArea ? "#b84a39" : CHART_PALETTE[sIdx % CHART_PALETTE.length];
          const pts = s.points.map((p) => {
            const pos = xIndex.get(p.x) ?? 0;
            return { x: xAt(pos), y: yAt(p.y) };
          });
          const polyPts = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
          const last = pts[pts.length - 1];
          const first = pts[0];
          const baseY = zeroY ?? padT + plotH;
          const areaPath =
            filledArea && pts.length > 1
              ? `M ${first.x.toFixed(1)} ${baseY.toFixed(1)} L ${pts
                  .map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                  .join(" L ")} L ${last.x.toFixed(1)} ${baseY.toFixed(1)} Z`
              : "";

          return (
            <g key={s.name}>
              {areaPath && <path d={areaPath} fill={`url(#area-grad-${gradId})`} />}
              <polyline
                fill="none"
                stroke={color}
                strokeWidth={compact ? "1.8" : "2.1"}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={polyPts}
              />
              {last && hoverIdx === null && (
                <circle cx={last.x} cy={last.y} r={compact ? "2.4" : "3"} fill={color} stroke="#fbfaf6" strokeWidth="1" />
              )}
            </g>
          );
        })}

        {/* Direct OWID end-of-line series labels */}
        {!compact && nonEmptySeries.length > 1 && hoverIdx === null && (
          <g>
            {sortedLabels.map((lbl) => (
              <text
                key={lbl.name}
                x={w - padR + 5}
                y={lbl.y + 3}
                fontSize="8"
                fontWeight="700"
                fill={lbl.color}
              >
                {lbl.name.length > 8 ? `${lbl.name.slice(0, 7)}…` : lbl.name}
              </text>
            ))}
          </g>
        )}

        {/* Latest value badge on single-series area/line (placed cleanly to the right of endpoint) */}
        {!compact && nonEmptySeries.length === 1 && hoverIdx === null && (() => {
          const lastPt = nonEmptySeries[0].points[nonEmptySeries[0].points.length - 1];
          const lx = xAt(xIndex.get(lastPt.x) ?? xDenom);
          const ly = yAt(lastPt.y);
          const color = filledArea ? "#b84a39" : CHART_PALETTE[0];
          return (
            <text
              x={lx + 5}
              y={Math.min(padT + plotH, Math.max(padT + 8, ly + 3))}
              textAnchor="start"
              fontSize="8.8"
              fontWeight="700"
              fill={color}
              paintOrder="stroke"
              stroke="#fbfaf6"
              strokeWidth="2.5"
            >
              {formatCompactEs(lastPt.y)}
            </text>
          );
        })()}

        {/* Interactive hover crosshair */}
        {!compact && hoverIdx !== null && (
          <g>
            <line
              x1={xAt(hoverIdx)}
              y1={padT}
              x2={xAt(hoverIdx)}
              y2={padT + plotH}
              stroke="#1d4e6e"
              strokeWidth="0.9"
              strokeDasharray="2 2"
              opacity="0.55"
            />
            {activeValues.map((av) => (
              <circle
                key={av.name}
                cx={xAt(av.pos)}
                cy={yAt(av.y)}
                r="3.5"
                fill={av.color}
                stroke="#ffffff"
                strokeWidth="1.2"
              />
            ))}
          </g>
        )}

        {/* X-axis ticks */}
        <text x={padL} y={h - 4} textAnchor="start" fontSize="8" fill="#5b6570">
          {firstX}
        </text>
        {!compact && xDomain.length > 4 && (
          <text x={padL + plotW / 2} y={h - 4} textAnchor="middle" fontSize="8" fill="#7c858f">
            {midX}
          </text>
        )}
        <text x={w - padR} y={h - 4} textAnchor="end" fontSize="8" fill="#5b6570">
          {lastX}
        </text>
      </svg>

      {!compact && (
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--dm-text-subtle)] min-h-[16px]">
          {activeXKey && activeValues.length > 0 ? (
            <div className="flex items-center gap-2 truncate text-[var(--dm-primary)] font-medium">
              <span className="font-mono text-[10px] text-[var(--dm-text-muted)]">
                {formatDateAxis(activeXKey)}
              </span>
              {activeValues.slice(0, 3).map((av) => (
                <span key={av.name} className="inline-flex items-center gap-1 tabular-nums font-bold">
                  <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ backgroundColor: av.color }} />
                  {activeValues.length > 1 ? `${av.name}: ` : ""}
                  {formatCompactEs(av.y)}
                </span>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2.5 truncate">
              {nonEmptySeries.slice(0, 3).map((s, idx) => (
                <span key={s.name} className="inline-flex items-center gap-1 truncate">
                  <span
                    className="inline-block w-2.5 h-0.5"
                    style={{ backgroundColor: filledArea ? "#b84a39" : CHART_PALETTE[idx % CHART_PALETTE.length] }}
                  />
                  <span className="truncate">{s.name}</span>
                </span>
              ))}
            </div>
          )}
          <span className="shrink-0 truncate max-w-[120px]">{preview.unit || "Serie real"}</span>
        </div>
      )}
    </div>
  );
}

function BoliviaBubbleMapChart({
  preview,
  compact,
}: {
  preview: ViewPreviewItem;
  compact: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const pts = preview.geo_points || [];
  if (pts.length === 0) return null;

  const w = 310;
  const h = compact ? 74 : 154;
  const mapW = compact ? 120 : 184;
  const maxVal = Math.max(...pts.map((p) => p.value), 1);

  const borderPoly = BOLIVIA_BORDER_COORDS.map(([lon, lat]) => {
    const [x, y] = projectBolivia(lon, lat, mapW, h, compact ? 4 : 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");

  const activePt = hoveredIdx !== null ? pts[hoveredIdx] : pts[0];
  const topList = pts.slice(0, compact ? 3 : 5);

  return (
    <div
      className={`bg-[#fbfaf6] border-y border-[var(--dm-border-subtle)] ${
        compact ? "px-3 py-2 space-y-1" : "px-4 py-3 space-y-1.5"
      }`}
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className={`w-full ${compact ? "h-[74px]" : "h-[154px]"} overflow-visible select-none`}
        role="img"
        aria-label={preview.unit || "Mapa geográfico de Bolivia"}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {/* Simplified Bolivia silhouette */}
        <polygon
          points={borderPoly}
          fill="#efeade"
          stroke="#9aa5b1"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />

        {/* Proportional circles for each department */}
        {pts.map((pt, idx) => {
          const [cx, cy] = projectBolivia(pt.lon, pt.lat, mapW, h, compact ? 4 : 8);
          const norm = Math.sqrt(Math.max(pt.value, 0) / maxVal);
          const r = compact ? 2.5 + norm * 6.5 : 3.5 + norm * 11.5;
          const isActive = hoveredIdx === idx;
          const fill = idx === 0 ? "#b84a39" : idx <= 2 ? "#1d4e6e" : "#4c6a9c";
          return (
            <circle
              key={pt.label}
              cx={cx}
              cy={cy}
              r={isActive ? r + 1.5 : r}
              fill={fill}
              fillOpacity={isActive ? 0.92 : 0.72}
              stroke={isActive ? "#1d4e6e" : "#fbfaf6"}
              strokeWidth={isActive ? "1.6" : "1"}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(idx)}
            />
          );
        })}

        {/* Non-overlapping outer callout labels for primary hubs (plus any hovered department) */}
        {!compact &&
          pts.map((pt, idx) => {
            const isActive = hoveredIdx === idx;
            const showDefault = idx === 0 || idx === 1;
            if (!showDefault && !isActive) return null;
            const [cx, cy] = projectBolivia(pt.lon, pt.lat, mapW, h, 8);
            const norm = Math.sqrt(Math.max(pt.value, 0) / maxVal);
            const r = 3.5 + norm * 11.5;
            const placeRight = pt.lon > -64.5;
            return (
              <text
                key={`lbl-${pt.label}`}
                x={placeRight ? cx + r + 3 : cx - 2}
                y={placeRight ? cy + 3 : cy - r - 3}
                textAnchor={placeRight ? "start" : "middle"}
                fontSize="8"
                fontWeight="700"
                fill="#1d4e6e"
                paintOrder="stroke"
                stroke="#fbfaf6"
                strokeWidth="2.6"
                className="pointer-events-none"
              >
                {pt.sigla || pt.label.slice(0, 3).toUpperCase()}
              </text>
            );
          })}

        {/* Right-side compact OWID map legend / top departments */}
        <g transform={`translate(${mapW + 10}, ${compact ? 12 : 16})`}>
          {!compact && (
            <text x="0" y="0" fontSize="8" fontWeight="700" fill="#5b6570">
              TOP DEPARTAMENTOS
            </text>
          )}
          {topList.map((pt, i) => {
            const yPos = (compact ? 6 : 16) + i * (compact ? 19 : 23);
            const isSel = hoveredIdx === i;
            const dotColor = i === 0 ? "#b84a39" : i <= 2 ? "#1d4e6e" : "#4c6a9c";
            return (
              <g
                key={pt.label}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(i)}
              >
                <circle cx="4" cy={yPos - 3} r="3" fill={dotColor} />
                <text
                  x="11"
                  y={yPos}
                  fontSize={compact ? "8.2" : "9"}
                  fontWeight={isSel ? "700" : "600"}
                  fill={isSel ? "#1d4e6e" : "#1c242b"}
                >
                  {pt.label.length > 11 ? `${pt.label.slice(0, 10)}…` : pt.label}
                </text>
                <text
                  x={w - mapW - 14}
                  y={yPos}
                  textAnchor="end"
                  fontSize={compact ? "8.2" : "9"}
                  fontWeight="700"
                  fill="#1d4e6e"
                >
                  {formatCompactEs(pt.value)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {!compact && (
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--dm-text-subtle)] min-h-[16px]">
          <span className="truncate text-[var(--dm-primary)] font-medium">
            {activePt.label}
            {activePt.capital ? ` (${activePt.capital})` : ""}:{" "}
            <strong className="tabular-nums">{formatCompactEs(activePt.value)}</strong>
          </span>
          <span className="shrink-0">{preview.unit || "9 departamentos"}</span>
        </div>
      )}
    </div>
  );
}

function BubbleScatterChart({
  preview,
  compact,
}: {
  preview: ViewPreviewItem;
  compact: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const pts = preview.points || [];
  if (pts.length === 0) return null;

  const w = 310;
  const h = compact ? 74 : 154;
  const padL = 40;
  const padR = 16;
  const padT = 14;
  const padB = compact ? 16 : 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxX = Math.max(...pts.map((p) => p.x), 1) * 1.1;
  const minX = Math.min(0, ...pts.map((p) => p.x));
  const maxY = Math.max(...pts.map((p) => p.y), 1) * 1.12;
  const minY = Math.min(0, ...pts.map((p) => p.y));
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;

  const sizes = pts.map((p) => p.size ?? p.y);
  const maxSize = Math.max(...sizes, 1);

  const xAt = (v: number) => padL + ((v - minX) / spanX) * plotW;
  const yAt = (v: number) => padT + plotH - ((v - minY) / spanY) * plotH;

  const activePt = hoveredIdx !== null ? pts[hoveredIdx] : null;

  return (
    <div
      className={`bg-[#fbfaf6] border-y border-[var(--dm-border-subtle)] ${
        compact ? "px-3 py-2 space-y-1" : "px-4 py-3 space-y-1.5"
      }`}
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className={`w-full ${compact ? "h-[74px]" : "h-[154px]"} overflow-visible select-none`}
        role="img"
        aria-label={`${preview.x_title} vs ${preview.y_title}`}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {/* Dotted reference grid */}
        <line x1={padL} y1={padT} x2={w - padR} y2={padT} stroke="#ddd9ce" strokeDasharray="2 3" />
        <line
          x1={padL}
          y1={padT + plotH / 2}
          x2={w - padR}
          y2={padT + plotH / 2}
          stroke="#ddd9ce"
          strokeDasharray="2 3"
        />
        <line
          x1={padL + plotW / 2}
          y1={padT}
          x2={padL + plotW / 2}
          y2={padT + plotH}
          stroke="#e7e4db"
          strokeDasharray="2 3"
        />
        <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="#b8b4a8" />
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#d5d1c5" />

        {/* Axis tick labels */}
        <text x={padL - 5} y={padT + 3} textAnchor="end" fontSize="8.2" fill="#5b6570">
          {formatCompactEs(maxY)}
        </text>
        {!compact && (
          <text x={padL - 5} y={padT + plotH / 2 + 3} textAnchor="end" fontSize="8.2" fill="#7c858f">
            {formatCompactEs((maxY + minY) / 2)}
          </text>
        )}
        <text x={padL - 5} y={padT + plotH + 2} textAnchor="end" fontSize="8.2" fill="#5b6570">
          {formatCompactEs(minY)}
        </text>

        <text x={padL} y={h - (compact ? 3 : 11)} textAnchor="start" fontSize="8" fill="#5b6570">
          {formatCompactEs(minX)}
        </text>
        <text x={w - padR} y={h - (compact ? 3 : 11)} textAnchor="end" fontSize="8" fill="#5b6570">
          {formatCompactEs(maxX)}
        </text>
        {!compact && preview.x_title && (
          <text x={padL + plotW / 2} y={h - 2} textAnchor="middle" fontSize="8" fill="#6b7280">
            {preview.x_title} →
          </text>
        )}

        {/* Bubbles */}
        {pts.map((pt, idx) => {
          const cx = xAt(pt.x);
          const cy = yAt(pt.y);
          const rawS = pt.size ?? pt.y;
          const r = compact
            ? 2.8 + Math.sqrt(Math.max(rawS, 0) / maxSize) * 4.5
            : 4.5 + Math.sqrt(Math.max(rawS, 0) / maxSize) * 8.5;
          const isActive = hoveredIdx === idx;
          const color = idx === 0 ? "#b84a39" : idx <= 2 ? "#1d4e6e" : "#2c8465";
          const labelLeft = cx > padL + plotW * 0.68;
          return (
            <g
              key={pt.label}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(idx)}
            >
              <circle
                cx={cx}
                cy={cy}
                r={isActive ? r + 1.5 : r}
                fill={color}
                fillOpacity={isActive ? 0.9 : 0.65}
                stroke={isActive ? "#1d4e6e" : "#fbfaf6"}
                strokeWidth={isActive ? "1.6" : "1"}
              />
              {!compact && (idx < 3 || isActive) && (
                <text
                  x={labelLeft ? cx - r - 3 : cx + r + 3}
                  y={cy + 3}
                  textAnchor={labelLeft ? "end" : "start"}
                  fontSize="8.2"
                  fontWeight="700"
                  fill="#1d4e6e"
                >
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {!compact && (
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--dm-text-subtle)] min-h-[16px]">
          {activePt ? (
            <span className="truncate text-[var(--dm-primary)] font-medium tabular-nums">
              <strong>{activePt.label}</strong>: {formatCompactEs(activePt.x)} × {formatCompactEs(activePt.y)}
              {activePt.size !== undefined ? ` · ⌀ ${formatCompactEs(activePt.size)}` : ""}
            </span>
          ) : (
            <span className="truncate">
              Eje Y: {preview.y_title || "Métrica"}
              {preview.size_title ? ` · Burbuja: ${preview.size_title}` : ""}
            </span>
          )}
          <span className="shrink-0">{pts.length} puntos</span>
        </div>
      )}
    </div>
  );
}

function DonutShareChart({
  preview,
  compact,
}: {
  preview: ViewPreviewItem;
  compact: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const slices = preview.slices || [];
  if (slices.length === 0) return null;

  const total = preview.total_value ?? slices.reduce((acc, s) => acc + s.value, 0);
  const w = 310;
  const h = compact ? 74 : 154;
  const cx = compact ? 42 : 78;
  const cy = h / 2;
  const rOuter = compact ? 31 : 60;
  const rInner = compact ? 18 : 37;

  let cursor = 0;
  const arcs = slices.map((s, idx) => {
    const sweep = total > 0 ? (s.value / total) * 360 : 0;
    const start = cursor;
    cursor += sweep;
    return {
      ...s,
      start,
      end: cursor,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    };
  });

  const active = hoveredIdx !== null ? arcs[hoveredIdx] : null;
  const legendX = compact ? 86 : 154;

  return (
    <div
      className={`bg-[#fbfaf6] border-y border-[var(--dm-border-subtle)] ${
        compact ? "px-3 py-2 space-y-1" : "px-4 py-3 space-y-1.5"
      }`}
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className={`w-full ${compact ? "h-[74px]" : "h-[154px]"} overflow-visible select-none`}
        role="img"
        aria-label={preview.unit || "Gráfico de composición"}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {arcs.map((arc, idx) => {
          const isActive = hoveredIdx === idx;
          return (
            <path
              key={arc.label}
              d={describeDonutArc(cx, cy, isActive ? rOuter + 3 : rOuter, rInner, arc.start, arc.end)}
              fill={arc.color}
              fillOpacity={hoveredIdx !== null && !isActive ? 0.55 : 0.92}
              stroke="#fbfaf6"
              strokeWidth="1.5"
              className="cursor-pointer transition-opacity"
              onMouseEnter={() => setHoveredIdx(idx)}
            />
          );
        })}

        {/* Center KPI */}
        <text
          x={cx}
          y={cy - (compact ? 0 : 2)}
          textAnchor="middle"
          fontSize={compact ? "9.5" : "14"}
          fontWeight="700"
          fill="#1d4e6e"
        >
          {active ? `${active.pct.toFixed(1)}%` : formatCompactEs(total)}
        </text>
        {!compact && (
          <text x={cx} y={cy + 12} textAnchor="middle" fontSize="8" fill="#5b6570">
            {active
              ? active.label.length > 10
                ? `${active.label.slice(0, 9)}…`
                : active.label
              : "Total"}
          </text>
        )}

        {/* Right-side OWID tabular legend */}
        <g transform={`translate(${legendX}, ${compact ? 14 : 22})`}>
          {arcs.slice(0, compact ? 3 : 6).map((arc, idx) => {
            const yPos = idx * (compact ? 20 : 22);
            const isSel = hoveredIdx === idx;
            return (
              <g
                key={arc.label}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
              >
                <rect x="0" y={yPos - 7} width="8" height="8" rx="1.5" fill={arc.color} />
                <text
                  x="13"
                  y={yPos}
                  fontSize={compact ? "8.5" : "9.5"}
                  fontWeight={isSel ? "700" : "600"}
                  fill={isSel ? "#1d4e6e" : "#1c242b"}
                >
                  {arc.label.length > 13 ? `${arc.label.slice(0, 12)}…` : arc.label}
                </text>
                <text
                  x={w - legendX - 4}
                  y={yPos}
                  textAnchor="end"
                  fontSize={compact ? "8.5" : "9.5"}
                  fontWeight="700"
                  fill="#1d4e6e"
                >
                  {arc.pct.toFixed(1)}%
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {!compact && (
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--dm-text-subtle)] min-h-[16px]">
          <span className="truncate text-[var(--dm-primary)] font-medium tabular-nums">
            {active
              ? `${active.label}: ${formatCompactEs(active.value)} (${active.pct.toFixed(1)}%)`
              : `${arcs[0]?.label}: ${arcs[0]?.pct.toFixed(1)}% del total`}
          </span>
          <span className="shrink-0">{preview.unit || "Composición"}</span>
        </div>
      )}
    </div>
  );
}

function VerticalColumnChart({
  preview,
  compact,
}: {
  preview: ViewPreviewItem;
  compact: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const cols = preview.bars.slice(0, compact ? 5 : 8);
  if (cols.length === 0) return null;

  const w = 310;
  const h = compact ? 74 : 154;
  const padL = 34;
  const padR = 10;
  const padT = 16;
  const padB = compact ? 16 : 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxVal = Math.max(...cols.map((b) => b.value), 1);
  const slotW = plotW / cols.length;
  const barW = Math.max(8, Math.min(28, slotW * 0.62));
  const active = hoveredIdx !== null ? cols[hoveredIdx] : null;

  return (
    <div
      className={`bg-[#fbfaf6] border-y border-[var(--dm-border-subtle)] ${
        compact ? "px-3 py-2 space-y-1" : "px-4 py-3 space-y-1.5"
      }`}
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className={`w-full ${compact ? "h-[74px]" : "h-[154px]"} overflow-visible select-none`}
        role="img"
        aria-label={preview.unit || "Gráfico de columnas"}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <line x1={padL} y1={padT} x2={w - padR} y2={padT} stroke="#ddd9ce" strokeDasharray="2 3" />
        <line
          x1={padL}
          y1={padT + plotH / 2}
          x2={w - padR}
          y2={padT + plotH / 2}
          stroke="#ddd9ce"
          strokeDasharray="2 3"
        />
        <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="#b8b4a8" />

        <text x={padL - 5} y={padT + 3} textAnchor="end" fontSize="8.2" fill="#5b6570">
          {formatCompactEs(maxVal)}
        </text>
        <text x={padL - 5} y={padT + plotH + 2} textAnchor="end" fontSize="8.2" fill="#5b6570">
          0
        </text>

        {cols.map((bar, idx) => {
          const bh = Math.max(2, (bar.value / maxVal) * plotH);
          const x = padL + idx * slotW + (slotW - barW) / 2;
          const y = padT + plotH - bh;
          const isSel = hoveredIdx === idx;
          const fill = isSel ? "#b84a39" : idx === 0 ? "#1d4e6e" : "#1d4e6e";
          return (
            <g
              key={bar.label}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(idx)}
            >
              <rect x={x} y={y} width={barW} height={bh} rx="1.5" fill={fill} fillOpacity={isSel ? 1 : 0.86} />
              {!compact && (
                <text
                  x={x + barW / 2}
                  y={Math.max(padT - 2, y - 3)}
                  textAnchor="middle"
                  fontSize="7.6"
                  fontWeight="700"
                  fill="#1c242b"
                >
                  {formatCompactEs(bar.value)}
                </text>
              )}
              <text
                x={x + barW / 2}
                y={h - (compact ? 3 : 8)}
                textAnchor="middle"
                fontSize="7.5"
                fill="#5b6570"
              >
                {bar.label.length > 7 ? `${bar.label.slice(0, 6)}…` : bar.label}
              </text>
            </g>
          );
        })}
      </svg>

      {!compact && (
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--dm-text-subtle)] min-h-[16px]">
          <span className="truncate text-[var(--dm-primary)] font-medium tabular-nums">
            {active ? `${active.label}: ${formatCompactEs(active.value)}` : `${cols[0].label}: ${formatCompactEs(cols[0].value)}`}
          </span>
          <span className="shrink-0">{preview.unit || "Columnas"}</span>
        </div>
      )}
    </div>
  );
}

function HorizontalBarChart({
  preview,
  compact,
}: {
  preview: ViewPreviewItem;
  compact: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const topBars = preview.bars.slice(0, compact ? 4 : 7);
  if (topBars.length === 0) return null;

  const maxVal = Math.max(...topBars.map((b) => b.value), 1);

  return (
    <div
      className={`bg-[#fbfaf6] border-y border-[var(--dm-border-subtle)] flex flex-col justify-between ${
        compact ? "px-3 py-2 space-y-1" : "px-4 py-3 min-h-[192px] space-y-1.5"
      }`}
      onMouseLeave={() => setHoveredIdx(null)}
    >
      <div className={compact ? "space-y-1" : "space-y-1.5"}>
        {topBars.map((bar, i) => {
          const pct = Math.max(4, Math.round((bar.value / maxVal) * 100));
          const isSel = hoveredIdx === i;
          return (
            <div
              key={bar.label}
              onMouseEnter={() => setHoveredIdx(i)}
              className="grid grid-cols-[96px_1fr_44px] items-center gap-2 text-[10.5px]"
            >
              <span
                title={bar.label}
                className={`truncate text-right font-medium ${
                  isSel ? "text-[var(--dm-primary)] font-bold" : "text-[var(--dm-text-muted)]"
                }`}
              >
                {bar.label}
              </span>
              <div className="h-2.5 bg-[#ece9df] rounded-[1px] overflow-hidden">
                <div
                  className="h-full rounded-[1px] transition-colors"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: isSel
                      ? "#b84a39"
                      : i === 0
                        ? "#1d4e6e"
                        : i === 1
                          ? "#1d4e6e"
                          : "#4c6a9c",
                  }}
                />
              </div>
              <span className="tabular-nums text-[var(--dm-text)] font-bold text-right">
                {formatCompactEs(bar.value)}
              </span>
            </div>
          );
        })}
      </div>
      {preview.unit && !compact && (
        <div className="pt-1 text-[10.5px] text-[var(--dm-text-subtle)] flex items-center justify-between gap-2">
          <span className="truncate text-[var(--dm-primary)] font-medium">
            {hoveredIdx !== null
              ? `${topBars[hoveredIdx].label}: ${formatCompactEs(topBars[hoveredIdx].value)}`
              : `Top ${topBars.length} · precomputado`}
          </span>
          <span className="shrink-0 truncate max-w-[130px]">{preview.unit}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Renders pre-processed real chart data compiled at build time into `view_previews.json`
 * as razor-sharp OWID paper-print SVG (0 KB WASM/Vega overhead on Inicio, Buscador, and ConceptDetail).
 * Supports 7 chart kinds: line, area, map (Bolivia), scatter/bubble, donut, vertical bar, and horizontal bar.
 */
export function PreprocessedPaperChart({
  preview,
  compact = false,
}: {
  preview?: ViewPreviewItem;
  compact?: boolean;
}) {
  if (preview && preview.status === "ready") {
    if (preview.chart_kind === "map" && (preview.geo_points?.length ?? 0) > 0) {
      return <BoliviaBubbleMapChart preview={preview} compact={compact} />;
    }
    if (preview.chart_kind === "scatter" && (preview.points?.length ?? 0) > 0) {
      return <BubbleScatterChart preview={preview} compact={compact} />;
    }
    if (preview.chart_kind === "donut" && (preview.slices?.length ?? 0) > 0) {
      return <DonutShareChart preview={preview} compact={compact} />;
    }
    if (preview.chart_kind === "area" && preview.series.length > 0) {
      return <TimeSeriesChart preview={preview} compact={compact} filledArea />;
    }
    if (preview.chart_kind === "line" && preview.series.length > 0) {
      return <TimeSeriesChart preview={preview} compact={compact} filledArea={false} />;
    }
    if (preview.chart_kind === "bar" && preview.bars.length > 0) {
      return <VerticalColumnChart preview={preview} compact={compact} />;
    }
    if (preview.bars.length > 0) {
      return <HorizontalBarChart preview={preview} compact={compact} />;
    }
  }

  return (
    <div
      className={`bg-[#fbfaf6] border-y border-[var(--dm-border-subtle)] ${
        compact ? "px-3 py-2.5" : "px-4 py-8"
      }`}
    >
      <div className="h-14 border-b border-[#c8c4b8] flex flex-col justify-between relative">
        <div className="border-t border-dashed border-[#ddd9ce]" />
        <div className="border-t border-dashed border-[#ddd9ce]" />
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="px-2.5 py-1 bg-white/95 border border-[var(--dm-border)] rounded-[2px] text-[10.5px] text-[var(--dm-text-muted)]">
            {preview?.y_title
              ? `Serie interactiva (${preview.y_title}) · disponible en gráfica completa`
              : "Serie interactiva disponible en gráfica completa"}
          </span>
        </div>
      </div>
    </div>
  );
}
