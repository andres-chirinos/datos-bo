import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, FolderOpen } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";

interface Props {
  catalog: CoreCatalogData;
}

export function NodesPage({ catalog }: Props) {
  const pending = catalog.federation?.pending_external || [];
  const activeExternalById = new Map(
    (catalog.federation?.active_external || []).map((ext) => [ext.id, ext])
  );
  const preflightById = new Map(
    (catalog.federation?.preflight_summary || []).map((p) => [p.bundle_id, p])
  );

  // Derive accurate bundle rollups from live `catalog.nodes` (never phantom BundleSummaryRow keys)
  const rollupsBySlug = new Map<
    string,
    { publicCount: number; crosswalkCount: number; profiledCount: number }
  >();
  for (const n of catalog.nodes) {
    const cur = rollupsBySlug.get(n.bundle_slug) || {
      publicCount: 0,
      crosswalkCount: 0,
      profiledCount: 0,
    };
    if (n.access_rights === "PUBLIC") cur.publicCount++;
    if (n.okf_type === "Crosswalk") cur.crosswalkCount++;
    if (n.drift_status === "ok") cur.profiledCount++;
    rollupsBySlug.set(n.bundle_slug, cur);
  }

  return (
    <div className="space-y-8">
      <div className="pb-3 border-b border-[var(--dm-border)]">
        <div className="owid-kicker">Colecciones y repositorios federados</div>
        <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)] mt-0.5">
          Fuentes
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] mt-1">
          Colecciones ODKN activas en {catalog.config.site_title} ({catalog.bundles.length} verificadas en compilación) y fuentes externas en integración.
        </p>
      </div>

      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {catalog.bundles.map((b) => {
          const pf = preflightById.get(b.bundle_slug);
          const extInfo = activeExternalById.get(b.bundle_slug);
          const hasWarnings = (pf?.warnings ?? 0) > 0;
          const stats = rollupsBySlug.get(b.bundle_slug) || {
            publicCount: b.concept_count,
            crosswalkCount: 0,
            profiledCount: 0,
          };
          const attrs = catalog.attributionsIndex?.by_bundle?.[b.bundle_slug] || [];
          return (
            <Link
              key={b.bundle_slug}
              to={`/buscador?bundle=${encodeURIComponent(b.bundle_slug)}`}
              className="group owid-paper-sheet p-5 hover:border-[var(--dm-interactive)] transition-colors flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1 font-mono text-[var(--dm-primary)] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] px-2 py-0.5 rounded-[2px]">
                      <FolderOpen className="w-3 h-3" />
                      {b.bundle_slug}
                    </span>
                    {extInfo && (
                      <span
                        title={`Repositorio federado: ${extInfo.repo.replace(/\.git$/, "")}${extInfo.sha ? ` @ ${extInfo.sha.slice(0, 7)}` : ""}`}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] font-bold"
                      >
                        <ExternalLink className="w-2.5 h-2.5" />
                        Federado
                      </span>
                    )}
                  </div>
                  {hasWarnings ? (
                    <span className="inline-flex items-center gap-1 text-[var(--dm-warn)] font-bold">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {pf?.warnings} aviso(s)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[var(--dm-success)] font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {stats.profiledCount > 0 ? "Perfilado" : "Validado"}
                    </span>
                  )}
                </div>
                <h2 className="font-editorial text-lg font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] line-clamp-2 leading-snug">
                  {b.title}
                </h2>
                <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
                  {b.description}
                </p>
                {attrs.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {attrs.slice(0, 2).map((a) => (
                      <span
                        key={`${a.name}-${a.role}`}
                        className="text-[10.5px] px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] text-[var(--dm-text-muted)]"
                      >
                        {a.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="pt-2.5 border-t border-[var(--dm-border-subtle)] flex items-center justify-between text-[11px] text-[var(--dm-text-muted)] tabular-nums">
                <span>{b.concept_count} concepto(s)</span>
                <span>{b.variable_count} variable(s)</span>
                <span>
                  {stats.crosswalkCount > 0
                    ? `${stats.crosswalkCount} crosswalk`
                    : `${stats.publicCount} público(s)`}
                </span>
              </div>
            </Link>
          );
        })}
      </section>

      {pending.length > 0 && (
        <section className="space-y-3">
          <div className="pb-2 border-b border-[var(--dm-border)]">
            <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--dm-warn)]" />
              Fuentes externas en integración ({pending.length})
            </h2>
            <p className="text-xs text-[var(--dm-text-muted)] mt-0.5">
              Repositorios declarados en <code>bundles.yaml</code> pendientes de migración a ODKN v0.3 y fijación de commit SHA.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pending.map((ext) => (
              <div
                key={ext.id}
                className="rounded-[3px] border border-dashed border-[#c8c4b8] bg-[var(--dm-surface-low)] p-4 flex items-start justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-[var(--dm-primary)]">{ext.id}</span>
                    <span className="px-2 py-0.5 rounded-[2px] bg-[var(--dm-warn-soft)] text-[var(--dm-warn)] text-[11px] font-bold">
                      Pendiente
                    </span>
                  </div>
                  <div className="font-editorial text-sm font-semibold text-[var(--dm-text)]">
                    {ext.title}
                  </div>
                  {ext.notes && <p className="text-xs text-[var(--dm-text-muted)]">{ext.notes}</p>}
                </div>
                <a
                  href={ext.repo.replace(/\.git$/, "")}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 shrink-0"
                >
                  Repo <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
