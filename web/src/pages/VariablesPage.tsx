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

  const hits = useMemo(
    () =>
      engine.search(query, {
        bundleSlug: bundleSlug || undefined,
        onlyClassified,
      }),
    [engine, query, bundleSlug, onlyClassified]
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)]">Variables</h1>
        <p className="text-sm text-[var(--dm-text-muted)]">
          Diccionario transversal de columnas, tipos y enlaces a clasificaciones territoriales ({rows.length} variables indexadas bajo demanda).
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar columna, descripción o clasificación (ej. municipio, cod_ine, reservas)..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[var(--dm-accent)]"
          />
        </div>

        <select
          value={bundleSlug}
          onChange={(e) => setBundleSlug(e.target.value)}
          aria-label="Filtrar por nodo"
          className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
        >
          <option value="">Todos los nodos</option>
          {bundleOptions.map((slug) => (
            <option key={slug} value={slug}>
              {slug}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
          <input
            type="checkbox"
            checked={onlyClassified}
            onChange={(e) => setOnlyClassified(e.target.checked)}
          />
          Solo con clasificación (INE DPA)
        </label>
      </div>

      {loading && <div className="text-sm text-slate-500">Cargando diccionario de variables...</div>}
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}

      {!loading && !error && (
        <div className="rounded-xl border border-[var(--dm-border)] bg-white overflow-hidden">
          <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
            Mostrando {Math.min(hits.length, 200)} de <strong>{hits.length}</strong> coincidencias
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="text-left px-3 py-2">Variable</th>
                  <th className="text-left px-3 py-2">Dataset / Nodo</th>
                  <th className="text-left px-3 py-2">Tipo</th>
                  <th className="text-left px-3 py-2">Clasificación</th>
                  <th className="text-left px-3 py-2">Descripción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {hits.slice(0, 200).map((v) => (
                  <tr key={v.variable_row_key} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono font-medium text-slate-900">
                      {v.field_name}
                      <span className="block text-[11px] font-normal text-slate-400">{v.resource_name}</span>
                    </td>
                    <td className="px-3 py-2">
                      <Link
                        to={`/concepto/${encodeURIComponent(v.owner_node_key)}`}
                        className="font-mono text-[var(--dm-accent)] hover:underline"
                      >
                        {v.owner_node_key}
                      </Link>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600">{v.field_type}</td>
                    <td className="px-3 py-2">
                      {v.classification_node_key ? (
                        <Link
                          to={`/concepto/${encodeURIComponent(v.classification_node_key)}`}
                          className="px-2 py-0.5 rounded bg-[var(--dm-accent-soft)] text-[var(--dm-primary)] font-mono hover:underline"
                        >
                          {v.classification_node_key}
                        </Link>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-600 max-w-md">{v.description || v.title || "—"}</td>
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
