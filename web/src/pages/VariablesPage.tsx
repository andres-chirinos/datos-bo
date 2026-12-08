import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, GitMerge, Search, Sparkles } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { loadCatalogEdges, loadCatalogVariables } from "../lib/catalogClient";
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
import type { CatalogEdgeRow, CatalogVariableRow, PreviewItem } from "../types/catalog";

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
  const [rows, setRows] = useState<CatalogVariableRow[]>([]);
  const [edges, setEdges] = useState<CatalogEdgeRow[]>([]);
  const [cwPreviews, setCwPreviews] = useState<Map<string, PreviewItem | null>>(new Map());
  const [clsPreviews, setClsPreviews] = useState<Map<string, PreviewItem | null>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [query, setQuery] = useState("");
  const [bundleSlug, setBundleSlug] = useState("");
  const [fieldType, setFieldType] = useState("");
  const [dimension, setDimension] = useState<VariableDimension | "">("");
  const [classificationKey, setClassificationKey] = useState("");

  // Shared Concept Explorer (join without memorizing INE codes)
  const [activeClsKey, setActiveClsKey] = useState("");
  const [selectedConceptCode, setSelectedConceptCode] = useState("");
  const [leftDatasetKey, setLeftDatasetKey] = useState("");
  const [rightDatasetKey, setRightDatasetKey] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadCatalogVariables(catalog.manifest),
      loadCatalogEdges(catalog.manifest),
      loadCrosswalkPreviews(catalog.manifest, catalog.nodes),
      loadClassificationPreviews(catalog.manifest, catalog.nodes),
    ])
      .then(([vars, loadedEdges, loadedCw, loadedCls]) => {
        if (cancelled) return;
        setRows(vars);
        setEdges(loadedEdges);
        setCwPreviews(loadedCw);
        setClsPreviews(loadedCls);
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

  // Classifications that have human-readable concepts (via preview or crosswalk)
  const conceptsByClassification = useMemo(() => {
    const map = new Map<string, SharedConceptOption[]>();
    for (const [clsKey] of classificationOptions) {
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
  }, [catalog.nodes, classificationOptions, clsPreviews, cwPreviews, edges]);

  const effectiveClsKey = useMemo(() => {
    if (activeClsKey && conceptsByClassification.has(activeClsKey)) return activeClsKey;
    return Array.from(conceptsByClassification.keys())[0] || "";
  }, [activeClsKey, conceptsByClassification]);

  const activeConcepts = useMemo(
    () => (effectiveClsKey ? conceptsByClassification.get(effectiveClsKey) || [] : []),
    [conceptsByClassification, effectiveClsKey]
  );

  const activeConcept = useMemo(() => {
    if (activeConcepts.length === 0) return null;
    if (selectedConceptCode) {
      const found = activeConcepts.find((c) => c.code === selectedConceptCode);
      if (found) return found;
    }
    return (
      activeConcepts.find((c) => c.canonicalName.toLowerCase().includes("la paz")) ||
      activeConcepts[0]
    );
  }, [activeConcepts, selectedConceptCode]);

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

      {/* Shared Concepts & Crosswalk Explorer (human-readable concepts without memorizing INE codes) */}
      {!loading && activeConcept && effectiveClsKey && (
        <section className="owid-paper-sheet p-5 space-y-4 border-t-2 border-t-[var(--dm-interactive)]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="owid-kicker flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                Unión por concepto compartido (sin memorizar códigos)
              </div>
              <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
                Comparte un concepto entre múltiples fuentes vía Crosswalk
              </h2>
              <p className="text-xs text-[var(--dm-text-muted)] max-w-2xl">
                Cada institución nombra el mismo concepto de forma distinta (sigla, mayúsculas, con
                o sin tilde, o código numérico). Selecciona un concepto humano para ver qué datasets
                lo comparten y cruzarlos directo en el Explorador.
              </p>
            </div>

            {conceptsByClassification.size > 1 && (
              <select
                value={effectiveClsKey}
                onChange={(e) => {
                  setActiveClsKey(e.target.value);
                  setSelectedConceptCode("");
                }}
                aria-label="Seleccionar clasificador"
                className="px-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs font-mono"
              >
                {Array.from(conceptsByClassification.keys()).map((k) => (
                  <option key={k} value={k}>
                    {nodesByKey.get(k)?.title || k}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Human-readable concept pills */}
          <div className="flex flex-wrap gap-1.5">
            {activeConcepts.map((c) => {
              const selected = c.code === activeConcept.code;
              return (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => setSelectedConceptCode(c.code)}
                  className={`px-3 py-1.5 rounded-[3px] text-xs font-bold transition cursor-pointer ${
                    selected
                      ? "bg-[var(--dm-interactive)] text-white shadow-sm"
                      : "bg-[var(--dm-surface-low)] text-[var(--dm-primary)] border border-[var(--dm-border)] hover:border-[var(--dm-interactive)]"
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>

          {/* Concept equivalence & instant Crosswalk Join launcher */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-[var(--dm-border-subtle)]">
            <div className="rounded-[3px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] p-3.5 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-text-subtle)]">
                Variantes unificadas automáticamente por Crosswalk
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {activeConcept.aliases.map((al) => (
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
              <p className="text-[11px] text-[var(--dm-text-muted)]">
                Clasificador canónico:{" "}
                <Link
                  to={`/concepto/${encodeURIComponent(effectiveClsKey)}`}
                  className="font-mono text-[var(--dm-interactive)] hover:underline"
                >
                  {effectiveClsKey}
                </Link>{" "}
                · {datasetsSharingActiveCls.length} dataset(s) compatibles.
              </p>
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
