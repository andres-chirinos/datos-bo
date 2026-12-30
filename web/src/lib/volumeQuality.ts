import type { BundleVolumeQuality, NodeVolumeQuality } from "../types/catalog";

export function formatCompactNumberEs(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toLocaleString("es-BO", { maximumFractionDigits: 1 })} M`;
  }
  if (n >= 10_000) {
    return `${(n / 1_000).toLocaleString("es-BO", { maximumFractionDigits: 1 })} mil`;
  }
  return n.toLocaleString("es-BO");
}

export function formatDataVolumeEs(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1_073_741_824) {
    return `${(bytes / 1_073_741_824).toLocaleString("es-BO", { maximumFractionDigits: 2 })} GB`;
  }
  if (bytes >= 1_048_576) {
    return `${(bytes / 1_048_576).toLocaleString("es-BO", { maximumFractionDigits: 1 })} MB`;
  }
  if (bytes >= 1_024) {
    return `${(bytes / 1_024).toLocaleString("es-BO", { maximumFractionDigits: 0 })} KB`;
  }
  return `${bytes.toLocaleString("es-BO")} B`;
}

/**
 * Single discrete 1-line quality + unified volume summary for Layer-1 cards & headers.
 * Prioritizes observed rows (falling back to declared rows) + size in KB/MB/GB.
 */
export function buildNodeQualityVolumeLineEs(
  metrics: NodeVolumeQuality | null | undefined
): string {
  if (!metrics) return "";
  const parts: string[] = [];

  if (metrics.has_observed_profile) {
    parts.push("Perfil observado");
  } else if (metrics.drift_ok) {
    parts.push("Sin deriva");
  } else if (metrics.has_schema) {
    parts.push("Esquema documentado");
  } else if (metrics.has_verified_download) {
    parts.push("Descarga disponible");
  }

  if (metrics.effective_rows > 0) {
    parts.push(`${formatCompactNumberEs(metrics.effective_rows)} registros`);
  }

  const vol = formatDataVolumeEs(metrics.byte_size);
  if (vol) {
    parts.push(vol);
  }

  return parts.join(" · ");
}

export function buildBundleQualityVolumeLineEs(
  metrics: BundleVolumeQuality | null | undefined
): string {
  if (!metrics) return "";
  const parts: string[] = [];
  if (metrics.nodes_with_profile > 0) {
    parts.push(`${metrics.nodes_with_profile} con perfil observado`);
  }
  if (metrics.effective_rows > 0) {
    parts.push(`${formatCompactNumberEs(metrics.effective_rows)} registros`);
  }
  const vol = formatDataVolumeEs(metrics.byte_size);
  if (vol) {
    parts.push(vol);
  }
  return parts.join(" · ");
}
