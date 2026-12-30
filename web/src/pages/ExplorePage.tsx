import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Filter,
  FolderOpen,
  RotateCcw,
  Search,
  UserCheck,
  X,
} from "lucide-react";
import { loadDocLabelsIndex, type CoreCatalogData } from "../lib/catalogClient";
import {
  describeEntityTypeEs,
  describeLifecycleEs,
  describePeriodicityEs,
  describeRoleEs,
  scrubLayer1TextEs,
} from "../lib/humanLabels";
import { buildBundlePath } from "../lib/routing";
import { foldSpanish, type CatalogSearchEngine } from "../lib/searchEngine";
import { buildNodeQualityVolumeLineEs } from "../lib/volumeQuality";
import { GovernanceBadges } from "../components/GovernanceBadges";
import { PreprocessedPaperChart } from "../components/PreprocessedPaperChart";

interface ExplorePageProps {
  catalog: CoreCatalogData;
  searchEngine: CatalogSearchEngine;
  embeddedInCatalogo?: boolean;
  hydrationVersion?: number;
}

function FacetSection({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details open={defaultOpen} className="group pt-2.5 border-t border-[var(--dm-border-subtle)] first:border-t-0 first:pt-0">
      <summary className="list-none flex items-center justify-between gap-2 cursor-pointer text-xs font-bold uppercase tracking-wider text-[var(--dm-primary)] py-1">
        <span>{title}</span>
        <ChevronDown
          className="w-3.5 h-3.5 text-[var(--dm-text-muted)] transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="pt-2 space-y-2.5">{children}</div>
    </details>
  );
}

function FacetOptionList({
  title,
  entries,
  selected,
  formatLabel,
  maxItems = 10,
  onSelect,
}: {
  title?: string;
  entries: Record<string, number>;
  selected: string;
  formatLabel?: (key: string) => string;
  maxItems?: number;
  onSelect: (key: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const sorted = useMemo(
    () =>
      Object.entries(entries)
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")),
    [entries]
  );

  if (sorted.length === 0) return null;
  const visible = expanded ? sorted : sorted.slice(0, maxItems);

  return (
    <div className="space-y-1">
      {title && (
        <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-text-subtle)]">
          {title}
        </div>
      )}
      <div className="space-y-0.5">
        {visible.map(([key, count]) => {
          const active = selected === key;
          const label = formatLabel ? formatLabel(key) : key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(active ? "" : key)}
              className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-[2px] text-xs text-left transition-colors cursor-pointer min-w-0 ${
                active
                  ? "bg-[var(--dm-interactive)] text-white font-bold"
                  : "text-[var(--dm-text)] hover:bg-[var(--dm-surface-low)]"
              }`}
            >
              <span className="truncate min-w-0">{label}</span>
              <span
                className={`text-[11px] shrink-0 tabular-nums ${
                  active ? "text-[#dce8ff]" : "text-[var(--dm-text-subtle)]"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>
      {sorted.length > maxItems && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-[11px] font-bold text-[var(--dm-interactive)] hover:underline px-2 pt-0.5 cursor-pointer"
        >
          {expanded ? "Mostrar menos" : `Ver todos (${sorted.length})`}
        </button>
      )}
    </div>
  );
}

function QualityCheckbox({
  label,
  count,
  checked,
  onChange,
}: {
  label: string;
  count: number;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 px-2 py-1 rounded-[2px] hover:bg-[var(--dm-surface-low)] text-xs cursor-pointer">
      <span className="inline-flex items-center gap-2 min-w-0">
        <input
          type="checkbox"
          checked={checked}
          onChange={onChange}
          className="accent-[var(--dm-interactive)] rounded-[2px]"
        />
        <span className="truncate text-[var(--dm-text)]">{label}</span>
      </span>
      <span className="text-[11px] text-[var(--dm-text-subtle)] tabular-nums shrink-0">
        {count}
      </span>
    </label>
  );
}

export function ExplorePage({
  catalog,
  searchEngine,
  embeddedInCatalogo = false,
  hydrationVersion = 0,
}: ExplorePageProps) {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const bundleSlug = params.get("bundle") || "";
  const entityType = params.get("type") || "";
  const author = params.get("author") || "";
  const role = params.get("role") || "";
  const tag = params.get("tag") || "";
  const lifecycle = params.get("lifecycle") || "";
  const periodicity = params.get("periodicity") || "";
  const yearFromRaw = params.get("from") || "";
  const yearToRaw = params.get("to") || "";
  const yearFrom = /^\d{4}$/.test(yearFromRaw) ? Number(yearFromRaw) : undefined;
  const yearTo = /^\d{4}$/.test(yearToRaw) ? Number(yearToRaw) : undefined;
  const hasContract = params.get("contract") === "1";
  const directOpen = params.get("direct") === "1";
  const cryptoVerified = params.get("signed") === "1";
  const onlyProfiled = params.get("profile") === "1";
  const onlyDriftOk = params.get("nodrift") === "1";
  const onlyDownloadable = params.get("download") === "1";
  const onlySchemaDoc = params.get("schema") === "1";
  const sortBy = (params.get("sort") || "relevancia") as
    | "relevancia"
    | "volumen"
    | "calidad";

  const EXPLORE_PAGE_SIZE = 36;
  const [qInput, setQInput] = useState(q);
  const deferredQ = useDeferredValue(qInput);
  const effectiveQ = qInput.trim() === "" ? "" : deferredQ;
  const [visibleCount, setVisibleCount] = useState(EXPLORE_PAGE_SIZE);
  const [aliasTick, setAliasTick] = useState(0);
  const [shouldHydrateAliases, setShouldHydrateAliases] = useState(
    () => q.trim().length >= 2
  );
  const [bundleFilterQuery, setBundleFilterQuery] = useState("");
  const [authorFilterQuery, setAuthorFilterQuery] = useState("");

  useEffect(() => {
    setQInput(q);
    if (q.trim().length >= 2) {
      setShouldHydrateAliases(true);
    }
  }, [q]);

  useEffect(() => {
    setVisibleCount(EXPLORE_PAGE_SIZE);
  }, [
    effectiveQ,
    bundleSlug,
    entityType,
    author,
    role,
    tag,
    lifecycle,
    periodicity,
    yearFrom,
    yearTo,
    hasContract,
    directOpen,
    cryptoVerified,
    onlyProfiled,
    onlyDriftOk,
    onlyDownloadable,
    onlySchemaDoc,
    sortBy,
  ]);

  useEffect(() => {
    if (!shouldHydrateAliases) return;
    let cancelled = false;
    let throttleTimer: number | null = null;

    void loadDocLabelsIndex(catalog.manifest, (batchAliases) => {
      searchEngine.hydrateNodeAliases(batchAliases, { rebuildMiniSearch: false });
      if (!cancelled && throttleTimer === null) {
        throttleTimer = window.setTimeout(() => {
          throttleTimer = null;
          if (!cancelled) setAliasTick((n) => n + 1);
        }, 200);
      }
    })
      .then((allAliases) => {
        if (throttleTimer !== null) {
          window.clearTimeout(throttleTimer);
          throttleTimer = null;
        }
        searchEngine.hydrateNodeAliases(allAliases, { rebuildMiniSearch: true });
        if (!cancelled) setAliasTick((n) => n + 1);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      if (throttleTimer !== null) {
        window.clearTimeout(throttleTimer);
      }
    };
  }, [catalog.manifest, searchEngine, shouldHydrateAliases]);

  const bundlesBySlug = useMemo(
    () => new Map(catalog.bundles.map((b) => [b.bundle_slug, b])),
    [catalog.bundles]
  );

  const setParam = (key: string, val: string, replace = true) => {
    const next = new URLSearchParams(params);
    if (val) next.set(key, val);
    else next.delete(key);
    setParams(next, { replace });
  };

  const updateSearchQuery = (val: string) => {
    setQInput(val);
    if (val.trim().length >= 2) {
      setShouldHydrateAliases(true);
    }
    const next = new URLSearchParams(params);
    if (val) next.set("q", val);
    else next.delete("q");
    setParams(next, { replace: true });
  };

  const resetFilters = () => {
    setQInput("");
    setBundleFilterQuery("");
    setAuthorFilterQuery("");
    const next = new URLSearchParams();
    const currentTab = params.get("tab");
    if (currentTab && currentTab !== "paquetes") {
      next.set("tab", currentTab);
    }
    setParams(next, { replace: true });
  };

  const engineRevision = searchEngine.revision;

  const { hits, facets, total } = useMemo(
    () =>
      searchEngine.search(effectiveQ, {
        kind: "concept",
        bundleSlug: bundleSlug || undefined,
        entityType: entityType || undefined,
        author: author || undefined,
        role: role || undefined,
        tag: tag || undefined,
        lifecycle: lifecycle || undefined,
        periodicity: periodicity || undefined,
        yearFrom,
        yearTo,
        hasContract: hasContract || undefined,
        directL0: directOpen || undefined,
        cryptoVerified: cryptoVerified || undefined,
      }),
    [
      aliasTick,
      author,
      bundleSlug,
      cryptoVerified,
      effectiveQ,
      directOpen,
      engineRevision,
      entityType,
      hasContract,
      hydrationVersion,
      lifecycle,
      periodicity,
      role,
      searchEngine,
      tag,
      yearFrom,
      yearTo,
    ]
  );

  const volumeByNode = catalog.volumeQuality?.by_node;

  const { qualityCounts, displayHits } = useMemo(() => {
    let profiledCount = 0;
    let driftOkCount = 0;
    let downloadCount = 0;
    let schemaCount = 0;

    const getMetrics = (hit: (typeof hits)[number]) => {
      const key = hit.node?.node_key;
      const vq = key && volumeByNode && Object.hasOwn(volumeByNode, key) ? volumeByNode[key] : undefined;
      const hasProfile = vq ? vq.has_observed_profile : false;
      const driftOk = vq ? vq.drift_ok : hit.drift_bucket === "ok";
      const hasDownload = vq ? vq.has_verified_download : hit.node?.access_tier_hint === "L0";
      const hasSchema = vq ? vq.has_schema : false;
      const rows = vq?.effective_rows ?? 0;
      const score =
        vq?.quality_score ??
        (Number(hasProfile) + Number(driftOk) + Number(hasDownload) + Number(hasSchema));
      return { vq, hasProfile, driftOk, hasDownload, hasSchema, rows, score };
    };

    const filtered: Array<{ hit: (typeof hits)[number]; rows: number; score: number }> = [];
    for (const hit of hits) {
      const m = getMetrics(hit);
      if (m.hasProfile) profiledCount += 1;
      if (m.driftOk) driftOkCount += 1;
      if (m.hasDownload) downloadCount += 1;
      if (m.hasSchema) schemaCount += 1;

      if (onlyProfiled && !m.hasProfile) continue;
      if (onlyDriftOk && !m.driftOk) continue;
      if (onlyDownloadable && !m.hasDownload) continue;
      if (onlySchemaDoc && !m.hasSchema) continue;
      filtered.push({ hit, rows: m.rows, score: m.score });
    }

    if (sortBy === "volumen") {
      filtered.sort((a, b) => b.rows - a.rows || b.score - a.score);
    } else if (sortBy === "calidad") {
      filtered.sort((a, b) => b.score - a.score || b.rows - a.rows);
    }

    return {
      qualityCounts: {
        profiled: profiledCount,
        driftOk: driftOkCount,
        download: downloadCount,
        schema: schemaCount,
      },
      displayHits: filtered.map((x) => x.hit),
    };
  }, [hits, onlyDownloadable, onlyDriftOk, onlyProfiled, onlySchemaDoc, sortBy, volumeByNode]);

  const filteredBundleFacets = useMemo(() => {
    const needle = foldSpanish(bundleFilterQuery.trim());
    if (!needle) return facets.bundle_slug;
    const out: Record<string, number> = {};
    for (const [slug, count] of Object.entries(facets.bundle_slug)) {
      const title = bundlesBySlug.get(slug)?.title || slug;
      if (foldSpanish(`${title} ${slug}`).includes(needle)) {
        out[slug] = count;
      }
    }
    return out;
  }, [bundleFilterQuery, bundlesBySlug, facets.bundle_slug]);

  const filteredAuthorFacets = useMemo(() => {
    const needle = foldSpanish(authorFilterQuery.trim());
    if (!needle) return facets.authors;
    const out: Record<string, number> = {};
    for (const [name, count] of Object.entries(facets.authors)) {
      if (foldSpanish(name).includes(needle)) {
        out[name] = count;
      }
    }
    return out;
  }, [authorFilterQuery, facets.authors]);

  const activeChips: Array<{ key: string; label: string }> = [
    bundleSlug
      ? {
          key: "bundle",
          label: `Paquete: ${scrubLayer1TextEs(bundlesBySlug.get(bundleSlug)?.title) || bundleSlug}`,
        }
      : null,
    entityType ? { key: "type", label: `Tipo: ${describeEntityTypeEs(entityType)}` } : null,
    author ? { key: "author", label: `Institución: ${author}` } : null,
    role ? { key: "role", label: `Rol: ${describeRoleEs(role)}` } : null,
    tag ? { key: "tag", label: `Tema: ${tag}` } : null,
    lifecycle
      ? { key: "lifecycle", label: `Vigencia: ${describeLifecycleEs(lifecycle)}` }
      : null,
    periodicity
      ? { key: "periodicity", label: `Periodicidad: ${describePeriodicityEs(periodicity)}` }
      : null,
    yearFrom !== undefined ? { key: "from", label: `Desde ${yearFrom}` } : null,
    yearTo !== undefined ? { key: "to", label: `Hasta ${yearTo}` } : null,
    onlyProfiled ? { key: "profile", label: "Perfil observado" } : null,
    onlyDriftOk ? { key: "nodrift", label: "Sin deriva detectada" } : null,
    onlyDownloadable ? { key: "download", label: "Descarga verificada" } : null,
    onlySchemaDoc ? { key: "schema", label: "Esquema documentado" } : null,
    hasContract ? { key: "contract", label: "Con diccionario de variables" } : null,
    directOpen ? { key: "direct", label: "Descarga abierta directa" } : null,
    cryptoVerified ? { key: "signed", label: "Verificado con firma digital" } : null,
  ].filter((x): x is { key: string; label: string } => x !== null);

  const hasFilters = Boolean(qInput.trim() || activeChips.length > 0);

  return (
    <div className="space-y-5">
      {!embeddedInCatalogo && (
        <div className="pb-3 border-b border-[var(--dm-border)]">
          <div className="editorial-kicker">Búsqueda transversal de recursos públicos</div>
          <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)] mt-0.5">
            Conceptos del catálogo
          </h1>
        </div>
      )}

      {/* Primary concept search bar — strictly FIRST search input in <main> across desktop and mobile */}
      <div className="relative">
        <Search
          className="w-4 h-4 text-[var(--dm-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2"
          aria-hidden="true"
        />
        <input
          id="main-search-input"
          type="search"
          value={qInput}
          onChange={(e) => updateSearchQuery(e.target.value)}
          aria-label="Buscar conceptos por título, alias, institución o tema"
          placeholder="Buscar entre todos los conceptos, conjuntos de datos, clasificadores o gráficas..."
          className="w-full pl-10 pr-9 py-2.5 rounded-[3px] border border-[var(--dm-border)] bg-white text-sm focus:outline-none focus:border-[var(--dm-interactive)]"
        />
        {qInput && (
          <button
            type="button"
            onClick={() => updateSearchQuery("")}
            aria-label="Limpiar texto de búsqueda"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        {/* Lateral Facets Sidebar: Paquete, Tipo de concepto, Institución fuente, Cobertura */}
        <aside
          aria-label="Filtros de conceptos"
          className="lg:col-span-1 editorial-sheet p-4 space-y-3"
        >
          <div className="flex items-center justify-between pb-2 border-b border-[var(--dm-border-subtle)]">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--dm-primary)] flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-[var(--dm-accent)]" aria-hidden="true" />
              <span>Filtros</span>
            </h2>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Limpiar filtros</span>
              </button>
            )}
          </div>

          <FacetSection title="Calidad de datos" defaultOpen>
            <div className="space-y-1">
              <QualityCheckbox
                label="Perfil observado"
                count={qualityCounts.profiled}
                checked={onlyProfiled}
                onChange={() => setParam("profile", onlyProfiled ? "" : "1", false)}
              />
              <QualityCheckbox
                label="Sin deriva detectada"
                count={qualityCounts.driftOk}
                checked={onlyDriftOk}
                onChange={() => setParam("nodrift", onlyDriftOk ? "" : "1", false)}
              />
              <QualityCheckbox
                label="Descarga verificada"
                count={qualityCounts.download}
                checked={onlyDownloadable}
                onChange={() => setParam("download", onlyDownloadable ? "" : "1", false)}
              />
              <QualityCheckbox
                label="Esquema documentado"
                count={qualityCounts.schema}
                checked={onlySchemaDoc}
                onChange={() => setParam("schema", onlySchemaDoc ? "" : "1", false)}
              />
            </div>
          </FacetSection>

          <FacetSection title="Paquete" defaultOpen>
            <input
              type="search"
              value={bundleFilterQuery}
              onChange={(e) => setBundleFilterQuery(e.target.value)}
              placeholder="Filtrar paquetes..."
              aria-label="Filtrar lista de paquetes"
              className="w-full px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs focus:outline-none focus:border-[var(--dm-interactive)]"
            />
            <FacetOptionList
              entries={filteredBundleFacets}
              selected={bundleSlug}
              maxItems={8}
              formatLabel={(slug) =>
                scrubLayer1TextEs(bundlesBySlug.get(slug)?.title) || slug
              }
              onSelect={(val) => setParam("bundle", val, false)}
            />
          </FacetSection>

          <FacetSection title="Tipo de concepto" defaultOpen>
            <FacetOptionList
              entries={facets.entity_type}
              selected={entityType}
              maxItems={10}
              formatLabel={describeEntityTypeEs}
              onSelect={(val) => setParam("type", val, false)}
            />
          </FacetSection>

          <FacetSection title="Institución fuente" defaultOpen>
            <div className="relative">
              <UserCheck
                className="w-3.5 h-3.5 text-[var(--dm-text-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={authorFilterQuery}
                onChange={(e) => setAuthorFilterQuery(e.target.value)}
                placeholder="Buscar institución..."
                aria-label="Filtrar instituciones fuente"
                className="w-full pl-8 pr-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs focus:outline-none focus:border-[var(--dm-interactive)]"
              />
            </div>
            <FacetOptionList
              entries={filteredAuthorFacets}
              selected={author}
              maxItems={8}
              onSelect={(val) => setParam("author", val, false)}
            />
            <FacetOptionList
              title="Rol documental"
              entries={facets.roles}
              selected={role}
              formatLabel={describeRoleEs}
              onSelect={(val) => setParam("role", val, false)}
            />
          </FacetSection>

          <FacetSection title="Cobertura y actualización" defaultOpen={false}>
            <FacetOptionList
              title="Estado de la serie"
              entries={facets.lifecycle_state}
              selected={lifecycle}
              formatLabel={describeLifecycleEs}
              onSelect={(val) => setParam("lifecycle", val, false)}
            />
            <FacetOptionList
              title="Periodicidad"
              entries={facets.periodicity}
              selected={periodicity}
              formatLabel={describePeriodicityEs}
              onSelect={(val) => setParam("periodicity", val, false)}
            />
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-text-subtle)] flex items-center gap-1">
                <Calendar className="w-3 h-3" aria-hidden="true" />
                <span>Rango temporal</span>
                {facets.year_bounds.min && facets.year_bounds.max && (
                  <span className="font-mono font-normal tabular-nums">
                    ({facets.year_bounds.min}–{facets.year_bounds.max})
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min={1900}
                  max={2100}
                  value={yearFromRaw}
                  onChange={(e) => setParam("from", e.target.value, true)}
                  placeholder={facets.year_bounds.min ? String(facets.year_bounds.min) : "Desde"}
                  aria-label="Año desde"
                  className="w-full px-2 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs font-mono tabular-nums focus:outline-none focus:border-[var(--dm-interactive)]"
                />
                <input
                  type="number"
                  min={1900}
                  max={2100}
                  value={yearToRaw}
                  onChange={(e) => setParam("to", e.target.value, true)}
                  placeholder={facets.year_bounds.max ? String(facets.year_bounds.max) : "Hasta"}
                  aria-label="Año hasta"
                  className="w-full px-2 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs font-mono tabular-nums focus:outline-none focus:border-[var(--dm-interactive)]"
                />
              </div>
            </div>
            <div className="space-y-1 pt-1">
              <QualityCheckbox
                label="Con diccionario de variables"
                count={facets.declared_counts.hasContract}
                checked={hasContract}
                onChange={() => setParam("contract", hasContract ? "" : "1", false)}
              />
              <QualityCheckbox
                label="Descarga abierta directa"
                count={facets.declared_counts.directL0}
                checked={directOpen}
                onChange={() => setParam("direct", directOpen ? "" : "1", false)}
              />
              <QualityCheckbox
                label="Verificado con firma digital"
                count={facets.observed_counts.cryptoVerified}
                checked={cryptoVerified}
                onChange={() => setParam("signed", cryptoVerified ? "" : "1", false)}
              />
            </div>
          </FacetSection>
        </aside>

        {/* Main Faceted Results Column */}
        <div className="lg:col-span-3 space-y-4 min-w-0">

          {activeChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setParam(chip.key, "", false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] bg-[var(--dm-interactive-soft)] border border-[#bfd1f7] text-[var(--dm-interactive)] text-xs font-bold hover:bg-[#dfe9ff] cursor-pointer"
                >
                  <span>{chip.label}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] underline px-1.5 py-1 cursor-pointer"
              >
                Limpiar filtros
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dm-text-muted)] tabular-nums">
            <span>
              Mostrando{" "}
              <strong className="text-[var(--dm-primary)]">
                {Math.min(displayHits.length, visibleCount)}
              </strong>{" "}
              de{" "}
              <strong className="text-[var(--dm-primary)]">
                {displayHits.length}
              </strong>{" "}
              concepto{displayHits.length === 1 ? "" : "s"}
              {displayHits.length !== total && (
                <span className="text-[var(--dm-text-subtle)]">
                  {" "}
                  (de {total} totales)
                </span>
              )}
            </span>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--dm-text-subtle)]">Ordenar:</span>
              <select
                value={sortBy}
                onChange={(e) =>
                  setParam(
                    "sort",
                    e.target.value === "relevancia" ? "" : e.target.value,
                    false
                  )
                }
                aria-label="Ordenar resultados del catálogo"
                className="px-2 py-1 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs text-[var(--dm-text)]"
              >
                <option value="relevancia">Relevancia</option>
                <option value="volumen">Mayor volumen de registros</option>
                <option value="calidad">Mayor calidad</option>
              </select>
            </label>
          </div>

          {displayHits.length === 0 ? (
            <div className="editorial-sheet p-8 text-center space-y-3">
              <p className="text-sm text-[var(--dm-text-muted)]">
                No se encontraron conceptos con los criterios seleccionados.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Limpiar filtros</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {displayHits.slice(0, visibleCount).map((hit) => {
                const viewPreview =
                  hit.node && hit.entity_type === "View"
                    ? catalog.viewPreviews?.items?.[hit.node.node_key]
                    : undefined;
                const canOpenInLab =
                  hit.node &&
                  (hit.entity_type === "Dataset" || hit.entity_type === "View") &&
                  hit.access_rights === "PUBLIC";
                const nodeVol = hit.node
                  ? volumeByNode?.[hit.node.node_key]
                  : undefined;
                const qualityVolumeLine = buildNodeQualityVolumeLineEs(nodeVol);

                return (
                  <article
                    key={hit.id}
                    className="editorial-sheet overflow-hidden hover:border-[var(--dm-interactive)] transition-colors"
                  >
                    <div className="p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-[2px] text-[11px] font-bold uppercase tracking-wider ${
                              hit.entity_type === "View"
                                ? "bg-[var(--dm-interactive)] text-white"
                                : "bg-[var(--dm-neutral)] text-[var(--dm-secondary)] border border-[var(--dm-border)]"
                            }`}
                          >
                            {describeEntityTypeEs(hit.entity_type)}
                          </span>

                          <Link
                            to={buildBundlePath(hit.bundle_slug)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] text-[11px] font-semibold text-[var(--dm-primary)] hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)]"
                          >
                            <FolderOpen className="w-3 h-3 text-[var(--dm-accent)]" aria-hidden="true" />
                            <span>{hit.bundle_title}</span>
                          </Link>

                          {hit.lifecycle_state === "live" && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded-[2px] bg-[#ecfdf5] border border-[#b7e4d3] text-[var(--dm-success)] font-bold tabular-nums">
                              <Activity className="w-3 h-3" aria-hidden="true" />
                              <span>
                                Serie activa
                                {hit.periodicity
                                  ? ` · ${describePeriodicityEs(hit.periodicity)}`
                                  : ""}
                                {hit.temporal_start_year
                                  ? ` (${hit.temporal_start_year}–actual)`
                                  : ""}
                              </span>
                            </span>
                          )}

                          {hit.lifecycle_state === "snapshot" && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] text-[var(--dm-text-muted)] font-semibold tabular-nums">
                              <Calendar className="w-3 h-3" aria-hidden="true" />
                              <span>
                                Corte histórico
                                {hit.temporal_start_year && hit.temporal_end_year
                                  ? hit.temporal_end_year !== hit.temporal_start_year
                                    ? ` (${hit.temporal_start_year}–${hit.temporal_end_year})`
                                    : ` (${hit.temporal_start_year})`
                                  : hit.temporal_end_year
                                    ? ` (${hit.temporal_end_year})`
                                    : hit.temporal_start_year
                                      ? ` (${hit.temporal_start_year})`
                                      : ""}
                              </span>
                            </span>
                          )}

                          {hit.drift_bucket === "ok" && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--dm-success)] font-bold">
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              <span>Estructura verificada</span>
                            </span>
                          )}
                        </div>

                        {hit.node && (
                          <GovernanceBadges
                            accessTier={hit.node.access_tier_hint}
                            accessRights={hit.node.access_rights}
                            trustTier={hit.node.trust_tier}
                            cryptoVerified={hit.node.crypto_verified}
                            effectiveTlp={hit.node.effective_tlp}
                          />
                        )}
                      </div>

                      <div>
                        <h3 className="font-editorial text-lg leading-snug font-semibold text-[var(--dm-primary)]">
                          <Link
                            to={hit.route}
                            className="hover:text-[var(--dm-interactive)] hover:underline"
                          >
                            {scrubLayer1TextEs(hit.title)}
                          </Link>
                        </h3>
                        {hit.summary && (
                          <p className="text-xs text-[var(--dm-text-muted)] leading-relaxed line-clamp-2 mt-1">
                            {scrubLayer1TextEs(hit.summary)}
                          </p>
                        )}
                        {qualityVolumeLine && (
                          <div className="text-[11px] text-[var(--dm-text-subtle)] tabular-nums mt-1.5">
                            {qualityVolumeLine}
                          </div>
                        )}
                      </div>

                      {hit.author_names.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {hit.author_names.slice(0, 4).map((name) => (
                            <span
                              key={name}
                              className="text-[11px] px-2 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] text-[var(--dm-text-muted)]"
                            >
                              {name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {viewPreview && <PreprocessedPaperChart preview={viewPreview} compact />}

                    <div className="px-4 py-2 bg-[var(--dm-surface-low)] border-t border-[var(--dm-border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <Link
                        to={hit.route}
                        className="font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
                      >
                        <span>
                          {hit.entity_type === "View"
                            ? "Abrir gráfica interactiva"
                            : "Abrir artículo del concepto"}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>

                      <div className="flex flex-wrap items-center gap-3">
                        <Link
                          to={buildBundlePath(hit.bundle_slug)}
                          className="text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] font-medium"
                        >
                          Contexto en paquete →
                        </Link>
                        {canOpenInLab && hit.node && (
                          <Link
                            to={
                              hit.entity_type === "View"
                                ? `/laboratorio?view=${encodeURIComponent(hit.node.node_key)}`
                                : `/laboratorio?dataset=${encodeURIComponent(hit.node.node_key)}`
                            }
                            className="font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)]"
                          >
                            Cruzar en Laboratorio SQL →
                          </Link>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}

              {displayHits.length > visibleCount && (
                <div className="pt-2 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + EXPLORE_PAGE_SIZE)}
                    className="px-4 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] transition-colors cursor-pointer tabular-nums"
                  >
                    Mostrar más (+{Math.min(EXPLORE_PAGE_SIZE, displayHits.length - visibleCount)})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default ExplorePage;
