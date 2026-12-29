import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  BarChart3,
  Check,
  Code2,
  Copy,
  Download,
  Filter,
  GitMerge,
  Map as MapIcon,
  MapPin,
  Play,
  Share2,
  SlidersHorizontal,
  Table2,
} from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import {
  loadCatalogEdges,
  loadCatalogVariables,
  loadDocItem,
  loadJoinGraph,
  loadPreviewItem,
} from "../lib/catalogClient";
import {
  getClassificationBadgesForView,
  getConceptSituation,
  getJoinPairsForConcept,
  getViewsForClassificationOrConcept,
  joinGraphConceptsToSharedOptions,
  listEntityClassifications,
  searchConceptsInClassification,
  shortClassificationLabel,
} from "../lib/entityCoverage";
import {
  decodeShareState,
  encodeShareState,
  extractViewSpecFromDoc,
  isLikelyCorsFriendlyUrl,
  serializeViewToOdknMarkdown,
  type ParsedViewSpec,
} from "../lib/viewContract";
import {
  runSandboxedQuery,
  VistaQueryError,
  type QueryResult,
  type TableSourceSpec,
} from "../lib/duckdbRuntime";
import {
  buildJoinSql,
  extractSharedConcepts,
  findJoinSuggestions,
  loadClassificationPreviews,
  loadCrosswalkPreviews,
  pickPrimaryMetricField,
  resolveDistributionUrlForResource,
  safeSqlTableName,
  type JoinStrategy,
  type JoinSuggestion,
  type SharedConceptOption,
} from "../lib/semanticJoins";
import type {
  CatalogEdgeRow,
  CatalogNodeRow,
  CatalogVariableRow,
  DocItem,
  JoinGraph,
  PreviewItem,
} from "../types/catalog";
const VegaChart = lazy(() =>
  import("../components/VegaChart").then((m) => ({ default: m.VegaChart }))
);
const LeafletMap = lazy(() =>
  import("../components/LeafletMap").then((m) => ({ default: m.LeafletMap }))
);

interface Props {
  catalog: CoreCatalogData;
}

interface DatasetOption {
  node: CatalogNodeRow;
  doc: DocItem | null;
  preview: PreviewItem | null;
  remoteUrl: string;
  allowedUrls: Set<string>;
  resourceName: string;
  tableName: string;
  corsNote?: string;
  corsOk: boolean;
}

function isRestrictedNode(node: CatalogNodeRow): boolean {
  return (
    node.access_tier_hint === "L2" ||
    node.access_tier_hint === "L3" ||
    node.access_rights === "NON_PUBLIC"
  );
}

function buildDatasetOption(
  node: CatalogNodeRow,
  doc: DocItem | null,
  preview: PreviewItem | null,
  resourceName?: string | null
): DatasetOption {
  const { url, allAllowedUrls } = resolveDistributionUrlForResource(doc, resourceName);
  const cors = url ? isLikelyCorsFriendlyUrl(url) : { ok: Boolean(preview) };
  const rawTableName =
    resourceName ||
    doc?.access_descriptor?.resources?.[0]?.id ||
    node.bundle_slug ||
    node.concept_id.split("/").pop() ||
    "dataset";
  return {
    node,
    doc,
    preview,
    remoteUrl: url,
    allowedUrls: new Set(allAllowedUrls),
    resourceName: resourceName || "",
    tableName: safeSqlTableName(rawTableName, "dataset"),
    corsOk: cors.ok || Boolean(preview),
    corsNote: cors.reason,
  };
}

export default function VistasPage({ catalog }: Props) {
  const [params, setParams] = useSearchParams();
  const initialViewKey = params.get("view") || "";
  const initialDatasetKey = params.get("dataset") || params.get("node") || "";
  const initialJoinKey = params.get("join") || "";
  const initialJoinOn = params.get("on") || "";
  const initialClassification = params.get("classification") || initialJoinOn || "";
  const initialConceptCode = params.get("concept") || "";
  const initialSqlParam = params.get("sql") || "";
  const sharedParam = params.get("share") || "";

  const [authorFilter, setAuthorFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [viewKindFilter, setViewKindFilter] = useState<"all" | "cross" | "single">("all");
  const [classificationFilter, setClassificationFilter] = useState(initialClassification);
  const [entityConceptFilter, setEntityConceptFilter] = useState(initialConceptCode);
  const [entityFilterSearch, setEntityFilterSearch] = useState("");
  const [builderConceptSearch, setBuilderConceptSearch] = useState("");
  const [joinGraph, setJoinGraph] = useState<JoinGraph | null>(null);

  const availableAuthors = useMemo(() => {
    const set = new Set<string>();
    for (const entry of Object.values(catalog.attributionsIndex?.by_node || {})) {
      for (const a of entry.attributions || []) set.add(a.name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [catalog.attributionsIndex]);

  const matchesAttributionFilter = (nodeKey: string): boolean => {
    if (!authorFilter && !roleFilter) return true;
    const attrs = catalog.attributionsIndex?.by_node?.[nodeKey]?.attributions || [];
    if (authorFilter && roleFilter) {
      return attrs.some((a) => a.name === authorFilter && a.role === roleFilter);
    }
    if (authorFilter) return attrs.some((a) => a.name === authorFilter);
    return attrs.some((a) => a.role === roleFilter);
  };

  const [selectedDatasetKey, setSelectedDatasetKey] = useState(
    initialDatasetKey || "ine-dpa:departamentos"
  );

  const entityClassifications = useMemo(
    () => listEntityClassifications(joinGraph),
    [joinGraph]
  );

  const galleryConceptSituation = useMemo(
    () =>
      classificationFilter && entityConceptFilter
        ? getConceptSituation(joinGraph, classificationFilter, entityConceptFilter)
        : null,
    [classificationFilter, entityConceptFilter, joinGraph]
  );

  const galleryConceptCandidates = useMemo(() => {
    if (!classificationFilter) return [];
    const base = searchConceptsInClassification(
      joinGraph,
      classificationFilter,
      entityFilterSearch,
      50
    );
    if (
      galleryConceptSituation &&
      !base.some((c) => c.code === galleryConceptSituation.concept.code)
    ) {
      return [galleryConceptSituation.concept, ...base];
    }
    return base;
  }, [classificationFilter, entityFilterSearch, galleryConceptSituation, joinGraph]);

  const galleryAllowedViewKeys = useMemo(() => {
    if (!classificationFilter) return null;
    if (joinGraph) {
      const views = getViewsForClassificationOrConcept(
        joinGraph,
        classificationFilter,
        entityConceptFilter || undefined
      );
      const keys = new Set(views.map((v) => v.node_key));
      // Also include any view whose view_previews metadata explicitly declares this classification
      for (const [vk, vp] of Object.entries(catalog.viewPreviews?.items || {})) {
        if (vp.classification === classificationFilter && !entityConceptFilter) {
          keys.add(vk);
        }
      }
      return keys;
    }
    return null;
  }, [catalog.viewPreviews, classificationFilter, entityConceptFilter, joinGraph]);

  const isViewCrossDataset = (viewKey: string): boolean => {
    const badges = getClassificationBadgesForView(joinGraph, viewKey);
    if (badges.some((b) => b.isCrossDataset)) return true;
    const preview = catalog.viewPreviews?.items?.[viewKey];
    if (preview?.source_node_keys && preview.source_node_keys.length > 1) return true;
    return viewKey.includes("cruce_") || viewKey.includes("join_");
  };

  const viewNodes = useMemo(
    () =>
      catalog.nodes.filter((n) => {
        if (n.okf_type !== "View") return false;
        if (!matchesAttributionFilter(n.node_key)) return false;
        if (galleryAllowedViewKeys && !galleryAllowedViewKeys.has(n.node_key)) {
          return false;
        }
        if (viewKindFilter === "cross" && !isViewCrossDataset(n.node_key)) return false;
        if (viewKindFilter === "single" && isViewCrossDataset(n.node_key)) return false;
        return true;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      catalog.nodes,
      catalog.attributionsIndex,
      catalog.viewPreviews,
      authorFilter,
      roleFilter,
      galleryAllowedViewKeys,
      viewKindFilter,
      joinGraph,
    ]
  );
  const datasetNodes = useMemo(
    () =>
      catalog.nodes.filter(
        (n) =>
          n.okf_type !== "Crosswalk" &&
          (n.okf_type === "Dataset" || n.preview_pack !== null) &&
          !isRestrictedNode(n) &&
          (n.node_key === selectedDatasetKey || matchesAttributionFilter(n.node_key))
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog.nodes, catalog.attributionsIndex, authorFilter, roleFilter, selectedDatasetKey]
  );

  const [mode, setMode] = useState<"gallery" | "builder">("builder");
  const [activeViewKey, setActiveViewKey] = useState(initialViewKey || "");
  const [loadedViewKey, setLoadedViewKey] = useState("");
  const [datasetInfo, setDatasetInfo] = useState<DatasetOption | null>(null);

  // Semantic Join state
  const [allVariables, setAllVariables] = useState<CatalogVariableRow[]>([]);
  const [allEdges, setAllEdges] = useState<CatalogEdgeRow[]>([]);
  const [cwPreviews, setCwPreviews] = useState<Map<string, PreviewItem | null>>(new Map());
  const [clsPreviews, setClsPreviews] = useState<Map<string, PreviewItem | null>>(new Map());
  const [graphLoaded, setGraphLoaded] = useState(false);
  const [selectedJoinPair, setSelectedJoinPair] = useState<string>("");
  const [joinStrategy, setJoinStrategy] = useState<JoinStrategy>("aggregated");
  const [selectedConceptCode, setSelectedConceptCode] = useState<string>(initialConceptCode);
  const [allowCloseMatch, setAllowCloseMatch] = useState(false);
  const [rightDatasetInfo, setRightDatasetInfo] = useState<DatasetOption | null>(null);
  const [initializedUrlJoin, setInitializedUrlJoin] = useState(false);
  const lastHydratedShareRef = useRef<string>("");
  const suppressNextAutoJoinSqlRef = useRef<boolean>(Boolean(initialSqlParam));

  const [spec, setSpec] = useState<ParsedViewSpec>({
    title: "Consulta analítica interactiva",
    description: "",
    sourceNodeKey: selectedDatasetKey,
    sql: initialSqlParam || "SELECT * FROM dataset LIMIT 200;",
    vegaLite: "",
    geojson: "",
    sourceUrl: "",
  });

  // Visual builder controls (non-destructive helper over canonical Vega-Lite)
  const [chartType, setChartType] = useState<"bar" | "line" | "point" | "area">("bar");
  const [xField, setXField] = useState("");
  const [yField, setYField] = useState("");
  const [colorField, setColorField] = useState("");

  // Execution state
  const [pendingShareConfirm, setPendingShareConfirm] = useState(
    Boolean(sharedParam || initialSqlParam)
  );
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [execError, setExecError] = useState<VistaQueryError | null>(null);
  const [activeOutputTab, setActiveOutputTab] = useState<"chart" | "map" | "table">("chart");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Load semantic graph tables + Crosswalk previews + join_graph.json once (deferred 220ms on bare /laboratorio mount so rapid teardown never triggers 12.66 MB parse)
  useEffect(() => {
    let cancelled = false;
    const needsImmediateGraph = Boolean(
      initialJoinKey || initialClassification || initialConceptCode
    );
    const timerId = window.setTimeout(
      () => {
        if (cancelled) return;
        Promise.all([
          loadCatalogVariables(catalog.manifest),
          loadCatalogEdges(catalog.manifest),
          loadCrosswalkPreviews(catalog.manifest, catalog.nodes),
          loadClassificationPreviews(catalog.manifest, catalog.nodes),
          loadJoinGraph(catalog.manifest),
        ])
          .then(([vars, edges, previews, classificationPreviews, loadedJoinGraph]) => {
            if (cancelled) return;
            setAllVariables(vars);
            setAllEdges(edges);
            setCwPreviews(previews);
            setClsPreviews(classificationPreviews);
            setJoinGraph(loadedJoinGraph);
          })
          .catch(() => {
            // Non-fatal: join suggestions simply stay empty if graph tables fail
          })
          .finally(() => {
            if (!cancelled) setGraphLoaded(true);
          });
      },
      needsImmediateGraph ? 0 : 220
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [
    catalog.manifest,
    catalog.nodes,
    initialClassification,
    initialConceptCode,
    initialJoinKey,
  ]);

  const joinSuggestions = useMemo(
    () =>
      findJoinSuggestions(
        selectedDatasetKey,
        catalog.nodes,
        allVariables,
        allEdges,
        cwPreviews
      ),
    [allEdges, allVariables, catalog.nodes, cwPreviews, selectedDatasetKey]
  );

  const activeJoinSuggestion: JoinSuggestion | null = useMemo(() => {
    if (!selectedJoinPair) return null;
    return (
      joinSuggestions.find(
        (s) => `${s.targetNodeKey}::${s.classification}` === selectedJoinPair
      ) || null
    );
  }, [joinSuggestions, selectedJoinPair]);

  const sharedConceptOptions: SharedConceptOption[] = useMemo(() => {
    if (!activeJoinSuggestion) return [];
    const clsKey = activeJoinSuggestion.classification;
    const fromJoinGraph = joinGraphConceptsToSharedOptions(joinGraph, clsKey);
    if (fromJoinGraph.length > 0) return fromJoinGraph;
    return extractSharedConcepts(
      clsKey,
      clsPreviews.get(clsKey),
      catalog.nodes,
      allEdges,
      cwPreviews
    );
  }, [activeJoinSuggestion, allEdges, catalog.nodes, clsPreviews, cwPreviews, joinGraph]);

  const filteredBuilderConceptOptions = useMemo(() => {
    const needle = builderConceptSearch.trim().toLowerCase();
    const list = !needle
      ? sharedConceptOptions
      : sharedConceptOptions.filter(
          (c) =>
            c.label.toLowerCase().includes(needle) ||
            c.canonicalName.toLowerCase().includes(needle) ||
            c.code.toLowerCase().includes(needle) ||
            c.aliases.some((al) => al.toLowerCase().includes(needle))
        );
    const sliced = list.slice(0, 120);
    if (selectedConceptCode && !sliced.some((c) => c.code === selectedConceptCode)) {
      const selected = sharedConceptOptions.find(
        (c) => c.code.toUpperCase() === selectedConceptCode.trim().toUpperCase()
      );
      if (selected) return [selected, ...sliced];
    }
    return sliced;
  }, [builderConceptSearch, selectedConceptCode, sharedConceptOptions]);

  const activeSharedConcept: SharedConceptOption | null = useMemo(() => {
    if (!selectedConceptCode) return null;
    return (
      sharedConceptOptions.find((c) => c.code === selectedConceptCode) ||
      sharedConceptOptions.find(
        (c) => c.code.toUpperCase() === selectedConceptCode.trim().toUpperCase()
      ) ||
      null
    );
  }, [selectedConceptCode, sharedConceptOptions]);

  // Keep URL query params reactive when navigating between /explorador?... links while mounted
  const paramsKey = `${initialViewKey}|${initialDatasetKey}|${initialJoinKey}|${initialJoinOn}|${initialClassification}|${initialConceptCode}|${sharedParam}`;
  const lastParamsKeyRef = useRef<string>(paramsKey);
  useEffect(() => {
    if (lastParamsKeyRef.current === paramsKey) return;
    lastParamsKeyRef.current = paramsKey;
    if (sharedParam) return;
    if (initialDatasetKey) setSelectedDatasetKey(initialDatasetKey);
    setSelectedConceptCode(initialConceptCode);
    setClassificationFilter(initialClassification);
    setEntityConceptFilter(initialConceptCode);
    if (initialJoinKey) {
      setInitializedUrlJoin(false);
      setMode("builder");
    } else if (initialViewKey) {
      if (initialViewKey !== activeViewKey) {
        setActiveViewKey(initialViewKey);
        setSelectedJoinPair("");
      }
      setMode("builder");
    } else if (initialDatasetKey) {
      setSelectedJoinPair("");
      setMode("builder");
    } else if (initialClassification || initialConceptCode) {
      setMode("gallery");
    }
  }, [
    activeViewKey,
    initialClassification,
    initialConceptCode,
    initialDatasetKey,
    initialJoinKey,
    initialViewKey,
    paramsKey,
    sharedParam,
  ]);

  // Keep activeViewKey valid when author/role filters narrow gallery views
  useEffect(() => {
    if (mode !== "gallery" || viewNodes.length === 0) return;
    if (!viewNodes.some((v) => v.node_key === activeViewKey)) {
      setActiveViewKey(viewNodes[0].node_key);
    }
  }, [activeViewKey, mode, viewNodes]);

  // Apply ?dataset=...&join=...&on=... handoff once suggestions load
  useEffect(() => {
    if (initializedUrlJoin || !initialJoinKey || joinSuggestions.length === 0) return;
    const match =
      joinSuggestions.find(
        (s) =>
          s.targetNodeKey === initialJoinKey &&
          (!initialJoinOn || s.classification === initialJoinOn)
      ) || joinSuggestions.find((s) => s.targetNodeKey === initialJoinKey);
    if (match) {
      suppressNextAutoJoinSqlRef.current = false;
      setSelectedJoinPair(`${match.targetNodeKey}::${match.classification}`);
      setMode("builder");
      setActiveOutputTab("table");
      setInitializedUrlJoin(true);
    }
  }, [initialJoinKey, initialJoinOn, initializedUrlJoin, joinSuggestions]);

  // Decode shared URL safely WITHOUT auto-executing (one-shot per distinct ?share= value)
  useEffect(() => {
    if (!sharedParam || lastHydratedShareRef.current === sharedParam) return;
    let cancelled = false;
    lastHydratedShareRef.current = sharedParam;
    decodeShareState(sharedParam)
      .then((decoded) => {
        if (cancelled) return;
        const hasJoin = Boolean(decoded.joinNodeKey && decoded.joinOn);
        suppressNextAutoJoinSqlRef.current = hasJoin;
        setSpec(decoded);
        setSelectedConceptCode("");
        if (decoded.sourceNodeKey) setSelectedDatasetKey(decoded.sourceNodeKey);
        if (hasJoin) {
          setSelectedJoinPair(`${decoded.joinNodeKey}::${decoded.joinOn}`);
        } else {
          setSelectedJoinPair("");
        }
        setMode("builder");
        setPendingShareConfirm(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setExecError(
          new VistaQueryError(
            "DUCKDB_SQL_ERROR",
            `Enlace compartido inválido: ${(err as Error).message}`
          )
        );
      });
    return () => {
      cancelled = true;
    };
  }, [sharedParam]);

  // Load selected published View in gallery mode OR when ?view=... opens directly in SQL builder mode
  useEffect(() => {
    if (sharedParam || !activeViewKey) return;
    if (mode !== "gallery" && activeViewKey !== initialViewKey) return;
    const vNode = viewNodes.find((n) => n.node_key === activeViewKey);
    if (!vNode) return;
    let cancelled = false;
    setLoadedViewKey("");
    loadDocItem(catalog.manifest, vNode)
      .then((doc) => {
        if (cancelled || !doc) return;
        const extracted = extractViewSpecFromDoc(doc, vNode.title);
        const hasJoin = Boolean(extracted.joinNodeKey && extracted.joinOn);
        suppressNextAutoJoinSqlRef.current = hasJoin;
        setSpec(extracted);
        // Preserve active entity filter when loading a view on the matching classification
        if (entityConceptFilter && (!extracted.joinOn || extracted.joinOn === classificationFilter)) {
          setSelectedConceptCode(entityConceptFilter);
        } else {
          setSelectedConceptCode("");
        }
        if (extracted.sourceNodeKey) {
          setSelectedDatasetKey(extracted.sourceNodeKey);
        }
        if (hasJoin) {
          setSelectedJoinPair(`${extracted.joinNodeKey}::${extracted.joinOn}`);
        } else {
          setSelectedJoinPair("");
        }
        if (extracted.geojson.trim()) setActiveOutputTab("map");
        else if (extracted.vegaLite.trim()) setActiveOutputTab("chart");
        else setActiveOutputTab("table");
        setLoadedViewKey(activeViewKey);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeViewKey, catalog.manifest, classificationFilter, entityConceptFilter, initialViewKey, mode, sharedParam, viewNodes]);

  // Load primary dataset metadata, distributions, and preview (honoring activeJoinSuggestion.sourceResourceName)
  useEffect(() => {
    const dNode = catalog.nodes.find((n) => n.node_key === selectedDatasetKey);
    if (!dNode) {
      setDatasetInfo(null);
      return;
    }
    if (isRestrictedNode(dNode)) {
      setDatasetInfo(null);
      setExecError(
        new VistaQueryError(
          "SECURITY_BLOCKED",
          `${dNode.node_key} es un recurso restringido (${dNode.access_tier_hint || dNode.access_rights}); no permite consultas directas en navegador.`
        )
      );
      return;
    }
    let cancelled = false;
    Promise.all([
      loadDocItem(catalog.manifest, dNode),
      loadPreviewItem(catalog.manifest, dNode),
    ])
      .then(([doc, preview]) => {
        if (cancelled) return;
        setDatasetInfo(
          buildDatasetOption(dNode, doc, preview, activeJoinSuggestion?.sourceResourceName || null)
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeJoinSuggestion?.sourceResourceName, catalog.manifest, catalog.nodes, selectedDatasetKey]);

  // Load right dataset metadata, distributions, and preview when a semantic join is selected
  useEffect(() => {
    setRightDatasetInfo(null);
    if (!activeJoinSuggestion) {
      return;
    }
    const rNode = catalog.nodes.find((n) => n.node_key === activeJoinSuggestion.targetNodeKey);
    if (!rNode || isRestrictedNode(rNode)) {
      return;
    }
    let cancelled = false;
    Promise.all([
      loadDocItem(catalog.manifest, rNode),
      loadPreviewItem(catalog.manifest, rNode),
    ])
      .then(([doc, preview]) => {
        if (cancelled) return;
        setRightDatasetInfo(
          buildDatasetOption(rNode, doc, preview, activeJoinSuggestion.targetResourceName || null)
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeJoinSuggestion, catalog.manifest, catalog.nodes]);

  // Auto-generate deterministic JOIN SQL ONLY in builder mode when both descriptors match activeJoinSuggestion & resourceName
  useEffect(() => {
    if (mode !== "builder" || !activeJoinSuggestion || !datasetInfo || !rightDatasetInfo) {
      return;
    }
    if (
      datasetInfo.node.node_key !== activeJoinSuggestion.sourceNodeKey ||
      rightDatasetInfo.node.node_key !== activeJoinSuggestion.targetNodeKey ||
      datasetInfo.resourceName !== (activeJoinSuggestion.sourceResourceName || "") ||
      rightDatasetInfo.resourceName !== (activeJoinSuggestion.targetResourceName || "")
    ) {
      return;
    }
    if (suppressNextAutoJoinSqlRef.current) {
      suppressNextAutoJoinSqlRef.current = false;
      return;
    }
    const leftTbl = safeSqlTableName(datasetInfo.node.bundle_slug, "left_dataset");
    const rightTbl = safeSqlTableName(rightDatasetInfo.node.bundle_slug, "right_dataset");
    const leftMetricField = pickPrimaryMetricField(
      datasetInfo.node.node_key,
      datasetInfo.resourceName,
      allVariables,
      activeJoinSuggestion.sourceField
    );
    const rightMetricField = pickPrimaryMetricField(
      rightDatasetInfo.node.node_key,
      rightDatasetInfo.resourceName,
      allVariables,
      activeJoinSuggestion.targetField
    );
    const joinSql = buildJoinSql(activeJoinSuggestion, leftTbl, rightTbl, {
      strategy: joinStrategy,
      conceptFilter: activeSharedConcept
        ? { code: activeSharedConcept.code, label: activeSharedConcept.label }
        : null,
      sharedConcepts: sharedConceptOptions,
      leftMetricField,
      rightMetricField,
    });
    setSpec((prev) => ({
      ...prev,
      title: activeSharedConcept
        ? `Comparación (${activeSharedConcept.label}): ${datasetInfo.node.title} × ${rightDatasetInfo.node.title}`
        : `Comparación: ${datasetInfo.node.title} × ${rightDatasetInfo.node.title}`,
      sourceNodeKey: datasetInfo.node.node_key,
      joinNodeKey: rightDatasetInfo.node.node_key,
      joinOn: activeJoinSuggestion.classification,
      sql: joinSql,
    }));
  }, [
    activeJoinSuggestion,
    activeSharedConcept,
    allVariables,
    datasetInfo,
    joinStrategy,
    mode,
    rightDatasetInfo,
    sharedConceptOptions,
  ]);

  const syncChartFields = (columns: string[]) => {
    if (columns.length === 0) {
      setXField("");
      setYField("");
      setColorField("");
      return;
    }
    setXField((prev) => (prev && columns.includes(prev) ? prev : columns[0] || ""));
    setYField((prev) =>
      prev && columns.includes(prev) ? prev : columns[1] || columns[0] || ""
    );
    setColorField((prev) => (prev && columns.includes(prev) ? prev : ""));
  };

  const executeView = async () => {
    if (!datasetInfo) return;
    if (isRestrictedNode(datasetInfo.node)) {
      setExecError(
        new VistaQueryError(
          "SECURITY_BLOCKED",
          `${datasetInfo.node.node_key} es restringido (${datasetInfo.node.access_tier_hint || datasetInfo.node.access_rights}); ejecución bloqueada.`
        )
      );
      return;
    }
    if ((selectedJoinPair || spec.joinNodeKey) && !activeJoinSuggestion) {
      setExecError(
        new VistaQueryError(
          "DUCKDB_SQL_ERROR",
          graphLoaded
            ? "El cruce indicado no está disponible o ya no coincide con el grafo semántico actual."
            : "Cargando grafo semántico y Crosswalks para el cruce; inténtalo en un instante."
        )
      );
      return;
    }
    if (activeJoinSuggestion) {
      if (!activeJoinSuggestion.strictAllowed && !allowCloseMatch) {
        setExecError(
          new VistaQueryError(
            "SECURITY_BLOCKED",
            `Cruce estricto bloqueado sobre ${activeJoinSuggestion.classification}: falta un Crosswalk compatible. Marca "Permitir cruce aproximado (skos:closeMatch)" si deseas continuar explícitamente.`
          )
        );
        return;
      }
      if (
        !rightDatasetInfo ||
        datasetInfo.node.node_key !== activeJoinSuggestion.sourceNodeKey ||
        rightDatasetInfo.node.node_key !== activeJoinSuggestion.targetNodeKey ||
        datasetInfo.resourceName !== (activeJoinSuggestion.sourceResourceName || "") ||
        rightDatasetInfo.resourceName !== (activeJoinSuggestion.targetResourceName || "")
      ) {
        setExecError(
          new VistaQueryError(
            "DUCKDB_SQL_ERROR",
            "Cargando metadatos del dataset a cruzar; inténtalo de nuevo en un instante."
          )
        );
        return;
      }
      if (isRestrictedNode(rightDatasetInfo.node)) {
        setExecError(
          new VistaQueryError(
            "SECURITY_BLOCKED",
            `${rightDatasetInfo.node.node_key} es restringido; cruce bloqueado.`
          )
        );
        return;
      }
    }

    setPendingShareConfirm(false);
    setRunning(true);
    setExecError(null);
    setResult(null);
    try {
      if (activeJoinSuggestion && rightDatasetInfo) {
        const leftTbl = safeSqlTableName(datasetInfo.node.bundle_slug, "left_dataset");
        let rightTbl = safeSqlTableName(rightDatasetInfo.node.bundle_slug, "right_dataset");
        if (rightTbl === leftTbl) rightTbl = `${rightTbl}_right`;

        const tables: TableSourceSpec[] = [
          {
            tableName: leftTbl,
            remoteUrl: datasetInfo.remoteUrl || undefined,
            preview: datasetInfo.preview,
            catalogAllowedUrls: datasetInfo.allowedUrls,
          },
          {
            tableName: rightTbl,
            remoteUrl: rightDatasetInfo.remoteUrl || undefined,
            preview: rightDatasetInfo.preview,
            catalogAllowedUrls: rightDatasetInfo.allowedUrls,
          },
        ];

        if (activeJoinSuggestion.leftCrosswalkNodeKey) {
          tables.push({
            tableName: "cw_left",
            preview: cwPreviews.get(activeJoinSuggestion.leftCrosswalkNodeKey) || null,
            catalogAllowedUrls: new Set(),
          });
        }
        if (activeJoinSuggestion.rightCrosswalkNodeKey) {
          tables.push({
            tableName: "cw_right",
            preview: cwPreviews.get(activeJoinSuggestion.rightCrosswalkNodeKey) || null,
            catalogAllowedUrls: new Set(),
          });
        }

        const res = await runSandboxedQuery({
          sql: spec.sql,
          tables,
          maxRemoteBytes: catalog.config.vistas.max_remote_bytes,
          timeoutMs: catalog.config.vistas.query_timeout_ms,
          maxRows: catalog.config.vistas.max_rows,
        });
        if (!isMountedRef.current) return;
        setResult(res);
        syncChartFields(res.columns);
      } else {
        const res = await runSandboxedQuery({
          sql: spec.sql,
          tableName: datasetInfo.tableName,
          remoteUrl: datasetInfo.remoteUrl || undefined,
          preview: datasetInfo.preview,
          catalogAllowedUrls: datasetInfo.allowedUrls,
          maxRemoteBytes: catalog.config.vistas.max_remote_bytes,
          timeoutMs: catalog.config.vistas.query_timeout_ms,
          maxRows: catalog.config.vistas.max_rows,
        });
        if (!isMountedRef.current) return;
        setResult(res);
        syncChartFields(res.columns);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      if (err instanceof VistaQueryError) setExecError(err);
      else setExecError(new VistaQueryError("DUCKDB_SQL_ERROR", (err as Error).message));
    } finally {
      if (isMountedRef.current) setRunning(false);
    }
  };

  // Auto-run ONLY for curated published views in gallery mode (NEVER for ?share= URLs!)
  useEffect(() => {
    if (
      mode !== "gallery" ||
      sharedParam ||
      pendingShareConfirm ||
      !activeViewKey ||
      loadedViewKey !== activeViewKey ||
      !datasetInfo ||
      !spec.sql.trim()
    ) {
      return;
    }
    if (spec.sourceNodeKey && datasetInfo.node.node_key !== spec.sourceNodeKey) {
      return;
    }
    if (selectedJoinPair || spec.joinNodeKey) {
      if (
        !activeJoinSuggestion ||
        !activeJoinSuggestion.strictAllowed ||
        !rightDatasetInfo ||
        datasetInfo.node.node_key !== activeJoinSuggestion.sourceNodeKey ||
        rightDatasetInfo.node.node_key !== activeJoinSuggestion.targetNodeKey ||
        datasetInfo.resourceName !== (activeJoinSuggestion.sourceResourceName || "") ||
        rightDatasetInfo.resourceName !== (activeJoinSuggestion.targetResourceName || "")
      ) {
        return;
      }
    }
    void executeView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mode,
    sharedParam,
    pendingShareConfirm,
    activeViewKey,
    loadedViewKey,
    spec.sql,
    spec.sourceNodeKey,
    spec.joinNodeKey,
    selectedJoinPair,
    datasetInfo?.node.node_key,
    datasetInfo?.resourceName,
    rightDatasetInfo?.node.node_key,
    rightDatasetInfo?.resourceName,
    activeJoinSuggestion?.targetNodeKey,
    activeJoinSuggestion?.strictAllowed,
  ]);

  const applyVisualChart = () => {
    if (!xField || !yField) return;
    const vegaObj: Record<string, unknown> = {
      $schema: "https://vega.github.io/schema/vega-lite/v5.json",
      description: spec.title,
      data: { name: "table" },
      mark: { type: chartType, tooltip: true },
      encoding: {
        x: { field: xField, type: "nominal", title: xField },
        y: { field: yField, type: "quantitative", title: yField },
        ...(colorField ? { color: { field: colorField, type: "nominal" } } : {}),
      },
    };
    setSpec((prev) => ({ ...prev, vegaLite: JSON.stringify(vegaObj, null, 2) }));
    setActiveOutputTab("chart");
  };

  const exportSpecSnapshot = (): ParsedViewSpec => ({
    ...spec,
    sourceNodeKey: selectedDatasetKey,
    joinNodeKey: activeJoinSuggestion?.targetNodeKey ?? (selectedJoinPair ? spec.joinNodeKey : undefined),
    joinOn: activeJoinSuggestion?.classification ?? (selectedJoinPair ? spec.joinOn : undefined),
    sourceUrl: datasetInfo?.remoteUrl || "",
  });

  const handleCopyMarkdown = async () => {
    const md = serializeViewToOdknMarkdown(exportSpecSnapshot(), catalog.config.site_title);
    await navigator.clipboard.writeText(md);
    if (!isMountedRef.current) return;
    setCopiedMd(true);
    setStatusMessage(
      `Markdown ODKN copiado. Guárdalo en knowledge/bundles/${datasetInfo?.node.bundle_slug || "<bundle>"}/views/mi_vista.md`
    );
    setTimeout(() => {
      if (isMountedRef.current) setCopiedMd(false);
    }, 2000);
  };

  const handleDownloadMarkdown = () => {
    const md = serializeViewToOdknMarkdown(exportSpecSnapshot(), catalog.config.site_title);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vista.md";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCsv = () => {
    if (!result || result.columns.length === 0) return;
    const esc = (v: unknown): string => {
      const s = v === null || v === undefined ? "" : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      result.columns.map(esc).join(","),
      ...result.rows.map((r) => result.columns.map((c) => esc(r[c])).join(",")),
    ];
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (datasetInfo?.node.bundle_slug || "datos-bolivia").replace(/[^a-zA-Z0-9_-]/g, "_");
    a.href = url;
    a.download = `${slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleShareUrl = async () => {
    try {
      const encoded = await encodeShareState(
        exportSpecSnapshot(),
        catalog.config.vistas.max_share_url_bytes
      );
      if (!isMountedRef.current) return;
      lastHydratedShareRef.current = encoded;
      const next = new URLSearchParams();
      next.set("share", encoded);
      setParams(next, { replace: true });
      await navigator.clipboard.writeText(window.location.href);
      if (!isMountedRef.current) return;
      setStatusMessage(
        "Enlace compartido copiado al portapapeles (requerirá confirmación al abrirse externamente)."
      );
    } catch (err) {
      if (isMountedRef.current) setStatusMessage((err as Error).message);
    }
  };

  const hasGeoOutput = Boolean(
    spec.geojson.trim() ||
      (result &&
        result.columns.some((c) => /^(lat|latitud|latitude)$/i.test(c)) &&
        result.columns.some((c) => /^(lon|lng|longitud|longitude)$/i.test(c)))
  );

  const nonBijectiveWarnings = useMemo(() => {
    const warns: string[] = [];
    if (activeJoinSuggestion && activeJoinSuggestion.nonBijectiveCardinalities.length > 0) {
      warns.push(
        `Crosswalk ${activeJoinSuggestion.crosswalkTitle || activeJoinSuggestion.crosswalkNodeKey} declara cardinalidad no biyectiva (${activeJoinSuggestion.nonBijectiveCardinalities.join(", ")}). Verifica posibles duplicaciones de filas al agregar.`
      );
    }
    for (const w of datasetInfo?.doc?.inline_crosswalk_warnings || []) {
      warns.push(
        `${w.title} (${w.non_bijective_cardinalities.join(", ")}) sobre ${w.classification_node_key}`
      );
    }
    for (const w of rightDatasetInfo?.doc?.inline_crosswalk_warnings || []) {
      warns.push(
        `${w.title} (${w.non_bijective_cardinalities.join(", ")}) sobre ${w.classification_node_key}`
      );
    }
    return Array.from(new Set(warns));
  }, [activeJoinSuggestion, datasetInfo?.doc, rightDatasetInfo?.doc]);

  const joinPendingGraph = Boolean(selectedJoinPair && (!graphLoaded || !activeJoinSuggestion || !rightDatasetInfo));

  const joinBlockedByStrictMode = Boolean(
    activeJoinSuggestion && !activeJoinSuggestion.strictAllowed && !allowCloseMatch
  );

  const launchBuilderForActiveEntity = () => {
    if (!galleryConceptSituation) return;
    const clsKey = galleryConceptSituation.classificationKey;
    const code = galleryConceptSituation.concept.code;
    // If currently inspecting a curated cross-dataset view on this classification, keep its exact pair
    if (spec.sourceNodeKey && spec.joinNodeKey && spec.joinOn === clsKey) {
      suppressNextAutoJoinSqlRef.current = false;
      setSelectedDatasetKey(spec.sourceNodeKey);
      setSelectedJoinPair(`${spec.joinNodeKey}::${clsKey}`);
      setSelectedConceptCode(code);
      setMode("builder");
      setActiveOutputTab("table");
      return;
    }
    const pairs = getJoinPairsForConcept(joinGraph, clsKey, code);
    const bestPair = pairs[0];
    if (bestPair) {
      suppressNextAutoJoinSqlRef.current = false;
      setSelectedDatasetKey(bestPair.source_node_key);
      setSelectedJoinPair(`${bestPair.target_node_key}::${clsKey}`);
      setSelectedConceptCode(code);
      setMode("builder");
      setActiveOutputTab("table");
      return;
    }
    const firstDs = galleryConceptSituation.datasets[0];
    if (firstDs) {
      setSelectedDatasetKey(firstDs.node_key);
      setSelectedJoinPair("");
      setSelectedConceptCode(code);
      setMode("builder");
    }
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-x-hidden">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-3 border-b border-[var(--dm-border)] min-w-0">
        <div className="min-w-0">
          <div className="editorial-kicker">Motor analítico opcional bajo demanda en navegador</div>
          <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)] mt-0.5">
            Laboratorio SQL
          </h1>
          <p className="text-sm text-[var(--dm-text-muted)] mt-1">
            Ejecuta consultas SQL, cruces multi-conjunto y visualizaciones personalizadas sobre muestras locales y distribuciones públicas abiertas.
          </p>
        </div>

        <div className="inline-flex flex-wrap max-w-full rounded-[3px] border border-[var(--dm-border)] bg-white p-0.5 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setSelectedJoinPair("");
              setAllowCloseMatch(false);
              setPendingShareConfirm(false);
              if (sharedParam) {
                const next = new URLSearchParams();
                if (activeViewKey) next.set("view", activeViewKey);
                if (classificationFilter) next.set("classification", classificationFilter);
                if (entityConceptFilter) next.set("concept", entityConceptFilter);
                setParams(next, { replace: true });
              }
              setMode("gallery");
            }}
            className={`px-3.5 py-1.5 rounded-[2px] transition-colors ${
              mode === "gallery"
                ? "bg-[var(--dm-primary)] text-white"
                : "text-[var(--dm-text-muted)] hover:bg-[var(--dm-surface-low)] hover:text-[var(--dm-primary)]"
            }`}
          >
            Galería ({viewNodes.length})
          </button>
          <button
            type="button"
            onClick={() => setMode("builder")}
            className={`px-3.5 py-1.5 rounded-[2px] inline-flex items-center gap-1.5 transition-colors ${
              mode === "builder"
                ? "bg-[var(--dm-primary)] text-white"
                : "text-[var(--dm-text-muted)] hover:bg-[var(--dm-surface-low)] hover:text-[var(--dm-primary)]"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Constructor
          </button>
        </div>
      </div>

      {/* Unified Discovery & Entity Filter Bar */}
      <div className="editorial-sheet px-3.5 sm:px-4 py-3 space-y-2.5 text-xs min-w-0 max-w-full overflow-x-hidden">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {mode === "gallery" && (
            <div className="inline-flex flex-wrap max-w-full rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] p-0.5 font-bold">
              {(
                [
                  ["all", "Todas"],
                  ["cross", "Cruces multi-dataset"],
                  ["single", "Dataset único"],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setViewKindFilter(val)}
                  className={`px-2.5 py-1 rounded-[2px] transition-colors cursor-pointer ${
                    viewKindFilter === val
                      ? "bg-[var(--dm-primary)] text-white"
                      : "text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}

          {entityClassifications.length > 0 && (
            <>
              <span className="font-bold text-[var(--dm-primary)] inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[var(--dm-accent)]" />
                Entidad:
              </span>
              <select
                value={classificationFilter}
                onChange={(e) => {
                  const cls = e.target.value;
                  setClassificationFilter(cls);
                  setEntityConceptFilter("");
                  setEntityFilterSearch("");
                  const next = new URLSearchParams(params);
                  if (cls) next.set("classification", cls);
                  else next.delete("classification");
                  next.delete("concept");
                  setParams(next, { replace: true });
                }}
                aria-label="Filtrar vistas por clasificación"
                className="w-full sm:w-auto sm:max-w-[260px] max-w-full min-w-0 truncate px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white text-xs"
              >
                <option value="">Todas las clasificaciones</option>
                {entityClassifications.map((cls) => (
                  <option key={cls.key} value={cls.key}>
                    {cls.shortLabel} ({cls.viewCount} vistas)
                  </option>
                ))}
              </select>

              {classificationFilter && (
                <>
                  <input
                    type="search"
                    value={entityFilterSearch}
                    onChange={(e) => setEntityFilterSearch(e.target.value)}
                    placeholder={`Buscar ${shortClassificationLabel(
                      classificationFilter,
                      joinGraph?.classifications?.[classificationFilter]?.title
                    ).toLowerCase()}...`}
                    aria-label="Buscar entidad específica en Explorador"
                    className="w-full sm:w-44 max-w-full min-w-0 px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs focus:outline-none focus:border-[var(--dm-interactive)]"
                  />
                  <select
                    value={entityConceptFilter}
                    onChange={(e) => {
                      const code = e.target.value;
                      setEntityConceptFilter(code);
                      setSelectedConceptCode(code);
                      const next = new URLSearchParams(params);
                      next.set("classification", classificationFilter);
                      if (code) next.set("concept", code);
                      else next.delete("concept");
                      setParams(next, { replace: true });
                    }}
                    aria-label="Seleccionar entidad específica"
                    className="w-full sm:w-auto sm:max-w-[220px] max-w-full min-w-0 truncate px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white text-xs"
                  >
                    <option value="">
                      Todos ({joinGraph?.classifications?.[classificationFilter]?.concepts.length ?? 0})
                    </option>
                    {galleryConceptCandidates.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.canonical_name} ({c.code})
                      </option>
                    ))}
                  </select>
                </>
              )}
            </>
          )}

          {availableAuthors.length > 0 && (
            <>
              <select
                value={authorFilter}
                onChange={(e) => setAuthorFilter(e.target.value)}
                aria-label="Filtrar por autor o institución"
                className="w-full sm:w-auto sm:max-w-[260px] max-w-full min-w-0 truncate px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white text-xs"
              >
                <option value="">Todas las instituciones</option>
                {availableAuthors.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label="Filtrar por rol"
                className="w-full sm:w-auto sm:max-w-[200px] max-w-full min-w-0 truncate px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white text-xs"
              >
                <option value="">Todos los roles</option>
                <option value="publisher">Publicador</option>
                <option value="curator">Curador</option>
                <option value="contributor">Contribuidor</option>
                <option value="custodian">Custodio</option>
              </select>
            </>
          )}

          {(authorFilter ||
            roleFilter ||
            classificationFilter ||
            entityConceptFilter ||
            viewKindFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setAuthorFilter("");
                setRoleFilter("");
                setClassificationFilter("");
                setEntityConceptFilter("");
                setEntityFilterSearch("");
                setViewKindFilter("all");
                const next = new URLSearchParams(params);
                next.delete("classification");
                next.delete("concept");
                setParams(next, { replace: true });
              }}
              className="text-[var(--dm-interactive)] font-bold hover:underline"
            >
              Limpiar filtros
            </button>
          )}
        </div>

        {/* Active Entity Context Banner in Explorador */}
        {galleryConceptSituation && (
          <div className="pt-2.5 border-t border-[var(--dm-border-subtle)] flex flex-wrap items-center justify-between gap-2 bg-[var(--dm-surface-low)] -mx-4 -mb-3 px-4 py-2.5 min-w-0">
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold text-[var(--dm-primary)]">
                Situación activa: {galleryConceptSituation.concept.label}{" "}
                <span className="font-mono font-normal text-[var(--dm-text-subtle)]">
                  ({galleryConceptSituation.concept.code})
                </span>
              </div>
              <div className="text-[11px] text-[var(--dm-text-muted)]">
                Presente en {galleryConceptSituation.counts.totalDatasets} dataset(s) (
                {galleryConceptSituation.counts.observedDatasets} observados ·{" "}
                {galleryConceptSituation.counts.declaredDatasets} declarados) y{" "}
                {galleryConceptSituation.counts.totalViews} vista(s) curadas.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {galleryConceptSituation.datasets.length >= 1 && (
                <button
                  type="button"
                  onClick={launchBuilderForActiveEntity}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white font-bold cursor-pointer"
                >
                  <GitMerge className="w-3.5 h-3.5" />
                  Cruzar / filtrar en Constructor
                </button>
              )}
              <Link
                to={`/catalogo?tab=cruces&classification=${encodeURIComponent(
                  galleryConceptSituation.classificationKey
                )}&concept=${encodeURIComponent(galleryConceptSituation.concept.code)}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] font-bold"
              >
                <Filter className="w-3 h-3" />
                Ver en Catálogo
              </Link>
            </div>
          </div>
        )}
      </div>

      {pendingShareConfirm && (
        <div className="rounded-[3px] border border-[#e8cfa5] bg-[var(--dm-warn-soft)] p-4 space-y-2 text-xs text-[var(--dm-warn)]">
          <div className="font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            Consulta importada desde enlace compartido — confirmación requerida
          </div>
          <p>
            Por seguridad, el portal no ejecuta automáticamente consultas SQL ni gráficas provenientes de enlaces externos. Revisa el código debajo y pulsa <strong>Confirmar y ejecutar</strong> si confías en su origen.
          </p>
          <button
            type="button"
            onClick={() => void executeView()}
            disabled={running || joinPendingGraph || joinBlockedByStrictMode}
            className="px-3 py-1.5 rounded-[3px] bg-[var(--dm-warn)] hover:opacity-95 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {joinPendingGraph ? "Cargando cruce..." : "Confirmar y ejecutar"}
          </button>
        </div>
      )}

      {mode === "gallery" && (
        viewNodes.length === 0 ? (
          <div className="editorial-sheet border-dashed p-8 text-center space-y-3 text-sm text-[var(--dm-text-muted)]">
            <p>No hay vistas curadas que coincidan con los filtros activos.</p>
            {galleryConceptSituation && (
              <button
                type="button"
                onClick={launchBuilderForActiveEntity}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[3px] bg-[var(--dm-interactive)] text-white text-xs font-bold cursor-pointer"
              >
                <GitMerge className="w-3.5 h-3.5" />
                Generar cruce en Constructor para {galleryConceptSituation.concept.label}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 min-w-0">
            {viewNodes.map((vn) => {
              const active = activeViewKey === vn.node_key;
              const viewBadges = getClassificationBadgesForView(joinGraph, vn.node_key);
              const cross = isViewCrossDataset(vn.node_key);
              return (
                <button
                  key={vn.node_key}
                  type="button"
                  onClick={() => {
                    setActiveViewKey(vn.node_key);
                    setSelectedJoinPair("");
                    setPendingShareConfirm(false);
                    const next = new URLSearchParams();
                    next.set("view", vn.node_key);
                    if (classificationFilter) next.set("classification", classificationFilter);
                    if (entityConceptFilter) next.set("concept", entityConceptFilter);
                    setParams(next, { replace: true });
                  }}
                  className={`text-left editorial-sheet p-4 transition-all cursor-pointer min-w-0 max-w-full ${
                    active
                      ? "border-[var(--dm-primary)] border-t-2 border-t-[var(--dm-accent)] bg-white"
                      : "bg-[#fcfbf8] hover:bg-white hover:border-[var(--dm-primary)]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-mono text-[var(--dm-text-subtle)]">
                      {vn.bundle_slug}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {cross && (
                        <span className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] text-[10px] font-bold uppercase">
                          Cruce
                        </span>
                      )}
                      {viewBadges.slice(0, 1).map((b) => (
                        <span
                          key={b.classificationKey}
                          className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] text-[var(--dm-primary)] text-[10px] font-semibold"
                        >
                          {b.shortLabel}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="font-editorial font-semibold text-base text-[var(--dm-primary)] mt-1 leading-snug">
                    {vn.title}
                  </div>
                  <div className="text-xs text-[var(--dm-text-muted)] line-clamp-2 mt-1">
                    {vn.summary}
                  </div>
                </button>
              );
            })}
          </div>
        )
      )}

      {mode === "builder" && (
        <section className="editorial-sheet p-4 sm:p-5 space-y-4 min-w-0 max-w-full overflow-x-hidden">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
            <label className="block space-y-1 text-xs min-w-0">
              <span className="font-semibold text-[var(--dm-primary)]">Título de la consulta</span>
              <input
                type="text"
                value={spec.title}
                onChange={(e) => setSpec((p) => ({ ...p, title: e.target.value }))}
                className="w-full max-w-full min-w-0 px-3 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-sm"
              />
            </label>

            <label className="block space-y-1 text-xs min-w-0">
              <span className="font-semibold text-[var(--dm-primary)]">Conjunto de datos fuente</span>
              <select
                value={selectedDatasetKey}
                onChange={(e) => {
                  const key = e.target.value;
                  suppressNextAutoJoinSqlRef.current = false;
                  setSelectedDatasetKey(key);
                  setSelectedJoinPair("");
                  setSelectedConceptCode("");
                  setAllowCloseMatch(false);
                  if (sharedParam) setParams(new URLSearchParams(), { replace: true });
                  setSpec((p) => ({
                    ...p,
                    sourceNodeKey: key,
                    joinNodeKey: undefined,
                    joinOn: undefined,
                    sql: `-- source: ${key}\nSELECT * FROM dataset LIMIT 200;`,
                  }));
                }}
                className="w-full max-w-full min-w-0 truncate px-3 py-2 rounded-[3px] border border-[var(--dm-border)] text-sm bg-white"
              >
                {datasetNodes.map((dn) => (
                  <option key={dn.node_key} value={dn.node_key}>
                    {dn.bundle_slug} · {dn.title}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Primary SQL & Vega-Lite editors + Ejecutar controls placed ABOVE async joinSuggestions so mobile 390x844 never shifts mid-click */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
            <label className="block space-y-1 text-xs min-w-0">
              <span className="font-semibold text-[var(--dm-primary)] flex items-center gap-1.5">
                <Code2 className="w-3.5 h-3.5" /> Consulta SQL
              </span>
              <textarea
                rows={7}
                value={spec.sql}
                onChange={(e) => setSpec((p) => ({ ...p, sql: e.target.value }))}
                aria-label="Consulta SQL"
                className="w-full max-w-full min-w-0 p-3 rounded-[3px] border border-[#1d4e6e] font-mono text-xs bg-[#142030] text-[#f2f0e9]"
              />
            </label>

            <label className="block space-y-1 text-xs min-w-0">
              <span className="font-semibold text-[var(--dm-primary)] flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5" /> Especificación gráfica Vega-Lite (JSON)
              </span>
              <textarea
                rows={7}
                value={spec.vegaLite}
                onChange={(e) => setSpec((p) => ({ ...p, vegaLite: e.target.value }))}
                placeholder='{"mark": "bar", "encoding": {"x": {"field": "col1", "type": "nominal"}, "y": {"field": "col2", "type": "quantitative"}}}'
                className="w-full max-w-full min-w-0 p-3 rounded-[3px] border border-[#1d4e6e] font-mono text-xs bg-[#142030] text-[#f2f0e9]"
              />
            </label>
          </div>

          {result && result.columns.length > 0 && (
            <div className="rounded-[3px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] p-3 flex flex-wrap items-end gap-3 text-xs min-w-0">
              <label className="space-y-1 min-w-0 max-w-full">
                <span className="block text-[var(--dm-text-muted)] font-medium">Tipo de gráfica</span>
                <select
                  value={chartType}
                  onChange={(e) => setChartType(e.target.value as typeof chartType)}
                  className="w-full sm:w-auto sm:max-w-[220px] max-w-full min-w-0 truncate px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white"
                >
                  <option value="bar">Barras</option>
                  <option value="line">Líneas</option>
                  <option value="point">Dispersión</option>
                  <option value="area">Área</option>
                </select>
              </label>
              <label className="space-y-1 min-w-0 max-w-full">
                <span className="block text-[var(--dm-text-muted)] font-medium">Eje X</span>
                <select
                  value={xField}
                  onChange={(e) => setXField(e.target.value)}
                  className="w-full sm:w-auto sm:max-w-[220px] max-w-full min-w-0 truncate px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white"
                >
                  {result.columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 min-w-0 max-w-full">
                <span className="block text-[var(--dm-text-muted)] font-medium">Eje Y</span>
                <select
                  value={yField}
                  onChange={(e) => setYField(e.target.value)}
                  className="w-full sm:w-auto sm:max-w-[220px] max-w-full min-w-0 truncate px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white"
                >
                  {result.columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 min-w-0 max-w-full">
                <span className="block text-[var(--dm-text-muted)] font-medium">Color (opcional)</span>
                <select
                  value={colorField}
                  onChange={(e) => setColorField(e.target.value)}
                  className="w-full sm:w-auto sm:max-w-[220px] max-w-full min-w-0 truncate px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white"
                >
                  <option value="">Ninguno</option>
                  {result.columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={applyVisualChart}
                className="px-3 py-1.5 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white font-bold cursor-pointer"
              >
                Aplicar gráfica
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--dm-border-subtle)]">
            <button
              type="button"
              onClick={() => void executeView()}
              disabled={running || joinBlockedByStrictMode}
              className="px-4 py-2 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? "Ejecutando consulta..." : "Ejecutar consulta"}
            </button>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                className="px-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedMd ? (
                  <Check className="w-3.5 h-3.5 text-[var(--dm-success)]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                Copiar ficha .md
              </button>
              <button
                type="button"
                onClick={handleDownloadMarkdown}
                className="px-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Descargar .md
              </button>
              <button
                type="button"
                onClick={() => void handleShareUrl()}
                className="px-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Compartir enlace
              </button>
            </div>
          </div>

          {statusMessage && (
            <div className="text-xs text-[var(--dm-primary)] bg-[var(--dm-accent-soft)] border border-[var(--dm-border)] rounded-[3px] px-3 py-2 break-words min-w-0">
              {statusMessage}
            </div>
          )}

          {datasetInfo && !datasetInfo.corsOk && (
            <div className="rounded-[3px] border border-[#e8cfa5] bg-[var(--dm-warn-soft)] p-3 text-xs text-[var(--dm-warn)]">
              <strong>Aviso de origen ({datasetInfo.node.bundle_slug}):</strong>{" "}
              {datasetInfo.corsNote || "Esta distribución remota puede requerir descarga desde terminal."}
            </div>
          )}

          {rightDatasetInfo && !rightDatasetInfo.corsOk && (
            <div className="rounded-[3px] border border-[#e8cfa5] bg-[var(--dm-warn-soft)] p-3 text-xs text-[var(--dm-warn)]">
              <strong>Aviso de origen ({rightDatasetInfo.node.bundle_slug}):</strong>{" "}
              {rightDatasetInfo.corsNote || "Esta distribución remota puede requerir descarga desde terminal."}
            </div>
          )}

          {nonBijectiveWarnings.length > 0 && (
            <div className="rounded-[3px] border border-[#e8cfa5] bg-[var(--dm-warn-soft)] p-3 space-y-1 text-xs text-[var(--dm-warn)]">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                Advertencia de cardinalidad no biyectiva
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {nonBijectiveWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {joinSuggestions.length > 0 && (
            <div className="rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] p-3.5 sm:p-4 space-y-3 min-w-0 max-w-full overflow-x-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <label className="text-xs font-semibold text-[var(--dm-primary)] flex items-center gap-1.5 min-w-0">
                  <GitMerge className="w-3.5 h-3.5 text-[var(--dm-accent)] shrink-0" />
                  Cruzar con otro conjunto ({joinSuggestions.length} sugeridos)
                </label>
                {activeJoinSuggestion && (
                  <span className="text-[11px] font-mono text-[var(--dm-text-muted)] break-all min-w-0">
                    {activeJoinSuggestion.sourceField} ↔ {activeJoinSuggestion.targetField} ·{" "}
                    {activeJoinSuggestion.classification}
                  </span>
                )}
              </div>

              <select
                value={selectedJoinPair}
                onChange={(e) => {
                  const val = e.target.value;
                  suppressNextAutoJoinSqlRef.current = false;
                  setSelectedJoinPair(val);
                  setSelectedConceptCode("");
                  setAllowCloseMatch(false);
                  if (sharedParam) setParams(new URLSearchParams(), { replace: true });
                  if (!val) {
                    setSpec((p) => ({
                      ...p,
                      joinNodeKey: undefined,
                      joinOn: undefined,
                      sql: `-- source: ${selectedDatasetKey}\nSELECT * FROM dataset LIMIT 200;`,
                    }));
                  }
                }}
                className="w-full max-w-full min-w-0 truncate px-3 py-2 rounded-[3px] border border-[var(--dm-border)] text-sm bg-white"
              >
                <option value="">Sin cruce (conjunto único)</option>
                {joinSuggestions.map((s) => {
                  const tag =
                    s.mode === "exact"
                      ? "Código oficial exacto"
                      : s.mode === "crosswalk"
                        ? "Armonizado por pasarela"
                        : "Correspondencia aproximada";
                  return (
                    <option
                      key={`${s.targetNodeKey}::${s.classification}`}
                      value={`${s.targetNodeKey}::${s.classification}`}
                    >
                      {s.targetBundleSlug} · {s.targetTitle} [{tag} · {s.classification}]
                    </option>
                  );
                })}
              </select>

              {activeJoinSuggestion && !activeJoinSuggestion.strictAllowed && (
                <div className="rounded-[3px] border border-[#e8cfa5] bg-[var(--dm-warn-soft)] p-3 space-y-2 text-xs text-[var(--dm-warn)]">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Cruce aproximado sin pasarela verificada
                  </div>
                  <p>
                    Las claves comparadas no cuentan con equivalencia exacta ni pasarela verificada del mismo tipo de dato. Activa la casilla si deseas ejecutarlo manualmente bajo tu criterio.
                  </p>
                  <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowCloseMatch}
                      onChange={(e) => setAllowCloseMatch(e.target.checked)}
                      className="rounded-[2px]"
                    />
                    Permitir cruce por correspondencia aproximada
                  </label>
                </div>
              )}

              {activeJoinSuggestion && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-[var(--dm-border)] bg-white px-3 py-2 text-xs">
                  <div>
                    <span className="font-bold text-[var(--dm-primary)]">
                      Estrategia de cruce:
                    </span>{" "}
                    <span className="text-[var(--dm-text-muted)]">
                      {joinStrategy === "aggregated"
                        ? "Pre-agrega cada fuente por concepto para comparar 1:1 sin duplicar filas."
                        : "Une registros fila a fila."}
                    </span>
                  </div>
                  <div className="inline-flex rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] p-0.5 text-[11px] font-bold shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        suppressNextAutoJoinSqlRef.current = false;
                        setJoinStrategy("aggregated");
                      }}
                      className={`px-2.5 py-1 rounded-[2px] transition cursor-pointer ${
                        joinStrategy === "aggregated"
                          ? "bg-[var(--dm-interactive)] text-white"
                          : "text-[var(--dm-primary)] hover:bg-white"
                      }`}
                    >
                      Agrupado por entidad
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        suppressNextAutoJoinSqlRef.current = false;
                        setJoinStrategy("raw");
                      }}
                      className={`px-2.5 py-1 rounded-[2px] transition cursor-pointer ${
                        joinStrategy === "raw"
                          ? "bg-[var(--dm-primary)] text-white"
                          : "text-[var(--dm-primary)] hover:bg-white"
                      }`}
                    >
                      Filas crudas
                    </button>
                  </div>
                </div>
              )}

              {activeJoinSuggestion && activeJoinSuggestion.mode === "crosswalk" && (
                <div className="text-xs text-[var(--dm-primary)] bg-[var(--dm-interactive-soft)] border border-[#bfd1f7] rounded-[3px] px-3 py-2">
                  Cruce verificado de 2 pasos mediante pasarela de armonización{" "}
                  <strong>{activeJoinSuggestion.crosswalkTitle}</strong>.
                </div>
              )}

              {activeJoinSuggestion && sharedConceptOptions.length > 0 && (
                <div className="rounded-[3px] border border-[var(--dm-border)] bg-white p-3 space-y-2 min-w-0 max-w-full">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[var(--dm-primary)]">
                      Entidad compartida (sin memorizar códigos)
                    </label>
                    <span className="text-[11px] text-[var(--dm-text-muted)]">
                      Filtra ambos conjuntos por código canónico
                    </span>
                  </div>
                  {sharedConceptOptions.length > 20 && (
                    <input
                      type="search"
                      value={builderConceptSearch}
                      onChange={(e) => setBuilderConceptSearch(e.target.value)}
                      placeholder="Buscar municipio, departamento o código..."
                      aria-label="Buscar concepto compartido en constructor"
                      className="w-full max-w-full min-w-0 px-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] focus:bg-white text-xs"
                    />
                  )}
                  <select
                    value={selectedConceptCode}
                    onChange={(e) => {
                      suppressNextAutoJoinSqlRef.current = false;
                      setSelectedConceptCode(e.target.value);
                    }}
                    aria-label="Filtrar cruce por concepto compartido"
                    className="w-full max-w-full min-w-0 truncate px-3 py-2 rounded-[3px] border border-[var(--dm-border)] text-sm bg-white"
                  >
                    <option value="">
                      Todas las entidades compartidas ({sharedConceptOptions.length})
                    </option>
                    {filteredBuilderConceptOptions.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label} ({c.code})
                      </option>
                    ))}
                  </select>
                  {activeSharedConcept && (
                    <div className="text-[11px] text-[var(--dm-text-muted)] flex flex-wrap items-center gap-1.5">
                      <span>Unificado automáticamente:</span>
                      {activeSharedConcept.aliases.map((al) => (
                        <span
                          key={al}
                          className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] font-mono text-[var(--dm-primary)]"
                        >
                          {al}
                        </span>
                      ))}
                      <span>→</span>
                      <strong className="text-[var(--dm-interactive)]">
                        {activeSharedConcept.label}
                      </strong>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Publication paper frame */}
      {!(mode === "gallery" && viewNodes.length === 0) && (
      <section className="editorial-chart-frame overflow-hidden min-w-0 max-w-full">
        {/* Paper Header */}
        <div className="px-4 sm:px-7 pt-6 pb-4 border-b border-[var(--dm-border-subtle)] flex items-start justify-between gap-4 min-w-0">
          <div className="space-y-1 min-w-0">
            <h2 className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] leading-tight">
              {spec.title}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--dm-text-muted)]">
              {datasetInfo ? datasetInfo.node.title : selectedDatasetKey}
              {rightDatasetInfo ? ` × ${rightDatasetInfo.node.title}` : ""}
              {activeJoinSuggestion ? ` · Clasificador: ${activeJoinSuggestion.classification}` : ""}
            </p>
          </div>
          <div className="hidden sm:block text-right shrink-0">
            <div className="font-editorial text-xs font-bold tracking-tight text-[var(--dm-primary)]">
              {catalog.config.site_title}
            </div>
            <div className="text-[10px] uppercase tracking-widest text-[var(--dm-text-subtle)]">
              Laboratorio SQL
            </div>
          </div>
        </div>

        {/* Paper Canvas Body */}
        <div className="px-4 sm:px-7 py-5 bg-white min-w-0">
          {running && (
            <div className="py-12 text-center text-sm text-[var(--dm-text-muted)]">
              Inicializando motor DuckDB-WASM (single-thread) y ejecutando consulta...
            </div>
          )}

          {execError && (
            <div className="rounded-[3px] border border-[#e6bfb2] bg-[var(--dm-danger-soft)] p-4 space-y-2 text-xs text-[var(--dm-danger)] min-w-0 max-w-full break-words">
              <div className="font-bold">
                Error [{execError.kind}]: {execError.message}
              </div>
              {execError.cliFallback && (
                <div className="space-y-1">
                  <span>Alternativa local en terminal:</span>
                  <pre className="p-2.5 rounded-[2px] bg-[#142030] text-[#f2f0e9] overflow-x-auto">
                    <code>{execError.cliFallback}</code>
                  </pre>
                </div>
              )}
            </div>
          )}

          {!running && !execError && (
            <>
              {activeOutputTab === "chart" && spec.vegaLite.trim() && result && (
                <Suspense
                  fallback={
                    <div className="p-6 text-center text-xs text-[var(--dm-text-muted)]">
                      Inicializando motor gráfico Vega-Lite...
                    </div>
                  }
                >
                  <VegaChart specText={spec.vegaLite} rows={result.rows} />
                </Suspense>
              )}

              {activeOutputTab === "map" && hasGeoOutput && (
                <Suspense
                  fallback={
                    <div className="p-6 text-center text-xs text-[var(--dm-text-muted)]">
                      Inicializando motor cartográfico Leaflet...
                    </div>
                  }
                >
                  <LeafletMap
                    mapConfig={catalog.config.map}
                    geojsonText={spec.geojson}
                    rows={result?.rows || []}
                  />
                </Suspense>
              )}

              {activeOutputTab === "table" && result && (
                <div className="overflow-x-auto border-y border-[var(--dm-border)] max-h-[420px] overflow-y-auto">
                  <table className="w-full text-xs tabular-nums">
                    <thead className="bg-[var(--dm-surface-low)] sticky top-0 border-b border-[var(--dm-border)]">
                      <tr>
                        {result.columns.map((c) => (
                          <th
                            key={c}
                            className="text-left px-3 py-2 font-bold text-[var(--dm-primary)] whitespace-nowrap"
                          >
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                      {result.rows.slice(0, 100).map((r, i) => (
                        <tr key={i} className="hover:bg-[#fbfaf6]">
                          {result.columns.map((c) => (
                            <td
                              key={c}
                              className="px-3 py-1.5 text-[var(--dm-text)] whitespace-nowrap max-w-xs truncate"
                            >
                              {String(r[c] ?? "")}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>

        {/* Provenance & Citation Footnote (OWID style) */}
        <div className="px-4 sm:px-7 py-2.5 bg-white border-t border-[var(--dm-border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--dm-text-muted)] min-w-0">
          <div className="min-w-0 break-words">
            <strong>Fuente:</strong>{" "}
            <span className="font-mono">{datasetInfo?.node.node_key || selectedDatasetKey}</span>
            {rightDatasetInfo && (
              <>
                {" "}× <span className="font-mono">{rightDatasetInfo.node.node_key}</span>
              </>
            )}
            {" · "}
            {catalog.config.site_title}
          </div>
          {result && (
            <div className="tabular-nums flex items-center gap-2">
              <span>
                {result.rowCount} filas · {result.elapsedMs} ms
              </span>
              {result.truncatedPreview && (
                <span className="px-2 py-0.5 rounded-[2px] bg-[var(--dm-warn-soft)] text-[var(--dm-warn)] font-bold">
                  Muestra truncada
                </span>
              )}
            </div>
          )}
        </div>

        {/* Bottom Tab & Export Chrome */}
        <div className="bg-[var(--dm-surface-low)] border-t border-[var(--dm-border)] px-3 sm:px-5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-stretch text-xs">
            {spec.vegaLite.trim() && (
              <button
                type="button"
                onClick={() => setActiveOutputTab("chart")}
                className={`px-3.5 py-2.5 inline-flex items-center gap-1.5 transition-colors border-t-2 -mt-[1px] ${
                  activeOutputTab === "chart"
                    ? "bg-white border-[var(--dm-accent)] text-[var(--dm-primary)] font-bold"
                    : "border-transparent text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" /> Gráfica
              </button>
            )}
            {hasGeoOutput && (
              <button
                type="button"
                onClick={() => setActiveOutputTab("map")}
                className={`px-3.5 py-2.5 inline-flex items-center gap-1.5 transition-colors border-t-2 -mt-[1px] ${
                  activeOutputTab === "map"
                    ? "bg-white border-[var(--dm-accent)] text-[var(--dm-primary)] font-bold"
                    : "border-transparent text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" /> Mapa
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveOutputTab("table")}
              className={`px-3.5 py-2.5 inline-flex items-center gap-1.5 transition-colors border-t-2 -mt-[1px] ${
                activeOutputTab === "table"
                  ? "bg-white border-[var(--dm-accent)] text-[var(--dm-primary)] font-bold"
                  : "border-transparent text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> Tabla
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 py-1.5 text-[11px] font-medium">
            {result && result.rows.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-primary)] text-[var(--dm-primary)] inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" /> CSV
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-primary)] text-[var(--dm-primary)] inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" /> Ficha .md
            </button>
            <button
              type="button"
              onClick={() => void handleShareUrl()}
              className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-primary)] text-[var(--dm-primary)] inline-flex items-center gap-1"
            >
              <Share2 className="w-3 h-3" /> Compartir
            </button>
          </div>
        </div>
      </section>
      )}
    </div>
  );
}
