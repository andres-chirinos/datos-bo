import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { scrubLayer1TextEs } from "../../lib/humanLabels";
import { OWID_CHOROPLETH_RAMP } from "../../lib/chartExport";
import {
  formatChartColumnLabelEs,
  formatChartNumberEs,
  resolveCanonicalTerritoryCode,
  type ChartTabKey,
} from "../../lib/chartUrlState";
import { buildSharedEntityPath } from "../../lib/routing";
import type {
  BoliviaDepartamentosGeo,
  BoliviaDepartmentFeature,
  BoliviaMunicipalityFeature,
  BoliviaMunicipiosGeo,
  FullPrecomputedViewPayload,
  OwidMapLevel,
} from "../../types/catalog";

export interface BoliviaChoroplethMapProps {
  payload: FullPrecomputedViewPayload | null;
  mapLevel: OwidMapLevel | null;
  title: string;
  departamentosGeo: BoliviaDepartamentosGeo | null;
  municipiosGeo: BoliviaMunicipiosGeo | null;
  timeDomain: ReadonlyArray<string>;
  selectedPeriod: string | null;
  onSelectPeriod: (period: string) => void;
  activeMetric: string;
  onSelectMetric: (metric: string) => void;
  onSelectTab: (tab: ChartTabKey) => void;
}

interface AggregatedTerritoryStat {
  value: number;
  count: number;
}

export function BoliviaChoroplethMap({
  payload,
  mapLevel,
  title,
  departamentosGeo,
  municipiosGeo,
  timeDomain,
  selectedPeriod,
  onSelectPeriod,
  activeMetric,
  onSelectMetric,
  onSelectTab,
}: BoliviaChoroplethMapProps) {
  const [focusedCode, setFocusedCode] = useState<string | null>(null);
  const cleanTitle = scrubLayer1TextEs(payload?.title || title) || "Mapa coroplético";

  const metricCol = useMemo(
    () => payload?.columns.find((c) => c.name === activeMetric) ?? null,
    [activeMetric, payload?.columns]
  );
  const metricLabel = useMemo(
    () =>
      metricCol
        ? formatChartColumnLabelEs(metricCol)
        : scrubLayer1TextEs(payload?.unit || activeMetric) || "Valor",
    [activeMetric, metricCol, payload?.unit]
  );
  const cleanUnit = scrubLayer1TextEs(payload?.unit || "");

  const activeFeatures: ReadonlyArray<
    BoliviaDepartmentFeature | BoliviaMunicipalityFeature
  > =
    mapLevel === "departamento"
      ? departamentosGeo?.features ?? []
      : mapLevel === "municipio"
        ? municipiosGeo?.features ?? []
        : [];

  const viewBoxStr =
    (mapLevel === "departamento"
      ? departamentosGeo?.viewBox || departamentosGeo?.view_box
      : mapLevel === "municipio"
        ? municipiosGeo?.viewBox || municipiosGeo?.view_box
        : undefined) || "0 0 600 640";

  const effectivePeriod =
    selectedPeriod && timeDomain.includes(selectedPeriod)
      ? selectedPeriod
      : timeDomain.length > 0
        ? timeDomain[timeDomain.length - 1]
        : null;

  const { statsByCode, minVal, maxVal, matchedCount } = useMemo(() => {
    const map = new Map<string, AggregatedTerritoryStat>();
    if (!mapLevel || !payload || activeFeatures.length === 0) {
      return { statsByCode: map, minVal: 0, maxVal: 1, matchedCount: 0 };
    }

    const timeField = payload.time_field;
    const periodRows =
      timeField && effectivePeriod
        ? payload.rows.filter(
            (r) =>
              String(
                Object.hasOwn(r, timeField) ? r[timeField] ?? "" : ""
              ).trim() === effectivePeriod
          )
        : payload.rows;

    const buckets = new Map<string, number[]>();
    for (const r of periodRows) {
      const code = resolveCanonicalTerritoryCode(
        r,
        mapLevel,
        payload.entity_code_field,
        payload.entity_field,
        activeFeatures
      );
      if (!code) continue;
      const rawMetricVal = Object.hasOwn(r, activeMetric)
        ? r[activeMetric]
        : undefined;
      const num = Number(rawMetricVal);
      if (!Number.isFinite(num)) continue;
      const list = buckets.get(code) ?? [];
      list.push(num);
      buckets.set(code, list);
    }

    const isRate = /_pct$|porcentaje|tasa|promedio|mediana/i.test(activeMetric);
    const isMax = /indice_h|max/i.test(activeMetric);

    for (const [code, nums] of buckets.entries()) {
      if (nums.length === 0) continue;
      const agg =
        nums.length === 1
          ? nums[0]
          : isRate
            ? nums.reduce((a, b) => a + b, 0) / nums.length
            : isMax
              ? Math.max(...nums)
              : nums.reduce((a, b) => a + b, 0);
      if (Number.isFinite(agg)) {
        map.set(code, { value: agg, count: nums.length });
      }
    }

    const values = Array.from(map.values())
      .map((s) => s.value)
      .sort((a, b) => a - b);
    return {
      statsByCode: map,
      minVal: values[0] ?? 0,
      maxVal: values[values.length - 1] ?? 1,
      matchedCount: map.size,
    };
  }, [activeFeatures, activeMetric, effectivePeriod, mapLevel, payload]);

  // Default active feature for accessible readout card (focused/hovered or highest value)
  const activeFeature = useMemo(() => {
    if (!mapLevel || activeFeatures.length === 0) return null;
    if (focusedCode) {
      const hit = activeFeatures.find((f) => f.codigo === focusedCode);
      if (hit) return hit;
    }
    let bestFeat = activeFeatures[0];
    let bestVal = -Infinity;
    for (const f of activeFeatures) {
      const st = statsByCode.get(f.codigo);
      if (st && st.value > bestVal) {
        bestVal = st.value;
        bestFeat = f;
      }
    }
    return bestFeat;
  }, [activeFeatures, focusedCode, mapLevel, statsByCode]);

  // Case B: National / Sectorial indicator (`map_level == null`) — placed AFTER all hooks!
  if (!mapLevel) {
    return (
      <div className="p-4 sm:p-6 rounded-[3px] border border-[var(--dm-border)] bg-[#fbfaf6] space-y-3 min-w-0 max-w-full">
        <div className="editorial-kicker">Cobertura territorial agregada</div>
        <h3 className="font-editorial text-lg font-semibold text-[var(--dm-primary)] m-0">
          Indicador nacional sin desagregación coroplética departamental o municipal
        </h3>
        <p className="text-xs sm:text-sm text-[var(--dm-text-muted)] leading-relaxed max-w-2xl m-0">
          Esta visualización representa una serie agregada a nivel nacional o sectorial en
          Bolivia. Para analizar la evolución histórica completa o inspeccionar los valores
          verificados corte por corte, utiliza las vistas de gráfico o tabla.
        </p>
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => onSelectTab("grafico")}
            className="min-h-[34px] px-3.5 py-1.5 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white text-xs font-bold cursor-pointer transition-colors"
          >
            Ver serie en Gráfico →
          </button>
          <button
            type="button"
            onClick={() => onSelectTab("tabla")}
            className="min-h-[34px] px-3.5 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] cursor-pointer transition-colors"
          >
            Consultar valores en Tabla →
          </button>
        </div>
      </div>
    );
  }

  const span = Math.max(1e-9, maxVal - minVal);
  const colorForValue = (val: number | undefined): string => {
    if (val === undefined || !Number.isFinite(val)) return "#eae7df";
    const ratio = Math.max(0, Math.min(0.9999, (val - minVal) / span));
    const idx = Math.floor(ratio * OWID_CHOROPLETH_RAMP.length);
    return OWID_CHOROPLETH_RAMP[idx] || "#1d4e6e";
  };

  const activeStat = activeFeature ? statsByCode.get(activeFeature.codigo) : undefined;
  const periodIdx =
    effectivePeriod && timeDomain.length > 0
      ? Math.max(0, timeDomain.indexOf(effectivePeriod))
      : 0;

  return (
    <div className="space-y-3 min-w-0 max-w-full">
      {/* Map Toolbar: Year/Period & Metric Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-[2px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] text-xs min-w-0">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="font-bold text-[var(--dm-primary)]">
            {mapLevel === "departamento"
              ? "Cartografía departamental · 9 departamentos"
              : `Cartografía municipal · ${activeFeatures.length || 343} municipios`}
          </span>
          <span className="text-[var(--dm-text-muted)] tabular-nums">
            ({matchedCount} con dato reportado)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full">
          {payload && payload.value_fields.length > 1 && (
            <label className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
              <span className="text-[var(--dm-text-muted)] shrink-0">Indicador:</span>
              <select
                aria-label="Indicador del mapa"
                value={activeMetric}
                onChange={(e) => onSelectMetric(e.target.value)}
                className="w-full sm:w-auto sm:max-w-[240px] max-w-full min-w-0 truncate px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white text-xs text-[var(--dm-primary)] font-semibold"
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

          {timeDomain.length >= 2 && effectivePeriod && (
            <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
              <label className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                <span className="text-[var(--dm-text-muted)] shrink-0">Corte:</span>
                <select
                  aria-label="Año o corte del mapa"
                  value={effectivePeriod}
                  onChange={(e) => onSelectPeriod(e.target.value)}
                  className="w-full sm:w-auto sm:max-w-[160px] max-w-full min-w-0 truncate px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white text-xs text-[var(--dm-primary)] font-bold tabular-nums"
                >
                  {timeDomain.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <input
                type="range"
                aria-label="Deslizador temporal del mapa"
                min={0}
                max={timeDomain.length - 1}
                value={periodIdx}
                onChange={(e) => {
                  const next = timeDomain[Number(e.target.value)];
                  if (next) onSelectPeriod(next);
                }}
                className="w-28 sm:w-36 max-w-full accent-[var(--dm-interactive)] cursor-pointer"
              />
            </div>
          )}
        </div>
      </div>

      {/* Choropleth SVG + Readout / Legend Grid (strict polygon-only cartography, zero bubble markers) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start min-w-0 max-w-full">
        <div className="lg:col-span-8 bg-[#fbfaf6] border border-[var(--dm-border-subtle)] rounded-[2px] p-2 sm:p-4 min-w-0 max-w-full overflow-hidden">
          {activeFeatures.length === 0 ? (
            <div className="min-h-[320px] flex items-center justify-center text-xs text-[var(--dm-text-muted)]">
              Cargando cartografía oficial de Bolivia ({mapLevel})...
            </div>
          ) : (
            <svg
              role="img"
              aria-label={`Mapa coroplético de Bolivia por ${mapLevel}: ${cleanTitle}`}
              viewBox={viewBoxStr}
              className="w-full h-auto max-h-[520px] max-w-full block mx-auto select-none"
            >
              <g>
                {activeFeatures.map((feat) => {
                  const d = feat.svg_path || feat.path;
                  const st = statsByCode.get(feat.codigo);
                  const fill = colorForValue(st?.value);
                  const isSelected = activeFeature?.codigo === feat.codigo;
                  const territoryName = scrubLayer1TextEs(feat.nombre);
                  const valDesc = st
                    ? `${formatChartNumberEs(st.value)}${cleanUnit ? ` ${cleanUnit}` : ""}`
                    : "Sin registro en este corte";

                  return (
                    <path
                      key={feat.codigo}
                      d={d}
                      data-code={feat.codigo}
                      data-territory={territoryName}
                      tabIndex={0}
                      aria-label={`${territoryName} (Código INE ${feat.codigo}): ${valDesc}`}
                      fill={fill}
                      stroke={
                        isSelected
                          ? "#b84a39"
                          : mapLevel === "municipio"
                            ? "#ffffff"
                            : "#ffffff"
                      }
                      strokeWidth={
                        isSelected
                          ? mapLevel === "municipio"
                            ? "1.5"
                            : "2.4"
                          : mapLevel === "municipio"
                            ? "0.38"
                            : "1.1"
                      }
                      onPointerEnter={() => setFocusedCode(feat.codigo)}
                      onFocus={() => setFocusedCode(feat.codigo)}
                      onClick={() => setFocusedCode(feat.codigo)}
                      className="cursor-pointer transition-opacity focus:outline-none hover:opacity-90"
                    />
                  );
                })}
              </g>

              {/* Departmental boundary mesh overlay on municipal choropleth (0 circles, pure <path>) */}
              {mapLevel === "municipio" &&
                departamentosGeo &&
                Array.isArray(departamentosGeo.features) &&
                departamentosGeo.features.length >= 9 && (
                  <g pointerEvents="none">
                    {departamentosGeo.features.map((dept) => (
                      <path
                        key={`mesh-${dept.codigo}`}
                        d={dept.svg_path || dept.path}
                        fill="none"
                        stroke="#1d4e6e"
                        strokeWidth="0.95"
                        strokeOpacity="0.65"
                      />
                    ))}
                  </g>
                )}

              {/* Crisp SVG department labels using pre-projected `label_xy` (never raw lon/lat!) */}
              {mapLevel === "departamento" && (
                <g pointerEvents="none">
                  {(activeFeatures as ReadonlyArray<BoliviaDepartmentFeature>).map(
                    (dept) => {
                      const lx = dept.label_xy?.[0];
                      const ly = dept.label_xy?.[1];
                      if (!Number.isFinite(lx) || !Number.isFinite(ly)) return null;
                      return (
                        <text
                          key={`lbl-${dept.codigo}`}
                          x={lx}
                          y={ly}
                          textAnchor="middle"
                          fontSize="11.5"
                          fontWeight="700"
                          fill="#1c242b"
                          stroke="#ffffff"
                          strokeWidth="2.8"
                          paintOrder="stroke"
                          fontFamily="Lato, sans-serif"
                        >
                          {scrubLayer1TextEs(dept.nombre)}
                        </text>
                      );
                    }
                  )}
                </g>
              )}
            </svg>
          )}
        </div>

        {/* Accessible Tooltip Readout Card + Sequential Color Legend */}
        <div className="lg:col-span-4 space-y-3 min-w-0 max-w-full">
          {activeFeature && (
            <div
              role="region"
              aria-label="Detalle territorial seleccionado"
              className="p-3.5 rounded-[3px] border border-[var(--dm-border)] bg-white space-y-2 tabular-nums"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="uppercase tracking-wider font-bold text-[var(--dm-accent)]">
                  {mapLevel === "departamento" ? "Departamento" : "Municipio"}
                </span>
                <span className="font-mono text-[var(--dm-text-muted)]">
                  Código INE {activeFeature.codigo}
                </span>
              </div>

              <div className="font-editorial text-lg font-semibold text-[var(--dm-primary)] leading-snug">
                {scrubLayer1TextEs(activeFeature.nombre)}
              </div>

              {"departamento" in activeFeature &&
                mapLevel === "municipio" &&
                activeFeature.departamento && (
                  <div className="text-xs text-[var(--dm-text-muted)]">
                    Departamento de {scrubLayer1TextEs(activeFeature.departamento)}
                    {activeFeature.provincia
                      ? ` · Provincia ${scrubLayer1TextEs(activeFeature.provincia)}`
                      : ""}
                  </div>
                )}

              {"capital" in activeFeature &&
                mapLevel === "departamento" &&
                activeFeature.capital && (
                  <div className="text-xs text-[var(--dm-text-muted)]">
                    Capital: {scrubLayer1TextEs(activeFeature.capital)}
                  </div>
                )}

              <div className="pt-2 border-t border-[var(--dm-border-subtle)] space-y-0.5">
                <div className="text-[11px] text-[var(--dm-text-muted)]">
                  {metricLabel}
                  {effectivePeriod ? ` (${effectivePeriod})` : ""}
                </div>
                <div className="text-xl font-bold text-[var(--dm-primary)]">
                  {activeStat ? formatChartNumberEs(activeStat.value) : "Sin datos"}
                  {activeStat && cleanUnit && cleanUnit !== metricLabel && (
                    <span className="text-xs font-normal text-[var(--dm-text-muted)] ml-1.5">
                      {cleanUnit}
                    </span>
                  )}
                </div>
                {activeStat && activeStat.count > 1 && (
                  <div className="text-[11px] text-[var(--dm-text-subtle)]">
                    Agregado de {activeStat.count} registros verificados
                  </div>
                )}
              </div>

              <div className="pt-1">
                <Link
                  to={buildSharedEntityPath(
                    "ine-dpa",
                    mapLevel === "departamento" ? "departamentos" : "municipios",
                    activeFeature.codigo
                  )}
                  className="text-xs font-bold text-[var(--dm-interactive)] hover:underline"
                >
                  Ver ficha territorial de {scrubLayer1TextEs(activeFeature.nombre)} →
                </Link>
              </div>
            </div>
          )}

          {/* Sequential Color Legend */}
          <div className="p-3.5 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] space-y-2 text-xs tabular-nums">
            <div className="font-bold text-[var(--dm-primary)]">
              Escala coroplética ({metricLabel})
            </div>
            <div className="grid grid-cols-5 gap-1">
              {OWID_CHOROPLETH_RAMP.map((hex, idx) => (
                <div
                  key={hex}
                  className="h-3 rounded-[1px] border border-[var(--dm-border)]"
                  style={{ backgroundColor: hex }}
                  aria-label={`Tramo ${idx + 1}`}
                />
              ))}
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--dm-text-muted)]">
              <span>Mín: {formatChartNumberEs(minVal, true)}</span>
              <span>Máx: {formatChartNumberEs(maxVal, true)}</span>
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-[var(--dm-border-subtle)] text-[11px] text-[var(--dm-text-muted)]">
              <span
                className="inline-block w-3.5 h-2.5 rounded-[1px] border border-[var(--dm-border)]"
                style={{ backgroundColor: "#eae7df" }}
                aria-hidden="true"
              />
              <span>Sin registro reportado en este corte</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
