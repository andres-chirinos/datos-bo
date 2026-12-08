import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Check,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  GitMerge,
  Lock,
  Table2,
} from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import {
  loadCatalogEdges,
  loadCatalogVariables,
  loadDocItem,
  loadPreviewItem,
} from "../lib/catalogClient";
import { findJoinSuggestions, loadCrosswalkPreviews } from "../lib/semanticJoins";
import type { CatalogEdgeRow, CatalogVariableRow, DocItem, PreviewItem } from "../types/catalog";
import { describeEntityTypeEs } from "../lib/dataspaceLabels";
import { GovernanceBadges } from "../components/GovernanceBadges";

interface Props {
  catalog: CoreCatalogData;
}

export function ConceptDetailPage({ catalog }: Props) {
  const { nodeKey: rawKey } = useParams();
  const nodeKey = rawKey ? decodeURIComponent(rawKey) : "";

  const node = useMemo(
    () => catalog.nodes.find((n) => n.node_key === nodeKey) || null,
    [catalog.nodes, nodeKey]
  );

  const [doc, setDoc] = useState<DocItem | null>(null);
  const [preview, setPreview] = useState<PreviewItem | null>(null);
  const [edges, setEdges] = useState<CatalogEdgeRow[]>([]);
  const [allEdges, setAllEdges] = useState<CatalogEdgeRow[]>([]);
  const [allVariables, setAllVariables] = useState<CatalogVariableRow[]>([]);
  const [cwPreviews, setCwPreviews] = useState<Map<string, PreviewItem | null>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!node) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      loadDocItem(catalog.manifest, node),
      loadPreviewItem(catalog.manifest, node),
      loadCatalogEdges(catalog.manifest),
      loadCatalogVariables(catalog.manifest),
      loadCrosswalkPreviews(catalog.manifest, catalog.nodes),
    ])
      .then(([loadedDoc, loadedPreview, loadedEdges, loadedVars, loadedCwPreviews]) => {
        if (cancelled) return;
        setDoc(loadedDoc);
        setPreview(loadedPreview);
        setAllEdges(loadedEdges);
        setAllVariables(loadedVars);
        setCwPreviews(loadedCwPreviews);
        setEdges(
          loadedEdges.filter(
            (e) => e.source_node_key === node.node_key || e.target_node_key === node.node_key
          )
        );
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
  }, [catalog.manifest, catalog.nodes, node]);

  const joinSuggestions = useMemo(() => {
    if (
      !node ||
      node.access_tier_hint === "L2" ||
      node.access_tier_hint === "L3" ||
      node.access_rights === "NON_PUBLIC"
    ) {
      return [];
    }
    return findJoinSuggestions(node.node_key, catalog.nodes, allVariables, allEdges, cwPreviews);
  }, [allEdges, allVariables, catalog.nodes, cwPreviews, node]);

  if (!node) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-3">
        <p className="text-sm text-slate-600">Concepto no encontrado: <code>{nodeKey}</code></p>
        <Link to="/explorar" className="text-sm text-[var(--dm-accent)] hover:underline">
          Volver a Explorar
        </Link>
      </div>
    );
  }

  const isRestrictedTier =
    node.access_tier_hint === "L2" ||
    node.access_tier_hint === "L3" ||
    node.access_rights === "NON_PUBLIC";
  const canLaunchVistas =
    !isRestrictedTier &&
    node.okf_type !== "Crosswalk" &&
    (node.okf_type === "Dataset" || node.okf_type === "View" || Boolean(preview));

  const copyCode = async (idx: number, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Link
          to="/explorar"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Explorar
        </Link>
        {canLaunchVistas && (
          <Link
            to={
              node.okf_type === "View"
                ? `/vistas?view=${encodeURIComponent(node.node_key)}`
                : `/vistas?dataset=${encodeURIComponent(node.node_key)}`
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white text-xs font-medium"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Abrir en Vistas
          </Link>
        )}
      </div>

      <header className="rounded-2xl border border-[var(--dm-border)] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
            {describeEntityTypeEs(node.okf_type)}
          </span>
          <Link
            to={`/explorar?bundle=${encodeURIComponent(node.bundle_slug)}`}
            className="font-mono text-[var(--dm-accent)] hover:underline"
          >
            {node.bundle_slug}
          </Link>
          <span className="text-slate-400">·</span>
          <code className="text-slate-500">{node.node_key}</code>
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">{node.title}</h1>
        {node.summary && <p className="text-sm text-slate-600">{node.summary}</p>}

        <GovernanceBadges
          accessTier={node.access_tier_hint}
          accessRights={node.access_rights}
          trustTier={node.trust_tier}
          cryptoVerified={node.crypto_verified}
          effectiveTlp={node.effective_tlp}
          showGlossaryToggle
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-xs">
          <div>
            <span className="text-slate-400 block">Cobertura temporal</span>
            <span className="font-medium text-slate-800">
              {node.temporal_start || "—"} → {node.temporal_end || "actualidad"}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Periodicidad</span>
            <span className="font-medium text-slate-800">{node.periodicity || "No declarada"}</span>
          </div>
          <div>
            <span className="text-slate-400 block">Formato principal</span>
            <span className="font-medium text-slate-800">{node.primary_media_type || "—"}</span>
          </div>
          <div>
            <span className="text-slate-400 block">Contexto LLM externo</span>
            <span className="font-medium text-slate-800">
              {node.allow_external_llm_context ? "Permitido" : "Restringido"}
            </span>
          </div>
        </div>
      </header>

      {isRestrictedTier && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-sm text-amber-900">
          <Lock className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
          <div className="space-y-1">
            <div className="font-semibold">Ficha de descubrimiento (solo metadatos · {node.access_tier_hint})</div>
            <p className="text-xs text-amber-800">
              Este recurso requiere autorización institucional previa. Las vistas previas tabulares,
              consultas directas en navegador y el contexto LLM están suprimidos por política ODKN.
              {doc?.governance_hint?.odrl_policy_ref?.ref && (
                <>
                  {" "}
                  Política ODRL:{" "}
                  <a
                    href={doc.governance_hint.odrl_policy_ref.ref}
                    target="_blank"
                    rel="noreferrer"
                    className="underline font-medium"
                  >
                    ver referencia
                  </a>
                  .
                </>
              )}
            </p>
          </div>
        </div>
      )}

      {loading && <div className="text-sm text-slate-500 py-4">Cargando ficha compilada...</div>}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>
      )}

      {doc && (
        <div className="space-y-6">
          {doc.inline_crosswalk_warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4" />
                Alertas de correspondencia no biyectiva (Crosswalk)
              </div>
              <ul className="text-xs text-amber-900 space-y-1">
                {doc.inline_crosswalk_warnings.map((w) => (
                  <li key={`${w.crosswalk_node_key}-${w.classification_node_key}`}>
                    <strong>{w.title}</strong> ({w.non_bijective_cardinalities.join(", ")}) sobre{" "}
                    <code>{w.classification_node_key}</code>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {doc.distributions.length > 0 && (
            <section className="rounded-xl border border-[var(--dm-border)] bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Download className="w-4 h-4 text-[var(--dm-accent)]" />
                Distribuciones
              </h2>
              <div className="divide-y divide-slate-100">
                {doc.distributions.map((d, idx) => {
                  const url = d.ref || d.path || "";
                  const isHttp = url.startsWith("https://") || url.startsWith("http://");
                  return (
                    <div key={idx} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 truncate">{d.name || url}</div>
                        <div className="text-slate-500 font-mono truncate">{d.media_type || "archivo"}</div>
                      </div>
                      {isHttp ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:border-[var(--dm-accent)] text-[var(--dm-accent)] font-medium"
                        >
                          Descargar <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="font-mono text-slate-500">{url}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {preview && (
            <section className="rounded-xl border border-[var(--dm-border)] bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Table2 className="w-4 h-4 text-[var(--dm-accent)]" />
                  Vista previa tabular
                </h2>
                <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                  {preview.rows_sampled} filas {preview.truncated ? "(muestra truncada)" : "(completo)"}
                </span>
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      {preview.columns.map((c) => (
                        <th key={c.name} className="text-left px-3 py-2 font-semibold text-slate-700 whitespace-nowrap">
                          {c.name}
                          <span className="ml-1 font-normal text-slate-400">({c.logical_type})</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {preview.rows.slice(0, 15).map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-50">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-1.5 text-slate-700 whitespace-nowrap max-w-xs truncate">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {doc.markdown_body.trim() && (
            <section className="rounded-xl border border-[var(--dm-border)] bg-white p-6 prose-odkn">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                {doc.markdown_body}
              </ReactMarkdown>
            </section>
          )}

          {doc.inline_variables.length > 0 && (
            <section className="rounded-xl border border-[var(--dm-border)] bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-slate-900">
                Variables y esquema ({doc.inline_variables.length})
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-96 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-3 py-2">Campo</th>
                      <th className="text-left px-3 py-2">Recurso</th>
                      <th className="text-left px-3 py-2">Tipo</th>
                      <th className="text-left px-3 py-2">Clasificación</th>
                      <th className="text-left px-3 py-2">Descripción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {doc.inline_variables.map((v) => (
                      <tr key={v.variable_row_key} className="hover:bg-slate-50">
                        <td className="px-3 py-1.5 font-mono font-medium text-slate-900">{v.field_name}</td>
                        <td className="px-3 py-1.5 text-slate-500">{v.resource_name}</td>
                        <td className="px-3 py-1.5 font-mono text-slate-600">{v.field_type}</td>
                        <td className="px-3 py-1.5">
                          {v.classification_node_key ? (
                            <Link
                              to={`/concepto/${encodeURIComponent(v.classification_node_key)}`}
                              className="text-[var(--dm-accent)] font-mono hover:underline"
                            >
                              {v.classification_node_key}
                            </Link>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-slate-600 max-w-md">{v.description || v.title || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {!isRestrictedTier && joinSuggestions.length > 0 && (
            <section className="rounded-xl border border-[var(--dm-border)] bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <GitMerge className="w-4 h-4 text-[var(--dm-accent)]" />
                  Cruces sugeridos ({joinSuggestions.length})
                </h2>
                <span className="text-xs text-slate-500">
                  Basado en clasificaciones semánticas compartidas y Crosswalks verificados
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {joinSuggestions.map((s) => (
                  <div
                    key={`${s.targetNodeKey}-${s.classification}`}
                    className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/concepto/${encodeURIComponent(s.targetNodeKey)}`}
                          className="font-semibold text-slate-900 hover:text-[var(--dm-accent)] hover:underline"
                        >
                          {s.targetTitle}
                        </Link>
                        {s.mode === "exact" && (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                            Exacto
                          </span>
                        )}
                        {s.mode === "crosswalk" && (
                          <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-medium">
                            Vía Crosswalk
                          </span>
                        )}
                        {s.mode === "close_match_requires_opt_in" && (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-medium">
                            Aproximado (closeMatch)
                          </span>
                        )}
                      </div>
                      <div className="text-slate-500 flex flex-wrap items-center gap-1.5 font-mono">
                        <span>{s.sourceField}</span>
                        <span>↔</span>
                        <span>{s.targetField}</span>
                        <span className="text-slate-300">·</span>
                        <Link
                          to={`/concepto/${encodeURIComponent(s.classification)}`}
                          className="text-[var(--dm-accent)] hover:underline"
                        >
                          {s.classification}
                        </Link>
                      </div>
                    </div>
                    <Link
                      to={`/vistas?dataset=${encodeURIComponent(node.node_key)}&join=${encodeURIComponent(s.targetNodeKey)}&on=${encodeURIComponent(s.classification)}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--dm-accent)] text-[var(--dm-accent)] hover:bg-[var(--dm-accent-soft)] font-medium shrink-0"
                    >
                      <GitMerge className="w-3.5 h-3.5" />
                      Cruzar en Vistas
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          )}

          {doc.code_blocks.length > 0 && (
            <section className="rounded-xl border border-[var(--dm-border)] bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-slate-900">Bloques de código</h2>
              <div className="space-y-3">
                {doc.code_blocks.map((cb, idx) => (
                  <div key={`${cb.lang}-${cb.ordinal}`} className="rounded-lg border border-slate-200 overflow-hidden">
                    <div className="px-3 py-1.5 bg-slate-100 flex items-center justify-between text-xs">
                      <span className="font-mono font-medium text-slate-700">{cb.lang}</span>
                      <button
                        type="button"
                        onClick={() => copyCode(idx, cb.code)}
                        className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
                      >
                        {copiedIdx === idx ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedIdx === idx ? "Copiado" : "Copiar"}
                      </button>
                    </div>
                    <pre className="p-3 bg-slate-900 text-slate-100 text-xs overflow-x-auto">
                      <code>{cb.code}</code>
                    </pre>
                  </div>
                ))}
              </div>
            </section>
          )}

          {edges.length > 0 && (
            <section className="rounded-xl border border-[var(--dm-border)] bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-[var(--dm-accent)]" />
                Relaciones y linaje ({edges.length})
              </h2>
              <ul className="divide-y divide-slate-100 text-xs">
                {edges.map((e) => {
                  const outgoing = e.source_node_key === node.node_key;
                  const peerKey = outgoing ? e.target_node_key : e.source_node_key;
                  return (
                    <li key={e.edge_id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 font-mono text-slate-600">
                          {outgoing ? "→" : "←"} {e.predicate}
                        </span>
                        <span className="text-[11px] text-slate-400">({e.target_kind})</span>
                      </div>
                      {peerKey ? (
                        <Link
                          to={`/concepto/${encodeURIComponent(peerKey)}`}
                          className="font-mono text-[var(--dm-accent)] hover:underline"
                        >
                          {peerKey}
                        </Link>
                      ) : e.target_iri ? (
                        <a
                          href={e.target_iri}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[var(--dm-accent)] hover:underline inline-flex items-center gap-1 truncate max-w-md"
                        >
                          {e.target_label || e.target_iri} <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
