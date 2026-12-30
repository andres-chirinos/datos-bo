import { StrictMode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import "./index.css";
import { loadCoreCatalog, loadCoreCatalogSync } from "./lib/catalogClient";
import { applyBootUrlNormalization } from "./lib/routing";
import { initColorScheme } from "./lib/theme";
import App from "./App";

// Synchronously initialize persisted color-scheme preference and normalize SPA boot URLs BEFORE mounting React
initColorScheme();
applyBootUrlNormalization();

// Zero top-level `await`: resolve static bootstrap synchronously in browser so DOMContentLoaded never sees an empty #root
const initialCatalog = loadCoreCatalogSync();
if (initialCatalog === null) {
  void loadCoreCatalog().catch(() => undefined);
}

const rootEl = document.getElementById("root")!;
const root = createRoot(rootEl);
flushSync(() => {
  root.render(
    <StrictMode>
      <App initialCatalog={initialCatalog} />
    </StrictMode>
  );
});
