import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import type { UsageMetricsData } from "../types/catalog";

interface Props {
  usage: UsageMetricsData | null | undefined;
  showChart?: boolean;
  compact?: boolean;
  asDiv?: boolean;
  hideLink?: boolean;
}

export function EcosystemUsageStrip({
  usage,
  showChart = false,
  compact = false,
  asDiv = false,
  hideLink = false,
}: Props) {
  if (!usage || !usage.summary) return null;
  const s = usage.summary;
  const series = (usage.daily_series || []).filter(
    (p) => p.pypi_downloads > 0 || p.github_views > 0 || p.github_clones > 0
  );

  const maxPypi = Math.max(1, ...series.map((p) => p.pypi_downloads));

  const kpis = [
    {
      label: "Descargas PyPI",
      value: s.pypi_downloads_total.toLocaleString("es-BO"),
      sub: "Librería Python",
    },
    {
      label: "Actores únicos",
      value: s.unique_external_actors.toLocaleString("es-BO"),
      sub: "Deduplicados sin bots",
    },
    {
      label: "Repositorios medidos",
      value: s.repos_tracked.toLocaleString("es-BO"),
      sub: `${s.stars_sum.toLocaleString("es-BO")} estrellas · ${s.forks_sum.toLocaleString("es-BO")} forks`,
    },
    {
      label: "Zenodo (DOI)",
      value: s.zenodo_downloads_total.toLocaleString("es-BO"),
      sub: `${s.zenodo_views_total.toLocaleString("es-BO")} vistas registradas`,
    },
  ];

  const Wrapper = asDiv ? "div" : "section";

  return (
    <Wrapper
      aria-labelledby="ecosystem-usage-heading"
      className={compact ? "space-y-3" : "space-y-4"}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3 pb-2 border-b border-[var(--dm-border)]">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2
            id="ecosystem-usage-heading"
            className="text-lg sm:text-xl font-semibold text-[var(--dm-text)]"
          >
            Adopción y uso del ecosistema
          </h2>
          {usage.snapshot_date && (
            <span className="text-xs text-[var(--dm-text-muted)] tabular-nums">
              Corte {usage.snapshot_date}
            </span>
          )}
        </div>
        {!hideLink && (
          <Link
            to="/paquetes/datos-bo-stats"
            className="text-xs font-medium text-[var(--dm-primary)] hover:underline inline-flex items-center gap-1"
          >
            Ver tablero de estadísticas <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>

      <dl className="editorial-sheet grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--dm-border)]">
        {kpis.map((item) => (
          <div key={item.label} className="px-5 py-4 space-y-1">
            <dt className="text-xs text-[var(--dm-text-muted)]">{item.label}</dt>
            <dd className="text-2xl font-semibold text-[var(--dm-primary)] tabular-nums m-0">
              {item.value}
            </dd>
            <dd className="text-[11px] text-[var(--dm-text-subtle)] tabular-nums m-0">{item.sub}</dd>
          </div>
        ))}
      </dl>

      {showChart && series.length >= 2 && (
        <div className="editorial-sheet p-5 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--dm-text)]">
                Evolución diaria de descargas de la librería Python (PyPI)
              </h3>
              <p className="text-xs text-[var(--dm-text-muted)]">
                Serie precalculada desde el paquete de estadísticas de adopción sin bots ni espejos.
              </p>
            </div>
            <span className="text-xs text-[var(--dm-text-subtle)] tabular-nums">
              {series[0].date} — {series[series.length - 1].date}
            </span>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox="0 0 720 170"
              role="img"
              aria-label="Evolución diaria de descargas en PyPI"
              className="w-full h-[170px] block"
            >
              {[0.25, 0.5, 0.75, 1].map((frac) => {
                const y = 140 - frac * 115;
                const val = Math.round(maxPypi * frac);
                return (
                  <g key={frac}>
                    <line
                      x1={40}
                      x2={705}
                      y1={y}
                      y2={y}
                      stroke="#edf0f2"
                      strokeWidth={1}
                    />
                    <text
                      x={34}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="10"
                      fill="#616e7c"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {series.map((pt, idx) => {
                const slot = (705 - 45) / Math.max(1, series.length);
                const barW = Math.max(6, Math.min(22, slot * 0.68));
                const x = 45 + idx * slot + (slot - barW) / 2;
                const h = Math.max(2, (pt.pypi_downloads / maxPypi) * 115);
                const y = 140 - h;
                return (
                  <g key={pt.date}>
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={2}
                      fill="#1a568e"
                    >
                      <title>{`${pt.date}: ${pt.pypi_downloads} descargas PyPI`}</title>
                    </rect>
                    {(idx === 0 || idx === series.length - 1 || idx === Math.floor(series.length / 2)) && (
                      <text
                        x={x + barW / 2}
                        y={158}
                        textAnchor="middle"
                        fontSize="10"
                        fill="#616e7c"
                      >
                        {pt.date.slice(5)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </Wrapper>
  );
}
