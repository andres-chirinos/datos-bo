import type {
  CatalogEdgeRow,
  CatalogManifest,
  CatalogNodeRow,
  CatalogVariableRow,
  DocItem,
  PreviewItem,
} from "../types/catalog";
import { loadPreviewItem } from "./catalogClient";

export type JoinMode = "exact" | "crosswalk" | "close_match_requires_opt_in";

export interface JoinSuggestion {
  sourceNodeKey: string;
  targetNodeKey: string;
  targetTitle: string;
  targetBundleSlug: string;
  classification: string;
  mode: JoinMode;
  strictAllowed: boolean;
  sourceField: string;
  targetField: string;
  sourceFieldType: string;
  targetFieldType: string;
  sourceResourceName: string;
  targetResourceName: string;
  sourcePredicate: string;
  targetPredicate: string;
  leftCrosswalkNodeKey: string | null;
  rightCrosswalkNodeKey: string | null;
  crosswalkNodeKey: string | null;
  crosswalkTitle: string | null;
  nonBijectiveCardinalities: string[];
}

const NUMERIC_TYPES = new Set([
  "integer",
  "int",
  "number",
  "float",
  "double",
  "decimal",
  "bigint",
  "numeric",
]);
const NON_BIJECTIVE = new Set(["1:N", "N:1", "M:N", "1:0", "0:1"]);

export function isNumericFieldType(fieldType: string | undefined | null): boolean {
  return NUMERIC_TYPES.has(String(fieldType || "string").toLowerCase());
}

export function safeSqlTableName(raw: string, fallback = "dataset"): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^_+|_+$/g, "");
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `t_${cleaned}` : cleaned;
}

export function quoteSqlIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function isTabularDistributionUrl(ref: string, mediaType?: string): boolean {
  const mt = (mediaType || "").toLowerCase();
  if (mt.includes("csv") || mt.includes("parquet")) return true;
  try {
    const pathname = new URL(ref).pathname.toLowerCase();
    return pathname.endsWith(".csv") || pathname.endsWith(".parquet");
  } catch {
    return false;
  }
}

export function resolveDistributionUrlForResource(
  doc: DocItem | null,
  resourceName?: string | null
): { url: string; allAllowedUrls: string[] } {
  const allowed: string[] = [];
  let matchedUrl = "";
  let firstTabularUrl = "";

  const resources = doc?.access_descriptor?.resources || [];
  for (const r of resources) {
    if (r.distribution_ref && r.distribution_ref.startsWith("https://")) {
      allowed.push(r.distribution_ref);
      if (resourceName && r.id === resourceName && !matchedUrl) {
        matchedUrl = r.distribution_ref;
      }
      if (!firstTabularUrl && isTabularDistributionUrl(r.distribution_ref)) {
        firstTabularUrl = r.distribution_ref;
      }
    }
  }

  for (const d of doc?.distributions || []) {
    if (d.ref && d.ref.startsWith("https://")) {
      allowed.push(d.ref);
      if (resourceName && d.name === resourceName && !matchedUrl) {
        matchedUrl = d.ref;
      }
      if (!firstTabularUrl && isTabularDistributionUrl(d.ref, d.media_type)) {
        firstTabularUrl = d.ref;
      }
    }
  }

  return {
    url: matchedUrl || firstTabularUrl,
    allAllowedUrls: Array.from(new Set(allowed)),
  };
}

export interface SharedConceptOption {
  code: string;
  canonicalName: string;
  label: string;
  aliases: string[];
  classificationKey: string;
}

export async function loadCrosswalkPreviews(
  manifest: CatalogManifest,
  nodes: CatalogNodeRow[]
): Promise<Map<string, PreviewItem | null>> {
  const cwNodes = nodes.filter((n) => n.okf_type === "Crosswalk");
  const entries = await Promise.all(
    cwNodes.map(async (cw) => [cw.node_key, await loadPreviewItem(manifest, cw)] as const)
  );
  return new Map(entries);
}

export async function loadClassificationPreviews(
  manifest: CatalogManifest,
  nodes: CatalogNodeRow[]
): Promise<Map<string, PreviewItem | null>> {
  const clsNodes = nodes.filter(
    (n) => n.okf_type === "Classification" || n.preview_pack !== null
  );
  const targetNodes = clsNodes.filter(
    (n) => n.okf_type === "Classification" || n.node_key.endsWith(":departamentos")
  );
  const entries = await Promise.all(
    targetNodes.map(async (cls) => [cls.node_key, await loadPreviewItem(manifest, cls)] as const)
  );
  return new Map(entries);
}

function formatSharedConceptLabel(classificationKey: string, canonicalName: string): string {
  const clean = canonicalName.trim();
  if (!clean) return canonicalName;
  const lower = clean.toLowerCase();
  if (classificationKey.endsWith(":departamentos")) {
    return lower.startsWith("departamento") ? clean : `Departamento de ${clean}`;
  }
  if (classificationKey.endsWith(":municipios")) {
    return lower.startsWith("municipio") ? clean : `Municipio de ${clean}`;
  }
  if (classificationKey.endsWith(":provincias")) {
    return lower.startsWith("provincia") ? clean : `Provincia ${clean}`;
  }
  return clean;
}

export function extractSharedConcepts(
  classificationKey: string,
  classificationPreview: PreviewItem | null | undefined,
  nodes: CatalogNodeRow[],
  edges: CatalogEdgeRow[],
  crosswalkPreviews: Map<string, PreviewItem | null> = new Map()
): SharedConceptOption[] {
  const linkedCwKeys = new Set(
    edges
      .filter((e) => e.target_node_key === classificationKey)
      .map((e) => e.source_node_key)
  );

  const aliasesByCode = new Map<string, Set<string>>();
  for (const cw of nodes) {
    if (cw.okf_type !== "Crosswalk" || !linkedCwKeys.has(cw.node_key)) continue;
    const preview = crosswalkPreviews.get(cw.node_key);
    if (!preview || preview.rows.length === 0) continue;
    const srcIdx = preview.columns.findIndex((c) => c.name === "source_code");
    const tgtIdx = preview.columns.findIndex((c) => c.name === "target_code");
    if (srcIdx < 0 || tgtIdx < 0) continue;
    for (const row of preview.rows) {
      const src = String(row[srcIdx] ?? "").trim();
      const tgt = String(row[tgtIdx] ?? "").trim();
      if (!src || !tgt) continue;
      const set = aliasesByCode.get(tgt) || new Set<string>();
      set.add(src);
      aliasesByCode.set(tgt, set);
    }
  }

  const out: SharedConceptOption[] = [];
  if (classificationPreview && classificationPreview.rows.length > 0) {
    const colNames = classificationPreview.columns.map((c) => c.name.toLowerCase());
    let codeIdx = colNames.findIndex((c) =>
      /^(codigo_ine|cod_ine|codigo|cod|code|id)$/.test(c)
    );
    if (codeIdx < 0) codeIdx = 0;

    let labelIdx = colNames.findIndex((c) =>
      /^(departamento|municipio|provincia|nombre|name|label|titulo|title|descripcion)$/.test(c)
    );
    if (labelIdx < 0) labelIdx = colNames.length > 1 ? 1 : 0;

    const seen = new Set<string>();
    for (const row of classificationPreview.rows) {
      const code = String(row[codeIdx] ?? "").trim();
      const canonicalName = String(row[labelIdx] ?? code).trim();
      if (!code || seen.has(code)) continue;
      seen.add(code);
      const aliasSet = new Set<string>(aliasesByCode.get(code) || []);
      if (canonicalName) aliasSet.add(canonicalName);
      out.push({
        code,
        canonicalName,
        label: formatSharedConceptLabel(classificationKey, canonicalName),
        aliases: Array.from(aliasSet),
        classificationKey,
      });
    }
    return out;
  }

  // Fallback: derive unique target codes from linked crosswalks
  for (const [code, aliasSet] of aliasesByCode.entries()) {
    const aliases = Array.from(aliasSet);
    const canonicalName = aliases[0] || code;
    out.push({
      code,
      canonicalName,
      label: formatSharedConceptLabel(classificationKey, canonicalName),
      aliases,
      classificationKey,
    });
  }
  return out;
}

interface EligibleCrosswalk {
  nodeKey: string;
  title: string;
  nonBijectiveCardinalities: string[];
}

function findEligibleCrosswalk(
  classificationKey: string,
  fieldType: string,
  nodes: CatalogNodeRow[],
  edges: CatalogEdgeRow[],
  crosswalkPreviews: Map<string, PreviewItem | null>
): EligibleCrosswalk | null {
  const isNumericCol = isNumericFieldType(fieldType);
  const linkedCwKeys = new Set(
    edges
      .filter((e) => e.target_node_key === classificationKey)
      .map((e) => e.source_node_key)
  );

  for (const cw of nodes) {
    if (cw.okf_type !== "Crosswalk") continue;
    if (
      cw.access_tier_hint === "L2" ||
      cw.access_tier_hint === "L3" ||
      cw.access_rights === "NON_PUBLIC"
    ) {
      continue;
    }
    if (!linkedCwKeys.has(cw.node_key)) continue;

    // Require non-truncated preview to verify source_code domain safely (fail closed)
    const preview = crosswalkPreviews.get(cw.node_key);
    if (!preview || preview.truncated || preview.rows.length === 0) continue;

    const srcIdx = preview.columns.findIndex((c) => c.name === "source_code");
    const cardIdx = preview.columns.findIndex((c) => c.name === "cardinality");
    if (srcIdx < 0) continue;

    const codes = preview.rows
      .map((r) => String(r[srcIdx] ?? "").trim())
      .filter((c) => c.length > 0);
    if (codes.length === 0) continue;

    const cwIsNumeric = codes.every((c) => /^\d+$/.test(c));
    if (isNumericCol && !cwIsNumeric) continue;
    if (!isNumericCol && cwIsNumeric) continue;

    const nonBijective = new Set<string>();
    if (cardIdx >= 0) {
      for (const r of preview.rows) {
        const card = String(r[cardIdx] ?? "").trim();
        if (NON_BIJECTIVE.has(card)) nonBijective.add(card);
      }
    }

    return {
      nodeKey: cw.node_key,
      title: cw.title || cw.node_key,
      nonBijectiveCardinalities: Array.from(nonBijective).sort(),
    };
  }

  return null;
}

function predicateForVariable(
  variableNodeKey: string | null,
  classificationKey: string,
  edges: CatalogEdgeRow[]
): string {
  if (!variableNodeKey) return "skos:closeMatch";
  const preds = edges
    .filter(
      (e) => e.source_node_key === variableNodeKey && e.target_node_key === classificationKey
    )
    .map((e) => e.predicate || "");
  if (preds.includes("skos:exactMatch")) return "skos:exactMatch";
  if (preds.includes("skos:closeMatch")) return "skos:closeMatch";
  const skosPred = preds.find((p) => p.startsWith("skos:"));
  return skosPred || preds[0] || "skos:closeMatch";
}

export function findJoinSuggestions(
  sourceNodeKey: string,
  nodes: CatalogNodeRow[],
  variables: CatalogVariableRow[],
  edges: CatalogEdgeRow[],
  crosswalkPreviews: Map<string, PreviewItem | null> = new Map()
): JoinSuggestion[] {
  const nodesByKey = new Map(nodes.map((n) => [n.node_key, n]));
  const classifiedVars = variables.filter((v) => Boolean(v.classification_node_key));
  const srcVars = classifiedVars.filter((v) => v.owner_node_key === sourceNodeKey);
  if (srcVars.length === 0) return [];

  const suggestions: JoinSuggestion[] = [];
  const seen = new Set<string>();

  for (const sv of srcVars) {
    const clsKey = sv.classification_node_key!;
    const sPred = predicateForVariable(sv.variable_node_key, clsKey, edges);
    const sCw =
      sPred !== "skos:exactMatch"
        ? findEligibleCrosswalk(clsKey, sv.field_type, nodes, edges, crosswalkPreviews)
        : null;

    for (const tv of classifiedVars) {
      if (tv.owner_node_key === sourceNodeKey) continue;
      if (tv.classification_node_key !== clsKey) continue;

      const tNode = nodesByKey.get(tv.owner_node_key);
      if (!tNode) continue;
      if (tNode.okf_type === "Crosswalk") continue;
      if (
        tNode.access_tier_hint === "L2" ||
        tNode.access_tier_hint === "L3" ||
        tNode.access_rights === "NON_PUBLIC"
      ) {
        continue;
      }

      const pairKey = `${tv.owner_node_key}::${clsKey}`;
      if (seen.has(pairKey)) continue;
      seen.add(pairKey);

      const tPred = predicateForVariable(tv.variable_node_key, clsKey, edges);
      const tCw =
        tPred !== "skos:exactMatch"
          ? findEligibleCrosswalk(clsKey, tv.field_type, nodes, edges, crosswalkPreviews)
          : null;

      const unbridged =
        (sPred !== "skos:exactMatch" && !sCw) || (tPred !== "skos:exactMatch" && !tCw);
      const mode: JoinMode = unbridged
        ? "close_match_requires_opt_in"
        : sCw || tCw
          ? "crosswalk"
          : "exact";

      const nonBij = Array.from(
        new Set([
          ...(sCw?.nonBijectiveCardinalities || []),
          ...(tCw?.nonBijectiveCardinalities || []),
        ])
      ).sort();

      const primaryCw = sCw || tCw;

      suggestions.push({
        sourceNodeKey,
        targetNodeKey: tv.owner_node_key,
        targetTitle: tNode.title || tv.owner_node_key,
        targetBundleSlug: tNode.bundle_slug,
        classification: clsKey,
        mode,
        strictAllowed: !unbridged,
        sourceField: sv.field_name,
        targetField: tv.field_name,
        sourceFieldType: sv.field_type || "string",
        targetFieldType: tv.field_type || "string",
        sourceResourceName: sv.resource_name || "",
        targetResourceName: tv.resource_name || "",
        sourcePredicate: sPred,
        targetPredicate: tPred,
        leftCrosswalkNodeKey: sCw?.nodeKey || null,
        rightCrosswalkNodeKey: tCw?.nodeKey || null,
        crosswalkNodeKey: primaryCw?.nodeKey || null,
        crosswalkTitle: primaryCw?.title || null,
        nonBijectiveCardinalities: nonBij,
      });
    }
  }

  suggestions.sort((a, b) => {
    if (a.strictAllowed !== b.strictAllowed) return a.strictAllowed ? -1 : 1;
    if (a.classification !== b.classification) {
      return a.classification.localeCompare(b.classification);
    }
    return a.targetNodeKey.localeCompare(b.targetNodeKey);
  });

  return suggestions;
}

function normSqlExpr(alias: string, fieldName: string, fieldType: string, width: number): string {
  const ident = quoteSqlIdent(fieldName);
  if (width > 0 && isNumericFieldType(fieldType)) {
    return `LPAD(CAST(COALESCE(TRY_CAST(${alias}.${ident} AS BIGINT), ${alias}.${ident}) AS VARCHAR), ${width}, '0')`;
  }
  if (isNumericFieldType(fieldType)) {
    return `CAST(COALESCE(TRY_CAST(${alias}.${ident} AS BIGINT), ${alias}.${ident}) AS VARCHAR)`;
  }
  return `UPPER(TRIM(CAST(${alias}.${ident} AS VARCHAR)))`;
}

function escapeSqlLiteral(val: string): string {
  return val.replace(/'/g, "''");
}

function sanitizeSqlComment(val: string): string {
  return String(val ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim();
}

export function buildJoinSql(
  suggestion: JoinSuggestion,
  leftTable: string,
  rightTable: string,
  conceptFilter?: { code: string; label: string } | null
): string {
  const lTbl = safeSqlTableName(leftTable, "left_dataset");
  let rTbl = safeSqlTableName(rightTable, "right_dataset");
  if (rTbl === lTbl) rTbl = `${rTbl}_right`;

  const lf = quoteSqlIdent(suggestion.sourceField);
  const rf = quoteSqlIdent(suggestion.targetField);
  const width = suggestion.classification.endsWith(":departamentos")
    ? 2
    : suggestion.classification.endsWith(":municipios")
      ? 6
      : 0;

  const headerLines = [
    `-- source: ${sanitizeSqlComment(suggestion.sourceNodeKey)} (${sanitizeSqlComment(suggestion.sourcePredicate)})`,
    `-- right: ${sanitizeSqlComment(suggestion.targetNodeKey)} (${sanitizeSqlComment(suggestion.targetPredicate)})`,
    `-- classification: ${sanitizeSqlComment(suggestion.classification)} (mode=${sanitizeSqlComment(suggestion.mode)})`,
  ];
  if (conceptFilter?.code) {
    headerLines.push(
      `-- concepto compartido: ${sanitizeSqlComment(conceptFilter.label)} (resuelto automáticamente vía crosswalk sin memorizar código)`
    );
  }
  const header = headerLines.join("\n");

  const selectCols = conceptFilter?.code
    ? `'${escapeSqlLiteral(sanitizeSqlComment(conceptFilter.label))}' AS concepto_compartido, a.*, b.*`
    : `a.*, b.*`;
  const cleanCode = conceptFilter?.code ? conceptFilter.code.trim() : "";
  const codeLit = cleanCode ? `'${escapeSqlLiteral(cleanCode)}'` : "";

  const hasLeftCw = Boolean(suggestion.leftCrosswalkNodeKey);
  const hasRightCw = Boolean(suggestion.rightCrosswalkNodeKey);

  if (hasLeftCw && !hasRightCw) {
    const whereClause = codeLit
      ? `WHERE UPPER(TRIM(CAST(cw.target_code AS VARCHAR))) = UPPER(TRIM(${codeLit}))\n`
      : "";
    return (
      `${header}\n` +
      `SELECT ${selectCols}\n` +
      `FROM "${lTbl}" a\n` +
      `JOIN "cw_left" cw ON UPPER(TRIM(CAST(a.${lf} AS VARCHAR))) = UPPER(TRIM(CAST(cw.source_code AS VARCHAR)))\n` +
      `JOIN "${rTbl}" b ON ${normSqlExpr("b", suggestion.targetField, suggestion.targetFieldType, width)} = CAST(cw.target_code AS VARCHAR)\n` +
      `${whereClause}` +
      `LIMIT 200;`
    );
  }
  if (hasRightCw && !hasLeftCw) {
    const whereClause = codeLit
      ? `WHERE UPPER(TRIM(CAST(cw.target_code AS VARCHAR))) = UPPER(TRIM(${codeLit}))\n`
      : "";
    return (
      `${header}\n` +
      `SELECT ${selectCols}\n` +
      `FROM "${lTbl}" a\n` +
      `JOIN "cw_right" cw ON ${normSqlExpr("a", suggestion.sourceField, suggestion.sourceFieldType, width)} = CAST(cw.target_code AS VARCHAR)\n` +
      `JOIN "${rTbl}" b ON UPPER(TRIM(CAST(b.${rf} AS VARCHAR))) = UPPER(TRIM(CAST(cw.source_code AS VARCHAR)))\n` +
      `${whereClause}` +
      `LIMIT 200;`
    );
  }
  if (hasLeftCw && hasRightCw) {
    const whereClause = codeLit
      ? `WHERE UPPER(TRIM(CAST(cwl.target_code AS VARCHAR))) = UPPER(TRIM(${codeLit}))\n`
      : "";
    return (
      `${header}\n` +
      `SELECT ${selectCols}\n` +
      `FROM "${lTbl}" a\n` +
      `JOIN "cw_left" cwl ON UPPER(TRIM(CAST(a.${lf} AS VARCHAR))) = UPPER(TRIM(CAST(cwl.source_code AS VARCHAR)))\n` +
      `JOIN "cw_right" cwr ON CAST(cwl.target_code AS VARCHAR) = CAST(cwr.target_code AS VARCHAR)\n` +
      `JOIN "${rTbl}" b ON UPPER(TRIM(CAST(b.${rf} AS VARCHAR))) = UPPER(TRIM(CAST(cwr.source_code AS VARCHAR)))\n` +
      `${whereClause}` +
      `LIMIT 200;`
    );
  }

  let exactCompareLit = codeLit;
  if (cleanCode) {
    if (width > 0 && isNumericFieldType(suggestion.sourceFieldType) && /^\d+$/.test(cleanCode)) {
      exactCompareLit = `'${escapeSqlLiteral(cleanCode.padStart(width, "0"))}'`;
    } else if (!isNumericFieldType(suggestion.sourceFieldType)) {
      exactCompareLit = `UPPER(TRIM(${codeLit}))`;
    }
  }
  const whereClause = exactCompareLit
    ? `WHERE ${normSqlExpr("a", suggestion.sourceField, suggestion.sourceFieldType, width)} = ${exactCompareLit}\n`
    : "";
  return (
    `${header}\n` +
    `SELECT ${selectCols}\n` +
    `FROM "${lTbl}" a\n` +
    `JOIN "${rTbl}" b ON ${normSqlExpr("a", suggestion.sourceField, suggestion.sourceFieldType, width)} = ${normSqlExpr("b", suggestion.targetField, suggestion.targetFieldType, width)}\n` +
    `${whereClause}` +
    `LIMIT 200;`
  );
}
