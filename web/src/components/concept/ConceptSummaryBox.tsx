import { Link } from "react-router-dom";
import { ArrowRight, Download, ExternalLink } from "lucide-react";
import {
  describeAccessTierEs,
  describeEntityTypeEs,
  describePeriodicityEs,
  describeTerritorialCoverageEs,
  describeTrustTierEs,
  scrubLayer1TextEs,
} from "../../lib/humanLabels";
import { normalizeExternalHref } from "../../lib/markdownArticle";
import { buildBundlePath } from "../../lib/routing";
import { isSafeHttpsUrl } from "../../lib/urlSafety";
import type {
  BundleSummaryRow,
  CatalogNodeRow,
  DeclaredAttribution,
  DocItem,
} from "../../types/catalog";

export interface ConceptSummaryBoxProps {
  node: CatalogNodeRow;
  bundle: BundleSummaryRow;
  doc: DocItem | null;
  attributions?: readonly DeclaredAttribution[];
}

export function ConceptSummaryBox({
  node,
  bundle,
  doc,
  attributions = [],
}: ConceptSummaryBoxProps) {
  const wikidataQid = doc?.wiki_meta?.wikidata_qid?.trim() || null;

  const publisherNames = Array.from(
    new Set(
      attributions
        .map((a) => scrubLayer1TextEs(a.name))
        .filter((n) => Boolean(n))
    )
  );
  const institutionLabel =
    publisherNames.length > 0
      ? publisherNames.slice(0, 2).join(" · ")
      : "Registro público federado";

  const temporalLabel =
    node.temporal_start && node.temporal_end
      ? node.temporal_start === node.temporal_end
        ? node.temporal_start
        : `${node.temporal_start} – ${node.temporal_end}`
      : node.temporal_start
        ? `Desde ${node.temporal_start}`
        : node.temporal_end
          ? `Hasta ${node.temporal_end}`
          : "Registro vigente";

  const periodicityLabel = node.periodicity
    ? describePeriodicityEs(node.periodicity)
    : "Corte de referencia";

  // Strictly human Spanish territorial coverage — NEVER raw bbox coordinates in Layer 1!
  const territorialLabel = describeTerritorialCoverageEs(
    node,
    doc?.wiki_meta?.territorial_label
  );

  const accessBadge = describeAccessTierEs(
    node.access_tier_hint,
    node.access_rights
  );
  const cleanLicense = bundle.license ? scrubLayer1TextEs(bundle.license) : "";
  const licenseLabel = cleanLicense
    ? `${accessBadge.label} (${cleanLicense})`
    : accessBadge.label;

  const trustBadge = describeTrustTierEs(node.trust_tier, node.crypto_verified);

  const varCount = doc?.inline_variables?.length ?? 0;
  const distCount =
    doc?.distributions?.length ??
    doc?.wiki_meta?.statements?.distributions?.length ??
    0;

  const directHttpsDownload = (doc?.distributions || []).find(
    (d) => d.ref && isSafeHttpsUrl(d.ref)
  );
  const directHttpsDownloadUrl = directHttpsDownload?.ref
    ? normalizeExternalHref(directHttpsDownload.ref)
    : null;

  const canQueryInSqlLab =
    node.access_rights === "PUBLIC" &&
    (node.okf_type === "Dataset" ||
      node.okf_type === "Tabular Resource" ||
      distCount > 0);

  return (
    <aside
      aria-label="Ficha institucional del concepto"
      className="editorial-sheet @container p-4 sm:p-5 space-y-3.5 text-xs min-w-0"
    >
      <div className="pb-2 border-b border-[var(--dm-border)] space-y-0.5">
        <div className="editorial-kicker">Ficha sintética</div>
        <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] m-0 break-words">
          {scrubLayer1TextEs(node.title)}
        </h2>
      </div>

      <dl className="divide-y divide-[var(--dm-border-subtle)] m-0 tabular-nums">
        {/* 1. Instancia de */}
        <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
          <dt className="text-[var(--dm-text-muted)] shrink-0">Instancia de</dt>
          <dd className="font-semibold text-[var(--dm-primary)] @[230px]:text-right m-0 break-words">
            {describeEntityTypeEs(node.okf_type)}
          </dd>
        </div>

        {/* 2. Paquete */}
        <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
          <dt className="text-[var(--dm-text-muted)] shrink-0">Paquete</dt>
          <dd className="@[230px]:text-right m-0 min-w-0">
            <Link
              to={buildBundlePath(bundle.bundle_slug)}
              className="font-semibold text-[var(--dm-interactive)] hover:underline break-words"
            >
              {scrubLayer1TextEs(bundle.title)}
            </Link>
          </dd>
        </div>

        {/* 3. Identificador (Wikidata Q-ID + Layer-2 isolated CURIE) */}
        <div className="py-2 flex flex-col gap-1 min-w-0">
          <dt className="text-[var(--dm-text-muted)]">Identificador</dt>
          <dd className="m-0 flex flex-wrap items-center gap-1.5 min-w-0">
            {wikidataQid && (
              <a
                href={`https://www.wikidata.org/entity/${encodeURIComponent(wikidataQid)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2 py-0.5 rounded-[2px] border border-[#bfd1f7] bg-[var(--dm-interactive-soft)] font-mono text-[11px] font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
              >
                <span>Wikidata {wikidataQid}</span>
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
              </a>
            )}
            <code
              data-layer="2"
              className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] font-mono text-[11px] text-[var(--dm-text)] break-all"
            >
              {node.node_key}
            </code>
          </dd>
        </div>

        {/* 4. Institución fuente */}
        <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
          <dt className="text-[var(--dm-text-muted)] shrink-0">
            Institución fuente
          </dt>
          <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
            {institutionLabel}
          </dd>
        </div>

        {/* 5. Cobertura temporal */}
        <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
          <dt className="text-[var(--dm-text-muted)] shrink-0">
            Cobertura temporal
          </dt>
          <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
            {temporalLabel}
          </dd>
        </div>

        {/* 6. Periodicidad */}
        <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
          <dt className="text-[var(--dm-text-muted)] shrink-0">Periodicidad</dt>
          <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
            {periodicityLabel}
          </dd>
        </div>

        {/* 7. Cobertura territorial (100% human Spanish, 0 raw bbox) */}
        <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
          <dt className="text-[var(--dm-text-muted)] shrink-0">
            Cobertura territorial
          </dt>
          <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
            {territorialLabel}
          </dd>
        </div>

        {/* 8. Licencia */}
        <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
          <dt className="text-[var(--dm-text-muted)] shrink-0">Licencia</dt>
          <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
            {licenseLabel}
          </dd>
        </div>

        {/* 9. Estado de verificación */}
        <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
          <dt className="text-[var(--dm-text-muted)] shrink-0">
            Estado de verificación
          </dt>
          <dd className="font-semibold text-[var(--dm-success)] @[230px]:text-right m-0 break-words">
            {trustBadge.label}
          </dd>
        </div>

        {/* 10. Estructura cuantitativa (optional 10th row) */}
        {(varCount > 0 || distCount > 0) && (
          <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
            <dt className="text-[var(--dm-text-muted)] shrink-0">
              Estructura registrada
            </dt>
            <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
              {varCount.toLocaleString("es-BO")} variables ·{" "}
              {distCount.toLocaleString("es-BO")} archivos
            </dd>
          </div>
        )}
      </dl>

      {/* Primary Contextual Action */}
      <div className="pt-2 border-t border-[var(--dm-border-subtle)] space-y-2">
        {canQueryInSqlLab ? (
          <Link
            to={`/laboratorio?dataset=${encodeURIComponent(node.node_key)}`}
            className="w-full px-3 py-2 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <span>Cruzar en Laboratorio SQL</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </Link>
        ) : node.okf_type === "Classification" ? (
          <Link
            to={`/catalogo?tab=cruces`}
            className="w-full px-3 py-2 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <span>Explorar mapa de cruces</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </Link>
        ) : (
          <Link
            to={buildBundlePath(bundle.bundle_slug)}
            className="w-full px-3 py-2 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <span>Explorar paquete padre</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </Link>
        )}

        {directHttpsDownloadUrl && node.access_rights === "PUBLIC" && (
          <a
            href={directHttpsDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full px-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Descargar distribución primaria</span>
          </a>
        )}
      </div>
    </aside>
  );
}
