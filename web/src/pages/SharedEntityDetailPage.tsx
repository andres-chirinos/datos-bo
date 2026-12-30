import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpDown,
  Building2,
  MapPin,
  Search,
} from "lucide-react";
import {
  loadJoinGraph,
  loadPreviewItem,
  loadSharedEntitiesBootstrap,
  type CoreCatalogData,
} from "../lib/catalogClient";
import {
  buildCrossBundleEntityProfile,
  getConceptSituation,
  shortClassificationLabel,
  sortEntityCoverageMatrix,
  type EntityMatrixSortColumn,
  type EntityMatrixSortDirection,
} from "../lib/entityCoverage";
import { scrubLayer1TextEs } from "../lib/humanLabels";
import {
  buildBundlePath,
  buildCanonicalNodePath,
  buildSharedEntityPath,
  resolveActiveBasename,
  resolvePaqueteRoute,
  stripActiveBasePath,
} from "../lib/routing";
import { foldSpanish } from "../lib/searchEngine";
import type {
  JoinGraph,
  PreviewItem,
  SharedEntityRecord,
} from "../types/catalog";
import { CitationDrawer } from "../components/CitationDrawer";
import {
  PreprocessedPaperChart,
  describeChartKindEs,
} from "../components/PreprocessedPaperChart";

export interface SharedEntityDetailPageProps {
  catalog: CoreCatalogData;
  initialEntities?: SharedEntityRecord[];
  initialJoinGraph?: JoinGraph | null;
}

export function SharedEntityDetailPage({
  catalog,
  initialEntities,
  initialJoinGraph,
}: SharedEntityDetailPageProps) {
  const params = useParams();
  const location = useLocation();
  const rawAppPath = stripActiveBasePath(
    location.pathname,
    resolveActiveBasename(location.pathname)
  );

  const [entities, setEntities] = useState<SharedEntityRecord[]>(
    () => initialEntities ?? []
  );
  const [joinGraph, setJoinGraph] = useState<JoinGraph | null>(
    () => initialJoinGraph ?? null
  );
  const [previewFallback, setPreviewFallback] = useState<PreviewItem | null>(
    null
  );
  const [loading, setLoading] = useState(
    () => !initialEntities && !initialJoinGraph
  );

  useEffect(() => {
    if (initialEntities || initialJoinGraph) {
      if (initialEntities) setEntities(initialEntities);
      if (initialJoinGraph !== undefined) setJoinGraph(initialJoinGraph);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      loadSharedEntitiesBootstrap(catalog),
      loadJoinGraph(catalog.manifest),
    ])
      .then(([loadedEntities, jg]) => {
        if (cancelled) return;
        setEntities(loadedEntities);
        setJoinGraph(jg);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [catalog, initialEntities, initialJoinGraph]);

  const resolution = useMemo(
    () =>
      resolvePaqueteRoute({
        bundleSlug: params.bundleSlug || "",
        splat: params["*"] || "",
        rawAppPathname: rawAppPath,
        bundles: catalog.bundles,
        nodes: catalog.nodes,
        joinGraph,
      }),
    [catalog.bundles, catalog.nodes, joinGraph, params, rawAppPath]
  );

  // Optional preview-pack fallback for custom classifications when joinGraph hasn't matched
  useEffect(() => {
    if (resolution.kind !== "shared_entity") {
      setPreviewFallback(null);
      return;
    }
    const clsNode = resolution.classificationNode;
    if (!clsNode || !clsNode.preview_pack) {
      setPreviewFallback(null);
      return;
    }
    let cancelled = false;
    loadPreviewItem(catalog.manifest, clsNode)
      .then((item) => {
        if (!cancelled) setPreviewFallback(item);
      })
      .catch(() => {
        if (!cancelled) setPreviewFallback(null);
      });
    return () => {
      cancelled = true;
    };
  }, [catalog.manifest, resolution]);

  // Matrix sort & filter state + municipality directory filter
  const [matrixFilter, setMatrixFilter] = useState("");
  const [sortCol, setSortCol] = useState<EntityMatrixSortColumn>("coverage");
  const [sortDir, setSortDir] =
    useState<EntityMatrixSortDirection>("descending");
  const [muniFilter, setMuniFilter] = useState("");

  useEffect(() => {
    setMatrixFilter("");
    setSortCol("coverage");
    setSortDir("descending");
    setMuniFilter("");
  }, [rawAppPath]);

  useEffect(() => {
    if (typeof document === "undefined" || resolution.kind !== "shared_entity") return;
    const reqCode = resolution.entityCode.trim();
    if (!reqCode) return;
    const normCode = /^\d+$/.test(reqCode)
      ? resolution.classificationKey.endsWith(":departamentos")
        ? reqCode.padStart(2, "0")
        : resolution.classificationKey.endsWith(":provincias")
          ? reqCode.padStart(4, "0")
          : resolution.classificationKey.endsWith(":municipios")
            ? reqCode.padStart(6, "0")
            : reqCode.toUpperCase()
      : reqCode.toUpperCase();
    const bEnt =
      entities.find(
        (e) =>
          e.classification_key === resolution.classificationKey &&
          (e.code.toLowerCase() === reqCode.toLowerCase() || e.code.toUpperCase() === normCode)
      ) ?? null;
    const sit = getConceptSituation(joinGraph, resolution.classificationKey, reqCode);
    if (!bEnt && !sit) return;
    const rCode = bEnt?.code || sit?.concept.code || normCode;
    const eName = bEnt?.name || sit?.concept.label || sit?.concept.canonical_name || rCode;
    const dTitle =
      bEnt?.display_title || (eName !== rCode ? `${scrubLayer1TextEs(eName)} (${rCode})` : rCode);
    const cTitle =
      scrubLayer1TextEs(resolution.classificationNode?.title) ||
      scrubLayer1TextEs(sit?.classificationTitle) ||
      shortClassificationLabel(resolution.classificationKey) ||
      resolution.classificationPath;
    const sTitle =
      scrubLayer1TextEs(catalog.config?.site_title || "Datos Bolivia") || "Datos Bolivia";
    if (
      resolution.classificationKey === "ine-dpa:departamentos" &&
      document.title.includes(eName)
    ) {
      return;
    }
    document.title = `${dTitle} — ${cTitle} | ${sTitle}`;
  }, [catalog.config?.site_title, entities, joinGraph, resolution]);

  const handleSortColumn = (col: EntityMatrixSortColumn) => {
    if (sortCol === col) {
      setSortDir((prev) =>
        prev === "ascending" ? "descending" : "ascending"
      );
    } else {
      setSortCol(col);
      setSortDir(col === "coverage" ? "descending" : "ascending");
    }
  };

  if (resolution.kind !== "shared_entity") {
    return (
      <div className="editorial-sheet p-6 sm:p-8 space-y-4 min-w-0 overflow-hidden">
        <div className="editorial-kicker">Entidad no registrada</div>
        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] min-w-0 break-words [overflow-wrap:anywhere]">
          Entidad compartida no encontrada
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] max-w-2xl min-w-0 break-words [overflow-wrap:anywhere]">
          La ruta solicitada no corresponde a un clasificador transversal activo
          en el catálogo.
        </p>
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <Link
            to="/catalogo?tab=cruces"
            className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-primary)] text-white text-xs font-bold max-w-full break-words"
          >
            Explorar mapa de cruces →
          </Link>
          <Link
            to="/"
            className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs font-bold text-[var(--dm-primary)] max-w-full break-words"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    );
  }

  const {
    bundle,
    classificationNode,
    classificationKey,
    classificationPath,
    entityCode,
  } = resolution;

  const normalizedRequestedCode = (() => {
    const clean = entityCode.trim().toUpperCase();
    if (/^\d+$/.test(clean)) {
      if (classificationKey.endsWith(":departamentos")) {
        return clean.padStart(2, "0");
      }
      if (classificationKey.endsWith(":provincias")) {
        return clean.padStart(4, "0");
      }
      if (classificationKey.endsWith(":municipios")) {
        return clean.padStart(6, "0");
      }
    }
    return clean;
  })();

  const bootstrapEntity =
    entities.find(
      (e) =>
        e.classification_key === classificationKey &&
        (e.code.toLowerCase() === entityCode.trim().toLowerCase() ||
          e.code.toUpperCase() === normalizedRequestedCode)
    ) ?? null;

  const situation = getConceptSituation(
    joinGraph,
    classificationKey,
    entityCode
  );

  // Check preview-pack rows as final fallback for tabular classifications
  const previewRowMatch = (() => {
    if (bootstrapEntity || situation || !previewFallback?.rows?.length) {
      return null;
    }
    const cols = previewFallback.columns.map((c) => c.name.toLowerCase());
    const idxCode = Math.max(
      0,
      cols.findIndex((c) =>
        ["codigo", "code", "id", "sigla", "cod"].includes(c)
      )
    );
    const idxName = cols.findIndex((c) =>
      ["nombre", "name", "label", "descripcion", "titulo"].includes(c)
    );
    for (const row of previewFallback.rows) {
      const code = String(row[idxCode] ?? "").trim();
      if (
        code &&
        (code.toLowerCase() === entityCode.trim().toLowerCase() ||
          code.toUpperCase() === normalizedRequestedCode)
      ) {
        const label =
          idxName >= 0 ? String(row[idxName] ?? code).trim() : code;
        return { code, label };
      }
    }
    return null;
  })();

  const clsTitle =
    scrubLayer1TextEs(classificationNode?.title) ||
    scrubLayer1TextEs(situation?.classificationTitle) ||
    shortClassificationLabel(classificationKey) ||
    classificationPath;

  const clsRoute = classificationNode
    ? buildCanonicalNodePath(classificationNode)
    : buildBundlePath(bundle.bundle_slug);

  if (loading && !bootstrapEntity && !situation && !previewRowMatch) {
    return (
      <div className="editorial-sheet p-6 sm:p-8 space-y-2 min-w-0 overflow-hidden">
        <div className="editorial-kicker">{clsTitle}</div>
        <h1 className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] min-w-0 break-words [overflow-wrap:anywhere]">
          Cargando perfil de entidad…
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] min-w-0 break-words [overflow-wrap:anywhere]">
          Consultando cobertura transversal para el código{" "}
          <code
            data-layer="2"
            className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] font-mono text-xs text-[var(--dm-primary)] break-all [overflow-wrap:anywhere]"
          >
            {entityCode}
          </code>{" "}
          en paquetes y gráficas del portal.
        </p>
      </div>
    );
  }

  if (!bootstrapEntity && !situation && !previewRowMatch) {
    return (
      <div className="editorial-sheet p-6 sm:p-8 space-y-4 min-w-0 overflow-hidden">
        <div className="editorial-kicker">
          Código no encontrado en clasificador oficial
        </div>
        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] min-w-0 break-words [overflow-wrap:anywhere]">
          Código no encontrado en {clsTitle}
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] max-w-2xl min-w-0 break-words [overflow-wrap:anywhere]">
          El código solicitado (
          <code
            data-layer="2"
            className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] font-mono text-xs text-[var(--dm-primary)] break-all [overflow-wrap:anywhere]"
          >
            {entityCode}
          </code>
          ) no existe o es inválido dentro del padrón oficial de{" "}
          <strong>{clsTitle}</strong> en el paquete{" "}
          <strong>{scrubLayer1TextEs(bundle.title)}</strong>.
        </p>
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <Link
            to={clsRoute}
            className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-primary)] text-white text-xs font-bold max-w-full break-words"
          >
            Ver clasificador {clsTitle} →
          </Link>
          <Link
            to={buildBundlePath(bundle.bundle_slug)}
            className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs font-bold text-[var(--dm-primary)] max-w-full break-words"
          >
            Ir al paquete {scrubLayer1TextEs(bundle.title)} →
          </Link>
          <Link
            to="/catalogo?tab=cruces"
            className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs font-bold text-[var(--dm-primary)] max-w-full break-words"
          >
            Mapa de cruces →
          </Link>
        </div>
      </div>
    );
  }

  const profile = buildCrossBundleEntityProfile({
    classificationKey,
    entityCode,
    bootstrapEntity,
    allBootstrapEntities: entities,
    situation,
    joinGraph,
    bundles: catalog.bundles,
    nodes: catalog.nodes,
    viewPreviews: catalog.viewPreviews,
    attributionsIndex: catalog.attributionsIndex,
  });

  const resolvedCode = previewRowMatch?.code || profile.resolvedCode;
  const entityName =
    bootstrapEntity?.name ||
    situation?.concept.label ||
    situation?.concept.canonical_name ||
    previewRowMatch?.label ||
    resolvedCode;

  const isDepartment =
    classificationKey === "ine-dpa:departamentos" ||
    bootstrapEntity?.entity_kind === "departamento";
  const isMunicipality =
    classificationKey === "ine-dpa:municipios" ||
    bootstrapEntity?.entity_kind === "municipio";
  const isInstitution =
    classificationKey === "datos-gob-bo:classifications/entidades_publicas" ||
    bootstrapEntity?.entity_kind === "institucion";

  const entityTypeEs =
    bootstrapEntity?.type_label_es ||
    (isDepartment
      ? "Departamento"
      : isMunicipality
        ? "Municipio"
        : isInstitution
          ? "Institución pública"
          : "Entidad de clasificador oficial");

  const displayTitle =
    bootstrapEntity?.display_title ||
    (entityName !== resolvedCode
      ? `${scrubLayer1TextEs(entityName)} (${resolvedCode})`
      : resolvedCode);

  const parentDeptCode =
    bootstrapEntity?.parent_department_code ||
    (isMunicipality && /^\d{6}$/.test(resolvedCode)
      ? resolvedCode.slice(0, 2)
      : undefined);

  const parentDeptEntity = parentDeptCode
    ? entities.find(
        (e) =>
          e.classification_key === "ine-dpa:departamentos" &&
          e.code === parentDeptCode
      )
    : undefined;

  const parentDeptName =
    bootstrapEntity?.parent_department_name || parentDeptEntity?.name;

  const parentProvCode =
    bootstrapEntity?.parent_province_code ||
    (isMunicipality && /^\d{6}$/.test(resolvedCode)
      ? resolvedCode.slice(0, 4)
      : undefined);
  const parentProvName = bootstrapEntity?.parent_province_name;

  const sigla = bootstrapEntity?.sigla;
  const allAliases = Array.from(
    new Set(
      [
        ...(bootstrapEntity?.aliases || []),
        ...(situation?.concept.aliases || []),
      ]
        .map((a) => scrubLayer1TextEs(a))
        .filter(
          (a) =>
            Boolean(a) &&
            a.toLowerCase() !== entityName.toLowerCase() &&
            a.toLowerCase() !== displayTitle.toLowerCase() &&
            a.toLowerCase() !== resolvedCode.toLowerCase() &&
            (!sigla || a.toLowerCase() !== sigla.toLowerCase())
        )
    )
  );

  // Synthesize rich plain-Spanish encyclopedic Wikipedia lead paragraph
  const encyclopedicLead = (() => {
    const coverageSentence =
      profile.counts.totalDatasets > 0
        ? ` En el portal federado Datos Bolivia registra presencia en ${profile.counts.totalDatasets.toLocaleString("es-BO")} conjuntos de datos distribuidos en ${profile.counts.distinctBundles.toLocaleString("es-BO")} paquetes (${profile.counts.observedDatasets.toLocaleString("es-BO")} con cobertura observada verificada y ${profile.counts.declaredDatasets.toLocaleString("es-BO")} declarados en esquema)${profile.counts.totalChartViews > 0 ? `, además de ${profile.counts.totalChartViews.toLocaleString("es-BO")} gráficas interactivas precalculadas` : ""}.`
        : " Forma parte del padrón oficial de referencia para armonización e integración transversal entre paquetes del portal.";

    if (isDepartment) {
      const parts = [
        `El Departamento de ${scrubLayer1TextEs(entityName)} (código oficial INE ${resolvedCode}${sigla ? `, sigla ${sigla}` : ""}) es una de las nueve unidades departamentales de la División Político-Administrativa de Bolivia`,
      ];
      const details: string[] = [];
      if (bootstrapEntity?.capital) {
        details.push(`con capital en ${bootstrapEntity.capital}`);
      }
      if (typeof bootstrapEntity?.superficie_km2 === "number") {
        details.push(
          `una superficie territorial de ${bootstrapEntity.superficie_km2.toLocaleString("es-BO")} km²`
        );
      }
      if (typeof bootstrapEntity?.poblacion_2024 === "number") {
        details.push(
          `una población censal de ${bootstrapEntity.poblacion_2024.toLocaleString("es-BO")} habitantes (Censo 2024)`
        );
      }
      if (profile.childMunicipalities.length > 0) {
        details.push(
          `${profile.childMunicipalities.length.toLocaleString("es-BO")} municipios registrados`
        );
      }
      return `${parts[0]}${details.length > 0 ? `, ${details.join(", ")}` : ""}.${coverageSentence}`;
    }

    if (isMunicipality) {
      const locParts: string[] = [];
      if (parentProvName) {
        locParts.push(
          `la provincia ${parentProvName}${parentProvCode ? ` (${parentProvCode})` : ""}`
        );
      } else if (parentProvCode) {
        locParts.push(`la provincia ${parentProvCode}`);
      }
      if (parentDeptName) {
        locParts.push(
          `el Departamento de ${parentDeptName}${parentDeptCode ? ` (${parentDeptCode})` : ""}`
        );
      }
      const popClause =
        typeof bootstrapEntity?.poblacion_2024 === "number"
          ? ` Cuenta con una población registrada de ${bootstrapEntity.poblacion_2024.toLocaleString("es-BO")} habitantes según el Censo 2024.`
          : "";
      return `${scrubLayer1TextEs(entityName)} (código oficial INE ${resolvedCode}) es un municipio de Bolivia${locParts.length > 0 ? ` ubicado en ${locParts.join(", en ")}` : ""}.${popClause}${coverageSentence}`;
    }

    if (isInstitution) {
      const sectorClause = [
        bootstrapEntity?.sector ? `sector ${bootstrapEntity.sector}` : "",
        bootstrapEntity?.nivel ? `nivel ${bootstrapEntity.nivel}` : "",
      ]
        .filter(Boolean)
        .join(", ");
      return `${scrubLayer1TextEs(entityName)}${sigla && sigla !== entityName ? ` (${sigla})` : ""} es una institución pública boliviana registrada en el clasificador oficial de entidades productoras y custodias de información pública${sectorClause ? ` (${sectorClause})` : ""}.${coverageSentence}`;
    }

    return `${scrubLayer1TextEs(entityName)} (código oficial ${resolvedCode}) es una categoría estandarizada del clasificador ${clsTitle} dentro del paquete ${scrubLayer1TextEs(bundle.title)}.${coverageSentence}`;
  })();

  const filteredAndSortedDatasets = (() => {
    const q = foldSpanish(matrixFilter.trim());
    const base = q
      ? profile.datasets.filter(
          (row) =>
            foldSpanish(row.title).includes(q) ||
            foldSpanish(row.bundle_title).includes(q) ||
            foldSpanish(row.mode_label_es).includes(q) ||
            foldSpanish(row.field_name).includes(q)
        )
      : profile.datasets;
    return sortEntityCoverageMatrix(base, sortCol, sortDir);
  })();

  const filteredChildMunis = (() => {
    const q = foldSpanish(muniFilter.trim());
    if (!q) return profile.childMunicipalities;
    return profile.childMunicipalities.filter(
      (m) =>
        foldSpanish(m.name).includes(q) ||
        foldSpanish(m.code).includes(q) ||
        foldSpanish(m.province_name || "").includes(q)
    );
  })();

  const byBundleMap = catalog.attributionsIndex?.by_bundle;
  const rawBundleAttrs =
    byBundleMap && Object.hasOwn(byBundleMap, bundle.bundle_slug)
      ? byBundleMap[bundle.bundle_slug]
      : [];
  const bundleAuthors = Array.from(
    new Set(
      rawBundleAttrs
        .map((a) => scrubLayer1TextEs(a.name))
        .filter((n) => Boolean(n))
    )
  );

  return (
    <div className="space-y-6 min-w-0">
      {/* Breadcrumbs */}
      <nav
        aria-label="Migas de pan"
        className="text-xs text-[var(--dm-text-muted)] flex flex-wrap items-center gap-1.5"
      >
        <Link
          to="/"
          className="hover:text-[var(--dm-interactive)] hover:underline"
        >
          Inicio
        </Link>
        <span aria-hidden="true">›</span>
        <Link
          to="/catalogo?tab=cruces"
          className="hover:text-[var(--dm-interactive)] hover:underline"
        >
          Catálogo
        </Link>
        <span aria-hidden="true">›</span>
        <Link
          to={buildBundlePath(bundle.bundle_slug)}
          className="hover:text-[var(--dm-interactive)] hover:underline break-words"
        >
          {scrubLayer1TextEs(bundle.title)}
        </Link>
        <span aria-hidden="true">›</span>
        <Link
          to={clsRoute}
          className="hover:text-[var(--dm-interactive)] hover:underline break-words"
        >
          {clsTitle}
        </Link>
        <span aria-hidden="true">›</span>
        <span className="font-semibold text-[var(--dm-primary)] break-words [overflow-wrap:anywhere] min-w-0">
          {displayTitle}
        </span>
      </nav>

      {/* Top 2-Column Encyclopedic Profile + Right-Rail Wikidata Entity Infobox */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_310px] gap-6 items-start min-w-0">
        <article className="editorial-sheet p-5 sm:p-8 space-y-5 min-w-0">
          <header className="space-y-2 pb-3.5 border-b border-[var(--dm-border)]">
            <div className="editorial-kicker inline-flex items-center gap-1.5">
              {isInstitution ? (
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {entityTypeEs} · {clsTitle}
              </span>
            </div>

            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[var(--dm-primary)] break-words [overflow-wrap:anywhere] m-0">
              {displayTitle}
            </h1>

            {(sigla || allAliases.length > 0) && (
              <p className="text-xs sm:text-sm text-[var(--dm-text-muted)] m-0 break-words tabular-nums">
                {sigla && (
                  <span>
                    Sigla oficial:{" "}
                    <strong className="font-mono text-[var(--dm-primary)]">
                      {sigla}
                    </strong>
                  </span>
                )}
                {sigla && allAliases.length > 0 ? " · " : ""}
                {allAliases.length > 0 && (
                  <span>
                    Denominaciones alternativas:{" "}
                    {allAliases.slice(0, 5).join(" · ")}
                  </span>
                )}
              </p>
            )}

            {/* Municipality -> Parent Department prominent hierarchy link */}
            {isMunicipality && parentDeptCode && (
              <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--dm-text-muted)] tabular-nums">
                <span>
                  Departamento:{" "}
                  <Link
                    to={buildSharedEntityPath(
                      "ine-dpa",
                      "departamentos",
                      parentDeptCode
                    )}
                    className="font-bold text-[var(--dm-interactive)] hover:underline"
                  >
                    Departamento de {parentDeptName || parentDeptCode} (
                    {parentDeptCode})
                  </Link>
                </span>
                {(parentProvName || parentProvCode) && (
                  <span>
                    Provincia:{" "}
                    <strong className="text-[var(--dm-primary)]">
                      {parentProvName
                        ? `${parentProvName}${parentProvCode ? ` (${parentProvCode})` : ""}`
                        : parentProvCode}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </header>

          {/* Encyclopedic Lead Paragraph */}
          <p className="max-w-[68ch] text-sm sm:text-[15px] leading-relaxed text-[var(--dm-text)] m-0 break-words tabular-nums">
            {encyclopedicLead}
          </p>

          {/* Published / Curated Bundles Directory (for Public Source Institutions) */}
          {isInstitution && profile.publishedBundles.length > 0 && (
            <section className="pt-3 border-t border-[var(--dm-border-subtle)] space-y-2">
              <h2 className="font-editorial text-base sm:text-lg font-semibold text-[var(--dm-primary)] m-0 tabular-nums">
                Paquetes asociados a esta institución (
                {profile.publishedBundles.length})
              </h2>
              <div className="flex flex-wrap gap-2 text-xs">
                {profile.publishedBundles.map((b) => (
                  <Link
                    key={b.bundle_slug}
                    to={buildBundlePath(b.bundle_slug)}
                    className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:border-[var(--dm-interactive)] font-semibold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] transition-colors"
                  >
                    {scrubLayer1TextEs(b.title)}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Department -> Child Municipalities Navigable Directory */}
          {isDepartment && profile.childMunicipalities.length > 0 && (
            <section className="pt-3 border-t border-[var(--dm-border-subtle)] space-y-2.5">
              <details className="rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] p-3.5 group">
                <summary className="cursor-pointer font-bold text-xs sm:text-sm text-[var(--dm-primary)] flex flex-wrap items-center justify-between gap-2 tabular-nums">
                  <span>
                    Municipios del Departamento de {scrubLayer1TextEs(entityName)}{" "}
                    ({profile.childMunicipalities.length.toLocaleString("es-BO")})
                  </span>
                  <span className="text-xs font-semibold text-[var(--dm-interactive)]">
                    Explorar padrón municipal
                  </span>
                </summary>

                <div className="mt-3 space-y-2.5">
                  <div className="relative max-w-xs">
                    <Search
                      className="w-3.5 h-3.5 text-[var(--dm-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={muniFilter}
                      onChange={(e) => setMuniFilter(e.target.value)}
                      aria-label="Filtrar municipios del departamento"
                      placeholder="Buscar municipio o código INE…"
                      className="w-full pl-8 pr-3 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white text-xs text-[var(--dm-text)] focus:outline-none focus:border-[var(--dm-interactive)]"
                    />
                  </div>

                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 list-none pl-0 m-0 max-h-72 overflow-y-auto text-xs tabular-nums">
                    {filteredChildMunis.map((m) => (
                      <li key={m.code}>
                        <Link
                          to={m.route}
                          className="px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border-subtle)] bg-white hover:border-[var(--dm-interactive)] flex items-center justify-between gap-2 text-[var(--dm-primary)] hover:text-[var(--dm-interactive)]"
                        >
                          <span className="truncate font-semibold">
                            {m.name}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--dm-text-muted)] shrink-0">
                            {m.code}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            </section>
          )}

          {/* FORCE11 Reproducible Scientific Citation Drawer */}
          <div className="pt-3 border-t border-[var(--dm-border-subtle)]">
            <CitationDrawer
              citation={{
                kind: "concept",
                title: displayTitle,
                canonicalPath: buildSharedEntityPath(
                  bundle.bundle_slug,
                  classificationPath,
                  resolvedCode
                ),
                bundleSlug: bundle.bundle_slug,
                bundleTitle: bundle.title,
                nodeKey: classificationKey,
                okfType: "Classification",
                authors: bundleAuthors,
                catalogUrl: catalog.config.catalog_url,
                doiUrl: catalog.config.doi_url,
                commitSha: bundle.commit_sha,
                license: bundle.license,
              }}
            />
          </div>
        </article>

        {/* Right-Rail Wikidata Shared Entity Infobox */}
        <aside
          aria-label="Ficha institucional de la entidad"
          className="editorial-sheet @container p-4 sm:p-5 space-y-3 text-xs min-w-0"
        >
          <div className="pb-2 border-b border-[var(--dm-border)] space-y-0.5">
            <div className="editorial-kicker">Ficha de entidad</div>
            <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] m-0 break-words">
              {displayTitle}
            </h2>
          </div>

          <dl className="divide-y divide-[var(--dm-border-subtle)] m-0 tabular-nums">
            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Instancia de
              </dt>
              <dd className="font-semibold text-[var(--dm-primary)] @[230px]:text-right m-0">
                {entityTypeEs}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Código oficial
              </dt>
              <dd className="font-mono font-bold text-[var(--dm-primary)] @[230px]:text-right m-0 break-all">
                {resolvedCode}
              </dd>
            </div>

            {sigla && (
              <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
                <dt className="text-[var(--dm-text-muted)] shrink-0">Sigla</dt>
                <dd className="font-mono font-bold text-[var(--dm-primary)] @[230px]:text-right m-0">
                  {sigla}
                </dd>
              </div>
            )}

            {isDepartment && bootstrapEntity?.capital && (
              <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
                <dt className="text-[var(--dm-text-muted)] shrink-0">
                  Capital
                </dt>
                <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                  {bootstrapEntity.capital}
                </dd>
              </div>
            )}

            {isMunicipality && parentDeptCode && (
              <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
                <dt className="text-[var(--dm-text-muted)] shrink-0">
                  Departamento
                </dt>
                <dd className="@[230px]:text-right m-0">
                  <Link
                    to={buildSharedEntityPath(
                      "ine-dpa",
                      "departamentos",
                      parentDeptCode
                    )}
                    className="font-semibold text-[var(--dm-interactive)] hover:underline"
                  >
                    {parentDeptName || parentDeptCode} ({parentDeptCode})
                  </Link>
                </dd>
              </div>
            )}

            {isMunicipality && (parentProvName || parentProvCode) && (
              <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
                <dt className="text-[var(--dm-text-muted)] shrink-0">
                  Provincia
                </dt>
                <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
                  {parentProvName
                    ? `${parentProvName}${parentProvCode ? ` (${parentProvCode})` : ""}`
                    : parentProvCode}
                </dd>
              </div>
            )}

            {typeof bootstrapEntity?.poblacion_2024 === "number" && (
              <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
                <dt className="text-[var(--dm-text-muted)] shrink-0">
                  Población (2024)
                </dt>
                <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                  {bootstrapEntity.poblacion_2024.toLocaleString("es-BO")} hab.
                </dd>
              </div>
            )}

            {typeof bootstrapEntity?.superficie_km2 === "number" && (
              <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
                <dt className="text-[var(--dm-text-muted)] shrink-0">
                  Superficie
                </dt>
                <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                  {bootstrapEntity.superficie_km2.toLocaleString("es-BO")} km²
                </dd>
              </div>
            )}

            {isDepartment && profile.childMunicipalities.length > 0 && (
              <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
                <dt className="text-[var(--dm-text-muted)] shrink-0">
                  Municipios
                </dt>
                <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                  {profile.childMunicipalities.length.toLocaleString("es-BO")}
                </dd>
              </div>
            )}

            {isInstitution && bootstrapEntity?.sector && (
              <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
                <dt className="text-[var(--dm-text-muted)] shrink-0">Sector</dt>
                <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
                  {bootstrapEntity.sector}
                </dd>
              </div>
            )}

            {isInstitution && bootstrapEntity?.nivel && (
              <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
                <dt className="text-[var(--dm-text-muted)] shrink-0">Nivel</dt>
                <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
                  {bootstrapEntity.nivel}
                </dd>
              </div>
            )}

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Clasificador padre
              </dt>
              <dd className="@[230px]:text-right m-0">
                <Link
                  to={clsRoute}
                  className="font-semibold text-[var(--dm-interactive)] hover:underline break-words"
                >
                  {clsTitle}
                </Link>
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">Paquete</dt>
              <dd className="@[230px]:text-right m-0">
                <Link
                  to={buildBundlePath(bundle.bundle_slug)}
                  className="font-semibold text-[var(--dm-interactive)] hover:underline break-words"
                >
                  {scrubLayer1TextEs(bundle.title)}
                </Link>
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Cobertura de datos
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                {profile.counts.observedDatasets} observados ·{" "}
                {profile.counts.declaredDatasets} declarados
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Gráficas asociadas
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                {profile.counts.totalChartViews.toLocaleString("es-BO")} gráficas
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">Licencia</dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                Datos públicos abiertos
              </dd>
            </div>
          </dl>
        </aside>
      </div>

      {/* Gallery of Precalculated OWID Charts Featuring This Entity */}
      <section
        aria-labelledby="entity-charts-gallery-heading"
        className="space-y-4 min-w-0"
      >
        <div className="flex flex-wrap items-end justify-between gap-3 pb-1.5 border-b border-[var(--dm-border)]">
          <div>
            <div className="editorial-kicker">
              Visualizaciones precalculadas donde participa esta entidad
            </div>
            <h2
              id="entity-charts-gallery-heading"
              className="font-editorial text-xl font-semibold text-[var(--dm-primary)] mt-0.5 mb-0 tabular-nums"
            >
              Gráficas interactivas asociadas ({profile.chartViews.length})
            </h2>
          </div>
          <Link
            to="/graficas"
            className="text-xs font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
          >
            <span>Explorar galería completa</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        {profile.chartViews.length === 0 ? (
          <div className="editorial-sheet p-5 text-xs text-[var(--dm-text-muted)]">
            No se registran gráficas precalculadas específicas para esta entidad
            en la versión actual del catálogo. Puedes consultar sus conjuntos de
            datos en la matriz inferior o cruzarlos en el Laboratorio SQL.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {profile.chartViews.map((view) => (
              <Link
                key={view.node_key}
                to={view.entity_deep_link}
                className="group editorial-chart-frame hover:border-[var(--dm-interactive)] transition-colors flex flex-col justify-between overflow-hidden min-w-0"
              >
                <div className="p-4 sm:p-5 pb-3 space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="uppercase tracking-wider font-bold text-[var(--dm-accent)]">
                      {describeChartKindEs(
                        view.preview?.chart_kind,
                        view.is_cross_dataset
                      )}
                    </span>
                    <span className="text-[var(--dm-text-subtle)] truncate max-w-[160px]">
                      {view.bundle_title}
                    </span>
                  </div>
                  <h3 className="font-editorial text-lg leading-snug font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] transition-colors break-words">
                    {view.title}
                  </h3>
                  {view.summary && (
                    <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed m-0">
                      {view.summary}
                    </p>
                  )}
                </div>

                <PreprocessedPaperChart preview={view.preview} />

                <div className="px-4 sm:px-5 py-2.5 bg-[var(--dm-surface-low)] flex items-center justify-between text-[11px] text-[var(--dm-text-muted)]">
                  <span>Gráfico · Mapa · Tabla · Descarga</span>
                  <span className="font-bold text-[var(--dm-interactive)] inline-flex items-center gap-1">
                    <span>Abrir con entidad</span>
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Sortable Cross-Bundle Observed & Declared Dataset Coverage Matrix */}
      <section
        aria-labelledby="entity-coverage-matrix-heading"
        className="editorial-sheet p-5 sm:p-6 space-y-4 min-w-0"
      >
        <div className="flex flex-wrap items-end justify-between gap-3 pb-2 border-b border-[var(--dm-border)]">
          <div>
            <div className="editorial-kicker">
              Cobertura transversal verificada entre paquetes
            </div>
            <h2
              id="entity-coverage-matrix-heading"
              className="font-editorial text-xl font-semibold text-[var(--dm-primary)] mt-0.5 mb-0 tabular-nums"
            >
              Matriz de conjuntos de datos que cubren esta entidad (
              {profile.counts.totalDatasets.toLocaleString("es-BO")})
            </h2>
          </div>

          {profile.datasets.length > 5 && (
            <div className="relative w-full sm:w-72">
              <Search
                className="w-3.5 h-3.5 text-[var(--dm-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={matrixFilter}
                onChange={(e) => setMatrixFilter(e.target.value)}
                aria-label="Filtrar matriz de conjuntos de datos"
                placeholder="Filtrar por conjunto de datos o paquete…"
                className="w-full pl-8 pr-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs text-[var(--dm-text)] focus:outline-none focus:border-[var(--dm-interactive)]"
              />
            </div>
          )}
        </div>

        {profile.datasets.length === 0 ? (
          <p className="text-xs text-[var(--dm-text-muted)] m-0">
            No se registran conjuntos de datos tabulares adicionales vinculados a
            esta entidad en la matriz de cruces actual.
          </p>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label="Matriz de cobertura de conjuntos de datos"
            className="w-full max-w-full overflow-x-auto rounded-[2px] border border-[var(--dm-border)] bg-white"
          >
            <table className="w-full min-w-[600px] text-xs sm:text-sm border-collapse tabular-nums">
              <caption className="sr-only">
                Conjuntos de datos observados y declarados que cubren{" "}
                {displayTitle}
              </caption>
              <thead className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)]">
                <tr>
                  <th
                    scope="col"
                    aria-sort={sortCol === "title" ? sortDir : undefined}
                    className="text-left p-0"
                  >
                    <button
                      type="button"
                      onClick={() => handleSortColumn("title")}
                      className="w-full px-3 py-2.5 font-bold text-[var(--dm-primary)] hover:bg-[var(--dm-neutral)] inline-flex items-center justify-between gap-1.5 cursor-pointer text-left"
                    >
                      <span>Conjunto de datos</span>
                      <ArrowUpDown
                        className="w-3.5 h-3.5 text-[var(--dm-text-muted)] shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  </th>

                  <th
                    scope="col"
                    aria-sort={sortCol === "bundle" ? sortDir : undefined}
                    className="text-left p-0"
                  >
                    <button
                      type="button"
                      onClick={() => handleSortColumn("bundle")}
                      className="w-full px-3 py-2.5 font-bold text-[var(--dm-primary)] hover:bg-[var(--dm-neutral)] inline-flex items-center justify-between gap-1.5 cursor-pointer text-left"
                    >
                      <span>Paquete</span>
                      <ArrowUpDown
                        className="w-3.5 h-3.5 text-[var(--dm-text-muted)] shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  </th>

                  <th
                    scope="col"
                    aria-sort={sortCol === "mode" ? sortDir : undefined}
                    className="text-left p-0"
                  >
                    <button
                      type="button"
                      onClick={() => handleSortColumn("mode")}
                      className="w-full px-3 py-2.5 font-bold text-[var(--dm-primary)] hover:bg-[var(--dm-neutral)] inline-flex items-center justify-between gap-1.5 cursor-pointer text-left"
                    >
                      <span>Armonización</span>
                      <ArrowUpDown
                        className="w-3.5 h-3.5 text-[var(--dm-text-muted)] shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  </th>

                  <th
                    scope="col"
                    aria-sort={sortCol === "coverage" ? sortDir : undefined}
                    className="text-left p-0"
                  >
                    <button
                      type="button"
                      onClick={() => handleSortColumn("coverage")}
                      className="w-full px-3 py-2.5 font-bold text-[var(--dm-primary)] hover:bg-[var(--dm-neutral)] inline-flex items-center justify-between gap-1.5 cursor-pointer text-left"
                    >
                      <span>Cobertura</span>
                      <ArrowUpDown
                        className="w-3.5 h-3.5 text-[var(--dm-text-muted)] shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  </th>

                  <th
                    scope="col"
                    className="text-right px-3 py-2.5 font-bold text-[var(--dm-primary)]"
                  >
                    Acción analítica
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                {filteredAndSortedDatasets.map((row) => (
                  <tr key={row.node_key} className="hover:bg-[var(--dm-surface-low)]/50">
                    <td className="px-3 py-2.5 align-top font-semibold min-w-0">
                      <Link
                        to={row.canonical_path}
                        className="text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] hover:underline break-words"
                      >
                        {row.title}
                      </Link>
                    </td>

                    <td className="px-3 py-2.5 align-top">
                      <Link
                        to={buildBundlePath(row.bundle_slug)}
                        className="text-[var(--dm-interactive)] hover:underline font-medium break-words"
                      >
                        {row.bundle_title}
                      </Link>
                    </td>

                    <td className="px-3 py-2.5 align-top text-xs text-[var(--dm-text-muted)]">
                      <span>{row.mode_label_es}</span>
                      {row.field_name && (
                        <span className="ml-1.5">
                          <code
                            data-layer="2"
                            className="px-1 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] font-mono text-[10.5px] text-[var(--dm-text)]"
                          >
                            {row.field_name}
                          </code>
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-2.5 align-top whitespace-nowrap">
                      {row.coverage_mode === "observed" ? (
                        <span className="px-2 py-0.5 rounded-[2px] border border-[#a7f3d0] bg-[#ecfdf5] text-xs font-bold text-[var(--dm-success)]">
                          {row.observed_rows !== null
                            ? `Observada · ${row.observed_rows.toLocaleString("es-BO")} filas`
                            : "Observada"}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs font-semibold text-[var(--dm-text-muted)]">
                          Declarada en esquema
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-2.5 align-top text-right whitespace-nowrap">
                      <Link
                        to={`/laboratorio?dataset=${encodeURIComponent(row.node_key)}`}
                        className="text-xs font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
                      >
                        <span>Cruzar en Laboratorio SQL</span>
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default SharedEntityDetailPage;
