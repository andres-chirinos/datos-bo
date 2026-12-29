import { useMemo, useState } from "react";
import { Check, Copy, Download, FileCode2, FileSpreadsheet, Image as ImageIcon } from "lucide-react";
import { normalizeCanonicalCatalogUrl } from "../../lib/citations";
import { scrubLayer1TextEs } from "../../lib/humanLabels";
import {
  buildLayer1CleanReproducibleSnippets,
  buildChartCsv,
  buildChartMetadataJson,
  buildStandaloneBakedSvg,
  rasterizeSvgToPngBlob,
  triggerBlobDownload,
} from "../../lib/chartExport";
import type { ChartTabKey, ChartValueMode } from "../../lib/chartUrlState";
import type {
  BoliviaDepartmentFeature,
  BoliviaMunicipalityFeature,
  BundleSummaryRow,
  CatalogNodeRow,
  FullPrecomputedViewPayload,
  OwidMapLevel,
  ViewPreviewItem,
} from "../../types/catalog";

export interface ChartExportMenuProps {
  node: CatalogNodeRow;
  bundle: BundleSummaryRow;
  payload: FullPrecomputedViewPayload | null;
  preview?: ViewPreviewItem | null;
  filteredRawRows: ReadonlyArray<Record<string, string | number | null>>;
  canonicalPath: string;
  catalogUrl?: string;
  doiUrl?: string;
  commitSha?: string | null;
  sha256?: string | null;
  authors: string[];
  producersLabel: string;
  activeTab: ChartTabKey;
  mode: ChartValueMode;
  activeMetric: string;
  startTime: string | null;
  endTime: string | null;
  mapPeriod: string | null;
  selectedEntities: string[];
  geoFeatures: ReadonlyArray<BoliviaDepartmentFeature | BoliviaMunicipalityFeature> | null;
  geoLevel: OwidMapLevel | null;
}

function fallbackCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const prev = document.activeElement as HTMLElement | null;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;inset-block-start:0;opacity:0;pointer-events:none";
  document.body.appendChild(ta);
  ta.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    ta.remove();
    prev?.focus?.({ preventScroll: true });
  }
}

export function ChartExportMenu({
  node,
  bundle,
  payload,
  preview,
  filteredRawRows,
  canonicalPath,
  catalogUrl,
  doiUrl,
  commitSha,
  sha256,
  authors,
  producersLabel,
  activeTab,
  mode,
  activeMetric,
  startTime,
  endTime,
  mapPeriod,
  selectedEntities,
  geoFeatures,
  geoLevel,
}: ChartExportMenuProps) {
  const [statusMessage, setStatusMessage] = useState("");
  const [copiedLang, setCopiedLang] = useState<"python" | "r" | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);

  const cleanTitle = scrubLayer1TextEs(payload?.title || node.title) || "Gráfica";
  const cleanBundleTitle =
    scrubLayer1TextEs(bundle.title) || bundle.bundle_slug;

  const baseFilename = useMemo(() => {
    const raw = (payload?.view_path || node.concept_id || node.rel_path || "grafica")
      .replace(/^views\//i, "")
      .replace(/\.md$/i, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return `${bundle.bundle_slug}-${raw || "grafica"}`;
  }, [bundle.bundle_slug, node.concept_id, node.rel_path, payload?.view_path]);

  const canonicalUrl = useMemo(() => {
    const base = normalizeCanonicalCatalogUrl(catalogUrl);
    const norm = canonicalPath.startsWith("/") ? canonicalPath : `/${canonicalPath}`;
    return `${base}${norm}`;
  }, [canonicalPath, catalogUrl]);

  // Synthesize fallback payload from `preview` if clicked before async pack finishes
  const effectivePayload: FullPrecomputedViewPayload = useMemo(() => {
    if (payload) return payload;
    const fallbackRows: Array<Record<string, string | number | null>> =
      preview?.bars && preview.bars.length > 0
        ? preview.bars.map((b) => ({ entidad: b.label, valor: b.value }))
        : preview?.series && preview.series.length > 0
          ? preview.series.flatMap((s) =>
              s.points.map((pt) => ({
                serie: s.name,
                periodo: pt.x,
                valor: pt.y,
              }))
            )
          : [];
    const hasSeries = Boolean(preview?.series && preview.series.length > 0);
    return {
      node_key: node.node_key,
      bundle_slug: bundle.bundle_slug,
      view_path: node.rel_path.replace(/\.md$/i, ""),
      title: cleanTitle,
      subtitle: scrubLayer1TextEs(node.summary),
      status: "ready",
      chart_kind: preview?.chart_kind || "hbar",
      map_level: preview?.map_level ?? null,
      unit: preview?.unit || "",
      time_field: hasSeries ? "periodo" : null,
      entity_field: hasSeries ? "serie" : "entidad",
      entity_code_field: null,
      value_fields: ["valor"],
      columns: hasSeries
        ? [
            { name: "serie", label: "Serie", type: "string" },
            { name: "periodo", label: "Periodo", type: "temporal" },
            { name: "valor", label: "Valor", type: "number" },
          ]
        : [
            { name: "entidad", label: "Entidad", type: "string" },
            { name: "valor", label: "Valor", type: "number" },
          ],
      rows: fallbackRows,
      key_insights: [],
      methodology_notes: scrubLayer1TextEs(node.summary),
      sources_summary: authors.map((a) => ({ producer: a })),
      sql_query: "",
    };
  }, [authors, bundle.bundle_slug, cleanTitle, node, payload, preview]);

  const effectiveFilteredRows =
    payload && filteredRawRows.length > 0
      ? filteredRawRows
      : payload
        ? filteredRawRows
        : effectivePayload.rows;

  const snippets = useMemo(
    () =>
      buildLayer1CleanReproducibleSnippets({
        title: cleanTitle,
        canonicalPath,
        bundleSlug: bundle.bundle_slug,
        bundleTitle: cleanBundleTitle,
        viewKey: node.node_key,
        catalogUrl,
        doiUrl,
        commitSha,
        sha256,
        license: bundle.license,
        authors,
      }),
    [
      authors,
      bundle.bundle_slug,
      bundle.license,
      canonicalPath,
      catalogUrl,
      cleanBundleTitle,
      cleanTitle,
      commitSha,
      doiUrl,
      node.node_key,
      sha256,
    ]
  );

  const handleDownloadFilteredCsv = () => {
    const csv = buildChartCsv(effectivePayload.columns, effectiveFilteredRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    triggerBlobDownload(blob, `${baseFilename}-filtrado.csv`);
    setStatusMessage(
      `Descargando CSV filtrado (${effectiveFilteredRows.length} registros)`
    );
  };

  const handleDownloadFullCsv = () => {
    const csv = buildChartCsv(effectivePayload.columns, effectivePayload.rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    triggerBlobDownload(blob, `${baseFilename}-completo.csv`);
    setStatusMessage(
      `Descargando CSV completo (${effectivePayload.rows.length} registros)`
    );
  };

  const handleDownloadMetadataJson = () => {
    const json = buildChartMetadataJson({
      payload: effectivePayload,
      bundle,
      canonicalPath,
      catalogUrl,
      doiUrl,
      commitSha,
      sha256,
      authors,
      filteredRowCount: effectiveFilteredRows.length,
      activeState: {
        tab: activeTab,
        mode,
        startTime,
        endTime,
        selectedEntities,
        metric: activeMetric || effectivePayload.value_fields[0] || "valor",
      },
    });
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    triggerBlobDownload(blob, `${baseFilename}.metadata.json`);
    setStatusMessage("Descargando metadatos estructurados (.metadata.json)");
  };

  const generateCurrentSvg = (): string =>
    buildStandaloneBakedSvg({
      payload: effectivePayload,
      filteredRows: effectiveFilteredRows,
      bundleTitle: cleanBundleTitle,
      producersLabel,
      licenseLabel: bundle.license,
      canonicalUrl,
      activeTab,
      mode,
      metric: activeMetric || effectivePayload.value_fields[0] || "valor",
      startTime,
      endTime,
      mapPeriod,
      geoFeatures,
      geoLevel,
    });

  const handleDownloadSvg = () => {
    const svgXml = generateCurrentSvg();
    const blob = new Blob([svgXml], { type: "image/svg+xml;charset=utf-8" });
    triggerBlobDownload(blob, `${baseFilename}.svg`);
    setStatusMessage("Exportando gráfica vectorial (.svg)");
  };

  const handleDownloadPng = async () => {
    if (isExportingPng) return;
    setIsExportingPng(true);
    try {
      const svgXml = generateCurrentSvg();
      const pngBlob = await rasterizeSvgToPngBlob(svgXml, 1200, 800);
      triggerBlobDownload(pngBlob, `${baseFilename}.png`);
      setStatusMessage("Exportando imagen de alta resolución (.png)");
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleCopySnippet = async (lang: "python" | "r") => {
    const text = lang === "python" ? snippets.pythonSnippet : snippets.rSnippet;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      } else {
        ok = fallbackCopyText(text);
      }
    } catch {
      ok = fallbackCopyText(text);
    }
    if (ok) {
      setCopiedLang(lang);
      setStatusMessage(
        `Fragmento ${lang === "python" ? "Python (datos_bo)" : "R"} copiado al portapapeles`
      );
      window.setTimeout(() => setCopiedLang(null), 2000);
    }
  };

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      <div role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </div>

      {/* Data & Visual Export Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
        {/* Tabular & Metadata Downloads */}
        <div className="p-4 rounded-[3px] border border-[var(--dm-border)] bg-[#fbfaf6] space-y-3 min-w-0">
          <div className="space-y-1">
            <div className="editorial-kicker">Datos tabulares y diccionario</div>
            <h3 className="font-editorial text-base font-semibold text-[var(--dm-primary)] m-0">
              Series abiertas y metadatos verificables
            </h3>
            <p className="text-xs text-[var(--dm-text-muted)] m-0 tabular-nums">
              Selección activa:{" "}
              <strong className="text-[var(--dm-primary)]">
                {effectiveFilteredRows.length}
              </strong>{" "}
              de{" "}
              <strong className="text-[var(--dm-primary)]">
                {effectivePayload.rows.length}
              </strong>{" "}
              registros totales.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handleDownloadFilteredCsv}
              className="w-full min-h-[38px] px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-left text-xs font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] inline-flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <FileSpreadsheet
                  className="w-4 h-4 text-[var(--dm-interactive)] shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">
                  Descargar CSV filtrado — selección actual (.csv)
                </span>
              </span>
              <span className="font-mono text-[11px] text-[var(--dm-text-muted)] tabular-nums shrink-0">
                {effectiveFilteredRows.length} filas
              </span>
            </button>

            <button
              type="button"
              onClick={handleDownloadFullCsv}
              className="w-full min-h-[38px] px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-left text-xs font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] inline-flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <Download
                  className="w-4 h-4 text-[var(--dm-primary)] shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">
                  Descargar CSV completo — todos los registros (.csv)
                </span>
              </span>
              <span className="font-mono text-[11px] text-[var(--dm-text-muted)] tabular-nums shrink-0">
                {effectivePayload.rows.length} filas
              </span>
            </button>

            <button
              type="button"
              onClick={handleDownloadMetadataJson}
              className="w-full min-h-[38px] px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-left text-xs font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] inline-flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <FileCode2
                  className="w-4 h-4 text-[var(--dm-accent)] shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">
                  Descargar metadatos (.metadata.json)
                </span>
              </span>
              <span className="font-mono text-[11px] text-[var(--dm-text-muted)] shrink-0">
                JSON
              </span>
            </button>
          </div>
        </div>

        {/* Publication-Ready Visual Exports */}
        <div className="p-4 rounded-[3px] border border-[var(--dm-border)] bg-[#fbfaf6] space-y-3 min-w-0">
          <div className="space-y-1">
            <div className="editorial-kicker">Exportación gráfica editorial</div>
            <h3 className="font-editorial text-base font-semibold text-[var(--dm-primary)] m-0">
              Lámina con título, subtítulo y fuente integrados
            </h3>
            <p className="text-xs text-[var(--dm-text-muted)] m-0">
              Incluye atribución institucional a {producersLabel || cleanBundleTitle},
              licencia abierta y referencia canónica de Datos Bolivia.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="w-full min-h-[38px] px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-left text-xs font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] inline-flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <ImageIcon
                  className="w-4 h-4 text-[var(--dm-interactive)] shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">Exportar gráfica vectorial (.svg)</span>
              </span>
              <span className="font-mono text-[11px] text-[var(--dm-text-muted)] tabular-nums shrink-0">
                1200×800
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadPng()}
              disabled={isExportingPng}
              className="w-full min-h-[38px] px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-left text-xs font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] inline-flex items-center justify-between gap-2 cursor-pointer transition-colors disabled:opacity-60"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <ImageIcon
                  className="w-4 h-4 text-[var(--dm-accent)] shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">
                  {isExportingPng
                    ? "Generando imagen (.png)..."
                    : "Exportar imagen (.png)"}
                </span>
              </span>
              <span className="font-mono text-[11px] text-[var(--dm-text-muted)] tabular-nums shrink-0">
                PNG
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Reproducible Python (`datos_bo`) & R Snippets (100% free of forbidden Layer-1 jargon) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
        <div className="p-3.5 rounded-[3px] border border-[var(--dm-border)] bg-white space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--dm-primary)]">
              Carga reproducible en Python (datos_bo)
            </span>
            <button
              type="button"
              onClick={() => void handleCopySnippet("python")}
              className="min-h-[28px] px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:border-[var(--dm-interactive)] text-[11px] font-bold text-[var(--dm-primary)] inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedLang === "python" ? (
                <Check className="w-3 h-3 text-[var(--dm-success)]" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3" aria-hidden="true" />
              )}
              <span>{copiedLang === "python" ? "Copiado" : "Copiar Python"}</span>
            </button>
          </div>
          <pre className="m-0 p-3 rounded-[2px] border border-[#1d4e6e] bg-[#142030] text-[#f2f0e9] font-mono text-[11px] leading-relaxed overflow-x-auto max-w-full whitespace-pre-wrap break-words">
            <code>{snippets.pythonSnippet}</code>
          </pre>
        </div>

        <div className="p-3.5 rounded-[3px] border border-[var(--dm-border)] bg-white space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--dm-primary)]">
              Carga reproducible en R (jsonlite)
            </span>
            <button
              type="button"
              onClick={() => void handleCopySnippet("r")}
              className="min-h-[28px] px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:border-[var(--dm-interactive)] text-[11px] font-bold text-[var(--dm-primary)] inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedLang === "r" ? (
                <Check className="w-3 h-3 text-[var(--dm-success)]" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3" aria-hidden="true" />
              )}
              <span>{copiedLang === "r" ? "Copiado" : "Copiar R"}</span>
            </button>
          </div>
          <pre className="m-0 p-3 rounded-[2px] border border-[#1d4e6e] bg-[#142030] text-[#f2f0e9] font-mono text-[11px] leading-relaxed overflow-x-auto max-w-full whitespace-pre-wrap break-words">
            <code>{snippets.rSnippet}</code>
          </pre>
        </div>
      </div>
    </div>
  );
}
