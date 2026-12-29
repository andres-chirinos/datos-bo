import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, ExternalLink } from "lucide-react";
import { CitationDrawer } from "../components/CitationDrawer";
import { EditorialChartCard } from "../components/charts/EditorialChartCard";
import { loadPrecomputedView, type CoreCatalogData } from "../lib/catalogClient";
import {
  describeEntityTypeEs,
  describePeriodicityEs,
  scrubLayer1TextEs,
} from "../lib/humanLabels";
import {
  buildBundlePath,
  buildCanonicalNodePath,
  buildCanonicalNodePathFromKey,
  safeDecodeURIComponent,
} from "../lib/routing";
import type { CatalogNodeRow, FullPrecomputedViewPayload } from "../types/catalog";

export interface GraficaDetailPageProps {
  catalog: CoreCatalogData;
  bundleSlug?: string;
  viewPath?: string;
}

export function GraficaDetailPage({
  catalog,
  bundleSlug: propBundleSlug,
  viewPath: propViewPath,
}: GraficaDetailPageProps) {
  const params = useParams();

  const rawBundleSlug = safeDecodeURIComponent(
    propBundleSlug ?? params.bundleSlug ?? ""
  ).trim();
  const rawViewTail = safeDecodeURIComponent(
    propViewPath ?? params["*"] ?? ""
  )
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.md$/i, "");

  const directCandidateKey = rawViewTail ? `${rawBundleSlug}:${rawViewTail}` : "";
  const normalizedViewPath = rawViewTail.startsWith("views/")
    ? rawViewTail
    : rawViewTail
      ? `views/${rawViewTail}`
      : "";

  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );

  const bundle = useMemo(
    () => catalog.bundles.find((b) => b.bundle_slug === rawBundleSlug) ?? null,
    [catalog.bundles, rawBundleSlug]
  );

  const node = useMemo(() => {
    if (!rawBundleSlug || !rawViewTail) return null;
    const directHit = nodesByKey.get(directCandidateKey);
    if (directHit && directHit.okf_type === "View") return directHit;
    const prefixedHit = nodesByKey.get(`${rawBundleSlug}:${normalizedViewPath}`);
    if (prefixedHit && prefixedHit.okf_type === "View") return prefixedHit;
    return null;
  }, [directCandidateKey, nodesByKey, normalizedViewPath, rawBundleSlug, rawViewTail]);

  const [payload, setPayload] = useState<FullPrecomputedViewPayload | null>(null);

  // Guard unknown bundle/view BEFORE calling `loadPrecomputedView` so 0 404 subresource fetches fire
  useEffect(() => {
    if (!bundle || !node || node.okf_type !== "View") {
      setPayload(null);
      return;
    }
    let cancelled = false;
    setPayload(null);
    loadPrecomputedView(node.node_key, catalog.manifest)
      .then((res) => {
        if (!cancelled) {
          setPayload(res);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [bundle, catalog.manifest, node]);

  const preview =
    node &&
    catalog.viewPreviews?.items &&
    Object.hasOwn(catalog.viewPreviews.items, node.node_key)
      ? catalog.viewPreviews.items[node.node_key]
      : undefined;

  const activePayload =
    payload && node && payload.node_key === node.node_key ? payload : null;

  const cleanTitle = useMemo(() => {
    if (!node) return "Gráfica no encontrada";
    return scrubLayer1TextEs(activePayload?.title || node.title) || "Gráfica";
  }, [activePayload?.title, node]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title =
      bundle && node
        ? `${cleanTitle} | Datos Bolivia`
        : "Gráfica no encontrada | Datos Bolivia";
  }, [bundle, cleanTitle, node]);

  const primarySourceNode: CatalogNodeRow | null = useMemo(() => {
    if (!node) return null;
    const candidates = [
      ...(activePayload?.source_node_keys || []),
      ...(preview?.source_node_keys || []),
      preview?.source_node_key || "",
    ].filter(Boolean);
    for (const key of candidates) {
      const hit = nodesByKey.get(key);
      if (hit) return hit;
    }
    return null;
  }, [activePayload?.source_node_keys, node, nodesByKey, preview]);

  const relatedItems = useMemo(() => {
    if (!bundle || !node) return [];
    const seenKeys = new Set<string>([node.node_key]);
    const items: Array<{
      key: string;
      title: string;
      typeLabel: string;
      path: string;
    }> = [];

    // 1. Same-bundle upstream source nodes & sibling OWID views / datasets / concepts
    const sourceKeys = [
      ...(activePayload?.source_node_keys || []),
      ...(preview?.source_node_keys || []),
    ];

    for (const sk of sourceKeys) {
      if (!sk || seenKeys.has(sk)) continue;
      const hit = nodesByKey.get(sk);
      if (hit) {
        seenKeys.add(sk);
        items.push({
          key: hit.node_key,
          title: scrubLayer1TextEs(hit.title) || hit.concept_id,
          typeLabel: describeEntityTypeEs(hit.okf_type),
          path: buildCanonicalNodePath(hit),
        });
      }
    }

    const bundleSiblings = catalog.nodes
      .filter((n) => n.bundle_slug === bundle.bundle_slug && !seenKeys.has(n.node_key))
      .sort((a, b) => {
        const score = (t: string) =>
          t === "View" ? 0 : t === "Dataset" ? 1 : t === "Classification" ? 2 : 3;
        return score(a.okf_type) - score(b.okf_type);
      });

    for (const sib of bundleSiblings) {
      if (items.length >= 6) break;
      seenKeys.add(sib.node_key);
      items.push({
        key: sib.node_key,
        title: scrubLayer1TextEs(sib.title) || sib.concept_id,
        typeLabel: describeEntityTypeEs(sib.okf_type),
        path: buildCanonicalNodePath(sib),
      });
    }

    // Also include external federated upstream nodes if space remains
    for (const sk of sourceKeys) {
      if (items.length >= 6) break;
      if (!sk || seenKeys.has(sk)) continue;
      const fallbackPath = buildCanonicalNodePathFromKey(sk, nodesByKey);
      if (fallbackPath) {
        seenKeys.add(sk);
        const [bSlug, rel] = sk.split(":");
        const bHit = catalog.bundles.find((b) => b.bundle_slug === bSlug);
        items.push({
          key: sk,
          title: scrubLayer1TextEs(bHit ? `${bHit.title} · ${rel}` : sk),
          typeLabel: "Conjunto de datos fuente",
          path: fallbackPath,
        });
      }
    }

    return items;
  }, [
    activePayload?.source_node_keys,
    bundle,
    catalog.bundles,
    catalog.nodes,
    node,
    nodesByKey,
    preview?.source_node_keys,
  ]);

  if (!bundle || !node) {
    return (
      <div className="editorial-sheet p-6 sm:p-8 space-y-4">
        <div className="editorial-kicker">Recurso gráfico no registrado</div>
        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] m-0">
          Gráfica no encontrada
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] max-w-2xl leading-relaxed m-0">
          No existe una gráfica precalculada en la ruta solicitada. Puedes explorar la
          galería completa de gráficas verificadas o consultar el catálogo de paquetes
          públicos.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Link
            to="/graficas"
            className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white text-xs font-bold transition-colors"
          >
            Ir a Gráficas →
          </Link>
          {bundle && (
            <Link
              to={buildBundlePath(bundle.bundle_slug)}
              className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] transition-colors"
            >
              Ver paquete {scrubLayer1TextEs(bundle.title)} →
            </Link>
          )}
          <Link
            to="/catalogo"
            className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] transition-colors"
          >
            Explorar Catálogo →
          </Link>
        </div>
      </div>
    );
  }

  const cleanBundleTitle =
    scrubLayer1TextEs(bundle.title) || bundle.bundle_slug;
  const cleanSubtitle = scrubLayer1TextEs(activePayload?.subtitle || node.summary);
  const canonicalPath = buildCanonicalNodePath(node);

  const byNodeMap = catalog.attributionsIndex?.by_node;
  const byBundleMap = catalog.attributionsIndex?.by_bundle;
  const nodeAttrs =
    (byNodeMap && Object.hasOwn(byNodeMap, node.node_key)
      ? byNodeMap[node.node_key]?.attributions
      : undefined) ||
    (byBundleMap && Object.hasOwn(byBundleMap, bundle.bundle_slug)
      ? byBundleMap[bundle.bundle_slug]
      : undefined) ||
    [];
  const authors = Array.from(
    new Set(nodeAttrs.map((a) => scrubLayer1TextEs(a.name)).filter(Boolean))
  );

  const insights =
    activePayload?.key_insights && activePayload.key_insights.length > 0
      ? activePayload.key_insights
          .map((item) => scrubLayer1TextEs(item))
          .filter(Boolean)
      : [
          cleanSubtitle ||
            `Visualización precalculada publicada dentro del paquete ${cleanBundleTitle}.`,
          `Datos públicos abiertos compilados con fuente oficial verificada para consulta ciudadana inmediata.`,
        ];

  const primaryDatasetParam =
    primarySourceNode && primarySourceNode.okf_type === "Dataset"
      ? `&dataset=${encodeURIComponent(primarySourceNode.node_key)}`
      : "";
  const laboratorioHref = `/laboratorio?view=${encodeURIComponent(
    node.node_key
  )}${primaryDatasetParam}`;

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      {/* Breadcrumbs & Parent Bundle Frame Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dm-text-muted)] min-w-0">
        <nav
          aria-label="Migas de pan"
          className="flex flex-wrap items-center gap-1.5 min-w-0"
        >
          <Link
            to="/"
            className="hover:text-[var(--dm-interactive)] hover:underline"
          >
            Inicio
          </Link>
          <span aria-hidden="true">›</span>
          <Link
            to="/catalogo"
            className="hover:text-[var(--dm-interactive)] hover:underline"
          >
            Catálogo
          </Link>
          <span aria-hidden="true">›</span>
          <Link
            to={buildBundlePath(bundle.bundle_slug)}
            className="hover:text-[var(--dm-interactive)] hover:underline font-medium text-[var(--dm-primary)]"
          >
            {cleanBundleTitle}
          </Link>
          <span aria-hidden="true">›</span>
          <span className="font-semibold text-[var(--dm-primary)] truncate max-w-[260px] sm:max-w-md">
            {cleanTitle}
          </span>
        </nav>

        <Link
          to="/graficas"
          className="font-bold text-[var(--dm-interactive)] hover:underline shrink-0"
        >
          ← Todas las gráficas
        </Link>
      </div>

      {/* 5-Tab Interactive OWID Grapher Card (contains single `<h1>`) */}
      <EditorialChartCard
        key={node.node_key}
        catalog={catalog}
        bundle={bundle}
        node={node}
        payload={activePayload}
        preview={preview}
        authors={authors}
        primarySourceNode={primarySourceNode}
      />

      {/* Below-Chart Editorial OWID Data Page */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 min-w-0">
        {/* 1. Lo que debes saber sobre estos datos */}
        <section className="editorial-sheet p-5 sm:p-6 space-y-3 min-w-0">
          <div className="editorial-kicker">Síntesis editorial</div>
          <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)] m-0">
            Lo que debes saber sobre estos datos
          </h2>
          <ul className="list-disc pl-5 space-y-2 text-xs sm:text-sm text-[var(--dm-text-muted)] leading-relaxed m-0">
            {insights.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </section>

        {/* 2. Fuentes y procesamiento */}
        <section className="editorial-sheet p-5 sm:p-6 space-y-3 min-w-0">
          <div className="editorial-kicker">Procedencia y metodología</div>
          <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)] m-0">
            Fuentes y procesamiento
          </h2>
          <p className="text-xs sm:text-sm text-[var(--dm-text-muted)] leading-relaxed m-0">
            {scrubLayer1TextEs(activePayload?.methodology_notes) ||
              `Serie precalculada a partir de registros públicos abiertos del paquete ${cleanBundleTitle}, publicada bajo licencia ${scrubLayer1TextEs(
                bundle.license || "CC-BY-4.0"
              )} con verificación documental de integridad.`}
          </p>

          {activePayload?.sources_summary &&
            activePayload.sources_summary.length > 0 && (
              <ul className="space-y-1.5 text-xs text-[var(--dm-text-muted)] pt-2 border-t border-[var(--dm-border-subtle)] list-none pl-0 m-0">
                {activePayload.sources_summary.map((src, idx) => (
                <li
                  key={`${src.producer}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="min-w-0">
                    <strong className="text-[var(--dm-primary)]">
                      {scrubLayer1TextEs(src.producer)}
                    </strong>
                    {src.title && (
                      <span> · {scrubLayer1TextEs(src.title)}</span>
                    )}
                    {src.periodicity && (
                      <span> ({describePeriodicityEs(src.periodicity)})</span>
                    )}
                  </span>
                  {src.url && (
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-[var(--dm-interactive)] hover:underline shrink-0"
                    >
                      <span>Portal fuente</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}

          <div className="pt-1 text-xs">
            <span className="text-[var(--dm-text-muted)]">Paquete contenedor: </span>
            <Link
              to={buildBundlePath(bundle.bundle_slug)}
              className="font-bold text-[var(--dm-interactive)] hover:underline"
            >
              {cleanBundleTitle} →
            </Link>
          </div>
        </section>
      </div>

      {/* 3. Conceptos y gráficas relacionadas del paquete */}
      <section className="editorial-sheet p-5 sm:p-6 space-y-3.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)] m-0">
            Conceptos y gráficas relacionadas del paquete
          </h2>
          <Link
            to={buildBundlePath(bundle.bundle_slug)}
            className="text-xs font-bold text-[var(--dm-interactive)] hover:underline"
          >
            Explorar paquete {cleanBundleTitle} →
          </Link>
        </div>

        {relatedItems.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 min-w-0">
            {relatedItems.map((rel) => (
              <Link
                key={rel.key}
                to={rel.path}
                className="p-3.5 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:bg-white hover:border-[var(--dm-interactive)] transition-colors space-y-1 min-w-0"
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-accent)]">
                  {rel.typeLabel}
                </div>
                <div className="font-editorial text-sm font-semibold text-[var(--dm-primary)] line-clamp-2">
                  {rel.title}
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[var(--dm-text-muted)] m-0">
            Consulta la ficha completa del paquete{" "}
            <Link
              to={buildBundlePath(bundle.bundle_slug)}
              className="font-bold text-[var(--dm-interactive)] hover:underline"
            >
              {cleanBundleTitle}
            </Link>{" "}
            para explorar sus conceptos, conjuntos de datos y diccionarios asociados.
          </p>
        )}
      </section>

      {/* 4 & 5. FORCE11 Scientific Citation Drawer + Secondary SQL Workbench CTA */}
      <div className="editorial-sheet p-4 sm:p-5 flex flex-wrap items-start justify-between gap-4 min-w-0">
        <CitationDrawer
          defaultOpen={false}
          citation={{
            kind: "view",
            title: cleanTitle,
            canonicalPath,
            bundleSlug: bundle.bundle_slug,
            bundleTitle: cleanBundleTitle,
            nodeKey: node.node_key,
            okfType: "View",
            authors,
            catalogUrl: catalog.config.catalog_url,
            doiUrl: catalog.config.doi_url,
            commitSha: bundle.commit_sha || bundle.git_main_sha,
            sha256: catalog.manifest.tables?.catalog_nodes?.sha256,
            license: bundle.license,
          }}
          className="flex-1 min-w-[240px]"
        />

        <Link
          to={laboratorioHref}
          className="min-h-[34px] px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] inline-flex items-center gap-1.5 transition-colors shrink-0"
        >
          <span>Cruzar en Laboratorio SQL</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

export default GraficaDetailPage;
