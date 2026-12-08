import { Link } from "react-router-dom";
import { Boxes, Clock, ExternalLink, ShieldCheck } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";

interface Props {
  catalog: CoreCatalogData;
}

export function NodesPage({ catalog }: Props) {
  const pending = catalog.federation?.pending_external || [];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)]">Nodos</h1>
        <p className="text-sm text-[var(--dm-text-muted)]">
          Bundles ODKN compilados en esta red federada ({catalog.bundles.length} activos) y repositorios externos en integración.
        </p>
      </div>

      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {catalog.bundles.map((b) => (
          <Link
            key={b.bundle_slug}
            to={`/explorar?bundle=${encodeURIComponent(b.bundle_slug)}`}
            className="rounded-xl border border-[var(--dm-border)] bg-white p-4 hover:border-[var(--dm-accent)] hover:shadow-sm transition-all flex flex-col justify-between gap-3"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-mono text-[var(--dm-primary)] bg-[var(--dm-accent-soft)] px-2 py-0.5 rounded">
                  <Boxes className="w-3 h-3" />
                  {b.bundle_slug}
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Activo
                </span>
              </div>
              <h2 className="font-semibold text-slate-900 line-clamp-2">{b.title}</h2>
              <p className="text-xs text-slate-600 line-clamp-2">{b.description}</p>
            </div>
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span>{b.concept_count} concepto(s)</span>
              <span>{b.variable_count} variable(s)</span>
              <span>{b.tlp_clear_count} TLP:CLEAR</span>
            </div>
          </Link>
        ))}
      </section>

      {pending.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              Federación externa pendiente ({pending.length})
            </h2>
            <p className="text-xs text-slate-500">
              Repositorios declarados en <code>bundles.yaml</code> excluidos del compilado hasta completar migración ODKN v0.3 y fijar commit SHA verificado.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pending.map((ext) => (
              <div
                key={ext.id}
                className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 flex items-start justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-medium text-slate-700">{ext.id}</span>
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px]">Pendiente</span>
                  </div>
                  <div className="text-sm font-medium text-slate-800">{ext.title}</div>
                  {ext.notes && <p className="text-xs text-slate-500">{ext.notes}</p>}
                </div>
                <a
                  href={ext.repo.replace(/\.git$/, "")}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-[var(--dm-accent)] hover:underline inline-flex items-center gap-1 shrink-0"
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
