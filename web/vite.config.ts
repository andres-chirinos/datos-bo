import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const HEAVY_LAZY_CHUNKS = [
  "duckdb",
  "vega",
  "leaflet",
  "vistas",
  "laboratorio",
  "explorador",
  "knowledgegraph",
];

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ["@duckdb/duckdb-wasm"],
  },
  build: {
    target: "es2022",
    cssCodeSplit: true,
    modulePreload: {
      resolveDependencies(_filename, deps) {
        return deps.filter(
          (dep) => !HEAVY_LAZY_CHUNKS.some((k) => dep.toLowerCase().includes(k))
        );
      },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("commonjsHelpers") ||
            id.includes("preload-helper") ||
            id.includes("modulepreload-polyfill") ||
            id.includes("dynamic-import-helper") ||
            /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run|lucide-react|minisearch)[\\/]/.test(
              id
            )
          ) {
            return "vendor-core";
          }
          if (
            /[\\/]node_modules[\\/](@duckdb[\\/]duckdb-wasm|apache-arrow|flatbuffers)[\\/]/.test(
              id
            )
          ) {
            return "lazy-duckdb";
          }
          if (
            /[\\/]node_modules[\\/](vega|vega-lite|vega-embed|vega-interpreter|vega-[a-z0-9-]+|d3-[a-z0-9-]+|internmap|delaunator|robust-predicates|topojson-[a-z0-9-]+|fast-json-patch|json-stringify-pretty-compact|mvg)[\\/]/.test(
              id
            )
          ) {
            return "lazy-vega";
          }
          if (!id.endsWith(".css") && /[\\/]node_modules[\\/]leaflet[\\/]/.test(id)) {
            return "lazy-leaflet";
          }
          if (/[\\/]src[\\/]pages[\\/]DocumentacionPage\.tsx$/.test(id)) {
            return "page-docs";
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
  },
});
