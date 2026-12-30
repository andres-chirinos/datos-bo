import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { loadCoreCatalog } from "./lib/catalogClient";
import { applyBootUrlNormalization } from "./lib/routing";
import { initColorScheme } from "./lib/theme";
import App from "./App";

// Synchronously initialize persisted color-scheme preference and normalize SPA boot URLs BEFORE mounting React
initColorScheme();
applyBootUrlNormalization();

// Kick off parallel async catalog fetch immediately without blocking the main thread
void loadCoreCatalog().catch(() => undefined);

const rootEl = document.getElementById("root")!;
const root = createRoot(rootEl);
root.render(
  <StrictMode>
    <App />
  </StrictMode>
);
