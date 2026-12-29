import { useEffect, useId, useMemo, useState } from "react";
import { scrubLayer1TextEs } from "../../lib/humanLabels";
import {
  compareTimeTuples,
  computeSafeCrossSectionalPctMap,
  computeSafeRelativeChangePct,
  formatChartColumnLabelEs,
  formatChartNumberEs,
  formatSharePctEs,
  formatSignedPctEs,
  toSortableTimeKey,
  type DisambiguatedChartRow,
  type ChartValueMode,
} from "../../lib/chartUrlState";
import type { FullPrecomputedViewPayload, OwidColumnType } from "../../types/catalog";

const ES_BO_COLLATOR = new Intl.Collator("es-BO", {
  numeric: true,
  sensitivity: "base",
});

export interface SortableDataTableProps {
  payload: FullPrecomputedViewPayload | null;
  title: string;
  bundleTitle: string;
  filteredRows: ReadonlyArray<DisambiguatedChartRow>;
  activeMetric: string;
  mode: ChartValueMode;
}

interface TableColumnDescriptor {
  key: string;
  label: string;
  type: OwidColumnType;
  kind: "source" | "abs_delta" | "rel_pct";
}

interface EnrichedTableRow {
  rowKey: string;
  rawRow: Record<string, string | number | null>;
  entityLabel: string;
  absDelta: number | null;
  relPct: number | null;
  relFormat: "signed" | "share";
}

export function SortableDataTable({
  payload,
  title,
  bundleTitle,
  filteredRows,
  activeMetric,
  mode,
}: SortableDataTableProps) {
  const captionId = useId();
  const [sortColKey, setSortColKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"ascending" | "descending">("ascending");
  const [sortAnnouncement, setSortAnnouncement] = useState("");

  const cleanTitle = scrubLayer1TextEs(payload?.title || title) || "Tabla de datos";
  const cleanBundle = scrubLayer1TextEs(bundleTitle) || "Datos Bolivia";

  useEffect(() => {
    setSortColKey(null);
    setSortDir("ascending");
    setSortAnnouncement("");
  }, [payload?.node_key]);

  const enrichedRows: EnrichedTableRow[] = useMemo(() => {
    if (!payload) return [];

    if (payload.time_field) {
      // Per-entity earliest finite baseline inside active time window
      const baselineByEntity = new Map<string, { tRaw: string; val: number }>();
      for (const d of filteredRows) {
        const num = Number(d.row[activeMetric]);
        if (!Number.isFinite(num) || !d.timeValue) continue;
        const seriesKey = payload.entity_field ? d.entityKey : "__single__";
        const prev = baselineByEntity.get(seriesKey);
        if (!prev) {
          baselineByEntity.set(seriesKey, { tRaw: d.timeValue, val: num });
        } else {
          const pKey = toSortableTimeKey(prev.tRaw);
          const cKey = toSortableTimeKey(d.timeValue);
          if (
            pKey &&
            cKey &&
            compareTimeTuples(
              { year: cKey.year, month: cKey.monthStart, day: cKey.dayStart },
              { year: pKey.year, month: pKey.monthStart, day: pKey.dayStart }
            ) < 0
          ) {
            baselineByEntity.set(seriesKey, { tRaw: d.timeValue, val: num });
          }
        }
      }

      return filteredRows.map((d) => {
        const seriesKey = payload.entity_field ? d.entityKey : "__single__";
        const base = baselineByEntity.get(seriesKey);
        const cur = Number(d.row[activeMetric]);
        const validCur = Number.isFinite(cur) ? cur : null;
        const absDelta =
          base && validCur !== null && Number.isFinite(validCur - base.val)
            ? validCur - base.val
            : null;
        const relPct =
          base && validCur !== null
            ? computeSafeRelativeChangePct(base.val, validCur)
            : null;

        return {
          rowKey: `${d.entityKey}__${d.timeValue ?? ""}__${d.rowIndex}`,
          rawRow: d.row,
          entityLabel: d.entityLabel,
          absDelta,
          relPct,
          relFormat: "signed",
        };
      });
    }

    // Cross-sectional view: compute safe share (%) or deviation (%)
    const rawVals = filteredRows.map((d) => {
      const n = Number(d.row[activeMetric]);
      return Number.isFinite(n) ? n : null;
    });
    const relEntries = computeSafeCrossSectionalPctMap(rawVals);

    return filteredRows.map((d, idx) => {
      const entry = relEntries[idx];
      return {
        rowKey: `${d.entityKey}__${d.rowIndex}`,
        rawRow: d.row,
        entityLabel: d.entityLabel,
        absDelta: null,
        relPct: entry?.pct ?? null,
        relFormat: entry?.kind === "deviation" ? "signed" : "share",
      };
    });
  }, [activeMetric, filteredRows, payload]);

  const columns: TableColumnDescriptor[] = useMemo(() => {
    if (!payload) return [];
    const baseCols: TableColumnDescriptor[] = payload.columns.map((c) => ({
      key: c.name,
      label: formatChartColumnLabelEs(c),
      type: c.type,
      kind: "source",
    }));

    if (payload.time_field) {
      baseCols.push(
        {
          key: "__owid_abs_delta",
          label: "Cambio absoluto",
          type: "number",
          kind: "abs_delta",
        },
        {
          key: "__owid_rel_pct",
          label: "Cambio relativo (%)",
          type: "number",
          kind: "rel_pct",
        }
      );
    } else {
      const hasDeviation = enrichedRows.some((r) => r.relFormat === "signed");
      baseCols.push({
        key: "__owid_rel_pct",
        label: hasDeviation ? "Cambio relativo (%)" : "Participación (%)",
        type: "number",
        kind: "rel_pct",
      });
    }
    return baseCols;
  }, [enrichedRows, payload]);

  const sortedRows = useMemo(() => {
    if (!sortColKey) return enrichedRows;
    const col = columns.find((c) => c.key === sortColKey);
    if (!col) return enrichedRows;

    const dirFactor = sortDir === "ascending" ? 1 : -1;

    const extractRaw = (item: EnrichedTableRow): string | number | null => {
      if (col.kind === "abs_delta") return item.absDelta;
      if (col.kind === "rel_pct") return item.relPct;
      if (payload?.entity_field && col.key === payload.entity_field && item.entityLabel) {
        return item.entityLabel;
      }
      const v = Object.hasOwn(item.rawRow, col.key)
        ? item.rawRow[col.key]
        : undefined;
      return v === undefined ? null : v;
    };

    const copy = [...enrichedRows];
    copy.sort((a, b) => {
      const va = extractRaw(a);
      const vb = extractRaw(b);

      const aNull =
        va === null ||
        va === undefined ||
        va === "" ||
        (col.type === "number" && !Number.isFinite(Number(va)));
      const bNull =
        vb === null ||
        vb === undefined ||
        vb === "" ||
        (col.type === "number" && !Number.isFinite(Number(vb)));

      // Missing / null values always stay at the bottom regardless of sort direction
      if (aNull && bNull) return 0;
      if (aNull) return 1;
      if (bNull) return -1;

      if (col.type === "number") {
        const diff = Number(va) - Number(vb);
        return diff === 0 ? 0 : diff * dirFactor;
      }

      if (col.type === "temporal") {
        const ta = toSortableTimeKey(va);
        const tb = toSortableTimeKey(vb);
        if (ta && tb) {
          const cmp = compareTimeTuples(
            { year: ta.year, month: ta.monthStart, day: ta.dayStart },
            { year: tb.year, month: tb.monthStart, day: tb.dayStart }
          );
          if (cmp !== 0) return cmp * dirFactor;
        }
      }

      return ES_BO_COLLATOR.compare(String(va), String(vb)) * dirFactor;
    });

    return copy;
  }, [columns, enrichedRows, payload?.entity_field, sortColKey, sortDir]);

  const handleSortClick = (col: TableColumnDescriptor) => {
    let nextDir: "ascending" | "descending" = "ascending";
    if (sortColKey === col.key) {
      nextDir = sortDir === "ascending" ? "descending" : "ascending";
    }
    setSortColKey(col.key);
    setSortDir(nextDir);
    setSortAnnouncement(
      `Ordenado por ${col.label}, orden ${
        nextDir === "ascending" ? "ascendente" : "descendente"
      }, ${enrichedRows.length} filas`
    );
  };

  if (!payload) {
    return (
      <div className="p-4 rounded-[3px] border border-[var(--dm-border)] bg-[#fbfaf6] text-xs text-[var(--dm-text-muted)]">
        Tabla de datos precalculada de {cleanTitle} dentro del paquete {cleanBundle},
        lista para ordenamiento e inspección pública.
      </div>
    );
  }

  return (
    <div className="space-y-2.5 min-w-0 max-w-full">
      <div role="status" aria-live="polite" className="sr-only">
        {sortAnnouncement}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dm-text-muted)] tabular-nums">
        <span>
          Mostrando <strong className="text-[var(--dm-primary)]">{sortedRows.length}</strong>{" "}
          {sortedRows.length === 1 ? "registro verificado" : "registros verificados"}
          {mode === "relative" ? " · Modo cambio relativo (%)" : ""}
        </span>
        <span>Haz clic en cualquier encabezado para ordenar</span>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        className="overflow-x-auto max-w-full border border-[var(--dm-border)] rounded-[3px] max-h-[460px] overflow-y-auto bg-white"
      >
        <table className="w-full min-w-[440px] text-xs tabular-nums text-left border-collapse">
          <caption id={captionId} className="sr-only">
            Tabla de datos ordenable: {cleanTitle}
          </caption>
          <thead className="bg-[var(--dm-surface-low)] sticky top-0 z-10 border-b border-[var(--dm-border)]">
            <tr>
              {columns.map((col) => {
                const isSorted = sortColKey === col.key;
                const isRelativeHighlight =
                  mode === "relative" && col.kind === "rel_pct";
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={isSorted ? sortDir : undefined}
                    className={`p-0 align-middle whitespace-nowrap border-b border-[var(--dm-border)] ${
                      isRelativeHighlight ? "bg-[#eef3ff]" : ""
                    }`}
                  >
                    <button
                      type="button"
                      aria-description="Ordenable"
                      onClick={() => handleSortClick(col)}
                      className="w-full min-h-[36px] px-3 py-2 text-left font-bold text-[var(--dm-primary)] hover:bg-[#ece9df] focus-visible:outline-2 focus-visible:outline-[var(--dm-interactive)] -outline-offset-2 inline-flex items-center justify-between gap-1.5 cursor-pointer transition-colors"
                    >
                      <span>{col.label}</span>
                      <span
                        aria-hidden="true"
                        className={`text-[10px] ${
                          isSorted
                            ? "text-[var(--dm-accent)]"
                            : "text-[var(--dm-text-subtle)] opacity-60"
                        }`}
                      >
                        {isSorted
                          ? sortDir === "ascending"
                            ? "▲"
                            : "▼"
                          : "⇅"}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--dm-border-subtle)] bg-white">
            {sortedRows.map((item, rIdx) => (
              <tr key={item.rowKey} className="hover:bg-[#fbfaf6]">
                {columns.map((col, cIdx) => {
                  let cellText = "—";
                  if (col.kind === "abs_delta") {
                    if (item.absDelta !== null && Number.isFinite(item.absDelta)) {
                      const sign = item.absDelta > 0 ? "+" : "";
                      cellText = `${sign}${formatChartNumberEs(item.absDelta)}`;
                    }
                  } else if (col.kind === "rel_pct") {
                    cellText =
                      item.relFormat === "signed"
                        ? formatSignedPctEs(item.relPct)
                        : formatSharePctEs(item.relPct);
                  } else if (
                    payload.entity_field &&
                    col.key === payload.entity_field &&
                    item.entityLabel
                  ) {
                    cellText = item.entityLabel;
                  } else {
                    const rawVal = Object.hasOwn(item.rawRow, col.key)
                      ? item.rawRow[col.key]
                      : undefined;
                    if (rawVal === null || rawVal === undefined || rawVal === "") {
                      cellText = "—";
                    } else if (col.type === "number") {
                      cellText = formatChartNumberEs(rawVal);
                    } else {
                      cellText = scrubLayer1TextEs(String(rawVal)) || String(rawVal);
                    }
                  }

                  const alignRight = col.type === "number";
                  if (cIdx === 0 && col.type !== "number") {
                    return (
                      <th
                        key={`${rIdx}-${col.key}`}
                        scope="row"
                        className="px-3 py-2 font-semibold text-[var(--dm-primary)] whitespace-nowrap bg-inherit"
                      >
                        {cellText}
                      </th>
                    );
                  }
                  return (
                    <td
                      key={`${rIdx}-${col.key}`}
                      className={`px-3 py-2 whitespace-nowrap text-[var(--dm-text)] ${
                        alignRight ? "text-right font-medium" : ""
                      }`}
                    >
                      {cellText}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
