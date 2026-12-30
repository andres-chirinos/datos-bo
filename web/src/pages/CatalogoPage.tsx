import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Database,
  GitMerge,
  MapPin,
} from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import {
  loadCatalogEdges,
  loadCatalogVariables,
  loadJoinGraph,
} from "../lib/catalogClient";
import {
  getConceptSituation,
  listEntityClassifications,
  searchConceptsInClassification,
  shortClassificationLabel,
} from "../lib/entityCoverage";
import { describeJoinModeEs, scrubLayer1TextEs } from "../lib/humanLabels";
import {
  buildCanonicalNodePath,
  buildCanonicalNodePathFromKey,
  buildSharedEntityPathFromClassificationKey,
} from "../lib/routing";
import type { CatalogSearchEngine } from "../lib/searchEngine";
import {
  findJoinSuggestions,
  loadCrosswalkPreviews,
  type JoinSuggestion,
} from "../lib/semanticJoins";
import type {
  CatalogEdgeRow,
  CatalogVariableRow,
  JoinGraph,
  PreviewItem,
} from "../types/catalog";
import { ExplorePage } from "./ExplorePage";
import { NodesPage } from "./NodesPage";
import { VariablesPage } from "./VariablesPage";

const KnowledgeGraphView = lazy(() => import("../components/KnowledgeGraphView"));

export type CatalogoTabId = "conceptos" | "paquetes" | "variables" | "cruces";

export const CATALOGO_TABS: ReadonlyArray<{ id: CatalogoTabId; label: string }> = [
  { id: "paquetes", label: "Paquetes" },
  { id: "conceptos", label: "Conceptos" },
  { id: "variables", label: "Variables" },
  { id: "cruces", label: "Mapa de cruces" },
];

export function parseCatalogoTab(raw: string | null | undefined): CatalogoTabId {
  const clean = (raw || "").trim().toLowerCase();
  if (
    clean === "conceptos" ||
    clean === "paquetes" ||
    clean === "variables" ||
    clean === "cruces"
  ) {
    return clean;
  }
  return "paquetes";
}

function MapaDeCrucesTab({ catalog }: { catalog: CoreCatalogData }) {
  const [params, setParams] = useSearchParams();
  const [joinGraph, setJoinGraph] = useState<JoinGraph | null>(null);
  const [edges, setEdges] = useState<CatalogEdgeRow[]>([]);
  const [variables, setVariables] = useState<CatalogVariableRow[]>([]);
  const [cwPreviews, setCwPreviews] = useState<Map<string, PreviewItem | null>>(new Map());
  const [loading, setLoading] = useState(true);
  const [conceptSearch, setConceptSearch] = useState("");
  const [leftDatasetKey, setLeftDatasetKey] = useState("");
  const [rightDatasetKey, setRightDatasetKey] = useState("");

  const urlClsKey = params.get("classification") || "";
  const urlConceptCode = params.get("concept") || "";

  useEffect(() => {
    let cancelled = false;
    loadJoinGraph(catalog.manifest)
      .then((jg) => {
        if (!cancelled) {
          setJoinGraph(jg);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    Promise.all([
      loadCatalogEdges(catalog.manifest).catch(() => []),
      loadCatalogVariables(catalog.manifest).catch(() => []),
      loadCrosswalkPreviews(catalog.manifest, catalog.nodes).catch(
        () => new Map<string, PreviewItem | null>()
      ),
    ]).then(([loadedEdges, loadedVars, loadedCw]) => {
      if (cancelled) return;
      setEdges(loadedEdges);
      setVariables(loadedVars);
      setCwPreviews(loadedCw);
    });

    return () => {
      cancelled = true;
    };
  }, [catalog.manifest, catalog.nodes]);

  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );
  const bundlesBySlug = useMemo(
    () => new Map(catalog.bundles.map((b) => [b.bundle_slug, b])),
    [catalog.bundles]
  );

  const entityClassifications = useMemo(
    () => listEntityClassifications(joinGraph),
    [joinGraph]
  );

  const effectiveClsKey = useMemo(() => {
    if (urlClsKey && joinGraph?.classifications?.[urlClsKey]) return urlClsKey;
    return entityClassifications[0]?.key || "";
  }, [entityClassifications, joinGraph, urlClsKey]);

  const visibleConcepts = useMemo(() => {
    if (!effectiveClsKey || !joinGraph) return [];
    return searchConceptsInClassification(joinGraph, effectiveClsKey, conceptSearch, 36);
  }, [conceptSearch, effectiveClsKey, joinGraph]);

  const activeConcept = useMemo(() => {
    const allInCls = joinGraph?.classifications?.[effectiveClsKey]?.concepts || [];
    if (allInCls.length === 0) return null;
    if (urlConceptCode) {
      const exact =
        allInCls.find((c) => c.code === urlConceptCode) ||
        allInCls.find(
          (c) => c.code.toUpperCase() === urlConceptCode.trim().toUpperCase()
        );
      if (exact) return exact;
    }
    return (
      allInCls.find((c) => c.code === "02") ||
      allInCls.find((c) => c.code === "020101") ||
      allInCls.find((c) => c.canonical_name.toLowerCase().includes("la paz")) ||
      visibleConcepts[0] ||
      allInCls[0]
    );
  }, [effectiveClsKey, joinGraph, urlConceptCode, visibleConcepts]);

  const conceptSituation = useMemo(
    () =>
      effectiveClsKey && activeConcept
        ? getConceptSituation(joinGraph, effectiveClsKey, activeConcept.code)
        : null,
    [activeConcept, effectiveClsKey, joinGraph]
  );

  const sharedEntityRoute = useMemo(
    () =>
      effectiveClsKey && activeConcept
        ? buildSharedEntityPathFromClassificationKey(
            effectiveClsKey,
            activeConcept.code,
            nodesByKey
          )
        : null,
    [activeConcept, effectiveClsKey, nodesByKey]
  );

  const datasetsSharingActiveCls = useMemo(() => {
    if (!effectiveClsKey) return [];
    const seen = new Set<string>();
    const out: Array<{
      nodeKey: string;
      title: string;
      bundleTitle: string;
      fieldName: string;
      browserReady: boolean;
    }> = [];
    for (const r of variables) {
      if (r.classification_node_key !== effectiveClsKey) continue;
      if (seen.has(r.owner_node_key)) continue;
      const node = nodesByKey.get(r.owner_node_key);
      if (!node || node.okf_type === "Crosswalk" || node.access_rights !== "PUBLIC") {
        continue;
      }
      seen.add(r.owner_node_key);
      const directOpen = Boolean(
        catalog.attributionsIndex?.by_node?.[r.owner_node_key]?.direct_l0
      );
      out.push({
        nodeKey: r.owner_node_key,
        title: scrubLayer1TextEs(node.title) || r.owner_concept_id,
        bundleTitle:
          scrubLayer1TextEs(bundlesBySlug.get(node.bundle_slug)?.title) ||
          node.bundle_slug,
        fieldName: r.field_name,
        browserReady: node.preview_pack !== null || directOpen,
      });
    }
    return out;
  }, [bundlesBySlug, catalog.attributionsIndex?.by_node, effectiveClsKey, nodesByKey, variables]);

  const effectiveLeftKey = useMemo(() => {
    if (
      leftDatasetKey &&
      datasetsSharingActiveCls.some((d) => d.nodeKey === leftDatasetKey)
    ) {
      return leftDatasetKey;
    }
    return datasetsSharingActiveCls[0]?.nodeKey || "";
  }, [datasetsSharingActiveCls, leftDatasetKey]);

  const leftSuggestionsByTarget = useMemo(() => {
    const map = new Map<string, JoinSuggestion>();
    if (!effectiveLeftKey || !effectiveClsKey) return map;
    const all = findJoinSuggestions(
      effectiveLeftKey,
      catalog.nodes,
      variables,
      edges,
      cwPreviews
    );
    for (const s of all) {
      if (s.classification === effectiveClsKey) {
        map.set(s.targetNodeKey, s);
      }
    }
    return map;
  }, [catalog.nodes, cwPreviews, edges, effectiveClsKey, effectiveLeftKey, variables]);

  const rightChoices = useMemo(
    () =>
      datasetsSharingActiveCls
        .filter((d) => d.nodeKey !== effectiveLeftKey)
        .map((d) => ({
          ...d,
          suggestion: leftSuggestionsByTarget.get(d.nodeKey) || null,
        })),
    [datasetsSharingActiveCls, effectiveLeftKey, leftSuggestionsByTarget]
  );

  const effectiveRightKey = useMemo(() => {
    if (rightDatasetKey && rightChoices.some((d) => d.nodeKey === rightDatasetKey)) {
      return rightDatasetKey;
    }
    return rightChoices[0]?.nodeKey || "";
  }, [rightChoices, rightDatasetKey]);

  const joinLabUrl =
    effectiveLeftKey && effectiveRightKey && effectiveClsKey && activeConcept
      ? `/laboratorio?dataset=${encodeURIComponent(
          effectiveLeftKey
        )}&join=${encodeURIComponent(effectiveRightKey)}&on=${encodeURIComponent(
          effectiveClsKey
        )}&concept=${encodeURIComponent(activeConcept.code)}`
      : "/laboratorio";

  const selectEntity = (clsKey: string, code: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", "cruces");
    if (clsKey) next.set("classification", clsKey);
    else next.delete("classification");
    if (clsKey && code) next.set("concept", code);
    else next.delete("concept");
    setParams(next, { replace: true });
  };

  const resolveNodePath = (nodeKey: string): string => {
    const n = nodesByKey.get(nodeKey);
    if (n) return buildCanonicalNodePath(n);
    return buildCanonicalNodePathFromKey(nodeKey, nodesByKey) || "/catalogo";
  };

  const graphNodes = useMemo(() => {
    if (conceptSituation && conceptSituation.matchingNodeKeys.size > 0) {
      const scoped = catalog.nodes.filter(
        (n) =>
          conceptSituation.matchingNodeKeys.has(n.node_key) ||
          n.node_key === effectiveClsKey
      );
      if (scoped.length > 0) return scoped.slice(0, 120);
    }
    return catalog.nodes
      .filter(
        (n) =>
          n.okf_type === "Classification" ||
          n.okf_type === "Dataset" ||
          n.okf_type === "View"
      )
      .slice(0, 120);
  }, [catalog.nodes, conceptSituation, effectiveClsKey]);

  if (loading) {
    return (
      <div className="editorial-sheet p-6 text-sm text-[var(--dm-text-muted)]">
        Cargando mapa de cruces territoriales e institucionales...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {entityClassifications.length > 0 && activeConcept && (
        <section className="editorial-sheet p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 max-w-2xl">
              <div className="editorial-kicker">
                Cobertura transversal por departamento, municipio o institución
              </div>
              <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
                Explorar cruces por entidad compartida
              </h2>
              <p className="text-xs text-[var(--dm-text-muted)] leading-relaxed">
                Selecciona una dimensión territorial o institucional para ver todos los
                conjuntos de datos y gráficas precalculadas que cubren la misma entidad,
                abrir su ficha enciclopédica transversal o lanzar un cruce reproducible.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {entityClassifications.slice(0, 8).map((cls) => {
                const selected = cls.key === effectiveClsKey;
                return (
                  <button
                    key={cls.key}
                    type="button"
                    onClick={() => {
                      setConceptSearch("");
                      selectEntity(cls.key, "");
                    }}
                    className={`px-3 py-1.5 rounded-[3px] text-xs font-bold transition-colors cursor-pointer tabular-nums ${
                      selected
                        ? "bg-[var(--dm-primary)] text-white"
                        : "bg-[var(--dm-surface-low)] border border-[var(--dm-border)] text-[var(--dm-primary)] hover:border-[var(--dm-interactive)]"
                    }`}
                  >
                    <span>{cls.shortLabel}</span>
                    <span
                      className={`ml-1.5 font-mono text-[10.5px] ${
                        selected ? "text-[#dce8ff]" : "text-[var(--dm-text-subtle)]"
                      }`}
                    >
                      {cls.conceptCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative max-w-md">
            <MapPin
              className="w-3.5 h-3.5 text-[var(--dm-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={conceptSearch}
              onChange={(e) => setConceptSearch(e.target.value)}
              aria-label="Buscar entidad compartida por nombre o código"
              placeholder={`Buscar en ${shortClassificationLabel(
                effectiveClsKey,
                nodesByKey.get(effectiveClsKey)?.title
              ).toLowerCase()} por nombre o código oficial...`}
              className="w-full pl-9 pr-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs focus:outline-none focus:border-[var(--dm-interactive)]"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {visibleConcepts.slice(0, 24).map((c) => {
              const selected = c.code === activeConcept.code;
              return (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => selectEntity(effectiveClsKey, c.code)}
                  className={`px-2.5 py-1 rounded-[2px] text-xs font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 tabular-nums ${
                    selected
                      ? "bg-[var(--dm-interactive)] text-white border-[var(--dm-interactive)]"
                      : "bg-[var(--dm-surface-low)] text-[var(--dm-primary)] border-[var(--dm-border)] hover:border-[var(--dm-interactive)]"
                  }`}
                >
                  <span>{c.label}</span>
                  <span
                    className={`font-mono text-[10px] ${
                      selected ? "text-[#dce8ff]" : "text-[var(--dm-text-subtle)]"
                    }`}
                  >
                    {c.code}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selected entity summary + Shared Entity Sheet deep-link + Dataset coverage */}
          <div className="rounded-[3px] border border-[var(--dm-border)] bg-[#fcfbf8] p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--dm-border-subtle)]">
              <div className="space-y-1">
                <h3 className="font-editorial text-lg font-semibold text-[var(--dm-primary)]">
                  {activeConcept.label}{" "}
                  <span className="font-mono text-xs font-normal text-[var(--dm-text-subtle)] tabular-nums">
                    ({activeConcept.code})
                  </span>
                </h3>
                {conceptSituation && (
                  <p className="text-xs text-[var(--dm-text-muted)] tabular-nums">
                    Presente en{" "}
                    <strong className="text-[var(--dm-primary)]">
                      {conceptSituation.counts.totalDatasets} conjuntos de datos
                    </strong>{" "}
                    ({conceptSituation.counts.observedDatasets} con filas observadas ·{" "}
                    {conceptSituation.counts.declaredDatasets} declarados) y{" "}
                    <strong className="text-[var(--dm-primary)]">
                      {conceptSituation.counts.totalViews} gráficas precalculadas
                    </strong>
                    .
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {sharedEntityRoute && (
                  <Link
                    to={sharedEntityRoute}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white font-bold transition-colors"
                  >
                    <span>Abrir ficha de entidad →</span>
                  </Link>
                )}
                <Link
                  to={joinLabUrl}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white font-bold transition-colors"
                >
                  <span>Cruzar en Laboratorio SQL →</span>
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-[3px] bg-white border border-[var(--dm-border)] p-3.5 space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-primary)] flex items-center gap-1.5 tabular-nums">
                  <Database className="w-3.5 h-3.5 text-[var(--dm-interactive)]" aria-hidden="true" />
                  <span>
                    Conjuntos de datos que cubren esta entidad (
                    {conceptSituation?.datasets.length ?? datasetsSharingActiveCls.length})
                  </span>
                </div>

                {conceptSituation && conceptSituation.datasets.length > 0 ? (
                  <div className="divide-y divide-[var(--dm-border-subtle)] max-h-64 overflow-y-auto pr-1">
                    {conceptSituation.datasets.map((ds) => (
                      <div
                        key={ds.node_key}
                        className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <Link
                            to={resolveNodePath(ds.node_key)}
                            className="font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] hover:underline block truncate"
                          >
                            {scrubLayer1TextEs(ds.title)}
                          </Link>
                          <div className="text-[11px] text-[var(--dm-text-muted)] flex flex-wrap items-center gap-1.5">
                            <span>
                              {scrubLayer1TextEs(
                                bundlesBySlug.get(ds.bundle_slug)?.title
                              ) || ds.bundle_slug}
                            </span>
                            <span>·</span>
                            <span>{describeJoinModeEs(ds.mode)}</span>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-[2px] text-[10.5px] font-bold tabular-nums border inline-flex items-center gap-1 shrink-0 ${
                            ds.coverage_mode === "observed"
                              ? "bg-[#ecfdf5] border-[#b7e4d3] text-[var(--dm-success)]"
                              : "bg-[var(--dm-surface-low)] border-[var(--dm-border)] text-[var(--dm-text-muted)]"
                          }`}
                        >
                          {ds.coverage_mode === "observed" && (
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          )}
                          {ds.coverage_mode === "observed"
                            ? ds.observed_rows !== null
                              ? `${ds.observed_rows.toLocaleString("es-BO")} filas`
                              : "Observado"
                            : "Declarado"}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--dm-text-muted)]">
                    Selecciona cualquier entidad arriba para inspeccionar su matriz de
                    cobertura.
                  </p>
                )}
              </div>

              <div className="space-y-3">
                <div className="rounded-[3px] bg-white border border-[var(--dm-border)] p-3.5 space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-primary)] flex items-center gap-1.5 tabular-nums">
                    <BarChart3 className="w-3.5 h-3.5 text-[var(--dm-accent)]" aria-hidden="true" />
                    <span>
                      Gráficas precalculadas relacionadas (
                      {conceptSituation?.views.length ?? 0})
                    </span>
                  </div>
                  {conceptSituation && conceptSituation.views.length > 0 ? (
                    <div className="divide-y divide-[var(--dm-border-subtle)] max-h-36 overflow-y-auto pr-1">
                      {conceptSituation.views.map((v) => (
                        <div
                          key={v.node_key}
                          className="py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-semibold text-[var(--dm-primary)] truncate">
                            {scrubLayer1TextEs(v.title)}
                          </span>
                          <Link
                            to={resolveNodePath(v.node_key)}
                            className="inline-flex items-center gap-1 text-[var(--dm-interactive)] font-bold hover:underline shrink-0"
                          >
                            <span>Abrir</span>
                            <ArrowRight className="w-3 h-3" aria-hidden="true" />
                          </Link>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--dm-text-muted)]">
                      Consulta la galería general en Gráficas o arma un cruce a medida abajo.
                    </p>
                  )}
                </div>

                {datasetsSharingActiveCls.length >= 2 && (
                  <div className="rounded-[3px] bg-white border border-[var(--dm-border)] p-3.5 space-y-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-primary)] flex items-center gap-1.5">
                      <GitMerge className="w-3.5 h-3.5 text-[var(--dm-accent)]" aria-hidden="true" />
                      <span>Combinar dos conjuntos por {activeConcept.label}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={effectiveLeftKey}
                        onChange={(e) => setLeftDatasetKey(e.target.value)}
                        aria-label="Primer conjunto de datos para cruzar"
                        className="px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs"
                      >
                        {datasetsSharingActiveCls.map((d) => (
                          <option key={d.nodeKey} value={d.nodeKey}>
                            {d.bundleTitle} ({d.fieldName})
                          </option>
                        ))}
                      </select>
                      <select
                        value={effectiveRightKey}
                        onChange={(e) => setRightDatasetKey(e.target.value)}
                        aria-label="Segundo conjunto de datos para cruzar"
                        className="px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs"
                      >
                        {rightChoices.map((d) => (
                          <option key={d.nodeKey} value={d.nodeKey}>
                            {d.bundleTitle} ({d.fieldName}) ·{" "}
                            {describeJoinModeEs(d.suggestion?.mode)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Link
                      to={joinLabUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white text-xs font-bold transition-colors"
                    >
                      <span>Cruzar en Laboratorio SQL →</span>
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      <Suspense
        fallback={
          <div className="editorial-sheet p-8 text-center text-sm text-[var(--dm-text-muted)]">
            Cargando red visual de relaciones entre paquetes...
          </div>
        }
      >
        <KnowledgeGraphView nodes={graphNodes} edges={edges} />
      </Suspense>
    </div>
  );
}

interface CatalogoPageProps {
  catalog: CoreCatalogData;
  searchEngine: CatalogSearchEngine;
}

export function CatalogoPage({ catalog, searchEngine }: CatalogoPageProps) {
  const [params, setParams] = useSearchParams();
  const baseId = useId();
  const tabButtonRefs = useRef<Record<CatalogoTabId, HTMLButtonElement | null>>({
    conceptos: null,
    paquetes: null,
    variables: null,
    cruces: null,
  });

  const rawTab = params.get("tab");
  const activeTab = parseCatalogoTab(rawTab);

  // Normalize invalid ?tab= values (e.g. ?tab=sql or ?tab=inexistente_999) cleanly to default "paquetes"
  useEffect(() => {
    if (rawTab && parseCatalogoTab(rawTab) === "paquetes" && rawTab.toLowerCase() !== "paquetes") {
      const next = new URLSearchParams(params);
      next.delete("tab");
      setParams(next, { replace: true });
    }
  }, [params, rawTab, setParams]);

  useEffect(() => {
    const btn = tabButtonRefs.current[activeTab];
    if (btn && typeof btn.scrollIntoView === "function") {
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [activeTab]);

  const switchTab = (nextTab: CatalogoTabId) => {
    if (nextTab === activeTab) return;
    const next = new URLSearchParams(params);
    if (nextTab === "paquetes") {
      next.delete("tab");
    } else {
      next.set("tab", nextTab);
    }
    // Push history entry so browser Back & Forward traverse tab switches cleanly
    setParams(next, { replace: false });
  };

  const countByTab: Record<CatalogoTabId, number> = {
    conceptos: catalog.nodes.length,
    paquetes: catalog.bundles.length,
    variables: catalog.manifest.tables.catalog_variables.rows,
    cruces: catalog.nodes.filter((n) => n.okf_type === "Classification").length,
  };

  const activeTabDomId = `${baseId}-tab-${activeTab}`;

  return (
    <div className="space-y-6">
      <header className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="editorial-kicker">
              Descubrimiento transversal de recursos públicos
            </div>
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--dm-primary)]">
              Catálogo
            </h1>
            <p className="text-sm text-[var(--dm-text-muted)] max-w-2xl">
              Busca cualquier concepto de manera independiente o explora los paquetes de
              datos, variables estadísticas y enlaces territoriales que los conectan.
            </p>
          </div>

          {/* Contextual CTA strictly outside role="tablist" (no 5th SQL tab!) */}
          <Link
            to="/laboratorio"
            className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] inline-flex items-center gap-1.5 transition-colors shrink-0"
          >
            <span>Cruzar en Laboratorio SQL →</span>
          </Link>
        </div>

        {/* Strict 4-tab discovery switcher: [Conceptos | Paquetes | Variables | Mapa de cruces] */}
        <div
          role="tablist"
          aria-label="Vistas de descubrimiento del catálogo"
          className="flex items-center overflow-x-auto border-b border-[var(--dm-border)]"
        >
          {CATALOGO_TABS.map((tabItem, idx) => {
            const selected = activeTab === tabItem.id;
            const tabDomId = `${baseId}-tab-${tabItem.id}`;
            return (
              <button
                key={tabItem.id}
                ref={(el) => {
                  tabButtonRefs.current[tabItem.id] = el;
                }}
                id={tabDomId}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => switchTab(tabItem.id)}
                onKeyDown={(e) => {
                  if (
                    e.key === "ArrowRight" ||
                    e.key === "ArrowLeft" ||
                    e.key === "Home" ||
                    e.key === "End"
                  ) {
                    e.preventDefault();
                    let nextIdx = idx;
                    if (e.key === "ArrowRight") {
                      nextIdx = (idx + 1) % CATALOGO_TABS.length;
                    } else if (e.key === "ArrowLeft") {
                      nextIdx = (idx - 1 + CATALOGO_TABS.length) % CATALOGO_TABS.length;
                    } else if (e.key === "Home") {
                      nextIdx = 0;
                    } else if (e.key === "End") {
                      nextIdx = CATALOGO_TABS.length - 1;
                    }
                    const nextTab = CATALOGO_TABS[nextIdx].id;
                    switchTab(nextTab);
                    tabButtonRefs.current[nextTab]?.focus();
                  }
                }}
                className={`relative px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm whitespace-nowrap flex-none cursor-pointer transition-colors border-b-2 -mb-[1px] inline-flex items-center gap-1.5 ${
                  selected
                    ? "border-[var(--dm-accent)] text-[var(--dm-primary)] font-bold"
                    : "border-transparent text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                }`}
              >
                <span>{tabItem.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-[2px] text-[11px] font-mono tabular-nums ${
                    selected
                      ? "bg-[var(--dm-accent-soft)] text-[var(--dm-accent)]"
                      : "bg-[var(--dm-surface-low)] text-[var(--dm-text-subtle)]"
                  }`}
                >
                  {countByTab[tabItem.id]}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      <div role="tabpanel" aria-labelledby={activeTabDomId} className="min-w-0">
        {activeTab === "conceptos" && (
          <ExplorePage
            catalog={catalog}
            searchEngine={searchEngine}
            embeddedInCatalogo
            hydrationVersion={searchEngine.revision}
          />
        )}
        {activeTab === "paquetes" && (
          <NodesPage catalog={catalog} embeddedInCatalogo />
        )}
        {activeTab === "variables" && (
          <VariablesPage catalog={catalog} embeddedInCatalogo />
        )}
        {activeTab === "cruces" && <MapaDeCrucesTab catalog={catalog} />}
      </div>
    </div>
  );
}

export default CatalogoPage;
