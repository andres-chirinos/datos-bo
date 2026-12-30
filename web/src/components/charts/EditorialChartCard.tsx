import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { Check, Download, ExternalLink, Link2, RotateCcw } from "lucide-react";
import {
  buildChartCsv,
  buildStandaloneBakedSvg,
  rasterizeSvgToPngBlob,
  triggerBlobDownload,
} from "../../lib/chartExport";
import { normalizeCanonicalCatalogUrl } from "../../lib/citations";
import {
  loadBoliviaDepartamentosGeo,
  loadBoliviaMunicipiosGeo,
  type CoreCatalogData,
} from "../../lib/catalogClient";
import {
  describeAccessTierEs,
  describePeriodicityEs,
  describeTerritorialCoverageEs,
  describeTrustTierEs,
  scrubLayer1TextEs,
} from "../../lib/humanLabels";
import {
  buildDisambiguatedRows,
  clampChartTimeParam,
  extractOrderedTimeDomain,
  formatChartColumnLabelEs,
  CHART_TABS,
  parseChartEntitiesParam,
  parseChartModeParam,
  parseChartTabParam,
  serializeChartEntitiesParam,
  serializeChartModeParam,
  serializeChartTabParam,
  serializeChartTimeParam,
  type ChartTabKey,
  type ChartValueMode,
} from "../../lib/chartUrlState";
import { buildBundlePath, buildCanonicalNodePath } from "../../lib/routing";
import { foldSpanish } from "../../lib/searchEngine";
import type {
  BoliviaDepartamentosGeo,
  BoliviaMunicipiosGeo,
  BundleSummaryRow,
  CatalogNodeRow,
  FullPrecomputedViewPayload,
  OwidMapLevel,
  ViewPreviewItem,
} from "../../types/catalog";
import { BoliviaChoroplethMap } from "./BoliviaChoroplethMap";
import { ChartCanvas } from "./ChartCanvas";
import { ChartExportMenu } from "./ChartExportMenu";
import { SortableDataTable } from "./SortableDataTable";

export interface EditorialChartCardProps {
  catalog: CoreCatalogData;
  bundle: BundleSummaryRow;
  node: CatalogNodeRow;
  payload: FullPrecomputedViewPayload | null;
  preview?: ViewPreviewItem | null;
  authors: string[];
  primarySourceNode: CatalogNodeRow | null;
}

function fallbackCopyUrl(text: string): boolean {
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

export function EditorialChartCard({
  catalog,
  bundle,
  node,
  payload,
  preview,
  authors,
  primarySourceNode,
}: EditorialChartCardProps) {
  const baseId = useId();
  const [searchParams, setSearchParams] = useSearchParams();

  // Synchronous local mirror of URL query parameters for zero-lag `flushSync` updates
  const [localTab, setLocalTab] = useState<ChartTabKey>(() =>
    parseChartTabParam(searchParams.get("tab"))
  );
  const [localMode, setLocalMode] = useState<ChartValueMode>(() =>
    parseChartModeParam(searchParams.get("mode"))
  );
  const [localTimeParam, setLocalTimeParam] = useState<string>(
    () => searchParams.get("time") || ""
  );
  const [localEntitiesParam, setLocalEntitiesParam] = useState<string>(
    () => searchParams.get("entities") || ""
  );
  const [selectedMetric, setSelectedMetric] = useState<string>("");
  const [entityFilterQuery, setEntityFilterQuery] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareAnnouncement, setShareAnnouncement] = useState("");

  const [departamentosGeo, setDepartamentosGeo] =
    useState<BoliviaDepartamentosGeo | null>(null);
  const [municipiosGeo, setMunicipiosGeo] =
    useState<BoliviaMunicipiosGeo | null>(null);

  const tablistRef = useRef<HTMLDivElement | null>(null);
  const tabButtonRefs = useRef<Record<ChartTabKey, HTMLButtonElement | null>>({
    grafico: null,
    mapa: null,
    tabla: null,
    fuentes: null,
    descargar: null,
  });
  const panelRefs = useRef<Record<ChartTabKey, HTMLDivElement | null>>({
    grafico: null,
    mapa: null,
    tabla: null,
    fuentes: null,
    descargar: null,
  });

  // Sync local state when external history navigation (Back/Forward or route change) mutates searchParams
  const searchString = searchParams.toString();
  useEffect(() => {
    const sp = new URLSearchParams(searchString);
    setLocalTab(parseChartTabParam(sp.get("tab")));
    setLocalMode(parseChartModeParam(sp.get("mode")));
    setLocalTimeParam(sp.get("time") || "");
    setLocalEntitiesParam(sp.get("entities") || "");
  }, [node.node_key, searchString]);

  useEffect(() => {
    if (payload && payload.value_fields.length > 0) {
      setSelectedMetric((prev) =>
        prev && payload.value_fields.includes(prev) ? prev : payload.value_fields[0]
      );
    } else {
      setSelectedMetric("");
    }
  }, [payload]);

  const effectiveMapLevel: OwidMapLevel | null =
    payload?.map_level ?? preview?.map_level ?? null;

  // Load 0-KB-WASM static Bolivia cartography whenever view has territorial map_level
  useEffect(() => {
    if (!effectiveMapLevel) return;
    let cancelled = false;

    loadBoliviaDepartamentosGeo(catalog.manifest)
      .then((geo) => {
        if (!cancelled && geo && Array.isArray(geo.features)) {
          setDepartamentosGeo(geo);
        }
      })
      .catch(() => undefined);

    if (effectiveMapLevel === "municipio") {
      loadBoliviaMunicipiosGeo(catalog.manifest)
        .then((geo) => {
          if (!cancelled && geo && Array.isArray(geo.features)) {
            setMunicipiosGeo(geo);
          }
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
    };
  }, [catalog.manifest, effectiveMapLevel]);

  const commitUrlPatch = useCallback(
    (patch: {
      tab?: ChartTabKey;
      mode?: ChartValueMode;
      time?: string;
      entities?: string;
    }) => {
      const nextTab = patch.tab !== undefined ? patch.tab : localTab;
      const nextMode = patch.mode !== undefined ? patch.mode : localMode;
      const nextTime = patch.time !== undefined ? patch.time : localTimeParam;
      const nextEntities =
        patch.entities !== undefined ? patch.entities : localEntitiesParam;

      const nextParams = new URLSearchParams(searchParams);
      const serTab = serializeChartTabParam(nextTab);
      if (serTab) nextParams.set("tab", serTab);
      else nextParams.delete("tab");

      const serMode = serializeChartModeParam(nextMode);
      if (serMode) nextParams.set("mode", serMode);
      else nextParams.delete("mode");

      if (nextTime) nextParams.set("time", nextTime);
      else nextParams.delete("time");

      if (nextEntities) nextParams.set("entities", nextEntities);
      else nextParams.delete("entities");

      flushSync(() => {
        setLocalTab(nextTab);
        setLocalMode(nextMode);
        setLocalTimeParam(nextTime);
        setLocalEntitiesParam(nextEntities);
        setSearchParams(nextParams, { replace: true, flushSync: true });
      });
    },
    [localEntitiesParam, localMode, localTab, localTimeParam, searchParams, setSearchParams]
  );

  const selectTab = useCallback(
    (tabKey: ChartTabKey) => {
      commitUrlPatch({ tab: tabKey });
      // Horizontal-only tablist scroll so `window.scrollY` NEVER jumps!
      const listEl = tablistRef.current;
      const btnEl = tabButtonRefs.current[tabKey];
      if (listEl && btnEl && listEl.scrollWidth > listEl.clientWidth) {
        const targetLeft =
          btnEl.offsetLeft - listEl.clientWidth / 2 + btnEl.offsetWidth / 2;
        listEl.scrollLeft = Math.max(0, targetLeft);
      }
    },
    [commitUrlPatch]
  );

  const selectTabRef = useRef(selectTab);
  selectTabRef.current = selectTab;

  // Imperative `hidden="until-found"` + native `beforematch` listener on all 5 OWID tabpanels
  useLayoutEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const tab of CHART_TABS) {
      const el = panelRefs.current[tab.key];
      if (!el) continue;
      if (tab.key === localTab) {
        el.removeAttribute("hidden");
      } else {
        el.setAttribute("hidden", "until-found");
      }
      const onBeforeMatch = () => {
        selectTabRef.current(tab.key);
      };
      el.addEventListener("beforematch", onBeforeMatch);
      cleanups.push(() => el.removeEventListener("beforematch", onBeforeMatch));
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [localTab]);

  // Precalculated series & filter derivations
  const timeDomain = useMemo(
    () =>
      payload ? extractOrderedTimeDomain(payload.rows, payload.time_field) : [],
    [payload]
  );

  const clampedTime = useMemo(
    () => clampChartTimeParam(localTimeParam, timeDomain),
    [localTimeParam, timeDomain]
  );

  const { rows: allDisambiguatedRows, entities: availableEntities } = useMemo(
    () => buildDisambiguatedRows(payload),
    [payload]
  );

  const selectedEntityKeys = useMemo(
    () => parseChartEntitiesParam(localEntitiesParam, availableEntities),
    [availableEntities, localEntitiesParam]
  );

  const timeSliceSet = useMemo(() => {
    if (timeDomain.length === 0) return null;
    const slice = timeDomain.slice(
      clampedTime.startIdx,
      clampedTime.endIdx + 1
    );
    return { slice, set: new Set(slice) };
  }, [clampedTime.endIdx, clampedTime.startIdx, timeDomain]);

  const filteredDisambiguatedRows = useMemo(() => {
    if (allDisambiguatedRows.length === 0) return [];
    const entitySet =
      selectedEntityKeys.length > 0 ? new Set(selectedEntityKeys) : null;

    return allDisambiguatedRows.filter((d) => {
      if (timeSliceSet && d.timeValue !== null && !timeSliceSet.set.has(d.timeValue)) {
        return false;
      }
      if (entitySet && !entitySet.has(d.entityKey)) {
        return false;
      }
      return true;
    });
  }, [allDisambiguatedRows, selectedEntityKeys, timeSliceSet]);

  const filteredRawRows = useMemo(
    () => filteredDisambiguatedRows.map((d) => d.row),
    [filteredDisambiguatedRows]
  );

  const activeMetric =
    selectedMetric && payload?.value_fields.includes(selectedMetric)
      ? selectedMetric
      : payload?.value_fields[0] || "valor";

  // Humanized Layer-1 Metadata
  const cleanTitle = scrubLayer1TextEs(payload?.title || node.title) || "Gráfica";
  const cleanSubtitle =
    scrubLayer1TextEs(payload?.subtitle || node.summary) ||
    "Serie pública precalculada con verificación de integridad.";
  const cleanBundleTitle =
    scrubLayer1TextEs(bundle.title) || bundle.bundle_slug;
  const cleanUnit = scrubLayer1TextEs(payload?.unit || preview?.unit || "");

  const producersList = useMemo(() => {
    const fromSources = (payload?.sources_summary || [])
      .map((s) => scrubLayer1TextEs(s.producer))
      .filter(Boolean);
    const fromAuthors = authors.map((a) => scrubLayer1TextEs(a)).filter(Boolean);
    const combined = Array.from(new Set([...fromSources, ...fromAuthors]));
    return combined.length > 0 ? combined : [cleanBundleTitle];
  }, [authors, cleanBundleTitle, payload?.sources_summary]);

  const producersLabel = producersList.slice(0, 3).join(", ");

  const territorialCoverageLabel = useMemo(() => {
    if (effectiveMapLevel === "departamento") {
      return "Nacional · 9 departamentos";
    }
    if (effectiveMapLevel === "municipio") {
      return "Municipal · Bolivia (343 municipios)";
    }
    const cls = payload?.classification || preview?.classification || "";
    if (cls.includes("provincias")) {
      return "Provincial · 112 provincias de Bolivia";
    }
    return describeTerritorialCoverageEs(primarySourceNode ?? node);
  }, [effectiveMapLevel, node, payload?.classification, preview?.classification, primarySourceNode]);

  const periodicityLabel = useMemo(() => {
    const rawPer =
      payload?.sources_summary?.find((s) => s.periodicity)?.periodicity ||
      primarySourceNode?.periodicity ||
      node.periodicity;
    if (!rawPer) return "Corte histórico verificado";
    return describePeriodicityEs(rawPer);
  }, [node.periodicity, payload?.sources_summary, primarySourceNode?.periodicity]);

  const temporalCoverageLabel = useMemo(() => {
    if (timeDomain.length >= 2) {
      return `${timeDomain[0]} – ${timeDomain[timeDomain.length - 1]}`;
    }
    if (timeDomain.length === 1) {
      return timeDomain[0];
    }
    if (primarySourceNode?.temporal_start && primarySourceNode?.temporal_end) {
      return `${primarySourceNode.temporal_start} – ${primarySourceNode.temporal_end}`;
    }
    const updated = payload?.sources_summary?.find((s) => s.updated_at)?.updated_at;
    if (updated) return scrubLayer1TextEs(updated);
    return "Corte vigente verificado";
  }, [payload?.sources_summary, primarySourceNode, timeDomain]);

  const accessBadge = describeAccessTierEs(node.access_tier_hint, node.access_rights);
  const trustBadge = describeTrustTierEs(node.trust_tier, node.crypto_verified);

  const federatedSourceBundles = useMemo(() => {
    const slugs = Array.from(
      new Set([
        ...(payload?.source_bundle_slugs || []),
        ...(preview?.source_bundle_slugs || []),
      ])
    ).filter((s) => s && s !== bundle.bundle_slug);
    return slugs.map((slug) => {
      const hit = catalog.bundles.find((b) => b.bundle_slug === slug);
      return {
        slug,
        title: scrubLayer1TextEs(hit?.title) || slug,
        exists: Boolean(hit),
      };
    });
  }, [bundle.bundle_slug, catalog.bundles, payload?.source_bundle_slugs, preview?.source_bundle_slugs]);

  const handleTimeStartChange = (rawSliderVal: number) => {
    if (timeDomain.length < 2) return;
    const nextStart = Math.max(0, Math.min(clampedTime.endIdx, rawSliderVal));
    const ser = serializeChartTimeParam(nextStart, clampedTime.endIdx, timeDomain);
    commitUrlPatch({ time: ser });
  };

  const handleTimeEndChange = (rawSliderVal: number) => {
    if (timeDomain.length < 2) return;
    const nextEnd = Math.max(
      clampedTime.startIdx,
      Math.min(timeDomain.length - 1, rawSliderVal)
    );
    const ser = serializeChartTimeParam(clampedTime.startIdx, nextEnd, timeDomain);
    commitUrlPatch({ time: ser });
  };

  const handleMapPeriodSelect = (period: string) => {
    if (timeDomain.length < 2) return;
    const idx = timeDomain.indexOf(period);
    if (idx < 0) return;
    const nextStart = Math.min(clampedTime.startIdx, idx);
    const ser = serializeChartTimeParam(nextStart, idx, timeDomain);
    commitUrlPatch({ time: ser || `${timeDomain[0]}..${period}` });
  };

  const toggleEntitySelection = (entityKey: string) => {
    if (availableEntities.length === 0) return;
    const activeSet =
      selectedEntityKeys.length > 0
        ? new Set(selectedEntityKeys)
        : new Set(availableEntities.map((e) => e.key));

    if (activeSet.has(entityKey)) {
      if (activeSet.size > 1) {
        activeSet.delete(entityKey);
      }
    } else {
      activeSet.add(entityKey);
    }

    const orderedNext = availableEntities
      .filter((e) => activeSet.has(e.key))
      .map((e) => e.key);
    const ser = serializeChartEntitiesParam(orderedNext, availableEntities);
    commitUrlPatch({ entities: ser });
  };

  const selectSingleOrPairEntity = (entityKey: string) => {
    if (
      selectedEntityKeys.length === 1 &&
      selectedEntityKeys[0] === entityKey
    ) {
      commitUrlPatch({ entities: "" });
      return;
    }
    toggleEntitySelection(entityKey);
  };

  const handleCopyShareUrl = async () => {
    const shareUrl =
      typeof window !== "undefined"
        ? window.location.href
        : buildCanonicalNodePath(node);
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        ok = true;
      } else {
        ok = fallbackCopyUrl(shareUrl);
      }
    } catch {
      ok = fallbackCopyUrl(shareUrl);
    }
    if (ok) {
      setCopiedLink(true);
      setShareAnnouncement("Enlace a esta vista copiado al portapapeles");
      window.setTimeout(() => {
        setCopiedLink(false);
        setShareAnnouncement("");
      }, 2200);
    }
  };

  const visibleEntityOptions = useMemo(() => {
    const q = foldSpanish(entityFilterQuery.trim());
    if (!q) return availableEntities;
    return availableEntities.filter(
      (e) =>
        foldSpanish(e.label).includes(q) || foldSpanish(e.rawCode).includes(q)
    );
  }, [availableEntities, entityFilterQuery]);

  const activeGeoFeatures =
    effectiveMapLevel === "departamento"
      ? departamentosGeo?.features ?? null
      : effectiveMapLevel === "municipio"
        ? municipiosGeo?.features ?? null
        : null;

  return (
    <article className="editorial-chart-frame overflow-hidden min-w-0 max-w-full">
      {/* Editorial Title & Context Header */}
      <div className="p-4 sm:p-6 border-b border-[var(--dm-border-subtle)] space-y-2 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="editorial-kicker">Paquete: {cleanBundleTitle}</span>
            <span className="text-[var(--dm-text-subtle)]" aria-hidden="true">
              ·
            </span>
            <span className="font-semibold text-[var(--dm-text-muted)]">
              {territorialCoverageLabel}
            </span>
          </div>
          <span className="px-2 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-[11px] font-semibold text-[var(--dm-primary)]">
            {accessBadge.label}
          </span>
        </div>

        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] leading-tight m-0">
          {cleanTitle}
        </h1>

        <p className="text-xs sm:text-sm text-[var(--dm-text-muted)] max-w-4xl leading-relaxed m-0">
          {cleanSubtitle}
          {cleanUnit ? ` · Unidad: ${cleanUnit}.` : ""}
        </p>
      </div>

      {/* Top 5-Tab Bar — MUST be the FIRST `role="tablist"` in the document! */}
      <div className="px-4 sm:px-6 bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 min-w-0 max-w-full">
        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Vistas y herramientas de la gráfica"
          className="flex items-center overflow-x-auto max-w-full whitespace-nowrap -mb-[1px]"
        >
          {CHART_TABS.map((tab, idx) => {
            const isSelected = localTab === tab.key;
            const tabId = `${baseId}-tab-${tab.key}`;
            return (
              <button
                key={tab.key}
                ref={(el) => {
                  tabButtonRefs.current[tab.key] = el;
                }}
                id={tabId}
                type="button"
                role="tab"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => selectTab(tab.key)}
                onKeyDown={(e) => {
                  let targetIdx: number | null = null;
                  if (e.key === "ArrowRight") {
                    targetIdx = (idx + 1) % CHART_TABS.length;
                  } else if (e.key === "ArrowLeft") {
                    targetIdx = (idx - 1 + CHART_TABS.length) % CHART_TABS.length;
                  } else if (e.key === "Home") {
                    targetIdx = 0;
                  } else if (e.key === "End") {
                    targetIdx = CHART_TABS.length - 1;
                  }
                  if (targetIdx !== null) {
                    e.preventDefault();
                    const nextKey = CHART_TABS[targetIdx].key;
                    selectTab(nextKey);
                    tabButtonRefs.current[nextKey]?.focus({ preventScroll: true });
                  }
                }}
                className={`relative flex-none min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer border-b-[3px] focus-visible:outline-2 focus-visible:outline-[var(--dm-interactive)] -outline-offset-2 ${
                  isSelected
                    ? "border-[var(--dm-accent)] text-[var(--dm-primary)] bg-white"
                    : "border-transparent text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 py-1.5 shrink-0">
          {payload && (localTab === "grafico" || localTab === "mapa") && (
            <>
              <button
                type="button"
                onClick={() => {
                  const base = normalizeCanonicalCatalogUrl(catalog.config.catalog_url);
                  const path = buildCanonicalNodePath(node);
                  const svg = buildStandaloneBakedSvg({
                    payload,
                    filteredRows: filteredRawRows,
                    bundleTitle: cleanBundleTitle,
                    producersLabel,
                    licenseLabel: bundle.license,
                    canonicalUrl: `${base}${path.startsWith("/") ? path : `/${path}`}`,
                    activeTab: localTab,
                    mode: localMode,
                    metric: activeMetric,
                    startTime: clampedTime.startTime,
                    endTime: clampedTime.endTime,
                    mapPeriod: clampedTime.mapPeriod,
                    geoFeatures: activeGeoFeatures,
                    geoLevel: effectiveMapLevel,
                  });
                  const slug = node.node_key.replace(/[^a-zA-Z0-9_-]+/g, "-");
                  void rasterizeSvgToPngBlob(svg, 1200, 800).then((blob) =>
                    triggerBlobDownload(blob, `${slug}.png`)
                  );
                }}
                aria-label="Descargar imagen PNG de la vista actual"
                className="min-h-[30px] px-2 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface)] hover:border-[var(--dm-primary)] text-xs font-semibold text-[var(--dm-primary)] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>PNG</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const base = normalizeCanonicalCatalogUrl(catalog.config.catalog_url);
                  const path = buildCanonicalNodePath(node);
                  const svg = buildStandaloneBakedSvg({
                    payload,
                    filteredRows: filteredRawRows,
                    bundleTitle: cleanBundleTitle,
                    producersLabel,
                    licenseLabel: bundle.license,
                    canonicalUrl: `${base}${path.startsWith("/") ? path : `/${path}`}`,
                    activeTab: localTab,
                    mode: localMode,
                    metric: activeMetric,
                    startTime: clampedTime.startTime,
                    endTime: clampedTime.endTime,
                    mapPeriod: clampedTime.mapPeriod,
                    geoFeatures: activeGeoFeatures,
                    geoLevel: effectiveMapLevel,
                  });
                  const slug = node.node_key.replace(/[^a-zA-Z0-9_-]+/g, "-");
                  triggerBlobDownload(
                    new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
                    `${slug}.svg`
                  );
                }}
                aria-label="Descargar gráfico vectorial SVG de la vista actual"
                className="min-h-[30px] px-2 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface)] hover:border-[var(--dm-primary)] text-xs font-semibold text-[var(--dm-primary)] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>SVG</span>
              </button>
            </>
          )}
          {payload && (localTab === "grafico" || localTab === "mapa" || localTab === "tabla") && (
            <button
              type="button"
              onClick={() => {
                const csv = buildChartCsv(payload.columns, filteredRawRows);
                const slug = node.node_key.replace(/[^a-zA-Z0-9_-]+/g, "-");
                triggerBlobDownload(
                  new Blob([csv], { type: "text/csv;charset=utf-8" }),
                  `${slug}.csv`
                );
              }}
              aria-label="Descargar datos CSV de la vista actual"
              className="min-h-[30px] px-2 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface)] hover:border-[var(--dm-primary)] text-xs font-semibold text-[var(--dm-primary)] inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>CSV</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopyShareUrl()}
            className="min-h-[30px] px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface)] hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {copiedLink ? (
              <Check className="w-3.5 h-3.5 text-[var(--dm-success)]" aria-hidden="true" />
            ) : (
              <Link2 className="w-3.5 h-3.5 text-[var(--dm-interactive)]" aria-hidden="true" />
            )}
            <span>{copiedLink ? "Enlace copiado" : "Copiar enlace"}</span>
          </button>
          <span role="status" aria-live="polite" className="sr-only">
            {shareAnnouncement}
          </span>
        </div>
      </div>

      {/* =====================================================================
          5 Tab Panels Mounted Unconditionally in Exact `0..4` Order:
          0: Gráfico | 1: Mapa | 2: Tabla | 3: Fuentes | 4: Descargar
          Outer `[role="tabpanel"]` has `m-0 p-0 border-0` (0px chrome when hidden!)
         ===================================================================== */}

      {/* Panel 0: Gráfico */}
      <div
        ref={(el) => {
          panelRefs.current.grafico = el;
          if (el) {
            if (localTab === "grafico") el.removeAttribute("hidden");
            else el.setAttribute("hidden", "until-found");
          }
        }}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-grafico`}
        className="m-0 p-0 border-0"
      >
        <div className="p-4 sm:p-6 space-y-3.5 min-w-0 max-w-full">
          {/* Interactive Chart Controls Toolbar (`role="group"` for mode toggle, NEVER `role="tablist"`!) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-[var(--dm-border-subtle)] text-xs min-w-0 max-w-full">
            <div
              role="group"
              aria-label="Modo de cálculo de valores"
              className="inline-flex items-center rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={localMode === "absolute"}
                onClick={() => commitUrlPatch({ mode: "absolute" })}
                className={`min-h-[30px] px-2.5 py-1 rounded-[2px] text-xs font-bold cursor-pointer transition-colors ${
                  localMode === "absolute"
                    ? "bg-[var(--dm-primary)] text-white"
                    : "text-[var(--dm-primary)] hover:bg-white"
                }`}
              >
                Valor absoluto
              </button>
              <button
                type="button"
                aria-pressed={localMode === "relative"}
                onClick={() => commitUrlPatch({ mode: "relative" })}
                className={`min-h-[30px] px-2.5 py-1 rounded-[2px] text-xs font-bold cursor-pointer transition-colors ${
                  localMode === "relative"
                    ? "bg-[var(--dm-primary)] text-white"
                    : "text-[var(--dm-primary)] hover:bg-white"
                }`}
              >
                Cambio relativo (%)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full">
              {payload && payload.value_fields.length > 1 && (
                <label className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                  <span className="text-[var(--dm-text-muted)] shrink-0">
                    Indicador:
                  </span>
                  <select
                    aria-label="Indicador a visualizar"
                    value={activeMetric}
                    onChange={(e) => setSelectedMetric(e.target.value)}
                    className="w-full sm:w-auto sm:max-w-[250px] max-w-full min-w-0 truncate px-2.5 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs font-semibold text-[var(--dm-primary)]"
                  >
                    {payload.value_fields.map((vf) => {
                      const col = payload.columns.find((c) => c.name === vf);
                      const lbl = col ? formatChartColumnLabelEs(col) : vf;
                      return (
                        <option key={vf} value={vf}>
                          {lbl}
                        </option>
                      );
                    })}
                  </select>
                </label>
              )}

              {(localTimeParam || localEntitiesParam || localMode === "relative") && (
                <button
                  type="button"
                  onClick={() =>
                    commitUrlPatch({
                      mode: "absolute",
                      time: "",
                      entities: "",
                    })
                  }
                  className="min-h-[30px] px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Restablecer vista</span>
                </button>
              )}
            </div>
          </div>

          {/* Dual Time-Range `<input type="range">` Controls (`first()` = startIdx, `second` = endIdx) */}
          {timeDomain.length >= 2 && (
            <div className="px-3 py-2.5 rounded-[3px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] space-y-2 text-xs min-w-0 max-w-full">
              <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                <span className="font-bold text-[var(--dm-primary)]">
                  Rango temporal:{" "}
                  <span className="text-[var(--dm-interactive)]">
                    {clampedTime.startTime}
                  </span>{" "}
                  —{" "}
                  <span className="text-[var(--dm-interactive)]">
                    {clampedTime.endTime}
                  </span>
                </span>
                <span className="text-[var(--dm-text-muted)]">
                  {timeSliceSet?.slice.length ?? timeDomain.length} de{" "}
                  {timeDomain.length} cortes
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                <label className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-semibold text-[var(--dm-text-muted)] shrink-0">
                    Desde:
                  </span>
                  <input
                    type="range"
                    aria-label="Inicio del periodo"
                    min={0}
                    max={timeDomain.length - 1}
                    value={clampedTime.startIdx}
                    onChange={(e) => handleTimeStartChange(Number(e.target.value))}
                    className="w-full min-w-0 max-w-full accent-[var(--dm-interactive)] cursor-pointer"
                  />
                </label>

                <label className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-semibold text-[var(--dm-text-muted)] shrink-0">
                    Hasta:
                  </span>
                  <input
                    type="range"
                    aria-label="Fin del periodo"
                    min={0}
                    max={timeDomain.length - 1}
                    value={clampedTime.endIdx}
                    onChange={(e) => handleTimeEndChange(Number(e.target.value))}
                    className="w-full min-w-0 max-w-full accent-[var(--dm-interactive)] cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Entity / Department Multi-Selector */}
          {availableEntities.length >= 2 && (
            <div className="min-w-0 max-w-full">
              {availableEntities.length <= 12 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[11px] font-bold text-[var(--dm-text-muted)] mr-1">
                    Series / entidades:
                  </span>
                  <button
                    type="button"
                    aria-pressed={selectedEntityKeys.length === 0}
                    onClick={() => commitUrlPatch({ entities: "" })}
                    className={`min-h-[26px] px-2 py-0.5 rounded-[2px] border text-[11px] font-bold cursor-pointer ${
                      selectedEntityKeys.length === 0
                        ? "border-[var(--dm-primary)] bg-[var(--dm-primary)] text-white"
                        : "border-[var(--dm-border)] bg-white text-[var(--dm-primary)] hover:border-[var(--dm-interactive)]"
                    }`}
                  >
                    Todas ({availableEntities.length})
                  </button>
                  {availableEntities.map((ent) => {
                    const isChecked =
                      selectedEntityKeys.length === 0 ||
                      selectedEntityKeys.includes(ent.key);
                    return (
                      <button
                        key={ent.key}
                        type="button"
                        aria-pressed={isChecked}
                        onClick={() => selectSingleOrPairEntity(ent.key)}
                        className={`min-h-[26px] px-2 py-0.5 rounded-[2px] border text-[11px] cursor-pointer transition-colors ${
                          isChecked
                            ? "border-[var(--dm-interactive)] bg-[#eef3ff] text-[var(--dm-primary)] font-semibold"
                            : "border-[var(--dm-border)] bg-white text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                        }`}
                      >
                        {ent.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <details className="rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs min-w-0 max-w-full">
                  <summary className="px-3 py-2 font-bold text-[var(--dm-primary)] cursor-pointer select-none">
                    Filtrar entidades o territorios (
                    {selectedEntityKeys.length === 0
                      ? `todas las ${availableEntities.length}`
                      : `${selectedEntityKeys.length} de ${availableEntities.length} seleccionadas`}
                    )
                  </summary>
                  <div className="p-3 border-t border-[var(--dm-border-subtle)] bg-white space-y-2.5 min-w-0 max-w-full">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <input
                        type="search"
                        aria-label="Filtrar lista de entidades"
                        value={entityFilterQuery}
                        onChange={(e) => setEntityFilterQuery(e.target.value)}
                        placeholder="Buscar departamento, municipio o institución..."
                        className="w-full sm:w-auto sm:max-w-[260px] max-w-full min-w-0 truncate px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => commitUrlPatch({ entities: "" })}
                        className="min-h-[30px] px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] font-bold text-[var(--dm-primary)] cursor-pointer"
                      >
                        Mostrar todas ({availableEntities.length})
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5 max-h-[180px] overflow-y-auto pr-1">
                      {visibleEntityOptions.slice(0, 120).map((ent) => {
                        const isChecked =
                          selectedEntityKeys.length === 0 ||
                          selectedEntityKeys.includes(ent.key);
                        return (
                          <label
                            key={ent.key}
                            className="flex items-center gap-1.5 px-2 py-1 rounded-[2px] hover:bg-[var(--dm-surface-low)] cursor-pointer min-w-0"
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleEntitySelection(ent.key)}
                              className="accent-[var(--dm-interactive)] shrink-0"
                            />
                            <span className="truncate text-[var(--dm-text)]">
                              {ent.label}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </details>
              )}
            </div>
          )}

          {/* Full-Resolution Pure-SVG Chart Canvas */}
          <ChartCanvas
            payload={payload}
            preview={preview}
            title={cleanTitle}
            filteredRows={filteredDisambiguatedRows}
            timeSliceDomain={timeSliceSet?.slice ?? []}
            activeMetric={activeMetric}
            mode={localMode}
            onSwitchToMap={
              effectiveMapLevel ? () => selectTab("mapa") : undefined
            }
          />
        </div>
      </div>

      {/* Panel 1: Mapa */}
      <div
        ref={(el) => {
          panelRefs.current.mapa = el;
          if (el) {
            if (localTab === "mapa") el.removeAttribute("hidden");
            else el.setAttribute("hidden", "until-found");
          }
        }}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-mapa`}
        className="m-0 p-0 border-0"
      >
        <div className="p-4 sm:p-6 min-w-0 max-w-full">
          <BoliviaChoroplethMap
            payload={payload}
            mapLevel={effectiveMapLevel}
            title={cleanTitle}
            departamentosGeo={departamentosGeo}
            municipiosGeo={municipiosGeo}
            timeDomain={timeDomain}
            selectedPeriod={clampedTime.mapPeriod}
            onSelectPeriod={handleMapPeriodSelect}
            activeMetric={activeMetric}
            onSelectMetric={setSelectedMetric}
            onSelectTab={selectTab}
          />
        </div>
      </div>

      {/* Panel 2: Tabla */}
      <div
        ref={(el) => {
          panelRefs.current.tabla = el;
          if (el) {
            if (localTab === "tabla") el.removeAttribute("hidden");
            else el.setAttribute("hidden", "until-found");
          }
        }}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-tabla`}
        className="m-0 p-0 border-0"
      >
        <div className="p-4 sm:p-6 min-w-0 max-w-full">
          <SortableDataTable
            payload={payload}
            title={cleanTitle}
            bundleTitle={cleanBundleTitle}
            filteredRows={filteredDisambiguatedRows}
            activeMetric={activeMetric}
            mode={localMode}
          />
        </div>
      </div>

      {/* Panel 3: Fuentes (`hiddenPanels.nth(2)` when `Gráfico` is active — MUST be pre-rendered with > 10 chars!) */}
      <div
        ref={(el) => {
          panelRefs.current.fuentes = el;
          if (el) {
            if (localTab === "fuentes") el.removeAttribute("hidden");
            else el.setAttribute("hidden", "until-found");
          }
        }}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-fuentes`}
        className="m-0 p-0 border-0"
      >
        <div className="p-4 sm:p-6 space-y-4 min-w-0 max-w-full">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-[3px] border border-[var(--dm-border)] bg-[#fbfaf6] space-y-2.5 min-w-0">
              <div className="editorial-kicker">Procedencia institucional</div>
              <dl className="space-y-2 m-0">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-[11px] font-bold text-[var(--dm-text-muted)]">
                    Institución productora
                  </dt>
                  <dd className="m-0 font-semibold text-[var(--dm-primary)]">
                    {producersList.join(" · ")}
                  </dd>
                </div>

                <div className="flex flex-col gap-0.5">
                  <dt className="text-[11px] font-bold text-[var(--dm-text-muted)]">
                    Paquete de datos padre
                  </dt>
                  <dd className="m-0">
                    <Link
                      to={buildBundlePath(bundle.bundle_slug)}
                      className="font-bold text-[var(--dm-interactive)] hover:underline"
                    >
                      {cleanBundleTitle} →
                    </Link>
                  </dd>
                </div>

                {federatedSourceBundles.length > 0 && (
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-[11px] font-bold text-[var(--dm-text-muted)]">
                      Paquetes federados asociados
                    </dt>
                    <dd className="m-0 flex flex-wrap items-center gap-2">
                      {federatedSourceBundles.map((fb) =>
                        fb.exists ? (
                          <Link
                            key={fb.slug}
                            to={buildBundlePath(fb.slug)}
                            className="font-semibold text-[var(--dm-interactive)] hover:underline"
                          >
                            {fb.title} →
                          </Link>
                        ) : (
                          <span key={fb.slug} className="font-semibold text-[var(--dm-primary)]">
                            {fb.title}
                          </span>
                        )
                      )}
                    </dd>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <dt className="text-[11px] font-bold text-[var(--dm-text-muted)]">
                      Periodicidad
                    </dt>
                    <dd className="m-0 font-semibold text-[var(--dm-primary)]">
                      {periodicityLabel}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold text-[var(--dm-text-muted)]">
                      Cobertura temporal
                    </dt>
                    <dd className="m-0 font-semibold text-[var(--dm-primary)] tabular-nums">
                      {temporalCoverageLabel}
                    </dd>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <dt className="text-[11px] font-bold text-[var(--dm-text-muted)]">
                      Cobertura territorial
                    </dt>
                    <dd className="m-0 font-semibold text-[var(--dm-primary)]">
                      {territorialCoverageLabel}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold text-[var(--dm-text-muted)]">
                      Licencia y verificación
                    </dt>
                    <dd className="m-0 font-semibold text-[var(--dm-primary)]">
                      {scrubLayer1TextEs(bundle.license || "CC-BY-4.0")} ·{" "}
                      {trustBadge.label}
                    </dd>
                  </div>
                </div>
              </dl>
            </div>

            <div className="p-4 rounded-[3px] border border-[var(--dm-border)] bg-white space-y-2.5 min-w-0">
              <div className="editorial-kicker">Notas metodológicas y fuentes primarias</div>
              <p className="text-xs text-[var(--dm-text-muted)] leading-relaxed m-0">
                {scrubLayer1TextEs(payload?.methodology_notes || node.summary) ||
                  `Serie precalculada a partir de registros públicos abiertos del paquete ${cleanBundleTitle}, validada para consulta ciudadana inmediata.`}
              </p>

              {payload?.sources_summary && payload.sources_summary.length > 0 && (
                <ul className="space-y-2 pt-2 border-t border-[var(--dm-border-subtle)] list-none pl-0 m-0">
                  {payload.sources_summary.map((src, idx) => (
                    <li
                      key={`${src.producer}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <strong className="text-[var(--dm-primary)]">
                          {scrubLayer1TextEs(src.producer)}
                        </strong>
                        {src.title && (
                          <span className="text-[var(--dm-text-muted)]">
                            {" "}
                            · {scrubLayer1TextEs(src.title)}
                          </span>
                        )}
                        {src.periodicity && (
                          <span className="text-[var(--dm-text-subtle)]">
                            {" "}
                            ({describePeriodicityEs(src.periodicity)})
                          </span>
                        )}
                      </div>
                      {src.url && (
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-bold text-[var(--dm-interactive)] hover:underline shrink-0"
                        >
                          <span>Fuente oficial</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Panel 4: Descargar */}
      <div
        ref={(el) => {
          panelRefs.current.descargar = el;
          if (el) {
            if (localTab === "descargar") el.removeAttribute("hidden");
            else el.setAttribute("hidden", "until-found");
          }
        }}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-descargar`}
        className="m-0 p-0 border-0"
      >
        <div className="p-4 sm:p-6 min-w-0 max-w-full">
          <ChartExportMenu
            node={node}
            bundle={bundle}
            payload={payload}
            preview={preview}
            filteredRawRows={filteredRawRows}
            canonicalPath={buildCanonicalNodePath(node)}
            catalogUrl={catalog.config.catalog_url}
            doiUrl={catalog.config.doi_url}
            commitSha={bundle.commit_sha || bundle.git_main_sha}
            sha256={catalog.manifest.tables?.catalog_nodes?.sha256}
            authors={producersList}
            producersLabel={producersLabel}
            activeTab={localTab}
            mode={localMode}
            activeMetric={activeMetric}
            startTime={clampedTime.startTime}
            endTime={clampedTime.endTime}
            mapPeriod={clampedTime.mapPeriod}
            selectedEntities={selectedEntityKeys}
            geoFeatures={activeGeoFeatures}
            geoLevel={effectiveMapLevel}
          />
        </div>
      </div>

      {/* Institutional Card Attribution Footer */}
      <div className="px-4 sm:px-6 py-2.5 bg-[var(--dm-surface-low)] border-t border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--dm-text-muted)] tabular-nums">
        <span>
          Fuente oficial verificada:{" "}
          <strong className="text-[var(--dm-primary)]">{producersLabel}</strong> · Paquete{" "}
          <Link
            to={buildBundlePath(bundle.bundle_slug)}
            className="font-semibold text-[var(--dm-interactive)] hover:underline"
          >
            {cleanBundleTitle}
          </Link>
        </span>
        <span>
          {payload
            ? `${filteredDisambiguatedRows.length} de ${payload.rows.length} registros · `
            : ""}
          Datos públicos abiertos · Licencia{" "}
          {scrubLayer1TextEs(bundle.license || "CC-BY-4.0")}
        </span>
      </div>
    </article>
  );
}
