import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Database,
  Filter,
  GitBranch,
  GitMerge,
  List,
  MapPin,
  RotateCcw,
  Search,
  UserCheck,
  X,
} from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { loadCatalogEdges, loadJoinGraph } from "../lib/catalogClient";
import {
  getClassificationMatchingNodeKeys,
  getConceptSituation,
  getJoinPairsForConcept,
  listEntityClassifications,
  searchConceptsInClassification,
  shortClassificationLabel,
} from "../lib/entityCoverage";
import {
  describeLifecycleEs,
  describePeriodicityEs,
  type CatalogSearchEngine,
} from "../lib/searchEngine";
import type { CatalogEdgeRow, CatalogNodeRow, JoinGraph } from "../types/catalog";
import { describeEntityTypeEs } from "../lib/dataspaceLabels";
import { GovernanceBadges } from "../components/GovernanceBadges";
import { PreprocessedPaperChart } from "../components/PreprocessedPaperChart";

const KnowledgeGraphView = lazy(() => import("../components/KnowledgeGraphView"));

interface Props {
  catalog: CoreCatalogData;
  searchEngine: CatalogSearchEngine;
}

const VALIDATION_LABELS: Record<string, string> = {
  clean: "Sin advertencias ODKN",
  warnings: "Con advertencias",
};

const FRESHNESS_LABELS: Record<string, string> = {
  current: "Vigente",
  stale: "Desactualizado",
};

const DRIFT_LABELS: Record<string, string> = {
  ok: "Perfilado sin drift",
  unknown: "Sin perfil local (remoto)",
  drift: "Drift o error detectado",
};

const ROLE_LABELS: Record<string, string> = {
  publisher: "Publicador",
  curator: "Curador",
  contributor: "Contribuidor",
  custodian: "Custodio",
};

const STATUS_LABELS: Record<string, string> = {
  active: "Activo (ODKN)",
  draft: "Borrador",
  deprecated: "Deprecado",
  archived: "Archivado",
};

export function ExplorePage({ catalog, searchEngine }: Props) {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const viewMode = params.get("mode") === "grafo" ? "grafo" : "lista";
  const entityType = params.get("type") || "";
  const bundleSlug = params.get("bundle") || "";
  const tag = params.get("tag") || "";
  const author = params.get("author") || "";
  const role = params.get("role") || "";
  const lifecycle = params.get("lifecycle") || "";
  const periodicity = params.get("periodicity") || "";
  const status = params.get("status") || "";
  const yearFromRaw = params.get("from") || "";
  const yearToRaw = params.get("to") || "";
  const yearFrom = /^\d{4}$/.test(yearFromRaw) ? Number(yearFromRaw) : undefined;
  const yearTo = /^\d{4}$/.test(yearToRaw) ? Number(yearToRaw) : undefined;
  const accessTier = params.get("tier") || "";
  const accessRights = params.get("rights") || "";
  const tlp = params.get("tlp") || "";
  const validationStatus = params.get("validation") || "";
  const freshness = params.get("freshness") || "";
  const driftBucket = params.get("drift") || "";
  const trustTier = params.get("trust") || "";

  // Declared completeness flags
  const hasContract = params.get("contract") === "1";
  const hasTemporal = params.get("temporal") === "1";
  const hasBbox = params.get("bbox") === "1";
  const hasDeclaredAttributions = params.get("attributed") === "1";
  const hasClassification = params.get("classified") === "1";
  const directL0 = params.get("direct") === "1";

  // Observed completeness & governance flags
  const hasObservedProfile = params.get("profiled") === "1";
  const hasPreview = params.get("preview") === "1";
  const cryptoVerified = params.get("signed") === "1";
  const allowLlm = params.get("llm") === "1";
  const hasOdrl = params.get("odrl") === "1";

  // Entity / Shared Concept coverage filter (URL-synced)
  const classificationKey = params.get("classification") || "";
  const conceptCode = params.get("concept") || "";

  const [authorSearch, setAuthorSearch] = useState("");
  const [entitySearch, setEntitySearch] = useState("");
  const [edges, setEdges] = useState<CatalogEdgeRow[]>([]);
  const [joinGraph, setJoinGraph] = useState<JoinGraph | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadJoinGraph(catalog.manifest)
      .then((jg) => {
        if (!cancelled) setJoinGraph(jg);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [catalog.manifest]);

  useEffect(() => {
    if (viewMode !== "grafo" || edges.length > 0) return;
    let cancelled = false;
    loadCatalogEdges(catalog.manifest)
      .then((loaded) => {
        if (!cancelled) setEdges(loaded);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [catalog.manifest, edges.length, viewMode]);

  const setParam = (key: string, val: string) => {
    const next = new URLSearchParams(params);
    if (val) next.set(key, val);
    else next.delete(key);
    if (key === "classification") {
      next.delete("concept");
    }
    setParams(next, { replace: true });
  };

  const setEntitySelection = (clsKey: string, code: string) => {
    const next = new URLSearchParams(params);
    if (clsKey) next.set("classification", clsKey);
    else next.delete("classification");
    if (clsKey && code) next.set("concept", code);
    else next.delete("concept");
    setParams(next, { replace: true });
  };

  const toggleFlag = (key: string, current: boolean) => {
    setParam(key, current ? "" : "1");
  };

  const resetFilters = () => {
    const next = new URLSearchParams();
    if (viewMode === "grafo") next.set("mode", "grafo");
    setEntitySearch("");
    setParams(next, { replace: true });
  };

  const entityClassifications = useMemo(
    () => listEntityClassifications(joinGraph),
    [joinGraph]
  );

  const conceptSituation = useMemo(
    () =>
      classificationKey && conceptCode
        ? getConceptSituation(joinGraph, classificationKey, conceptCode)
        : null,
    [classificationKey, conceptCode, joinGraph]
  );

  const entityCandidates = useMemo(() => {
    if (!classificationKey) return [];
    const base = searchConceptsInClassification(joinGraph, classificationKey, entitySearch, 40);
    if (
      conceptSituation &&
      !entitySearch.trim() &&
      !base.some((c) => c.code === conceptSituation.concept.code)
    ) {
      return [conceptSituation.concept, ...base];
    }
    return base;
  }, [classificationKey, conceptSituation, entitySearch, joinGraph]);

  const conceptJoinPairs = useMemo(
    () =>
      conceptSituation
        ? getJoinPairsForConcept(
            joinGraph,
            conceptSituation.classificationKey,
            conceptSituation.concept.code
          )
        : [],
    [conceptSituation, joinGraph]
  );

  const allowedNodeKeys = useMemo(() => {
    if (!classificationKey || !joinGraph) return undefined;
    const keys = getClassificationMatchingNodeKeys(
      joinGraph,
      classificationKey,
      conceptCode || undefined
    );
    return keys;
  }, [classificationKey, conceptCode, joinGraph]);

  const { hits, facets, total } = useMemo(
    () =>
      searchEngine.search(q, {
        entityType: entityType || undefined,
        bundleSlug: bundleSlug || undefined,
        tag: tag || undefined,
        author: author || undefined,
        role: role || undefined,
        lifecycle: lifecycle || undefined,
        periodicity: periodicity || undefined,
        status: status || undefined,
        yearFrom,
        yearTo,
        accessTier: accessTier || undefined,
        accessRights: accessRights || undefined,
        tlp: tlp || undefined,
        validationStatus: validationStatus || undefined,
        freshness: freshness || undefined,
        driftBucket: driftBucket || undefined,
        trustTier: trustTier || undefined,
        hasContract: hasContract || undefined,
        hasTemporal: hasTemporal || undefined,
        hasBbox: hasBbox || undefined,
        hasDeclaredAttributions: hasDeclaredAttributions || undefined,
        hasClassification: hasClassification || undefined,
        directL0: directL0 || undefined,
        hasObservedProfile: hasObservedProfile || undefined,
        hasPreview: hasPreview || undefined,
        cryptoVerified: cryptoVerified || undefined,
        allowLlm: allowLlm || undefined,
        hasOdrl: hasOdrl || undefined,
        allowedNodeKeys,
      }),
    [
      searchEngine,
      q,
      entityType,
      bundleSlug,
      tag,
      author,
      role,
      lifecycle,
      periodicity,
      status,
      yearFrom,
      yearTo,
      accessTier,
      accessRights,
      tlp,
      validationStatus,
      freshness,
      driftBucket,
      trustTier,
      hasContract,
      hasTemporal,
      hasBbox,
      hasDeclaredAttributions,
      hasClassification,
      directL0,
      hasObservedProfile,
      hasPreview,
      cryptoVerified,
      allowLlm,
      hasOdrl,
      allowedNodeKeys,
    ]
  );

  // Scope Knowledge Graph nodes strictly to the current Buscador filtered hits
  const graphNodes: CatalogNodeRow[] = useMemo(() => {
    const map = new Map<string, CatalogNodeRow>();
    const matchedBundles = new Set<string>();
    for (const h of hits) {
      if (h.node) {
        map.set(h.node.node_key, h.node);
      } else if (h.bundle) {
        matchedBundles.add(h.bundle.bundle_slug);
      }
    }
    if (map.size === 0 && matchedBundles.size > 0) {
      for (const n of catalog.nodes) {
        if (matchedBundles.has(n.bundle_slug)) {
          map.set(n.node_key, n);
        }
      }
    }
    return Array.from(map.values());
  }, [catalog.nodes, hits]);

  const activeChips: Array<{ key: string; label: string }> = [
    classificationKey
      ? {
          key: "classification",
          label: `Clasificación: ${shortClassificationLabel(
            classificationKey,
            joinGraph?.classifications?.[classificationKey]?.title
          )}`,
        }
      : null,
    conceptCode
      ? {
          key: "concept",
          label: `Entidad: ${conceptSituation?.concept.label || conceptCode}`,
        }
      : null,
    entityType ? { key: "type", label: `Tipo: ${describeEntityTypeEs(entityType)}` } : null,
    bundleSlug ? { key: "bundle", label: `Fuente: ${bundleSlug}` } : null,
    tag ? { key: "tag", label: `Tema: ${tag}` } : null,
    author ? { key: "author", label: `Autoría: ${author}` } : null,
    role ? { key: "role", label: `Rol: ${ROLE_LABELS[role] || role}` } : null,
    lifecycle ? { key: "lifecycle", label: `Vigencia: ${describeLifecycleEs(lifecycle)}` } : null,
    periodicity
      ? { key: "periodicity", label: `Periodicidad: ${describePeriodicityEs(periodicity)}` }
      : null,
    status ? { key: "status", label: `Estado: ${STATUS_LABELS[status] || status}` } : null,
    yearFrom !== undefined ? { key: "from", label: `Desde ${yearFrom}` } : null,
    yearTo !== undefined ? { key: "to", label: `Hasta ${yearTo}` } : null,
    driftBucket ? { key: "drift", label: DRIFT_LABELS[driftBucket] || driftBucket } : null,
    validationStatus
      ? { key: "validation", label: VALIDATION_LABELS[validationStatus] || validationStatus }
      : null,
    freshness ? { key: "freshness", label: FRESHNESS_LABELS[freshness] || freshness } : null,
    trustTier ? { key: "trust", label: `Confianza: ${trustTier}` } : null,
    accessTier ? { key: "tier", label: `Dataspace: ${accessTier}` } : null,
    accessRights ? { key: "rights", label: `Derechos: ${accessRights}` } : null,
    tlp ? { key: "tlp", label: tlp } : null,
    hasContract ? { key: "contract", label: "Con contrato" } : null,
    hasTemporal ? { key: "temporal", label: "Cobertura temporal" } : null,
    hasBbox ? { key: "bbox", label: "Cobertura geográfica" } : null,
    hasDeclaredAttributions ? { key: "attributed", label: "Autoría declarada" } : null,
    hasClassification ? { key: "classified", label: "Con clasificación semántica" } : null,
    directL0 ? { key: "direct", label: "Descarga directa L0" } : null,
    hasObservedProfile ? { key: "profiled", label: "Perfil observado" } : null,
    hasPreview ? { key: "preview", label: "Vista previa tabular" } : null,
    cryptoVerified ? { key: "signed", label: "Firma verificada" } : null,
    allowLlm ? { key: "llm", label: "Apto IA/LLM" } : null,
    hasOdrl ? { key: "odrl", label: "Política ODRL" } : null,
  ].filter((x): x is { key: string; label: string } => x !== null);

  const hasFilters = Boolean(q || activeChips.length > 0);

  const filteredAuthorEntries = useMemo(() => {
    const needle = authorSearch.trim().toLowerCase();
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(facets.authors)) {
      if (!needle || k.toLowerCase().includes(needle)) out[k] = v;
    }
    return out;
  }, [authorSearch, facets.authors]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-3 border-b border-[var(--dm-border)]">
        <div>
          <div className="owid-kicker">Catálogo semántico y validaciones de calidad</div>
          <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)] mt-0.5">
            Buscador
          </h1>
          <p className="text-sm text-[var(--dm-text-muted)] mt-1">
            Filtra conceptos, fuentes y vistas por autoría, completitud declarada y perfilado observado.{" "}
            <Link to="/fuentes" className="text-[var(--dm-interactive)] hover:underline font-medium">
              Ver directorio de Fuentes
            </Link>{" "}
            ·{" "}
            <Link to="/variables" className="text-[var(--dm-interactive)] hover:underline font-medium">
              Diccionario de Variables
            </Link>
          </p>
        </div>

        {/* Lista | Grafo Toggle */}
        <div className="inline-flex rounded-[3px] border border-[var(--dm-border)] bg-white p-0.5 text-xs font-bold shrink-0">
          <button
            type="button"
            onClick={() => setParam("mode", "")}
            className={`px-3 py-1.5 rounded-[2px] inline-flex items-center gap-1.5 transition-colors ${
              viewMode === "lista"
                ? "bg-[var(--dm-primary)] text-white"
                : "text-[var(--dm-text-muted)] hover:bg-[var(--dm-surface-low)] hover:text-[var(--dm-primary)]"
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Lista
          </button>
          <button
            type="button"
            onClick={() => setParam("mode", "grafo")}
            className={`px-3 py-1.5 rounded-[2px] inline-flex items-center gap-1.5 transition-colors ${
              viewMode === "grafo"
                ? "bg-[var(--dm-interactive)] text-white"
                : "text-[var(--dm-text-muted)] hover:bg-[var(--dm-surface-low)] hover:text-[var(--dm-primary)]"
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Grafo ({graphNodes.length})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        {/* 5 Collapsible Filter Accordions */}
        <aside className="lg:col-span-1 owid-paper-sheet p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--dm-border-subtle)]">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--dm-primary)] flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-[var(--dm-accent)]" />
              Filtros
            </h2>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Limpiar
              </button>
            )}
          </div>

          {entityClassifications.length > 0 && (
            <AccordionSection title="Entidad / Concepto compartido" defaultOpen>
              <p className="text-[11px] text-[var(--dm-text-muted)] leading-snug">
                Filtra datasets y vistas que contienen un municipio, departamento, moneda o entidad
                específica.
              </p>
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-text-subtle)] block">
                  Clasificación
                </label>
                <select
                  value={classificationKey}
                  onChange={(e) => {
                    setEntitySearch("");
                    setEntitySelection(e.target.value, "");
                  }}
                  aria-label="Filtrar por clasificación de entidad"
                  className="w-full px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs focus:outline-none focus:border-[var(--dm-interactive)]"
                >
                  <option value="">Todas las clasificaciones</option>
                  {entityClassifications.map((cls) => (
                    <option key={cls.key} value={cls.key}>
                      {cls.shortLabel} ({cls.datasetCount} datasets · {cls.conceptCount})
                    </option>
                  ))}
                </select>
              </div>

              {classificationKey && (
                <div className="space-y-2 pt-1">
                  <div className="relative">
                    <MapPin className="w-3.5 h-3.5 text-[var(--dm-text-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={entitySearch}
                      onChange={(e) => setEntitySearch(e.target.value)}
                      placeholder={`Buscar en ${shortClassificationLabel(
                        classificationKey,
                        joinGraph?.classifications?.[classificationKey]?.title
                      ).toLowerCase()} o código...`}
                      aria-label="Buscar entidad o concepto compartido"
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs focus:outline-none focus:border-[var(--dm-interactive)]"
                    />
                  </div>
                  <div className="max-h-52 overflow-y-auto space-y-0.5 pr-0.5">
                    {entityCandidates.length === 0 ? (
                      <div className="text-[11px] text-[var(--dm-text-muted)] px-2 py-1.5">
                        Sin coincidencias para &ldquo;{entitySearch}&rdquo;.
                      </div>
                    ) : (
                      entityCandidates.map((c) => {
                        const active =
                          conceptSituation?.concept.code === c.code || conceptCode === c.code;
                        const totalDs = c.coverage?.total_datasets ?? c.present_in?.length ?? 0;
                        const obsDs = c.coverage?.observed_datasets ?? 0;
                        return (
                          <button
                            key={c.code}
                            type="button"
                            onClick={() =>
                              setEntitySelection(classificationKey, active ? "" : c.code)
                            }
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-[2px] text-xs text-left transition-colors cursor-pointer ${
                              active
                                ? "bg-[var(--dm-interactive)] text-white font-bold"
                                : "text-[var(--dm-text)] hover:bg-[var(--dm-surface-low)]"
                            }`}
                          >
                            <span className="truncate min-w-0">
                              {c.canonical_name}{" "}
                              <span
                                className={`font-mono text-[10px] ${
                                  active ? "text-[#cddcff]" : "text-[var(--dm-text-subtle)]"
                                }`}
                              >
                                {c.code}
                              </span>
                            </span>
                            {totalDs > 0 && (
                              <span
                                className={`text-[10.5px] shrink-0 tabular-nums ${
                                  active
                                    ? "text-[#cddcff]"
                                    : obsDs > 0
                                      ? "text-emerald-700 font-semibold"
                                      : "text-[var(--dm-text-subtle)]"
                                }`}
                                title={
                                  obsDs > 0
                                    ? `${obsDs} observado(s) de ${totalDs} dataset(s)`
                                    : `${totalDs} dataset(s) declarados`
                                }
                              >
                                {totalDs}
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </AccordionSection>
          )}

          <AccordionSection title="Tipo y Fuente" defaultOpen>
            <FacetGroup
              title="Tipo de recurso"
              entries={facets.entity_type}
              selected={entityType}
              formatLabel={describeEntityTypeEs}
              onSelect={(v) => setParam("type", v)}
            />
            <FacetGroup
              title="Fuente / Colección"
              entries={facets.bundle_slug}
              selected={bundleSlug}
              maxItems={10}
              onSelect={(v) => setParam("bundle", v)}
            />
          </AccordionSection>

          <AccordionSection title="Autoría y Rol" defaultOpen>
            <div className="relative">
              <UserCheck className="w-3.5 h-3.5 text-[var(--dm-text-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={authorSearch}
                onChange={(e) => setAuthorSearch(e.target.value)}
                placeholder="Buscar institución o autor..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs focus:outline-none focus:border-[var(--dm-interactive)]"
              />
            </div>
            <FacetGroup
              title="Autor / Institución"
              entries={filteredAuthorEntries}
              selected={author}
              maxItems={10}
              onSelect={(v) => setParam("author", v)}
            />
            <FacetGroup
              title="Rol"
              entries={facets.roles}
              selected={role}
              formatLabel={(k) => ROLE_LABELS[k] || k}
              onSelect={(v) => setParam("role", v)}
            />
          </AccordionSection>

          <AccordionSection title="Temporalidad y Vigencia" defaultOpen>
            <FacetGroup
              title="Estado de serie / Vigencia"
              entries={facets.lifecycle_state}
              selected={lifecycle}
              formatLabel={describeLifecycleEs}
              onSelect={(v) => setParam("lifecycle", v)}
            />
            <FacetGroup
              title="Periodicidad de actualización"
              entries={facets.periodicity}
              selected={periodicity}
              formatLabel={describePeriodicityEs}
              onSelect={(v) => setParam("periodicity", v)}
            />
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-text-subtle)] flex items-center gap-1">
                <Calendar className="w-3 h-3" />
                Rango de años
                {facets.year_bounds.min && facets.year_bounds.max && (
                  <span className="font-mono font-normal lowercase">
                    ({facets.year_bounds.min}–{facets.year_bounds.max})
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min={1900}
                  max={2100}
                  value={yearFromRaw}
                  onChange={(e) => setParam("from", e.target.value)}
                  placeholder={facets.year_bounds.min ? String(facets.year_bounds.min) : "Desde"}
                  aria-label="Año desde"
                  className="w-full px-2 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs font-mono focus:outline-none focus:border-[var(--dm-interactive)]"
                />
                <input
                  type="number"
                  min={1900}
                  max={2100}
                  value={yearToRaw}
                  onChange={(e) => setParam("to", e.target.value)}
                  placeholder={facets.year_bounds.max ? String(facets.year_bounds.max) : "Hasta"}
                  aria-label="Año hasta"
                  className="w-full px-2 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs font-mono focus:outline-none focus:border-[var(--dm-interactive)]"
                />
              </div>
            </div>
            {Object.keys(facets.status).length > 1 && (
              <FacetGroup
                title="Estado de ciclo de vida (ODKN)"
                entries={facets.status}
                selected={status}
                formatLabel={(k) => STATUS_LABELS[k] || k}
                onSelect={(v) => setParam("status", v)}
              />
            )}
          </AccordionSection>

          <AccordionSection title="Completitud Declarada">
            <p className="text-[11px] text-[var(--dm-text-muted)] leading-snug">
              Metadatos y contratos declarados en el descriptor ODKN del recurso.
            </p>
            <div className="space-y-1">
              <QualityToggle
                label="Con contrato / esquema"
                count={facets.declared_counts.hasContract}
                checked={hasContract}
                onChange={() => toggleFlag("contract", hasContract)}
              />
              <QualityToggle
                label="Descarga directa L0 (CSV/Parquet)"
                count={facets.declared_counts.directL0}
                checked={directL0}
                onChange={() => toggleFlag("direct", directL0)}
              />
              <QualityToggle
                label="Con cobertura temporal"
                count={facets.declared_counts.hasTemporal}
                checked={hasTemporal}
                onChange={() => toggleFlag("temporal", hasTemporal)}
              />
              <QualityToggle
                label="Con cobertura geográfica (bbox)"
                count={facets.declared_counts.hasBbox}
                checked={hasBbox}
                onChange={() => toggleFlag("bbox", hasBbox)}
              />
              <QualityToggle
                label="Con clasificación semántica"
                count={facets.declared_counts.hasClassification}
                checked={hasClassification}
                onChange={() => toggleFlag("classified", hasClassification)}
              />
              <QualityToggle
                label="Con autoría declarada"
                count={facets.declared_counts.hasDeclaredAttributions}
                checked={hasDeclaredAttributions}
                onChange={() => toggleFlag("attributed", hasDeclaredAttributions)}
              />
            </div>
          </AccordionSection>

          <AccordionSection title="Completitud Observada y Gobernanza">
            <p className="text-[11px] text-[var(--dm-text-muted)] leading-snug">
              Evidencia verificada por <code>odkn profile</code>, validación pre-flight y firmas DSSE.
            </p>
            <FacetGroup
              title="Perfilado y drift (odkn profile)"
              entries={facets.drift_bucket}
              selected={driftBucket}
              formatLabel={(k) => DRIFT_LABELS[k] || k}
              onSelect={(v) => setParam("drift", v)}
            />
            <FacetGroup
              title="Validación ODKN"
              entries={facets.validation_status}
              selected={validationStatus}
              formatLabel={(k) => VALIDATION_LABELS[k] || k}
              onSelect={(v) => setParam("validation", v)}
            />
            {Object.keys(facets.freshness).length > 1 && (
              <FacetGroup
                title="Actualización / Pulso (is_stale)"
                entries={facets.freshness}
                selected={freshness}
                formatLabel={(k) => FRESHNESS_LABELS[k] || k}
                onSelect={(v) => setParam("freshness", v)}
              />
            )}
            <div className="space-y-1">
              <QualityToggle
                label="Con perfil observado (.odkn/drift)"
                count={facets.observed_counts.hasObservedProfile}
                checked={hasObservedProfile}
                onChange={() => toggleFlag("profiled", hasObservedProfile)}
              />
              <QualityToggle
                label="Con vista previa tabular"
                count={facets.observed_counts.hasPreview}
                checked={hasPreview}
                onChange={() => toggleFlag("preview", hasPreview)}
              />
              <QualityToggle
                label="Firma criptográfica verificada"
                count={facets.observed_counts.cryptoVerified}
                checked={cryptoVerified}
                onChange={() => toggleFlag("signed", cryptoVerified)}
              />
              <QualityToggle
                label="Apto para IA / LLM"
                count={facets.observed_counts.allowLlm}
                checked={allowLlm}
                onChange={() => toggleFlag("llm", allowLlm)}
              />
              <QualityToggle
                label="Con política ODRL"
                count={facets.observed_counts.hasOdrl}
                checked={hasOdrl}
                onChange={() => toggleFlag("odrl", hasOdrl)}
              />
            </div>
            <FacetGroup
              title="Nivel Dataspace"
              entries={facets.access_tier_hint}
              selected={accessTier}
              onSelect={(v) => setParam("tier", v)}
            />
            <FacetGroup
              title="Derechos de acceso"
              entries={facets.access_rights}
              selected={accessRights}
              onSelect={(v) => setParam("rights", v)}
            />
            <FacetGroup
              title="Visibilidad TLP"
              entries={facets.effective_tlp}
              selected={tlp}
              onSelect={(v) => setParam("tlp", v)}
            />
          </AccordionSection>
        </aside>

        <div className="lg:col-span-3 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--dm-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="main-search-input"
              type="search"
              value={q}
              onChange={(e) => setParam("q", e.target.value)}
              placeholder="Buscar por título, autor, institución, etiqueta o fuente..."
              className="w-full pl-10 pr-4 py-2.5 rounded-[3px] border border-[#bfbba9] bg-white text-sm focus:outline-none focus:border-[var(--dm-interactive)] focus:ring-2 focus:ring-[#004ac6]/15"
            />
          </div>

          {/* Active filter chips bar */}
          {activeChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setParam(chip.key, "")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] bg-[var(--dm-interactive-soft)] border border-[#bfd1f7] text-[var(--dm-interactive)] text-xs font-bold hover:bg-[#dfe9ff]"
                >
                  {chip.label}
                  <X className="w-3 h-3" />
                </button>
              ))}
            </div>
          )}

          {/* Compact Entity / Municipality Situation Banner */}
          {conceptSituation && (
            <section className="owid-grapher-frame p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="owid-kicker flex items-center gap-1.5">
                    <MapPin className="w-3 h-3" />
                    Situación de entidad · {conceptSituation.classificationShortLabel}
                  </div>
                  <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)] leading-snug">
                    Situación de {conceptSituation.concept.label}{" "}
                    <span className="font-mono text-xs font-normal text-[var(--dm-text-subtle)]">
                      ({conceptSituation.concept.code})
                    </span>
                  </h2>
                  <p className="text-xs text-[var(--dm-text-muted)]">
                    Presente en{" "}
                    <strong className="text-[var(--dm-primary)]">
                      {conceptSituation.counts.totalDatasets} dataset
                      {conceptSituation.counts.totalDatasets === 1 ? "" : "s"}
                    </strong>{" "}
                    ({conceptSituation.counts.observedDatasets} observado
                    {conceptSituation.counts.observedDatasets === 1 ? "" : "s"} ·{" "}
                    {conceptSituation.counts.declaredDatasets} declarado
                    {conceptSituation.counts.declaredDatasets === 1 ? "" : "s"}) y{" "}
                    <strong className="text-[var(--dm-primary)]">
                      {conceptSituation.counts.totalViews} vista
                      {conceptSituation.counts.totalViews === 1 ? "" : "s"}
                    </strong>
                    {conceptSituation.counts.totalObservedRows > 0 && (
                      <>
                        {" "}
                        ·{" "}
                        <span className="tabular-nums font-medium text-emerald-800">
                          {conceptSituation.counts.totalObservedRows.toLocaleString("es-BO")} filas
                          observadas
                        </span>
                      </>
                    )}
                    .
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                  <Link
                    to={`/explorador?classification=${encodeURIComponent(
                      conceptSituation.classificationKey
                    )}&concept=${encodeURIComponent(conceptSituation.concept.code)}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white font-bold transition-colors"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    Abrir en Explorador
                  </Link>
                  <Link
                    to={`/variables?classification=${encodeURIComponent(
                      conceptSituation.classificationKey
                    )}&concept=${encodeURIComponent(conceptSituation.concept.code)}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] font-bold transition-colors"
                  >
                    <Database className="w-3.5 h-3.5 text-[var(--dm-accent)]" />
                    Ver cobertura detallada
                  </Link>
                </div>
              </div>

              {/* 1-click links to cross-dataset views or instant pair joins */}
              {(conceptSituation.views.length > 0 || conceptJoinPairs.length > 0) && (
                <div className="pt-2.5 border-t border-[var(--dm-border-subtle)] flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-text-subtle)] mr-1">
                    Vistas y cruces:
                  </span>
                  {conceptSituation.views.slice(0, 3).map((v) => {
                    const isCross = Boolean(
                      v.is_cross_dataset || (v.source_node_keys?.length ?? 0) > 1
                    );
                    return (
                      <Link
                        key={v.node_key}
                        to={`/explorador?view=${encodeURIComponent(
                          v.node_key
                        )}&on=${encodeURIComponent(
                          conceptSituation.classificationKey
                        )}&concept=${encodeURIComponent(conceptSituation.concept.code)}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] font-medium transition-colors"
                      >
                        {isCross && <GitMerge className="w-3 h-3 text-[var(--dm-accent)]" />}
                        <span className="truncate max-w-[220px]">{v.title}</span>
                        <ArrowRight className="w-3 h-3 text-[var(--dm-interactive)] shrink-0" />
                      </Link>
                    );
                  })}
                  {conceptSituation.views.length === 0 &&
                    conceptJoinPairs.slice(0, 2).map((p) => (
                      <Link
                        key={`${p.source_node_key}-${p.target_node_key}`}
                        to={`/explorador?dataset=${encodeURIComponent(
                          p.source_node_key
                        )}&join=${encodeURIComponent(p.target_node_key)}&on=${encodeURIComponent(
                          conceptSituation.classificationKey
                        )}&concept=${encodeURIComponent(conceptSituation.concept.code)}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] font-medium transition-colors"
                      >
                        <GitMerge className="w-3 h-3 text-[var(--dm-accent)]" />
                        <span>
                          {p.source_node_key.split(":")[0]} × {p.target_node_key.split(":")[0]}
                        </span>
                        <ArrowRight className="w-3 h-3 text-[var(--dm-interactive)] shrink-0" />
                      </Link>
                    ))}
                </div>
              )}
            </section>
          )}

          <div className="text-xs text-[var(--dm-text-muted)] tabular-nums">
            Mostrando <strong className="text-[var(--dm-primary)]">{total}</strong> resultado
            {total === 1 ? "" : "s"}
          </div>

          {viewMode === "grafo" ? (
            <Suspense
              fallback={
                <div className="owid-paper-sheet p-12 text-center text-sm text-[var(--dm-text-muted)]">
                  Cargando grafo de conocimiento interactivo...
                </div>
              }
            >
              <KnowledgeGraphView nodes={graphNodes} edges={edges} />
            </Suspense>
          ) : hits.length === 0 ? (
            <div className="owid-paper-sheet border-dashed p-8 text-center text-sm text-[var(--dm-text-muted)]">
              No se encontraron fuentes ni conceptos con los filtros activos.
            </div>
          ) : (
            <div className="space-y-3">
              {hits.map((hit) => {
                const viewPreview =
                  hit.node && hit.entity_type === "View"
                    ? catalog.viewPreviews?.items?.[hit.node.node_key]
                    : undefined;
                const entityCoverage =
                  hit.node && conceptSituation
                    ? conceptSituation.datasetPresenceByNodeKey.get(hit.node.node_key)
                    : undefined;
                return (
                  <Link
                    key={hit.id}
                    to={hit.route}
                    className="group block owid-paper-sheet overflow-hidden hover:border-[var(--dm-interactive)] transition-colors"
                  >
                    <div className="p-4 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-[2px] text-[11px] font-bold uppercase tracking-wider ${
                              hit.kind === "bundle"
                                ? "bg-[var(--dm-surface-low)] text-[var(--dm-primary)] border border-[var(--dm-border)]"
                                : hit.entity_type === "View"
                                  ? "bg-[var(--dm-interactive)] text-white"
                                  : "bg-[var(--dm-neutral)] text-[var(--dm-secondary)]"
                            }`}
                          >
                            {describeEntityTypeEs(hit.entity_type)}
                          </span>
                          <span className="text-xs font-mono text-[var(--dm-text-subtle)]">
                            {hit.bundle_slug}
                          </span>
                          {hit.lifecycle_state === "live" && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded-[2px] bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                              <Activity className="w-3 h-3" />
                              Serie viva
                              {hit.periodicity ? ` · ${describePeriodicityEs(hit.periodicity).split(" ")[0]}` : ""}
                              {hit.temporal_start_year ? ` (${hit.temporal_start_year}–actual)` : ""}
                            </span>
                          )}
                          {hit.lifecycle_state === "snapshot" && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded-[2px] bg-slate-100 border border-slate-200 text-slate-700 font-semibold">
                              <Calendar className="w-3 h-3" />
                              Corte histórico
                              {hit.temporal_start_year && hit.temporal_end_year
                                ? hit.temporal_end_year !== hit.temporal_start_year
                                  ? ` (${hit.temporal_start_year}–${hit.temporal_end_year})`
                                  : ` (${hit.temporal_start_year})`
                                : hit.temporal_end_year
                                  ? ` (${hit.temporal_end_year})`
                                  : hit.temporal_start_year
                                    ? ` (${hit.temporal_start_year})`
                                    : ""}
                            </span>
                          )}
                          {hit.lifecycle_state === "stale" && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded-[2px] bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                              Desactualizado
                            </span>
                          )}
                          {hit.lifecycle_state === "archived" && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded-[2px] bg-slate-100 border border-slate-300 text-slate-600 font-semibold">
                              Archivado
                            </span>
                          )}
                          {hit.drift_bucket === "ok" && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--dm-success)] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              Perfilado sin drift
                            </span>
                          )}
                          {hit.has_preview && (
                            <span className="text-[10.5px] px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] font-medium">
                              Vista previa
                            </span>
                          )}
                          {entityCoverage && (
                            <span
                              className={`text-[10.5px] px-1.5 py-0.5 rounded-[2px] font-bold tabular-nums border ${
                                entityCoverage.coverage_mode === "observed"
                                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                  : "bg-[#f5f3ec] border-[var(--dm-border)] text-[var(--dm-text-muted)]"
                              }`}
                            >
                              {entityCoverage.coverage_mode === "observed"
                                ? entityCoverage.observed_rows !== null
                                  ? `Observado · ${entityCoverage.observed_rows.toLocaleString("es-BO")} fila${entityCoverage.observed_rows === 1 ? "" : "s"}`
                                  : "Observado"
                                : "Cobertura declarada"}
                            </span>
                          )}
                        </div>

                        {hit.node ? (
                          <GovernanceBadges
                            accessTier={hit.node.access_tier_hint}
                            accessRights={hit.node.access_rights}
                            trustTier={hit.node.trust_tier}
                            cryptoVerified={hit.node.crypto_verified}
                            effectiveTlp={hit.node.effective_tlp}
                          />
                        ) : (
                          <span className="text-xs text-[var(--dm-text-muted)] tabular-nums">
                            {hit.bundle?.concept_count ?? 0} concepto(s) ·{" "}
                            {hit.bundle?.variable_count ?? 0} variable(s)
                          </span>
                        )}
                      </div>

                      <h3 className="font-editorial text-lg font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] leading-snug">
                        {hit.title}
                      </h3>
                      {hit.summary && (
                        <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
                          {hit.summary}
                        </p>
                      )}

                      {hit.attributions.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                          {hit.attributions.slice(0, 3).map((a) => (
                            <span
                              key={`${a.name}-${a.role}`}
                              className="px-2 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] text-[var(--dm-text)]"
                            >
                              <strong>{a.name}</strong>{" "}
                              <span className="text-[var(--dm-text-subtle)]">
                                ({ROLE_LABELS[a.role] || a.role})
                              </span>
                            </span>
                          ))}
                        </div>
                      )}

                      {hit.tags.length > 0 && (
                        <div className="pt-1 flex flex-wrap gap-1">
                          {hit.tags.slice(0, 5).map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-[2px] bg-white border border-[var(--dm-border-subtle)] text-[10.5px] text-[var(--dm-text-muted)]"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Inline pre-processed paper chart preview for View hits (0 KB WASM) */}
                    {hit.entity_type === "View" && (
                      <PreprocessedPaperChart preview={viewPreview} compact />
                    )}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AccordionSection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details open={defaultOpen} className="group border-b border-[var(--dm-border-subtle)] pb-3 last:border-b-0 last:pb-0">
      <summary className="list-none cursor-pointer flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--dm-primary)] py-1 select-none">
        <span>{title}</span>
        <ChevronDown className="w-3.5 h-3.5 text-[var(--dm-text-subtle)] transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-2.5 space-y-3">{children}</div>
    </details>
  );
}

function QualityToggle({
  label,
  count,
  checked,
  onChange,
}: {
  label: string;
  count: number;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-[2px] hover:bg-[var(--dm-surface-low)] cursor-pointer text-xs">
      <span className="inline-flex items-center gap-2 min-w-0">
        <input
          type="checkbox"
          checked={checked}
          onChange={onChange}
          className="rounded-[2px] border-[#bfbba9] accent-[var(--dm-interactive)]"
        />
        <span
          className={`truncate ${
            checked ? "font-bold text-[var(--dm-interactive)]" : "text-[var(--dm-text)]"
          }`}
        >
          {label}
        </span>
      </span>
      <span className="text-[11px] text-[var(--dm-text-subtle)] tabular-nums">{count}</span>
    </label>
  );
}

function FacetGroup({
  title,
  entries,
  selected,
  onSelect,
  formatLabel,
  maxItems = 10,
}: {
  title: string;
  entries: Record<string, number>;
  selected: string;
  onSelect: (val: string) => void;
  formatLabel?: (k: string) => string;
  maxItems?: number;
}) {
  const sorted = Object.entries(entries)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxItems);

  if (sorted.length === 0) return null;

  return (
    <div className="space-y-1">
      <div className="text-[11.5px] font-bold text-[var(--dm-text-muted)]">{title}</div>
      <div className="space-y-0.5">
        {sorted.map(([key, count]) => {
          const active = selected === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect(active ? "" : key)}
              className={`w-full flex items-center justify-between px-2 py-1 rounded-[2px] text-xs text-left transition-colors ${
                active
                  ? "bg-[var(--dm-interactive)] text-white font-bold"
                  : "text-[var(--dm-text)] hover:bg-[var(--dm-surface-low)]"
              }`}
            >
              <span className="truncate">{formatLabel ? formatLabel(key) : key}</span>
              <span
                className={`text-[11px] ml-2 tabular-nums ${
                  active ? "text-[#cddcff]" : "text-[var(--dm-text-subtle)]"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
