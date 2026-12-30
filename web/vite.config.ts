import { defineConfig, type Plugin } from "vite";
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
  "markdown",
  "minisearch",
  "searchengine",
  "commandpalette",
  "webmcp",
  "offlinemcpengine",
];

const PRIMARY_FONT_PRELOAD_MATCHERS = [
  "lato-latin-400-normal",
  "lato-latin-700-normal",
];

function preloadPrimaryFontsPlugin(): Plugin {
  let resolvedBase = "/";
  return {
    name: "preload-primary-fonts",
    configResolved(config) {
      resolvedBase = config.base.endsWith("/") ? config.base : `${config.base}/`;
    },
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        if (!ctx.bundle) return html;
        const tags: Array<{
          tag: string;
          attrs: Record<string, string | boolean>;
          injectTo: "head";
        }> = [];
        for (const fileName of Object.keys(ctx.bundle)) {
          if (
            fileName.endsWith(".woff2") &&
            PRIMARY_FONT_PRELOAD_MATCHERS.some((prefix) => fileName.includes(prefix))
          ) {
            tags.push({
              tag: "link",
              attrs: {
                rel: "preload",
                href: `${resolvedBase}${fileName.replace(/^\/+/, "")}`,
                as: "font",
                type: "font/woff2",
                crossorigin: "",
              },
              injectTo: "head",
            });
          }
        }
        return tags;
      },
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [react(), tailwindcss(), preloadPrimaryFontsPlugin()],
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
            /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run)[\\/]/.test(
              id
            )
          ) {
            return "vendor-core";
          }
          if (/[\\/]node_modules[\\/]minisearch[\\/]/.test(id)) {
            return "lazy-minisearch";
          }
          if (
            /[\\/]node_modules[\\/](react-markdown|remark-[a-z0-9-]+|rehype-[a-z0-9-]+|micromark[a-z0-9-]*|mdast-[a-z0-9-]+|hast-[a-z0-9-]+|unist-[a-z0-9-]+|unified|vfile[a-z0-9-]*|property-information|comma-separated-tokens|space-separated-tokens|decode-named-character-reference|character-entities[a-z0-9-]*|ccount|escape-string-regexp|markdown-table|longest-streak|trim-lines|bail|trough|is-plain-obj|devlop|html-url-attributes|estree-[a-z0-9-]+)[\\/]/.test(
              id
            )
          ) {
            return "lazy-markdown";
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
