import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { loadCoreCatalog, loadFastCoreCatalog } from "./lib/catalogClient";
import {
  applyBootUrlNormalization,
  resolveActiveBasename,
  stripActiveBasePath,
} from "./lib/routing";
import { initColorScheme } from "./lib/theme";
import App from "./App";

// Synchronously initialize persisted color-scheme preference and normalize SPA boot URLs BEFORE mounting React
initColorScheme();
applyBootUrlNormalization();

// Kick off lightweight fast boot on top-level routes (deferring 1.4 MB catalog_nodes.ndjson),
// or full catalog fetch immediately on deep-link detail routes.
const FAST_BOOT_ROUTES = new Set(["/", "/catalogo", "/tableros", "/acerca", "/documentacion"]);
const initialAppPath = stripActiveBasePath(
  window.location.pathname,
  resolveActiveBasename(window.location.pathname)
).replace(/\/+$/, "") || "/";

if (FAST_BOOT_ROUTES.has(initialAppPath)) {
  void loadFastCoreCatalog().catch(() => undefined);
} else {
  void loadCoreCatalog().catch(() => undefined);
}

const rootEl = document.getElementById("root")!;
const root = createRoot(rootEl);
root.render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Register lightweight offline Service Worker after window load (never blocks FCP/LCP)
if (
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  !/jsdom/i.test(navigator.userAgent || "") &&
  (window.location.protocol === "https:" ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1")
) {
  const registerSw = () => {
    const base = resolveActiveBasename(
      window.location.pathname,
      import.meta.env.BASE_URL || "/"
    );
    const scope = base === "/" ? "/" : `${base.replace(/\/+$/, "")}/`;
    void navigator.serviceWorker
      .register(`${scope}sw.js`, { scope })
      .catch(() => undefined);
  };
  if (document.readyState === "complete") {
    registerSw();
  } else {
    window.addEventListener("load", registerSw, { once: true });
  }
}
