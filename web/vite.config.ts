import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const HEAVY_LAZY_CHUNKS = ["duckdb", "vega", "leaflet", "vistas", "explorador", "knowledgegraph"];

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "./",
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ["@duckdb/duckdb-wasm"],
  },
  build: {
    target: "es2022",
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
          if (id.includes("@duckdb/duckdb-wasm")) return "lazy-duckdb";
          if (id.includes("vega")) return "lazy-vega";
          if (id.includes("leaflet")) return "lazy-leaflet";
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
