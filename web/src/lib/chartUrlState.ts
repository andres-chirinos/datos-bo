import { scrubLayer1TextEs } from "./humanLabels";
import { foldSpanish } from "./searchEngine";
import type {
  BoliviaDepartmentFeature,
  BoliviaMunicipalityFeature,
  FullPrecomputedViewPayload,
  OwidMapLevel,
  PrecomputedViewColumn,
} from "../types/catalog";

export type ChartTabKey =
  | "grafico"
  | "mapa"
  | "tabla"
  | "fuentes"
  | "descargar";

export type ChartValueMode = "absolute" | "relative";

export const CHART_TABS: ReadonlyArray<{
  key: ChartTabKey;
  label: string;
}> = [
  { key: "grafico", label: "Gráfico" },
  { key: "mapa", label: "Mapa" },
  { key: "tabla", label: "Tabla" },
  { key: "fuentes", label: "Fuentes" },
  { key: "descargar", label: "Descargar" },
];

export interface SortableTimeKey {
  raw: string;
  year: number;
  monthStart: number;
  dayStart: number;
  monthEnd: number;
  dayEnd: number;
  granularity: "year" | "month" | "day" | "numeric";
}

export interface ClampedChartTimeState {
  startIdx: number;
  endIdx: number;
  startTime: string | null;
  endTime: string | null;
  mapPeriodIdx: number;
  mapPeriod: string | null;
}

export interface ChartEntityOption {
  /** Disambiguated display label (e.g. "Santa Cruz" or "Santa Cruz · Gasolina") */
  key: string;
  label: string;
  rawEntity: string;
  rawCode: string;
}

export interface DisambiguatedChartRow {
  row: Record<string, string | number | null>;
  rowIndex: number;
  entityKey: string;
  entityLabel: string;
  rawEntity: string;
  rawCode: string;
  timeValue: string | null;
}

function getOwnRowValue(
  row: Record<string, string | number | null>,
  field: string | null | undefined
): string | number | null | undefined {
  if (!field || !Object.hasOwn(row, field)) return undefined;
  return row[field];
}

/**
 * Parses inbound `?tab=` supporting both Spanish canonical names and English aliases.
 * Any unknown or malformed value safely clamps to `"grafico"`.
 */
export function parseChartTabParam(rawTab: string | null | undefined): ChartTabKey {
  const folded = foldSpanish(String(rawTab ?? "").trim());
  switch (folded) {
    case "grafico":
    case "chart":
    case "":
      return "grafico";
    case "mapa":
    case "map":
      return "mapa";
    case "tabla":
    case "table":
      return "tabla";
    case "fuentes":
    case "fuente":
    case "sources":
    case "source":
      return "fuentes";
    case "descargar":
    case "descarga":
    case "download":
    case "downloads":
    case "export":
      return "descargar";
    default:
      return "grafico";
  }
}

/**
 * Serializes outbound `?tab=` to Spanish canonical values (`""` when default `"grafico"`).
 */
export function serializeChartTabParam(tab: ChartTabKey): string {
  return tab === "grafico" ? "" : tab;
}

/**
 * Parses inbound `?mode=` supporting Spanish & English aliases.
 * Unknown values clamp safely to `"absolute"`.
 */
export function parseChartModeParam(rawMode: string | null | undefined): ChartValueMode {
  const folded = foldSpanish(String(rawMode ?? "").trim());
  switch (folded) {
    case "relative":
    case "rel":
    case "pct":
    case "porcentaje":
    case "cambio":
    case "percent":
    case "%":
      return "relative";
    case "absolute":
    case "abs":
    case "valor":
    case "":
    default:
      return "absolute";
  }
}

/**
 * Serializes outbound `?mode=` (`"relative"` when active, `""` when default `"absolute"`).
 */
export function serializeChartModeParam(mode: ChartValueMode): string {
  return mode === "relative" ? "relative" : "";
}

/**
 * Converts a temporal token (`"2024"`, `"2024-06"`, `"2024-06-15"`, `1700`, `3050`)
 * into a deterministic numeric tuple for comparison & clamping.
 */
export function toSortableTimeKey(
  raw: string | number | null | undefined
): SortableTimeKey | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;

  const ymd = s.match(/^(\d{3,5})-(\d{2})-(\d{2})/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (Number.isFinite(year) && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const cleanRaw = `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
      return {
        raw: cleanRaw,
        year,
        monthStart: month,
        dayStart: day,
        monthEnd: month,
        dayEnd: day,
        granularity: "day",
      };
    }
  }

  const ym = s.match(/^(\d{3,5})-(\d{2})$/);
  if (ym) {
    const year = Number(ym[1]);
    const month = Number(ym[2]);
    if (Number.isFinite(year) && month >= 1 && month <= 12) {
      return {
        raw: s,
        year,
        monthStart: month,
        dayStart: 1,
        monthEnd: month,
        dayEnd: 31,
        granularity: "month",
      };
    }
  }

  const yOnly = s.match(/^(\d{3,5})$/);
  if (yOnly) {
    const year = Number(yOnly[1]);
    if (Number.isFinite(year)) {
      return {
        raw: s,
        year,
        monthStart: 1,
        dayStart: 1,
        monthEnd: 12,
        dayEnd: 31,
        granularity: "year",
      };
    }
  }

  const num = Number(s);
  if (Number.isFinite(num) && /^-?\d+(?:\.\d+)?$/.test(s)) {
    return {
      raw: s,
      year: num,
      monthStart: 1,
      dayStart: 1,
      monthEnd: 12,
      dayEnd: 31,
      granularity: "numeric",
    };
  }

  return null;
}

export function compareTimeTuples(
  a: { year: number; month: number; day: number },
  b: { year: number; month: number; day: number }
): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

export function extractOrderedTimeDomain(
  rows: ReadonlyArray<Record<string, string | number | null>>,
  timeField: string | null | undefined
): string[] {
  if (!timeField) return [];
  const byRaw = new Map<string, SortableTimeKey>();
  const unparsed: string[] = [];

  for (const row of rows) {
    const val = getOwnRowValue(row, timeField);
    if (val === null || val === undefined) continue;
    const rawStr = String(val).trim();
    if (!rawStr) continue;
    if (byRaw.has(rawStr)) continue;
    const parsed = toSortableTimeKey(rawStr);
    if (parsed) {
      byRaw.set(rawStr, { ...parsed, raw: rawStr });
    } else if (!unparsed.includes(rawStr)) {
      unparsed.push(rawStr);
    }
  }

  const sortedParsed = Array.from(byRaw.values())
    .sort((a, b) =>
      compareTimeTuples(
        { year: a.year, month: a.monthStart, day: a.dayStart },
        { year: b.year, month: b.monthStart, day: b.dayStart }
      ) || a.raw.localeCompare(b.raw)
    )
    .map((item) => item.raw);

  return [...sortedParsed, ...unparsed.sort()];
}

function clampStartTokenToIndex(
  rawToken: string,
  domainParsed: ReadonlyArray<SortableTimeKey>
): number {
  const n = domainParsed.length;
  if (n === 0) return 0;
  const probe = toSortableTimeKey(rawToken);
  if (!probe) return 0;

  const probeTuple = {
    year: probe.year,
    month: probe.monthStart,
    day: probe.dayStart,
  };

  for (let i = 0; i < n; i += 1) {
    const d = domainParsed[i];
    const cmp = compareTimeTuples(
      { year: d.year, month: d.monthStart, day: d.dayStart },
      probeTuple
    );
    if (cmp >= 0) return i;
  }
  return n - 1;
}

function clampEndTokenToIndex(
  rawToken: string,
  domainParsed: ReadonlyArray<SortableTimeKey>
): number {
  const n = domainParsed.length;
  if (n === 0) return 0;
  const probe = toSortableTimeKey(rawToken);
  if (!probe) return n - 1;

  const probeTuple = {
    year: probe.year,
    month: probe.monthEnd,
    day: probe.dayEnd,
  };

  for (let i = n - 1; i >= 0; i -= 1) {
    const d = domainParsed[i];
    const cmp = compareTimeTuples(
      { year: d.year, month: d.monthStart, day: d.dayStart },
      probeTuple
    );
    if (cmp <= 0) return i;
  }
  return 0;
}

/**
 * Clamps arbitrary or malformed `?time=` values (e.g. `1700..3050`, `2015..2020`, `2020`, `bogus`)
 * onto `[0, timeDomain.length - 1]` with zero NaN or empty-domain errors.
 */
export function clampChartTimeParam(
  rawTimeParam: string | null | undefined,
  timeDomain: ReadonlyArray<string>
): ClampedChartTimeState {
  const n = timeDomain.length;
  if (n === 0) {
    return {
      startIdx: 0,
      endIdx: 0,
      startTime: null,
      endTime: null,
      mapPeriodIdx: 0,
      mapPeriod: null,
    };
  }

  const trimmed = String(rawTimeParam ?? "").trim();
  if (!trimmed) {
    return {
      startIdx: 0,
      endIdx: n - 1,
      startTime: timeDomain[0],
      endTime: timeDomain[n - 1],
      mapPeriodIdx: n - 1,
      mapPeriod: timeDomain[n - 1],
    };
  }

  const domainParsed: SortableTimeKey[] = timeDomain.map(
    (tok, idx) =>
      toSortableTimeKey(tok) ?? {
        raw: tok,
        year: idx,
        monthStart: 1,
        dayStart: 1,
        monthEnd: 12,
        dayEnd: 31,
        granularity: "numeric",
      }
  );

  if (trimmed.includes("..")) {
    const parts = trimmed.split("..");
    const rawStart = (parts[0] ?? "").trim();
    const rawEnd = (parts[parts.length - 1] ?? "").trim();

    let startIdx = rawStart ? clampStartTokenToIndex(rawStart, domainParsed) : 0;
    let endIdx = rawEnd ? clampEndTokenToIndex(rawEnd, domainParsed) : n - 1;

    if (startIdx > endIdx) {
      const tmp = startIdx;
      startIdx = endIdx;
      endIdx = tmp;
    }

    startIdx = Math.max(0, Math.min(n - 1, startIdx));
    endIdx = Math.max(0, Math.min(n - 1, endIdx));

    return {
      startIdx,
      endIdx,
      startTime: timeDomain[startIdx],
      endTime: timeDomain[endIdx],
      mapPeriodIdx: endIdx,
      mapPeriod: timeDomain[endIdx],
    };
  }

  // Single token (e.g. `?time=2020`)
  const probe = toSortableTimeKey(trimmed);
  if (!probe) {
    return {
      startIdx: 0,
      endIdx: n - 1,
      startTime: timeDomain[0],
      endTime: timeDomain[n - 1],
      mapPeriodIdx: n - 1,
      mapPeriod: timeDomain[n - 1],
    };
  }

  let startIdx = clampStartTokenToIndex(trimmed, domainParsed);
  let endIdx = clampEndTokenToIndex(trimmed, domainParsed);
  if (startIdx > endIdx) {
    // Token falls between two discrete timestamps; snap to nearest valid index
    endIdx = startIdx;
  }
  startIdx = Math.max(0, Math.min(n - 1, startIdx));
  endIdx = Math.max(0, Math.min(n - 1, endIdx));

  return {
    startIdx,
    endIdx,
    startTime: timeDomain[startIdx],
    endTime: timeDomain[endIdx],
    mapPeriodIdx: endIdx,
    mapPeriod: timeDomain[endIdx],
  };
}

export function serializeChartTimeParam(
  startIdx: number,
  endIdx: number,
  timeDomain: ReadonlyArray<string>
): string {
  const n = timeDomain.length;
  if (n <= 1) return "";
  const s = Math.max(0, Math.min(n - 1, startIdx));
  const e = Math.max(s, Math.min(n - 1, endIdx));
  if (s === 0 && e === n - 1) return "";
  return `${timeDomain[s]}..${timeDomain[e]}`;
}

/**
 * Disambiguates rows when a view has secondary categorical breakdown columns
 * (such as `oil-stations:views/despacho_mayorista_combustibles_ypfb` with `distrito` x `combustible`),
 * preventing duplicate React keys while preserving primary entity & INE code matching.
 */
export function buildDisambiguatedRows(
  payload: FullPrecomputedViewPayload | null
): {
  rows: DisambiguatedChartRow[];
  entities: ChartEntityOption[];
} {
  if (!payload || !Array.isArray(payload.rows)) {
    return { rows: [], entities: [] };
  }

  const entityField = payload.entity_field || null;
  const codeField = payload.entity_code_field || null;
  let effectiveCodeField = codeField;
  if (!effectiveCodeField && payload.rows.length > 0) {
    const firstRow = payload.rows[0];
    for (const candidateCol of [
      "codigo_ine",
      "codigo_provincia",
      "codigo_iso",
      "cod_ine",
      "codigo",
    ]) {
      if (candidateCol !== entityField && getOwnRowValue(firstRow, candidateCol) !== undefined) {
        effectiveCodeField = candidateCol;
        break;
      }
    }
  }
  const timeField = payload.time_field || null;

  // Check whether `(entityField, timeField)` alone has collisions
  let needsCompositeDisambiguation = false;
  if (entityField) {
    const seenPairs = new Set<string>();
    for (const r of payload.rows) {
      const eVal = String(getOwnRowValue(r, entityField) ?? "").trim();
      const tVal = timeField ? String(getOwnRowValue(r, timeField) ?? "").trim() : "";
      const pairKey = `${eVal}@@${tVal}`;
      if (seenPairs.has(pairKey)) {
        needsCompositeDisambiguation = true;
        break;
      }
      seenPairs.add(pairKey);
    }
  }

  const extraStringCols: string[] = [];
  if (needsCompositeDisambiguation && Array.isArray(payload.columns)) {
    const excluded = new Set<string>(
      [
        entityField || "",
        codeField || "",
        timeField || "",
        ...(payload.value_fields || []),
      ].filter(Boolean)
    );
    for (const col of payload.columns) {
      if (col.type === "string" && !excluded.has(col.name)) {
        extraStringCols.push(col.name);
      }
    }
  }

  const entityMap = new Map<string, ChartEntityOption>();
  const disambiguated: DisambiguatedChartRow[] = payload.rows.map((row, rowIndex) => {
    const rawEntity = entityField
      ? scrubLayer1TextEs(String(getOwnRowValue(row, entityField) ?? "").trim())
      : "";
    const rawCode = effectiveCodeField
      ? String(getOwnRowValue(row, effectiveCodeField) ?? "").trim()
      : "";
    const rawTimeVal = getOwnRowValue(row, timeField);
    const timeValue =
      timeField && rawTimeVal !== null && rawTimeVal !== undefined
        ? String(rawTimeVal).trim()
        : null;

    let entityLabel = rawEntity;
    if (needsCompositeDisambiguation && extraStringCols.length > 0) {
      const extras = extraStringCols
        .map((c) => scrubLayer1TextEs(String(getOwnRowValue(row, c) ?? "").trim()))
        .filter(Boolean);
      if (extras.length > 0) {
        entityLabel = rawEntity ? `${rawEntity} · ${extras.join(" · ")}` : extras.join(" · ");
      }
    }

    const entityKey = entityLabel || rawCode || `fila-${rowIndex}`;
    if (entityField && entityLabel && !entityMap.has(entityKey)) {
      entityMap.set(entityKey, {
        key: entityKey,
        label: entityLabel,
        rawEntity,
        rawCode,
      });
    }

    return {
      row,
      rowIndex,
      entityKey,
      entityLabel,
      rawEntity,
      rawCode,
      timeValue,
    };
  });

  return {
    rows: disambiguated,
    entities: Array.from(entityMap.values()),
  };
}

function foldAsciiFast(raw: string): string {
  return /[^\x00-\x7f]/.test(raw) ? foldSpanish(raw) : raw.toLowerCase();
}

function normalizeExactCommaSpacing(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.includes(",")) return trimmed;
  return trimmed.replace(/\s*,\s*/g, ",");
}

function normalizeCommaFoldedToken(raw: string): string {
  const folded = foldAsciiFast(raw.trim());
  if (!folded.includes(",")) return folded;
  return folded.replace(/\s*,\s*/g, ",");
}

interface EntityLookupTables {
  uniqueEntities: ChartEntityOption[];
  strictExactMap: Map<string, string[]>;
  commaSpacedExactMap: Map<string, string[]>;
  foldedMap: Map<string, string[]>;
  hasCommaEntity: boolean;
}

function pushEntityBucketHit(
  map: Map<string, string[]>,
  seenForEntity: Set<string>,
  lookupKey: string,
  entityKey: string
): void {
  if (!lookupKey || seenForEntity.has(lookupKey)) return;
  seenForEntity.add(lookupKey);
  const bucket = map.get(lookupKey);
  if (bucket) {
    bucket.push(entityKey);
  } else {
    map.set(lookupKey, [entityKey]);
  }
}

function buildEntityLookupTables(
  availableEntities: ReadonlyArray<ChartEntityOption>
): EntityLookupTables {
  const uniqueEntities: ChartEntityOption[] = [];
  const strictExactMap = new Map<string, string[]>();
  const commaSpacedExactMap = new Map<string, string[]>();
  const foldedMap = new Map<string, string[]>();
  const seenEntityKeys = new Set<string>();
  let hasCommaEntity = false;

  for (const ent of availableEntities) {
    if (!ent.key || seenEntityKeys.has(ent.key)) continue;
    seenEntityKeys.add(ent.key);
    uniqueEntities.push(ent);

    if (
      ent.key.includes(",") ||
      ent.label.includes(",") ||
      Boolean(ent.rawEntity && ent.rawEntity.includes(","))
    ) {
      hasCommaEntity = true;
    }

    const seenStrict = new Set<string>();
    pushEntityBucketHit(strictExactMap, seenStrict, ent.key.trim(), ent.key);
    pushEntityBucketHit(strictExactMap, seenStrict, ent.label.trim(), ent.key);

    const seenCommaExact = new Set<string>();
    pushEntityBucketHit(
      commaSpacedExactMap,
      seenCommaExact,
      normalizeExactCommaSpacing(ent.key),
      ent.key
    );
    pushEntityBucketHit(
      commaSpacedExactMap,
      seenCommaExact,
      normalizeExactCommaSpacing(ent.label),
      ent.key
    );

    const seenFolded = new Set<string>();
    pushEntityBucketHit(
      foldedMap,
      seenFolded,
      normalizeCommaFoldedToken(ent.key),
      ent.key
    );
    pushEntityBucketHit(
      foldedMap,
      seenFolded,
      normalizeCommaFoldedToken(ent.label),
      ent.key
    );
    if (ent.rawEntity) {
      pushEntityBucketHit(
        foldedMap,
        seenFolded,
        normalizeCommaFoldedToken(ent.rawEntity),
        ent.key
      );
    }

    const rawCode = String(ent.rawCode ?? "").trim();
    if (rawCode) {
      pushEntityBucketHit(foldedMap, seenFolded, foldAsciiFast(rawCode), ent.key);
      if (/^\d{1,2}$/.test(rawCode)) {
        const padded2 = rawCode.padStart(2, "0");
        pushEntityBucketHit(foldedMap, seenFolded, padded2, ent.key);
        if (padded2.startsWith("0")) {
          pushEntityBucketHit(foldedMap, seenFolded, padded2.slice(1), ent.key);
        }
      } else if (/^\d{3,4}$/.test(rawCode)) {
        const padded4 = rawCode.padStart(4, "0");
        pushEntityBucketHit(foldedMap, seenFolded, padded4, ent.key);
        if (padded4.startsWith("0")) {
          pushEntityBucketHit(foldedMap, seenFolded, padded4.slice(1), ent.key);
        }
      } else if (/^\d{5,6}$/.test(rawCode)) {
        const padded6 = rawCode.padStart(6, "0");
        pushEntityBucketHit(foldedMap, seenFolded, padded6, ent.key);
        if (padded6.startsWith("0")) {
          pushEntityBucketHit(foldedMap, seenFolded, padded6.slice(1), ent.key);
        }
      }
    }
  }

  return {
    uniqueEntities,
    strictExactMap,
    commaSpacedExactMap,
    foldedMap,
    hasCommaEntity,
  };
}

function lookupExactEntityHits(
  rawToken: string,
  tables: EntityLookupTables
): string[] | undefined {
  const trimmed = rawToken.trim();
  if (!trimmed) return undefined;
  const strictHits = tables.strictExactMap.get(trimmed);
  if (strictHits && strictHits.length > 0) return strictHits;
  const commaHits = tables.commaSpacedExactMap.get(
    normalizeExactCommaSpacing(trimmed)
  );
  if (commaHits && commaHits.length > 0) return commaHits;
  return undefined;
}

function resolveRawTokensToEntityKeys(
  rawTokens: ReadonlyArray<string>,
  tables: EntityLookupTables,
  extraFoldedTokens?: ReadonlyArray<string>
): string[] {
  const uniqueRawTokens = Array.from(
    new Set(rawTokens.map((t) => t.trim()).filter(Boolean))
  );
  const hasExtraFolded = Boolean(extraFoldedTokens && extraFoldedTokens.length > 0);
  if (uniqueRawTokens.length === 0 && !hasExtraFolded) return [];

  const matchedSet = new Set<string>();

  for (const rawTok of uniqueRawTokens) {
    // Step A: Exact case & diacritic match first (preserves distinct case/accent entity keys)
    const exactHits = lookupExactEntityHits(rawTok, tables);
    if (exactHits && exactHits.length > 0) {
      for (const k of exactHits) matchedSet.add(k);
      continue;
    }

    // Step B: Folded / rawEntity / padded INE rawCode fallback ONLY when 0 exact matches exist
    const foldedTok = normalizeCommaFoldedToken(rawTok);
    if (!foldedTok) continue;
    const foldedHits = tables.foldedMap.get(foldedTok);
    if (foldedHits) {
      for (const k of foldedHits) matchedSet.add(k);
    }
  }

  if (extraFoldedTokens) {
    for (const foldedTok of new Set(extraFoldedTokens)) {
      if (!foldedTok) continue;
      const foldedHits = tables.foldedMap.get(foldedTok);
      if (foldedHits) {
        for (const k of foldedHits) matchedSet.add(k);
      }
    }
  }

  if (matchedSet.size === 0) return [];
  return tables.uniqueEntities
    .filter((e) => matchedSet.has(e.key))
    .map((e) => e.key);
}

/**
 * Parses inbound `?entities=` in `O(|entities| + |uniqueTokens|)` supporting OWID's canonical `~`
 * delimiter (preserving literal commas and exact case/diacritic distinctions across sibling entity
 * keys) while maintaining backward compatibility with single comma-containing entity values,
 * accent-folded/composite/INE-code queries, and legacy comma-delimited URLs.
 * Falls back to `[]` (all active) when `0` tokens match or all available entities match.
 */
export function parseChartEntitiesParam(
  rawEntitiesParam: string | null | undefined,
  availableEntities: ReadonlyArray<ChartEntityOption>
): string[] {
  const trimmed = String(rawEntitiesParam ?? "").trim();
  if (!trimmed || availableEntities.length === 0) return [];

  const tables = buildEntityLookupTables(availableEntities);
  if (tables.uniqueEntities.length === 0) return [];

  let matchedKeys: string[] = [];

  if (trimmed.includes("~")) {
    matchedKeys = resolveRawTokensToEntityKeys(trimmed.split("~"), tables);
  } else {
    // 1. Single-entity whole-string check: exact key/label match first, then folded fallback.
    const exactWholeHits = lookupExactEntityHits(trimmed, tables);
    if (exactWholeHits && exactWholeHits.length > 0) {
      const exactSet = new Set(exactWholeHits);
      matchedKeys = tables.uniqueEntities
        .filter((e) => exactSet.has(e.key))
        .map((e) => e.key);
    } else {
      const foldedWholeHits = tables.foldedMap.get(
        normalizeCommaFoldedToken(trimmed)
      );
      if (foldedWholeHits && foldedWholeHits.length > 0) {
        const foldedSet = new Set(foldedWholeHits);
        matchedKeys = tables.uniqueEntities
          .filter((e) => foldedSet.has(e.key))
          .map((e) => e.key);
      } else if (trimmed.includes(",")) {
        // 2. Multi-entity legacy comma-delimited string without `~`:
        //    Fast-path when no available entity contains `,`, otherwise greedily extract
        //    known comma-containing entity keys/labels longest-first (exact before folded).
        if (!tables.hasCommaEntity) {
          matchedKeys = resolveRawTokensToEntityKeys(trimmed.split(","), tables);
        } else {
          const untrimmedSegments = trimmed.split(",");
          const trimmedSegments = untrimmedSegments.map((s) => s.trim());
          const foldCache = new Map<string, string>();
          const getFoldedSeg = (seg: string): string => {
            const cached = foldCache.get(seg);
            if (cached !== undefined) return cached;
            const folded = foldAsciiFast(seg);
            foldCache.set(seg, folded);
            return folded;
          };

          interface MultiCommaCandidate {
            isExact: boolean;
            segParts: string[];
            foldedToken: string;
          }

          const seenExactCand = new Set<string>();
          const seenFoldedCand = new Set<string>();
          const candidatesByFirstFoldedSeg = new Map<string, MultiCommaCandidate[]>();

          const registerCandidate = (
            firstFolded: string,
            cand: MultiCommaCandidate
          ): void => {
            const bucket = candidatesByFirstFoldedSeg.get(firstFolded);
            if (bucket) {
              bucket.push(cand);
            } else {
              candidatesByFirstFoldedSeg.set(firstFolded, [cand]);
            }
          };

          for (const ent of tables.uniqueEntities) {
            for (const candidateRaw of [ent.key, ent.label]) {
              if (!candidateRaw || !candidateRaw.includes(",")) continue;
              const exactParts = candidateRaw.split(",").map((p) => p.trim());
              if (exactParts.length < 2) continue;
              const exactKey = exactParts.join(",");
              if (!seenExactCand.has(exactKey)) {
                seenExactCand.add(exactKey);
                registerCandidate(getFoldedSeg(exactParts[0]), {
                  isExact: true,
                  segParts: exactParts,
                  foldedToken: exactParts.map(getFoldedSeg).join(","),
                });
              }
            }

            for (const candidateRaw of [ent.key, ent.label, ent.rawEntity]) {
              if (!candidateRaw || !candidateRaw.includes(",")) continue;
              const foldedParts = candidateRaw
                .split(",")
                .map((p) => getFoldedSeg(p.trim()));
              if (foldedParts.length < 2) continue;
              const foldedKey = foldedParts.join(",");
              if (!seenFoldedCand.has(foldedKey)) {
                seenFoldedCand.add(foldedKey);
                registerCandidate(foldedParts[0], {
                  isExact: false,
                  segParts: foldedParts,
                  foldedToken: foldedKey,
                });
              }
            }
          }

          for (const bucket of candidatesByFirstFoldedSeg.values()) {
            bucket.sort(
              (a, b) =>
                b.segParts.length - a.segParts.length ||
                (b.isExact ? 1 : 0) - (a.isExact ? 1 : 0) ||
                b.foldedToken.length - a.foldedToken.length
            );
          }

          const rawMatchedTokens: string[] = [];
          const foldedOnlyTokens: string[] = [];
          let idx = 0;
          while (idx < trimmedSegments.length) {
            const firstFolded = getFoldedSeg(trimmedSegments[idx]);
            const bucket = candidatesByFirstFoldedSeg.get(firstFolded);
            let matchedCand: MultiCommaCandidate | null = null;

            if (bucket) {
              for (const cand of bucket) {
                const len = cand.segParts.length;
                if (idx + len > trimmedSegments.length) continue;
                let allSegsMatch = true;
                for (let k = 0; k < len; k += 1) {
                  const segVal = cand.isExact
                    ? trimmedSegments[idx + k]
                    : getFoldedSeg(trimmedSegments[idx + k]);
                  if (segVal !== cand.segParts[k]) {
                    allSegsMatch = false;
                    break;
                  }
                }
                if (allSegsMatch) {
                  matchedCand = cand;
                  break;
                }
              }
            }

            if (matchedCand) {
              const len = matchedCand.segParts.length;
              if (matchedCand.isExact) {
                rawMatchedTokens.push(
                  untrimmedSegments.slice(idx, idx + len).join(",").trim()
                );
              } else {
                foldedOnlyTokens.push(matchedCand.foldedToken);
              }
              idx += len;
            } else {
              if (trimmedSegments[idx]) {
                rawMatchedTokens.push(trimmedSegments[idx]);
              }
              idx += 1;
            }
          }

          matchedKeys = resolveRawTokensToEntityKeys(
            rawMatchedTokens,
            tables,
            foldedOnlyTokens
          );
        }
      }
    }
  }

  if (
    matchedKeys.length === 0 ||
    matchedKeys.length === tables.uniqueEntities.length
  ) {
    return [];
  }
  return matchedKeys;
}

export function serializeChartEntitiesParam(
  selectedKeys: ReadonlyArray<string>,
  availableEntities: ReadonlyArray<ChartEntityOption>
): string {
  if (
    selectedKeys.length === 0 ||
    (availableEntities.length > 0 && selectedKeys.length >= availableEntities.length)
  ) {
    return "";
  }
  return selectedKeys.join("~");
}

/**
 * Safe relative percentage change `(endVal - startVal) / |startVal| * 100`.
 * Strictly returns `null` (NEVER `NaN` or `Infinity`) whenever baseline is `0`, `null`, or non-finite.
 */
export function computeSafeRelativeChangePct(
  startVal: number | null | undefined,
  endVal: number | null | undefined
): number | null {
  if (
    startVal === null ||
    startVal === undefined ||
    endVal === null ||
    endVal === undefined ||
    !Number.isFinite(startVal) ||
    !Number.isFinite(endVal) ||
    Math.abs(startVal) < 1e-12
  ) {
    return null;
  }
  const pct = ((endVal - startVal) / Math.abs(startVal)) * 100;
  return Number.isFinite(pct) ? pct : null;
}

/**
 * Computes safe cross-sectional `%` share (or `%` deviation from mean if negative values exist).
 * Strictly returns `null` when denominator is `0` so `NaN%` / `Infinity%` can never appear.
 */
export function computeSafeCrossSectionalPctMap(
  values: ReadonlyArray<number | null | undefined>
): Array<{ pct: number | null; kind: "share" | "deviation" }> {
  const finiteVals = values.filter(
    (v): v is number => v !== null && v !== undefined && Number.isFinite(v)
  );
  if (finiteVals.length === 0) {
    return values.map(() => ({ pct: null, kind: "share" }));
  }

  const hasNegative = finiteVals.some((v) => v < 0);
  if (!hasNegative) {
    const sum = finiteVals.reduce((acc, v) => acc + v, 0);
    if (sum <= 1e-12) {
      return values.map(() => ({ pct: null, kind: "share" }));
    }
    return values.map((v) => {
      if (v === null || v === undefined || !Number.isFinite(v)) {
        return { pct: null, kind: "share" };
      }
      const pct = (v / sum) * 100;
      return { pct: Number.isFinite(pct) ? pct : null, kind: "share" };
    });
  }

  const mean = finiteVals.reduce((acc, v) => acc + v, 0) / finiteVals.length;
  if (Math.abs(mean) < 1e-12) {
    return values.map(() => ({ pct: null, kind: "deviation" }));
  }
  return values.map((v) => {
    if (v === null || v === undefined || !Number.isFinite(v)) {
      return { pct: null, kind: "deviation" };
    }
    const pct = ((v - mean) / Math.abs(mean)) * 100;
    return { pct: Number.isFinite(pct) ? pct : null, kind: "deviation" };
  });
}

export function formatSignedPctEs(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return "—";
  }
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toLocaleString("es-BO", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

export function formatSharePctEs(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return "—";
  }
  return `${pct.toLocaleString("es-BO", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

export function formatChartNumberEs(
  val: number | string | null | undefined,
  compact = false
): string {
  if (val === null || val === undefined || val === "") return "—";
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num)) {
    return scrubLayer1TextEs(String(val)) || "—";
  }
  if (compact) {
    const abs = Math.abs(num);
    if (abs >= 1_000_000_000) {
      return `${(num / 1_000_000_000).toLocaleString("es-BO", {
        maximumFractionDigits: 1,
      })} mil M`;
    }
    if (abs >= 1_000_000) {
      return `${(num / 1_000_000).toLocaleString("es-BO", {
        maximumFractionDigits: 1,
      })} M`;
    }
    if (abs >= 10_000) {
      return `${(num / 1_000).toLocaleString("es-BO", {
        maximumFractionDigits: 1,
      })} mil`;
    }
  }
  if (Number.isInteger(num)) {
    return num.toLocaleString("es-BO");
  }
  return num.toLocaleString("es-BO", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  });
}

export function formatChartColumnLabelEs(col: Pick<PrecomputedViewColumn, "name" | "label">): string {
  let clean = scrubLayer1TextEs(col.label || col.name);
  if (!clean) clean = col.name;

  clean = clean
    .replace(/^Codigo iso$/i, "Código ISO")
    .replace(/^Codigo ine$/i, "Código INE")
    .replace(/^Anio$/i, "Año")
    .replace(/\bVariacion\b/g, "Variación")
    .replace(/\bParticipacion\b/g, "Participación")
    .replace(/\bPoblacion\b/g, "Población")
    .replace(/\bColaboracion\b/g, "Colaboración")
    .replace(/\bInstitucion\b/g, "Institución")
    .replace(/\s+musd$/i, " (millones USD)")
    .replace(/\s+usd\s+m2$/i, " (USD/m²)")
    .replace(/\s+pct$/i, " (%)")
    .replace(/\bpor\s+10k\s+hab$/i, "por 10 mil hab.")
    .replace(/\bpor\s+100k\b/gi, "por 100 mil");

  return clean.trim();
}

const DEPT_NAME_TO_CODE: ReadonlyMap<string, string> = new Map<string, string>([
  ["chuquisaca", "01"],
  ["chq", "01"],
  ["sucre", "01"],
  ["la paz", "02"],
  ["lpz", "02"],
  ["cochabamba", "03"],
  ["cba", "03"],
  ["cbba", "03"],
  ["oruro", "04"],
  ["oru", "04"],
  ["potosi", "05"],
  ["pts", "05"],
  ["tarija", "06"],
  ["tja", "06"],
  ["santa cruz", "07"],
  ["scz", "07"],
  ["beni", "08"],
  ["el beni", "08"],
  ["ben", "08"],
  ["pando", "09"],
  ["pnd", "09"],
]);

/**
 * Resolves a row's canonical 2-digit (`"01".."09"`) or 6-digit (`"010101".."090503"`)
 * INE DPA polygon code with zero-padding and prototype-safe accent-folded territorial name fallback.
 */
export function resolveCanonicalTerritoryCode(
  row: Record<string, string | number | null>,
  mapLevel: OwidMapLevel,
  entityCodeField?: string | null,
  entityField?: string | null,
  features?: ReadonlyArray<BoliviaDepartmentFeature | BoliviaMunicipalityFeature>
): string | null {
  const rawCodeCandidate =
    getOwnRowValue(row, entityCodeField) ??
    getOwnRowValue(row, "codigo_ine") ??
    getOwnRowValue(row, "departamento_codigo") ??
    getOwnRowValue(row, "municipio_codigo") ??
    getOwnRowValue(row, "cod_ine") ??
    getOwnRowValue(row, "codigo");

  if (rawCodeCandidate !== null && rawCodeCandidate !== undefined) {
    const s = String(rawCodeCandidate).trim();
    if (mapLevel === "departamento" && /^\d{1,2}$/.test(s)) {
      const n = Number(s);
      if (n >= 1 && n <= 9) {
        return String(n).padStart(2, "0");
      }
    }
    if (mapLevel === "municipio" && /^\d{5,6}$/.test(s)) {
      return s.padStart(6, "0");
    }
  }

  const rawNameCandidate =
    getOwnRowValue(row, entityField) ??
    getOwnRowValue(row, "departamento") ??
    getOwnRowValue(row, "municipio_etiqueta") ??
    getOwnRowValue(row, "municipio") ??
    getOwnRowValue(row, "nombre");

  if (rawNameCandidate !== null && rawNameCandidate !== undefined) {
    const folded = foldSpanish(String(rawNameCandidate))
      .replace(/^departamento\s+de\s+/, "")
      .replace(/^municipio\s+de\s+/, "")
      .trim();

    if (mapLevel === "departamento") {
      const mappedCode = DEPT_NAME_TO_CODE.get(folded);
      if (mappedCode !== undefined) {
        return mappedCode;
      }
      if (features) {
        const hit = features.find(
          (f) =>
            foldSpanish(f.nombre) === folded ||
            ("sigla" in f && foldSpanish(f.sigla) === folded)
        );
        if (hit) return hit.codigo;
      }
    } else if (mapLevel === "municipio" && features) {
      if (folded === "la paz" || folded === "nuestra senora de la paz") {
        const lp = features.find((f) => f.codigo === "020101");
        if (lp) return lp.codigo;
      }
      const hit = features.find((f) => {
        const fName = foldSpanish(f.nombre);
        if (fName === folded) return true;
        if ("departamento" in f) {
          const composite = foldSpanish(`${f.nombre} (${f.departamento})`);
          if (composite === folded) return true;
        }
        return false;
      });
      if (hit) return hit.codigo;
    }
  }

  return null;
}
