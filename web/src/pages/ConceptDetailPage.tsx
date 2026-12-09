import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Filter,
  GitBranch,
  GitMerge,
  Globe2,
  Lock,
  MapPin,
  ShieldCheck,
  Table2,
  Terminal,
  UserCheck,
} from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import {
  loadCatalogEdges,
  loadCatalogVariables,
  loadDocItem,
  loadPreviewItem,
} from "../lib/catalogClient";
import { findJoinSuggestions, loadCrosswalkPreviews } from "../lib/semanticJoins";
import type {
  CatalogEdgeRow,
  CatalogVariableRow,
  DocItem,
  PreviewItem,
} from "../types/catalog";
import { describeEntityTypeEs } from "../lib/dataspaceLabels";
import { isSafeHttpUrl } from "../lib/urlSafety";
import { GovernanceBadges } from "../components/GovernanceBadges";
import { PreprocessedPaperChart } from "../components/PreprocessedPaperChart";

interface Props {
  catalog: CoreCatalogData;
}

const ROLE_LABELS: Record<string, string> = {
  publisher: "Publicador",
  curator: "Curador",
  contributor: "Contribuidor",
  custodian: "Custodio",
};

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
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
      <div className="owid-paper-sheet p-8 text-center space-y-3">
        <p className="text-sm text-[var(--dm-text-muted)]">
          Concepto no encontrado: <code>{nodeKey}</code>
        </p>
        <Link to="/buscador" className="text-sm font-bold text-[var(--dm-interactive)] hover:underline">
          Volver al Buscador
        </Link>
      </div>
    );
  }

  const isRestrictedTier =
    node.access_tier_hint === "L2" ||
    node.access_tier_hint === "L3" ||
    node.access_rights === "NON_PUBLIC";
  const canLaunchExplorador =
    !isRestrictedTier &&
    node.okf_type !== "Crosswalk" &&
    (node.okf_type === "Dataset" || node.okf_type === "View" || Boolean(preview));

  const declaredAttrs = catalog.attributionsIndex?.by_node?.[node.node_key]?.attributions || [];
  const viewPreview =
    node.okf_type === "View" ? catalog.viewPreviews?.items?.[node.node_key] : undefined;

  // Capability-aware reproducible Python (`datos-bo`) + CLI snippet (scans all distributions)
  const distList = doc?.distributions || [];
  const isDirectTabularDist = (d: (typeof distList)[number]): boolean => {
    const ref = (d.ref || "").toLowerCase();
    const mt = (d.media_type || "").toLowerCase();
    if (ref.includes(".zip") || ref.includes("kaggle.com")) return false;
    if (d.path && (d.path.toLowerCase().endsWith(".csv") || d.path.toLowerCase().endsWith(".parquet"))) {
      return true;
    }
    return (
      ref.startsWith("https://") &&
      (ref.includes(".csv") || ref.includes(".parquet") || mt.includes("csv") || mt.includes("parquet"))
    );
  };
  const directDistIndex = distList.findIndex(isDirectTabularDist);
  const selectedDist = directDistIndex >= 0 ? distList[directDistIndex] : distList[0];
  const primaryRef = selectedDist?.ref || "";
  const isZip = primaryRef.toLowerCase().includes(".zip");
  const isKaggle = primaryRef.toLowerCase().includes("kaggle.com");
  const isParquet =
    primaryRef.toLowerCase().includes(".parquet") ||
    (selectedDist?.media_type || "").toLowerCase().includes("parquet");
  const isTabularDirect =
    !isRestrictedTier &&
    directDistIndex >= 0 &&
    (node.okf_type === "Dataset" || node.okf_type === "Classification");
  const matchedAccResourceId = selectedDist
    ? doc?.access_descriptor?.resources?.find(
        (r) =>
          r.distribution_ref &&
          (r.distribution_ref === selectedDist.ref || r.distribution_ref === selectedDist.path)
      )?.id
    : undefined;
  const resourceSelector =
    selectedDist?.name || matchedAccResourceId || selectedDist?.path || selectedDist?.ref;
  const resourceArg =
    directDistIndex > 0 && resourceSelector
      ? `, resource="${resourceSelector.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
      : "";

  const pythonSnippet = isTabularDirect
    ? `import datos_bo as db\n\n# Cargar datos tabulares en 1 línea (con verificación ODKN)\ndf = db.load("${node.node_key}"${resourceArg}, as_df=True)\nprint(df.head())`
    : `import datos_bo as db\n\n# Consultar ficha y distribuciones (${isZip ? "archivo ZIP remoto" : isKaggle ? "origen Kaggle" : describeEntityTypeEs(node.okf_type)})\ninfo = db.get("${node.node_key}")\nprint(info["distributions"])`;

  const cliSnippet =
    isTabularDirect && primaryRef.startsWith("https://")
      ? isParquet
        ? `duckdb -c "SELECT * FROM read_parquet('${primaryRef}') LIMIT 20;"`
        : `duckdb -c "SELECT * FROM read_csv_auto('${primaryRef}') LIMIT 20;"`
      : `datos-bo catalog show "${node.node_key}"`;

  const yearStr = (catalog.manifest.generated_at || "2026").slice(0, 4);
  const authorLead =
    declaredAttrs.length > 0
      ? declaredAttrs.map((a) => a.name).join(", ")
      : catalog.config.site_title;
  const apaCitation = `${authorLead} (${yearStr}). ${node.title} [${describeEntityTypeEs(node.okf_type)}]. ${catalog.config.site_title} (ODKN). ${catalog.config.catalog_url || window.location.origin}/#/concepto/${encodeURIComponent(node.node_key)}${catalog.config.doi_url ? ` · ${catalog.config.doi_url}` : ""}`;
  const bibtexKey = node.node_key.replace(/[^a-zA-Z0-9]/g, "_");
  const bibtexCitation = `@misc{${bibtexKey}_${yearStr},\n  author = {${authorLead}},\n  title = {${node.title}},\n  year = {${yearStr}},\n  publisher = {${catalog.config.site_title}},\n  note = {ODKN node_key: ${node.node_key}}\n}`;

  const copyText = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const hasBbox =
    node.bbox_west !== null &&
    node.bbox_south !== null &&
    node.bbox_east !== null &&
    node.bbox_north !== null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/buscador"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dm-text-muted)] hover:text-[var(--dm-interactive)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Volver al Buscador
        </Link>
        {canLaunchExplorador && (
          <Link
            to={
              node.okf_type === "View"
                ? `/explorador?view=${encodeURIComponent(node.node_key)}`
                : `/explorador?dataset=${encodeURIComponent(node.node_key)}`
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[3px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white text-xs font-bold shadow-sm transition-colors"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            {node.okf_type === "View" ? "Abrir y cruzar en Explorador" : "Abrir en Explorador"}
          </Link>
        )}
      </div>

      {/* Header Paper Sheet */}
      <header className="owid-grapher-frame p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] text-[var(--dm-primary)] font-bold uppercase tracking-wider text-[11px]">
            {describeEntityTypeEs(node.okf_type)}
          </span>
          <Link
            to={`/buscador?bundle=${encodeURIComponent(node.bundle_slug)}`}
            className="font-mono text-[var(--dm-interactive)] hover:underline"
          >
            {node.bundle_slug}
          </Link>
          <span className="text-[var(--dm-text-subtle)]">·</span>
          <code className="text-[var(--dm-text-muted)]">{node.node_key}</code>
        </div>

        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--dm-primary)]">
          {node.title}
        </h1>
        {node.summary && (
          <p className="text-sm text-[var(--dm-text-muted)] leading-relaxed">{node.summary}</p>
        )}

        <GovernanceBadges
          accessTier={node.access_tier_hint}
          accessRights={node.access_rights}
          trustTier={node.trust_tier}
          cryptoVerified={node.crypto_verified}
          effectiveTlp={node.effective_tlp}
          showGlossaryToggle
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[var(--dm-border-subtle)] text-xs">
          <div>
            <span className="text-[var(--dm-text-subtle)] block">Cobertura temporal</span>
            <span className="font-bold text-[var(--dm-primary)]">
              {node.temporal_start || "—"} → {node.temporal_end || (node.temporal_start ? "actualidad" : "—")}
            </span>
          </div>
          <div>
            <span className="text-[var(--dm-text-subtle)] block">Periodicidad</span>
            <span className="font-bold text-[var(--dm-primary)]">
              {node.periodicity || "No declarada"}
            </span>
          </div>
          <div>
            <span className="text-[var(--dm-text-subtle)] block">Formato principal</span>
            <span className="font-bold text-[var(--dm-primary)]">
              {node.primary_media_type || "—"}
            </span>
          </div>
          <div>
            <span className="text-[var(--dm-text-subtle)] block">Perfilado (drift)</span>
            <span className="font-bold text-[var(--dm-primary)]">
              {node.drift_status === "ok"
                ? "Perfilado sin drift"
                : node.drift_status === "unknown"
                  ? "Sin perfil local"
                  : node.drift_status}
            </span>
          </div>
        </div>

        {hasBbox && (
          <div className="pt-2 border-t border-[var(--dm-border-subtle)] flex items-center gap-2 text-xs text-[var(--dm-text-muted)]">
            <Globe2 className="w-3.5 h-3.5 text-[var(--dm-interactive)] shrink-0" />
            <span>
              <strong>Cobertura geográfica (bbox):</strong> Oeste {node.bbox_west}, Sur{" "}
              {node.bbox_south} → Este {node.bbox_east}, Norte {node.bbox_north}
            </span>
          </div>
        )}
      </header>

      {/* Classification quick entry into Entity/Municipality Situation Explorer (0 KB WASM) */}
      {node.okf_type === "Classification" && !isRestrictedTier && (
        <section className="owid-paper-sheet p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-[var(--dm-interactive)]">
          <div className="space-y-0.5">
            <div className="owid-kicker flex items-center gap-1.5">
              <MapPin className="w-3 h-3" />
              Explorador de situación por entidad
            </div>
            <p className="text-xs text-[var(--dm-text-muted)]">
              Filtra datasets y vistas por cualquier concepto de esta clasificación para conocer su
              cobertura y cruzar fuentes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Link
              to={`/buscador?classification=${encodeURIComponent(node.node_key)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white font-bold transition-colors"
            >
              <Filter className="w-3.5 h-3.5" />
              Filtrar en Buscador
            </Link>
            <Link
              to={`/variables?classification=${encodeURIComponent(node.node_key)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white font-bold transition-colors"
            >
              ¿En qué datos está cada concepto?
            </Link>
            <Link
              to={`/explorador?classification=${encodeURIComponent(node.node_key)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] font-bold transition-colors"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Vistas
            </Link>
          </div>
        </section>
      )}

      {/* Pre-processed paper chart preview for `type: View` concepts (0 KB WASM) */}
      {node.okf_type === "View" && !isRestrictedTier && (
        <section className="owid-paper-sheet overflow-hidden">
          <div className="px-5 py-3 bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="owid-kicker">Vista previa preprocesada (0 KB WASM)</div>
              <div className="text-xs text-[var(--dm-text-muted)]">
                Abre en el Explorador para ejecutar SQL interactivo, ajustar ejes o cruzar con otros datasets.
              </div>
            </div>
            <Link
              to={`/explorador?view=${encodeURIComponent(node.node_key)}`}
              className="px-3.5 py-1.5 rounded-[2px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Abrir y cruzar en Explorador
            </Link>
          </div>
          <PreprocessedPaperChart preview={viewPreview} />
        </section>
      )}

      {/* Separated Declared Authorship vs Cryptographic Attestations */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="owid-paper-sheet p-5 space-y-2.5">
          <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[var(--dm-interactive)]" />
            Autoría y procedencia declarada
          </h2>
          {declaredAttrs.length > 0 ? (
            <ul className="divide-y divide-[var(--dm-border-subtle)] text-xs">
              {declaredAttrs.map((a) => (
                <li
                  key={`${a.name}-${a.role}`}
                  className="py-2 flex flex-wrap items-center justify-between gap-2"
                >
                  <Link
                    to={`/buscador?author=${encodeURIComponent(a.name)}`}
                    className="font-bold text-[var(--dm-interactive)] hover:underline"
                  >
                    {a.name}
                  </Link>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] text-[var(--dm-primary)] font-medium">
                      {ROLE_LABELS[a.role] || a.role}
                    </span>
                    {a.uri && isSafeHttpUrl(a.uri) && (
                      <a
                        href={a.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--dm-text-muted)] hover:text-[var(--dm-interactive)]"
                        title={a.uri}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[var(--dm-text-muted)]">
              Sin atribuciones declaradas en <code>x-datos-bo.attributions</code>.
            </p>
          )}
        </div>

        <div className="owid-paper-sheet p-5 space-y-2.5">
          <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--dm-success)]" />
            Firmas criptográficas verificadas (DSSE)
          </h2>
          {doc?.attributions && doc.attributions.length > 0 ? (
            <ul className="divide-y divide-[var(--dm-border-subtle)] text-xs">
              {doc.attributions.map((va, idx) => (
                <li key={idx} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-mono text-[var(--dm-primary)]">
                    {va.subject_id || va.provider_id}
                  </span>
                  <span className="px-2 py-0.5 rounded-[2px] bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                    {va.status || "valid"} · {va.role || "signer"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[var(--dm-text-muted)] leading-relaxed">
              <strong>Sin firma criptográfica DSSE aún</strong> (nivel{" "}
              <code>{node.trust_tier}</code>). La autoría declarada es informativa y se mantiene
              estrictamente separada de la verificación criptográfica ODKN.
            </p>
          )}
        </div>
      </section>

      {isRestrictedTier && (
        <div className="rounded-[3px] border border-[#e3c396] bg-[var(--dm-warn-soft)] p-4 flex items-start gap-3 text-sm text-[var(--dm-warn)]">
          <Lock className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <div className="font-bold">
              Ficha de descubrimiento (solo metadatos · {node.access_tier_hint || node.access_rights})
            </div>
            <p className="text-xs">
              Este recurso requiere autorización institucional previa. Las vistas previas tabulares,
              consultas directas en navegador y el contexto LLM están suprimidos por política ODKN.
              {doc?.governance_hint?.has_odrl_policy && (
                <>
                  {" "}
                  Política ODRL declarada (SHA-256:{" "}
                  <code>{doc.governance_hint.odrl_policy_sha256 || "verificada"}</code>).
                </>
              )}
            </p>
            {doc?.governance_hint?.enforcement?.pdp_uri?.startsWith("https://") && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <a
                  href={doc.governance_hint.enforcement.pdp_uri}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[#d6ae76] bg-white/80 hover:bg-white font-bold text-[var(--dm-warn)]"
                >
                  Solicitar o verificar acceso en nodo federado
                  <ExternalLink className="w-3 h-3" />
                </a>
                {doc.governance_hint.enforcement.auth_schemes &&
                  doc.governance_hint.enforcement.auth_schemes.length > 0 && (
                    <span className="font-mono text-[11px] opacity-90">
                      auth: {doc.governance_hint.enforcement.auth_schemes.join(", ")}
                    </span>
                  )}
              </div>
            )}
          </div>
        </div>
      )}

      {!isRestrictedTier && (node.access_tier_hint === "L1" || node.access_rights === "RESTRICTED") && (
        <div className="rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] p-4 flex items-start gap-3 text-sm text-[var(--dm-text)]">
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[var(--dm-warn)]" />
          <div className="space-y-1 text-xs">
            <div className="font-bold text-[var(--dm-primary)]">
              Acceso comunitario / términos controlados ({node.access_tier_hint || "L1"} · {node.access_rights})
            </div>
            <p className="text-[var(--dm-text-muted)]">
              Este recurso permite descarga verificada para investigación o comunidad, pero queda
              excluido del contexto LLM/MCP externo por política ODKN.
              {doc?.governance_hint?.enforcement?.pdp_uri?.startsWith("https://") && (
                <>
                  {" "}
                  <a
                    href={doc.governance_hint.enforcement.pdp_uri}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--dm-interactive)] font-semibold hover:underline inline-flex items-center gap-0.5"
                  >
                    Ver ficha en nodo federado <ExternalLink className="w-3 h-3" />
                  </a>
                </>
              )}
            </p>
          </div>
        </div>
      )}

      {loading && <div className="text-sm text-[var(--dm-text-muted)] py-4">Cargando ficha compilada...</div>}
      {error && (
        <div className="rounded-[3px] border border-[#e6bfb2] bg-[var(--dm-danger-soft)] p-4 text-sm text-[var(--dm-danger)]">
          {error}
        </div>
      )}

      {doc && (
        <div className="space-y-6">
          {/* Reproducible 1-line Usage & Citation */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="owid-paper-sheet p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-[var(--dm-interactive)]" />
                  Uso reproducible (Python / CLI)
                </h2>
                <button
                  type="button"
                  onClick={() => void copyText("py-snippet", pythonSnippet)}
                  className="text-xs font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
                >
                  {copiedId === "py-snippet" ? (
                    <Check className="w-3.5 h-3.5 text-[var(--dm-success)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedId === "py-snippet" ? "Copiado" : "Copiar Python"}
                </button>
              </div>
              <pre className="p-3 rounded-[2px] bg-[#142030] text-[#f2f0e9] text-xs overflow-x-auto">
                <code>{pythonSnippet}</code>
              </pre>
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--dm-text-muted)]">
                <code className="truncate bg-[var(--dm-surface-low)] px-2 py-1 rounded-[2px] border border-[var(--dm-border-subtle)] flex-1">
                  {cliSnippet}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText("cli-snippet", cliSnippet)}
                  className="px-2 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] font-bold shrink-0"
                >
                  {copiedId === "cli-snippet" ? "Copiado" : "CLI"}
                </button>
              </div>
            </div>

            <div className="owid-paper-sheet p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[var(--dm-accent)]" />
                  Cómo citar este recurso
                </h2>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => void copyText("apa", apaCitation)}
                    className="font-bold text-[var(--dm-interactive)] hover:underline"
                  >
                    {copiedId === "apa" ? "APA copiado" : "Copiar APA"}
                  </button>
                  <span className="text-[var(--dm-border)]">|</span>
                  <button
                    type="button"
                    onClick={() => void copyText("bib", bibtexCitation)}
                    className="font-bold text-[var(--dm-interactive)] hover:underline"
                  >
                    {copiedId === "bib" ? "BibTeX copiado" : "BibTeX"}
                  </button>
                </div>
              </div>
              <p className="text-xs text-[var(--dm-text)] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] p-3 rounded-[2px] leading-relaxed break-words">
                {apaCitation}
              </p>
              {catalog.config.doi_url && isSafeHttpUrl(catalog.config.doi_url) && (
                <div className="text-[11px] text-[var(--dm-text-muted)]">
                  DOI del catálogo:{" "}
                  <a
                    href={catalog.config.doi_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--dm-interactive)] hover:underline font-mono"
                  >
                    {catalog.config.doi_url}
                  </a>
                </div>
              )}
            </div>
          </section>

          {/* Observed Profile (odkn profile) & Contracts */}
          {(doc.observed_profile || (doc.contracts && doc.contracts.length > 0) || (doc.inline_rules && doc.inline_rules.length > 0)) && (
            <section className="owid-paper-sheet p-5 space-y-4">
              <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[var(--dm-success)]" />
                Perfil observado y contratos de datos
              </h2>

              {doc.observed_profile && (
                <div className="rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] p-3.5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[var(--dm-success)] inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Perfilado con <code>odkn profile</code> · estado:{" "}
                      <code>{doc.observed_profile.status || "ok"}</code>
                    </span>
                    {doc.observed_profile.checked_at && (
                      <span className="font-mono text-[11px] text-[var(--dm-text-muted)]">
                        {doc.observed_profile.checked_at}
                      </span>
                    )}
                  </div>
                  {(doc.observed_profile.distributions || []).map((d, idx) => (
                    <div
                      key={idx}
                      className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--dm-border-subtle)] font-mono text-[11px]"
                    >
                      <span className="text-[var(--dm-primary)]">{d.target_ref}</span>
                      <span className="text-[var(--dm-text-muted)] tabular-nums">
                        {d.observed_profile?.row_count ?? "—"} filas ·{" "}
                        {d.observed_profile?.byte_size ?? "—"} bytes · SHA-256{" "}
                        {d.target_sha256 ? `${d.target_sha256.slice(0, 12)}…` : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {doc.contracts && doc.contracts.length > 0 && (
                <div className="space-y-1.5 text-xs">
                  <div className="font-bold text-[var(--dm-primary)] flex items-center gap-1.5">
                    <FileCheck2 className="w-3.5 h-3.5 text-[var(--dm-interactive)]" />
                    Contratos declarados ({doc.contracts.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {doc.contracts.map((c, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 rounded-[2px] bg-white border border-[var(--dm-border)] font-mono text-[11px] text-[var(--dm-text)]"
                      >
                        {String(c.path || c.standard || "datapackage")}
                        {c.standard ? ` (${String(c.standard)})` : ""}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {doc.inline_rules && doc.inline_rules.length > 0 && (
                <div className="space-y-1 text-xs">
                  <div className="font-bold text-[var(--dm-primary)]">Reglas de validación enlazadas</div>
                  <ul className="list-disc pl-5 text-[var(--dm-text-muted)]">
                    {doc.inline_rules.map((r) => (
                      <li key={r.rule_node_key}>
                        <Link
                          to={`/concepto/${encodeURIComponent(r.rule_node_key)}`}
                          className="text-[var(--dm-interactive)] hover:underline"
                        >
                          {r.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {doc.inline_crosswalk_warnings.length > 0 && (
            <div className="rounded-[3px] border border-[#e3c396] bg-[var(--dm-warn-soft)] p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--dm-warn)]">
                <AlertTriangle className="w-4 h-4" />
                Alertas de correspondencia no biyectiva (Crosswalk)
              </div>
              <ul className="text-xs text-[var(--dm-warn)] space-y-1">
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
            <section className="owid-paper-sheet p-5 space-y-3">
              <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] flex items-center gap-2">
                <Download className="w-4 h-4 text-[var(--dm-interactive)]" />
                Distribuciones
              </h2>
              <div className="divide-y divide-[var(--dm-border-subtle)]">
                {doc.distributions.map((d, idx) => {
                  const url = d.ref || d.path || "";
                  const isHttp = url.startsWith("https://") || url.startsWith("http://");
                  return (
                    <div
                      key={idx}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[var(--dm-primary)] truncate">
                          {d.name || url}
                        </div>
                        <div className="text-[var(--dm-text-muted)] font-mono truncate">
                          {d.media_type || "archivo"}
                          {d.sha256 ? ` · sha256:${d.sha256.slice(0, 12)}…` : ""}
                        </div>
                      </div>
                      {isHttp ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] hover:border-[var(--dm-interactive)] text-[var(--dm-interactive)] font-bold"
                        >
                          Descargar <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="font-mono text-[var(--dm-text-muted)]">{url}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {preview && (
            <section className="owid-paper-sheet p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] flex items-center gap-2">
                  <Table2 className="w-4 h-4 text-[var(--dm-interactive)]" />
                  Vista previa tabular
                </h2>
                <span className="text-xs px-2 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] text-[var(--dm-text-muted)] tabular-nums">
                  {preview.rows_sampled} filas {preview.truncated ? "(muestra truncada)" : "(completo)"}
                </span>
              </div>
              <div className="overflow-x-auto border-y border-[var(--dm-border)]">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)]">
                    <tr>
                      {preview.columns.map((c) => (
                        <th
                          key={c.name}
                          className="text-left px-3 py-2 font-bold text-[var(--dm-primary)] whitespace-nowrap"
                        >
                          {c.name}
                          <span className="ml-1 font-normal text-[var(--dm-text-subtle)]">
                            ({c.logical_type})
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                    {preview.rows.slice(0, 15).map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-[#fbfaf6]">
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-3 py-1.5 text-[var(--dm-text)] whitespace-nowrap max-w-xs truncate"
                          >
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
            <section className="owid-paper-sheet p-6 prose-odkn">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                {doc.markdown_body}
              </ReactMarkdown>
            </section>
          )}

          {doc.inline_variables.length > 0 && (
            <section className="owid-paper-sheet p-5 space-y-3">
              <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)]">
                Variables y esquema ({doc.inline_variables.length})
              </h2>
              <div className="overflow-x-auto border-y border-[var(--dm-border)] max-h-96 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--dm-surface-low)] sticky top-0 border-b border-[var(--dm-border)]">
                    <tr>
                      <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Campo</th>
                      <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Recurso</th>
                      <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Tipo</th>
                      <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Clasificación</th>
                      <th className="text-left px-3 py-2 font-bold text-[var(--dm-primary)]">Descripción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                    {doc.inline_variables.map((v) => (
                      <tr key={v.variable_row_key} className="hover:bg-[#fbfaf6]">
                        <td className="px-3 py-1.5 font-mono font-bold text-[var(--dm-primary)]">
                          {v.field_name}
                        </td>
                        <td className="px-3 py-1.5 text-[var(--dm-text-muted)]">{v.resource_name}</td>
                        <td className="px-3 py-1.5 font-mono text-[var(--dm-text-muted)]">{v.field_type}</td>
                        <td className="px-3 py-1.5">
                          {v.classification_node_key ? (
                            <Link
                              to={`/concepto/${encodeURIComponent(v.classification_node_key)}`}
                              className="text-[var(--dm-interactive)] font-mono hover:underline"
                            >
                              {v.classification_node_key}
                            </Link>
                          ) : (
                            <span className="text-[var(--dm-text-subtle)]">—</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-[var(--dm-text-muted)] max-w-md">
                          {v.description || v.title || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {!isRestrictedTier && joinSuggestions.length > 0 && (
            <section className="owid-paper-sheet p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] flex items-center gap-2">
                  <GitMerge className="w-4 h-4 text-[var(--dm-interactive)]" />
                  Cruces sugeridos ({joinSuggestions.length})
                </h2>
                <span className="text-xs text-[var(--dm-text-muted)]">
                  Clasificaciones semánticas compartidas y Crosswalks verificados
                </span>
              </div>
              <div className="divide-y divide-[var(--dm-border-subtle)]">
                {joinSuggestions.map((s) => (
                  <div
                    key={`${s.targetNodeKey}-${s.classification}`}
                    className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/concepto/${encodeURIComponent(s.targetNodeKey)}`}
                          className="font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] hover:underline"
                        >
                          {s.targetTitle}
                        </Link>
                        {s.mode === "exact" && (
                          <span className="px-2 py-0.5 rounded-[2px] bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                            Exacto
                          </span>
                        )}
                        {s.mode === "crosswalk" && (
                          <span className="px-2 py-0.5 rounded-[2px] bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] border border-[#bfd1f7] font-bold">
                            Vía Crosswalk
                          </span>
                        )}
                        {s.mode === "close_match_requires_opt_in" && (
                          <span className="px-2 py-0.5 rounded-[2px] bg-[var(--dm-warn-soft)] text-[var(--dm-warn)] border border-[#e3c396] font-bold">
                            Aproximado (closeMatch)
                          </span>
                        )}
                      </div>
                      <div className="text-[var(--dm-text-muted)] flex flex-wrap items-center gap-1.5 font-mono">
                        <span>{s.sourceField}</span>
                        <span>↔</span>
                        <span>{s.targetField}</span>
                        <span className="text-[var(--dm-border)]">·</span>
                        <Link
                          to={`/concepto/${encodeURIComponent(s.classification)}`}
                          className="text-[var(--dm-interactive)] hover:underline"
                        >
                          {s.classification}
                        </Link>
                      </div>
                    </div>
                    <Link
                      to={`/explorador?dataset=${encodeURIComponent(node.node_key)}&join=${encodeURIComponent(s.targetNodeKey)}&on=${encodeURIComponent(s.classification)}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border border-[var(--dm-interactive)] text-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-soft)] font-bold shrink-0"
                    >
                      <GitMerge className="w-3.5 h-3.5" />
                      Cruzar en Explorador
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          )}

          {doc.code_blocks.length > 0 && (
            <section className="owid-paper-sheet p-5 space-y-3">
              <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)]">
                Bloques de código
              </h2>
              <div className="space-y-3">
                {doc.code_blocks.map((cb, idx) => (
                  <div
                    key={`${cb.lang}-${cb.ordinal}`}
                    className="rounded-[2px] border border-[var(--dm-border)] overflow-hidden"
                  >
                    <div className="px-3 py-1.5 bg-[var(--dm-surface-low)] flex items-center justify-between text-xs border-b border-[var(--dm-border)]">
                      <span className="font-mono font-bold text-[var(--dm-primary)]">{cb.lang}</span>
                      <button
                        type="button"
                        onClick={() => void copyText(`cb-${idx}`, cb.code)}
                        className="inline-flex items-center gap-1 text-[var(--dm-interactive)] hover:underline font-bold"
                      >
                        {copiedId === `cb-${idx}` ? (
                          <Check className="w-3.5 h-3.5 text-[var(--dm-success)]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedId === `cb-${idx}` ? "Copiado" : "Copiar"}
                      </button>
                    </div>
                    <pre className="p-3 bg-[#142030] text-[#f2f0e9] text-xs overflow-x-auto">
                      <code>{cb.code}</code>
                    </pre>
                  </div>
                ))}
              </div>
            </section>
          )}

          {edges.length > 0 && (
            <section className="owid-paper-sheet p-5 space-y-3">
              <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-[var(--dm-interactive)]" />
                Relaciones y linaje ({edges.length})
              </h2>
              <ul className="divide-y divide-[var(--dm-border-subtle)] text-xs">
                {edges.map((e) => {
                  const outgoing = e.source_node_key === node.node_key;
                  const peerKey = outgoing ? e.target_node_key : e.source_node_key;
                  return (
                    <li
                      key={e.edge_id}
                      className="py-2 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] font-mono text-[var(--dm-primary)]">
                          {outgoing ? "→" : "←"} {e.predicate}
                        </span>
                        <span className="text-[11px] text-[var(--dm-text-subtle)]">
                          ({e.target_kind})
                        </span>
                      </div>
                      {peerKey ? (
                        <Link
                          to={`/concepto/${encodeURIComponent(peerKey)}`}
                          className="font-mono text-[var(--dm-interactive)] hover:underline"
                        >
                          {peerKey}
                        </Link>
                      ) : e.target_iri && isSafeHttpUrl(e.target_iri) ? (
                        <a
                          href={e.target_iri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 truncate max-w-md"
                        >
                          {e.target_label || e.target_iri}{" "}
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : e.target_iri ? (
                        <span className="font-mono text-[var(--dm-text-muted)] truncate max-w-md">
                          {e.target_label || e.target_iri}
                        </span>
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
