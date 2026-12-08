import type { ViewPreviewItem } from "../types/catalog";

const OWID_SERIES_COLORS = ["#004ac6", "#b13507", "#2c8465"];

export function formatCompactEs(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/**
 * Renders pre-processed real chart data compiled at build time into `view_previews.json`
 * as razor-sharp OWID paper-print SVG (0 KB WASM/Vega overhead on Inicio, Buscador, and ConceptDetail).
 */
export function PreprocessedPaperChart({
  preview,
  compact = false,
}: {
  preview?: ViewPreviewItem;
  compact?: boolean;
}) {
  if (
    preview &&
    preview.status === "ready" &&
    (preview.chart_kind === "hbar" || preview.chart_kind === "bar") &&
    preview.bars.length > 0
  ) {
    const topBars = preview.bars.slice(0, compact ? 4 : 9);
    const maxVal = Math.max(...topBars.map((b) => b.value), 1);
    return (
      <div
        className={`bg-[#fbfaf6] border-y border-[var(--dm-border-subtle)] ${
          compact ? "px-3 py-2 space-y-1" : "px-4 py-3 space-y-1.5"
        }`}
      >
        {topBars.map((bar, i) => {
          const pct = Math.max(4, Math.round((bar.value / maxVal) * 100));
          return (
            <div
              key={bar.label}
              className="grid grid-cols-[84px_1fr_44px] items-center gap-2 text-[10.5px]"
            >
              <span className="truncate text-right text-[var(--dm-text-muted)] font-medium">
                {bar.label}
              </span>
              <div className="h-2.5 bg-[#ece9df] rounded-[1px] overflow-hidden">
                <div
                  className="h-full rounded-[1px]"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: i === 0 ? "#002147" : i === 1 ? "#004ac6" : "#4c6a9c",
                  }}
                />
              </div>
              <span className="tabular-nums text-[var(--dm-text)] font-bold text-right">
                {formatCompactEs(bar.value)}
              </span>
            </div>
          );
        })}
        {preview.unit && !compact && (
          <div className="pt-1 text-[10px] text-[var(--dm-text-subtle)] text-right">
            {preview.unit} · preprocesado en compilación
          </div>
        )}
      </div>
    );
  }

  if (
    preview &&
    preview.status === "ready" &&
    preview.chart_kind === "line" &&
    preview.series.length > 0
  ) {
    const nonEmptySeries = preview.series.filter((s) => s.points.length > 0);
    const allPts = nonEmptySeries.flatMap((s) => s.points);
    if (allPts.length > 0) {
      const ys = allPts.map((p) => p.y);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const spanY = maxY - minY || 1;
      const w = 240;
      const h = compact ? 58 : 82;
      const padL = 34;
      const padR = 8;
      const padT = 8;
      const padB = 16;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;

      // Shared sorted x-domain across all series so multi-series x coordinates stay aligned
      const xDomain = Array.from(new Set(allPts.map((p) => p.x))).sort((a, b) =>
        a.localeCompare(b)
      );
      const xIndex = new Map(xDomain.map((xVal, idx) => [xVal, idx]));
      const xDenom = Math.max(xDomain.length - 1, 1);

      const firstX = (xDomain[0] || "").slice(0, 10);
      const lastX = (xDomain[xDomain.length - 1] || "").slice(0, 10);

      return (
        <div
          className={`bg-[#fbfaf6] border-y border-[var(--dm-border-subtle)] ${
            compact ? "px-3 py-2 space-y-1" : "px-4 py-3 space-y-1.5"
          }`}
        >
          <svg
            viewBox={`0 0 ${w} ${h}`}
            className={`w-full ${compact ? "h-14" : "h-20"} overflow-visible`}
            aria-hidden="true"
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

            <text x={padL - 4} y={padT + 3} textAnchor="end" fontSize="8" fill="#6b7280">
              {formatCompactEs(maxY)}
            </text>
            <text x={padL - 4} y={padT + plotH} textAnchor="end" fontSize="8" fill="#6b7280">
              {formatCompactEs(minY)}
            </text>

            {nonEmptySeries.map((s, sIdx) => {
              const color = OWID_SERIES_COLORS[sIdx % OWID_SERIES_COLORS.length];
              const coords = s.points.map((p) => {
                const pos = xIndex.get(p.x) ?? 0;
                const x = padL + (xDomain.length > 1 ? (pos / xDenom) * plotW : plotW / 2);
                const y = padT + plotH - ((p.y - minY) / spanY) * plotH;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              });
              const endCoord = coords[coords.length - 1]?.split(",");
              return (
                <g key={s.name}>
                  <polyline fill="none" stroke={color} strokeWidth="1.8" points={coords.join(" ")} />
                  {endCoord && <circle cx={endCoord[0]} cy={endCoord[1]} r="2.5" fill={color} />}
                </g>
              );
            })}

            <text x={padL} y={h - 2} textAnchor="start" fontSize="7.5" fill="#6b7280">
              {firstX}
            </text>
            <text x={w - padR} y={h - 2} textAnchor="end" fontSize="7.5" fill="#6b7280">
              {lastX}
            </text>
          </svg>
          {!compact && (
            <div className="flex items-center justify-between text-[10px] text-[var(--dm-text-subtle)]">
              <div className="flex items-center gap-2 truncate">
                {nonEmptySeries.slice(0, 2).map((s, idx) => (
                  <span key={s.name} className="inline-flex items-center gap-1 truncate">
                    <span
                      className="inline-block w-2 h-0.5"
                      style={{ backgroundColor: OWID_SERIES_COLORS[idx % OWID_SERIES_COLORS.length] }}
                    />
                    {s.name}
                  </span>
                ))}
              </div>
              <span className="shrink-0">{preview.unit || "Serie real"}</span>
            </div>
          )}
        </div>
      );
    }
  }

  return (
    <div
      className={`bg-[#fbfaf6] border-y border-[var(--dm-border-subtle)] ${
        compact ? "px-3 py-2.5" : "px-4 py-4"
      }`}
    >
      <div className="h-12 border-b border-[#c8c4b8] flex flex-col justify-between relative">
        <div className="border-t border-dashed border-[#ddd9ce]" />
        <div className="border-t border-dashed border-[#ddd9ce]" />
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="px-2.5 py-1 bg-white/95 border border-[var(--dm-border)] rounded-[2px] text-[10.5px] text-[var(--dm-text-muted)]">
            {preview?.y_title
              ? `Serie L0 en vivo (${preview.y_title}) · abrir en Explorador`
              : "Consulta L0 en vivo · abrir en Explorador"}
          </span>
        </div>
      </div>
    </div>
  );
}
