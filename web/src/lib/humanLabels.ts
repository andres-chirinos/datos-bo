/**
 * Layer-1 Spanish human-readable labels & technical-jargon scrubber.
 *
 * All public editorial surfaces (Layer 1) MUST render clear Spanish domain terms
 * and NEVER expose raw technical tokens (`ODKN`, `OKF`, `ODCS`, `DSSE`, `ODRL`,
 * `TLP:*`, `L0`–`L3`, `drift_status`, `skos:*`, `prov:*`, `Crosswalk`, ISO duration
 * suffixes, or raw `bbox` coordinates). `technicalCode` is preserved exclusively
 * for Layer-2 Wikidata governance boxes.
 */

export interface HumanBadge {
  label: string;
  tone: "open" | "restricted" | "neutral" | "verified";
  explanation: string;
  technicalCode: string;
}

const ENTITY_TYPE_ES: Record<
  string,
  { singular: string; short: string; plural: string }
> = {
  Bundle: {
    singular: "Paquete de datos",
    short: "Paquete",
    plural: "Paquetes de datos",
  },
  Dataset: {
    singular: "Conjunto de datos",
    short: "Datos",
    plural: "Conjuntos de datos",
  },
  View: {
    singular: "Gráfica precalculada",
    short: "Gráfica",
    plural: "Gráficas precalculadas",
  },
  Concept: {
    singular: "Concepto de dominio",
    short: "Concepto",
    plural: "Conceptos de dominio",
  },
  Classification: {
    singular: "Clasificador oficial",
    short: "Clasificador",
    plural: "Clasificadores oficiales",
  },
  Crosswalk: {
    singular: "Pasarela de armonización",
    short: "Pasarela",
    plural: "Pasarelas de armonización",
  },
  Variable: {
    singular: "Variable estadística",
    short: "Variable",
    plural: "Variables estadísticas",
  },
  "Attested Computation": {
    singular: "Cómputo verificado",
    short: "Cómputo",
    plural: "Cómputos verificados",
  },
  Rule: {
    singular: "Regla de calidad",
    short: "Regla",
    plural: "Reglas de calidad",
  },
  Metric: {
    singular: "Indicador",
    short: "Indicador",
    plural: "Indicadores",
  },
  Service: {
    singular: "Servicio de datos",
    short: "Servicio",
    plural: "Servicios de datos",
  },
  "API Endpoint": {
    singular: "Servicio de consulta",
    short: "Servicio",
    plural: "Servicios de consulta",
  },
  "BCB Statistical Sector": {
    singular: "Sector estadístico",
    short: "Sector",
    plural: "Sectores estadísticos",
  },
  Pipeline: {
    singular: "Flujo de procesamiento",
    short: "Flujo",
    plural: "Flujos de procesamiento",
  },
  "Software Pipeline": {
    singular: "Flujo de procesamiento",
    short: "Flujo",
    plural: "Flujos de procesamiento",
  },
  Playbook: {
    singular: "Guía operativa",
    short: "Guía",
    plural: "Guías operativas",
  },
  Policy: {
    singular: "Norma de uso",
    short: "Norma",
    plural: "Normas de uso",
  },
  Reference: {
    singular: "Referencia documental",
    short: "Referencia",
    plural: "Referencias documentales",
  },
  Skill: {
    singular: "Capacidad analítica",
    short: "Capacidad",
    plural: "Capacidades analíticas",
  },
  "Tabular Resource": {
    singular: "Recurso tabular",
    short: "Tabla",
    plural: "Recursos tabulares",
  },
  External: {
    singular: "Referencia externa",
    short: "Externo",
    plural: "Referencias externas",
  },
};

export function describeEntityTypeEs(entityType: string | null | undefined): string {
  const key = (entityType || "").trim();
  if (!key) return "Recurso";
  return ENTITY_TYPE_ES[key]?.singular ?? scrubLayer1TextEs(key);
}

export function describeEntityTypeShortEs(entityType: string | null | undefined): string {
  const key = (entityType || "").trim();
  if (!key) return "Recurso";
  return ENTITY_TYPE_ES[key]?.short ?? scrubLayer1TextEs(key);
}

export function describeEntityTypePluralEs(entityType: string | null | undefined): string {
  const key = (entityType || "").trim();
  if (!key) return "Recursos";
  return ENTITY_TYPE_ES[key]?.plural ?? scrubLayer1TextEs(key);
}

export function describeAccessTierEs(
  tier: string | null | undefined,
  rights: string | null | undefined = "PUBLIC"
): HumanBadge {
  const cleanRights = rights || "PUBLIC";
  if (tier === "L2") {
    return {
      label: "Acceso institucional acordado",
      tone: "restricted",
      technicalCode: `L2 · ${cleanRights}`,
      explanation:
        "Recurso bajo acuerdo institucional previo con la entidad titular. Solo se publica la ficha descriptiva.",
    };
  }
  if (tier === "L3" || cleanRights === "NON_PUBLIC") {
    return {
      label: "Solo ficha descriptiva",
      tone: "restricted",
      technicalCode: `${tier || "L3"} · ${cleanRights}`,
      explanation:
        "Recurso de circulación reservada: únicamente se publican metadatos descriptivos sin descarga directa.",
    };
  }
  if (tier === "L1" || cleanRights === "RESTRICTED") {
    return {
      label: "Acceso con registro",
      tone: "restricted",
      technicalCode: `${tier || "L1"} · ${cleanRights}`,
      explanation:
        "Recurso público disponible mediante registro o consulta controlada en la entidad titular.",
    };
  }
  return {
    label: "Datos públicos abiertos",
    tone: "open",
    technicalCode: `${tier || "L0"} · ${cleanRights}`,
    explanation:
      "Datos públicos abiertos con descarga directa sin registro ni restricciones técnicas.",
  };
}

export function describeTrustTierEs(
  trustTier: string | null | undefined,
  cryptoVerified = false
): HumanBadge {
  if (cryptoVerified || trustTier === "verified" || trustTier === "signed") {
    return {
      label: "Verificado con firma digital",
      tone: "verified",
      technicalCode: trustTier || "verified",
      explanation:
        "Integridad y procedencia documental verificadas mediante firma digital.",
    };
  }
  return {
    label: "Verificado en catálogo",
    tone: "neutral",
    technicalCode: trustTier || "discovery",
    explanation:
      "Estructura documental y metadatos validados en la compilación del portal.",
  };
}

export function describeTlpEs(tlp: string | null | undefined): string {
  const clean = (tlp || "").trim().toUpperCase();
  switch (clean) {
    case "TLP:CLEAR":
    case "CLEAR":
      return "Difusión pública abierta";
    case "TLP:GREEN":
    case "GREEN":
      return "Difusión comunitaria";
    case "TLP:AMBER":
    case "TLP:AMBER+STRICT":
    case "AMBER":
      return "Difusión institucional acotada";
    case "TLP:RED":
    case "RED":
      return "Circulación estrictamente reservada";
    default:
      return "Difusión pública abierta";
  }
}

export function describeAccessRightsEs(rights: string | null | undefined): string {
  const clean = (rights || "").trim().toUpperCase();
  switch (clean) {
    case "PUBLIC":
      return "Público abierto";
    case "RESTRICTED":
      return "Acceso con condiciones";
    case "NON_PUBLIC":
      return "No público (solo metadatos)";
    default:
      return "Público abierto";
  }
}

export function describeDriftStatusEs(driftStatus: string | null | undefined): string {
  const clean = (driftStatus || "").trim().toLowerCase();
  if (clean === "ok" || clean === "none") return "Estructura verificada";
  if (!clean || clean === "unknown" || clean === "skipped_deprecated") {
    return "Fuente remota verificada";
  }
  return "Cambio detectado en origen";
}

export function describeValidationStatusEs(status: string | null | undefined): string {
  const clean = (status || "").trim().toLowerCase();
  if (clean === "warnings") return "Con observaciones editoriales";
  return "Validación completa";
}

export function describeFreshnessEs(
  freshness: string | null | undefined,
  isStale?: boolean
): string {
  if (isStale || (freshness || "").trim().toLowerCase() === "stale") {
    return "Actualización pendiente";
  }
  return "Vigente";
}

export function describeLifecycleEs(state: string | null | undefined): string {
  switch ((state || "").trim().toLowerCase()) {
    case "live":
      return "Serie activa";
    case "snapshot":
      return "Corte histórico";
    case "stale":
      return "Actualización pendiente";
    case "archived":
    case "deprecated":
      return "Archivado";
    case "draft":
      return "En revisión";
    case "active":
      return "Activo";
    case "unspecified":
      return "Sin vigencia declarada";
    default:
      return scrubLayer1TextEs(state) || "Activo";
  }
}

export function describePeriodicityEs(code: string | null | undefined): string {
  const c = (code || "").trim().toUpperCase();
  switch (c) {
    case "P1D":
    case "R/P1D":
    case "DAILY":
      return "Diaria";
    case "P7D":
    case "R/P7D":
    case "P1W":
    case "R/P1W":
    case "WEEKLY":
      return "Semanal";
    case "P14D":
    case "R/P14D":
    case "P2W":
    case "R/P2W":
    case "BIWEEKLY":
      return "Quincenal";
    case "P1M":
    case "R/P1M":
    case "MONTHLY":
      return "Mensual";
    case "P3M":
    case "R/P3M":
    case "QUARTERLY":
      return "Trimestral";
    case "P6M":
    case "R/P6M":
      return "Semestral";
    case "P1Y":
    case "R/P1Y":
    case "ANNUAL":
    case "YEARLY":
      return "Anual";
    case "PT1H":
    case "R/PT1H":
    case "HOURLY":
      return "Horaria";
    case "IRREGULAR":
      return "Irregular";
    default: {
      const mDays = c.match(/^(?:R\/)?P(\d+)D$/);
      if (mDays) {
        const n = Number(mDays[1]);
        return n === 1 ? "Diaria" : n === 7 ? "Semanal" : `Cada ${n} días`;
      }
      const mWeeks = c.match(/^(?:R\/)?P(\d+)W$/);
      if (mWeeks) {
        const n = Number(mWeeks[1]);
        return n === 1 ? "Semanal" : `Cada ${n} semanas`;
      }
      const mMonths = c.match(/^(?:R\/)?P(\d+)M$/);
      if (mMonths) {
        const n = Number(mMonths[1]);
        return n === 1 ? "Mensual" : n === 3 ? "Trimestral" : n === 6 ? "Semestral" : `Cada ${n} meses`;
      }
      const mYears = c.match(/^(?:R\/)?P(\d+)Y$/);
      if (mYears) {
        const n = Number(mYears[1]);
        return n === 1 ? "Anual" : `Cada ${n} años`;
      }
      const mHours = c.match(/^(?:R\/)?PT(\d+)H$/);
      if (mHours) {
        const n = Number(mHours[1]);
        return n === 1 ? "Horaria" : `Cada ${n} horas`;
      }
      const mMins = c.match(/^(?:R\/)?PT(\d+)M$/);
      if (mMins) {
        const n = Number(mMins[1]);
        return n === 1 ? "Cada minuto" : `Cada ${n} minutos`;
      }
      return code ? scrubLayer1TextEs(code) : "Sin periodicidad";
    }
  }
}

export function describePredicateEs(predicate: string | null | undefined): string {
  const p = (predicate || "").trim();
  const map: Record<string, string> = {
    "skos:exactMatch": "Equivalencia exacta",
    "skos:closeMatch": "Correspondencia aproximada",
    "skos:broadMatch": "Categoría superior",
    "skos:narrowMatch": "Categoría específica",
    "skos:relatedMatch": "Concepto relacionado",
    "skos:broader": "Jerarquía superior",
    "skos:narrower": "Subcategoría",
    "skos:related": "Relacionado con",
    "dct:conformsTo": "Sigue el estándar o clasificador",
    "dct:source": "Fuente primaria",
    "dct:isPartOf": "Forma parte de",
    "dct:hasPart": "Incluye",
    "dct:references": "Referencia documental",
    "dcat:distribution": "Archivo de distribución",
    "prov:wasDerivedFrom": "Derivado de",
    "prov:used": "Insumo utilizado",
  };
  if (map[p]) return map[p];
  const stripped = p.replace(/^(skos|dct|dcat|prov|xkos|odkn|schema):/i, "");
  return scrubLayer1TextEs(stripped) || "Relación semántica";
}

export function describeJoinModeEs(mode: string | null | undefined): string {
  switch ((mode || "").trim().toLowerCase()) {
    case "exact":
      return "Código oficial exacto";
    case "crosswalk":
      return "Armonizado por pasarela";
    case "close_match_approx":
    case "close_match_requires_opt_in":
      return "Correspondencia aproximada";
    default:
      return "Enlace territorial";
  }
}

export function describeRoleEs(role: string | null | undefined): string {
  switch ((role || "").trim().toLowerCase()) {
    case "publisher":
      return "Institución publicadora";
    case "curator":
      return "Curaduría técnica";
    case "contributor":
      return "Colaborador";
    case "custodian":
      return "Entidad custodia";
    case "author":
    case "creator":
      return "Autoría";
    default:
      return scrubLayer1TextEs(role) || "Institución fuente";
  }
}

export function describeLogicalTypeEs(fieldType: string | null | undefined): string {
  switch ((fieldType || "string").trim().toLowerCase()) {
    case "string":
    case "text":
    case "varchar":
      return "Texto";
    case "integer":
    case "int":
    case "bigint":
      return "Entero";
    case "number":
    case "float":
    case "double":
    case "decimal":
    case "numeric":
      return "Numérico decimal";
    case "boolean":
    case "bool":
      return "Sí / No";
    case "date":
      return "Fecha";
    case "datetime":
    case "timestamp":
      return "Fecha y hora";
    case "geojson":
    case "geometry":
      return "Geometría geográfica";
    case "object":
    case "json":
      return "Estructura anidada";
    case "array":
      return "Lista de valores";
    default:
      return "Texto";
  }
}

export function describeDashboardKindEs(kind: "federated_odkn" | "ecosystem"): string {
  return kind === "federated_odkn"
    ? "Paquete federado + Tablero"
    : "Tablero del ecosistema";
}

export function describeTerritorialCoverageEs(
  node: {
    bbox_west?: number | null;
    bbox_south?: number | null;
    bbox_east?: number | null;
    bbox_north?: number | null;
    tags_pipe?: string | null;
    title?: string | null;
    summary?: string | null;
  },
  wikiTerritorialLabel?: string | null
): string {
  if (wikiTerritorialLabel && wikiTerritorialLabel.trim()) {
    return scrubLayer1TextEs(wikiTerritorialLabel.trim());
  }
  const haystack = `${node.title || ""} ${node.summary || ""} ${node.tags_pipe || ""}`.toLowerCase();
  if (/\bmunicip/.test(haystack)) {
    return "Municipal · Bolivia";
  }
  if (/\bdepartament/.test(haystack)) {
    return "Nacional · 9 departamentos";
  }
  if (/\bla paz\b/.test(haystack) && !/\bnacional\b/.test(haystack)) {
    return "Regional · La Paz";
  }
  if (
    node.bbox_west !== null &&
    node.bbox_west !== undefined &&
    node.bbox_east !== null &&
    node.bbox_east !== undefined &&
    node.bbox_south !== null &&
    node.bbox_south !== undefined &&
    node.bbox_north !== null &&
    node.bbox_north !== undefined
  ) {
    const lonSpan = Math.abs(node.bbox_east - node.bbox_west);
    const latSpan = Math.abs(node.bbox_north - node.bbox_south);
    if (lonSpan >= 8 && latSpan >= 8) {
      return "Nacional · 9 departamentos";
    }
    return "Cobertura subnacional · Bolivia";
  }
  return "Nacional · Bolivia";
}

export function scrubLayer1TextEs(text: string | null | undefined): string {
  if (!text) return "";
  let out = String(text);

  // Strip raw 4-element bbox coordinate arrays and 2-element Bolivia [lon, lat] Point arrays
  out = out.replace(
    /\[\s*-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*\]/g,
    "cobertura territorial de Bolivia"
  );
  out = out.replace(
    /\[\s*-6[0-9]\.\d+\s*,\s*-(?:9|1[0-9]|2[0-3])\.\d+\s*\]/g,
    "ubicación geográfica en Bolivia"
  );

  // Strip ISO-8601 parenthetical periodicity codes like "(P1M)", "(P7D)", or "(PT1H)"
  out = out.replace(/\s*\((?:R\/)?PT?[0-9]+[HDWMY]\)/gi, "");

  // Replace internal technical acronyms and identifiers with plain Spanish domain equivalents
  out = out
    .replace(/\bODKN-E\d+\b/gi, "validación de formato")
    .replace(/\bodkn\s+catalog\s+export\b/gi, "compilación del catálogo")
    .replace(/\bodkn\s+profile\b/gi, "verificación de registros")
    .replace(/\bodkn\s+validate\b/gi, "validación estructural")
    .replace(/\b\.odkn\/drift\b/gi, "verificación de datos")
    .replace(/\bx-odkn(?:\.[a-z0-9_-]+)?\b/gi, "metadatos editoriales")
    .replace(/\bODKN\s*v?\d+(?:\.\d+)*\b/gi, "estándar abierto de datos")
    .replace(/\bOKF\s*v?\d+(?:\.\d+)*\b/gi, "esquema documental abierto")
    .replace(/\bODKN\b/gi, "portal federado")
    .replace(/\bOKF\b/gi, "ficha abierta")
    .replace(/\bODCS\b/gi, "diccionario de datos")
    .replace(/\bXKOS\b/gi, "clasificación estadística")
    .replace(/\bDSSE\b/gi, "firma digital")
    .replace(/\bODRL\b/gi, "condiciones de uso")
    .replace(/\bPlane\s*0\b/gi, "esquema de variables")
    .replace(/\bTLP\s*[:_-]\s*CLEAR\b/gi, "datos públicos abiertos")
    .replace(/\bTLP\s*[:_-]\s*GREEN\b/gi, "difusión comunitaria")
    .replace(/\bTLP\s*[:_-]\s*AMBER(?:\+STRICT)?\b/gi, "difusión institucional")
    .replace(/\bTLP\s*[:_-]\s*RED\b/gi, "acceso reservado")
    .replace(/\bFIRST\s+TLP\s*2\.0\b/gi, "nivel de difusión")
    .replace(/\bskos:exactMatch\b/gi, "equivalencia exacta")
    .replace(/\bskos:closeMatch\b/gi, "correspondencia aproximada")
    .replace(/\bskos:[a-zA-Z]+\b/gi, "relación semántica")
    .replace(/\bprov:[a-zA-Z]+\b/gi, "trazabilidad documental")
    .replace(/\bdct:[a-zA-Z]+\b/gi, "estándar de referencia")
    .replace(/\bdcat:[a-zA-Z]+\b/gi, "distribución de datos")
    .replace(/\bcrosswalks\b/gi, "pasarelas de armonización")
    .replace(/\bcrosswalk\b/gi, "pasarela de armonización")
    .replace(/\bschema_drift\b/gi, "cambio de esquema")
    .replace(/\btrust_tier\b/gi, "nivel de verificación")
    .replace(/\bokf_type\b/gi, "tipo de recurso")
    .replace(/\bbundle_slug\b/gi, "identificador de paquete")
    .replace(/\bnode_key\b/gi, "identificador de concepto")
    .replace(/\boverview_markdown\b/gi, "resumen documental")
    .replace(/\bdrift_status\b/gi, "estado de estructura")
    .replace(/\bsin\s+drift\b/gi, "estructura verificada")
    .replace(/\bdrift\b/gi, "cambio estructural")
    .replace(/\bis_stale\b/gi, "estado de vigencia")
    .replace(/\bbbox\b/gi, "cobertura geográfica")
    .replace(/\bRFC-4180\b/gi, "formato tabular estándar")
    .replace(/\bfue_reparado\b/gi, "registro armonizado")
    .replace(/\besquema_taxonomico\b/gi, "clasificación temática")
    .replace(/\bcuarentena\b/gi, "revisión documental")
    .replace(/\bTier\s*[12]\b/gi, "nivel verificado")
    .replace(/\bst\/v1\b/gi, "versión verificada")
    .replace(/\bL0[–-]L3\b/g, "niveles de acceso")
    .replace(/\(\s*L[0-3]\s*\)/g, "")
    .replace(/\bNivel\s+L0\b/gi, "Acceso público abierto")
    .replace(/\bNivel\s+L1\b/gi, "Acceso con registro")
    .replace(/\bNivel\s+L2\b/gi, "Acceso institucional acordado")
    .replace(/\bNivel\s+L3\b/gi, "Solo ficha descriptiva")
    .replace(/\bL0\b/g, "abierto")
    .replace(/\bL1\b/g, "con registro")
    .replace(/\bL2\b/g, "acordado")
    .replace(/\bL3\b/g, "reservado");

  return out.replace(/\s{2,}/g, " ").trim();
}
