import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Search,
} from "lucide-react";
import {
  describeAccessRightsEs,
  describeAccessTierEs,
  describeDriftStatusEs,
  describeLogicalTypeEs,
  describePredicateEs,
  describeRoleEs,
  describeTlpEs,
  describeTrustTierEs,
  scrubLayer1TextEs,
} from "../../lib/humanLabels";
import {
  normalizeExternalHref,
  normalizeUrlDisplayText,
} from "../../lib/markdownArticle";
import { buildCanonicalNodePathFromKey } from "../../lib/routing";
import { foldSpanish } from "../../lib/searchEngine";
import { isSafeHttpsUrl } from "../../lib/urlSafety";
import type {
  BundleSummaryRow,
  CatalogNodeRow,
  CatalogVariableRow,
  DeclaredAttribution,
  DocItem,
  WikidataStatement,
} from "../../types/catalog";

export type MetadataBoxNumber = 1 | 2 | 3 | 4;

const BOX_NUMBERS: readonly MetadataBoxNumber[] = [1, 2, 3, 4];

export const METADATA_BOX_TITLES: Readonly<Record<MetadataBoxNumber, string>> = {
  1: "1. Identificadores y equivalencias semánticas",
  2: "2. Descargas, distribuciones y verificación SHA-256",
  3: "3. Diccionario de variables y contratos",
  4: "4. Procedencia institucional, calidad observada vs. declarada, coordenadas técnicas (bbox), firmas y licencia",
};

const ES_BO_COLLATOR = new Intl.Collator("es-BO", {
  numeric: true,
  sensitivity: "base",
});

export function computeDefaultMetadataOpenBox(
  okfType: string | null | undefined,
  doc: DocItem | null
): MetadataBoxNumber {
  const cleanType = (okfType || "").trim();

  const hasVars =
    (doc?.inline_variables?.length ?? 0) > 0 ||
    (doc?.wiki_meta?.statements?.schema_contracts?.length ?? 0) > 0;
  const hasDists =
    (doc?.distributions?.length ?? 0) > 0 ||
    (doc?.wiki_meta?.statements?.distributions?.length ?? 0) > 0;

  if (cleanType === "Dataset" || cleanType === "Tabular Resource") {
    if (!doc) return 3;
    if (hasVars) return 3;
    if (hasDists) return 2;
    return 1;
  }

  if (
    cleanType === "Concept" ||
    cleanType === "Classification" ||
    cleanType === "Crosswalk" ||
    cleanType === "Variable"
  ) {
    return 1;
  }

  if (doc) {
    if (!hasVars && hasDists) return 2;
    if (hasVars && (cleanType === "Service" || cleanType === "API Endpoint")) {
      return 3;
    }
  } else if (cleanType === "API Endpoint" || cleanType === "Service") {
    return 2;
  }

  return 4;
}

export function formatBytesEs(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "";
  }
  if (bytes < 1024) return `${bytes.toLocaleString("es-BO")} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fallbackCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText =
    "position:fixed;inset-block-start:0;opacity:0;pointer-events:none";
  document.body.appendChild(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

interface CopyPillProps {
  value: string;
  label?: string;
  ariaLabel?: string;
}

function CopyCodePill({ value, label, ariaLabel }: CopyPillProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        ok = true;
      } else {
        ok = fallbackCopyText(value);
      }
    } catch {
      ok = fallbackCopyText(value);
    }
    setCopied(ok);
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, 1800);
  };

  return (
    <span className="inline-flex items-center gap-1 max-w-full min-w-0 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--dm-primary)] tabular-nums">
      <span className="break-all">{label || value}</span>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={ariaLabel || `Copiar identificador ${value}`}
        title="Copiar al portapapeles"
        className="p-0.5 rounded-[2px] text-[var(--dm-text-muted)] hover:text-[var(--dm-interactive)] shrink-0 cursor-pointer"
      >
        {copied ? (
          <Check
            className="w-3 h-3 text-[var(--dm-success)]"
            aria-hidden="true"
          />
        ) : (
          <Copy className="w-3 h-3" aria-hidden="true" />
        )}
      </button>
    </span>
  );
}

interface StatementListProps {
  statements: readonly WikidataStatement[];
  nodesByKey: ReadonlyMap<string, CatalogNodeRow>;
}

function WikidataStatementRows({ statements, nodesByKey }: StatementListProps) {
  if (statements.length === 0) return null;

  return (
    <div className="divide-y divide-[var(--dm-border-subtle)] rounded-[2px] border border-[var(--dm-border)] bg-white">
      {statements.map((stmt, idx) => {
        const humanProperty =
          stmt.property_label?.trim() ||
          describePredicateEs(stmt.property_id) ||
          stmt.property_id;

        const internalHref =
          stmt.href && stmt.href.startsWith("/")
            ? stmt.href
            : stmt.node_key
              ? buildCanonicalNodePathFromKey(stmt.node_key, nodesByKey)
              : null;

        const externalHref =
          stmt.href && isSafeHttpsUrl(stmt.href)
            ? normalizeExternalHref(stmt.href)
            : null;

        const rawDisplayValue =
          stmt.value_label?.trim() || stmt.value?.trim() || "Declarado";
        const displayValue = normalizeUrlDisplayText(rawDisplayValue);
        const normalizedRawValue = stmt.value
          ? normalizeUrlDisplayText(stmt.value)
          : "";
        const showRawValueCode =
          Boolean(normalizedRawValue) &&
          normalizedRawValue !== displayValue &&
          normalizedRawValue.length <= 140;

        return (
          <div
            key={`${stmt.property_id}-${stmt.value}-${idx}`}
            className="grid grid-cols-1 md:grid-cols-[230px_minmax(0,1fr)] min-w-0"
          >
            {/* Property column */}
            <div className="p-3 bg-[var(--dm-surface-low)] md:border-r border-[var(--dm-border-subtle)] space-y-1 min-w-0">
              <div className="font-bold text-[var(--dm-primary)] leading-snug break-words">
                {humanProperty}
              </div>
              {stmt.property_id && (
                <div>
                  <CopyCodePill
                    value={stmt.property_id}
                    ariaLabel={`Copiar propiedad ${stmt.property_id}`}
                  />
                </div>
              )}
            </div>

            {/* Value + Qualifiers + References column */}
            <div className="p-3 space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {internalHref ? (
                  <Link
                    to={internalHref}
                    className="font-semibold text-[var(--dm-interactive)] hover:underline break-words"
                  >
                    {displayValue}
                  </Link>
                ) : externalHref ? (
                  <a
                    href={externalHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 break-all"
                  >
                    <span>{displayValue}</span>
                    <ExternalLink
                      className="w-3 h-3 shrink-0"
                      aria-hidden="true"
                    />
                  </a>
                ) : (
                  <span className="font-semibold text-[var(--dm-text)] break-words">
                    {displayValue}
                  </span>
                )}

                {stmt.qid && (
                  <span className="inline-flex items-center gap-1">
                    <a
                      href={`https://www.wikidata.org/entity/${encodeURIComponent(stmt.qid)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-1.5 py-0.5 rounded-[2px] border border-[#bfd1f7] bg-[var(--dm-interactive-soft)] font-mono text-[11px] font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
                    >
                      <span>{stmt.qid}</span>
                      <ExternalLink
                        className="w-2.5 h-2.5 shrink-0"
                        aria-hidden="true"
                      />
                    </a>
                    <CopyCodePill
                      value={stmt.qid}
                      label="Copiar Q-ID"
                      ariaLabel={`Copiar Q-ID ${stmt.qid}`}
                    />
                  </span>
                )}

                {showRawValueCode && (
                  <CopyCodePill value={normalizedRawValue} />
                )}
              </div>

              {/* Qualifiers */}
              {stmt.qualifiers && stmt.qualifiers.length > 0 && (
                <dl className="pl-2.5 border-l-2 border-[var(--dm-border)] space-y-1 m-0 text-[11px] tabular-nums">
                  {stmt.qualifiers.map((q, qIdx) => {
                    const isSha = /^[0-9a-f]{64}$/i.test(q.value.trim());
                    return (
                      <div
                        key={`${q.label}-${qIdx}`}
                        className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 min-w-0"
                      >
                        <dt className="text-[var(--dm-text-muted)] shrink-0">
                          {q.label}:
                        </dt>
                        <dd className="m-0 font-medium text-[var(--dm-text)] min-w-0 break-all">
                          {isSha ? (
                            <CopyCodePill
                              value={q.value.trim()}
                              ariaLabel={`Copiar suma SHA-256 ${q.value.trim()}`}
                            />
                          ) : (
                            normalizeUrlDisplayText(q.value)
                          )}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              )}

              {/* References */}
              {stmt.references && stmt.references.length > 0 && (
                <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--dm-text-muted)]">
                  {stmt.references.map((ref, rIdx) => (
                    <span
                      key={`${ref.label}-${rIdx}`}
                      className="inline-flex flex-wrap items-center gap-1.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] px-2 py-0.5 min-w-0"
                    >
                      <span className="font-semibold">Referencia:</span>
                      {ref.url && isSafeHttpsUrl(ref.url) ? (
                        <a
                          href={normalizeExternalHref(ref.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 break-all"
                        >
                          <span>
                            {ref.label
                              ? normalizeUrlDisplayText(ref.label)
                              : "Fuente"}
                          </span>
                          <ExternalLink
                            className="w-2.5 h-2.5 shrink-0"
                            aria-hidden="true"
                          />
                        </a>
                      ) : (
                        <span className="break-words">
                          {ref.label
                            ? normalizeUrlDisplayText(ref.label)
                            : ""}
                        </span>
                      )}
                      {ref.sha256 && (
                        <CopyCodePill
                          value={ref.sha256}
                          ariaLabel={`Copiar SHA-256 de referencia ${ref.sha256}`}
                        />
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

type VariableSortColumn = "field_name" | "field_type" | "required" | "title";
type VariableSortDir = "ascending" | "descending";

export interface StructuredMetadataBoxesProps {
  node: CatalogNodeRow;
  bundle: BundleSummaryRow;
  doc: DocItem | null;
  nodesByKey: ReadonlyMap<string, CatalogNodeRow>;
  attributions?: readonly DeclaredAttribution[];
}

export function StructuredMetadataBoxes({
  node,
  bundle,
  doc,
  nodesByKey,
  attributions = [],
}: StructuredMetadataBoxesProps) {
  const baseId = useId();
  const userToggledRef = useRef(false);
  const lastNodeKeyRef = useRef(node.node_key);

  const [openBoxes, setOpenBoxes] = useState<Set<MetadataBoxNumber>>(
    () => new Set([computeDefaultMetadataOpenBox(node.okf_type, doc)])
  );

  const panelRefs = useRef<Record<MetadataBoxNumber, HTMLDivElement | null>>({
    1: null,
    2: null,
    3: null,
    4: null,
  });

  // Reset default open box when navigating to a different concept node,
  // and refine once `doc` finishes loading if user hasn't manually toggled yet
  useEffect(() => {
    if (lastNodeKeyRef.current !== node.node_key) {
      lastNodeKeyRef.current = node.node_key;
      userToggledRef.current = false;
      setOpenBoxes(
        new Set([computeDefaultMetadataOpenBox(node.okf_type, doc)])
      );
      return;
    }
    if (!userToggledRef.current && doc) {
      setOpenBoxes(
        new Set([computeDefaultMetadataOpenBox(node.okf_type, doc)])
      );
    }
  }, [doc, node.node_key, node.okf_type]);

  // React 19 imperative `hidden="until-found"` synchronization + `beforematch` auto-reveal
  useLayoutEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const boxNum of BOX_NUMBERS) {
      const el = panelRefs.current[boxNum];
      if (!el) continue;
      if (openBoxes.has(boxNum)) {
        el.removeAttribute("hidden");
      } else {
        el.setAttribute("hidden", "until-found");
      }
      const onBeforeMatch = () => {
        userToggledRef.current = true;
        setOpenBoxes((prev) => {
          if (prev.has(boxNum)) return prev;
          const next = new Set(prev);
          next.add(boxNum);
          return next;
        });
      };
      el.addEventListener("beforematch", onBeforeMatch);
      cleanups.push(() => el.removeEventListener("beforematch", onBeforeMatch));
    }
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [openBoxes]);

  const toggleBox = (boxNum: MetadataBoxNumber) => {
    userToggledRef.current = true;
    setOpenBoxes((prev) => {
      const next = new Set(prev);
      if (next.has(boxNum)) {
        next.delete(boxNum);
      } else {
        next.add(boxNum);
      }
      return next;
    });
  };

  // Variable dictionary search & sort state (Box 3)
  const [varSearch, setVarSearch] = useState("");
  const [varSortCol, setVarSortCol] = useState<VariableSortColumn>("field_name");
  const [varSortDir, setVarSortDir] = useState<VariableSortDir>("ascending");

  useEffect(() => {
    setVarSearch("");
    setVarSortCol("field_name");
    setVarSortDir("ascending");
  }, [node.node_key]);

  const handleSortVariables = (col: VariableSortColumn) => {
    if (varSortCol === col) {
      setVarSortDir((prev) =>
        prev === "ascending" ? "descending" : "ascending"
      );
    } else {
      setVarSortCol(col);
      setVarSortDir("ascending");
    }
  };

  const inlineVariables: CatalogVariableRow[] = doc?.inline_variables ?? [];

  const filteredAndSortedVars = useMemo(() => {
    const query = foldSpanish(varSearch.trim());
    const matching = query
      ? inlineVariables.filter(
          (v) =>
            foldSpanish(v.field_name).includes(query) ||
            foldSpanish(v.title).includes(query) ||
            foldSpanish(v.description).includes(query) ||
            foldSpanish(v.field_type).includes(query)
        )
      : [...inlineVariables];

    const factor = varSortDir === "ascending" ? 1 : -1;
    matching.sort((a, b) => {
      if (varSortCol === "required") {
        const aReq = a.required ? 1 : 0;
        const bReq = b.required ? 1 : 0;
        if (aReq !== bReq) return factor * (bReq - aReq);
        return ES_BO_COLLATOR.compare(a.field_name, b.field_name);
      }
      if (varSortCol === "field_type") {
        const cmp = ES_BO_COLLATOR.compare(
          describeLogicalTypeEs(a.field_type),
          describeLogicalTypeEs(b.field_type)
        );
        if (cmp !== 0) return factor * cmp;
        return ES_BO_COLLATOR.compare(a.field_name, b.field_name);
      }
      if (varSortCol === "title") {
        const cmp = ES_BO_COLLATOR.compare(
          a.title || a.description || a.field_name,
          b.title || b.description || b.field_name
        );
        if (cmp !== 0) return factor * cmp;
        return ES_BO_COLLATOR.compare(a.field_name, b.field_name);
      }
      return factor * ES_BO_COLLATOR.compare(a.field_name, b.field_name);
    });
    return matching;
  }, [inlineVariables, varSearch, varSortCol, varSortDir]);

  const semanticStatements = doc?.wiki_meta?.statements?.semantic ?? [];
  const distributionStatements = doc?.wiki_meta?.statements?.distributions ?? [];
  const schemaStatements = doc?.wiki_meta?.statements?.schema_contracts ?? [];
  const provenanceStatements =
    doc?.wiki_meta?.statements?.provenance_governance ?? [];

  const nonVariableSchemaStatements = useMemo(
    () =>
      inlineVariables.length > 0
        ? schemaStatements.filter((s) => s.property_id !== "odkn:variable")
        : schemaStatements,
    [inlineVariables.length, schemaStatements]
  );

  // Build unified distributions summary (doc.distributions + observed_profile.distributions)
  const unifiedDistributions = useMemo(() => {
    const rawDists = doc?.distributions ?? [];
    const obsDists = doc?.observed_profile?.distributions ?? [];
    const seenKeys = new Set<string>();
    const items: Array<{
      key: string;
      name: string;
      format: string;
      byteSize: number | null;
      rowCount: number | null;
      sha256: string | null;
      downloadUrl: string | null;
    }> = [];

    for (const d of rawDists) {
      const refOrPath = d.ref || d.path || d.name || "";
      const key = `${refOrPath}::${d.sha256 || ""}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const matchingObs = obsDists.find(
        (o) =>
          (d.sha256 && o.target_sha256 === d.sha256) ||
          (refOrPath && o.target_ref && o.target_ref.endsWith(refOrPath))
      );

      items.push({
        key,
        name:
          d.name ||
          (d.path ? d.path.replace(/^\/+/, "") : "") ||
          (d.ref ? d.ref.split("/").pop() || d.ref : "Archivo de datos"),
        format: (d.format || d.media_type || "archivo").toUpperCase(),
        byteSize:
          d.byte_size ?? matchingObs?.observed_profile?.byte_size ?? null,
        rowCount: matchingObs?.observed_profile?.row_count ?? null,
        sha256: d.sha256 || matchingObs?.target_sha256 || null,
        downloadUrl:
          d.ref && isSafeHttpsUrl(d.ref) ? normalizeExternalHref(d.ref) : null,
      });
    }

    for (const o of obsDists) {
      const sha = o.target_sha256 || null;
      const ref = o.target_ref || "";
      if (
        items.some(
          (it) =>
            (sha && it.sha256 === sha) ||
            (ref && it.name && ref.endsWith(it.name))
        )
      ) {
        continue;
      }
      items.push({
        key: `${ref}::${sha || items.length}`,
        name: ref.replace(/^\/+/, "") || "Distribución observada",
        format: (ref.split(".").pop() || "datos").toUpperCase(),
        byteSize: o.observed_profile?.byte_size ?? null,
        rowCount: o.observed_profile?.row_count ?? null,
        sha256: sha,
        downloadUrl: isSafeHttpsUrl(ref) ? normalizeExternalHref(ref) : null,
      });
    }

    return items;
  }, [doc?.distributions, doc?.observed_profile?.distributions]);

  const boxCounts: Record<MetadataBoxNumber, string> = {
    1: `${
      semanticStatements.length +
      (doc?.inline_crosswalk_warnings?.length ?? 0) +
      1
    } declaraciones`,
    2:
      unifiedDistributions.length + distributionStatements.length > 0
        ? `${Math.max(unifiedDistributions.length, distributionStatements.length)} distribuciones`
        : "Sin archivos",
    3:
      inlineVariables.length > 0
        ? `${inlineVariables.length.toLocaleString("es-BO")} variables`
        : schemaStatements.length > 0
          ? `${schemaStatements.length} contratos`
          : "Sin variables",
    4: `${provenanceStatements.length + 6} registros`,
  };

  const hasBbox =
    node.bbox_west !== null &&
    node.bbox_south !== null &&
    node.bbox_east !== null &&
    node.bbox_north !== null;

  const totalObservedRows = (doc?.observed_profile?.distributions ?? []).reduce(
    (acc, d) => acc + (d.observed_profile?.row_count ?? 0),
    0
  );
  const totalDeclaredRows = (doc?.distributions ?? []).reduce((acc, d) => {
    const raw = (d as unknown as Record<string, unknown>).row_count;
    return acc + (typeof raw === "number" && Number.isFinite(raw) ? raw : 0);
  }, 0);
  const totalDistributionBytes = (doc?.distributions ?? []).reduce(
    (acc, d) => acc + (typeof d.byte_size === "number" && d.byte_size > 0 ? d.byte_size : 0),
    0
  );

  return (
    <section
      id="declaraciones-wikidata"
      aria-labelledby="declaraciones-wikidata-heading"
      data-layer="2"
      className="space-y-3 min-w-0"
    >
      <div className="flex flex-wrap items-end justify-between gap-2 pb-1.5 border-b border-[var(--dm-border)]">
        <div>
          <div className="editorial-kicker">
            Capa técnica verificable · Declaraciones estructuradas
          </div>
          <h2
            id="declaraciones-wikidata-heading"
            className="font-editorial text-xl font-semibold text-[var(--dm-primary)] m-0"
          >
            Cuadros de metadatos y declaraciones del recurso
          </h2>
        </div>
        <span className="text-xs text-[var(--dm-text-muted)]">
          Búsqueda en página (Ctrl+F) despliega automáticamente cualquier cuadro plegado
        </span>
      </div>

      {BOX_NUMBERS.map((boxNum) => {
        const isOpen = openBoxes.has(boxNum);
        const btnId = `${baseId}-wikidata-btn-${boxNum}`;
        const panelId = `${baseId}-wikidata-panel-${boxNum}`;
        const boxTitle = METADATA_BOX_TITLES[boxNum];

        return (
          <section
            key={boxNum}
            data-layer="2"
            data-wikidata-box={String(boxNum)}
            className="editorial-sheet overflow-hidden min-w-0"
          >
            <h2 className="m-0 text-sm sm:text-base font-semibold text-[var(--dm-primary)]">
              <button
                id={btnId}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => toggleBox(boxNum)}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left bg-[var(--dm-surface-low)] hover:bg-[var(--dm-neutral)] cursor-pointer transition-colors"
              >
                <span className="font-editorial font-semibold text-[var(--dm-primary)] break-words">
                  {boxTitle}
                </span>
                <span className="inline-flex items-center gap-2 shrink-0 text-xs font-sans text-[var(--dm-text-muted)] tabular-nums">
                  <span>{boxCounts[boxNum]}</span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${
                      isOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </span>
              </button>
            </h2>

            {/* Outer [hidden="until-found"] element MUST carry zero padding/border and NEVER display:none */}
            <div
              id={panelId}
              ref={(el) => {
                panelRefs.current[boxNum] = el;
                if (el) {
                  if (isOpen) {
                    el.removeAttribute("hidden");
                  } else {
                    el.setAttribute("hidden", "until-found");
                  }
                }
              }}
              role="region"
              aria-labelledby={btnId}
              data-layer="2"
              className="m-0 p-0 border-0"
            >
              <div className="p-4 border-t border-[var(--dm-border)] space-y-4 min-w-0 text-xs">
                {/* ==================== CUADRO 1: SEMÁNTICA ==================== */}
                {boxNum === 1 && (
                  <div className="space-y-3 min-w-0">
                    <div className="rounded-[2px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-[11px] font-bold text-[var(--dm-text-muted)]">
                          Identificador canónico CURIE del nodo
                        </div>
                        <CopyCodePill
                          value={node.node_key}
                          ariaLabel={`Copiar CURIE ${node.node_key}`}
                        />
                      </div>

                      {doc?.wiki_meta?.wikidata_qid && (
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-[11px] font-bold text-[var(--dm-text-muted)]">
                            Entidad global Wikidata
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <a
                              href={`https://www.wikidata.org/entity/${encodeURIComponent(doc.wiki_meta.wikidata_qid)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-0.5 rounded-[2px] border border-[#bfd1f7] bg-[var(--dm-interactive-soft)] font-mono text-[11px] font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
                            >
                              <span>Wikidata {doc.wiki_meta.wikidata_qid}</span>
                              <ExternalLink
                                className="w-3 h-3 shrink-0"
                                aria-hidden="true"
                              />
                            </a>
                            <CopyCodePill
                              value={doc.wiki_meta.wikidata_qid}
                              ariaLabel={`Copiar Wikidata Q-ID ${doc.wiki_meta.wikidata_qid}`}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {doc?.inline_crosswalk_warnings &&
                      doc.inline_crosswalk_warnings.length > 0 && (
                        <div className="space-y-2">
                          <div className="font-bold text-[var(--dm-primary)]">
                            Pasarelas de correspondencia (Crosswalks) y vigencia
                          </div>
                          <div className="divide-y divide-[var(--dm-border-subtle)] rounded-[2px] border border-[var(--dm-border)] bg-white">
                            {doc.inline_crosswalk_warnings.map((cw) => {
                              const cwHref = buildCanonicalNodePathFromKey(
                                cw.crosswalk_node_key,
                                nodesByKey
                              );
                              const clsHref = buildCanonicalNodePathFromKey(
                                cw.classification_node_key,
                                nodesByKey
                              );
                              const validity =
                                cw.valid_from || cw.valid_to
                                  ? `[${cw.valid_from || "origen"}, ${cw.valid_to || "vigente"})`
                                  : "Vigencia permanente";

                              return (
                                <div
                                  key={cw.crosswalk_node_key}
                                  className="p-3 flex flex-wrap items-center justify-between gap-2 tabular-nums"
                                >
                                  <div className="space-y-1 min-w-0">
                                    {cwHref ? (
                                      <Link
                                        to={cwHref}
                                        className="font-semibold text-[var(--dm-interactive)] hover:underline block break-words"
                                      >
                                        {cw.title || cw.crosswalk_node_key}
                                      </Link>
                                    ) : (
                                      <span className="font-semibold text-[var(--dm-primary)] block break-words">
                                        {cw.title || cw.crosswalk_node_key}
                                      </span>
                                    )}
                                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--dm-text-muted)]">
                                      <CopyCodePill value={cw.crosswalk_node_key} />
                                      {clsHref && (
                                        <Link
                                          to={clsHref}
                                          className="text-[var(--dm-interactive)] hover:underline"
                                        >
                                          Clasificador: {cw.classification_node_key}
                                        </Link>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    {cw.non_bijective_cardinalities.length > 0 && (
                                      <span className="px-2 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-warn-soft)] text-[var(--dm-warn)] font-mono font-bold">
                                        Cardinalidad:{" "}
                                        {cw.non_bijective_cardinalities.join(", ")}
                                      </span>
                                    )}
                                    <span className="px-2 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] font-mono">
                                      Vigencia: {validity}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                    {semanticStatements.length > 0 ? (
                      <WikidataStatementRows
                        statements={semanticStatements}
                        nodesByKey={nodesByKey}
                      />
                    ) : (
                      <p className="text-[var(--dm-text-muted)] m-0">
                        No registra equivalencias externas adicionales; identificador
                        canónico del nodo: {node.node_key}.
                      </p>
                    )}
                  </div>
                )}

                {/* ==================== CUADRO 2: DISTRIBUCIONES & SHA-256 ==================== */}
                {boxNum === 2 && (
                  <div className="space-y-3 min-w-0">
                    {unifiedDistributions.length === 0 &&
                    distributionStatements.length === 0 ? (
                      <p className="rounded-[2px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] p-3 text-[var(--dm-text-muted)] m-0">
                        No aplica — Sin distribuciones descargables asociadas a este
                        concepto semántico.
                      </p>
                    ) : (
                      <>
                        {unifiedDistributions.length > 0 && (
                          <div className="divide-y divide-[var(--dm-border-subtle)] rounded-[2px] border border-[var(--dm-border)] bg-white tabular-nums">
                            {unifiedDistributions.map((dist) => {
                              const humanSize = formatBytesEs(dist.byteSize);
                              return (
                                <div
                                  key={dist.key}
                                  className="p-3 space-y-2 min-w-0"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                                      <span className="px-1.5 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] font-mono text-[10.5px] font-bold text-[var(--dm-primary)]">
                                        {dist.format}
                                      </span>
                                      <span className="font-semibold text-[var(--dm-primary)] break-all">
                                        {dist.name}
                                      </span>
                                      {humanSize && (
                                        <span className="text-[11px] text-[var(--dm-text-muted)]">
                                          · {humanSize}
                                        </span>
                                      )}
                                      {dist.rowCount !== null && (
                                        <span className="text-[11px] text-[var(--dm-text-muted)]">
                                          · {dist.rowCount.toLocaleString("es-BO")}{" "}
                                          filas
                                        </span>
                                      )}
                                    </div>

                                    {dist.downloadUrl &&
                                      node.access_rights === "PUBLIC" && (
                                        <a
                                          href={dist.downloadUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:border-[var(--dm-interactive)] text-[11px] font-bold text-[var(--dm-interactive)] inline-flex items-center gap-1 shrink-0"
                                        >
                                          <Download
                                            className="w-3 h-3"
                                            aria-hidden="true"
                                          />
                                          <span>Descargar</span>
                                        </a>
                                      )}
                                  </div>

                                  {dist.sha256 && (
                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] min-w-0">
                                      <span className="text-[var(--dm-text-muted)] font-semibold">
                                        SHA-256:
                                      </span>
                                      <CopyCodePill
                                        value={dist.sha256}
                                        ariaLabel={`Copiar SHA-256 ${dist.sha256}`}
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {distributionStatements.length > 0 && (
                          <WikidataStatementRows
                            statements={distributionStatements}
                            nodesByKey={nodesByKey}
                          />
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* ==================== CUADRO 3: VARIABLES & CONTRATOS ==================== */}
                {boxNum === 3 && (
                  <div className="space-y-3 min-w-0">
                    {inlineVariables.length === 0 &&
                    nonVariableSchemaStatements.length === 0 ? (
                      <p className="rounded-[2px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] p-3 text-[var(--dm-text-muted)] m-0">
                        No aplica — Sin variables tabulares ni contratos de esquema
                        declarados en este concepto.
                      </p>
                    ) : (
                      <>
                        {inlineVariables.length > 0 && (
                          <div className="space-y-2.5 min-w-0">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="relative flex-1 min-w-[200px] max-w-sm">
                                <Search
                                  className="w-3.5 h-3.5 text-[var(--dm-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                                  aria-hidden="true"
                                />
                                <input
                                  type="search"
                                  value={varSearch}
                                  onChange={(e) => setVarSearch(e.target.value)}
                                  aria-label="Filtrar variables del diccionario"
                                  placeholder="Filtrar por nombre o descripción de variable…"
                                  className="w-full pl-8 pr-3 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white text-xs text-[var(--dm-text)] focus:outline-none focus:border-[var(--dm-interactive)]"
                                />
                              </div>
                              <span className="text-[11px] text-[var(--dm-text-muted)] tabular-nums">
                                Mostrando{" "}
                                {filteredAndSortedVars.length.toLocaleString(
                                  "es-BO"
                                )}{" "}
                                de{" "}
                                {inlineVariables.length.toLocaleString("es-BO")}{" "}
                                variables
                              </span>
                            </div>

                            <div
                              tabIndex={0}
                              role="region"
                              aria-label="Tabla de variables del recurso"
                              className="w-full max-w-full overflow-x-auto rounded-[2px] border border-[var(--dm-border)] bg-white"
                            >
                              <table className="w-full min-w-[520px] text-xs border-collapse tabular-nums">
                                <caption className="sr-only">
                                  Diccionario de variables de{" "}
                                  {scrubLayer1TextEs(node.title)}
                                </caption>
                                <thead className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)]">
                                  <tr>
                                    <th
                                      scope="col"
                                      aria-sort={
                                        varSortCol === "field_name"
                                          ? varSortDir
                                          : undefined
                                      }
                                      className="text-left p-0"
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleSortVariables("field_name")
                                        }
                                        className="w-full px-3 py-2 font-bold text-[var(--dm-primary)] hover:bg-[var(--dm-neutral)] inline-flex items-center justify-between gap-1.5 cursor-pointer text-left"
                                      >
                                        <span>Campo</span>
                                        <ArrowUpDown
                                          className="w-3 h-3 text-[var(--dm-text-muted)] shrink-0"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    </th>
                                    <th
                                      scope="col"
                                      aria-sort={
                                        varSortCol === "field_type"
                                          ? varSortDir
                                          : undefined
                                      }
                                      className="text-left p-0"
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleSortVariables("field_type")
                                        }
                                        className="w-full px-3 py-2 font-bold text-[var(--dm-primary)] hover:bg-[var(--dm-neutral)] inline-flex items-center justify-between gap-1.5 cursor-pointer text-left"
                                      >
                                        <span>Tipo lógico</span>
                                        <ArrowUpDown
                                          className="w-3 h-3 text-[var(--dm-text-muted)] shrink-0"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    </th>
                                    <th
                                      scope="col"
                                      aria-sort={
                                        varSortCol === "required"
                                          ? varSortDir
                                          : undefined
                                      }
                                      className="text-left p-0"
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleSortVariables("required")
                                        }
                                        className="w-full px-3 py-2 font-bold text-[var(--dm-primary)] hover:bg-[var(--dm-neutral)] inline-flex items-center justify-between gap-1.5 cursor-pointer text-left"
                                      >
                                        <span>Requerido</span>
                                        <ArrowUpDown
                                          className="w-3 h-3 text-[var(--dm-text-muted)] shrink-0"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    </th>
                                    <th
                                      scope="col"
                                      aria-sort={
                                        varSortCol === "title"
                                          ? varSortDir
                                          : undefined
                                      }
                                      className="text-left p-0"
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleSortVariables("title")
                                        }
                                        className="w-full px-3 py-2 font-bold text-[var(--dm-primary)] hover:bg-[var(--dm-neutral)] inline-flex items-center justify-between gap-1.5 cursor-pointer text-left"
                                      >
                                        <span>Descripción y clasificador</span>
                                        <ArrowUpDown
                                          className="w-3 h-3 text-[var(--dm-text-muted)] shrink-0"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                                  {filteredAndSortedVars.map((v) => {
                                    const varHref = v.variable_node_key
                                      ? buildCanonicalNodePathFromKey(
                                          v.variable_node_key,
                                          nodesByKey
                                        )
                                      : null;
                                    const clsHref = v.classification_node_key
                                      ? buildCanonicalNodePathFromKey(
                                          v.classification_node_key,
                                          nodesByKey
                                        )
                                      : null;

                                    return (
                                      <tr key={v.variable_row_key}>
                                        <td className="px-3 py-2 align-top font-mono font-semibold text-[var(--dm-primary)] break-all">
                                          {varHref ? (
                                            <Link
                                              to={varHref}
                                              className="text-[var(--dm-interactive)] hover:underline"
                                            >
                                              {v.field_name}
                                            </Link>
                                          ) : (
                                            v.field_name
                                          )}
                                        </td>
                                        <td className="px-3 py-2 align-top whitespace-nowrap text-[var(--dm-text)]">
                                          {describeLogicalTypeEs(v.field_type)}{" "}
                                          <span className="font-mono text-[10.5px] text-[var(--dm-text-muted)]">
                                            ({v.field_type || "string"})
                                          </span>
                                        </td>
                                        <td className="px-3 py-2 align-top whitespace-nowrap">
                                          {v.required ? (
                                            <span className="font-bold text-[var(--dm-primary)]">
                                              Sí
                                            </span>
                                          ) : (
                                            <span className="text-[var(--dm-text-muted)]">
                                              Opcional
                                            </span>
                                          )}
                                        </td>
                                        <td className="px-3 py-2 align-top space-y-1 break-words">
                                          {v.title &&
                                            v.title !== v.field_name && (
                                              <div className="font-semibold text-[var(--dm-primary)]">
                                                {v.title}
                                              </div>
                                            )}
                                          {v.description && (
                                            <div className="text-[var(--dm-text-muted)] leading-relaxed">
                                              {v.description}
                                            </div>
                                          )}
                                          {v.classification_node_key && (
                                            <div>
                                              {clsHref ? (
                                                <Link
                                                  to={clsHref}
                                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border border-[#bfd1f7] bg-[var(--dm-interactive-soft)] font-mono text-[10.5px] font-semibold text-[var(--dm-interactive)] hover:underline break-all"
                                                >
                                                  Clasificador:{" "}
                                                  {v.classification_node_key}
                                                </Link>
                                              ) : (
                                                <span className="font-mono text-[10.5px] text-[var(--dm-text-muted)] break-all">
                                                  Clasificador:{" "}
                                                  {v.classification_node_key}
                                                </span>
                                              )}
                                            </div>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}

                        {doc?.inline_rules && doc.inline_rules.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="font-bold text-[var(--dm-primary)]">
                              Reglas de validación vinculadas
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {doc.inline_rules.map((r) => {
                                const ruleHref = buildCanonicalNodePathFromKey(
                                  r.rule_node_key,
                                  nodesByKey
                                );
                                return ruleHref ? (
                                  <Link
                                    key={r.rule_node_key}
                                    to={ruleHref}
                                    className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:border-[var(--dm-interactive)] font-semibold text-[var(--dm-interactive)] hover:underline"
                                  >
                                    {r.title || r.rule_node_key}
                                  </Link>
                                ) : (
                                  <span
                                    key={r.rule_node_key}
                                    className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)]"
                                  >
                                    {r.title || r.rule_node_key}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {nonVariableSchemaStatements.length > 0 && (
                          <WikidataStatementRows
                            statements={nonVariableSchemaStatements}
                            nodesByKey={nodesByKey}
                          />
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* ==================== CUADRO 4: PROCEDENCIA, BBOX, FIRMAS & TLP ==================== */}
                {boxNum === 4 && (
                  <div className="space-y-3 min-w-0">
                    <div className="divide-y divide-[var(--dm-border-subtle)] rounded-[2px] border border-[var(--dm-border)] bg-white tabular-nums">
                      {/* Diffusion & TLP */}
                      <div className="grid grid-cols-1 md:grid-cols-[230px_minmax(0,1fr)]">
                        <div className="p-3 bg-[var(--dm-surface-low)] md:border-r border-[var(--dm-border-subtle)] font-bold text-[var(--dm-primary)]">
                          Clasificación de difusión (FIRST TLP)
                        </div>
                        <div className="p-3 flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--dm-text)]">
                            {describeTlpEs(node.effective_tlp)}
                          </span>
                          <CopyCodePill
                            value={node.effective_tlp || "TLP:CLEAR"}
                          />
                        </div>
                      </div>

                      {/* Access tier & ODRL */}
                      <div className="grid grid-cols-1 md:grid-cols-[230px_minmax(0,1fr)]">
                        <div className="p-3 bg-[var(--dm-surface-low)] md:border-r border-[var(--dm-border-subtle)] font-bold text-[var(--dm-primary)]">
                          Nivel de acceso y políticas (ODRL)
                        </div>
                        <div className="p-3 flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--dm-text)]">
                            {
                              describeAccessTierEs(
                                node.access_tier_hint,
                                node.access_rights
                              ).label
                            }{" "}
                            · {describeAccessRightsEs(node.access_rights)}
                          </span>
                          <CopyCodePill
                            value={`${node.access_tier_hint || "L0"} · ${node.access_rights}`}
                          />
                          <span className="text-[11px] text-[var(--dm-text-muted)]">
                            {node.has_odrl_policy ||
                            doc?.governance_hint?.has_odrl_policy
                              ? "Política ODRL declarada"
                              : "Sin restricción ODRL"}
                          </span>
                        </div>
                      </div>

                      {/* Cryptographic Signatures (DSSE) */}
                      <div className="grid grid-cols-1 md:grid-cols-[230px_minmax(0,1fr)]">
                        <div className="p-3 bg-[var(--dm-surface-low)] md:border-r border-[var(--dm-border-subtle)] font-bold text-[var(--dm-primary)]">
                          Firmas y verificación criptográfica (DSSE)
                        </div>
                        <div className="p-3 flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--dm-text)]">
                            {
                              describeTrustTierEs(
                                node.trust_tier,
                                node.crypto_verified
                              ).label
                            }
                          </span>
                          <CopyCodePill
                            value={
                              node.crypto_verified
                                ? `DSSE · ${node.crypto_tier || "verified"}`
                                : `trust_tier:${node.trust_tier || "discovery"}`
                            }
                          />
                          {node.primary_signer_subject && (
                            <span className="font-mono text-[11px] text-[var(--dm-text-muted)] break-all">
                              Firmante: {node.primary_signer_subject}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Observed vs Declared Quality */}
                      <div className="grid grid-cols-1 md:grid-cols-[230px_minmax(0,1fr)]">
                        <div className="p-3 bg-[var(--dm-surface-low)] md:border-r border-[var(--dm-border-subtle)] font-bold text-[var(--dm-primary)]">
                          Calidad observada vs. declarada
                        </div>
                        <div className="p-3 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[var(--dm-text)]">
                              {describeDriftStatusEs(node.drift_status)}
                            </span>
                            <CopyCodePill
                              value={`drift_status:${node.drift_status || "ok"}`}
                            />
                          </div>
                          {(doc?.observed_profile || totalDeclaredRows > 0 || totalDistributionBytes > 0) && (
                            <div className="text-[11px] text-[var(--dm-text-muted)] space-y-0.5">
                              {doc?.observed_profile && (
                                <div>
                                  Perfil observado:{" "}
                                  {totalObservedRows > 0
                                    ? `${totalObservedRows.toLocaleString("es-BO")} filas verificadas`
                                    : "metadatos comprobados"}
                                  {doc.observed_profile.checked_at
                                    ? ` · corte ${doc.observed_profile.checked_at}`
                                    : ""}
                                </div>
                              )}
                              {(totalDeclaredRows > 0 || totalDistributionBytes > 0) && (
                                <div>
                                  Volumen declarado:{" "}
                                  {[
                                    totalDeclaredRows > 0
                                      ? `${totalDeclaredRows.toLocaleString("es-BO")} filas`
                                      : null,
                                    totalDistributionBytes > 0
                                      ? formatBytesEs(totalDistributionBytes)
                                      : null,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Technical Bounding Box Coordinates (bbox) */}
                      <div className="grid grid-cols-1 md:grid-cols-[230px_minmax(0,1fr)]">
                        <div className="p-3 bg-[var(--dm-surface-low)] md:border-r border-[var(--dm-border-subtle)] font-bold text-[var(--dm-primary)]">
                          Coordenadas técnicas (bbox)
                        </div>
                        <div className="p-3">
                          {hasBbox ? (
                            <CopyCodePill
                              value={`[${node.bbox_west}, ${node.bbox_south}, ${node.bbox_east}, ${node.bbox_north}]`}
                              ariaLabel="Copiar coordenadas técnicas bbox"
                            />
                          ) : (
                            <span className="text-[var(--dm-text-muted)]">
                              Sin cuadro delimitador geográfico (bbox) específico
                            </span>
                          )}
                        </div>
                      </div>

                      {/* License & Declared Institutional Attributions */}
                      <div className="grid grid-cols-1 md:grid-cols-[230px_minmax(0,1fr)]">
                        <div className="p-3 bg-[var(--dm-surface-low)] md:border-r border-[var(--dm-border-subtle)] font-bold text-[var(--dm-primary)]">
                          Licencia y atribuciones
                        </div>
                        <div className="p-3 space-y-1.5">
                          <div className="font-semibold text-[var(--dm-text)]">
                            Licencia: {bundle.license || "Condiciones según nodo origen"}
                          </div>
                          {attributions.length > 0 && (
                            <ul className="list-none pl-0 m-0 flex flex-wrap gap-1.5 text-[11px]">
                              {attributions.map((attr, aIdx) => (
                                <li
                                  key={`${attr.name}-${attr.role}-${aIdx}`}
                                  className="px-2 py-0.5 rounded-[2px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)]"
                                >
                                  <strong>{attr.name}</strong> ·{" "}
                                  {describeRoleEs(attr.role)}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>

                    {provenanceStatements.length > 0 && (
                      <WikidataStatementRows
                        statements={provenanceStatements}
                        nodesByKey={nodesByKey}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      })}
    </section>
  );
}
