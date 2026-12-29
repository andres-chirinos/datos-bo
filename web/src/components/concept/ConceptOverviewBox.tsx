import {
  describeAccessTierEs,
  describeEntityTypeEs,
  describeFreshnessEs,
  describePeriodicityEs,
  describeTerritorialCoverageEs,
  describeTrustTierEs,
  scrubLayer1TextEs,
} from "../../lib/humanLabels";
import type {
  BundleSummaryRow,
  CatalogNodeRow,
  DeclaredAttribution,
  DocItem,
} from "../../types/catalog";

export interface ConceptOverviewBoxProps {
  node: CatalogNodeRow;
  bundle: BundleSummaryRow;
  doc: DocItem | null;
  attributions?: readonly DeclaredAttribution[];
}

export function ConceptOverviewBox({
  node,
  bundle,
  doc,
  attributions = [],
}: ConceptOverviewBoxProps) {
  const territorial = describeTerritorialCoverageEs(
    node,
    doc?.wiki_meta?.territorial_label
  );

  const temporalRange =
    node.temporal_start && node.temporal_end
      ? node.temporal_start === node.temporal_end
        ? `Corte ${node.temporal_start}`
        : `${node.temporal_start} a ${node.temporal_end}`
      : node.temporal_start
        ? `Desde ${node.temporal_start}`
        : node.temporal_end
          ? `Hasta ${node.temporal_end}`
          : "Vigencia continua en catálogo";

  const periodicity = node.periodicity
    ? `actualización ${describePeriodicityEs(node.periodicity).toLowerCase()}`
    : "registro de referencia";

  const varCount = doc?.inline_variables?.length ?? 0;
  const distCount =
    doc?.distributions?.length ??
    doc?.wiki_meta?.statements?.distributions?.length ??
    0;

  const baseSummary =
    scrubLayer1TextEs(node.summary) ||
    `${describeEntityTypeEs(node.okf_type)} registrado dentro del paquete ${scrubLayer1TextEs(bundle.title)}.`;

  const structureDetail =
    varCount > 0 && distCount > 0
      ? ` Documenta ${varCount.toLocaleString("es-BO")} variables tabulares y ${distCount.toLocaleString("es-BO")} archivos verificables.`
      : varCount > 0
        ? ` Documenta ${varCount.toLocaleString("es-BO")} variables estructuradas.`
        : distCount > 0
          ? ` Incluye ${distCount.toLocaleString("es-BO")} recursos descargables asociados.`
          : "";

  const publisherNames = Array.from(
    new Set(
      attributions
        .map((a) => scrubLayer1TextEs(a.name))
        .filter((n) => Boolean(n))
    )
  );
  const sourceLabel =
    publisherNames.length > 0
      ? publisherNames.slice(0, 3).join(", ")
      : scrubLayer1TextEs(bundle.title);

  const trustBadge = describeTrustTierEs(node.trust_tier, node.crypto_verified);
  const accessBadge = describeAccessTierEs(
    node.access_tier_hint,
    node.access_rights
  );
  const freshness = describeFreshnessEs(undefined, node.is_stale);

  const semanticLinksCount =
    (doc?.wiki_meta?.statements?.semantic?.length ?? 0) +
    (doc?.inline_crosswalk_warnings?.length ?? 0);

  const usesText =
    node.okf_type === "Dataset" || node.okf_type === "Tabular Resource"
      ? `Permite consulta directa, verificación de integridad y cruces analíticos en el Laboratorio SQL junto con otros recursos de ${scrubLayer1TextEs(bundle.title)}.`
      : node.okf_type === "Classification" || node.okf_type === "Crosswalk"
        ? `Actúa como estándar oficial de armonización para enlazar registros heterogéneos entre paquetes públicos y territoriales de Bolivia.`
        : semanticLinksCount > 0
          ? `Conecta definiciones del paquete ${scrubLayer1TextEs(bundle.title)} con ${semanticLinksCount.toLocaleString("es-BO")} relaciones documentales y estándares equivalentes.`
          : `Contextualiza e interpreta los indicadores, variables y conjuntos de datos del paquete ${scrubLayer1TextEs(bundle.title)}.`;

  return (
    <section
      id="resumen-estructurado"
      aria-label="Resumen estructurado en lenguaje claro"
      className="rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] p-4 space-y-2.5"
    >
      <div className="editorial-kicker">Resumen en lenguaje claro</div>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs leading-relaxed tabular-nums m-0">
        <div className="rounded-[2px] border border-[var(--dm-border-subtle)] bg-white p-3 space-y-1 min-w-0">
          <dt className="font-sans text-[11px] font-bold uppercase tracking-wider text-[var(--dm-primary)]">
            Alcance y granularidad
          </dt>
          <dd className="text-[var(--dm-text)] m-0 break-words">
            {territorial} · {temporalRange} ({periodicity}).
          </dd>
        </div>

        <div className="rounded-[2px] border border-[var(--dm-border-subtle)] bg-white p-3 space-y-1 min-w-0">
          <dt className="font-sans text-[11px] font-bold uppercase tracking-wider text-[var(--dm-primary)]">
            Contenido temático
          </dt>
          <dd className="text-[var(--dm-text)] m-0 break-words">
            {baseSummary}
            {structureDetail}
          </dd>
        </div>

        <div className="rounded-[2px] border border-[var(--dm-border-subtle)] bg-white p-3 space-y-1 min-w-0">
          <dt className="font-sans text-[11px] font-bold uppercase tracking-wider text-[var(--dm-primary)]">
            Procedencia y limitaciones
          </dt>
          <dd className="text-[var(--dm-text)] m-0 break-words">
            Fuente: <strong>{sourceLabel}</strong>. {trustBadge.label} ·{" "}
            {accessBadge.label} · Estado {freshness.toLowerCase()}.
          </dd>
        </div>

        <div className="rounded-[2px] border border-[var(--dm-border-subtle)] bg-white p-3 space-y-1 min-w-0">
          <dt className="font-sans text-[11px] font-bold uppercase tracking-wider text-[var(--dm-primary)]">
            Usos y cruces posibles
          </dt>
          <dd className="text-[var(--dm-text)] m-0 break-words">{usesText}</dd>
        </div>
      </dl>
    </section>
  );
}
