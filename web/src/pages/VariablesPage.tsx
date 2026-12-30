import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, RotateCcw, Search, X } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { loadCatalogVariables } from "../lib/catalogClient";
import { describeLogicalTypeEs, scrubLayer1TextEs } from "../lib/humanLabels";
import { buildCanonicalNodePath, buildCanonicalNodePathFromKey } from "../lib/routing";
import {
  classifyVariableDimension,
  VariableSearchEngine,
  type VariableDimension,
} from "../lib/searchEngine";
import type { CatalogVariableRow } from "../types/catalog";

const VARIABLES_PAGE_SIZE = 50;

interface VariablesPageProps {
  catalog: CoreCatalogData;
  embeddedInCatalogo?: boolean;
}

const DIMENSION_META: Record<
  VariableDimension,
  { label: string; hint: string; badgeClass: string }
> = {
  classification: {
    label: "Clasificación compartida",
    hint: "Enlazada a un clasificador oficial (departamentos, municipios, entidades, etc.)",
    badgeClass:
      "bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] border-[#bfd1f7]",
  },
  temporal: {
    label: "Temporalidad",
    hint: "Fechas, años, meses, periodos y marcas de tiempo",
    badgeClass: "bg-[#ecfdf5] text-[var(--dm-success)] border-[#b7e4d3]",
  },
  geo: {
    label: "Geografía",
    hint: "Coordenadas geográficas, departamentos, municipios y ubicaciones",
    badgeClass: "bg-[var(--dm-warn-soft)] text-[var(--dm-warn)] border-[#e8cfa5]",
  },
  numeric: {
    label: "Indicador numérico",
    hint: "Variables cuantitativas, montos, tasas, volúmenes y conteos",
    badgeClass:
      "bg-[var(--dm-surface-low)] text-[var(--dm-primary)] border-[var(--dm-border)]",
  },
  categorical: {
    label: "Categoría o entidad",
    hint: "Instituciones, nombres, tipos, sectores y atributos descriptivos",
    badgeClass:
      "bg-[var(--dm-neutral)] text-[var(--dm-secondary)] border-[var(--dm-border)]",
  },
};

export function VariablesPage({
  catalog,
  embeddedInCatalogo = false,
}: VariablesPageProps) {
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<CatalogVariableRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(VARIABLES_PAGE_SIZE);

  const query = params.get("q") || "";
  const [qInput, setQInput] = useState(query);
  const deferredQ = useDeferredValue(qInput);
  const effectiveQ = qInput.trim() === "" ? "" : deferredQ;
  const bundleSlug = params.get("bundle") || "";
  const fieldType = params.get("dtype") || "";
  const classificationKey = params.get("classification") || "";
  const rawDim = params.get("dim") || "";
  const dimension: VariableDimension | "" =
    rawDim in DIMENSION_META ? (rawDim as VariableDimension) : "";

  useEffect(() => {
    setQInput(query);
  }, [query]);

  useEffect(() => {
    setVisibleCount(VARIABLES_PAGE_SIZE);
  }, [effectiveQ, bundleSlug, fieldType, classificationKey, dimension]);

  useEffect(() => {
    let cancelled = false;
    loadCatalogVariables(catalog.manifest)
      .then((vars) => {
        if (!cancelled) setRows(vars);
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
  }, [catalog.manifest]);

  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );
  const bundlesBySlug = useMemo(
    () => new Map(catalog.bundles.map((b) => [b.bundle_slug, b])),
    [catalog.bundles]
  );

  const engine = useMemo(() => new VariableSearchEngine(rows), [rows]);

  const dimensionByKey = useMemo(() => {
    const map = new Map<string, VariableDimension>();
    for (const r of rows) {
      map.set(r.variable_row_key, classifyVariableDimension(r));
    }
    return map;
  }, [rows]);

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
        counts.set(
          r.classification_node_key,
          (counts.get(r.classification_node_key) ?? 0) + 1
        );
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
    for (const dim of dimensionByKey.values()) {
      counts[dim] += 1;
    }
    return counts;
  }, [dimensionByKey]);

  const hits = useMemo(
    () =>
      engine.search(effectiveQ, {
        bundleSlug: bundleSlug || undefined,
        fieldType: fieldType || undefined,
        onlyClassified: classificationKey === "__any__",
        classificationKey:
          classificationKey && classificationKey !== "__any__"
            ? classificationKey
            : undefined,
        dimension: dimension || undefined,
      }),
    [bundleSlug, classificationKey, dimension, effectiveQ, engine, fieldType]
  );

  const setParam = (key: string, val: string, replace = true) => {
    const next = new URLSearchParams(params);
    if (val) next.set(key, val);
    else next.delete(key);
    setParams(next, { replace });
  };

  const updateSearchQuery = (val: string) => {
    setQInput(val);
    const next = new URLSearchParams(params);
    if (val) next.set("q", val);
    else next.delete("q");
    setParams(next, { replace: true });
  };

  const resetFilters = () => {
    setQInput("");
    const next = new URLSearchParams();
    if (embeddedInCatalogo) next.set("tab", "variables");
    setParams(next, { replace: true });
  };

  const resolveNodePath = (nodeKey: string): string => {
    const n = nodesByKey.get(nodeKey);
    if (n) return buildCanonicalNodePath(n);
    return buildCanonicalNodePathFromKey(nodeKey, nodesByKey) || "/catalogo";
  };

  return (
    <div className="space-y-5">
      {!embeddedInCatalogo && (
        <div className="pb-3 border-b border-[var(--dm-border)]">
          <div className="editorial-kicker">Diccionario transversal de campos y esquemas</div>
          <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)] mt-0.5">
            Variables estadísticas
          </h1>
          <p className="text-sm text-[var(--dm-text-muted)] mt-1 max-w-3xl">
            Explora las{" "}
            <span className="tabular-nums font-semibold">
              {catalog.manifest.tables.catalog_variables.rows}
            </span>{" "}
            variables documentadas por dimensión temática, tipo de dato y clasificador oficial.
          </p>
        </div>
      )}

      {/* Semantic dimension filter buttons */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setParam("dim", "", false)}
          className={`px-3 py-1.5 rounded-[3px] text-xs font-bold transition-colors cursor-pointer tabular-nums ${
            dimension === ""
              ? "bg-[var(--dm-primary)] text-white"
              : "bg-white border border-[var(--dm-border)] text-[var(--dm-primary)] hover:border-[var(--dm-interactive)]"
          }`}
        >
          Todas las dimensiones ({rows.length || catalog.manifest.tables.catalog_variables.rows})
        </button>
        {(Object.keys(DIMENSION_META) as VariableDimension[]).map((dim) => (
          <button
            key={dim}
            type="button"
            title={DIMENSION_META[dim].hint}
            onClick={() => setParam("dim", dimension === dim ? "" : dim, false)}
            className={`px-3 py-1.5 rounded-[3px] text-xs font-bold transition-colors cursor-pointer tabular-nums ${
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
      <div className="editorial-sheet p-3.5 sm:p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            className="w-4 h-4 text-[var(--dm-text-muted)] absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={qInput}
            onChange={(e) => updateSearchQuery(e.target.value)}
            aria-label="Buscar variable por nombre, descripción o paquete"
            placeholder="Buscar columna, indicador o descripción (ej. municipio, inflación, reservas)..."
            className="w-full pl-9 pr-8 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-sm focus:outline-none focus:border-[var(--dm-interactive)]"
          />
          {qInput && (
            <button
              type="button"
              onClick={() => updateSearchQuery("")}
              aria-label="Limpiar búsqueda de variables"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <select
          value={bundleSlug}
          onChange={(e) => setParam("bundle", e.target.value, false)}
          aria-label="Filtrar variables por paquete"
          className="px-3 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs sm:text-sm max-w-full min-w-0 truncate"
        >
          <option value="">Todos los paquetes</option>
          {bundleOptions.map((slug) => (
            <option key={slug} value={slug}>
              {scrubLayer1TextEs(bundlesBySlug.get(slug)?.title) || slug}
            </option>
          ))}
        </select>

        <select
          value={fieldType}
          onChange={(e) => setParam("dtype", e.target.value, false)}
          aria-label="Filtrar variables por tipo de dato"
          className="px-3 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs sm:text-sm max-w-full min-w-0 truncate"
        >
          <option value="">Todos los tipos</option>
          {typeOptions.map((ft) => (
            <option key={ft} value={ft}>
              {describeLogicalTypeEs(ft)}
            </option>
          ))}
        </select>

        <select
          value={classificationKey}
          onChange={(e) => setParam("classification", e.target.value, false)}
          aria-label="Filtrar variables por clasificador oficial"
          className="px-3 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs sm:text-sm max-w-full min-w-0 truncate"
        >
          <option value="">Todos los clasificadores</option>
          <option value="__any__">
            Con clasificador oficial ({dimensionCounts.classification})
          </option>
          {classificationOptions.map(([clsKey, count]) => (
            <option key={clsKey} value={clsKey}>
              {scrubLayer1TextEs(nodesByKey.get(clsKey)?.title) || clsKey} ({count})
            </option>
          ))}
        </select>
      </div>

      {loading && (
        <div className="editorial-sheet p-6 text-sm text-[var(--dm-text-muted)]">
          Cargando diccionario de variables estadísticas...
        </div>
      )}

      {error && (
        <div className="rounded-[3px] border border-[#e6bfb2] bg-[var(--dm-danger-soft)] p-4 text-sm text-[var(--dm-danger)]">
          {error}
        </div>
      )}

      {!loading && !error && hits.length === 0 && (
        <div className="editorial-sheet p-8 text-center space-y-3">
          <p className="text-sm text-[var(--dm-text-muted)]">
            No se encontraron variables con los criterios seleccionados.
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
      )}

      {!loading && !error && hits.length > 0 && (
        <div
          data-layer="2"
          aria-label="Diccionario de variables y contratos"
          className="editorial-sheet overflow-hidden"
        >
          <div className="px-4 py-2.5 bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dm-text-muted)] tabular-nums">
            <span>
              Mostrando{" "}
              <strong className="text-[var(--dm-primary)]">
                {Math.min(hits.length, visibleCount)}
              </strong>{" "}
              de <strong className="text-[var(--dm-primary)]">{hits.length}</strong>{" "}
              variables
            </span>
            <Link
              to="/laboratorio"
              className="font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
            >
              <span>Cruzar en Laboratorio SQL</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div
            tabIndex={0}
            role="region"
            data-layer="2"
            aria-label="Diccionario de variables y contratos"
            className="overflow-x-auto"
          >
            <table className="w-full text-xs tabular-nums">
              <thead className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)]">
                <tr>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">
                    Variable
                  </th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">
                    Dimensión
                  </th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">
                    Conjunto de datos / Paquete
                  </th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">
                    Tipo
                  </th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">
                    Clasificador oficial
                  </th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">
                    Descripción
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                {hits.slice(0, visibleCount).map((v) => {
                  const dim =
                    dimensionByKey.get(v.variable_row_key) ??
                    classifyVariableDimension(v);
                  const meta = DIMENSION_META[dim];
                  const ownerNode = nodesByKey.get(v.owner_node_key);
                  const ownerTitle =
                    scrubLayer1TextEs(ownerNode?.title) ||
                    scrubLayer1TextEs(bundlesBySlug.get(v.bundle_slug)?.title) ||
                    v.owner_concept_id;
                  const clsNode = v.classification_node_key
                    ? nodesByKey.get(v.classification_node_key)
                    : undefined;
                  const clsLabel = v.classification_node_key
                    ? scrubLayer1TextEs(clsNode?.title) || v.classification_node_key
                    : "";

                  return (
                    <tr key={v.variable_row_key} className="hover:bg-[#fbfaf6]">
                      <td className="px-3 py-2 font-mono font-bold text-[var(--dm-primary)]">
                        {v.field_name}
                        <span className="block text-[11px] font-sans font-normal text-[var(--dm-text-subtle)]">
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
                          to={resolveNodePath(v.owner_node_key)}
                          className="font-semibold text-[var(--dm-interactive)] hover:underline"
                        >
                          {ownerTitle}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-[var(--dm-text-muted)] whitespace-nowrap">
                        {describeLogicalTypeEs(v.field_type)}
                      </td>
                      <td className="px-3 py-2">
                        {v.classification_node_key ? (
                          <Link
                            to={resolveNodePath(v.classification_node_key)}
                            className="inline-block px-2 py-0.5 rounded-[2px] bg-[var(--dm-interactive-soft)] border border-[#bfd1f7] text-[var(--dm-interactive)] font-medium hover:underline"
                          >
                            {clsLabel}
                          </Link>
                        ) : (
                          <span className="text-[var(--dm-text-subtle)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-[var(--dm-text-muted)] max-w-md">
                        {scrubLayer1TextEs(v.description || v.title) || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {hits.length > visibleCount && (
            <div className="px-4 py-3 border-t border-[var(--dm-border)] bg-[var(--dm-surface-low)] flex items-center justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + VARIABLES_PAGE_SIZE)}
                className="px-4 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] transition-colors cursor-pointer tabular-nums"
              >
                Mostrar más (+{Math.min(VARIABLES_PAGE_SIZE, hits.length - visibleCount)})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default VariablesPage;
