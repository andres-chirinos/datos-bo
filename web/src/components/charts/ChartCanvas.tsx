import { useMemo, useState } from "react";
import { scrubLayer1TextEs } from "../../lib/humanLabels";
import { OWID_SERIES_PALETTE } from "../../lib/chartExport";
import {
  computeSafeCrossSectionalPctMap,
  computeSafeRelativeChangePct,
  formatChartColumnLabelEs,
  formatChartNumberEs,
  formatSharePctEs,
  formatSignedPctEs,
  type DisambiguatedChartRow,
  type ChartValueMode,
} from "../../lib/chartUrlState";
import type {
  FullPrecomputedViewPayload,
  ViewPreviewItem,
} from "../../types/catalog";
import { ChartGalleryPreview } from "./ChartGalleryPreview";

export interface ChartCanvasProps {
  payload: FullPrecomputedViewPayload | null;
  preview?: ViewPreviewItem | null;
  title: string;
  filteredRows: ReadonlyArray<DisambiguatedChartRow>;
  timeSliceDomain: ReadonlyArray<string>;
  activeMetric: string;
  mode: ChartValueMode;
  onSwitchToMap?: () => void;
}

function computeNiceYAxis(
  rawMin: number,
  rawMax: number,
  targetTicks = 5
): { min: number; max: number; ticks: number[] } {
  const safeMin = Number.isFinite(rawMin) ? rawMin : 0;
  const safeMax = Number.isFinite(rawMax) && rawMax > safeMin ? rawMax : safeMin + 1;
  const roughStep = (safeMax - safeMin) / Math.max(2, targetTicks - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-12, roughStep))));
  const norm = roughStep / mag;
  const niceNorm = norm <= 1.2 ? 1 : norm <= 2.4 ? 2 : norm <= 3.5 ? 2.5 : norm <= 6 ? 5 : 10;
  const step = niceNorm * mag;
  const niceMin = Math.floor(safeMin / step) * step;
  const niceMax = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step * 0.001; v += step) {
    ticks.push(Math.abs(v) < step * 1e-6 ? 0 : Number(v.toPrecision(10)));
    if (ticks.length > 8) break;
  }
  return { min: niceMin, max: Math.max(niceMax, niceMin + step), ticks };
}

function formatChartTimeTickEs(raw: string, domain: ReadonlyArray<string>): string {
  const s = (raw || "").trim();
  const m = s.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
  if (!m) return s;
  const firstYear = Number((domain[0] || "").slice(0, 4));
  const lastYear = Number((domain[domain.length - 1] || "").slice(0, 4));
  if (Number.isFinite(firstYear) && Number.isFinite(lastYear) && lastYear - firstYear >= 4) {
    return m[1];
  }
  return `${m[1]}-${m[2]}`;
}

function buildDonutArc(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startAngle: number,
  endAngle: number
): string {
  const clampedEnd =
    endAngle - startAngle >= Math.PI * 2 - 1e-4
      ? startAngle + Math.PI * 2 - 1e-3
      : endAngle;
  const largeArc = clampedEnd - startAngle > Math.PI ? 1 : 0;

  const x1 = cx + rOuter * Math.cos(startAngle);
  const y1 = cy + rOuter * Math.sin(startAngle);
  const x2 = cx + rOuter * Math.cos(clampedEnd);
  const y2 = cy + rOuter * Math.sin(clampedEnd);
  const x3 = cx + rInner * Math.cos(clampedEnd);
  const y3 = cy + rInner * Math.sin(clampedEnd);
  const x4 = cx + rInner * Math.cos(startAngle);
  const y4 = cy + rInner * Math.sin(startAngle);

  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export function ChartCanvas({
  payload,
  preview,
  title,
  filteredRows,
  timeSliceDomain,
  activeMetric,
  mode,
  onSwitchToMap,
}: ChartCanvasProps) {
  const [hoverTimeIdx, setHoverTimeIdx] = useState<number | null>(null);
  const [hoverItemIdx, setHoverItemIdx] = useState<number | null>(null);
  const [showAllBars, setShowAllBars] = useState(false);

  const cleanTitle = scrubLayer1TextEs(payload?.title || title) || "Gráfica precalculada";

  const metricCol = useMemo(
    () => payload?.columns.find((c) => c.name === activeMetric) ?? null,
    [activeMetric, payload?.columns]
  );
  const metricLabel = useMemo(
    () =>
      metricCol
        ? formatChartColumnLabelEs(metricCol)
        : scrubLayer1TextEs(payload?.unit || activeMetric) || "Valor",
    [activeMetric, metricCol, payload?.unit]
  );
  const cleanUnit = scrubLayer1TextEs(payload?.unit || "");

  if (!payload) {
    return <ChartGalleryPreview preview={preview} title={cleanTitle} />;
  }

  const kind = payload.chart_kind;

  // --- 1. Longitudinal Line & Area Charts (`time_field != null`) ---
  if ((kind === "line" || kind === "area") && payload.time_field) {
    const timeIndexMap = new Map<string, number>();
    timeSliceDomain.forEach((t, idx) => timeIndexMap.set(t, idx));

    const seriesBuckets = new Map<
      string,
      Array<{ tIdx: number; tRaw: string; rawVal: number }>
    >();

    for (const d of filteredRows) {
      if (!d.timeValue) continue;
      const tIdx = timeIndexMap.get(d.timeValue);
      if (tIdx === undefined) continue;
      const num = Number(d.row[activeMetric]);
      if (!Number.isFinite(num)) continue;
      const seriesName = payload.entity_field ? d.entityLabel : metricLabel;
      const arr = seriesBuckets.get(seriesName) ?? [];
      arr.push({ tIdx, tRaw: d.timeValue, rawVal: num });
      seriesBuckets.set(seriesName, arr);
    }

    const plottedSeries: Array<{
      name: string;
      color: string;
      baselineVal: number;
      pts: Array<{ tIdx: number; tRaw: string; yVal: number; rawVal: number }>;
      byTimeIdx: Map<number, { yVal: number; rawVal: number }>;
    }> = [];
    const zeroBaselineNames: string[] = [];

    let colorCounter = 0;
    for (const [name, pts] of seriesBuckets.entries()) {
      pts.sort((a, b) => a.tIdx - b.tIdx);
      if (pts.length === 0) continue;
      const color = OWID_SERIES_PALETTE[colorCounter % OWID_SERIES_PALETTE.length];
      colorCounter += 1;
      const baseVal = pts[0].rawVal;

      if (mode === "relative") {
        if (Math.abs(baseVal) < 1e-12) {
          zeroBaselineNames.push(name);
          continue;
        }
        const relPts: Array<{
          tIdx: number;
          tRaw: string;
          yVal: number;
          rawVal: number;
        }> = [];
        const byTimeIdx = new Map<number, { yVal: number; rawVal: number }>();
        for (const p of pts) {
          const pct = computeSafeRelativeChangePct(baseVal, p.rawVal);
          if (pct !== null) {
            relPts.push({ tIdx: p.tIdx, tRaw: p.tRaw, yVal: pct, rawVal: p.rawVal });
            byTimeIdx.set(p.tIdx, { yVal: pct, rawVal: p.rawVal });
          }
        }
        if (relPts.length > 0) {
          plottedSeries.push({
            name,
            color,
            baselineVal: baseVal,
            pts: relPts,
            byTimeIdx,
          });
        }
      } else {
        const byTimeIdx = new Map<number, { yVal: number; rawVal: number }>();
        const absPts = pts.map((p) => {
          byTimeIdx.set(p.tIdx, { yVal: p.rawVal, rawVal: p.rawVal });
          return { tIdx: p.tIdx, tRaw: p.tRaw, yVal: p.rawVal, rawVal: p.rawVal };
        });
        plottedSeries.push({
          name,
          color,
          baselineVal: baseVal,
          pts: absPts,
          byTimeIdx,
        });
      }
    }

    const allY = plottedSeries.flatMap((s) => s.pts.map((p) => p.yVal));
    const rawMinY = allY.length > 0 ? Math.min(0, ...allY) : 0;
    const rawMaxY = allY.length > 0 ? Math.max(0, ...allY) : 1;
    const niceY = computeNiceYAxis(rawMinY, rawMaxY, 5);
    const minY = niceY.min;
    const maxY = niceY.max;
    const ySpan = Math.max(1e-9, maxY - minY);

    const svgW = 820;
    const svgH = 380;
    const pLeft = 68;
    const pRight = plottedSeries.length > 1 ? 610 : 792;
    const pTop = 20;
    const pBottom = 334;
    const pW = pRight - pLeft;
    const pH = pBottom - pTop;
    const xDenom = Math.max(1, timeSliceDomain.length - 1);

    const toX = (tIdx: number): number =>
      timeSliceDomain.length <= 1
        ? pLeft + pW / 2
        : pLeft + (tIdx / xDenom) * pW;
    const toY = (v: number): number => pBottom - ((v - minY) / ySpan) * pH;

    const yTicks = niceY.ticks;
    const xTickIndices =
      timeSliceDomain.length > 0
        ? Array.from(
            new Set([
              0,
              Math.floor((timeSliceDomain.length - 1) * 0.25),
              Math.floor((timeSliceDomain.length - 1) * 0.5),
              Math.floor((timeSliceDomain.length - 1) * 0.75),
              timeSliceDomain.length - 1,
            ])
          )
        : [];

    const endLabels = plottedSeries.map((s) => {
      const last = s.pts[s.pts.length - 1];
      return {
        name: s.name,
        color: s.color,
        y: toY(last.yVal),
        valText:
          mode === "relative"
            ? formatSignedPctEs(last.yVal)
            : formatChartNumberEs(last.yVal, true),
      };
    });
    endLabels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < endLabels.length; i += 1) {
      if (endLabels[i].y - endLabels[i - 1].y < 16) {
        endLabels[i].y = endLabels[i - 1].y + 16;
      }
    }

    const activeHoverIdx =
      hoverTimeIdx !== null &&
      hoverTimeIdx >= 0 &&
      hoverTimeIdx < timeSliceDomain.length
        ? hoverTimeIdx
        : timeSliceDomain.length > 0
          ? timeSliceDomain.length - 1
          : null;

    return (
      <div className="space-y-2.5 min-w-0 max-w-full">
        <div className="bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] rounded-[4px] p-3 sm:p-4 min-w-0 max-w-full overflow-hidden">
          <div className="max-w-[920px] mx-auto">
          <svg
            role="img"
            aria-label={`${cleanTitle} (${metricLabel})`}
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-auto max-h-[420px] max-w-full block mx-auto select-none"
            onPointerMove={(e) => {
              if (timeSliceDomain.length <= 1) return;
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              const svgX = ((e.clientX - rect.left) / rect.width) * svgW;
              const ratio = Math.max(0, Math.min(1, (svgX - pLeft) / Math.max(1, pW)));
              const nearest = Math.round(ratio * (timeSliceDomain.length - 1));
              setHoverTimeIdx(nearest);
            }}
            onPointerLeave={() => setHoverTimeIdx(null)}
          >
            {yTicks.map((yv, idx) => {
              const gy = toY(yv);
              const isZero = Math.abs(yv) < ySpan * 0.005;
              const lbl =
                mode === "relative"
                  ? formatSignedPctEs(yv)
                  : formatChartNumberEs(yv, true);
              return (
                <g key={idx}>
                  <line
                    x1={pLeft}
                    y1={gy}
                    x2={pRight}
                    y2={gy}
                    stroke={isZero ? "var(--dm-border-strong)" : "var(--dm-border)"}
                    strokeWidth={isZero ? "1.3" : "1"}
                    strokeDasharray={isZero ? undefined : "3,3"}
                  />
                  <text
                    x={pLeft - 8}
                    y={gy + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="var(--dm-text-muted)"
                    fontFamily="Lato, sans-serif"
                    className="tabular-nums"
                  >
                    {lbl}
                  </text>
                </g>
              );
            })}

            {xTickIndices.map((ti, tPos) => {
              const tx = toX(ti);
              const anchor =
                tPos === 0 ? "start" : tPos === xTickIndices.length - 1 ? "end" : "middle";
              return (
                <g key={ti}>
                  <line
                    x1={tx}
                    y1={pBottom}
                    x2={tx}
                    y2={pBottom + 5}
                    stroke="var(--dm-border-strong)"
                    strokeWidth="1"
                  />
                  <text
                    x={tx}
                    y={pBottom + 20}
                    textAnchor={anchor}
                    fontSize="11"
                    fill="var(--dm-text-muted)"
                    fontFamily="Lato, sans-serif"
                    className="tabular-nums"
                  >
                    {formatChartTimeTickEs(timeSliceDomain[ti], timeSliceDomain)}
                  </text>
                </g>
              );
            })}

            {plottedSeries.map((s) => {
              const poly = s.pts
                .map((p) => `${toX(p.tIdx).toFixed(1)},${toY(p.yVal).toFixed(1)}`)
                .join(" ");

              const zeroY = toY(Math.max(minY, Math.min(maxY, 0)));
              const areaD =
                kind === "area" && plottedSeries.length === 1 && s.pts.length >= 2
                  ? [
                      `M ${toX(s.pts[0].tIdx).toFixed(1)} ${zeroY.toFixed(1)}`,
                      ...s.pts.map(
                        (p) => `L ${toX(p.tIdx).toFixed(1)} ${toY(p.yVal).toFixed(1)}`
                      ),
                      `L ${toX(s.pts[s.pts.length - 1].tIdx).toFixed(1)} ${zeroY.toFixed(1)} Z`,
                    ].join(" ")
                  : null;

              const lastPt = s.pts[s.pts.length - 1];

              return (
                <g key={s.name}>
                  {areaD && (
                    <path d={areaD} fill={s.color} fillOpacity="0.15" stroke="none" />
                  )}
                  <polyline
                    fill="none"
                    stroke={s.color}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={poly}
                  />
                  <circle
                    cx={toX(lastPt.tIdx)}
                    cy={toY(lastPt.yVal)}
                    r={3.2}
                    fill={s.color}
                  />
                </g>
              );
            })}

            {hoverTimeIdx !== null &&
              hoverTimeIdx >= 0 &&
              hoverTimeIdx < timeSliceDomain.length && (
                <line
                  x1={toX(hoverTimeIdx)}
                  y1={pTop}
                  x2={toX(hoverTimeIdx)}
                  y2={pBottom}
                  stroke="#1d4e6e"
                  strokeWidth="1"
                  strokeDasharray="3,2"
                />
              )}

            {plottedSeries.length > 1 &&
              endLabels.map((lbl) => {
                const cy = Math.max(pTop + 8, Math.min(pBottom + 4, lbl.y));
                return (
                  <text
                    key={lbl.name}
                    x={pRight + 10}
                    y={cy + 3.5}
                    fontSize="11.5"
                    fontWeight="700"
                    fill={lbl.color}
                    fontFamily="Lato, sans-serif"
                  >
                    {lbl.name} ({lbl.valText})
                  </text>
                );
              })}
          </svg>
          </div>
        </div>

        {/* Accessible hover/latest readout bar (`tabular-nums`) */}
        {activeHoverIdx !== null && timeSliceDomain[activeHoverIdx] && (
          <div className="px-3 py-2 rounded-[2px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] text-xs flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <span className="font-bold text-[var(--dm-primary)]">
              {hoverTimeIdx !== null ? "Corte seleccionado:" : "Último corte:"}{" "}
              {timeSliceDomain[activeHoverIdx]}
            </span>
            {plottedSeries.slice(0, 9).map((s) => {
              const hit =
                s.byTimeIdx.get(activeHoverIdx) ?? s.pts[s.pts.length - 1];
              if (!hit) return null;
              const formatted =
                mode === "relative"
                  ? formatSignedPctEs(hit.yVal)
                  : `${formatChartNumberEs(hit.rawVal)}${cleanUnit ? ` ${cleanUnit}` : ""}`;
              return (
                <span key={s.name} className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-[1px]"
                    style={{ backgroundColor: s.color }}
                    aria-hidden="true"
                  />
                  <span className="text-[var(--dm-text-muted)]">{s.name}:</span>
                  <strong className="text-[var(--dm-primary)]">{formatted}</strong>
                </span>
              );
            })}
          </div>
        )}

        {mode === "relative" && zeroBaselineNames.length > 0 && (
          <p className="text-[11px] text-[var(--dm-text-muted)] m-0">
            Nota: {zeroBaselineNames.join(", ")} registra valor base 0 al inicio del
            periodo seleccionado (variación porcentual mostrada como «—» para evitar
            divisiones indefinidas).
          </p>
        )}
      </div>
    );
  }

  // --- 2. Scatter Plot (`chart_kind === "scatter"`) ---
  if (kind === "scatter") {
    const xField = payload.value_fields[1] || payload.value_fields[0] || activeMetric;
    const yField = activeMetric || payload.value_fields[0];
    const sizeField = payload.value_fields[3] || payload.value_fields[2] || null;

    const xCol = payload.columns.find((c) => c.name === xField);
    const xLabel = xCol ? formatChartColumnLabelEs(xCol) : xField;

    const pts = filteredRows
      .map((d, idx) => {
        const xv = Number(d.row[xField]);
        const yv = Number(d.row[yField]);
        const sv = sizeField ? Number(d.row[sizeField]) : NaN;
        if (!Number.isFinite(xv) || !Number.isFinite(yv)) return null;
        return {
          key: `${d.entityKey}__${d.rowIndex}__${idx}`,
          label: d.entityLabel || `Registro ${idx + 1}`,
          x: xv,
          y: yv,
          size: Number.isFinite(sv) ? sv : null,
        };
      })
      .filter(
        (
          item
        ): item is {
          key: string;
          label: string;
          x: number;
          y: number;
          size: number | null;
        } => item !== null
      );

    const minX = pts.length > 0 ? Math.min(0, ...pts.map((p) => p.x)) : 0;
    const maxX = pts.length > 0 ? Math.max(1, ...pts.map((p) => p.x)) : 1;
    const minY = pts.length > 0 ? Math.min(0, ...pts.map((p) => p.y)) : 0;
    const maxY = pts.length > 0 ? Math.max(1, ...pts.map((p) => p.y)) : 1;
    const xSpan = Math.max(1e-9, maxX - minX);
    const ySpan = Math.max(1e-9, maxY - minY);
    const maxSize = Math.max(
      1,
      ...pts.map((p) => (p.size !== null && p.size > 0 ? p.size : 1))
    );

    const svgW = 820;
    const svgH = 420;
    const pLeft = 78;
    const pRight = 784;
    const pTop = 24;
    const pBottom = 368;

    const toX = (v: number): number =>
      pLeft + ((v - minX) / xSpan) * (pRight - pLeft);
    const toY = (v: number): number =>
      pBottom - ((v - minY) / ySpan) * (pBottom - pTop);

    const topKeys = new Set(
      [...pts]
        .sort((a, b) => b.y - a.y)
        .slice(0, 12)
        .map((p) => p.key)
    );
    const activePt =
      hoverItemIdx !== null && pts[hoverItemIdx] ? pts[hoverItemIdx] : pts[0] ?? null;

    return (
      <div className="space-y-2.5 min-w-0 max-w-full">
        <div className="bg-[#fbfaf6] border border-[var(--dm-border-subtle)] rounded-[2px] p-2 sm:p-3 min-w-0 max-w-full overflow-hidden">
          <svg
            role="img"
            aria-label={`${cleanTitle}: ${metricLabel} vs ${xLabel}`}
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-auto max-w-full block select-none"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
              const yv = minY + f * ySpan;
              const gy = toY(yv);
              return (
                <g key={f}>
                  <line
                    x1={pLeft}
                    y1={gy}
                    x2={pRight}
                    y2={gy}
                    stroke="#ddd9ce"
                    strokeWidth="1"
                    strokeDasharray="3,3"
                  />
                  <text
                    x={pLeft - 8}
                    y={gy + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="#505a64"
                    fontFamily="Lato, sans-serif"
                    className="tabular-nums"
                  >
                    {formatChartNumberEs(yv, true)}
                  </text>
                </g>
              );
            })}
            {[0, 0.5, 1].map((f) => {
              const xv = minX + f * xSpan;
              const gx = toX(xv);
              return (
                <text
                  key={f}
                  x={gx}
                  y={pBottom + 20}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#505a64"
                  fontFamily="Lato, sans-serif"
                  className="tabular-nums"
                >
                  {formatChartNumberEs(xv, true)}
                </text>
              );
            })}
            <text
              x={(pLeft + pRight) / 2}
              y={svgH - 8}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="700"
              fill="#1d4e6e"
              fontFamily="Lato, sans-serif"
            >
              {xLabel}
            </text>

            {pts.map((pt, idx) => {
              const cx = toX(pt.x);
              const cy = toY(pt.y);
              const radius =
                pt.size !== null && pt.size > 0
                  ? 4.5 + Math.sqrt(pt.size / maxSize) * 10
                  : 5.5;
              const isHighlighted = hoverItemIdx === idx;
              const showText = isHighlighted || topKeys.has(pt.key);
              return (
                <g
                  key={pt.key}
                  onPointerEnter={() => setHoverItemIdx(idx)}
                  onFocus={() => setHoverItemIdx(idx)}
                  tabIndex={0}
                  aria-label={`${pt.label}: ${formatChartNumberEs(pt.y)}`}
                  className="cursor-pointer focus:outline-none"
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill={isHighlighted ? "#b84a39" : "#1d4e6e"}
                    fillOpacity="0.76"
                    stroke="#1d4e6e"
                    strokeWidth={isHighlighted ? "1.8" : "1"}
                  />
                  {showText && (
                    <text
                      x={cx > pRight - 140 ? cx - radius - 4 : cx + radius + 4}
                      y={cy + 3.5}
                      textAnchor={cx > pRight - 140 ? "end" : "start"}
                      fontSize="11"
                      fontWeight="700"
                      fill="#1d4e6e"
                      fontFamily="Lato, sans-serif"
                    >
                      {pt.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {activePt && (
          <div className="px-3 py-2 rounded-[2px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] text-xs flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <strong className="text-[var(--dm-primary)]">{activePt.label}</strong>
            <span>
              {metricLabel}:{" "}
              <strong className="text-[var(--dm-primary)]">
                {formatChartNumberEs(activePt.y)}
              </strong>
            </span>
            <span>
              {xLabel}:{" "}
              <strong className="text-[var(--dm-primary)]">
                {formatChartNumberEs(activePt.x)}
              </strong>
            </span>
          </div>
        )}
      </div>
    );
  }

  // --- 3. Donut Composition Chart (`chart_kind === "donut"`) ---
  if (kind === "donut") {
    const slices = filteredRows
      .map((d, idx) => {
        const val = Number(d.row[activeMetric]);
        if (!Number.isFinite(val) || val <= 0) return null;
        return {
          key: `${d.entityKey}__${d.rowIndex}__${idx}`,
          label: d.entityLabel || `Categoría ${idx + 1}`,
          value: val,
        };
      })
      .filter(
        (s): s is { key: string; label: string; value: number } => s !== null
      );

    const total = Math.max(
      1e-9,
      slices.reduce((acc, s) => acc + s.value, 0)
    );
    let cursor = -Math.PI / 2;

    return (
      <div className="bg-[#fbfaf6] border border-[var(--dm-border-subtle)] rounded-[2px] p-3 sm:p-4 min-w-0 max-w-full overflow-hidden">
        <svg
          role="img"
          aria-label={`Composición: ${cleanTitle}`}
          viewBox="0 0 760 320"
          className="w-full h-auto max-w-full block select-none"
        >
          {slices.map((sl, idx) => {
            const angle = (sl.value / total) * Math.PI * 2;
            const d = buildDonutArc(168, 160, 122, 68, cursor, cursor + angle);
            cursor += angle;
            const color = OWID_SERIES_PALETTE[idx % OWID_SERIES_PALETTE.length];
            return (
              <path
                key={sl.key}
                d={d}
                fill={color}
                stroke="#ffffff"
                strokeWidth="2"
              />
            );
          })}
          <text
            x="168"
            y="154"
            textAnchor="middle"
            fontSize="11"
            fill="#505a64"
            fontFamily="Lato, sans-serif"
          >
            Total
          </text>
          <text
            x="168"
            y="174"
            textAnchor="middle"
            fontSize="15"
            fontWeight="700"
            fill="#1d4e6e"
            fontFamily="Lato, sans-serif"
            className="tabular-nums"
          >
            {formatChartNumberEs(total, true)}
          </text>

          {slices.map((sl, idx) => {
            const ry = 46 + idx * 42;
            const pct = (sl.value / total) * 100;
            const color = OWID_SERIES_PALETTE[idx % OWID_SERIES_PALETTE.length];
            return (
              <g key={`leg-${sl.key}`}>
                <rect x="336" y={ry - 11} width="13" height="13" rx="2" fill={color} />
                <text
                  x="358"
                  y={ry}
                  fontSize="13"
                  fontWeight="700"
                  fill="#1c242b"
                  fontFamily="Lato, sans-serif"
                >
                  {sl.label}
                </text>
                <text
                  x="732"
                  y={ry}
                  textAnchor="end"
                  fontSize="13"
                  fontWeight="700"
                  fill="#1d4e6e"
                  fontFamily="Lato, sans-serif"
                  className="tabular-nums"
                >
                  {formatChartNumberEs(sl.value)} ({formatSharePctEs(pct)})
                </text>
                <line
                  x1="336"
                  y1={ry + 12}
                  x2="732"
                  y2={ry + 12}
                  stroke="#eae7df"
                  strokeWidth="1"
                />
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  // --- 4. Horizontal Ranking Bars (`hbar`, `bar`, or `map` companion in Tab 0 `Gráfico`) ---
  const rawNums = filteredRows.map((d) => {
    const n = Number(d.row[activeMetric]);
    return Number.isFinite(n) ? n : null;
  });
  const relPctEntries = computeSafeCrossSectionalPctMap(rawNums);

  const rankedItems = filteredRows
    .map((d, idx) => {
      const rawVal = rawNums[idx];
      const relInfo = relPctEntries[idx];
      const val = mode === "relative" ? relInfo?.pct ?? null : rawVal;
      if (val === null || !Number.isFinite(val)) return null;
      return {
        key: `${d.entityKey}__${d.rowIndex}`,
        label: d.entityLabel || `Registro ${idx + 1}`,
        val,
        rawVal: rawVal ?? 0,
        relKind: relInfo?.kind ?? "share",
      };
    })
    .filter(
      (
        item
      ): item is {
        key: string;
        label: string;
        val: number;
        rawVal: number;
        relKind: "share" | "deviation";
      } => item !== null
    )
    .sort((a, b) => b.val - a.val);

  const initialCap = 50;
  const displayedItems = showAllBars
    ? rankedItems
    : rankedItems.slice(0, initialCap);

  const maxAbs = Math.max(1e-9, ...displayedItems.map((it) => Math.abs(it.val)));
  const hasVeryLongLabels = displayedItems.some((it) => it.label.length > 34);
  const rowStep = hasVeryLongLabels ? 30 : 24;
  const svgW = 820;
  const svgH = Math.max(140, displayedItems.length * rowStep + 28);
  const barLeft = hasVeryLongLabels ? 290 : 230;
  const barMaxW = svgW - barLeft - 118;

  return (
    <div className="space-y-2.5 min-w-0 max-w-full">
      {kind === "map" && onSwitchToMap && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[2px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] text-xs">
          <span className="text-[var(--dm-text-muted)]">
            Comparación territorial ordenada por <strong>{metricLabel}</strong>.
          </span>
          <button
            type="button"
            onClick={onSwitchToMap}
            className="font-bold text-[var(--dm-interactive)] hover:underline cursor-pointer"
          >
            Abrir cartografía coroplética en Mapa →
          </button>
        </div>
      )}

      <div className="bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] rounded-[4px] p-3 sm:p-4 min-w-0 max-w-full overflow-x-auto max-h-[520px] overflow-y-auto">
        <div className="max-w-[920px] mx-auto">
        <svg
          role="img"
          aria-label={`${cleanTitle} (${metricLabel})`}
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto max-w-full block mx-auto select-none"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const gx = barLeft + f * Math.max(80, barMaxW);
            return (
              <line
                key={f}
                x1={gx}
                y1={8}
                x2={gx}
                y2={svgH - 12}
                stroke={f === 0 ? "var(--dm-border-strong)" : "var(--dm-border)"}
                strokeWidth="1"
                strokeDasharray={f === 0 ? undefined : "3,3"}
              />
            );
          })}
          {displayedItems.map((item, idx) => {
            const ry = 14 + idx * rowStep;
            const bw = Math.max(3, (Math.abs(item.val) / maxAbs) * Math.max(80, barMaxW));
            const barH = Math.max(12, rowStep - 8);
            const barColor = item.val < 0 ? "var(--dm-accent)" : "var(--dm-primary)";
            const formatted =
              mode === "relative"
                ? item.relKind === "deviation"
                  ? formatSignedPctEs(item.val)
                  : formatSharePctEs(item.val)
                : formatChartNumberEs(item.val);

            return (
              <g key={item.key}>
                <text
                  x={barLeft - 10}
                  y={ry + barH * 0.76}
                  textAnchor="end"
                  fontSize="11.5"
                  fill="var(--dm-text)"
                  fontFamily="Lato, sans-serif"
                >
                  {item.label}
                </text>
                <rect
                  x={barLeft}
                  y={ry}
                  width={bw}
                  height={barH}
                  rx={3}
                  fill={barColor}
                />
                <text
                  x={barLeft + bw + 8}
                  y={ry + barH * 0.76}
                  fontSize="11.5"
                  fontWeight="700"
                  fill="var(--dm-primary)"
                  fontFamily="Lato, sans-serif"
                  className="tabular-nums"
                >
                  {formatted}
                </text>
              </g>
            );
          })}
        </svg>
        </div>
      </div>

      {rankedItems.length > initialCap && (
        <div className="flex items-center justify-between gap-2 text-xs text-[var(--dm-text-muted)] tabular-nums">
          <span>
            Mostrando {displayedItems.length} de {rankedItems.length} entidades en la
            vista gráfica.
          </span>
          <button
            type="button"
            onClick={() => setShowAllBars((prev) => !prev)}
            className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] font-bold text-[var(--dm-primary)] cursor-pointer"
          >
            {showAllBars
              ? `Mostrar principales ${initialCap}`
              : `Mostrar las ${rankedItems.length} entidades`}
          </button>
        </div>
      )}
    </div>
  );
}
