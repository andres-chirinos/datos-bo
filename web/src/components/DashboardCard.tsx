import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Check, Copy, ExternalLink, FolderOpen, GitBranch, Globe } from "lucide-react";
import { publicDiscoveryUrl } from "../lib/catalogClient";
import { describeDashboardKindEs, scrubLayer1TextEs } from "../lib/humanLabels";
import { buildBundlePath } from "../lib/routing";
import { isSafeHttpsUrl } from "../lib/urlSafety";
import type {
  BundleSummaryRow,
  EnvironmentDashboardEntry,
  PortalConfig,
} from "../types/catalog";

let lastDashboardCopyAnnouncement = "";

export function normalizeDashboardUrl(raw: string | null | undefined): string | null {
  if (!raw || !isSafeHttpsUrl(raw)) return null;
  try {
    const parsed = new URL(raw.trim());
    const hostLower = parsed.hostname.toLowerCase();
    if (
      hostLower === "github.com" ||
      hostLower === "www.github.com" ||
      hostLower === "raw.githubusercontent.com"
    ) {
      return null;
    }
    if (hostLower === "andreschirinos.com") {
      parsed.hostname = "www.andreschirinos.com";
    }
    if (/^\/datos-bo-stats(\/|$)/i.test(parsed.pathname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function dashboardDedupKey(httpsUrl: string): string {
  try {
    const parsed = new URL(httpsUrl);
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.host.toLowerCase()}${cleanPath.toLowerCase()}`;
  } catch {
    return httpsUrl.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  }
}

export function formatVisibleDashboardUrl(httpsUrl: string): string {
  return httpsUrl
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
}

export function cleanGitHubRepoUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const stripped = raw
    .trim()
    .replace(/\.git\/?$/i, "")
    .replace(/\/+$/, "");
  if (!isSafeHttpsUrl(stripped)) return null;
  return stripped;
}

function formatShortRepoSlug(repoUrl: string): string {
  try {
    const parsed = new URL(repoUrl);
    const segs = parsed.pathname.split("/").filter(Boolean);
    if (segs.length >= 2) {
      return `${segs[0]}/${segs[1]}`;
    }
    return parsed.hostname;
  } catch {
    return "GitHub";
  }
}

/**
 * Two-pass URL-keyed deduplicating merger of `portal.config.json` `environment_dashboards[]`
 * and `bundle_summaries.ndjson` `dashboard_url`:
 * - Strictly excludes UI-less `datos-bo-stats`.
 * - Preserves curated `"Tablero del ecosistema"` vs `"Paquete federado + Tablero"` badges
 *   even when a local thematic bundle references the same live observatory URL.
 * - Normalizes `andreschirinos.com` -> `www.andreschirinos.com` and strips `.git` from repo links.
 * - Validates `bundle_slug` against active `bundles` so `/paquetes/null` never renders.
 */
export function mergeEnvironmentDashboards(
  config: Pick<PortalConfig, "environment_dashboards">,
  bundles: readonly BundleSummaryRow[]
): EnvironmentDashboardEntry[] {
  const knownBundleSlugs = new Set(
    bundles
      .map((b) => b.bundle_slug)
      .filter((s) => Boolean(s) && s !== "datos-bo-stats")
  );
  const byDedupKey = new Map<string, EnvironmentDashboardEntry>();
  const ordered: EnvironmentDashboardEntry[] = [];

  // Pass 1: Curated `environment_dashboards[]` from `portal.config.json`
  for (const item of config.environment_dashboards || []) {
    if (
      !item ||
      item.id === "datos-bo-stats" ||
      item.bundle_slug === "datos-bo-stats"
    ) {
      continue;
    }
    const normUrl = normalizeDashboardUrl(item.dashboard_url);
    if (!normUrl) continue;
    const key = dashboardDedupKey(normUrl);
    if (byDedupKey.has(key)) continue;

    const rawSlug = typeof item.bundle_slug === "string" ? item.bundle_slug.trim() : "";
    const resolvedSlug =
      rawSlug && rawSlug !== "null" && rawSlug !== "undefined" && knownBundleSlugs.has(rawSlug)
        ? rawSlug
        : null;

    const entry: EnvironmentDashboardEntry = {
      id: item.id,
      title: scrubLayer1TextEs(item.title) || item.id,
      description: scrubLayer1TextEs(item.description),
      dashboard_url: normUrl,
      repo_url: cleanGitHubRepoUrl(item.repo_url),
      bundle_slug: resolvedSlug,
      kind: item.kind === "ecosystem" ? "ecosystem" : "federated_odkn",
      institution: item.institution ? scrubLayer1TextEs(item.institution) : null,
      coverage: item.coverage ? scrubLayer1TextEs(item.coverage) : null,
      preview_image: item.preview_image || null,
    };
    byDedupKey.set(key, entry);
    ordered.push(entry);
  }

  // Pass 2: Active bundles with `dashboard_url` (primary federated bundles before local summary bundles)
  const sortedBundles = [...bundles].sort((a, b) => {
    const aIsSummary = Boolean(a.expanded_bundle_slug);
    const bIsSummary = Boolean(b.expanded_bundle_slug);
    if (aIsSummary !== bIsSummary) return aIsSummary ? 1 : -1;
    return a.bundle_slug.localeCompare(b.bundle_slug);
  });

  for (const b of sortedBundles) {
    if (!b.dashboard_url || b.bundle_slug === "datos-bo-stats") continue;
    const normUrl = normalizeDashboardUrl(b.dashboard_url);
    if (!normUrl) continue;
    const key = dashboardDedupKey(normUrl);
    const existing = byDedupKey.get(key);
    if (existing) {
      if (!existing.repo_url && b.repo_url) {
        existing.repo_url = cleanGitHubRepoUrl(b.repo_url);
      }
      if (!existing.preview_image && b.dashboard_preview) {
        existing.preview_image = b.dashboard_preview;
      }
      continue;
    }

    const entry: EnvironmentDashboardEntry = {
      id: b.bundle_slug,
      title: scrubLayer1TextEs(b.dashboard_title || b.title) || b.bundle_slug,
      description: scrubLayer1TextEs(b.description),
      dashboard_url: normUrl,
      repo_url: cleanGitHubRepoUrl(b.repo_url),
      bundle_slug: b.bundle_slug,
      kind: "federated_odkn",
      institution: null,
      coverage: "Bolivia",
      preview_image: b.dashboard_preview || null,
    };
    byDedupKey.set(key, entry);
    ordered.push(entry);
  }

  return ordered;
}

function legacyCopyFallback(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0;pointer-events:none";
  document.body.appendChild(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

export interface DashboardCardProps {
  item: EnvironmentDashboardEntry;
  knownBundleSlugs?: ReadonlySet<string>;
  compact?: boolean;
}

export function DashboardCard({
  item,
  knownBundleSlugs,
  compact = false,
}: DashboardCardProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<number | null>(null);

  const normUrl = normalizeDashboardUrl(item.dashboard_url) || item.dashboard_url;
  const visibleUrl = formatVisibleDashboardUrl(normUrl);
  const cleanRepo = cleanGitHubRepoUrl(item.repo_url);
  const rawSlug = typeof item.bundle_slug === "string" ? item.bundle_slug.trim() : "";
  const validBundleSlug =
    rawSlug &&
    rawSlug !== "null" &&
    rawSlug !== "undefined" &&
    (!knownBundleSlugs || knownBundleSlugs.has(rawSlug))
      ? rawSlug
      : null;

  const kindLabel = describeDashboardKindEs(item.kind);
  const isFederated = item.kind === "federated_odkn";

  const handleCopyUrl = async () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(normUrl);
        ok = true;
      } else {
        ok = legacyCopyFallback(normUrl);
      }
    } catch {
      ok = legacyCopyFallback(normUrl);
    }

    setCopyState(ok ? "copied" : "failed");
    let msg = ok ? "URL copiada al portapapeles" : "No se pudo copiar la URL";
    if (msg === lastDashboardCopyAnnouncement) {
      msg += "\u00A0";
    }
    lastDashboardCopyAnnouncement = msg;
    setAnnouncement(msg);

    timerRef.current = window.setTimeout(() => {
      setCopyState("idle");
      setAnnouncement("");
      timerRef.current = null;
    }, 2000);
  };

  return (
    <article className="owid-paper-sheet flex flex-col justify-between overflow-hidden">
      <div>
        {!compact && item.preview_image && (
          <div className="relative aspect-[16/10] w-full bg-[var(--dm-surface-low)] border-b border-[var(--dm-border-subtle)] overflow-hidden">
            <img
              src={publicDiscoveryUrl(item.preview_image)}
              alt={`Vista previa de ${item.title}`}
              width={640}
              height={400}
              loading="lazy"
              className="w-full h-full object-cover object-top"
            />
          </div>
        )}

        <div className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] text-[11px] font-bold border ${
                isFederated
                  ? "bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] border-[#bfd1f7]"
                  : "bg-[var(--dm-surface-low)] text-[var(--dm-primary)] border-[var(--dm-border)]"
              }`}
            >
              {kindLabel}
            </span>
            {item.coverage && (
              <span className="text-[11px] text-[var(--dm-text-muted)] font-medium">
                {scrubLayer1TextEs(item.coverage)}
              </span>
            )}
          </div>

          <div className="space-y-1">
            <h3 className="font-editorial text-lg leading-snug font-semibold text-[var(--dm-primary)]">
              {scrubLayer1TextEs(item.title)}
            </h3>
            {item.description && (
              <p className="text-xs text-[var(--dm-text-muted)] leading-relaxed line-clamp-2">
                {scrubLayer1TextEs(item.description)}
              </p>
            )}
          </div>

          {/* Prominent visible public URL pill + 1-click Copy URL (390x844 zero-overflow safe) */}
          <div className="rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 min-w-0">
            <a
              href={normUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-w-0 max-w-full font-mono text-xs font-semibold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] break-all"
            >
              <Globe
                className="w-3.5 h-3.5 text-[var(--dm-interactive)] shrink-0"
                aria-hidden="true"
              />
              <span className="break-all">{visibleUrl}</span>
            </a>

            <div className="inline-flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                data-copied={copyState === "copied" ? "" : undefined}
                data-failed={copyState === "failed" ? "" : undefined}
                className="min-h-[28px] min-w-[28px] px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                {copyState === "copied" ? (
                  <Check
                    className="w-3.5 h-3.5 text-[var(--dm-success)]"
                    aria-hidden="true"
                  />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {copyState === "copied"
                    ? "URL copiada"
                    : copyState === "failed"
                      ? "Error al copiar"
                      : "Copiar URL"}
                </span>
              </button>
              <span role="status" aria-live="polite" className="sr-only">
                {announcement}
              </span>
            </div>
          </div>

          {item.institution && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--dm-text-muted)]">
              <span className="font-semibold text-[var(--dm-primary)]">Fuente / autoría:</span>
              <span>{scrubLayer1TextEs(item.institution)}</span>
            </div>
          )}
        </div>
      </div>

      <div className="px-4 sm:px-5 py-3 bg-[var(--dm-surface-low)] border-t border-[var(--dm-border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={normUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[2px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white font-bold transition-colors"
          >
            <span>Abrir tablero</span>
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </a>

          {validBundleSlug && (
            <Link
              to={buildBundlePath(validBundleSlug)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] font-bold transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[var(--dm-interactive)]" aria-hidden="true" />
              <span>Paquete de datos →</span>
            </Link>
          )}
        </div>

        {cleanRepo && (
          <a
            href={cleanRepo}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-[var(--dm-interactive)] hover:underline break-all"
          >
            <GitBranch className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{formatShortRepoSlug(cleanRepo)}</span>
            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
          </a>
        )}
      </div>
    </article>
  );
}
