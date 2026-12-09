# Two-Layer MCP and AI Agent Access for Datos Bolivia

*   **Author:** andreschirinos
*   **Status:** Proposed
*   **Date:** 2026-12-08

--------------------------------------------------------------------------------

## Overview

Datos Bolivia publishes an Open Data Knowledge Network (ODKN) catalog of 25 Bolivian public-data bundles (81 concepts, 622 variables, 3 verified crosswalks, and 8 curated views) as static files on GitHub Pages. Today, researchers and developers browse the catalog through the web SPA or write Python code with `datos-bo`, but AI assistants in web chat products (Claude Web, ChatGPT Web, Gemini Web) and local coding harnesses (Antigravity, Codex CLI, Claude Code, Cursor, VS Code, Gemini CLI) have no standard protocol endpoint to discover datasets, inspect schemas, map human concepts via crosswalks, or run bounded data joins.

This design adds two-layer Model Context Protocol (MCP) and AI agent access without introducing a heavy backend or breaking the static fork model:

1. **Fork-safe core (`catalogo-datamesh`, branch `main`):** A zero-extra-dependency local stdio MCP server (`datos-bo mcp`) in `packages/datos-bo`, build-time static graph and `llms.txt` fixes in `scripts/build_catalog.py`, optional `mcp_url` gating in `config/portal.config.json`, a compact quick-connect bar on `Inicio`, and a full AI/MCP reference tab in `DocumentacionPage.tsx`.
2. **Instance-specific edge MCP (companion repository `/home/andreschirinos/Proyectos/datos-bo-mcp-worker`):** A stateless, read-only Streamable HTTP Cloudflare Worker deployed at `mcp-datos-bo.andreschirinos.com` that serves metadata, shared concepts, precomputed join plans, and precalculated metrics directly from the static files published on GitHub Pages.

## The Problem

Four concrete gaps block AI agents from using Datos Bolivia reliably today:

1. **GitHub Pages cannot speak MCP Streamable HTTP:** Web AI connectors (Claude Web, ChatGPT Web) require an HTTPS endpoint accepting `POST /mcp` JSON-RPC 2.0 requests. Static hosting only serves `GET` files, yet running a server-side DuckDB backend would incur infrastructure cost, memory pressure, and abuse risk.
2. **No local MCP server exists for the compiled catalog:** While `odkn` includes an offline stdio server for a single local bundle (`odkn/entrypoints/mcp_stdio.py`), it operates on one local directory rather than a compiled multi-bundle catalog and fails MCP client wire requirements (omits `inputSchema`, returns non-standard `tools/call` envelopes, and emits `-32601` errors on `notifications/initialized`). Meanwhile, `DatosBoCatalogClient` in `packages/datos-bo` lacks SSRF/byte limits and does not enforce `allow_external_llm_context` when driven autonomously by an LLM.
3. **Existing `llms.txt` output is unusable for web chats without MCP:** `web/public/llms.txt` contains 24 bare relative links (`[Title](dataset.md)`) that do not resolve on GitHub Pages, breaking copy-paste workflows for clients such as Gemini Web that do not accept arbitrary remote MCP URLs today.
4. **Fork coupling and landing-page noise risk:** Putting Cloudflare Worker deployment config on `main` or cluttering the editorial `Inicio` hero with seven technical client buttons would break the 100% static GitHub Pages fork promise and distract non-technical readers (journalists, citizens, students).

## Goals

*   **G1 — Zero-backend-compute remote MCP for web chats:** Deliver a read-only Cloudflare Worker MCP at `mcp-datos-bo.andreschirinos.com` (in `/home/andreschirinos/Proyectos/datos-bo-mcp-worker`) running within Cloudflare's free tier (100k req/day, <10 ms CPU per request) that answers metadata search, concept inspection, variable discovery, shared concept lookup, CTE join SQL generation, and precalculated metric queries solely from published static artifacts.
*   **G2 — Local stdio MCP with bounded data execution:** Ship `datos-bo mcp` in `packages/datos-bo` using Python stdlib JSON-RPC 2.0 (zero additional dependencies required for basic use; `[duckdb]` optional for Parquet) that exposes the same 6 read-only tools plus 2 bounded local data tools (`catalog_load_data`, `catalog_join_data`) and passes strict MCP protocol conformance tests.
*   **G3 — Single source of truth for semantic joins and `llms.txt`:** Generate a versioned `join_graph.json`, add `schema_version: "1.0.0"` to `view_previews.json` and `attributions_index.json`, and rewrite `llms.txt` with absolute URLs in `scripts/build_catalog.py` so the Worker, SPA, Python SDK, and Gemini Web all consume consistent, valid artifacts.
*   **G4 — Fail-closed security and ODKN governance:** Enforce `allow_external_llm_context === true`, block `L2`/`L3`/`NON_PUBLIC` data, enforce public-HTTPS SSRF/redirect and byte/row limits on remote downloads in `DatosBoCatalogClient`, cap MCP tool payload sizes (16 KB), and never expose arbitrary raw DuckDB SQL over MCP in v1.
*   **G5 — Fork-safe configuration and clean discovery UX:** Gate all remote MCP UI elements on a single optional `mcp_url` (`https://` only) in `config/portal.config.json`. Keep `Inicio` clean with a compact one-line quick-connect bar below the thematic tags (`Copiar MCP URL` when `mcp_url` is set, `Copiar llms.txt`, and link to `/documentacion?tab=ia`), while housing the full 7-client setup matrix and allowlisted Cursor/VS Code deep-links in `DocumentacionPage.tsx` and `docs/REPLICAR.md`.

## Non-Goals

*   Running DuckDB, downloading remote CSV/Parquet files, or executing user-supplied SQL inside the Cloudflare Worker.
*   Exposing arbitrary raw SQL execution (`catalog_sql`) over local `datos-bo mcp` in v1 before full DuckDB filesystem sandboxing is verified.
*   Turning the Cloudflare Worker into a multi-tenant proxy (`?catalog=<url>`) for arbitrary third-party catalogs (avoids open-proxy SSRF and quota exhaustion).
*   Implementing a custom OAuth 2.1 identity provider for public `TLP:CLEAR` read-only metadata unless live testing proves Claude Web or ChatGPT Web strictly rejects unauthenticated endpoints.
*   Reusing or modifying `odkn/entrypoints/mcp_stdio.py` in the upstream `open-knowledge-format-1` repository.

## Open Questions

*   **OQ1 — Live unauthenticated connector behavior on Claude Web and ChatGPT Web:** Both clients probe `/.well-known/oauth-protected-resource` during connector setup. Live testing after deploying `mcp-datos-bo.andreschirinos.com` must verify whether returning clean `404` allows unauthenticated connection in both web UIs, or if a minimal public OAuth wrapper is required for either client.
*   **OQ2 — PyPI release timing for `odkn>=0.5.0` and `datos-bo>=0.3.0`:** Until both packages are live on PyPI, `uvx datos-bo mcp` cannot resolve from PyPI. Pre-release documentation must display a working fallback command until both releases are published.

## Critical User Journeys (CUJs)

### CUJ 1: Analyst Connects Claude Web or ChatGPT Web to Remote MCP

*   **Given**: `config/portal.config.json` sets `"mcp_url": "https://mcp-datos-bo.andreschirinos.com/mcp"` and the Cloudflare Worker is live over the published GitHub Pages catalog.
*   **When**: The analyst visits `Inicio`, clicks `Copiar MCP URL` in the compact bar below the thematic tags (or opens `/documentacion?tab=ia` to follow the client steps), pastes the URL into Claude Web or ChatGPT Web Connectors, and asks *"¿Qué datasets tienen datos por departamento y cómo los cruzo para el Departamento de La Paz?"*.
*   **Then**: The client completes `initialize` and `tools/list`, invokes `catalog_search` / `catalog_joinable` / `catalog_join_sql` (with `concept="Departamento de La Paz"`), and receives verified metadata, precalculated preview metrics (or explicit `remote_deferred` notices with L0 URLs), and ready-to-run CTE SQL within the 16 KB response cap.

### CUJ 2: Researcher Uses Gemini Web via Fixed `llms.txt`

*   **Given**: `scripts/build_catalog.py` has published `web/public/llms.txt` with absolute `catalog_url` links to `catalog_manifest.json`, `tables/*.ndjson`, `view_previews.json`, and each dataset page.
*   **When**: The researcher clicks `Copiar llms.txt` on `Inicio` (or under Gemini Web in `/documentacion?tab=ia`) and pastes the URL or content into Gemini Web.
*   **Then**: Every link in `llms.txt` resolves to a live public HTTPS URL on GitHub Pages with no broken relative `dataset.md` paths.

### CUJ 3: Developer Connects Antigravity, Codex CLI, Claude Code, Cursor, or VS Code to Local `datos-bo mcp`

*   **Given**: `datos-bo` is installed (via `uvx datos-bo mcp` once on PyPI, or via the documented fallback) on the developer's machine.
*   **When**: The developer opens `/documentacion?tab=ia`, clicks the Cursor/VS Code install deep-link or copies the exact JSON/TOML/CLI block for Antigravity, Codex CLI, or Claude Code, and asks the agent to load `ine-dpa:departamentos` and join it with `delitos-fiscalia:dataset` for `Departamento de La Paz`.
*   **Then**: `datos-bo mcp` handles `initialize` and `notifications/initialized` without protocol errors, enforces `allow_external_llm_context` and public-HTTPS SSRF/byte limits, runs the verified crosswalk join locally, and returns bounded rows (`<= 50`) plus reproducible CTE SQL.

### CUJ 4: Organization Forks `catalogo-datamesh` Without Cloudflare

*   **Given**: An institution forks `catalogo-datamesh`, clears `mcp_url` in `config/portal.config.json`, and deploys solely to GitHub Pages.
*   **When**: Visitors open `Inicio` and `/documentacion?tab=ia` on the forked portal.
*   **Then**: Remote Cloudflare MCP copy buttons and Cursor/VS Code remote deep-links are hidden automatically; the portal still offers `Copiar llms.txt` and local `datos-bo mcp --source <fork_catalog_url>` setup instructions with zero Cloudflare dependencies.

## Technical Plan (Architecture)

The architecture separates build-time compilation, fork-safe static presentation plus local execution (`catalogo-datamesh`), and optional edge serving (`/home/andreschirinos/Proyectos/datos-bo-mcp-worker`) around a single versioned static contract (`catalog_format_version: "1.0.0"`).

```text
  [knowledge/bundles/* + config/portal.config.json]
                         |
                         v  (CI / local build)
            scripts/build_catalog.py
       - odkn validate --check-crosswalk --json
       - odkn catalog export
       - precompute view_previews.json (schema_version: 1.0.0)
       - precompute attributions_index.json (schema_version: 1.0.0)
       - precompute join_graph.json (schema_version: 1.0.0)
       - rewrite llms.txt with absolute catalog_url + optional mcp_url
                         |
                         v  (static deploy)
     GitHub Pages (https://datos-bolivia.github.io/catalogo-datamesh)
       |                           |                            |
       | HTTPS GET (static)        | HTTPS GET (SHA-cached)     | HTTPS GET (SSRF/byte-capped)
       v                           v                            v
  [Web SPA (React/Vite)]    [Cloudflare Worker Repo]     [Local Python Harness]
  - Inicio:                 /Proyectos/datos-bo-         datos-bo mcp (stdio, stdlib)
    <AiQuickConnectBar />   mcp-worker                   - 6 shared read-only tools
    (gated on mcp_url)      mcp-datos-bo.andreschirinos  - 2 bounded local tools:
  - /documentacion?tab=ia   .com/mcp                       catalog_load_data
    (7-client matrix +      - Stateless Streamable HTTP    catalog_join_data
     Cursor/VS Code links)  - 6 shared read-only tools   - Local CSV / optional DuckDB
                            - Zero DuckDB on edge          (Antigravity, Codex, Claude Code,
                            (Claude Web, ChatGPT Web,       Cursor, VS Code, Gemini CLI)
                             remote CLI clients)
```

### 1. Build-Time Static Artifact Contract (`scripts/build_catalog.py`)

To prevent duplicating semantic-join and crosswalk logic in TypeScript and to keep Cloudflare Worker CPU below 10 ms per request, `scripts/build_catalog.py` becomes the single build-time producer of three versioned JSON artifacts plus a corrected `llms.txt`:

*   **`join_graph.json` (new, `schema_version: "1.0.0"`):**
    *   `classifications`: map of `classification_node_key -> { title, concepts: [{ code, canonical_name, label, aliases }] }` extracted from local `Classification` and `Crosswalk` previews (for example, `ine-dpa:departamentos` -> `"Departamento de La Paz"`, `dolares:classifications/monedas` -> `"Boliviano"`, `anh-dispatch-reports:classifications/combustibles` -> `"Gasolina Especial"`).
    *   `pairs`: array of eligible join pairs between public `allow_external_llm_context == true` datasets, recording `source_node_key`, `target_node_key`, `classification`, `mode` (`exact | crosswalk | close_match_requires_opt_in`), `strict_allowed`, `source_field`, `target_field`, `crosswalk_node_key`, `non_bijective_cardinalities`, `left_metric_field`, `right_metric_field`, and `cte_sql` (the pre-aggregated `WITH left_ctx, right_ctx` comparison SQL).
*   **Versioning existing custom indices:** Add `"schema_version": "1.0.0"` to `view_previews.json` and `attributions_index.json` (while preserving `allow_nan=False, sort_keys=True`).
*   **Rewriting `llms.txt`:** After `odkn catalog export` writes `discovery/llms.txt`, `scripts/build_catalog.py` post-processes `web/public/llms.txt` using `catalog_url` and optional `mcp_url` from `config/portal.config.json`:
    *   Header section lists absolute URLs for `catalog_manifest.json`, `tables/catalog_nodes.ndjson`, `tables/catalog_variables.ndjson`, `view_previews.json`, `join_graph.json`, `attributions_index.json`, and (when set) the remote MCP endpoint `mcp_url`.
    *   Every concept entry links to `${catalog_url}/#/concepto/${encodeURIComponent(node_key)}` (never bare `dataset.md`), omitting any node where `allow_external_llm_context === false`.

### 2. Shared MCP Tool Surface (6 Shared + 2 Local-Only)

Both the remote Cloudflare Worker and local `datos-bo mcp` implement the exact same 6 read-only tool names, JSON Schemas (`inputSchema`), and structured text payloads (`{"content": [{"type": "text", "text": "<json>"}], "isError": false}`). All tool outputs enforce a 16 KB serialized byte ceiling with `"truncated": true` when trimmed.

| Tool Name | Layer | Inputs (JSON Schema) | Output & Bounds |
| --- | --- | --- | --- |
| `catalog_search` | Remote + Local | `query`, optional `entity_type`, `tag`, `author`, `role`, `lifecycle`, `limit` (default 10, max 25) | Matching `allow_external_llm_context == true` nodes/bundles with title, summary, lifecycle state, attributions, and route URL. |
| `catalog_get_concept` | Remote + Local | `node_key`, optional `include_body` (default `false`) | Metadata, distributions (L0/L1 only), attributions, coverage, observed profile status, and optional truncated markdown body (4 KB cap). Fails closed if `allow_external_llm_context == false`. |
| `catalog_discover_variables` | Remote + Local | optional `query`, `bundle_slug`, `classification`, `dimension`, `limit` (default 25, max 50) | Matching schema fields plus shared concepts list when `classification` matches `join_graph.json`. |
| `catalog_joinable` | Remote + Local | `node_key`, optional `classification`, `strict_only` (default `true`) | Precomputed compatible datasets from `join_graph.json` (or `DatosBoCatalogClient.joinable()`), including `mode`, `crosswalk_node_key`, and non-bijective warnings. |
| `catalog_join_sql` | Remote + Local | `left`, `right`, `on`, optional `concept` (human label or code, e.g. `"Departamento de La Paz"`), `strategy` (`aggregated` default \| `raw`), `allow_close_match` (default `false`) | Reproducible DuckDB SQL (pre-aggregated CTE `WITH left_ctx, right_ctx` by default) resolving human concept names via crosswalks without requiring numeric codes. |
| `catalog_get_preview` | Remote + Local | `node_key`, optional `limit` (default 20, max 50) | For Views: returns `view_previews.json` metrics (`bars`/`series`). For Datasets/Classifications: returns `packs/previews-*.json` rows. When `status == "remote_deferred"` or no local preview exists, returns explicit `status: "remote_deferred"`, the direct L0 URL, and a note to use local `datos-bo mcp`. |
| `catalog_load_data` | Local only | `node_key`, optional `resource`, `limit` (default 25, max 50) | Executes hardened `DatosBoCatalogClient.load()` with SSRF/redirect checks, 50 MB download cap, and row cap. |
| `catalog_join_data` | Local only | `left`, `right`, `on`, optional `concept`, `how`, `allow_close_match` (default `false`), `limit` (default 25, max 50) | Executes verified semantic join locally (exact or 2-hop crosswalk), returning bounded rows and the executed SQL. |

### 3. Local Stdio MCP Server and Client Hardening (`packages/datos-bo/`)

*   **Hardening `DatosBoCatalogClient` (`catalog.py`):**
    *   Add `_assert_public_https_url()` (unwrapping `ipv4_mapped` IPv6 and rejecting private, loopback, link-local, multicast, reserved, and unspecified IPs) plus `_SafePublicRedirectHandler` to `_download_remote_distribution()`.
    *   Replace unbounded `resp.read()` with chunked reading capped at `max_remote_bytes` (default `52_428_800` bytes / 50 MB).
    *   Add `enforce_llm_context: bool = False` option to `search()`, `get()`, `preview()`, `load()`, and `join()` (set to `True` by `datos-bo mcp`) so nodes with `allow_external_llm_context == false` or `L2`/`L3`/`NON_PUBLIC` access fail closed.
    *   Add `strategy: Literal["raw", "aggregated"] = "raw"` and `concept: str | None = None` optional parameters to `join_sql()` (keeping `"raw"` as the default in Python for backward compatibility with existing callers/tests, while MCP calls `strategy="aggregated"`).
*   **New stdlib MCP server (`packages/datos-bo/src/datos_bo/mcp_server.py`):**
    *   Pure Python stdlib JSON-RPC 2.0 over newline-delimited `stdin`/`stdout` (zero extra runtime dependencies; `uvx datos-bo mcp` works without pulling `pydantic`, `uvicorn`, or 50 MB DuckDB wheels unless the user adds `[duckdb]` for Parquet).
    *   Strict channel isolation: all logs go to `stderr`; `stdout` emits only valid JSON-RPC frames.
    *   Handles `initialize` (negotiates `2025-06-18`, `2025-03-26`, or `2024-11-05`), silently consumes notifications lacking `"id"` (such as `notifications/initialized` and `notifications/cancelled`), responds to `ping`, `tools/list` (with full JSON Schema `inputSchema`), and `tools/call`.
    *   CLI entrypoint `datos-bo mcp [--source <url-or-path>]` registered in `packages/datos-bo/src/datos_bo/cli.py`, honoring `DATOS_BO_CATALOG_URL` so forks work with zero code changes.

### 4. Companion Cloudflare Worker (`/home/andreschirinos/Proyectos/datos-bo-mcp-worker`)

*   **Repository structure:** Standalone TypeScript Worker project (`wrangler.toml`, `package.json`, `tsconfig.json`, `src/index.ts`, `src/catalogStore.ts`, `src/mcpProtocol.ts`, `src/tools.ts`, `test/mcp.test.ts`, `.github/workflows/smoke.yml`).
*   **HTTP routing (Stateless Streamable HTTP):**
    *   `POST /mcp`: enforces `Content-Length <= 16384` and `application/json`, parses JSON-RPC 2.0 request (or batch rejected cleanly if unsupported), returns `202 Accepted` with empty body for notifications (`notifications/initialized`), and returns `200 OK` (`Content-Type: application/json`) with `MCP-Protocol-Version` and CORS headers for `initialize`, `ping`, `tools/list`, and `tools/call`.
    *   `OPTIONS /mcp`: returns `204 No Content` with `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: POST, OPTIONS`, `Access-Control-Allow-Headers: Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id`.
    *   `GET /mcp`: returns `405 Method Not Allowed` (`Allow: POST, OPTIONS`).
    *   `GET /.well-known/oauth-protected-resource` and `GET /.well-known/oauth-authorization-server`: returns clean `404 Not Found` (`application/json`).
    *   `GET /health`: returns `200 OK` JSON `{ ok, catalog_base_url, catalog_format_version, generated_at, bundles, concepts }`.
*   **Two-tier caching & SSRF lock:**
    *   `CATALOG_BASE_URL` is a fixed environment variable in `wrangler.toml` (`https://datos-bolivia.github.io/catalogo-datamesh`), never accepted from request parameters.
    *   `catalog_manifest.json` is fetched via Cloudflare Cache API with `max-age=300, stale-while-revalidate=3600`.
    *   NDJSON tables, `join_graph.json`, `view_previews.json`, `attributions_index.json`, and lazy `packs/*.json` are cached immutably keyed by `manifest_sha256` / table `sha256` in both Cache API and an in-isolate LRU map so warm requests complete in <1 ms CPU.
*   **Deployment target:** Custom domain route `mcp-datos-bo.andreschirinos.com/*` in `wrangler.toml`, protected by a Cloudflare WAF rate-limit rule (60 req/min/IP) returning JSON-RPC error `-32029` / HTTP `429`.

### 5. Portal Configuration, Quick-Connect Bar, and Documentation UI (`web/`)

*   **Config (`config/portal.config.json` & `web/src/types/catalog.ts`):**
    *   Add a single optional field `mcp_url?: string` to `PortalConfig`. Validate via `isSafeHttpsUrl(raw)` (strict `https:` only, rejecting `http:`, `javascript:`, `data:`).
    *   When `mcp_url` is unset or empty, all remote Cloudflare MCP buttons and remote Cursor/VS Code deep-links are hidden automatically.
*   **Allowlisted deep-link & snippet helper (`web/src/lib/mcpLinks.ts`):**
    *   Generates verified `cursor://anysphere.cursor-deeplink/mcp/install?name=...&config=<base64>` and `vscode:mcp/install?<url-encoded-json>` links ONLY after validating `mcp_url` with `isSafeHttpsUrl` (or using fixed local `uvx` args). Never interpolates arbitrary URL schemes.
    *   Derives all copyable config blocks deterministically from `{ siteTitle, catalogUrl, mcpUrl }` for Claude Web, ChatGPT Web, Gemini (Web `llms.txt` + CLI), Antigravity, Codex CLI, Claude Code, Cursor, and VS Code.
*   **Compact landing bar (`web/src/components/AiQuickConnectBar.tsx` on `HomePage.tsx`):**
    *   Rendered as a separate compact one-line bar below `<TypesenseSearchBox />` (keeps `TypesenseSearchBox.tsx` decoupled).
    *   Displays at most 3 calm archival pills:
        1. `Copiar MCP URL` (only when valid `mcp_url` is set; copies URL with inline `"Copiado ✓"` feedback).
        2. `Copiar llms.txt` (always shown; copies `${catalog_url}/llms.txt` for Gemini Web and other web chats).
        3. `Conectar con IA (Claude, ChatGPT, Cursor, Antigravity) →` (links to `/documentacion?tab=ia`).
*   **Documentation tab (`web/src/pages/DocumentacionPage.tsx`):**
    *   Sync tab state with `useSearchParams()` (`?tab=cli|artefactos|ia|replicar`).
    *   Add tab **`4. Agentes IA y MCP`** (`id: "ia"`): comparison table (**MCP Remoto Web** vs. **MCP Local `datos-bo`** vs. **`llms.txt`**), remote MCP connector steps (Claude Web, ChatGPT Web), Gemini Web `llms.txt` copy card, allowlisted Cursor/VS Code 1-click install buttons, and copyable harness blocks (Antigravity, Codex CLI, Claude Code, Gemini CLI) including the pre-PyPI fallback install command and fork note (`DATOS_BO_CATALOG_URL`).

## Non-Functional Requirements

*   **Security & Privacy:**
    *   Both MCP layers enforce `allow_external_llm_context === true` and exclude `L2`, `L3`, and `NON_PUBLIC` concepts/distributions fail-closed.
    *   `DatosBoCatalogClient` rejects non-HTTPS URLs, private/loopback/link-local/multicast/reserved/IPv4-mapped IPs, unsafe redirects, and downloads exceeding 50 MB.
    *   Local MCP v1 exposes zero arbitrary SQL execution endpoints; all SQL output is generated text only.
    *   Remote Worker hardcodes `CATALOG_BASE_URL`, enforces a 16 KB POST body limit, sets strict security headers, and never fetches arbitrary distribution URLs.
    *   Deep-link generation validates `mcp_url` as strict `https://` before constructing `cursor://` or `vscode:` URLs.
*   **Performance, Latency & Token Budget:**
    *   Precomputed `join_graph.json` keeps Worker warm CPU under 1 ms (well below Cloudflare's 10 ms free-tier limit) and avoids re-parsing 622+ variables on every request.
    *   All MCP tool payloads are bounded (`limit` defaults 10–25, hard cap 50, body opt-in capped at 4 KB, total tool response capped at 16 KB with `truncated: true`).
    *   Zero WASM added to `Inicio` or `Documentación` (`web/dist/index.html` zero-WASM invariant remains intact).
*   **Rollout, Observability & Rollback:**
    *   Structured JSON logs in the Cloudflare Worker record `{ tool, status, elapsed_ms, cache_hit }` with no PII.
    *   `GET /health` plus a scheduled GitHub Actions workflow in `datos-bo-mcp-worker` verify `initialize`, `tools/list`, and `catalog_search` against the live domain.
    *   Rollout is decoupled: (1) deploy `build_catalog.py` artifacts (`join_graph.json`, fixed `llms.txt`) and SPA (`mcp_url` still omitted -> zero broken buttons), (2) publish `odkn>=0.5.0` and `datos-bo>=0.3.0` to PyPI, (3) deploy and verify `mcp-datos-bo.andreschirinos.com` against Claude Web and ChatGPT Web, (4) enable `mcp_url` in `config/portal.config.json`. Rollback of remote MCP is a 1-line removal of `mcp_url` from `portal.config.json`.

## Alternatives Considered

### Alternative A: Unmerged Long-Lived `mcp-worker` Branch Inside `catalogo-datamesh`

*   **Pros**: Keeps Cloudflare Worker files out of `main` without creating a second Git repository.
*   **Cons**: `main` CI cannot run contract tests against the Worker; rebasing `main` into `mcp-worker` produces recurring merge conflicts; a mistaken PR can merge personal Cloudflare configuration (`mcp-datos-bo.andreschirinos.com`) into the fork template.
*   **Reason for Rejection**: Rejected by author: placing the Worker in a dedicated companion repository (`/home/andreschirinos/Proyectos/datos-bo-mcp-worker`) keeps `catalogo-datamesh` 100% static for forks while allowing independent Cloudflare deployments and scheduled contract tests against the live static URL.

### Alternative B: Optional `workers/mcp/` Directory on `catalogo-datamesh` `main`

*   **Pros**: Allows updating `scripts/build_catalog.py` and the Worker in a single PR with shared CI.
*   **Cons**: Ships Cloudflare-specific tooling (`wrangler.toml`, Node dependencies, instance deployment scripts) into every static fork that only needs GitHub Pages.
*   **Reason for Rejection**: Rejected by author: forks should not inherit Worker infrastructure files when the Worker is specific to this catalog instance.

### Alternative C: Re-Implementing Semantic Join and Crosswalk Logic in TypeScript Inside the Worker

*   **Pros**: Avoids adding `join_graph.json` to `scripts/build_catalog.py`.
*   **Cons**: Duplicates ~400 lines of Spanish accent folding, crosswalk domain checks (`_find_eligible_crosswalk`), non-bijective cardinality detection, `LPAD` width rules, and CTE SQL formatting from `catalog.py` in a second language; risks behavioral divergence and exceeds Cloudflare's 10 ms free-tier CPU ceiling as the catalog grows.
*   **Reason for Rejection**: Rejected by author: precomputing `join_graph.json` at build time provides a single source of truth and keeps Worker CPU under 1 ms per warm request.

### Alternative D: Reusing `odkn/entrypoints/mcp_stdio.py` or Requiring `mcp` + `duckdb` Python Extras

*   **Pros**: Fewer lines of new Python code if an upstream transport could be reused directly.
*   **Cons**: `odkn/entrypoints/mcp_stdio.py` wraps a single local bundle (`BundleVerifier`), omits `inputSchema` on `tools/list`, returns non-standard payloads from `tools/call`, and sends `-32601` error frames on `notifications/initialized`, breaking real MCP clients. Requiring `[mcp,duckdb]` extras for `uvx` forces ~50+ MB of wheels on every invocation just to search or read CSVs.
*   **Reason for Rejection**: Rejected by author: writing a ~180-line stdlib JSON-RPC 2.0 stdio server in `packages/datos-bo/src/datos_bo/mcp_server.py` gives full MCP conformance with zero extra dependencies (`uvx datos-bo mcp`) while keeping `[duckdb]` optional for Parquet workloads.

### Alternative E: Exposing Arbitrary Raw DuckDB SQL (`catalog_sql`) Over Local MCP in v1

*   **Pros**: Lets LLM agents write arbitrary ad-hoc aggregations and filters without downloading full tables into context.
*   **Cons**: `DatosBoCatalogClient.sql()` currently executes DuckDB without `SET enable_external_access = false`, allowing an autonomous agent to read arbitrary host files (`read_csv_auto('/etc/passwd')`), write files via `COPY`, or load extensions.
*   **Reason for Rejection**: Rejected by author: deferring raw SQL until full DuckDB filesystem sandboxing (in-memory relation registration + `enable_external_access = false` + AST/timeout enforcement) is verified avoids shipping a host-filesystem RCE vector in v1 while `catalog_load_data`, `catalog_join_data`, and `catalog_join_sql` cover core analytical workflows.

### Alternative F: Seven Individual AI Client Buttons Below the Tags on `Inicio` + Freeform `mcp_config` Object

*   **Pros**: Surfaces every client name (Claude, ChatGPT, Gemini, Antigravity, Codex, Claude Code, Cursor, VS Code) directly on the landing page.
*   **Cons**: Only Cursor and VS Code support native install URL schemes; other clients require copy-paste flows or fragile third-party settings URLs that break when vendors rename paths. Seven technical buttons clutter the editorial landing page for journalists and citizens. A freeform `mcp_config` object in `portal.config.json` duplicates values derivable from `mcp_url` and widens the fork misconfiguration surface.
*   **Reason for Rejection**: Rejected by author: a single optional `mcp_url` plus a compact 3-action `<AiQuickConnectBar />` on `Inicio` preserves landing-page clarity while keeping the full 7-client matrix and allowlisted Cursor/VS Code deep-links one click away in `/documentacion?tab=ia`.

--------------------------------------------------------------------------------

### Additional Resources

*   Existing Python catalog client: [../../packages/datos-bo/src/datos_bo/catalog.py](../../packages/datos-bo/src/datos_bo/catalog.py)
*   Existing compiler pipeline: [../../scripts/build_catalog.py](../../scripts/build_catalog.py)
*   Existing fork guide: [../REPLICAR.md](../REPLICAR.md)
*   Upstream ODKN stdio MCP (inspected, intentionally not reused): `/home/andreschirinos/Proyectos/open-knowledge-format-1/usecases/odkn/python/src/odkn/entrypoints/mcp_stdio.py`

### Future Improvements

*   **Sandboxed local `catalog_sql` tool (v2):** Register loaded tables in-memory via Arrow/Python relations, apply `SET enable_external_access = false; SET allow_community_extensions = false;`, enforce read-only `SELECT`/`WITH` validation (matching `web/src/lib/duckdbRuntime.ts`), and add query timeouts before exposing ad-hoc SQL to agents.
*   **MCP Resources & Prompts:** Expose `odkn://catalog/manifest`, `odkn://concept/<node_key>`, and reusable analysis prompts once core `tools/*` stability is confirmed across clients.
*   **Community domain cutover:** Point `mcp_url` from `mcp-datos-bo.andreschirinos.com` to `mcp.datos.bo` via a one-line edit in `config/portal.config.json` and `wrangler.toml`.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

All changes are partitioned between the forkable static repository (`catalogo-datamesh`) and the standalone companion Cloudflare Worker repository (`datos-bo-mcp-worker`). Work executes in six incremental phases with explicit verification gates.

### Incremental Execution Phases & Checkpoints

1.  **Phase 0 — OQ1 Staging Spike Gate (Companion Repo `datos-bo-mcp-worker`):** Deploy a minimal single-file Worker (`POST /mcp` handling `initialize`, `notifications/initialized`, `tools/list`, `tools/call` + `404` JSON on `/.well-known/oauth-*` with no `WWW-Authenticate` header) to verify whether Claude Web and ChatGPT Web connect without OAuth 2.1, and verify whether `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport`) bundles without Node polyfills under Wrangler v4. **Gate:** Record pass/fail for both web clients before building Phase 4; if either requires OAuth 2.1 DCR, keep `mcp_url` disabled for that client and defer stateful OAuth to a separate spec.
2.  **Phase 1 — Static Compiler, Unit Tests & Deploy CI (`catalogo-datamesh`):** Items 1–3. **Gate:** `pytest -p no:cacheprovider -q scripts/tests/test_build_catalog.py` and offline `--local-only` catalog build assertion pass with `0` errors.
3.  **Phase 2 — Python SDK Hardening & Local Stdio MCP (`catalogo-datamesh`):** Items 5–10. **Gate:** `ruff check --no-cache` and `pytest -p no:cacheprovider -q packages/datos-bo/tests` pass 100%.
4.  **Phase 3 — Web SPA Quick-Connect Bar, Docs Tab & Fork Guide (`catalogo-datamesh`):** Items 11–18 (with `"mcp_url"` omitted from `config/portal.config.json`). **Gate:** `npm --prefix web run test`, `npm --prefix web run build`, and `! grep -iE 'wasm|duckdb' web/dist/index.html` pass.
5.  **Phase 4 — Full Companion Worker Repo (`datos-bo-mcp-worker`, gated on Phase 0 pass):** Items 19–25. **Gate:** `npm test`, `npx tsc --noEmit`, `npx wrangler deploy --dry-run`, live deploy, and `smoke.yml` pass.
6.  **Phase 5 — Remote MCP Enablement (`catalogo-datamesh`):** Add `"mcp_url": "https://mcp-datos-bo.andreschirinos.com/mcp"` to `config/portal.config.json` (Item 4) after Phase 4 live verification succeeds.

### MCP Wire Contract, Error Mapping, and Truncation Rules

Both `DatosBoMCPServer` (Python stdio) and `datos-bo-mcp-worker` (TypeScript Streamable HTTP) enforce identical wire contracts:

*   **Shared Fail-Closed Governance Predicate (Python & TypeScript):**
    A catalog node is eligible for MCP exposure if and only if:
    `allow_external_llm_context == true AND (access_tier_hint ?? "L0") in {"L0", "L1"} AND access_rights == "PUBLIC"`
    (`null` `access_tier_hint` normalizes to `"L0"`, preserving Views, Crosswalks, Variables, and Concepts; `L2`, `L3`, `RESTRICTED`, and `NON_PUBLIC` are blocked uniformly). Bundles are visible only when every child node passes this predicate (matching `web/src/lib/searchEngine.ts:447`).
*   **Protocol Negotiation (`initialize`):**
    Negotiate `protocolVersion` in `["2025-06-18", "2025-03-26", "2024-11-05"]`, falling back to `"2025-06-18"` if the client requests an unrecognized version. Return `serverInfo: { name: "datos-bo-mcp", version: "0.3.0" }` and `capabilities: { tools: {} }`. Notifications lacking `"id"` (`notifications/initialized`, `notifications/cancelled`) emit `0` bytes on stdio `stdout` and `HTTP 202 Accepted` with empty body on HTTP.
*   **JSON-RPC vs. Tool Error Mapping:**
    *   Malformed JSON -> JSON-RPC error `-32700` (`id: null`, HTTP `400`).
    *   Invalid JSON-RPC envelope or batch array `[...]` -> JSON-RPC error `-32600` (`"Batch requests are not supported"`, HTTP `400`).
    *   Unknown method -> JSON-RPC error `-32601`.
    *   Missing/invalid tool arguments -> JSON-RPC error `-32602`.
    *   Unhandled server/upstream failure or major `schema_version` mismatch -> JSON-RPC error `-32603`.
    *   Domain/tool errors (unknown `node_key`, `PermissionError` on disallowed/restricted node, unknown `concept`, strict join rejection, SSRF or download/row cap exceeded) -> JSON-RPC `result` with `{"content": [{"type": "text", "text": "<json error object>"}], "isError": true}`.
*   **Tool Schemas (`additionalProperties: false` on all 8 tools):**
    1.  `catalog_search` (Remote + Local): `{ query?: string, entity_type?: string, bundle_slug?: string, limit?: int (1..25, default 10) }` -> `{ total, truncated, results: [{ node_key, bundle_slug, entity_type, title, summary, url }] }`.
    2.  `catalog_get_concept` (Remote + Local): `{ node_key: string (required), include_body?: boolean (default false) }` -> `{ node_key, bundle_slug, entity_type, title, summary, access_tier_hint, access_rights, distributions, coverage, observed_profile, markdown_body?, truncated }`.
    3.  `catalog_discover_variables` (Remote + Local): `{ query?: string, bundle_slug?: string, classification?: string, limit?: int (1..50, default 25) }` -> `{ total, truncated, variables: [...], shared_concepts?: [...] }`.
    4.  `catalog_joinable` (Remote + Local): `{ node_key: string (required), classification?: string, strict_only?: boolean (default true) }` -> `{ node_key, truncated, pairs: [...] }`.
    5.  `catalog_join_sql` (Remote + Local): `{ left: string (required), right: string (required), on: string (required), concept?: string, strategy?: "aggregated" | "raw" (default "aggregated"), allow_close_match?: boolean (default false) }` -> `{ left, right, on, mode, strategy, resolved_concept?, non_bijective_cardinalities, sql }`.
    6.  `catalog_get_preview` (Remote + Local): `{ node_key: string (required), limit?: int (1..50, default 20) }` -> View metrics from `view_previews.json`, local sample rows from `packs/previews-*.json`, or `{ status: "remote_deferred", node_key, l0_url, hint }` (Worker hint directs to local `datos-bo mcp`; local MCP hint directs to `catalog_load_data`). Restricted/disallowed nodes return `isError: true` with no URL.
    7.  `catalog_load_data` (Local only): `{ node_key: string (required), resource?: string, limit?: int (1..50, default 25) }` -> `{ node_key, resource, row_count, truncated, rows }`.
    8.  `catalog_join_data` (Local only): `{ left: string (required), right: string (required), on: string (required), concept?: string, how?: "inner" | "left" (default "inner"), allow_close_match?: boolean (default false), limit?: int (1..50, default 25) }` -> `{ left, right, on, resolved_concept?, row_count, truncated, sql, rows }`.
*   **Valid-JSON 16 KiB (`16384`-byte UTF-8) Truncation Algorithm:**
    Cap `markdown_body` at `4096` UTF-8 bytes before serialization. If `utf8ByteLength(JSON.stringify(payload)) > 16384`, iteratively pop trailing elements from the primary array (`results`, `variables`, `pairs`, `rows`, or `shared_concepts`) and set `"truncated": true` until `<= 16384` bytes. If a single element still exceeds `16384` bytes, return `{"truncated": true, "error": "payload_exceeds_limit"}`.

---

### Target Files to Create/Modify — Repository 1: `catalogo-datamesh`

#### 1. `.gitignore` (Modify)

*   **Type / Scope**: Repository Hygiene (Phase 1)
*   **Proposed Changes**: Ignore generated `web/public/join_graph.json` alongside `web/public/view_previews.json` and `web/public/attributions_index.json` so build artifacts stay untracked.

#### 2. `scripts/build_catalog.py` (Modify)

*   **Type / Scope**: Python Static Catalog Compiler (Phase 1)
*   **Proposed Changes**:
    *   Import `_assert_public_https_url` and `_SafePublicRedirectHandler` from `datos_bo.catalog` (removing duplicated SSRF helpers from `build_catalog.py`).
    *   Add `"schema_version": "1.0.0"` to `view_previews.json` and `attributions_index.json` outputs (preserving `allow_nan=False, sort_keys=True`).
    *   Add `precompute_join_graph(export_dir: Path, *, clock: str) -> dict` (matching existing keyword-only `*, clock: str` convention) delegating pair discovery and SQL generation to `DatosBoCatalogClient(export_dir, enforce_llm_context=True)` as the single source of truth. Emit `join_graph.json` with schema:
        *   `schema_version: "1.0.0"`, `generated_at: clock`.
        *   `classifications`: `{ [classification_node_key]: { title, concepts: [{ code, canonical_name, label, aliases }] } }` (including formatted labels such as `"Departamento de La Paz"` and accent-folded aliases).
        *   `pairs` (capped at `500` undirected pairs; Worker matches `(left, right)` or `(right, left)`): `{ source_node_key, target_node_key, classification, mode, strict_allowed, source_field, target_field, left_crosswalk_node_key, right_crosswalk_node_key, non_bijective_cardinalities, left_metric_field, right_metric_field, cte_sql, raw_sql, cte_concept_sql_template, raw_concept_sql_template }` where metric fields select the first declared numeric non-key variable or `null` (`COUNT(*)` fallback), and concept SQL templates expose a single `{{CONCEPT_CODE_SQL}}` placeholder.
    *   Add `rewrite_llms_txt(export_dir: Path, public_dir: Path, portal_config: dict) -> None`: regenerate `web/public/llms.txt` and `web/public/llms-full.txt` deterministically from `tables/bundle_summaries.ndjson` and `tables/catalog_nodes.ndjson` (filtering via the shared governance predicate), encoding every concept route with `urllib.parse.quote(node_key, safe="")` (`{catalog_url.rstrip("/")}/#/concepto/{quoted_node_key}`), listing absolute URLs for `catalog_manifest.json`, `tables/*.ndjson`, `view_previews.json`, `join_graph.json`, `attributions_index.json`, and optional `mcp_url` validated syntactically via `_is_safe_https_url(url)` (no DNS lookup so `--local-only` works offline), and deterministically updating `discovery.llms_txt.sha256` and `bytes` (and `discovery.llms_full_txt` if present) in `web/public/catalog_manifest.json`.
    *   Update `main()` to load `config/portal.config.json` and pass `portal_config` and `join_graph` into `publish_to_public(...)` (writing `web/public/join_graph.json` and running `rewrite_llms_txt`).

#### 3. `scripts/tests/test_build_catalog.py` (Create) & `.github/workflows/deploy.yml` (Modify)

*   **Type / Scope**: Compiler Unit Tests & Deploy CI Guard (Phase 1)
*   **Proposed Changes**:
    *   Add unit tests for `precompute_join_graph` (`schema_version: "1.0.0"`, governance exclusion of restricted / `allow_external_llm_context == false` nodes, `left_crosswalk_node_key`/`right_crosswalk_node_key`, `cte_sql`/`raw_sql` + concept templates) and `rewrite_llms_txt` (URL-encoded `/` in `node_key`, zero relative `.md` links, `catalog_manifest.json` `discovery.llms_txt.sha256` parity, offline `--local-only` URL validation).
    *   Update `.github/workflows/deploy.yml` verification step to assert `test -f web/dist/join_graph.json`.

#### 4. `config/portal.config.json` (Modify)

*   **Type / Scope**: Portal Configuration (Phase 5)
*   **Proposed Changes**: Omit `"mcp_url"` during Phases 1–4. After Phase 4 live Cloudflare Worker verification against Claude Web and ChatGPT Web succeeds, set `"mcp_url": "https://mcp-datos-bo.andreschirinos.com/mcp"`. No extra `mcp_config` object is added.

#### 5. `packages/datos-bo/src/datos_bo/catalog.py` (Modify)

*   **Type / Scope**: Python Catalog SDK (Phase 2)
*   **Proposed Changes**:
    *   Add `_is_safe_https_url(url)` (syntactic `https:` + host check, rejecting embedded credentials) and `_assert_public_https_url(url)` (unwrapping `ipv4_mapped`, `sixtofour`, and `teredo` embedded IPv4 addresses, explicitly rejecting NAT64 prefixes `64:ff9b::/96` and `64:ff9b:1::/48`, and rejecting private, loopback, link-local, multicast, reserved, and unspecified IPs) plus `_SafePublicRedirectHandler`.
    *   Add `enforce_llm_context: bool = False` and `max_remote_bytes: int = 52_428_800` (50 MiB) parameters to `DatosBoCatalogClient.__init__()` and `open_datos_bo_catalog()`.
    *   Apply `_assert_public_https_url` (requiring HTTPS when `enforce_llm_context=True`), `_SafePublicRedirectHandler`, and chunked `resp.read(chunk_size)` capped at `max_remote_bytes` (raising `ValueError` on overflow) to both `_download_remote_distribution()` and `_read_bytes()`. Derive `"User-Agent"` from package `__version__`.
    *   Enforce `enforce_llm_context` centrally across `nodes()`, `bundles()` (keep bundle only if all child nodes pass), `variables()` (joining `owner_node_key` against allowed nodes), `edges()`, `resolve_node()`, `get()`, `get_doc()`, `get_preview()`, `load()`, `joinable()`, `join_sql()`, `join()`, `_plan_join()`, and `_find_eligible_crosswalk()` using the shared fail-closed governance predicate (`allow_external_llm_context == true AND (access_tier_hint ?? "L0") in {"L0", "L1"} AND access_rights == "PUBLIC"`). List methods filter disallowed entries; single-target methods raise `PermissionError`.
    *   Add `view_previews()` loader reading `view_previews.json` (returning `{}` when absent) and `join_graph()` loader (optional).
    *   Bound local data memory: stream CSV rows with early stop once `limit` is reached in `load()`, push `LIMIT` into DuckDB Parquet queries in `_read_parquet_bytes()` (never unbounded `rel.fetchall()`), and add an early-exit output row cap plus a `200_000`-row per-side scan guard inside `join()`.
    *   Extend `join_sql()` with `strategy: Literal["raw", "aggregated"] = "raw"` and `concept: str | None = None`, and extend `join()` with `concept: str | None = None`. Match `concept` against `code`, `canonical_name`, formatted concept labels (e.g., `"Departamento de La Paz"` -> `"02"`), and accent-folded `aliases`, raising `ValueError` with candidate labels on miss. Emit `FULL OUTER JOIN` multi-CTE `WITH left_ctx, right_ctx` SQL when `strategy="aggregated"` (ignoring `how`), keeping `"raw"` as the default in Python for backward compatibility.

#### 6. `packages/datos-bo/src/datos_bo/__init__.py` (Modify)

*   **Type / Scope**: Python SDK Facade & Version Parity (Phase 2)
*   **Proposed Changes**: Sync `__version__ = "0.3.0"` with `pyproject.toml` (satisfying `.github/workflows/publish-datos-bo.yml` parity check), forward `strategy` and `concept` in top-level `join_sql()`, forward `concept` in `join()`, and forward `enforce_llm_context` and `max_remote_bytes` in `configure()` and `open_datos_bo_catalog()`.

#### 7. `packages/datos-bo/src/datos_bo/mcp_server.py` (Create)

*   **Type / Scope**: Python Stdlib MCP Stdio Transport (Phase 2)
*   **Proposed Changes**:
    *   Implement a stdlib newline-delimited JSON-RPC 2.0 stdio server (`DatosBoMCPServer`, `65536`-byte max `stdin` frame, synchronous single-threaded execution in v1) wrapping `DatosBoCatalogClient(source=..., enforce_llm_context=True)`.
    *   Write all diagnostics strictly to `stderr`; emit only JSON-RPC frames to `stdout`.
    *   Implement the shared MCP Wire Contract, Error Mapping, and 16 KiB Valid-JSON Truncation Rules above across all 8 tools (defaulting `catalog_join_sql` to `strategy="aggregated"` to match the Worker, returning `view_previews.json` or `packs/previews-*.json` or explicit `status: "remote_deferred"` with L0 URL and `"use catalog_load_data"` hint from `catalog_get_preview`, and never exposing arbitrary SQL execution in v1).

#### 8. `packages/datos-bo/src/datos_bo/cli.py` (Modify)

*   **Type / Scope**: Python CLI Entrypoint (Phase 2)
*   **Proposed Changes**: Register `datos-bo mcp [--source <url-or-path>]` subcommand starting `DatosBoMCPServer.serve_stdio()`, delegating default `--source None` to `resolve_default_catalog_source()` (`DATOS_BO_CATALOG_URL` -> local compiled `web/public` or `web/dist` -> `DEFAULT_CATALOG_URL`).

#### 9. `packages/datos-bo/pyproject.toml` (Modify)

*   **Type / Scope**: Python Packaging Metadata (Phase 2)
*   **Proposed Changes**: Keep runtime dependencies unchanged (zero new runtime dependencies beyond existing `odkn>=0.5.0`); bump package version to `0.3.0` alongside `__init__.py` ahead of PyPI publication.

#### 10. `packages/datos-bo/tests/test_datos_bo.py` (Modify)

*   **Type / Scope**: Python Unit & Protocol Conformance Tests (Phase 2)
*   **Proposed Changes**:
    *   Update `_FakeHttpResponse.read(self, size: int = -1)` for chunked reads and update the 9 existing `urllib.request.urlopen` mocked tests to patch the shared safe HTTP opener and DNS resolver so offline pytest passes without live DNS lookups.
    *   Verify `_assert_public_https_url` blocks `http://`, `localhost`, `127.0.0.1`, `169.254.169.254`, `10.0.0.1`, `::ffff:127.0.0.1`, `224.0.0.1`, and `64:ff9b::127.0.0.1`, and that download byte caps reject payloads exceeding `max_remote_bytes` in both `_download_remote_distribution()` and `_read_bytes()`.
    *   Verify `enforce_llm_context=True` filters/blocks disallowed nodes (`allow_external_llm_context == false`, `L2`/`L3`/`RESTRICTED`/`NON_PUBLIC`) across `nodes()`, `bundles()`, `variables()`, `search()`, `get()`, `get_preview()`, `joinable()`, `join_sql()`, `load()`, and `join()`, while preserving `access_tier_hint is None` (`"L0"`) Views and Classifications.
    *   Verify `join_sql(..., strategy="aggregated", concept="Departamento de La Paz")` resolves code `"02"` and generates valid multi-CTE SQL, and verify CSV/join row-cap guards.
    *   Run end-to-end stdio JSON-RPC conformance tests on `DatosBoMCPServer`: `initialize` negotiation, silent `notifications/initialized` (`0` bytes on `stdout`), batch rejection (`-32600`), malformed JSON (`-32700`), `tools/list` non-empty `inputSchema` (8 tools), `tools/call` standard `content` envelope, explicit `status: "remote_deferred"` with L0 URL, and valid-JSON 16 KiB payload truncation.

#### 11. `web/src/types/catalog.ts` (Modify)

*   **Type / Scope**: TypeScript Domain Types (Phase 3)
*   **Proposed Changes**: Add optional `mcp_url?: string` to `PortalConfig`, and add optional `schema_version?: string` to `ViewPreviewBundle` and `AttributionsIndex`.

#### 12. `web/src/lib/urlSafety.ts` (Modify)

*   **Type / Scope**: Frontend Security Utility (Phase 3)
*   **Proposed Changes**: Add `isSafeHttpsUrl(raw: string | null | undefined): boolean` enforcing `https:` protocol, valid hostname, and no embedded credentials (`!parsed.username && !parsed.password`).

#### 13. `web/src/lib/mcpLinks.ts` (Create)

*   **Type / Scope**: Frontend MCP Snippet & Deep-Link Generator (Phase 3)
*   **Proposed Changes**:
    *   Export `buildCursorDeepLink({ name, mcpUrl, localCommand }: { name: string; mcpUrl?: string | null; localCommand?: { command: string; args: string[] } }): string | null` and `buildVsCodeDeepLink(...)`:
        *   Precedence: if `mcpUrl` is non-empty and fails `isSafeHttpsUrl(mcpUrl)`, return `null`; if valid `https://`, emit remote mode (`Cursor`: `cursor://anysphere.cursor-deeplink/mcp/install?name=<enc>&config=<utf8Base64({"url": mcpUrl})>`; `VS Code`: `vscode:mcp/install?<encodeURIComponent(JSON.stringify({ name, type: "http", url: mcpUrl }))>`); else if `localCommand` is provided, emit local stdio mode (`Cursor`: `{"command", "args"}`; `VS Code`: `{ name, type: "stdio", command, args }`); else return `null`.
    *   Export `buildClientSnippets({ siteTitle, catalogUrl, mcpUrl })` generating deterministic config strings for Claude Web, ChatGPT Web, Gemini (Web `llms.txt` + CLI), Antigravity (JSON), Codex CLI (TOML), Claude Code (CLI command), Cursor, and VS Code, hiding remote entries when `mcpUrl` is empty, documenting `DATOS_BO_CATALOG_URL` for forks, and including the pre-PyPI fallback command (`uvx --with "git+https://github.com/Datos-Bolivia/open-knowledge-format.git#subdirectory=usecases/odkn/python" --from "git+https://github.com/Datos-Bolivia/catalogo-datamesh.git#subdirectory=packages/datos-bo" datos-bo mcp`) until `odkn>=0.5.0` and `datos-bo>=0.3.0` are live on PyPI.

#### 14. `web/src/components/AiQuickConnectBar.tsx` (Create)

*   **Type / Scope**: React UI Component (`Inicio`, Phase 3)
*   **Proposed Changes**: Render a compact one-line bar below `<TypesenseSearchBox />` containing: (1) `Copiar MCP URL` (rendered only when `isSafeHttpsUrl(catalog.config.mcp_url)` is `true`), (2) `Copiar llms.txt` (always rendered, copying `${baseCatalogUrl.replace(/\/+$/, "")}/llms.txt` with fallback to the default portal base URL matching `DocumentacionPage.tsx:126`), and (3) `Conectar con IA (Claude, ChatGPT, Cursor, Antigravity) →` linking to `/documentacion?tab=ia`. Zero WASM imports.

#### 15. `web/src/pages/HomePage.tsx` (Modify)

*   **Type / Scope**: React Landing Page (Phase 3)
*   **Proposed Changes**: Mount `<AiQuickConnectBar catalog={catalog} />` directly beneath `<TypesenseSearchBox engine={searchEngine} />` without modifying `TypesenseSearchBox.tsx`.

#### 16. `web/src/pages/DocumentacionPage.tsx` (Modify)

*   **Type / Scope**: React Documentation Page (Phase 3)
*   **Proposed Changes**:
    *   Replace local-only `useState<DocTab>("cli")` with URL-synced `useSearchParams()` (`?tab=cli|artefactos|replicar|ia`), falling back to `"cli"` with `replace: true` on unrecognized `?tab=` values.
    *   Add tab `4. Agentes IA y MCP` (`id: "ia"`): Remote MCP vs. Local `datos-bo mcp` vs. `llms.txt` comparison table, Claude Web & ChatGPT Web connector guide (hidden when `mcp_url` is unset), Gemini Web `llms.txt` copy card, https-validated Cursor/VS Code 1-click install buttons, copyable config blocks for Antigravity, Codex CLI, Claude Code, and Gemini CLI, and pre-PyPI fallback instructions.
    *   Document `join_graph.json` and `scripts/build_catalog.py`'s `llms.txt` post-processing in `ARTIFACT_TABLE`.

#### 17. `web/src/lib/__tests__/catalog.test.ts` (Modify)

*   **Type / Scope**: Frontend Vitest Suite (Phase 3)
*   **Proposed Changes**: Add tests for `isSafeHttpsUrl` (blocking `http://`, `javascript:`, `data:`, and embedded credentials `https://user:pass@host`), `buildCursorDeepLink` / `buildVsCodeDeepLink` (remote vs. local precedence and invalid-URL rejection), and `buildClientSnippets` hiding remote endpoints when `mcpUrl` is empty.

#### 18. `docs/REPLICAR.md` and `README.md` (Modify)

*   **Type / Scope**: Repository & Fork Documentation (Phase 3)
*   **Proposed Changes**: Document `join_graph.json`, absolute URLs in `llms.txt` (updating `REPLICAR.md:109` to note `build_catalog.py` post-processing), optional `mcp_url` in Step 2 of `docs/REPLICAR.md` (explicit instruction to omit `mcp_url` on static forks), local `datos-bo mcp --source <url>`, and reference to the companion `datos-bo-mcp-worker` repository.

---

### Target Files to Create/Modify — Repository 2: `datos-bo-mcp-worker` (Phase 4, Gated on Phase 0 OQ1 Pass)

#### 19. `package.json`, `tsconfig.json`, `wrangler.toml`, `.gitignore` (Create)

*   **Type / Scope**: Cloudflare Worker Project & Deployment Config (Phase 4)
*   **Proposed Changes**: Configure TypeScript strict mode, Wrangler v4 (`name = "datos-bo-mcp-worker"`, `main = "src/index.ts"`, `compatibility_date = "2026-01-01"`, `routes = [{ pattern = "mcp-datos-bo.andreschirinos.com", custom_domain = true }]`, `[vars] CATALOG_BASE_URL = "https://datos-bolivia.github.io/catalogo-datamesh"`), and standard Vitest unit test runner (mocking global `fetch`). Include `@modelcontextprotocol/sdk` only if Phase 0 confirms zero Node polyfill bloat; otherwise zero runtime dependencies.

#### 20. `src/catalogStore.ts` (Create)

*   **Type / Scope**: Edge TTL Catalog Cache & Loader (Phase 4)
*   **Proposed Changes**:
    *   Fetch `catalog_manifest.json` (validating `catalog_format_version === "1.0.0"`), NDJSON tables (`catalog_nodes.ndjson`, `catalog_variables.ndjson`, `bundle_summaries.ndjson`), and lazy per-tool artifacts (`join_graph.json`, `view_previews.json` validating `schema_version === "1.0.0"`, and `packs/*.json`) from fixed `CATALOG_BASE_URL` using 5-minute TTL caching (`fetch(url, { cf: { cacheTtl: 300 } })` plus a bounded 5-minute in-isolate Map capped at 32 entries). Log warnings on minor version skew; fail closed (`-32603`) on major version mismatch.
    *   Filter all data fail-closed with the shared governance predicate: `allow_external_llm_context === true && ["L0", "L1"].includes(access_tier_hint ?? "L0") && access_rights === "PUBLIC"` (preserving `access_tier_hint === null` nodes as `"L0"` and blocking `L2`/`L3`/`RESTRICTED`/`NON_PUBLIC`).

#### 21. `src/tools.ts` (Create)

*   **Type / Scope**: Remote Read-Only MCP Tools (6 Shared Tools, Phase 4)
*   **Proposed Changes**: Implement the 6 shared tools matching the exact `inputSchema` and output shapes in the MCP Wire Contract above: `catalog_search` (with Spanish accent folding matching `searchEngine.ts`), `catalog_get_concept` (`include_body` capped at `4096` bytes), `catalog_discover_variables`, `catalog_joinable` (lookup in `join_graph.json`), `catalog_join_sql` (undirected pair lookup in `join_graph.json`; checks `strict_allowed || allow_close_match`; resolves `concept` strictly against `classifications[on].concepts` by `code`, `canonical_name`, formatted `label`, and accent-folded `aliases`, returning `isError: true` with candidate labels on miss; substitutes SQL-escaped canonical code into `cte_concept_sql_template` or `raw_concept_sql_template` without duplicating Python SQL-builder logic), and `catalog_get_preview` (returns `view_previews.json` or `packs/previews-*.json`, or `{ status: "remote_deferred", node_key, l0_url, hint: "Use local datos-bo mcp" }`). Enforce the 16 KiB Valid-JSON Truncation Algorithm.

#### 22. `src/mcpProtocol.ts` (Create)

*   **Type / Scope**: Stateless Streamable HTTP JSON-RPC 2.0 Protocol Layer (Phase 4)
*   **Proposed Changes**: Either wrap `@modelcontextprotocol/sdk`'s `WebStandardStreamableHTTPServerTransport` (if verified in Phase 0) or implement typed stateless JSON-RPC 2.0 framing enforcing the exact MCP Wire Contract and Error Mapping above (`initialize`, `202` empty body for notifications, `-32600` for rejected batch arrays, `ping`, `tools/list`, and `tools/call`).

#### 23. `src/index.ts` (Create)

*   **Type / Scope**: Cloudflare Worker HTTP Entrypoint (Phase 4)
*   **Proposed Changes**: Route `POST /mcp` (reading request body stream incrementally with a `16384`-byte hard cap -> `413`; validating media type via `contentType.split(";")[0].trim().toLowerCase() === "application/json"` -> `415`; accepting `Accept: application/json, text/event-stream` and responding with `Content-Type: application/json`), `OPTIONS /mcp` (`204` CORS preflight with `Access-Control-Allow-Headers: Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id` and `Access-Control-Expose-Headers: MCP-Protocol-Version, Mcp-Session-Id`), `GET /mcp` (`405 Method Not Allowed`), `GET /.well-known/oauth-protected-resource` and `GET /.well-known/oauth-authorization-server` (`404` JSON `{"error": "oauth_not_configured"}` with no `WWW-Authenticate` header), and `GET /health` (manifest status). Set `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, and `Referrer-Policy: no-referrer` on all JSON responses. Emit structured JSON logs (`{ tool, status, elapsed_ms, cache_hit }`, no PII).

#### 24. `test/mcp.test.ts` (Create)

*   **Type / Scope**: Worker Unit & Protocol Conformance Tests (Phase 4)
*   **Proposed Changes**: Test all HTTP routes (`POST /mcp`, `OPTIONS`, `GET -> 405`, `/.well-known/oauth-* -> 404`, chunked/streamed `>16384` bytes -> `413`, `application/json; charset=utf-8` accepted, non-JSON -> `415`, `GET /health`), `initialize` + `notifications/initialized` (`202`), batch rejection (`400` / `-32600`), all 6 tools against fixture catalog files (including `access_tier_hint: null` Views and `"Departamento de La Paz"` concept SQL substitution), `allow_external_llm_context == false` / `RESTRICTED` / `L2` fail-closed blocking, explicit `status: "remote_deferred"` with L0 URL, and valid-JSON 16 KiB truncation.

#### 25. `.github/workflows/smoke.yml` and `README.md` (Create)

*   **Type / Scope**: SRE Verification & Operations Docs (Phase 4)
*   **Proposed Changes**: Document `npx wrangler deploy`, custom-domain setup for `mcp-datos-bo.andreschirinos.com`, and Cloudflare Free Tier 10-second WAF rate-limiting rule (`20 req/10s/IP -> HTTP 429`). Add a daily (`cron: "0 6 * * *"`) + `workflow_dispatch` GitHub Actions smoke check asserting HTTP `200` and JSON payload contracts on `GET /health` (`ok === true`), `initialize`, `tools/list` (`result.tools.length === 6`), and `catalog_search` (`result.isError === false`).

---

### Verification Plan

*   **Phase 1 — Catalog Compiler & Static Artifacts (`catalogo-datamesh`):**
    *   `PYTHONPATH=../open-knowledge-format-1/usecases/odkn/python:packages/datos-bo/src pytest -p no:cacheprovider -q scripts/tests/test_build_catalog.py` -> 100% pass.
    *   `PYTHONPATH=../open-knowledge-format-1/usecases/odkn/python:packages/datos-bo/src python3 scripts/build_catalog.py --local-only --now 2026-12-08T00:00:00Z` -> `25` bundles, `0` validation errors.
    *   `python3 -c 'import hashlib, json, pathlib, re; p = pathlib.Path("web/public"); jg = json.loads((p/"join_graph.json").read_text()); vp = json.loads((p/"view_previews.json").read_text()); ai = json.loads((p/"attributions_index.json").read_text()); mf = json.loads((p/"catalog_manifest.json").read_text()); llms = (p/"llms.txt").read_bytes(); assert jg["schema_version"] == vp["schema_version"] == ai["schema_version"] == "1.0.0"; assert not re.search(r"\]\([^h][^)]*\.md\)", llms.decode()); assert hashlib.sha256(llms).hexdigest() == mf["discovery"]["llms_txt"]["sha256"]'` -> exit code `0`.
*   **Phase 2 — Python SDK & Local MCP (`packages/datos-bo`):**
    *   `ruff check --no-cache packages/datos-bo/src packages/datos-bo/tests scripts/build_catalog.py scripts/tests/test_build_catalog.py` -> `0` errors.
    *   `PYTHONPATH=../open-knowledge-format-1/usecases/odkn/python:packages/datos-bo/src pytest -p no:cacheprovider -q packages/datos-bo/tests` -> 100% pass (SSRF/NAT64/byte-cap, `enforce_llm_context`, CTE `join_sql`, row/memory guards, and full stdio MCP conformance).
*   **Phase 3 — Web SPA (`web/`):**
    *   `npm --prefix web run test` -> 100% pass (`isSafeHttpsUrl`, https-validated Cursor/VS Code deep-links, hidden remote MCP when `mcp_url` unset).
    *   `npm --prefix web run build && ! grep -iE 'wasm|duckdb' web/dist/index.html` -> exit code `0` (`0` TypeScript/Vite errors; zero-WASM invariant intact).
*   **Phase 4 — Cloudflare Worker (`datos-bo-mcp-worker`):**
    *   `npm test` (Vitest) -> 100% pass across HTTP routes, Streamable HTTP protocol, 6 tools, governance blocking, and 16 KiB valid-JSON truncation.
    *   `npx tsc --noEmit` -> `0` errors.
    *   `npx wrangler deploy --dry-run` -> exit code `0` and bundle size under Cloudflare Worker size limit.
*   **Phase 5 — Live Pre-Enablement E2E Verification (before setting `mcp_url` in `config/portal.config.json`):**
    *   Deploy Worker to `mcp-datos-bo.andreschirinos.com` and trigger `gh workflow run smoke.yml` -> `GET /health` returns `ok: true`, `tools/list` returns `6` tools, `catalog_search` returns `isError: false`.
    *   Connect Claude Web and ChatGPT Web connectors to `https://mcp-datos-bo.andreschirinos.com/mcp` -> `initialize` + `tools/list` (`6` tools) succeed without OAuth error and `catalog_join_sql` for `"Departamento de La Paz"` returns non-empty CTE SQL (resolving OQ1).
    *   Run `datos-bo mcp` live from Antigravity/Codex/Cursor -> `tools/list` returns `8` tools and `catalog_join_data` on `ine-dpa:departamentos` × `delitos-fiscalia:dataset` for `"Departamento de La Paz"` returns matched `"02"` rows (`<= 50`) with `isError: false`.

--------------------------------------------------------------------------------

*Drafted with EGM*
