import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowRight,
  Download,
  ExternalLink,
  FolderOpen,
  GitBranch,
  Search,
} from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import {
  describePeriodicityEs,
  describeTerritorialCoverageEs,
  describeTlpEs,
  describeTrustTierEs,
  scrubLayer1TextEs,
} from "../lib/humanLabels";
import {
  prepareArticleMarkdown,
  type ArticleLinkRewriteContext,
} from "../lib/markdownArticle";
import {
  buildBundlePath,
  buildCanonicalNodePath,
  safeDecodeURIComponent,
} from "../lib/routing";
import { foldSpanish } from "../lib/searchEngine";
import { buildBundleQualityVolumeLineEs } from "../lib/volumeQuality";
import type {
  CatalogNodeRow,
  UsageMetricsData,
  UsageMetricsRepoRow,
  ViewPreviewItem,
} from "../types/catalog";
import { CitationDrawer } from "../components/CitationDrawer";
import {
  DashboardCard,
  cleanGitHubRepoUrl,
  dashboardDedupKey,
  mergeEnvironmentDashboards,
  normalizeDashboardUrl,
} from "../components/DashboardCard";
import { EcosystemUsageStrip } from "../components/EcosystemUsageStrip";
import {
  PreprocessedPaperChart,
  describeChartKindEs,
} from "../components/PreprocessedPaperChart";
import { resolveOrderedBundleRoleGroups } from "../components/concept/BundleContextSidebar";
import { ConceptArticleBody } from "../components/concept/ConceptArticleBody";

type StatsRangeKey = "7d" | "30d" | "90d" | "all";
type StatsSeriesKey =
  | "pypi_downloads"
  | "github_views"
  | "github_clones"
  | "zenodo_downloads";
type RepoSortKey =
  | "repo_id"
  | "role_label"
  | "stars"
  | "forks"
  | "release_downloads"
  | "views_14d"
  | "pushed_date"
  | "language";

const STATS_SERIES_META: Record<
  StatsSeriesKey,
  { label: string; color: string; unit: string }
> = {
  pypi_downloads: {
    label: "Descargas PyPI",
    color: "#1a4d7a",
    unit: "descargas",
  },
  github_views: {
    label: "Vistas GitHub",
    color: "#007934",
    unit: "vistas",
  },
  github_clones: {
    label: "Clones GitHub",
    color: "#b45309",
    unit: "clones",
  },
  zenodo_downloads: {
    label: "Zenodo DOI",
    color: "#7c3aed",
    unit: "descargas",
  },
};

const STATS_COLLATOR = new Intl.Collator("es", {
  numeric: true,
  sensitivity: "base",
});

function formatStatsBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function StatsEcosystemBlocks({ usage }: { usage: UsageMetricsData }) {
  const [range, setRange] = useState<StatsRangeKey>("all");
  const [seriesKey, setSeriesKey] = useState<StatsSeriesKey>("pypi_downloads");
  const [repoSearch, setRepoSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [sortKey, setSortKey] = useState<RepoSortKey>("stars");
  const [sortDir, setSortDir] = useState<"ascending" | "descending">("descending");
  const svgRef = useRef<SVGSVGElement | null>(null);

  const filteredSeries = useMemo(() => {
    const all = usage.daily_series || [];
    if (range === "all" || all.length === 0) return all;
    const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
    const latestTs = Date.parse(`${all[all.length - 1].date}T00:00:00Z`);
    if (Number.isNaN(latestTs)) return all.slice(-days);
    const cutoff = latestTs - (days - 1) * 86_400_000;
    const sliced = all.filter((pt) => Date.parse(`${pt.date}T00:00:00Z`) >= cutoff);
    return sliced.length > 0 ? sliced : all.slice(-days);
  }, [range, usage.daily_series]);

  const activeMeta = STATS_SERIES_META[seriesKey];
  const seriesValues = filteredSeries.map((pt) => Number(pt[seriesKey] ?? 0));
  const maxVal = Math.max(1, ...seriesValues);
  const totalInRange = seriesValues.reduce((acc, v) => acc + v, 0);

  const handleExportCsv = () => {
    const header =
      "date,pypi_downloads,github_views,github_clones,zenodo_downloads,zenodo_views";
    const rows = filteredSeries.map(
      (p) =>
        `${p.date},${p.pypi_downloads},${p.github_views},${p.github_clones},${p.zenodo_downloads ?? 0},${p.zenodo_views ?? 0}`
    );
    triggerFileDownload(
      new Blob([[header, ...rows].join("\n") + "\n"], {
        type: "text/csv;charset=utf-8",
      }),
      `datos-bo-stats-evolucion-${range}.csv`
    );
  };

  const buildSvgString = (): string => {
    const el = svgRef.current;
    if (!el) return "";
    const clone = el.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", "820");
    clone.setAttribute("height", "240");
    const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bg.setAttribute("width", "820");
    bg.setAttribute("height", "240");
    bg.setAttribute("fill", "#ffffff");
    clone.insertBefore(bg, clone.firstChild);
    return new XMLSerializer().serializeToString(clone);
  };

  const handleExportSvg = () => {
    const text = buildSvgString();
    if (!text) return;
    triggerFileDownload(
      new Blob([text], { type: "image/svg+xml;charset=utf-8" }),
      `datos-bo-stats-${seriesKey}-${range}.svg`
    );
  };

  const handleExportPng = () => {
    const text = buildSvgString();
    if (!text) return;
    const img = new Image();
    const blob = new Blob([text], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 1640;
      canvas.height = 480;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.scale(2, 2);
        ctx.drawImage(img, 0, 0, 820, 240);
        canvas.toBlob((png) => {
          if (png) {
            triggerFileDownload(png, `datos-bo-stats-${seriesKey}-${range}.png`);
          }
        }, "image/png");
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const repos = usage.repos || [];
  const sortedFilteredRepos = useMemo(() => {
    const q = foldSpanish(repoSearch.trim());
    const filtered = repos.filter((r) => {
      const roleOk =
        roleFilter === "all" ||
        (roleFilter === "core"
          ? r.ecosystem_role.startsWith("core_")
          : r.ecosystem_role === roleFilter);
      if (!roleOk) return false;
      if (!q) return true;
      return foldSpanish(
        `${r.repo_id} ${r.owner} ${r.role_label} ${r.language} ${r.bundle_ids || ""}`
      ).includes(q);
    });

    const factor = sortDir === "ascending" ? 1 : -1;
    return [...filtered].sort((a: UsageMetricsRepoRow, b: UsageMetricsRepoRow) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === "number" && typeof bv === "number") {
        return factor * (av - bv);
      }
      return factor * STATS_COLLATOR.compare(String(av ?? ""), String(bv ?? ""));
    });
  }, [repoSearch, repos, roleFilter, sortDir, sortKey]);

  const toggleSort = (col: RepoSortKey) => {
    if (sortKey === col) {
      setSortDir((d) => (d === "ascending" ? "descending" : "ascending"));
    } else {
      setSortKey(col);
      setSortDir(
        col === "stars" || col === "forks" || col === "release_downloads" || col === "views_14d"
          ? "descending"
          : "ascending"
      );
    }
  };

  const s = usage.summary;
  const h = usage.health;

  return (
    <div className="space-y-5">
      <EcosystemUsageStrip usage={usage} hideLink />

      {/* Block 1: Evolución temporal with range selector & inline CSV/PNG/SVG export */}
      <section className="editorial-sheet p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--dm-border-subtle)]">
          <div>
            <div className="editorial-kicker">Evolución temporal</div>
            <h2 className="text-base font-semibold text-[var(--dm-text)] m-0">
              Descargas PyPI, tráfico GitHub y citas Zenodo DOI
            </h2>
            <p className="text-xs text-[var(--dm-text-muted)] mt-0.5 mb-0">
              Serie diaria sin espejos ni bots. Descarga los datos o la gráfica directamente.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Rango temporal"
              className="inline-flex rounded-[4px] border border-[var(--dm-border)] overflow-hidden bg-[var(--dm-surface-low)] text-xs"
            >
              {(
                [
                  ["7d", "7d"],
                  ["30d", "30d"],
                  ["90d", "90d"],
                  ["all", "Todo"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={range === key}
                  onClick={() => setRange(key)}
                  className={`px-2.5 py-1 font-semibold cursor-pointer border-r last:border-r-0 border-[var(--dm-border)] ${
                    range === key
                      ? "bg-[var(--dm-primary)] text-white"
                      : "text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Exportar gráfica y datos"
              className="inline-flex rounded-[4px] border border-[var(--dm-border)] overflow-hidden bg-white text-xs"
            >
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-2.5 py-1 font-semibold text-[var(--dm-text)] hover:text-[var(--dm-primary)] hover:bg-[var(--dm-surface-low)] border-r border-[var(--dm-border)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" aria-hidden="true" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportPng}
                className="px-2.5 py-1 font-semibold text-[var(--dm-text)] hover:text-[var(--dm-primary)] hover:bg-[var(--dm-surface-low)] border-r border-[var(--dm-border)] cursor-pointer"
              >
                PNG
              </button>
              <button
                type="button"
                onClick={handleExportSvg}
                className="px-2.5 py-1 font-semibold text-[var(--dm-text)] hover:text-[var(--dm-primary)] hover:bg-[var(--dm-surface-low)] cursor-pointer"
              >
                SVG
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Serie de métricas">
          {(Object.keys(STATS_SERIES_META) as StatsSeriesKey[]).map((key) => {
            const meta = STATS_SERIES_META[key];
            const active = seriesKey === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setSeriesKey(key)}
                className={`px-3 py-1 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? "border-[var(--dm-primary)] bg-[var(--dm-interactive-soft)] text-[var(--dm-primary)]"
                    : "border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-[var(--dm-text-muted)] hover:border-[var(--dm-primary)]"
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-[2px] inline-block"
                  style={{ backgroundColor: meta.color }}
                  aria-hidden="true"
                />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>

        <div className="w-full overflow-x-auto rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] p-2">
          <svg
            ref={svgRef}
            viewBox="0 0 820 240"
            role="img"
            aria-label={`Evolución temporal: ${activeMeta.label}`}
            className="w-full min-w-[520px] h-auto block"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = 200 - frac * 175;
              const val = Math.round(maxVal * frac);
              return (
                <g key={frac}>
                  <line
                    x1={48}
                    x2={800}
                    y1={y}
                    y2={y}
                    stroke="#d8e0e8"
                    strokeWidth={1}
                    strokeDasharray={frac === 0 ? undefined : "3 3"}
                  />
                  <text
                    x={42}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10.5"
                    fill="#526071"
                  >
                    {val.toLocaleString("es-BO")}
                  </text>
                </g>
              );
            })}

            {filteredSeries.map((pt, idx) => {
              const val = Number(pt[seriesKey] ?? 0);
              const slot = (800 - 54) / Math.max(1, filteredSeries.length);
              const barW = Math.max(6, Math.min(26, slot * 0.65));
              const x = 54 + idx * slot + (slot - barW) / 2;
              const barH = val > 0 ? Math.max(3, (val / maxVal) * 175) : 1.5;
              const y = 200 - barH;
              const step = Math.max(1, Math.ceil(filteredSeries.length / 8));
              return (
                <g key={pt.date}>
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={2}
                    fill={activeMeta.color}
                    fillOpacity={val > 0 ? 0.9 : 0.25}
                  >
                    <title>{`${pt.date}: ${val.toLocaleString("es-BO")} ${activeMeta.unit}`}</title>
                  </rect>
                  {(idx === 0 || idx === filteredSeries.length - 1 || idx % step === 0) && (
                    <text
                      x={x + barW / 2}
                      y={220}
                      textAnchor="middle"
                      fontSize="10.5"
                      fill="#526071"
                    >
                      {pt.date.slice(5)}
                    </text>
                  )}
                </g>
              );
            })}

            {totalInRange === 0 &&
              (seriesKey === "github_views" || seriesKey === "github_clones") && (
                <text
                  x={420}
                  y={112}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight={600}
                  fill="#526071"
                >
                  Tráfico GitHub en espera de token con permiso Administration: Read (0 en este corte)
                </text>
              )}
          </svg>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dm-text-subtle)] tabular-nums">
          <span>
            {seriesKey === "zenodo_downloads"
              ? `Acumulado Zenodo DOI (${s.zenodo_doi || "10.5281/zenodo.22986311"}): ${s.zenodo_downloads_total.toLocaleString("es-BO")} descargas · ${s.zenodo_views_total.toLocaleString("es-BO")} vistas`
              : `Total en ventana: ${totalInRange.toLocaleString("es-BO")} ${activeMeta.unit}`}
          </span>
          <span>{filteredSeries.length} cortes diarios</span>
        </div>
      </section>

      {/* Block 2: Ranking interactivo de repositorios */}
      {repos.length > 0 && (
        <section className="editorial-sheet p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--dm-border-subtle)]">
            <div>
              <div className="editorial-kicker">Ranking interactivo</div>
              <h2 className="text-base font-semibold text-[var(--dm-text)] m-0">
                Repositorios del ecosistema Datos Bolivia
              </h2>
            </div>
            <span className="text-xs text-[var(--dm-text-muted)] tabular-nums">
              {sortedFilteredRepos.length} de {repos.length} repositorios
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="relative flex-1 min-w-[220px] max-w-md">
              <Search
                className="w-3.5 h-3.5 text-[var(--dm-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={repoSearch}
                onChange={(e) => setRepoSearch(e.target.value)}
                placeholder="Buscar repositorio, propietario, lenguaje o rol..."
                aria-label="Buscar repositorio en el ranking"
                className="w-full pl-8 pr-3 py-1.5 rounded-[4px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs text-[var(--dm-text)]"
              />
            </label>

            <div
              role="group"
              aria-label="Filtrar repositorios por rol"
              className="inline-flex rounded-[4px] border border-[var(--dm-border)] overflow-hidden bg-[var(--dm-surface-low)] text-xs"
            >
              {(
                [
                  ["all", "Todos"],
                  ["core", "Núcleo"],
                  ["external_bundle", "Federados"],
                  ["local_bundle_upstream", "Fuentes locales"],
                ] as const
              ).map(([roleKey, label]) => (
                <button
                  key={roleKey}
                  type="button"
                  aria-pressed={roleFilter === roleKey}
                  onClick={() => setRoleFilter(roleKey)}
                  className={`px-2.5 py-1 font-semibold cursor-pointer border-r last:border-r-0 border-[var(--dm-border)] ${
                    roleFilter === roleKey
                      ? "bg-[var(--dm-primary)] text-white"
                      : "text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-label="Tabla ordenable de repositorios"
            className="overflow-x-auto max-h-96 overflow-y-auto rounded-[4px] border border-[var(--dm-border-subtle)]"
          >
            <table className="w-full min-w-[700px] text-xs border-collapse tabular-nums">
              <thead className="sticky top-0 bg-[var(--dm-surface-low)] z-10 border-b border-[var(--dm-border)]">
                <tr>
                  {(
                    [
                      ["repo_id", "Repositorio", false],
                      ["role_label", "Rol", false],
                      ["stars", "Estrellas", true],
                      ["forks", "Forks", true],
                      ["release_downloads", "Descargas", true],
                      ["views_14d", "Vistas 14d", true],
                      ["pushed_date", "Último push", false],
                      ["language", "Lenguaje", false],
                    ] as const
                  ).map(([col, label, isNum]) => (
                    <th
                      key={col}
                      scope="col"
                      aria-sort={sortKey === col ? sortDir : undefined}
                      className={`p-0 font-semibold text-[var(--dm-text)] ${isNum ? "text-right" : "text-left"}`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        className={`w-full px-3 py-2 inline-flex items-center gap-1 cursor-pointer hover:text-[var(--dm-primary)] ${
                          isNum ? "justify-end" : "justify-start"
                        }`}
                      >
                        <span>{label}</span>
                        <span aria-hidden="true" className="opacity-60">
                          {sortKey === col ? (sortDir === "ascending" ? "↑" : "↓") : "↕"}
                        </span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                {sortedFilteredRepos.map((repo) => (
                  <tr key={repo.repo_id} className="hover:bg-[var(--dm-surface-low)]">
                    <td className="px-3 py-2">
                      <a
                        href={repo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono font-semibold text-[var(--dm-primary)] hover:underline inline-flex items-center gap-1"
                      >
                        <span>{repo.repo_id}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </a>
                    </td>
                    <td className="px-3 py-2 text-[var(--dm-text-muted)]">
                      {repo.role_label}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-[var(--dm-text)]">
                      {repo.stars.toLocaleString("es-BO")}
                    </td>
                    <td className="px-3 py-2 text-right text-[var(--dm-text-muted)]">
                      {repo.forks.toLocaleString("es-BO")}
                    </td>
                    <td className="px-3 py-2 text-right text-[var(--dm-text-muted)]">
                      {repo.release_downloads.toLocaleString("es-BO")}
                    </td>
                    <td className="px-3 py-2 text-right text-[var(--dm-text-muted)]">
                      {repo.views_14d > 0 ? repo.views_14d.toLocaleString("es-BO") : "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-[var(--dm-text-muted)]">
                      {repo.pushed_date || "—"}
                    </td>
                    <td className="px-3 py-2 text-[var(--dm-text-muted)]">
                      {repo.language}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Block 3: Salud del ecosistema y calidad (bots excluidos, cobertura, deriva, volumen) */}
      <section className="editorial-sheet p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--dm-border-subtle)]">
          <div>
            <div className="editorial-kicker">Salud del ecosistema y calidad</div>
            <h2 className="text-base font-semibold text-[var(--dm-text)] m-0">
              Actores deduplicados sin bots, cobertura observada y estado de deriva
            </h2>
          </div>
          {h && (
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#e6f4ec] text-[#0b6b33]">
              Deriva: {h.drifted_count} de {h.concepts_checked} conceptos
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
          <div className="p-3.5 rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] space-y-1">
            <div className="text-[11px] font-semibold text-[var(--dm-text-muted)]">
              Actores externos únicos (sin bots)
            </div>
            <div className="text-xl font-bold text-[var(--dm-primary)]">
              {s.unique_external_actors.toLocaleString("es-BO")}
            </div>
            <div className="text-[11px] text-[var(--dm-text-subtle)]">
              {s.unique_actors_all.toLocaleString("es-BO")} totales ·{" "}
              {s.bots_excluded.toLocaleString("es-BO")} bots excluidos
            </div>
          </div>

          <div className="p-3.5 rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] space-y-1">
            <div className="text-[11px] font-semibold text-[var(--dm-text-muted)]">
              Colaboración multirrepositorio
            </div>
            <div className="text-xl font-bold text-[var(--dm-primary)]">
              {(s.multi_repo_external_actors_2plus ?? 0).toLocaleString("es-BO")}
            </div>
            <div className="text-[11px] text-[var(--dm-text-subtle)]">
              2+ repos ({(s.multi_repo_external_actors_3plus ?? 0).toLocaleString("es-BO")} en 3+) ·{" "}
              {(s.unique_contributors ?? 0).toLocaleString("es-BO")} contribuidores
            </div>
          </div>

          <div className="p-3.5 rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] space-y-1">
            <div className="text-[11px] font-semibold text-[var(--dm-text-muted)]">
              Cobertura de repositorios
            </div>
            <div className="text-xl font-bold text-[var(--dm-primary)]">
              {(s.repos_available ?? s.repos_tracked).toLocaleString("es-BO")} /{" "}
              {s.repos_tracked.toLocaleString("es-BO")}
            </div>
            <div className="text-[11px] text-[var(--dm-text-subtle)]">
              {h?.zero_silent_drops_verified
                ? `0 bajas silenciosas · ${h.anomalies_count} anomalías auditadas`
                : "Auditoría de cobertura activa"}
            </div>
          </div>

          <div className="p-3.5 rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] space-y-1">
            <div className="text-[11px] font-semibold text-[var(--dm-text-muted)]">
              Volumen y paridad verificada
            </div>
            <div className="text-xl font-bold text-[var(--dm-primary)]">
              {(h?.observed_rows_total ?? 0).toLocaleString("es-BO")} filas
            </div>
            <div className="text-[11px] text-[var(--dm-text-subtle)]">
              {formatStatsBytes(h?.observed_bytes_total ?? 0)} CSV · Parquet{" "}
              {h?.parquet_tables_verified ?? 0}/{h?.parquet_tables_total ?? 0}
            </div>
          </div>
        </div>

        {h?.role_breakdown && h.role_breakdown.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            {h.role_breakdown.map((rb) => (
              <div
                key={rb.role}
                className="p-3 rounded-[4px] border border-[var(--dm-border-subtle)] bg-white text-xs space-y-1 tabular-nums"
              >
                <div className="font-semibold text-[var(--dm-primary)]">
                  {rb.label}
                </div>
                <div className="text-[var(--dm-text-muted)]">
                  {rb.repos_available}/{rb.repos_tracked} repos · {rb.stars_sum}★ ·{" "}
                  {rb.forks_sum} forks
                </div>
                <div className="text-[11px] text-[var(--dm-text-subtle)]">
                  {rb.unique_external_actors} actores externos · {rb.bots_excluded} bots excluidos
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export interface BundleDetailPageProps {
  catalog: CoreCatalogData;
}

export function BundleDetailPage({ catalog }: BundleDetailPageProps) {
  const params = useParams();
  const bundleSlug = safeDecodeURIComponent(params.bundleSlug || "");
  const [filterState, setFilterState] = useState<{
    slug: string;
    query: string;
  }>(() => ({
    slug: bundleSlug,
    query: "",
  }));

  useEffect(() => {
    setFilterState((prev) =>
      prev.slug === bundleSlug && prev.query === ""
        ? prev
        : { slug: bundleSlug, query: "" }
    );
  }, [bundleSlug]);

  const directoryFilter =
    filterState.slug === bundleSlug ? filterState.query : "";

  const bundlesBySlug = useMemo(
    () => new Map(catalog.bundles.map((b) => [b.bundle_slug, b])),
    [catalog.bundles]
  );
  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );

  const bundle = bundlesBySlug.get(bundleSlug) ?? null;

  const knownBundleSlugs = useMemo(
    () =>
      new Set(
        catalog.bundles.map((b) => b.bundle_slug).filter((s) => Boolean(s))
      ),
    [catalog.bundles]
  );

  const bundleNodes = useMemo(
    () => catalog.nodes.filter((n) => n.bundle_slug === bundleSlug),
    [bundleSlug, catalog.nodes]
  );

  // Match DashboardCard by bundle_slug first, falling back to normalized dashboard_url dedup key
  // for local summary bundles sharing a federated dashboard.
  const dashboardItem = useMemo(() => {
    if (!bundle) return null;
    const all = mergeEnvironmentDashboards(catalog.config, catalog.bundles);
    const direct = all.find((d) => d.bundle_slug === bundle.bundle_slug);
    if (direct) return direct;

    const normBundleDash = normalizeDashboardUrl(bundle.dashboard_url);
    if (!normBundleDash) return null;
    const targetKey = dashboardDedupKey(normBundleDash);
    return (
      all.find((d) => dashboardDedupKey(d.dashboard_url) === targetKey) ?? null
    );
  }, [bundle, catalog.bundles, catalog.config]);

  // Match OWID views directly inside this bundle OR federated views whose source_bundle_slugs includes this bundle
  const bundleChartViews = useMemo(() => {
    if (!bundle) return [];
    const slug = bundle.bundle_slug;
    const previewItems = catalog.viewPreviews?.items ?? {};
    const matchedKeys = new Set<string>();
    const results: Array<{
      nodeKey: string;
      viewNode: CatalogNodeRow | null;
      preview: ViewPreviewItem | undefined;
      targetPath: string;
      title: string;
      summary: string;
      hostBundleTitle: string;
      isCross: boolean;
    }> = [];

    const tryAddView = (
      nodeKey: string,
      viewNode: CatalogNodeRow | null,
      preview: ViewPreviewItem | undefined
    ) => {
      if (matchedKeys.has(nodeKey)) return;
      if (preview?.status && preview.status !== "ready") return;
      matchedKeys.add(nodeKey);

      const hostSlug =
        viewNode?.bundle_slug ||
        preview?.bundle_slug ||
        nodeKey.split(":")[0] ||
        slug;
      const hostBundle = bundlesBySlug.get(hostSlug);

      const targetPath = viewNode
        ? buildCanonicalNodePath(viewNode)
        : preview?.view_path
          ? `/paquetes/${encodeURIComponent(hostSlug)}/${preview.view_path.replace(/^\/+/, "")}`
          : `/paquetes/${encodeURIComponent(hostSlug)}`;

      const isCross = Boolean(
        (preview?.source_node_keys && preview.source_node_keys.length > 1) ||
          nodeKey.includes("cruce_")
      );

      results.push({
        nodeKey,
        viewNode,
        preview,
        targetPath,
        title: scrubLayer1TextEs(
          viewNode?.title || preview?.y_title || nodeKey
        ),
        summary: scrubLayer1TextEs(viewNode?.summary || ""),
        hostBundleTitle: scrubLayer1TextEs(hostBundle?.title) || hostSlug,
        isCross,
      });
    };

    for (const n of catalog.nodes) {
      if (n.okf_type !== "View") continue;
      const preview = Object.hasOwn(previewItems, n.node_key)
        ? previewItems[n.node_key]
        : undefined;
      if (
        n.bundle_slug === slug ||
        preview?.bundle_slug === slug ||
        preview?.source_bundle_slugs?.includes(slug)
      ) {
        tryAddView(n.node_key, n, preview);
      }
    }

    for (const [vk, preview] of Object.entries(previewItems)) {
      if (
        preview.bundle_slug === slug ||
        preview.source_bundle_slugs?.includes(slug)
      ) {
        tryAddView(vk, nodesByKey.get(vk) ?? null, preview);
      }
    }

    return results;
  }, [bundle, bundlesBySlug, catalog.nodes, catalog.viewPreviews, nodesByKey]);

  const roleGroups = useMemo(() => {
    if (!bundle) return [];
    return resolveOrderedBundleRoleGroups(bundle, bundleNodes, nodesByKey);
  }, [bundle, bundleNodes, nodesByKey]);

  const filteredRoleGroups = useMemo(() => {
    const q = foldSpanish(directoryFilter.trim());
    if (!q) return roleGroups;
    return roleGroups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (it) =>
            foldSpanish(it.title).includes(q) ||
            foldSpanish(it.summary).includes(q) ||
            foldSpanish(it.node_key).includes(q)
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [directoryFilter, roleGroups]);

  const linkContext: ArticleLinkRewriteContext = useMemo(
    () => ({
      currentBundleSlug: bundle?.bundle_slug || bundleSlug,
      currentRelativePath: "index.md",
      nodesByKey,
      bundleNodes,
      currentBundle: bundle,
      federation: catalog.federation,
    }),
    [bundle, bundleNodes, bundleSlug, catalog.federation, nodesByKey]
  );

  const preparedOverview = useMemo(
    () =>
      prepareArticleMarkdown(bundle?.overview_markdown || "", {
        linkContext,
      }),
    [bundle?.overview_markdown, linkContext]
  );

  if (!bundle) {
    return (
      <div className="editorial-sheet p-6 sm:p-8 space-y-4 min-w-0 overflow-hidden">
        <div className="editorial-kicker">Paquete no registrado</div>
        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] min-w-0 break-words [overflow-wrap:anywhere]">
          Paquete de datos no encontrado
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] max-w-2xl min-w-0 break-words [overflow-wrap:anywhere]">
          El identificador{" "}
          <code
            data-layer="2"
            className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] font-mono text-xs text-[var(--dm-primary)] break-all [overflow-wrap:anywhere]"
          >
            {bundleSlug}
          </code>{" "}
          no corresponde a ningún paquete activo en el catálogo.
        </p>
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <Link
            to="/catalogo?tab=paquetes"
            className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-primary)] text-white text-xs font-bold max-w-full break-words"
          >
            Ver directorio de paquetes →
          </Link>
          <Link
            to="/"
            className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs font-bold text-[var(--dm-primary)] max-w-full break-words"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    );
  }

  const isExpandedTarget = Boolean(bundle.expanded_bundle_slug);
  const siblingSlug =
    bundle.expanded_bundle_slug || bundle.related_bundle_slug || null;
  const siblingBundle = siblingSlug
    ? bundlesBySlug.get(siblingSlug) ?? null
    : null;

  const byBundleMap = catalog.attributionsIndex?.by_bundle;
  const bundleAttributions =
    byBundleMap && Object.hasOwn(byBundleMap, bundle.bundle_slug)
      ? byBundleMap[bundle.bundle_slug]
      : [];
  const authors = Array.from(
    new Set(
      bundleAttributions
        .map((a) => scrubLayer1TextEs(a.name))
        .filter((n) => Boolean(n))
    )
  );
  const institutionLabel =
    authors.length > 0 ? authors.slice(0, 2).join(" · ") : "Portal Datos Bolivia";

  // Derive temporal span & primary periodicity across bundle nodes
  const temporalStarts = bundleNodes
    .map((n) => n.temporal_start)
    .filter((t): t is string => Boolean(t))
    .sort();
  const temporalEnds = bundleNodes
    .map((n) => n.temporal_end)
    .filter((t): t is string => Boolean(t))
    .sort();

  const temporalCoverageEs =
    temporalStarts.length > 0 && temporalEnds.length > 0
      ? temporalStarts[0] === temporalEnds[temporalEnds.length - 1]
        ? temporalStarts[0]
        : `${temporalStarts[0]} – ${temporalEnds[temporalEnds.length - 1]}`
      : temporalStarts.length > 0
        ? `Desde ${temporalStarts[0]}`
        : "Serie vigente en catálogo";

  const firstPeriodicityNode = bundleNodes.find((n) => Boolean(n.periodicity));
  const periodicityEs = firstPeriodicityNode?.periodicity
    ? describePeriodicityEs(firstPeriodicityNode.periodicity)
    : "Actualización continua";

  // Human Spanish territorial coverage (never raw bbox!)
  const nodeTerritorialLabels = bundleNodes.map((n) =>
    describeTerritorialCoverageEs(n)
  );
  const territorialCoverageEs =
    dashboardItem?.coverage && dashboardItem.coverage !== "Bolivia"
      ? scrubLayer1TextEs(dashboardItem.coverage)
      : nodeTerritorialLabels.find((l) => /339|municip/i.test(l)) ||
        nodeTerritorialLabels.find((l) => /9 departamentos/i.test(l)) ||
        nodeTerritorialLabels.find((l) => /La Paz|regional|subnacional/i.test(l)) ||
        "Nacional · Bolivia";

  const diffusionLabelEs = describeTlpEs(bundle.exported_tlp_ceiling);
  const cleanLicense = bundle.license ? scrubLayer1TextEs(bundle.license) : "";
  const licenseLabelEs = cleanLicense
    ? `${diffusionLabelEs} (${cleanLicense})`
    : `${diffusionLabelEs} (según entidad origen)`;

  const hasCryptoSigned =
    (bundle.signed_count ?? 0) > 0 ||
    bundleNodes.some((n) => n.crypto_verified);
  const trustLabelEs = describeTrustTierEs(
    bundle.min_trust_applied,
    hasCryptoSigned
  ).label;

  const isExternalFederated = Boolean(
    catalog.federation?.active_external?.some(
      (e) => e.id === bundle.bundle_slug
    )
  );

  const cleanRepoUrl = cleanGitHubRepoUrl(bundle.repo_url);
  const shortCommitSha = bundle.commit_sha ? bundle.commit_sha.slice(0, 7) : null;
  const totalNodeCount = bundle.concept_count || bundleNodes.length;

  return (
    <div className="space-y-6 min-w-0">
      {/* Breadcrumbs */}
      <nav
        aria-label="Migas de pan"
        className="text-xs text-[var(--dm-text-muted)] flex flex-wrap items-center gap-1.5"
      >
        <Link
          to="/"
          className="hover:text-[var(--dm-interactive)] hover:underline"
        >
          Inicio
        </Link>
        <span aria-hidden="true">›</span>
        <Link
          to="/catalogo?tab=paquetes"
          className="hover:text-[var(--dm-interactive)] hover:underline"
        >
          Catálogo
        </Link>
        <span aria-hidden="true">›</span>
        <span className="font-semibold text-[var(--dm-primary)] break-words">
          {scrubLayer1TextEs(bundle.title)}
        </span>
      </nav>

      {/* Bundle Institutional Header */}
      <header className="editorial-sheet p-5 sm:p-8 space-y-4 min-w-0">
        <div className="editorial-kicker inline-flex items-center gap-1.5">
          <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {isExternalFederated
              ? "Paquete federado verificado"
              : "Paquete de datos institucional"}
          </span>
        </div>

        <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[var(--dm-primary)] break-words">
          {scrubLayer1TextEs(bundle.title)}
        </h1>

        <p className="text-sm sm:text-base text-[var(--dm-text-muted)] max-w-3xl leading-relaxed break-words">
          {scrubLayer1TextEs(bundle.description)}
        </p>

        {/* Bidirectional Sibling Cross-Link Banner (local summary <-> expanded federated repo) */}
        {siblingBundle && (
          <div className="rounded-[3px] border border-[#bfd1f7] bg-[var(--dm-interactive-soft)] px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--dm-primary)] break-words">
              {isExpandedTarget
                ? "Versión ampliada disponible en paquete federado completo: "
                : "Resumen curado relacionado en el portal: "}
              <strong>{scrubLayer1TextEs(siblingBundle.title)}</strong>
            </span>
            <Link
              to={buildBundlePath(siblingBundle.bundle_slug)}
              className="font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 shrink-0"
            >
              <span>
                {isExpandedTarget
                  ? "Abrir paquete federado completo"
                  : "Abrir paquete resumen relacionado"}
              </span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        )}

        <div className="pt-3 border-t border-[var(--dm-border-subtle)] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--dm-text-muted)] tabular-nums">
          <span>
            <strong className="text-[var(--dm-primary)]">
              {totalNodeCount.toLocaleString("es-BO")}
            </strong>{" "}
            recursos y conceptos
          </span>
          <span>
            <strong className="text-[var(--dm-primary)]">
              {bundle.variable_count.toLocaleString("es-BO")}
            </strong>{" "}
            variables
          </span>
          {bundleChartViews.length > 0 && (
            <span>
              <strong className="text-[var(--dm-primary)]">
                {bundleChartViews.length.toLocaleString("es-BO")}
              </strong>{" "}
              gráficas precalculadas
            </span>
          )}
          <span>
            Cobertura:{" "}
            <strong className="text-[var(--dm-primary)]">
              {territorialCoverageEs}
            </strong>
          </span>
          {(() => {
            const bLine = buildBundleQualityVolumeLineEs(
              catalog.volumeQuality?.by_bundle?.[bundle.bundle_slug]
            );
            return bLine ? (
              <span className="text-[var(--dm-text-subtle)]">{bLine}</span>
            ) : null;
          })()}
        </div>

        <CitationDrawer
          citation={{
            kind: "bundle",
            title: bundle.title,
            canonicalPath: buildBundlePath(bundle.bundle_slug),
            bundleSlug: bundle.bundle_slug,
            bundleTitle: bundle.title,
            authors,
            catalogUrl: catalog.config.catalog_url,
            doiUrl: catalog.config.doi_url,
            commitSha: bundle.commit_sha,
            license: bundle.license,
            primaryDatasetNodeKey: bundleNodes.find(
              (n) => n.okf_type === "Dataset"
            )?.node_key,
          }}
        />
      </header>

      {/* Dedicated Ecosystem Usage Dashboard inside /paquetes/datos-bo-stats */}
      {bundle.bundle_slug === "datos-bo-stats" && catalog.usageMetrics && (
        <StatsEcosystemBlocks usage={catalog.usageMetrics} />
      )}

      {/* Main Overview Narrative (<bundle>/index.md) + Right-Rail Institutional Infobox */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_310px] gap-6 items-start min-w-0">
        <article className="editorial-sheet p-5 sm:p-7 space-y-4 min-w-0">
          <div className="pb-2 border-b border-[var(--dm-border)]">
            <div className="editorial-kicker">Documentación general</div>
            <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)] mt-0.5 mb-0">
              Descripción y narrativa del paquete
            </h2>
          </div>

          <ConceptArticleBody
            prepared={preparedOverview}
            linkContext={linkContext}
            showBibliography={preparedOverview.bibliography.length > 0}
            emptyFallbackText={scrubLayer1TextEs(bundle.description)}
          />
        </article>

        {/* Right-Rail Bundle Institutional Infobox */}
        <aside
          aria-label="Ficha institucional del paquete"
          className="editorial-sheet @container p-4 sm:p-5 space-y-3 text-xs min-w-0"
        >
          <div className="pb-2 border-b border-[var(--dm-border)] space-y-0.5">
            <div className="editorial-kicker">Metadatos del paquete</div>
            <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] m-0">
              Ficha institucional
            </h2>
          </div>

          <dl className="divide-y divide-[var(--dm-border-subtle)] m-0 tabular-nums">
            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Instancia de
              </dt>
              <dd className="font-semibold text-[var(--dm-primary)] @[230px]:text-right m-0">
                {isExternalFederated
                  ? "Paquete federado"
                  : "Paquete institucional"}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Institución fuente
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
                {institutionLabel}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Cobertura temporal
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                {temporalCoverageEs}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Periodicidad
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                {periodicityEs}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Cobertura territorial
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
                {territorialCoverageEs}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Recursos del paquete
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                {totalNodeCount.toLocaleString("es-BO")} conceptos ·{" "}
                {bundle.variable_count.toLocaleString("es-BO")} variables
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">Licencia</dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
                {licenseLabelEs}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Estado de verificación
              </dt>
              <dd className="font-semibold text-[var(--dm-success)] @[230px]:text-right m-0">
                {trustLabelEs}
              </dd>
            </div>

            {cleanRepoUrl && (
              <div className="py-2 flex flex-col gap-1 min-w-0">
                <dt className="text-[var(--dm-text-muted)]">
                  Repositorio fuente
                </dt>
                <dd className="m-0 flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                  <a
                    href={cleanRepoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 break-all"
                  >
                    <span>GitHub</span>
                    <ExternalLink
                      className="w-3 h-3 shrink-0"
                      aria-hidden="true"
                    />
                  </a>
                  {shortCommitSha && (
                    <span className="px-1.5 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] font-mono text-[11px] text-[var(--dm-primary)] inline-flex items-center gap-1">
                      <GitBranch className="w-3 h-3" aria-hidden="true" />
                      <span>{shortCommitSha}</span>
                    </span>
                  )}
                </dd>
              </div>
            )}

            {siblingBundle && (
              <div className="py-2 flex flex-col gap-1 min-w-0">
                <dt className="text-[var(--dm-text-muted)]">
                  {isExpandedTarget
                    ? "Paquete federado ampliado"
                    : "Paquete resumen vinculado"}
                </dt>
                <dd className="m-0">
                  <Link
                    to={buildBundlePath(siblingBundle.bundle_slug)}
                    className="font-semibold text-[var(--dm-interactive)] hover:underline break-words"
                  >
                    {scrubLayer1TextEs(siblingBundle.title)} →
                  </Link>
                </dd>
              </div>
            )}
          </dl>
        </aside>
      </div>

      {/* Environment Dashboard Card (cleanly omitted when null / UI-less like datos-bo-stats) */}
      {dashboardItem && (
        <section
          aria-labelledby="bundle-dashboard-heading"
          className="space-y-3 min-w-0"
        >
          <div className="pb-1.5 border-b border-[var(--dm-border)]">
            <div className="editorial-kicker">Observatorio vivo con URL pública</div>
            <h2
              id="bundle-dashboard-heading"
              className="font-editorial text-xl font-semibold text-[var(--dm-primary)] mt-0.5 mb-0"
            >
              Tablero del entorno asociado
            </h2>
          </div>
          <div className="max-w-2xl">
            <DashboardCard
              item={dashboardItem}
              knownBundleSlugs={knownBundleSlugs}
            />
          </div>
        </section>
      )}

      {/* Precalculated OWID Charts of This Bundle (cleanly omitted when 0 views) */}
      {bundleChartViews.length > 0 && (
        <section
          aria-labelledby="bundle-owid-views-heading"
          className="space-y-4 min-w-0"
        >
          <div className="flex flex-wrap items-end justify-between gap-3 pb-1.5 border-b border-[var(--dm-border)]">
            <div>
              <div className="editorial-kicker">
                Visualizaciones interactivas precalculadas
              </div>
              <h2
                id="bundle-owid-views-heading"
                className="font-editorial text-xl font-semibold text-[var(--dm-primary)] mt-0.5 mb-0 tabular-nums"
              >
                Gráficas del paquete ({bundleChartViews.length})
              </h2>
            </div>
            <Link
              to="/graficas"
              className="text-xs font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
            >
              <span>Ver todas las gráficas</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {bundleChartViews.map((item) => (
              <Link
                key={item.nodeKey}
                to={item.targetPath}
                className="group editorial-chart-frame hover:border-[var(--dm-interactive)] transition-colors flex flex-col justify-between overflow-hidden min-w-0"
              >
                <div className="p-4 sm:p-5 pb-3 space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="uppercase tracking-wider font-bold text-[var(--dm-accent)]">
                      {describeChartKindEs(
                        item.preview?.chart_kind,
                        item.isCross
                      )}
                    </span>
                    <span className="text-[var(--dm-text-subtle)] truncate max-w-[160px]">
                      {item.hostBundleTitle}
                    </span>
                  </div>
                  <h3 className="font-editorial text-lg leading-snug font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] transition-colors break-words">
                    {item.title}
                  </h3>
                  {item.summary && (
                    <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed m-0">
                      {item.summary}
                    </p>
                  )}
                </div>

                <PreprocessedPaperChart preview={item.preview} />

                <div className="px-4 sm:px-5 py-2.5 bg-[var(--dm-surface-low)] flex items-center justify-between text-[11px] text-[var(--dm-text-muted)]">
                  <span>Gráfico · Mapa · Tabla · Descarga</span>
                  <span className="font-bold text-[var(--dm-interactive)] inline-flex items-center gap-1">
                    <span>Abrir gráfica</span>
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Role-Grouped Concept Directory */}
      <section
        aria-labelledby="bundle-concept-directory-heading"
        className="space-y-4 min-w-0"
      >
        <div className="flex flex-wrap items-end justify-between gap-3 pb-1.5 border-b border-[var(--dm-border)]">
          <div>
            <div className="editorial-kicker">Estructura semántica por rol</div>
            <h2
              id="bundle-concept-directory-heading"
              className="font-editorial text-xl font-semibold text-[var(--dm-primary)] mt-0.5 mb-0 tabular-nums"
            >
              Árbol de conceptos y recursos del paquete (
              {totalNodeCount.toLocaleString("es-BO")})
            </h2>
          </div>

          {totalNodeCount > 16 && (
            <div className="relative w-full sm:w-72">
              <Search
                className="w-3.5 h-3.5 text-[var(--dm-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={directoryFilter}
                onChange={(e) =>
                  setFilterState({ slug: bundleSlug, query: e.target.value })
                }
                aria-label="Filtrar recursos dentro del paquete"
                placeholder="Filtrar conceptos de este paquete…"
                className="w-full pl-8 pr-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs text-[var(--dm-text)] focus:outline-none focus:border-[var(--dm-interactive)]"
              />
            </div>
          )}
        </div>

        {/* Role quick-jump pills */}
        {roleGroups.length > 1 && !directoryFilter.trim() && (
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            {roleGroups.map((group) => (
              <a
                key={`pill-${group.roleKey}`}
                href={`#${group.anchorId}`}
                className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] font-semibold transition-colors"
              >
                {group.headingEs} ({group.items.length.toLocaleString("es-BO")})
              </a>
            ))}
          </div>
        )}

        {filteredRoleGroups.length === 0 ? (
          <div className="editorial-sheet p-5 text-xs text-[var(--dm-text-muted)] flex flex-wrap items-center justify-between gap-2">
            <span>
              No hay recursos en este paquete que coincidan con el filtro
              ingresado.
            </span>
            <button
              type="button"
              onClick={() => setFilterState({ slug: bundleSlug, query: "" })}
              className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] font-bold text-[var(--dm-primary)] cursor-pointer"
            >
              Restablecer filtro
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredRoleGroups.map((group) => (
              <div
                key={group.roleKey}
                id={group.anchorId}
                style={
                  group.items.length > 24
                    ? {
                        contentVisibility: "auto",
                        containIntrinsicSize: "auto 320px",
                      }
                    : undefined
                }
                className="editorial-sheet p-4 sm:p-5 space-y-3 min-w-0"
              >
                <h3 className="font-editorial text-base sm:text-lg font-semibold text-[var(--dm-primary)] tabular-nums m-0">
                  {group.headingEs} ({group.items.length.toLocaleString("es-BO")})
                </h3>
                <ul className="divide-y divide-[var(--dm-border-subtle)] list-none pl-0 m-0">
                  {group.items.map((item) => (
                    <li
                      key={item.node_key}
                      className="py-2 flex items-center justify-between gap-3 text-xs sm:text-sm min-w-0"
                    >
                      <div className="min-w-0">
                        <Link
                          to={item.canonical_path}
                          className="font-semibold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] hover:underline block truncate"
                        >
                          {item.title}
                        </Link>
                        {item.summary && (
                          <p className="text-xs text-[var(--dm-text-muted)] line-clamp-1 m-0">
                            {item.summary}
                          </p>
                        )}
                      </div>
                      <Link
                        to={item.canonical_path}
                        className="text-xs font-bold text-[var(--dm-interactive)] hover:underline shrink-0"
                      >
                        Abrir →
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default BundleDetailPage;
