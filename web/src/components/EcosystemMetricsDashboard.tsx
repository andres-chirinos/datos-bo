import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useHref, useNavigate } from "react-router-dom";
import { Download, ExternalLink, Search } from "lucide-react";
import { scrubLayer1TextEs } from "../lib/humanLabels";
import { buildBundlePath } from "../lib/routing";
import { foldSpanish } from "../lib/searchEngine";
import type {
  UsageMetricsData,
  UsageMetricsInstitutionRow,
  UsageMetricsPackageParticipationItem,
  UsageMetricsRelationshipNode,
  UsageMetricsRepoOwnerRow,
  UsageMetricsRepoRow,
} from "../types/catalog";
import { EcosystemUsageStrip } from "./EcosystemUsageStrip";

function SvgBundleBarLink({
  slug,
  children,
}: {
  slug: string;
  children: ReactNode;
}) {
  const to = buildBundlePath(slug);
  const href = useHref(to);
  const navigate = useNavigate();

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.altKey ||
      e.ctrlKey ||
      e.shiftKey
    ) {
      return;
    }
    e.preventDefault();
    navigate(to);
  };

  return (
    <a href={href} onClick={handleClick}>
      {children}
    </a>
  );
}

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

type ParticipationMetricKey =
  | "nodes"
  | "datasets"
  | "variables"
  | "views"
  | "effective_rows"
  | "byte_size";

type GraphFilterMode = "all" | "shared" | "direct";
type AuthorTabKey = "publishers" | "curators" | "repo_owners";
type InstitutionSortKey =
  | "name"
  | "bundles_count"
  | "nodes_count"
  | "datasets_count"
  | "variables_count"
  | "effective_rows";
type OwnerSortKey =
  | "owner"
  | "repos_count"
  | "stars_sum"
  | "forks_sum"
  | "release_downloads_sum"
  | "unique_external_actors";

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

const PARTICIPATION_METRICS: ReadonlyArray<{
  key: ParticipationMetricKey;
  label: string;
  format: (val: number) => string;
}> = [
  {
    key: "nodes",
    label: "Conceptos",
    format: (v) => v.toLocaleString("es-BO"),
  },
  {
    key: "datasets",
    label: "Datasets",
    format: (v) => v.toLocaleString("es-BO"),
  },
  {
    key: "variables",
    label: "Variables",
    format: (v) => v.toLocaleString("es-BO"),
  },
  {
    key: "views",
    label: "Gráficas",
    format: (v) => v.toLocaleString("es-BO"),
  },
  {
    key: "effective_rows",
    label: "Filas observadas",
    format: (v) => v.toLocaleString("es-BO"),
  },
  {
    key: "byte_size",
    label: "Volumen (MB)",
    format: (v) => `${(v / (1024 * 1024)).toFixed(1)} MB`,
  },
];

const BUCKET_COLORS: Record<number, string> = {
  4: "#0b6b33",
  3: "#1a4d7a",
  2: "#3b82f6",
  1: "#d97706",
  0: "#94a3b8",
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

function pctOf(num: number, den: number): number {
  if (!den || den <= 0) return 0;
  return Math.round((num / den) * 1000) / 10;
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

interface GraphNodePosition {
  node: UsageMetricsRelationshipNode;
  x: number;
  y: number;
  r: number;
}

function computeRadialLayout(
  nodes: UsageMetricsRelationshipNode[],
  width: number,
  height: number
): GraphNodePosition[] {
  if (nodes.length === 0) return [];
  const cx = width / 2;
  const cy = height / 2;
  const sorted = [...nodes].sort(
    (a, b) => b.degree - a.degree || b.node_count - a.node_count
  );

  const positions: GraphNodePosition[] = [];
  const maxDeg = Math.max(1, sorted[0]?.degree ?? 1);

  if (sorted.length === 1) {
    positions.push({ node: sorted[0], x: cx, y: cy, r: 16 });
    return positions;
  }

  // Place top hub at center, next hubs in inner ring, remaining connected nodes in outer ring
  const hub = sorted[0];
  positions.push({ node: hub, x: cx, y: cy, r: 17 });

  const rest = sorted.slice(1);
  const innerCount = Math.min(8, Math.ceil(rest.length * 0.32));
  const innerNodes = rest.slice(0, innerCount);
  const outerNodes = rest.slice(innerCount);

  const innerRx = Math.min(width, height) * 0.25;
  const innerRy = Math.min(width, height) * 0.23;
  innerNodes.forEach((node, idx) => {
    const angle = (idx / Math.max(1, innerNodes.length)) * Math.PI * 2 - Math.PI / 2;
    const r = 8 + Math.round((node.degree / maxDeg) * 7);
    positions.push({
      node,
      x: cx + Math.cos(angle) * innerRx,
      y: cy + Math.sin(angle) * innerRy,
      r,
    });
  });

  const outerRx = Math.min(width * 0.43, height * 0.48);
  const outerRy = height * 0.42;
  outerNodes.forEach((node, idx) => {
    const angle = (idx / Math.max(1, outerNodes.length)) * Math.PI * 2 - Math.PI / 2 + 0.14;
    const r = 6 + Math.round((node.degree / maxDeg) * 5);
    positions.push({
      node,
      x: cx + Math.cos(angle) * outerRx,
      y: cy + Math.sin(angle) * outerRy,
      r,
    });
  });

  return positions;
}

export interface EcosystemMetricsDashboardProps {
  usage: UsageMetricsData;
}

export function EcosystemMetricsDashboard({ usage }: EcosystemMetricsDashboardProps) {
  // Blocks 1-3 state
  const [range, setRange] = useState<StatsRangeKey>("all");
  const [seriesKey, setSeriesKey] = useState<StatsSeriesKey>("pypi_downloads");
  const [repoSearch, setRepoSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [sortKey, setSortKey] = useState<RepoSortKey>("stars");
  const [sortDir, setSortDir] = useState<"ascending" | "descending">("descending");
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Block 5 state (Package participation)
  const [participationMetric, setParticipationMetric] =
    useState<ParticipationMetricKey>("nodes");
  const [pkgSearch, setPkgSearch] = useState("");

  // Block 6 state (Relationship graph)
  const [graphFilter, setGraphFilter] = useState<GraphFilterMode>("all");
  const [bridgingFilter, setBridgingFilter] = useState<string>("");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");

  // Block 7 state (Institutions, curators & repo owners)
  const [authorTab, setAuthorTab] = useState<AuthorTabKey>("publishers");
  const [instSortKey, setInstSortKey] = useState<InstitutionSortKey>("bundles_count");
  const [instSortDir, setInstSortDir] = useState<"ascending" | "descending">("descending");
  const [ownerSortKey, setOwnerSortKey] = useState<OwnerSortKey>("repos_count");
  const [ownerSortDir, setOwnerSortDir] = useState<"ascending" | "descending">("descending");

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
        col === "stars" ||
          col === "forks" ||
          col === "release_downloads" ||
          col === "views_14d"
          ? "descending"
          : "ascending"
      );
    }
  };

  // Block 5 computed data
  const participation = usage.package_participation;
  const activePartMeta =
    PARTICIPATION_METRICS.find((m) => m.key === participationMetric) ??
    PARTICIPATION_METRICS[0];

  const {
    sortedParticipation,
    top12Participation,
    filteredParticipation,
    partMetricTotal,
    top5SharePct,
    federatedCount,
    localCount,
  } = useMemo(() => {
    const items = participation?.items ?? [];
    const total = items.reduce(
      (acc, it) => acc + Number(it[participationMetric] ?? 0),
      0
    );
    const sorted = [...items].sort(
      (a: UsageMetricsPackageParticipationItem, b: UsageMetricsPackageParticipationItem) =>
        Number(b[participationMetric] ?? 0) - Number(a[participationMetric] ?? 0) ||
        STATS_COLLATOR.compare(a.title, b.title)
    );
    const top5Sum = sorted
      .slice(0, 5)
      .reduce((acc, it) => acc + Number(it[participationMetric] ?? 0), 0);
    const q = foldSpanish(pkgSearch.trim());
    const filtered = q
      ? sorted.filter((it) =>
          foldSpanish(
            `${it.bundle_slug} ${it.title} ${it.publisher} ${it.curator} ${it.kind}`
          ).includes(q)
        )
      : sorted;

    return {
      sortedParticipation: sorted,
      top12Participation: sorted.slice(0, 12),
      filteredParticipation: filtered,
      partMetricTotal: total,
      top5SharePct: pctOf(top5Sum, total),
      federatedCount: items.filter((it) => it.kind === "federated").length,
      localCount: items.filter((it) => it.kind !== "federated").length,
    };
  }, [participation?.items, participationMetric, pkgSearch]);

  // Block 6 computed data (Relationship graph)
  const relGraph = usage.relationship_graph;
  const {
    filteredGraphEdges,
    visibleGraphNodes,
    nodePositions,
    positionById,
    activeSelectedNodeId,
    selectedNodeNeighbors,
  } = useMemo(() => {
    if (!relGraph) {
      return {
        filteredGraphEdges: [],
        visibleGraphNodes: [],
        nodePositions: [] as GraphNodePosition[],
        positionById: new Map<string, GraphNodePosition>(),
        activeSelectedNodeId: "",
        selectedNodeNeighbors: [] as Array<{
          neighbor: UsageMetricsRelationshipNode;
          weight: number;
          directLinks: number;
          joinPairs: number;
          sharedClassifications: string[];
        }>,
      };
    }

    const edges = relGraph.edges.filter((e) => {
      if (graphFilter === "shared" && e.shared_classifications.length === 0) {
        return false;
      }
      if (graphFilter === "direct" && e.direct_links <= 0) {
        return false;
      }
      if (bridgingFilter && !e.shared_classifications.includes(bridgingFilter)) {
        return false;
      }
      return true;
    });

    const connectedIds = new Set<string>();
    for (const e of edges) {
      connectedIds.add(e.source);
      connectedIds.add(e.target);
    }

    const nodes = relGraph.nodes.filter((n) => connectedIds.has(n.id));
    const positions = computeRadialLayout(nodes, 640, 380);
    const posMap = new Map(positions.map((p) => [p.node.id, p]));
    const nodeById = new Map(relGraph.nodes.map((n) => [n.id, n]));

    const effectiveId =
      selectedNodeId && posMap.has(selectedNodeId)
        ? selectedNodeId
        : positions[0]?.node.id || "";

    const neighbors: Array<{
      neighbor: UsageMetricsRelationshipNode;
      weight: number;
      directLinks: number;
      joinPairs: number;
      sharedClassifications: string[];
    }> = [];
    if (effectiveId) {
      for (const e of edges) {
        const otherId =
          e.source === effectiveId
            ? e.target
            : e.target === effectiveId
              ? e.source
              : null;
        if (!otherId) continue;
        const neighbor = nodeById.get(otherId);
        if (neighbor) {
          neighbors.push({
            neighbor,
            weight: e.weight,
            directLinks: e.direct_links,
            joinPairs: e.join_pairs,
            sharedClassifications: e.shared_classifications,
          });
        }
      }
      neighbors.sort((a, b) => b.weight - a.weight);
    }

    return {
      filteredGraphEdges: edges,
      visibleGraphNodes: nodes,
      nodePositions: positions,
      positionById: posMap,
      activeSelectedNodeId: effectiveId,
      selectedNodeNeighbors: neighbors,
    };
  }, [bridgingFilter, graphFilter, relGraph, selectedNodeId]);

  // Block 7 computed data (Institutions, curators & repo owners)
  const instData = usage.institutions_and_authors;
  const sortedInstRows = useMemo(() => {
    if (!instData || authorTab === "repo_owners") return [];
    const list =
      authorTab === "publishers" ? instData.publishers : instData.curators;
    const factor = instSortDir === "ascending" ? 1 : -1;
    return [...list].sort(
      (a: UsageMetricsInstitutionRow, b: UsageMetricsInstitutionRow) => {
        const av = a[instSortKey];
        const bv = b[instSortKey];
        if (typeof av === "number" && typeof bv === "number") {
          return factor * (av - bv);
        }
        return factor * STATS_COLLATOR.compare(String(av ?? ""), String(bv ?? ""));
      }
    );
  }, [authorTab, instData, instSortDir, instSortKey]);

  const sortedOwnerRows = useMemo(() => {
    if (!instData) return [];
    const factor = ownerSortDir === "ascending" ? 1 : -1;
    return [...instData.repo_owners].sort(
      (a: UsageMetricsRepoOwnerRow, b: UsageMetricsRepoOwnerRow) => {
        const av = a[ownerSortKey];
        const bv = b[ownerSortKey];
        if (typeof av === "number" && typeof bv === "number") {
          return factor * (av - bv);
        }
        return factor * STATS_COLLATOR.compare(String(av ?? ""), String(bv ?? ""));
      }
    );
  }, [instData, ownerSortDir, ownerSortKey]);

  const toggleInstSort = (col: InstitutionSortKey) => {
    if (instSortKey === col) {
      setInstSortDir((d) => (d === "ascending" ? "descending" : "ascending"));
    } else {
      setInstSortKey(col);
      setInstSortDir(col === "name" ? "ascending" : "descending");
    }
  };

  const toggleOwnerSort = (col: OwnerSortKey) => {
    if (ownerSortKey === col) {
      setOwnerSortDir((d) => (d === "ascending" ? "descending" : "ascending"));
    } else {
      setOwnerSortKey(col);
      setOwnerSortDir(col === "owner" ? "ascending" : "descending");
    }
  };

  const s = usage.summary;
  const h = usage.health;
  const q = usage.quality;

  return (
    <div className="space-y-5">
      <EcosystemUsageStrip usage={usage} hideLink />

      {/* Bloque 1: Evolución temporal */}
      <section className="editorial-sheet p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--dm-border-subtle)]">
          <div>
            <div className="editorial-kicker">Bloque 1 · Evolución temporal</div>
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
                className={`px-3 py-1 rounded-[3px] text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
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

      {/* Bloque 2: Ranking interactivo de repositorios */}
      {repos.length > 0 && (
        <section className="editorial-sheet p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--dm-border-subtle)]">
            <div>
              <div className="editorial-kicker">Bloque 2 · Ranking interactivo</div>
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

      {/* Bloque 3: Salud del ecosistema */}
      <section className="editorial-sheet p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--dm-border-subtle)]">
          <div>
            <div className="editorial-kicker">Bloque 3 · Salud del ecosistema</div>
            <h2 className="text-base font-semibold text-[var(--dm-text)] m-0">
              Actores deduplicados sin bots, cobertura observada y frescura
            </h2>
          </div>
          {h && (
            <span className="px-2.5 py-0.5 rounded-[3px] border border-[#b7e4d3] text-xs font-semibold bg-[#e6f4ec] text-[#0b6b33] tabular-nums">
              Cambios inesperados: {h.drifted_count} de {h.concepts_checked} conceptos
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

      {/* Bloque 4: Métricas de calidad */}
      {q && (
        <section
          aria-labelledby="metrics-quality-heading"
          className="editorial-sheet p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--dm-border-subtle)]">
            <div>
              <div className="editorial-kicker">Bloque 4 · Métricas de calidad</div>
              <h2
                id="metrics-quality-heading"
                className="text-base font-semibold text-[var(--dm-text)] m-0"
              >
                Validación, licencias abiertas, esquemas y verificación del catálogo
              </h2>
            </div>
            <span className="text-xs text-[var(--dm-text-muted)] tabular-nums">
              {q.bundles_total.toLocaleString("es-BO")} paquetes ·{" "}
              {q.nodes_total.toLocaleString("es-BO")} recursos ·{" "}
              {q.variables_total.toLocaleString("es-BO")} variables
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 tabular-nums">
            {(
              [
                {
                  label: "Validación sin errores",
                  num: q.bundles_validated_ok,
                  den: q.bundles_total,
                  detail: `${q.bundles_validated_ok}/${q.bundles_total} paquetes (${q.bundles_with_warnings} advertencias)`,
                  color: "#0b6b33",
                },
                {
                  label: "Licencia abierta explícita",
                  num: q.bundles_with_explicit_license,
                  den: q.bundles_total,
                  detail: `${q.bundles_with_explicit_license}/${q.bundles_total} paquetes con licencia declarada`,
                  color: "#1a4d7a",
                },
                {
                  label: "Diccionario de variables",
                  num: q.variables_documented,
                  den: q.variables_total,
                  detail: `${q.variables_documented.toLocaleString("es-BO")}/${q.variables_total.toLocaleString("es-BO")} variables documentadas`,
                  color: "#1d4e6e",
                },
                {
                  label: "Descargas verificadas",
                  num: q.nodes_with_download,
                  den: q.nodes_total,
                  detail: `${q.nodes_with_download.toLocaleString("es-BO")}/${q.nodes_total.toLocaleString("es-BO")} recursos con descarga`,
                  color: "#2563eb",
                },
                {
                  label: "Perfiles observados y frescura",
                  num: q.nodes_with_observed_profile,
                  den: q.nodes_total,
                  detail: `${q.nodes_with_observed_profile.toLocaleString("es-BO")} perfiles · ${q.nodes_drift_ok.toLocaleString("es-BO")} sin cambios inesperados`,
                  color: "#b45309",
                },
                {
                  label: "Firmas digitales verificadas",
                  num: q.nodes_verified_signature,
                  den: q.nodes_total,
                  detail: `${q.nodes_verified_signature.toLocaleString("es-BO")}/${q.nodes_total.toLocaleString("es-BO")} recursos firmados`,
                  color: "#64748b",
                },
              ] as const
            ).map((card) => {
              const pct = pctOf(card.num, card.den);
              return (
                <div
                  key={card.label}
                  className="p-3.5 rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] space-y-2"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--dm-text)]">
                      {card.label}
                    </span>
                    <span className="text-sm font-bold text-[var(--dm-primary)]">
                      {pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-[2px] bg-white border border-[var(--dm-border-subtle)] overflow-hidden">
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, pct))}%`,
                        backgroundColor: card.color,
                      }}
                    />
                  </div>
                  <div className="text-[11px] text-[var(--dm-text-subtle)]">
                    {card.detail}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Horizontal stacked bar of quality_score_buckets */}
          {q.quality_score_buckets.length > 0 && (
            <div className="space-y-2 pt-1 tabular-nums">
              <div className="text-xs font-semibold text-[var(--dm-text)]">
                Distribución por nivel de completitud técnica ({q.nodes_total.toLocaleString("es-BO")} recursos)
              </div>
              <div
                role="img"
                aria-label="Distribución de recursos por nivel de calidad"
                className="h-4 w-full flex rounded-[3px] overflow-hidden border border-[var(--dm-border)]"
              >
                {q.quality_score_buckets.map((bucket) => {
                  const pct = pctOf(bucket.nodes, q.nodes_total);
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={bucket.score}
                      title={`${bucket.label}: ${bucket.nodes.toLocaleString("es-BO")} (${pct}%)`}
                      style={{
                        width: `${pct}%`,
                        backgroundColor: BUCKET_COLORS[bucket.score] ?? "#64748b",
                      }}
                    />
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-3 text-[11px] text-[var(--dm-text-muted)]">
                {q.quality_score_buckets.map((bucket) => (
                  <span key={bucket.score} className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-[2px] inline-block"
                      style={{
                        backgroundColor: BUCKET_COLORS[bucket.score] ?? "#64748b",
                      }}
                      aria-hidden="true"
                    />
                    <span className="font-medium text-[var(--dm-text)]">
                      {bucket.label}:
                    </span>
                    <span>
                      {bucket.nodes.toLocaleString("es-BO")} ({pctOf(bucket.nodes, q.nodes_total)}%)
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* License distribution pills */}
          {q.licenses_distribution.length > 0 && (
            <div className="pt-2 border-t border-[var(--dm-border-subtle)] flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <span className="text-[11px] font-semibold text-[var(--dm-text-muted)]">
                Licencias declaradas:
              </span>
              {q.licenses_distribution.map((lic) => (
                <span
                  key={lic.license}
                  className="px-2 py-0.5 rounded-[3px] border border-[var(--dm-border)] bg-white text-[11px] font-medium text-[var(--dm-text)]"
                >
                  <strong className="text-[var(--dm-primary)]">{lic.license}</strong> ·{" "}
                  {lic.bundles} ({lic.pct}%)
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Bloque 5: Participación de paquetes */}
      {participation && participation.items.length > 0 && (
        <section
          aria-labelledby="metrics-participation-heading"
          className="editorial-sheet p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--dm-border-subtle)]">
            <div>
              <div className="editorial-kicker">Bloque 5 · Participación de paquetes</div>
              <h2
                id="metrics-participation-heading"
                className="text-base font-semibold text-[var(--dm-text)] m-0"
              >
                Peso relativo de cada paquete en el catálogo ({participation.totals.bundles} paquetes)
              </h2>
            </div>

            <div
              role="group"
              aria-label="Métrica de participación de paquetes"
              className="inline-flex flex-wrap rounded-[4px] border border-[var(--dm-border)] overflow-hidden bg-[var(--dm-surface-low)] text-xs"
            >
              {PARTICIPATION_METRICS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={participationMetric === m.key}
                  onClick={() => setParticipationMetric(m.key)}
                  className={`px-2.5 py-1 font-semibold cursor-pointer border-r last:border-r-0 border-[var(--dm-border)] ${
                    participationMetric === m.key
                      ? "bg-[var(--dm-primary)] text-white"
                      : "text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Concentration KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
            <div className="p-3 rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)]">
              <div className="text-[11px] font-semibold text-[var(--dm-text-muted)]">
                Total ({activePartMeta.label})
              </div>
              <div className="text-lg font-bold text-[var(--dm-primary)]">
                {activePartMeta.format(partMetricTotal)}
              </div>
            </div>
            <div className="p-3 rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)]">
              <div className="text-[11px] font-semibold text-[var(--dm-text-muted)]">
                Concentración Top-5 paquetes
              </div>
              <div className="text-lg font-bold text-[var(--dm-primary)]">
                {top5SharePct.toFixed(1)}%
              </div>
            </div>
            <div className="p-3 rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)]">
              <div className="text-[11px] font-semibold text-[var(--dm-text-muted)]">
                Composición del ecosistema
              </div>
              <div className="text-sm font-bold text-[var(--dm-primary)] pt-0.5">
                {federatedCount} federados · {localCount} locales
              </div>
            </div>
          </div>

          {/* Pure inline SVG Top-12 Horizontal Bar Chart */}
          <div className="w-full overflow-x-auto rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] p-3">
            <svg
              viewBox={`0 0 780 ${Math.max(120, top12Participation.length * 28 + 16)}`}
              role="img"
              aria-label={`Top 12 paquetes por ${activePartMeta.label}`}
              className="w-full min-w-[540px] h-auto block"
            >
              {top12Participation.map((item, idx) => {
                const val = Number(item[participationMetric] ?? 0);
                const maxTop = Math.max(
                  1,
                  Number(top12Participation[0]?.[participationMetric] ?? 1)
                );
                const share = pctOf(val, partMetricTotal);
                const y = 10 + idx * 28;
                const barMaxW = 390;
                const barW = val > 0 ? Math.max(4, (val / maxTop) * barMaxW) : 2;
                const shortTitle =
                  scrubLayer1TextEs(item.title).length > 34
                    ? `${scrubLayer1TextEs(item.title).slice(0, 33)}…`
                    : scrubLayer1TextEs(item.title);
                return (
                  <g key={item.bundle_slug}>
                    <SvgBundleBarLink slug={item.bundle_slug}>
                      <text
                        x={226}
                        y={y + 15}
                        textAnchor="end"
                        fontSize="11"
                        fontWeight={600}
                        fill="var(--dm-text)"
                      >
                        {shortTitle}
                      </text>
                    </SvgBundleBarLink>
                    <rect
                      x={236}
                      y={y + 3}
                      width={barW}
                      height={16}
                      rx={2}
                      fill={item.kind === "federated" ? "#1a4d7a" : "#007934"}
                      fillOpacity={0.88}
                    >
                      <title>{`${scrubLayer1TextEs(item.title)}: ${activePartMeta.format(val)} (${share}%)`}</title>
                    </rect>
                    <text
                      x={244 + barW}
                      y={y + 15}
                      fontSize="10.5"
                      fill="var(--dm-text-muted)"
                    >
                      {activePartMeta.format(val)} ({share}%)
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Searchable compact table of all 41 packages */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="relative flex-1 min-w-[220px] max-w-md">
                <Search
                  className="w-3.5 h-3.5 text-[var(--dm-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={pkgSearch}
                  onChange={(e) => setPkgSearch(e.target.value)}
                  placeholder="Filtrar entre los 41 paquetes por título, institución o tipo..."
                  aria-label="Filtrar tabla de participación de paquetes"
                  className="w-full pl-8 pr-3 py-1.5 rounded-[4px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs text-[var(--dm-text)]"
                />
              </label>
              <span className="text-xs text-[var(--dm-text-muted)] tabular-nums">
                {filteredParticipation.length} de {sortedParticipation.length} paquetes
              </span>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label="Tabla completa de participación por paquete"
              className="overflow-x-auto max-h-80 overflow-y-auto rounded-[4px] border border-[var(--dm-border-subtle)]"
            >
              <table className="w-full min-w-[740px] text-xs border-collapse tabular-nums">
                <thead className="sticky top-0 bg-[var(--dm-surface-low)] z-10 border-b border-[var(--dm-border)]">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold text-[var(--dm-text)]">
                      Paquete
                    </th>
                    <th className="text-left px-3 py-2 font-semibold text-[var(--dm-text)]">
                      Origen
                    </th>
                    <th className="text-right px-3 py-2 font-semibold text-[var(--dm-text)]">
                      Conceptos
                    </th>
                    <th className="text-right px-3 py-2 font-semibold text-[var(--dm-text)]">
                      Datasets
                    </th>
                    <th className="text-right px-3 py-2 font-semibold text-[var(--dm-text)]">
                      Variables
                    </th>
                    <th className="text-right px-3 py-2 font-semibold text-[var(--dm-text)]">
                      Gráficas
                    </th>
                    <th className="text-right px-3 py-2 font-semibold text-[var(--dm-text)]">
                      Participación ({activePartMeta.label})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                  {filteredParticipation.map((item) => {
                    const val = Number(item[participationMetric] ?? 0);
                    const share = pctOf(val, partMetricTotal);
                    return (
                      <tr
                        key={item.bundle_slug}
                        className="hover:bg-[var(--dm-surface-low)]"
                      >
                        <td className="px-3 py-2">
                          <Link
                            to={buildBundlePath(item.bundle_slug)}
                            className="font-semibold text-[var(--dm-primary)] hover:underline"
                          >
                            {scrubLayer1TextEs(item.title)}
                          </Link>
                          {item.publisher && (
                            <span className="block text-[10.5px] text-[var(--dm-text-subtle)]">
                              {scrubLayer1TextEs(item.publisher)}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className="px-1.5 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-white text-[10.5px] font-medium text-[var(--dm-text-muted)]">
                            {item.kind === "federated" ? "Federado" : "Local"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">
                          {item.nodes.toLocaleString("es-BO")}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {item.datasets.toLocaleString("es-BO")}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {item.variables.toLocaleString("es-BO")}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {item.views.toLocaleString("es-BO")}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-2">
                            <div className="w-16 h-1.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] overflow-hidden">
                              <div
                                className="h-full bg-[var(--dm-primary)]"
                                style={{ width: `${Math.min(100, share)}%` }}
                              />
                            </div>
                            <span className="font-semibold text-[var(--dm-primary)] w-12 text-right">
                              {share.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Bloque 6: Grafo de relaciones entre paquetes y entidades */}
      {relGraph && relGraph.nodes.length > 0 && (
        <section
          aria-labelledby="metrics-graph-heading"
          className="editorial-sheet p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--dm-border-subtle)]">
            <div>
              <div className="editorial-kicker">
                Bloque 6 · Grafo de relaciones entre paquetes y entidades
              </div>
              <h2
                id="metrics-graph-heading"
                className="text-base font-semibold text-[var(--dm-text)] m-0"
              >
                Red de enlaces semánticos y entidades compartidas
              </h2>
              <p className="text-xs text-[var(--dm-text-muted)] mt-0.5 mb-0 tabular-nums">
                {relGraph.stats.connected_bundles} de {relGraph.stats.total_bundles} paquetes
                conectados mediante {relGraph.stats.edges_count} vínculos y{" "}
                {relGraph.stats.shared_classifications} clasificadores puente.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
              <div
                role="group"
                aria-label="Filtrar tipo de conexión en el grafo"
                className="inline-flex rounded-[4px] border border-[var(--dm-border)] overflow-hidden bg-[var(--dm-surface-low)] text-xs"
              >
                {(
                  [
                    ["all", "Todas"],
                    ["shared", "Entidades compartidas"],
                    ["direct", "Enlaces directos"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={graphFilter === mode}
                    onClick={() => setGraphFilter(mode)}
                    className={`px-2.5 py-1 font-semibold cursor-pointer border-r last:border-r-0 border-[var(--dm-border)] ${
                      graphFilter === mode
                        ? "bg-[var(--dm-primary)] text-white"
                        : "text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {relGraph.bridging_entities.length > 0 && (
                <select
                  value={bridgingFilter}
                  onChange={(e) => setBridgingFilter(e.target.value)}
                  aria-label="Filtrar grafo por entidad puente"
                  className="max-w-full min-w-0 w-full sm:w-auto px-2.5 py-1 rounded-[4px] border border-[var(--dm-border)] bg-white text-xs text-[var(--dm-text)]"
                >
                  <option value="">Todas las entidades puente</option>
                  {relGraph.bridging_entities.map((be) => (
                    <option key={be.classification_key} value={be.classification_key}>
                      {scrubLayer1TextEs(be.label)} ({be.bundle_count})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-4 items-start">
            <div className="w-full overflow-x-auto rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] p-2">
              {visibleGraphNodes.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--dm-text-muted)]">
                  Sin conexiones para el filtro seleccionado.
                </div>
              ) : (
                <svg
                  viewBox="0 0 640 380"
                  role="img"
                  aria-label="Grafo interactivo de relaciones entre paquetes de Datos Bolivia"
                  className="w-full min-w-[420px] h-auto block"
                >
                  {filteredGraphEdges.map((edge, idx) => {
                    const p1 = positionById.get(edge.source);
                    const p2 = positionById.get(edge.target);
                    if (!p1 || !p2) return null;
                    const touchesSelected =
                      !activeSelectedNodeId ||
                      edge.source === activeSelectedNodeId ||
                      edge.target === activeSelectedNodeId;
                    return (
                      <line
                        key={`${edge.source}-${edge.target}-${idx}`}
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke={
                          edge.direct_links > 0 ? "#1a4d7a" : "#007934"
                        }
                        strokeWidth={
                          touchesSelected
                            ? Math.min(3.5, 1 + Math.log2(edge.weight + 1) * 0.7)
                            : 0.75
                        }
                        strokeOpacity={touchesSelected ? 0.65 : 0.14}
                      >
                        <title>{`${edge.source} ↔ ${edge.target}: peso ${edge.weight}`}</title>
                      </line>
                    );
                  })}

                  {nodePositions.map(({ node, x, y, r }) => {
                    const isSelected = node.id === activeSelectedNodeId;
                    const isNeighbor = selectedNodeNeighbors.some(
                      (nb) => nb.neighbor.id === node.id
                    );
                    const dimmed =
                      Boolean(activeSelectedNodeId) && !isSelected && !isNeighbor;
                    return (
                      <g
                        key={node.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Paquete ${scrubLayer1TextEs(node.label)}, ${node.degree} conexiones`}
                        aria-pressed={isSelected}
                        onClick={() => setSelectedNodeId(node.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedNodeId(node.id);
                          }
                        }}
                        className="cursor-pointer focus:outline-none"
                      >
                        <circle
                          cx={x}
                          cy={y}
                          r={isSelected ? r + 2.5 : r}
                          fill={
                            isSelected
                              ? "#b13507"
                              : node.kind === "federated"
                                ? "#1a4d7a"
                                : "#007934"
                          }
                          fillOpacity={dimmed ? 0.28 : 0.92}
                          stroke="#ffffff"
                          strokeWidth={isSelected ? 2.5 : 1.5}
                        >
                          <title>{`${scrubLayer1TextEs(node.label)} (${node.degree} conexiones)`}</title>
                        </circle>
                        {(isSelected || isNeighbor || r >= 11) && (
                          <text
                            x={x}
                            y={y + r + 11}
                            textAnchor="middle"
                            fontSize="9.5"
                            fontWeight={isSelected ? 700 : 500}
                            fill={dimmed ? "var(--dm-text-subtle)" : "var(--dm-text)"}
                          >
                            {node.id}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>

            {/* Accessible Side Inspector Card */}
            <aside
              aria-label="Inspector del paquete seleccionado en el grafo"
              className="rounded-[4px] border border-[var(--dm-border)] bg-white p-3.5 space-y-3 text-xs tabular-nums"
            >
              {activeSelectedNodeId && positionById.has(activeSelectedNodeId) ? (
                (() => {
                  const sel = positionById.get(activeSelectedNodeId)!.node;
                  return (
                    <>
                      <div className="space-y-1 pb-2 border-b border-[var(--dm-border-subtle)]">
                        <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--dm-text-subtle)]">
                          Paquete seleccionado
                        </div>
                        <div className="font-semibold text-sm text-[var(--dm-primary)]">
                          {scrubLayer1TextEs(sel.label)}
                        </div>
                        <div className="text-[11px] text-[var(--dm-text-muted)]">
                          {sel.publisher ? `${scrubLayer1TextEs(sel.publisher)} · ` : ""}
                          {selectedNodeNeighbors.length} conexiones visibles ·{" "}
                          {sel.node_count} recursos
                        </div>
                        <Link
                          to={buildBundlePath(sel.id)}
                          className="inline-block pt-1 font-bold text-[var(--dm-interactive)] hover:underline"
                        >
                          Abrir paquete →
                        </Link>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-[var(--dm-text)]">
                          Paquetes vinculados ({selectedNodeNeighbors.length})
                        </div>
                        <ul className="space-y-1 max-h-56 overflow-y-auto pr-1">
                          {selectedNodeNeighbors.slice(0, 12).map((nb) => (
                            <li
                              key={nb.neighbor.id}
                              className="flex items-center justify-between gap-2 py-1 border-b border-[var(--dm-border-subtle)] last:border-b-0"
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedNodeId(nb.neighbor.id)}
                                className="text-left font-medium text-[var(--dm-primary)] hover:underline truncate cursor-pointer"
                              >
                                {scrubLayer1TextEs(nb.neighbor.label)}
                              </button>
                              <span className="shrink-0 font-mono text-[10.5px] text-[var(--dm-text-subtle)]">
                                {nb.weight}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </>
                  );
                })()
              ) : (
                <p className="text-[var(--dm-text-muted)] m-0">
                  Selecciona un nodo del grafo para inspeccionar sus paquetes conectados.
                </p>
              )}
            </aside>
          </div>

          {/* Entidades puente principales strip */}
          {relGraph.bridging_entities.length > 0 && (
            <div className="pt-2 border-t border-[var(--dm-border-subtle)] flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <span className="text-[11px] font-semibold text-[var(--dm-text-muted)]">
                Entidades puente principales:
              </span>
              {relGraph.bridging_entities.map((be) => {
                const active = bridgingFilter === be.classification_key;
                return (
                  <button
                    key={be.classification_key}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setBridgingFilter(active ? "" : be.classification_key)
                    }
                    className={`px-2.5 py-1 rounded-[3px] border text-[11px] font-semibold cursor-pointer transition-colors ${
                      active
                        ? "bg-[var(--dm-primary)] text-white border-[var(--dm-primary)]"
                        : "bg-white text-[var(--dm-primary)] border-[var(--dm-border)] hover:border-[var(--dm-interactive)]"
                    }`}
                  >
                    {scrubLayer1TextEs(be.label)} · {be.bundle_count} paquetes
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Bloque 7: Instituciones publicadoras, curadores y propietarios */}
      {instData && (
        <section
          aria-labelledby="metrics-institutions-heading"
          className="editorial-sheet p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--dm-border-subtle)]">
            <div>
              <div className="editorial-kicker">
                Bloque 7 · Instituciones, curadores y propietarios
              </div>
              <h2
                id="metrics-institutions-heading"
                className="text-base font-semibold text-[var(--dm-text)] m-0"
              >
                Productores de datos, curadores y mantenimiento de repositorios
              </h2>
              <p className="text-xs text-[var(--dm-text-muted)] mt-0.5 mb-0 tabular-nums">
                {instData.totals.unique_publishers} instituciones publicadoras ·{" "}
                {instData.totals.unique_curators} curadores y autores ·{" "}
                {instData.totals.unique_repo_owners} propietarios de repositorios.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Categoría de actores institucionales"
              className="inline-flex flex-wrap rounded-[4px] border border-[var(--dm-border)] overflow-hidden bg-[var(--dm-surface-low)] text-xs"
            >
              {(
                [
                  ["publishers", "Instituciones publicadoras"],
                  ["curators", "Curadores y autores"],
                  ["repo_owners", "Propietarios de repositorios"],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  role="tab"
                  aria-selected={authorTab === tabKey}
                  onClick={() => setAuthorTab(tabKey)}
                  className={`px-2.5 py-1.5 font-semibold cursor-pointer border-r last:border-r-0 border-[var(--dm-border)] ${
                    authorTab === tabKey
                      ? "bg-[var(--dm-primary)] text-white"
                      : "text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {authorTab !== "repo_owners" ? (
            <div className="space-y-4">
              {/* Top-8 Horizontal bar ranking */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 tabular-nums">
                {sortedInstRows.slice(0, 8).map((row) => {
                  const maxB = Math.max(
                    1,
                    ...sortedInstRows.map((r) => r.bundles_count)
                  );
                  const wPct = Math.max(6, Math.round((row.bundles_count / maxB) * 100));
                  return (
                    <div
                      key={row.name}
                      className="p-2.5 rounded-[4px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] space-y-1.5"
                    >
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--dm-primary)] truncate">
                          {scrubLayer1TextEs(row.name)}
                        </span>
                        <span className="shrink-0 font-bold text-[var(--dm-text)]">
                          {row.bundles_count} paq. · {row.nodes_count.toLocaleString("es-BO")} rec.
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-[2px] bg-white border border-[var(--dm-border-subtle)] overflow-hidden">
                        <div
                          className="h-full bg-[var(--dm-primary)]"
                          style={{ width: `${wPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Sortable table with clickable bundle chips */}
              <div
                tabIndex={0}
                role="region"
                aria-label="Tabla ordenable de instituciones y curadores"
                className="overflow-x-auto max-h-96 overflow-y-auto rounded-[4px] border border-[var(--dm-border-subtle)]"
              >
                <table className="w-full min-w-[720px] text-xs border-collapse tabular-nums">
                  <thead className="sticky top-0 bg-[var(--dm-surface-low)] z-10 border-b border-[var(--dm-border)]">
                    <tr>
                      {(
                        [
                          ["name", authorTab === "publishers" ? "Institución" : "Curador / Autor", false],
                          ["bundles_count", "Paquetes", true],
                          ["nodes_count", "Recursos", true],
                          ["datasets_count", "Datasets", true],
                          ["variables_count", "Variables", true],
                          ["effective_rows", "Filas observadas", true],
                        ] as const
                      ).map(([col, label, isNum]) => (
                        <th
                          key={col}
                          scope="col"
                          aria-sort={instSortKey === col ? instSortDir : undefined}
                          className={`p-0 font-semibold text-[var(--dm-text)] ${isNum ? "text-right" : "text-left"}`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleInstSort(col)}
                            className={`w-full px-3 py-2 inline-flex items-center gap-1 cursor-pointer hover:text-[var(--dm-primary)] ${
                              isNum ? "justify-end" : "justify-start"
                            }`}
                          >
                            <span>{label}</span>
                            <span aria-hidden="true" className="opacity-60">
                              {instSortKey === col
                                ? instSortDir === "ascending"
                                  ? "↑"
                                  : "↓"
                                : "↕"}
                            </span>
                          </button>
                        </th>
                      ))}
                      <th className="text-left px-3 py-2 font-semibold text-[var(--dm-text)]">
                        Paquetes publicados
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                    {sortedInstRows.map((row) => (
                      <tr key={row.name} className="hover:bg-[var(--dm-surface-low)]">
                        <td className="px-3 py-2 font-semibold text-[var(--dm-primary)]">
                          {row.uri ? (
                            <a
                              href={row.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:underline inline-flex items-center gap-1"
                            >
                              <span>{scrubLayer1TextEs(row.name)}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                            </a>
                          ) : (
                            scrubLayer1TextEs(row.name)
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {row.bundles_count.toLocaleString("es-BO")}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {row.nodes_count.toLocaleString("es-BO")}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {row.datasets_count.toLocaleString("es-BO")}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {row.variables_count.toLocaleString("es-BO")}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {row.effective_rows.toLocaleString("es-BO")}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            {row.bundle_slugs.slice(0, 6).map((slug) => (
                              <Link
                                key={slug}
                                to={buildBundlePath(slug)}
                                className="px-1.5 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[10.5px] font-mono text-[var(--dm-primary)]"
                              >
                                {slug}
                              </Link>
                            ))}
                            {row.bundle_slugs.length > 6 && (
                              <span className="text-[10.5px] text-[var(--dm-text-subtle)] px-1">
                                +{row.bundle_slugs.length - 6}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Tabla ordenable de propietarios de repositorios"
              className="overflow-x-auto rounded-[4px] border border-[var(--dm-border-subtle)]"
            >
              <table className="w-full min-w-[600px] text-xs border-collapse tabular-nums">
                <thead className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)]">
                  <tr>
                    {(
                      [
                        ["owner", "Propietario GitHub", false],
                        ["repos_count", "Repositorios", true],
                        ["stars_sum", "Estrellas", true],
                        ["forks_sum", "Forks", true],
                        ["release_downloads_sum", "Descargas", true],
                        ["unique_external_actors", "Actores externos", true],
                      ] as const
                    ).map(([col, label, isNum]) => (
                      <th
                        key={col}
                        scope="col"
                        aria-sort={ownerSortKey === col ? ownerSortDir : undefined}
                        className={`p-0 font-semibold text-[var(--dm-text)] ${isNum ? "text-right" : "text-left"}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleOwnerSort(col)}
                          className={`w-full px-3 py-2 inline-flex items-center gap-1 cursor-pointer hover:text-[var(--dm-primary)] ${
                            isNum ? "justify-end" : "justify-start"
                          }`}
                        >
                          <span>{label}</span>
                          <span aria-hidden="true" className="opacity-60">
                            {ownerSortKey === col
                              ? ownerSortDir === "ascending"
                                ? "↑"
                                : "↓"
                              : "↕"}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                  {sortedOwnerRows.map((owner) => (
                    <tr key={owner.owner} className="hover:bg-[var(--dm-surface-low)]">
                      <td className="px-3 py-2">
                        <a
                          href={owner.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono font-semibold text-[var(--dm-primary)] hover:underline inline-flex items-center gap-1"
                        >
                          <span>{owner.owner}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </a>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {owner.repos_count.toLocaleString("es-BO")}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {owner.stars_sum.toLocaleString("es-BO")}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {owner.forks_sum.toLocaleString("es-BO")}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {owner.release_downloads_sum.toLocaleString("es-BO")}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {owner.unique_external_actors.toLocaleString("es-BO")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
