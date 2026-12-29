import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, RotateCcw, Search, X } from "lucide-react";
import {
  describePrecomputedChartKindEs,
  ChartGalleryPreview,
} from "../components/charts/ChartGalleryPreview";
import { EcosystemUsageStrip } from "../components/EcosystemUsageStrip";
import {
  loadBoliviaDepartamentosGeo,
  type CoreCatalogData,
} from "../lib/catalogClient";
import { scrubLayer1TextEs } from "../lib/humanLabels";
import { buildCanonicalNodePath } from "../lib/routing";
import { foldSpanish } from "../lib/searchEngine";
import type {
  BoliviaDepartamentosGeo,
  CatalogNodeRow,
  ViewPreviewItem,
} from "../types/catalog";

export interface GraficasPageProps {
  catalog: CoreCatalogData;
}

const PERSONAL_CURATOR_NAMES = new Set([
  "andres chirinos",
  "mauricio foronda",
  "datos bolivia",
  "sociedatos",
  "sociest",
]);

interface EnrichedGalleryView {
  node: CatalogNodeRow;
  preview: ViewPreviewItem | undefined;
  cleanTitle: string;
  cleanSummary: string;
  hostBundleTitle: string;
  effectiveBundles: string[];
  federatedSourceLabels: string[];
  institutions: string[];
  territorialLevel: "departamento" | "municipio" | "nacional";
  territorialLabel: string;
  chartKind: string;
  isCross: boolean;
  searchHaystack: string;
}

export function GraficasPage({ catalog }: GraficasPageProps) {
  const [params, setParams] = useSearchParams();
  const [qInput, setQInput] = useState(() => params.get("q") || "");
  const [bundleFilter, setBundleFilter] = useState(
    () => params.get("bundle") || ""
  );
  const [instFilter, setInstFilter] = useState(() => params.get("inst") || "");
  const [kindFilter, setKindFilter] = useState(() => params.get("kind") || "");
  const [levelFilter, setLevelFilter] = useState(
    () => params.get("level") || ""
  );

  const [departamentosGeo, setDepartamentosGeo] =
    useState<BoliviaDepartamentosGeo | null>(null);

  const searchStr = params.toString();
  useEffect(() => {
    const sp = new URLSearchParams(searchStr);
    setQInput(sp.get("q") || "");
    setBundleFilter(sp.get("bundle") || "");
    setInstFilter(sp.get("inst") || "");
    setKindFilter(sp.get("kind") || "");
    setLevelFilter(sp.get("level") || "");
  }, [searchStr]);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title = "Gráficas precalculadas | Datos Bolivia";
    }
  }, []);

  // Progressively load 128 KB 9-department polygons for `map` gallery card previews
  useEffect(() => {
    let cancelled = false;
    loadBoliviaDepartamentosGeo(catalog.manifest)
      .then((geo) => {
        if (!cancelled && geo && Array.isArray(geo.features) && geo.features.length >= 9) {
          setDepartamentosGeo(geo);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [catalog.manifest]);

  const bundlesBySlug = useMemo(
    () => new Map(catalog.bundles.map((b) => [b.bundle_slug, b])),
    [catalog.bundles]
  );

  const enrichedViews: EnrichedGalleryView[] = useMemo(() => {
    const views = catalog.nodes.filter((n) => n.okf_type === "View");
    const previewItems = catalog.viewPreviews?.items;
    const byNodeMap = catalog.attributionsIndex?.by_node;
    const byBundleMap = catalog.attributionsIndex?.by_bundle;
    return views.map((node) => {
      const preview =
        previewItems && Object.hasOwn(previewItems, node.node_key)
          ? previewItems[node.node_key]
          : undefined;
      const cleanTitle = scrubLayer1TextEs(node.title) || node.concept_id;
      const cleanSummary = scrubLayer1TextEs(node.summary);
      const hostBundleTitle =
        scrubLayer1TextEs(bundlesBySlug.get(node.bundle_slug)?.title) ||
        node.bundle_slug;

      const effectiveBundles = Array.from(
        new Set(
          [node.bundle_slug, ...(preview?.source_bundle_slugs ?? [])].filter(
            (s): s is string => Boolean(s && s.trim())
          )
        )
      );

      const federatedSourceLabels = effectiveBundles
        .filter((slug) => slug !== node.bundle_slug)
        .map(
          (slug) =>
            scrubLayer1TextEs(bundlesBySlug.get(slug)?.title) || slug
        );

      const rawAttrs = [
        ...(byNodeMap && Object.hasOwn(byNodeMap, node.node_key)
          ? byNodeMap[node.node_key]?.attributions ?? []
          : []),
        ...effectiveBundles.flatMap((slug) =>
          byBundleMap && Object.hasOwn(byBundleMap, slug)
            ? byBundleMap[slug] ?? []
            : []
        ),
      ];
      const cleanedAttrs = Array.from(
        new Set(
          rawAttrs
            .map((a) => scrubLayer1TextEs(a.name).trim())
            .filter(Boolean)
        )
      );
      const officialAttrs = cleanedAttrs.filter(
        (name) => !PERSONAL_CURATOR_NAMES.has(foldSpanish(name))
      );
      const institutions =
        officialAttrs.length > 0
          ? officialAttrs
          : cleanedAttrs.length > 0
            ? cleanedAttrs
            : [hostBundleTitle];

      const mapLevel = preview?.map_level ?? null;
      const territorialLevel: "departamento" | "municipio" | "nacional" =
        mapLevel === "departamento"
          ? "departamento"
          : mapLevel === "municipio"
            ? "municipio"
            : "nacional";

      const territorialLabel =
        territorialLevel === "departamento"
          ? "Nacional · 9 departamentos"
          : territorialLevel === "municipio"
            ? "Municipal · Bolivia"
            : "Nacional · Bolivia";

      const chartKind = preview?.chart_kind || "hbar";
      const isCross = Boolean(
        (preview?.source_node_keys && preview.source_node_keys.length > 1) ||
          node.node_key.includes("cruce_")
      );

      const bundleTitlesAndSlugs = effectiveBundles
        .map((slug) => `${slug} ${bundlesBySlug.get(slug)?.title || ""}`)
        .join(" ");
      const previewLabels = [
        ...(preview?.bars?.map((b) => b.label) ?? []),
        ...(preview?.series?.map((s) => s.name) ?? []),
        ...(preview?.slices?.map((s) => s.label) ?? []),
      ].join(" ");

      const searchHaystack = foldSpanish(
        `${cleanTitle} ${cleanSummary} ${bundleTitlesAndSlugs} ${institutions.join(
          " "
        )} ${territorialLabel} ${node.tags_pipe} ${previewLabels}`
      );

      return {
        node,
        preview,
        cleanTitle,
        cleanSummary,
        hostBundleTitle,
        effectiveBundles,
        federatedSourceLabels,
        institutions,
        territorialLevel,
        territorialLabel,
        chartKind,
        isCross,
        searchHaystack,
      };
    });
  }, [
    bundlesBySlug,
    catalog.attributionsIndex,
    catalog.nodes,
    catalog.viewPreviews?.items,
  ]);

  const bundleOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of enrichedViews) {
      for (const slug of item.effectiveBundles) {
        counts.set(slug, (counts.get(slug) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([slug, count]) => ({
        slug,
        label: scrubLayer1TextEs(bundlesBySlug.get(slug)?.title) || slug,
        count,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, "es-BO"));
  }, [bundlesBySlug, enrichedViews]);

  const institutionOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of enrichedViews) {
      for (const inst of item.institutions) {
        counts.set(inst, (counts.get(inst) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, "es-BO"));
  }, [enrichedViews]);

  const filteredViews = useMemo(() => {
    const foldedQ = foldSpanish(qInput.trim().slice(0, 140));
    const tokens = foldedQ ? foldedQ.split(/\s+/).filter(Boolean) : [];
    const foldedBundle = foldSpanish(bundleFilter.trim());
    const foldedInst = foldSpanish(instFilter.trim());
    const foldedKind = foldSpanish(kindFilter.trim());
    const foldedLevel = foldSpanish(levelFilter.trim());

    return enrichedViews.filter((item) => {
      if (
        foldedBundle &&
        !item.effectiveBundles.some((s) => foldSpanish(s) === foldedBundle)
      ) {
        return false;
      }
      if (
        foldedInst &&
        !item.institutions.some((i) => foldSpanish(i) === foldedInst)
      ) {
        return false;
      }
      if (foldedKind) {
        if (foldedKind === "hbar" || foldedKind === "bar") {
          if (item.chartKind !== "hbar" && item.chartKind !== "bar") return false;
        } else if (foldSpanish(item.chartKind) !== foldedKind) {
          return false;
        }
      }
      if (foldedLevel && item.territorialLevel !== foldedLevel) {
        return false;
      }
      if (tokens.length === 0) return true;
      return tokens.every((tok) => item.searchHaystack.includes(tok));
    });
  }, [
    bundleFilter,
    enrichedViews,
    instFilter,
    kindFilter,
    levelFilter,
    qInput,
  ]);

  const commitFilters = (patch: {
    q?: string;
    bundle?: string;
    inst?: string;
    kind?: string;
    level?: string;
  }) => {
    const nextQ = patch.q !== undefined ? patch.q : qInput;
    const nextBundle = patch.bundle !== undefined ? patch.bundle : bundleFilter;
    const nextInst = patch.inst !== undefined ? patch.inst : instFilter;
    const nextKind = patch.kind !== undefined ? patch.kind : kindFilter;
    const nextLevel = patch.level !== undefined ? patch.level : levelFilter;

    const nextParams = new URLSearchParams(params);
    if (nextQ) nextParams.set("q", nextQ);
    else nextParams.delete("q");

    if (nextBundle) nextParams.set("bundle", nextBundle);
    else nextParams.delete("bundle");

    if (nextInst) nextParams.set("inst", nextInst);
    else nextParams.delete("inst");

    if (nextKind) nextParams.set("kind", nextKind);
    else nextParams.delete("kind");

    if (nextLevel) nextParams.set("level", nextLevel);
    else nextParams.delete("level");

    flushSync(() => {
      setQInput(nextQ);
      setBundleFilter(nextBundle);
      setInstFilter(nextInst);
      setKindFilter(nextKind);
      setLevelFilter(nextLevel);
      setParams(nextParams, { replace: true, flushSync: true });
    });
  };

  const resetFilters = () => {
    flushSync(() => {
      setQInput("");
      setBundleFilter("");
      setInstFilter("");
      setKindFilter("");
      setLevelFilter("");
      setParams(new URLSearchParams(), { replace: true, flushSync: true });
    });
  };

  const hasActiveFilters = Boolean(
    qInput.trim() || bundleFilter || instFilter || kindFilter || levelFilter
  );

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      <header className="editorial-sheet p-5 sm:p-7 space-y-4 min-w-0 max-w-full">
        <div className="flex flex-wrap items-end justify-between gap-4 min-w-0">
          <div className="space-y-1.5 max-w-3xl min-w-0">
            <div className="editorial-kicker">
              Series históricas y cartografía precalculadas · Datos públicos abiertos
            </div>
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--dm-primary)] m-0">
              Gráficas
            </h1>
            <p className="text-sm text-[var(--dm-text-muted)] leading-relaxed m-0">
              Explora{" "}
              <span className="tabular-nums font-semibold text-[var(--dm-primary)]">
                {enrichedViews.length}
              </span>{" "}
              gráficas interactivas y mapas coropléticos departamentales y municipales
              compilados a partir de paquetes públicos con fuente oficial verificada.
            </p>
          </div>
          <Link
            to="/laboratorio"
            className="min-h-[36px] px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] inline-flex items-center transition-colors shrink-0"
          >
            Cruzar en Laboratorio SQL →
          </Link>
        </div>

        {/* Synchronous Filter Bar (`w-full sm:w-auto sm:max-w-[240px] max-w-full min-w-0 truncate` for 390x844 mobile!) */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[var(--dm-border-subtle)] min-w-0 max-w-full">
          <div className="relative w-full sm:flex-1 sm:min-w-[220px] min-w-0 max-w-full">
            <Search
              className="w-4 h-4 text-[var(--dm-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={qInput}
              onChange={(e) => commitFilters({ q: e.target.value })}
              aria-label="Buscar gráficas precalculadas"
              placeholder="Buscar por indicador, paquete, departamento, municipio o institución..."
              className="w-full max-w-full min-w-0 pl-9 pr-8 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-sm focus:outline-none focus:border-[var(--dm-interactive)]"
            />
            {qInput && (
              <button
                type="button"
                onClick={() => commitFilters({ q: "" })}
                aria-label="Limpiar búsqueda de gráficas"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <select
            value={bundleFilter}
            onChange={(e) => commitFilters({ bundle: e.target.value })}
            aria-label="Filtrar gráficas por paquete"
            className="w-full sm:w-auto sm:max-w-[230px] max-w-full min-w-0 truncate px-3 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs sm:text-sm text-[var(--dm-primary)]"
          >
            <option value="">Todos los paquetes ({bundleOptions.length})</option>
            {bundleOptions.map((opt) => (
              <option key={opt.slug} value={opt.slug}>
                {opt.label} ({opt.count})
              </option>
            ))}
          </select>

          <select
            value={instFilter}
            onChange={(e) => commitFilters({ inst: e.target.value })}
            aria-label="Filtrar gráficas por institución"
            className="w-full sm:w-auto sm:max-w-[220px] max-w-full min-w-0 truncate px-3 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs sm:text-sm text-[var(--dm-primary)]"
          >
            <option value="">
              Todas las instituciones ({institutionOptions.length})
            </option>
            {institutionOptions.map((opt) => (
              <option key={opt.name} value={opt.name}>
                {opt.name} ({opt.count})
              </option>
            ))}
          </select>

          <select
            value={kindFilter}
            onChange={(e) => commitFilters({ kind: e.target.value })}
            aria-label="Filtrar por tipo de gráfica"
            className="w-full sm:w-auto sm:max-w-[190px] max-w-full min-w-0 truncate px-3 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs sm:text-sm text-[var(--dm-primary)]"
          >
            <option value="">Todos los tipos</option>
            <option value="line">Serie temporal</option>
            <option value="area">Área histórica</option>
            <option value="hbar">Ranking / Barras</option>
            <option value="map">Mapa coroplético</option>
            <option value="scatter">Dispersión</option>
            <option value="donut">Composición</option>
          </select>

          <select
            value={levelFilter}
            onChange={(e) => commitFilters({ level: e.target.value })}
            aria-label="Filtrar por nivel territorial"
            className="w-full sm:w-auto sm:max-w-[190px] max-w-full min-w-0 truncate px-3 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs sm:text-sm text-[var(--dm-primary)]"
          >
            <option value="">Toda cobertura territorial</option>
            <option value="nacional">Nacional / Sectorial</option>
            <option value="departamento">Departamental (9 depts.)</option>
            <option value="municipio">Municipal (343 munis.)</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-[36px] px-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Limpiar filtros</span>
            </button>
          )}
        </div>

        {hasActiveFilters && (
          <div className="text-xs text-[var(--dm-text-muted)] tabular-nums">
            Mostrando{" "}
            <strong className="text-[var(--dm-primary)]">
              {filteredViews.length}
            </strong>{" "}
            de {enrichedViews.length} gráficas precalculadas.
          </div>
        )}
      </header>

      {filteredViews.length === 0 ? (
        <div className="editorial-sheet p-8 text-center space-y-3">
          <p className="text-sm text-[var(--dm-text-muted)] m-0">
            No se encontraron gráficas precalculadas para los criterios seleccionados.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="min-h-[36px] px-3.5 py-2 rounded-[3px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Limpiar filtros</span>
          </button>
        </div>
      ) : (
        <section
          aria-label="Galería de gráficas precalculadas"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 min-w-0 max-w-full"
        >
          {filteredViews.map((item) => (
            <article
              key={item.node.node_key}
              className="editorial-sheet hover:border-[var(--dm-interactive)] transition-colors flex flex-col justify-between overflow-hidden min-w-0 max-w-full"
            >
              <Link
                to={buildCanonicalNodePath(item.node)}
                className="group flex flex-col justify-between flex-1 h-full min-w-0 max-w-full"
              >
                <div className="p-4 sm:p-5 pb-3 space-y-2 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-[11px] min-w-0">
                    <span className="uppercase tracking-wider font-bold text-[var(--dm-accent)] shrink-0">
                      {describePrecomputedChartKindEs(
                        item.preview?.chart_kind,
                        item.preview?.map_level,
                        item.isCross
                      )}
                    </span>
                    <span className="text-[var(--dm-text-subtle)] truncate min-w-0">
                      {item.territorialLabel}
                    </span>
                  </div>

                  <h2 className="font-editorial text-lg leading-snug font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] transition-colors m-0">
                    {item.cleanTitle}
                  </h2>

                  <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed m-0">
                    {item.cleanSummary}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] min-w-0">
                    <span className="px-2 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] font-semibold text-[var(--dm-primary)] truncate max-w-full">
                      Paquete: {item.hostBundleTitle}
                    </span>
                    {item.federatedSourceLabels.map((fedLbl) => (
                      <span
                        key={fedLbl}
                        className="px-2 py-0.5 rounded-[2px] border border-[#bfd4f2] bg-[#eef3ff] font-semibold text-[var(--dm-primary)] truncate max-w-full"
                      >
                        Federado: {fedLbl}
                      </span>
                    ))}
                    {item.institutions[0] &&
                      item.institutions[0] !== item.hostBundleTitle && (
                        <span className="text-[var(--dm-text-muted)] truncate max-w-full">
                          Fuente: {item.institutions[0]}
                        </span>
                      )}
                  </div>
                </div>

                <ChartGalleryPreview
                  preview={item.preview}
                  title={item.cleanTitle}
                  departamentosGeo={departamentosGeo}
                />

                <div className="px-4 sm:px-5 py-2.5 bg-[var(--dm-surface-low)] border-t border-[var(--dm-border-subtle)] flex items-center justify-between gap-2 text-[11px] text-[var(--dm-text-muted)]">
                  <span className="truncate">
                    Gráfico · Mapa · Tabla · Fuentes · Descargar
                  </span>
                  <span className="font-bold text-[var(--dm-interactive)] inline-flex items-center gap-1 shrink-0">
                    <span>Abrir gráfica</span>
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            </article>
          ))}
        </section>
      )}

      {catalog.usageMetrics && (
        <div className="pt-4">
          <EcosystemUsageStrip usage={catalog.usageMetrics} showChart />
        </div>
      )}
    </div>
  );
}

export default GraficasPage;
