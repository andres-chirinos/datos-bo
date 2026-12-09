import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Database,
  Filter,
  GitMerge,
  MapPin,
  Search,
  Sparkles,
} from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { loadCatalogEdges, loadCatalogVariables, loadJoinGraph } from "../lib/catalogClient";
import {
  getConceptSituation,
  listEntityClassifications,
  searchConceptsInClassification,
  shortClassificationLabel,
} from "../lib/entityCoverage";
import {
  classifyVariableDimension,
  VariableSearchEngine,
  type VariableDimension,
} from "../lib/searchEngine";
import {
  extractSharedConcepts,
  findJoinSuggestions,
  loadClassificationPreviews,
  loadCrosswalkPreviews,
  type JoinSuggestion,
  type SharedConceptOption,
} from "../lib/semanticJoins";
import type { CatalogEdgeRow, CatalogVariableRow, JoinGraph, PreviewItem } from "../types/catalog";

interface Props {
  catalog: CoreCatalogData;
}

const DIMENSION_META: Record<
  VariableDimension,
  { label: string; hint: string; badgeClass: string }
> = {
  classification: {
    label: "Clasificación compartida",
    hint: "Enlazada a un clasificador ODKN (departamentos, municipios, sectores, etc.)",
    badgeClass: "bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] border-[#bfd1f7]",
  },
  temporal: {
    label: "Temporalidad",
    hint: "Fechas, años, meses, periodos y marcas de tiempo",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  geo: {
    label: "Geoespacial",
    hint: "Coordenadas lat/lon, geometrías GeoJSON y ubicaciones",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  numeric: {
    label: "Métrica / Indicador",
    hint: "Variables numéricas, montos, volúmenes y conteos",
    badgeClass: "bg-slate-100 text-slate-800 border-slate-200",
  },
  categorical: {
    label: "Entidad / Categoría",
    hint: "Instituciones, nombres, tipos, sectores y atributos descriptivos",
    badgeClass: "bg-[#f5f3ec] text-[var(--dm-primary)] border-[var(--dm-border)]",
  },
};

export function VariablesPage({ catalog }: Props) {
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<CatalogVariableRow[]>([]);
  const [edges, setEdges] = useState<CatalogEdgeRow[]>([]);
  const [cwPreviews, setCwPreviews] = useState<Map<string, PreviewItem | null>>(new Map());
  const [clsPreviews, setClsPreviews] = useState<Map<string, PreviewItem | null>>(new Map());
  const [joinGraph, setJoinGraph] = useState<JoinGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [query, setQuery] = useState("");
  const [bundleSlug, setBundleSlug] = useState("");
  const [fieldType, setFieldType] = useState("");
  const [dimension, setDimension] = useState<VariableDimension | "">("");
  const [classificationKey, setClassificationKey] = useState("");

  // Shared Concept Explorer (URL-synced ?classification=...&concept=...)
  const urlClsKey = params.get("classification") || "";
  const urlConceptCode = params.get("concept") || "";
  const [activeClsKey, setActiveClsKey] = useState(urlClsKey);
  const [selectedConceptCode, setSelectedConceptCode] = useState(urlConceptCode);
  const [conceptSearch, setConceptSearch] = useState("");
  const [leftDatasetKey, setLeftDatasetKey] = useState("");
  const [rightDatasetKey, setRightDatasetKey] = useState("");

  useEffect(() => {
    if (urlClsKey && urlClsKey !== activeClsKey) setActiveClsKey(urlClsKey);
    if (urlConceptCode && urlConceptCode !== selectedConceptCode) {
      setSelectedConceptCode(urlConceptCode);
    }
  }, [activeClsKey, selectedConceptCode, urlClsKey, urlConceptCode]);

  const syncEntityUrl = (clsKey: string, code: string) => {
    const next = new URLSearchParams(params);
    if (clsKey) next.set("classification", clsKey);
    else next.delete("classification");
    if (clsKey && code) next.set("concept", code);
    else next.delete("concept");
    setParams(next, { replace: true });
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadCatalogVariables(catalog.manifest),
      loadCatalogEdges(catalog.manifest),
      loadCrosswalkPreviews(catalog.manifest, catalog.nodes),
      loadClassificationPreviews(catalog.manifest, catalog.nodes),
      loadJoinGraph(catalog.manifest),
    ])
      .then(([vars, loadedEdges, loadedCw, loadedCls, loadedJg]) => {
        if (cancelled) return;
        setRows(vars);
        setEdges(loadedEdges);
        setCwPreviews(loadedCw);
        setClsPreviews(loadedCls);
        setJoinGraph(loadedJg);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [catalog.manifest, catalog.nodes]);

  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );

  const engine = useMemo(() => new VariableSearchEngine(rows), [rows]);

  const bundleOptions = useMemo(
    () => Array.from(new Set(rows.map((r) => r.bundle_slug))).sort(),
    [rows]
  );
  const typeOptions = useMemo(
    () => Array.from(new Set(rows.map((r) => r.field_type || "string"))).sort(),
    [rows]
  );
  const classificationOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      if (r.classification_node_key) {
        counts.set(r.classification_node_key, (counts.get(r.classification_node_key) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [rows]);

  const dimensionCounts = useMemo(() => {
    const counts: Record<VariableDimension, number> = {
      classification: 0,
      temporal: 0,
      geo: 0,
      numeric: 0,
      categorical: 0,
    };
    for (const r of rows) {
      counts[classifyVariableDimension(r)]++;
    }
    return counts;
  }, [rows]);

  // Classifications from join_graph.json (primary) merged with preview-derived fallback
  const entityClassifications = useMemo(
    () => listEntityClassifications(joinGraph),
    [joinGraph]
  );

  const conceptsByClassification = useMemo(() => {
    const map = new Map<string, SharedConceptOption[]>();
    if (joinGraph?.classifications) {
      for (const cls of entityClassifications) {
        const raw = joinGraph.classifications[cls.key]?.concepts || [];
        if (raw.length > 0) {
          map.set(
            cls.key,
            raw.map((c) => ({
              code: c.code,
              canonicalName: c.canonical_name,
              label: c.label,
              aliases: c.aliases || [],
              classificationKey: cls.key,
            }))
          );
        }
      }
    }
    for (const [clsKey] of classificationOptions) {
      if (map.has(clsKey)) continue;
      const opts = extractSharedConcepts(
        clsKey,
        clsPreviews.get(clsKey),
        catalog.nodes,
        edges,
        cwPreviews
      );
      if (opts.length > 0) map.set(clsKey, opts);
    }
    return map;
  }, [
    catalog.nodes,
    classificationOptions,
    clsPreviews,
    cwPreviews,
    edges,
    entityClassifications,
    joinGraph,
  ]);

  const orderedClassificationKeys = useMemo(() => {
    const ordered: string[] = [];
    for (const cls of entityClassifications) {
      if (conceptsByClassification.has(cls.key)) ordered.push(cls.key);
    }
    for (const k of conceptsByClassification.keys()) {
      if (!ordered.includes(k)) ordered.push(k);
    }
    return ordered;
  }, [conceptsByClassification, entityClassifications]);

  const effectiveClsKey = useMemo(() => {
    if (activeClsKey && conceptsByClassification.has(activeClsKey)) return activeClsKey;
    return orderedClassificationKeys[0] || "";
  }, [activeClsKey, conceptsByClassification, orderedClassificationKeys]);

  const activeConcepts = useMemo(
    () => (effectiveClsKey ? conceptsByClassification.get(effectiveClsKey) || [] : []),
    [conceptsByClassification, effectiveClsKey]
  );

  const visibleConcepts = useMemo(() => {
    if (!effectiveClsKey) return [];
    if (joinGraph?.classifications?.[effectiveClsKey]) {
      return searchConceptsInClassification(joinGraph, effectiveClsKey, conceptSearch, 36).map(
        (c) => ({
          code: c.code,
          canonicalName: c.canonical_name,
          label: c.label,
          aliases: c.aliases || [],
          classificationKey: effectiveClsKey,
          observedDatasets: c.coverage?.observed_datasets ?? 0,
          totalDatasets: c.coverage?.total_datasets ?? c.present_in?.length ?? 0,
        })
      );
    }
    const needle = conceptSearch.trim().toLowerCase();
    return activeConcepts
      .filter(
        (c) =>
          !needle ||
          c.label.toLowerCase().includes(needle) ||
          c.canonicalName.toLowerCase().includes(needle) ||
          c.code.toLowerCase().includes(needle) ||
          c.aliases.some((al) => al.toLowerCase().includes(needle))
      )
      .slice(0, 36)
      .map((c) => ({
        ...c,
        observedDatasets: 0,
        totalDatasets: 0,
      }));
  }, [activeConcepts, conceptSearch, effectiveClsKey, joinGraph]);

  const activeConcept = useMemo(() => {
    if (activeConcepts.length === 0) return null;
    if (selectedConceptCode) {
      const found =
        activeConcepts.find((c) => c.code === selectedConceptCode) ||
        activeConcepts.find(
          (c) => c.code.toUpperCase() === selectedConceptCode.trim().toUpperCase()
        );
      if (found) return found;
    }
    return (
      activeConcepts.find((c) => c.canonicalName.toLowerCase().includes("la paz")) ||
      visibleConcepts[0] ||
      activeConcepts[0]
    );
  }, [activeConcepts, selectedConceptCode, visibleConcepts]);

  const conceptSituation = useMemo(
    () =>
      effectiveClsKey && activeConcept
        ? getConceptSituation(joinGraph, effectiveClsKey, activeConcept.code)
        : null,
    [activeConcept, effectiveClsKey, joinGraph]
  );

  const displayedConcepts = useMemo(() => {
    if (
      activeConcept &&
      !conceptSearch.trim() &&
      !visibleConcepts.some((c) => c.code === activeConcept.code)
    ) {
      return [
        {
          ...activeConcept,
          observedDatasets: conceptSituation?.counts.observedDatasets ?? 0,
          totalDatasets: conceptSituation?.counts.totalDatasets ?? 0,
        },
        ...visibleConcepts,
      ];
    }
    return visibleConcepts;
  }, [activeConcept, conceptSearch, conceptSituation, visibleConcepts]);

  const datasetsSharingActiveCls = useMemo(() => {
    if (!effectiveClsKey) return [];
    const seen = new Set<string>();
    const out: Array<{
      nodeKey: string;
      title: string;
      bundleSlug: string;
      fieldName: string;
      browserReady: boolean;
      hasPreview: boolean;
    }> = [];
    for (const r of rows) {
      if (r.classification_node_key !== effectiveClsKey) continue;
      if (seen.has(r.owner_node_key)) continue;
      const node = nodesByKey.get(r.owner_node_key);
      if (!node || node.okf_type === "Crosswalk") continue;
      if (
        node.access_tier_hint === "L2" ||
        node.access_tier_hint === "L3" ||
        node.access_rights === "NON_PUBLIC"
      ) {
        continue;
      }
      seen.add(r.owner_node_key);
      const hasPreview = node.preview_pack !== null;
      const directL0 = Boolean(catalog.attributionsIndex?.by_node?.[r.owner_node_key]?.direct_l0);
      out.push({
        nodeKey: r.owner_node_key,
        title: node.title || r.owner_node_key,
        bundleSlug: node.bundle_slug,
        fieldName: r.field_name,
        browserReady: hasPreview || directL0,
        hasPreview,
      });
    }
    // Prioritize local-preview & direct-L0 datasets so default cross-dataset join works in browser
    out.sort((a, b) => {
      if (a.hasPreview !== b.hasPreview) return a.hasPreview ? -1 : 1;
      if (a.browserReady !== b.browserReady) return a.browserReady ? -1 : 1;
      return a.nodeKey.localeCompare(b.nodeKey);
    });
    return out;
  }, [catalog.attributionsIndex, effectiveClsKey, nodesByKey, rows]);

  const effectiveLeftKey = useMemo(() => {
    if (leftDatasetKey && datasetsSharingActiveCls.some((d) => d.nodeKey === leftDatasetKey)) {
      return leftDatasetKey;
    }
    return datasetsSharingActiveCls[0]?.nodeKey || "";
  }, [datasetsSharingActiveCls, leftDatasetKey]);

  const leftSuggestionsByTarget = useMemo(() => {
    const map = new Map<string, JoinSuggestion>();
    if (!effectiveLeftKey || !effectiveClsKey) return map;
    const all = findJoinSuggestions(effectiveLeftKey, catalog.nodes, rows, edges, cwPreviews);
    for (const s of all) {
      if (s.classification === effectiveClsKey) {
        map.set(s.targetNodeKey, s);
      }
    }
    return map;
  }, [catalog.nodes, cwPreviews, edges, effectiveClsKey, effectiveLeftKey, rows]);

  const rightDatasetChoices = useMemo(() => {
    return datasetsSharingActiveCls
      .filter((d) => d.nodeKey !== effectiveLeftKey)
      .map((d) => ({
        ...d,
        suggestion: leftSuggestionsByTarget.get(d.nodeKey) || null,
      }))
      .sort((a, b) => {
        const aStrict = Boolean(a.suggestion?.strictAllowed);
        const bStrict = Boolean(b.suggestion?.strictAllowed);
        if (aStrict !== bStrict) return aStrict ? -1 : 1;
        if (a.browserReady !== b.browserReady) return a.browserReady ? -1 : 1;
        return a.nodeKey.localeCompare(b.nodeKey);
      });
  }, [datasetsSharingActiveCls, effectiveLeftKey, leftSuggestionsByTarget]);

  const effectiveRightKey = useMemo(() => {
    if (rightDatasetKey && rightDatasetChoices.some((d) => d.nodeKey === rightDatasetKey)) {
      return rightDatasetKey;
    }
    return rightDatasetChoices[0]?.nodeKey || "";
  }, [rightDatasetChoices, rightDatasetKey]);

  const selectedLeftMeta = datasetsSharingActiveCls.find((d) => d.nodeKey === effectiveLeftKey);
  const selectedRightChoice = rightDatasetChoices.find((d) => d.nodeKey === effectiveRightKey);

  const hits = useMemo(
    () =>
      engine.search(query, {
        bundleSlug: bundleSlug || undefined,
        fieldType: fieldType || undefined,
        onlyClassified: classificationKey === "__any__",
        classificationKey:
          classificationKey && classificationKey !== "__any__" ? classificationKey : undefined,
        dimension: dimension || undefined,
      }),
    [engine, query, bundleSlug, fieldType, classificationKey, dimension]
  );

  const joinExplorerUrl =
    effectiveLeftKey && effectiveRightKey && effectiveClsKey && activeConcept
      ? `/explorador?dataset=${encodeURIComponent(effectiveLeftKey)}&join=${encodeURIComponent(
          effectiveRightKey
        )}&on=${encodeURIComponent(effectiveClsKey)}&concept=${encodeURIComponent(
          activeConcept.code
        )}`
      : null;

  return (
    <div className="space-y-6">
      <div className="pb-3 border-b border-[var(--dm-border)]">
        <div className="owid-kicker">Diccionario transversal, dimensiones y conceptos compartidos</div>
        <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)] mt-0.5">
          Variables y Conceptos Compartidos
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] mt-1 max-w-3xl">
          Explora las {rows.length} variables del catálogo por dimensión semántica (temporalidad,
          geografía, métricas, entidades y clasificadores). Los <em>crosswalks</em> permiten juntar
          datasets por conceptos humanos como <strong>Departamento de La Paz</strong> sin memorizar
          códigos internos.
        </p>
      </div>

      {/* Shared Concepts & "¿En qué datos está este concepto?" Explorer */}
      {!loading && activeConcept && effectiveClsKey && (
        <section className="owid-paper-sheet p-5 space-y-4 border-t-2 border-t-[var(--dm-interactive)]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="owid-kicker flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                ¿En qué datos está este concepto? · Situación por entidad
              </div>
              <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
                Explora cobertura por municipio, departamento o entidad compartida
              </h2>
              <p className="text-xs text-[var(--dm-text-muted)] max-w-2xl">
                Cada institución nombra el mismo concepto de forma distinta (sigla, mayúsculas, con
                o sin tilde, o código INE). Selecciona cualquier municipio, departamento, moneda o
                combustible para ver exactamente en qué datasets y vistas aparece, filtrar el
                Buscador o cruzarlo en el Explorador.
              </p>
            </div>

            {orderedClassificationKeys.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {orderedClassificationKeys.map((k) => {
                  const selected = k === effectiveClsKey;
                  const meta = entityClassifications.find((c) => c.key === k);
                  const shortLabel =
                    meta?.shortLabel || shortClassificationLabel(k, nodesByKey.get(k)?.title);
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setActiveClsKey(k);
                        setSelectedConceptCode("");
                        setConceptSearch("");
                        syncEntityUrl(k, "");
                      }}
                      className={`px-3 py-1.5 rounded-[3px] text-xs font-bold transition cursor-pointer ${
                        selected
                          ? "bg-[var(--dm-primary)] text-white"
                          : "bg-[var(--dm-surface-low)] border border-[var(--dm-border)] text-[var(--dm-primary)] hover:border-[var(--dm-interactive)]"
                      }`}
                    >
                      {shortLabel}
                      <span
                        className={`ml-1.5 font-mono text-[10.5px] ${
                          selected ? "text-[#cddcff]" : "text-[var(--dm-text-subtle)]"
                        }`}
                      >
                        {conceptsByClassification.get(k)?.length ?? 0}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Search box when classification has many entities (e.g. 339+ municipios) */}
          {activeConcepts.length > 12 && (
            <div className="relative max-w-md">
              <MapPin className="w-3.5 h-3.5 text-[var(--dm-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={conceptSearch}
                onChange={(e) => setConceptSearch(e.target.value)}
                placeholder={`Buscar entre ${activeConcepts.length} ${shortClassificationLabel(
                  effectiveClsKey,
                  nodesByKey.get(effectiveClsKey)?.title
                ).toLowerCase()} por nombre, sigla o código...`}
                aria-label="Buscar concepto compartido"
                className="w-full pl-9 pr-3 py-1.5 rounded-[3px] border border-[#bfbba9] bg-[var(--dm-surface-low)] focus:bg-white text-xs focus:outline-none focus:border-[var(--dm-interactive)]"
              />
            </div>
          )}

          {/* Human-readable concept pills */}
          <div className="flex flex-wrap gap-1.5">
            {displayedConcepts.map((c) => {
              const selected = c.code === activeConcept.code;
              return (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => {
                    setSelectedConceptCode(c.code);
                    syncEntityUrl(effectiveClsKey, c.code);
                  }}
                  className={`px-3 py-1.5 rounded-[3px] text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 ${
                    selected
                      ? "bg-[var(--dm-interactive)] text-white shadow-sm"
                      : "bg-[var(--dm-surface-low)] text-[var(--dm-primary)] border border-[var(--dm-border)] hover:border-[var(--dm-interactive)]"
                  }`}
                >
                  <span>{c.label}</span>
                  {c.totalDatasets > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-[2px] text-[10px] font-mono tabular-nums ${
                        selected
                          ? "bg-white/20 text-white"
                          : c.observedDatasets > 0
                            ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                            : "bg-white text-[var(--dm-text-subtle)] border border-[var(--dm-border-subtle)]"
                      }`}
                    >
                      {c.totalDatasets}
                    </span>
                  )}
                </button>
              );
            })}
            {activeConcepts.length > visibleConcepts.length && !conceptSearch.trim() && (
              <span className="self-center text-[11px] text-[var(--dm-text-muted)] px-1.5">
                Mostrando {visibleConcepts.length} de {activeConcepts.length} (usa el buscador
                arriba para encontrar cualquier entidad)
              </span>
            )}
          </div>

          {/* "¿En qué datos está este concepto?" Coverage Panel */}
          <div className="rounded-[3px] border border-[var(--dm-border)] bg-[#fcfbf8] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--dm-border-subtle)]">
              <div className="space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-accent)] flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5" />
                  ¿En qué datos está este concepto?
                </div>
                <h3 className="font-editorial text-lg font-semibold text-[var(--dm-primary)]">
                  {activeConcept.label}{" "}
                  <span className="font-mono text-xs font-normal text-[var(--dm-text-subtle)]">
                    ({activeConcept.code})
                  </span>
                </h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--dm-text-muted)]">
                  <span>
                    Clasificador:{" "}
                    <Link
                      to={`/concepto/${encodeURIComponent(effectiveClsKey)}`}
                      className="font-mono text-[var(--dm-interactive)] hover:underline"
                    >
                      {effectiveClsKey}
                    </Link>
                  </span>
                  {conceptSituation && (
                    <>
                      <span>·</span>
                      <span className="font-semibold text-[var(--dm-primary)] tabular-nums">
                        {conceptSituation.counts.totalDatasets} dataset
                        {conceptSituation.counts.totalDatasets === 1 ? "" : "s"} (
                        {conceptSituation.counts.observedDatasets} observado
                        {conceptSituation.counts.observedDatasets === 1 ? "" : "s"} ·{" "}
                        {conceptSituation.counts.declaredDatasets} declarado
                        {conceptSituation.counts.declaredDatasets === 1 ? "" : "s"})
                      </span>
                      <span>·</span>
                      <span className="font-semibold text-[var(--dm-primary)] tabular-nums">
                        {conceptSituation.counts.totalViews} vista
                        {conceptSituation.counts.totalViews === 1 ? "" : "s"}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Link
                  to={`/buscador?classification=${encodeURIComponent(
                    effectiveClsKey
                  )}&concept=${encodeURIComponent(activeConcept.code)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white font-bold transition-colors"
                >
                  <Filter className="w-3.5 h-3.5" />
                  Filtrar en Buscador
                </Link>
                <Link
                  to={`/explorador?classification=${encodeURIComponent(
                    effectiveClsKey
                  )}&concept=${encodeURIComponent(activeConcept.code)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white font-bold transition-colors"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  Comparar en Explorador
                </Link>
              </div>
            </div>

            {/* Unified Crosswalk Aliases */}
            {activeConcept.aliases.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-text-subtle)] mr-1">
                  Variantes unificadas:
                </span>
                {activeConcept.aliases.slice(0, 12).map((al) => (
                  <span
                    key={al}
                    className="px-2 py-0.5 rounded-[2px] bg-white border border-[var(--dm-border)] font-mono text-[var(--dm-primary)]"
                  >
                    {al}
                  </span>
                ))}
                <span className="text-[var(--dm-text-subtle)] font-bold">→</span>
                <span className="px-2.5 py-0.5 rounded-[2px] bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] font-bold">
                  {activeConcept.label}
                </span>
              </div>
            )}

            {/* Datasets & Views coverage grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Datasets covering this concept */}
              <div className="rounded-[3px] bg-white border border-[var(--dm-border)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-primary)] flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-[var(--dm-interactive)]" />
                    Datasets con este concepto (
                    {conceptSituation
                      ? conceptSituation.datasets.length
                      : datasetsSharingActiveCls.length}
                    )
                  </div>
                </div>

                {conceptSituation && conceptSituation.datasets.length > 0 ? (
                  <div className="divide-y divide-[var(--dm-border-subtle)] max-h-72 overflow-y-auto pr-1">
                    {conceptSituation.datasets.map((ds) => (
                      <div
                        key={ds.node_key}
                        className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <Link
                            to={`/concepto/${encodeURIComponent(ds.node_key)}`}
                            className="font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] hover:underline block truncate"
                          >
                            {ds.title}
                          </Link>
                          <div className="text-[11px] text-[var(--dm-text-muted)] font-mono flex flex-wrap items-center gap-1.5">
                            <span>{ds.bundle_slug}</span>
                            {ds.field_name && (
                              <>
                                <span>·</span>
                                <span>col: {ds.field_name}</span>
                              </>
                            )}
                            <span>·</span>
                            <span>
                              {ds.mode === "exact"
                                ? "Exacto"
                                : ds.mode === "crosswalk"
                                  ? "Crosswalk"
                                  : "Aproximado"}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-[2px] text-[10.5px] font-bold tabular-nums border inline-flex items-center gap-1 ${
                              ds.coverage_mode === "observed"
                                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                : "bg-[var(--dm-surface-low)] border-[var(--dm-border)] text-[var(--dm-text-muted)]"
                            }`}
                          >
                            {ds.coverage_mode === "observed" && (
                              <CheckCircle2 className="w-3 h-3" />
                            )}
                            {ds.coverage_mode === "observed"
                              ? ds.observed_rows !== null
                                ? `${ds.observed_rows.toLocaleString("es-BO")} fila${ds.observed_rows === 1 ? "" : "s"}`
                                : "Observado"
                              : "Declarado"}
                          </span>
                          <Link
                            to={`/explorador?dataset=${encodeURIComponent(
                              ds.node_key
                            )}&on=${encodeURIComponent(effectiveClsKey)}&concept=${encodeURIComponent(
                              activeConcept.code
                            )}`}
                            className="px-2 py-0.5 rounded-[2px] border border-[var(--dm-border)] hover:border-[var(--dm-interactive)] text-[var(--dm-interactive)] text-[10.5px] font-bold"
                            title="Explorar este dataset"
                          >
                            SQL
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--dm-text-muted)]">
                    {datasetsSharingActiveCls.length} dataset(s) comparten el clasificador{" "}
                    <code>{effectiveClsKey}</code>.
                  </p>
                )}
              </div>

              {/* Right column: Curated Views + 2-Dataset Crosswalk Join launcher */}
              <div className="space-y-3">
                <div className="rounded-[3px] bg-white border border-[var(--dm-border)] p-3.5 space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-primary)] flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5 text-[var(--dm-accent)]" />
                    Vistas curadas disponibles ({conceptSituation?.views.length ?? 0})
                  </div>
                  {conceptSituation && conceptSituation.views.length > 0 ? (
                    <div className="divide-y divide-[var(--dm-border-subtle)] max-h-44 overflow-y-auto pr-1">
                      {conceptSituation.views.map((v) => {
                        const isCross = Boolean(
                          v.is_cross_dataset || (v.source_node_keys?.length ?? 0) > 1
                        );
                        return (
                          <div
                            key={v.node_key}
                            className="py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                {isCross && (
                                  <span className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] text-[10px] font-bold uppercase shrink-0">
                                    Cruce
                                  </span>
                                )}
                                <span className="font-semibold text-[var(--dm-primary)] truncate">
                                  {v.title}
                                </span>
                              </div>
                              <div className="text-[10.5px] font-mono text-[var(--dm-text-subtle)] truncate">
                                {v.bundle_slug}
                              </div>
                            </div>
                            <Link
                              to={`/explorador?view=${encodeURIComponent(
                                v.node_key
                              )}&on=${encodeURIComponent(
                                effectiveClsKey
                              )}&concept=${encodeURIComponent(activeConcept.code)}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] hover:border-[var(--dm-interactive)] text-[var(--dm-interactive)] text-[11px] font-bold shrink-0"
                            >
                              Abrir
                              <ArrowRight className="w-3 h-3" />
                            </Link>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--dm-text-muted)]">
                      Aún no hay vistas curadas específicas para esta entidad; puedes generar un
                      cruce ad-hoc abajo.
                    </p>
                  )}
                </div>

                {datasetsSharingActiveCls.length >= 2 && (
                  <div className="rounded-[3px] bg-white border border-[var(--dm-border)] p-3.5 space-y-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-primary)] flex items-center gap-1.5">
                      <GitMerge className="w-3.5 h-3.5 text-[var(--dm-accent)]" />
                      Juntar 2 datasets por {activeConcept.label}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={effectiveLeftKey}
                        onChange={(e) => setLeftDatasetKey(e.target.value)}
                        aria-label="Dataset izquierdo"
                        className="px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs"
                      >
                        {datasetsSharingActiveCls.map((d) => (
                          <option key={d.nodeKey} value={d.nodeKey}>
                            {d.bundleSlug} ({d.fieldName})
                            {d.browserReady ? "" : " [Solo CLI]"}
                          </option>
                        ))}
                      </select>
                      <select
                        value={effectiveRightKey}
                        onChange={(e) => setRightDatasetKey(e.target.value)}
                        aria-label="Dataset derecho"
                        className="px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs"
                      >
                        {rightDatasetChoices.map((d) => {
                          const modeTag =
                            d.suggestion?.mode === "exact"
                              ? "Exacto"
                              : d.suggestion?.mode === "crosswalk"
                                ? "Vía Crosswalk"
                                : "Opt-in closeMatch";
                          const corsTag = d.browserReady ? "" : " · Solo CLI";
                          return (
                            <option key={d.nodeKey} value={d.nodeKey}>
                              {d.bundleSlug} ({d.fieldName}) [{modeTag}
                              {corsTag}]
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    {selectedRightChoice &&
                      (!selectedLeftMeta?.browserReady ||
                        !selectedRightChoice.browserReady ||
                        selectedRightChoice.suggestion?.strictAllowed === false) && (
                        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-[2px] px-2.5 py-1.5">
                          {!selectedLeftMeta?.browserReady || !selectedRightChoice.browserReady
                            ? "Uno de los datasets seleccionados no tiene descarga directa CORS en navegador (p. ej. Kaggle/ZIP); puedes ejecutarlo localmente con la CLI datos-bo."
                            : "Este par usa skos:closeMatch sin crosswalk numérico; el Explorador pedirá confirmación explícita antes de ejecutar."}
                        </p>
                      )}
                    {joinExplorerUrl && (
                      <Link
                        to={joinExplorerUrl}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] bg-[var(--dm-interactive)] text-white text-xs font-bold hover:opacity-95 transition"
                      >
                        Cruzar por {activeConcept.label} en Explorador
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Semantic dimension filter pills (not just departments!) */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setDimension("")}
          className={`px-3 py-1.5 rounded-[3px] text-xs font-bold transition cursor-pointer ${
            dimension === ""
              ? "bg-[var(--dm-primary)] text-white"
              : "bg-white border border-[var(--dm-border)] text-[var(--dm-primary)] hover:border-[var(--dm-interactive)]"
          }`}
        >
          Todas las dimensiones ({rows.length})
        </button>
        {(Object.keys(DIMENSION_META) as VariableDimension[]).map((dim) => (
          <button
            key={dim}
            type="button"
            title={DIMENSION_META[dim].hint}
            onClick={() => setDimension(dimension === dim ? "" : dim)}
            className={`px-3 py-1.5 rounded-[3px] text-xs font-bold transition cursor-pointer ${
              dimension === dim
                ? "bg-[var(--dm-interactive)] text-white"
                : "bg-white border border-[var(--dm-border)] text-[var(--dm-primary)] hover:border-[var(--dm-interactive)]"
            }`}
          >
            {DIMENSION_META[dim].label} ({dimensionCounts[dim]})
          </button>
        ))}
      </div>

      {/* Search & secondary filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-64">
          <Search className="w-4 h-4 text-[var(--dm-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id="main-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar columna, descripción o clasificador (ej. fecha, municipio, reservas, entidad)..."
            className="w-full pl-10 pr-4 py-2 rounded-[3px] border border-[#bfbba9] bg-white text-sm focus:outline-none focus:border-[var(--dm-interactive)]"
          />
        </div>

        <select
          value={bundleSlug}
          onChange={(e) => setBundleSlug(e.target.value)}
          aria-label="Filtrar por fuente"
          className="px-3 py-2 rounded-[3px] border border-[#bfbba9] bg-white text-sm"
        >
          <option value="">Todas las fuentes</option>
          {bundleOptions.map((slug) => (
            <option key={slug} value={slug}>
              {slug}
            </option>
          ))}
        </select>

        <select
          value={fieldType}
          onChange={(e) => setFieldType(e.target.value)}
          aria-label="Filtrar por tipo de dato"
          className="px-3 py-2 rounded-[3px] border border-[#bfbba9] bg-white text-sm"
        >
          <option value="">Todos los tipos</option>
          {typeOptions.map((ft) => (
            <option key={ft} value={ft}>
              {ft}
            </option>
          ))}
        </select>

        <select
          value={classificationKey}
          onChange={(e) => setClassificationKey(e.target.value)}
          aria-label="Filtrar por clasificador semántico"
          className="px-3 py-2 rounded-[3px] border border-[#bfbba9] bg-white text-sm"
        >
          <option value="">Todos los clasificadores</option>
          <option value="__any__">Con cualquier clasificador ({dimensionCounts.classification})</option>
          {classificationOptions.map(([clsKey, count]) => (
            <option key={clsKey} value={clsKey}>
              {nodesByKey.get(clsKey)?.title || clsKey} ({count})
            </option>
          ))}
        </select>
      </div>

      {loading && (
        <div className="text-sm text-[var(--dm-text-muted)]">
          Cargando diccionario de variables y conceptos compartidos...
        </div>
      )}
      {error && (
        <div className="rounded-[3px] border border-[#e6bfb2] bg-[var(--dm-danger-soft)] p-4 text-sm text-[var(--dm-danger)]">
          {error}
        </div>
      )}

      {!loading && !error && (
        <div className="owid-paper-sheet overflow-hidden">
          <div className="px-4 py-2 bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)] text-xs text-[var(--dm-text-muted)] tabular-nums">
            Mostrando {Math.min(hits.length, 200)} de{" "}
            <strong className="text-[var(--dm-primary)]">{hits.length}</strong> coincidencias
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)]">
                <tr>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Variable</th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Dimensión</th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Dataset / Fuente</th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Tipo</th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Clasificador</th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Descripción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                {hits.slice(0, 200).map((v) => {
                  const dim = classifyVariableDimension(v);
                  const meta = DIMENSION_META[dim];
                  return (
                    <tr key={v.variable_row_key} className="hover:bg-[#fbfaf6]">
                      <td className="px-3 py-2 font-mono font-bold text-[var(--dm-primary)]">
                        {v.field_name}
                        <span className="block text-[11px] font-normal text-[var(--dm-text-subtle)]">
                          {v.resource_name}
                        </span>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-[2px] border text-[10.5px] font-bold ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <Link
                          to={`/concepto/${encodeURIComponent(v.owner_node_key)}`}
                          className="font-mono text-[var(--dm-interactive)] hover:underline"
                        >
                          {v.owner_node_key}
                        </Link>
                      </td>
                      <td className="px-3 py-2 font-mono text-[var(--dm-text-muted)]">
                        {v.field_type}
                      </td>
                      <td className="px-3 py-2">
                        {v.classification_node_key ? (
                          <Link
                            to={`/concepto/${encodeURIComponent(v.classification_node_key)}`}
                            className="px-2 py-0.5 rounded-[2px] bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] font-mono hover:underline"
                          >
                            {v.classification_node_key}
                          </Link>
                        ) : (
                          <span className="text-[var(--dm-text-subtle)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-[var(--dm-text-muted)] max-w-md">
                        {v.description || v.title || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
