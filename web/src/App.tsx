import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { loadCoreCatalog, type CoreCatalogData } from "./lib/catalogClient";
import { CatalogSearchEngine } from "./lib/searchEngine";
import { Layout } from "./components/Layout";
import { HomePage } from "./pages/HomePage";
import { ExplorePage } from "./pages/ExplorePage";
import { ConceptDetailPage } from "./pages/ConceptDetailPage";
import { VariablesPage } from "./pages/VariablesPage";
import { NodesPage } from "./pages/NodesPage";
import { DocumentacionPage } from "./pages/DocumentacionPage";
import { AcercaPage } from "./pages/AcercaPage";

// Strictly lazy-loaded so DuckDB-WASM, Vega-Lite, and Leaflet never ship on Inicio/Buscador/Concepto
const VistasPage = lazy(() => import("./pages/VistasPage"));

function RedirectPreserveQuery({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={`${to}${location.search}`} replace />;
}

export function App() {
  const [catalog, setCatalog] = useState<CoreCatalogData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadCoreCatalog()
      .then(setCatalog)
      .catch((err) => setError((err as Error).message));
  }, []);

  const searchEngine = useMemo(
    () =>
      catalog
        ? new CatalogSearchEngine(
            catalog.bundles,
            catalog.nodes,
            catalog.federation?.preflight_summary,
            catalog.attributionsIndex
          )
        : null,
    [catalog]
  );

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg rounded-2xl border border-red-200 bg-white p-6 space-y-2 shadow-sm">
          <h1 className="text-lg font-bold text-red-800">No se pudo cargar el catálogo</h1>
          <p className="text-sm text-slate-600">{error}</p>
          <p className="text-xs text-slate-500">
            Ejecuta <code>python3 scripts/build_catalog.py --local-only</code> para compilar{" "}
            <code>catalog_manifest.json</code> y los packs en <code>web/public/</code>.
          </p>
        </div>
      </div>
    );
  }

  if (!catalog || !searchEngine) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Cargando catálogo federado ODKN...
      </div>
    );
  }

  return (
    <HashRouter>
      <Routes>
        <Route element={<Layout catalog={catalog} />}>
          <Route index element={<HomePage catalog={catalog} searchEngine={searchEngine} />} />
          <Route
            path="buscador"
            element={<ExplorePage catalog={catalog} searchEngine={searchEngine} />}
          />
          <Route path="explorar" element={<RedirectPreserveQuery to="/buscador" />} />
          <Route
            path="explorador"
            element={
              <Suspense
                fallback={
                  <div className="py-12 text-center text-sm text-slate-500">
                    Cargando Explorador interactivo (DuckDB-WASM + Vega-Lite + Leaflet)...
                  </div>
                }
              >
                <VistasPage catalog={catalog} />
              </Suspense>
            }
          />
          <Route path="vistas" element={<RedirectPreserveQuery to="/explorador" />} />
          <Route path="documentacion" element={<DocumentacionPage catalog={catalog} />} />
          <Route path="acerca" element={<AcercaPage catalog={catalog} />} />
          <Route path="concepto/:nodeKey" element={<ConceptDetailPage catalog={catalog} />} />
          <Route path="variables" element={<VariablesPage catalog={catalog} />} />
          <Route path="fuentes" element={<NodesPage catalog={catalog} />} />
          <Route path="nodos" element={<NodesPage catalog={catalog} />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}

export default App;
