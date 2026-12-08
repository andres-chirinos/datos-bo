import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { loadCatalogVariables } from "../lib/catalogClient";
import { VariableSearchEngine } from "../lib/searchEngine";
import type { CatalogVariableRow } from "../types/catalog";

interface Props {
  catalog: CoreCatalogData;
}

export function VariablesPage({ catalog }: Props) {
  const [rows, setRows] = useState<CatalogVariableRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [bundleSlug, setBundleSlug] = useState("");
  const [fieldType, setFieldType] = useState("");
  const [onlyClassified, setOnlyClassified] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadCatalogVariables(catalog.manifest)
      .then((data) => {
        if (!cancelled) setRows(data);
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

  const engine = useMemo(() => new VariableSearchEngine(rows), [rows]);
  const bundleOptions = useMemo(
    () => Array.from(new Set(rows.map((r) => r.bundle_slug))).sort(),
    [rows]
  );
  const typeOptions = useMemo(
    () => Array.from(new Set(rows.map((r) => r.field_type || "string"))).sort(),
    [rows]
  );

  const hits = useMemo(
    () =>
      engine.search(query, {
        bundleSlug: bundleSlug || undefined,
        fieldType: fieldType || undefined,
        onlyClassified,
      }),
    [engine, query, bundleSlug, fieldType, onlyClassified]
  );

  return (
    <div className="space-y-6">
      <div className="pb-3 border-b border-[var(--dm-border)]">
        <div className="owid-kicker">Diccionario transversal de esquemas</div>
        <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)] mt-0.5">
          Variables
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] mt-1">
          Columnas, tipos de dato y enlaces semánticos a clasificaciones territoriales ({rows.length} variables indexadas bajo demanda).
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-64">
          <Search className="w-4 h-4 text-[var(--dm-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id="main-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar columna, descripción o clasificación (ej. municipio, cod_ine, reservas)..."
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

        <label className="inline-flex items-center gap-2 text-xs font-bold text-[var(--dm-primary)] bg-white border border-[var(--dm-border)] px-3 py-2 rounded-[3px] cursor-pointer">
          <input
            type="checkbox"
            checked={onlyClassified}
            onChange={(e) => setOnlyClassified(e.target.checked)}
            className="accent-[var(--dm-interactive)]"
          />
          Solo con clasificación (INE DPA)
        </label>
      </div>

      {loading && <div className="text-sm text-[var(--dm-text-muted)]">Cargando diccionario de variables...</div>}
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
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Dataset / Fuente</th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Tipo</th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Clasificación</th>
                  <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Descripción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                {hits.slice(0, 200).map((v) => (
                  <tr key={v.variable_row_key} className="hover:bg-[#fbfaf6]">
                    <td className="px-3 py-2 font-mono font-bold text-[var(--dm-primary)]">
                      {v.field_name}
                      <span className="block text-[11px] font-normal text-[var(--dm-text-subtle)]">
                        {v.resource_name}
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
                    <td className="px-3 py-2 font-mono text-[var(--dm-text-muted)]">{v.field_type}</td>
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
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
