# Datos Bolivia (`datos-bo`) — Requirement-Driven Opaque-Box Playwright E2E Suite

This directory contains the 100% opaque-box, requirement-driven Playwright End-to-End (E2E) test suite covering all 9 approved blocks of **Datos Bolivia (`datos-bo`)** across 4 testing tiers (`182` unique tests / `364` dual-viewport executions).

## Design Guarantees
- **Opaque-Box Isolation**: Zero imports from `web/src/**`, `scripts/**`, or `packages/**`; zero invented `data-testid` coupling. Assertions verify public HTTP endpoints, static HTML SEO/JSON-LD shells, semantic HTML5/ARIA roles, Modern Web Guidance attributes (`<dialog closedby="any">`, `[popover]`, `[hidden="until-found"]`), computed CSS properties, and public JSON/NDJSON contracts.
- **Zero Port Collisions**: `helpers/static-server.mjs` binds to `127.0.0.1` on an OS-assigned ephemeral free port (`port 0`), faithfully emulating GitHub Pages `/datos-bo/` base-path routing and `404.html` SPA fallback.
- **Dual Chromium Viewports**:
  - `desktop-chromium`: `1440×900` (`locale: es-BO`)
  - `mobile-chromium`: `390×844` (`isMobile: true`, `hasTouch: true`, `locale: es-BO`)
- **Anti-Tautology Guarantee**: Zero `test.skip`, zero `expect(true).toBe(true)`, and zero conditional silent skips. `bash e2e/run_e2e.sh --verify-harness` proves that `0/182` tests pass vacuously against an unimplemented stub page.

## Usage

```bash
# Run sequential tiers (Desktop 1440x900 + Mobile 390x844)
bash e2e/run_e2e.sh --tier 1
bash e2e/run_e2e.sh --tier 2
bash e2e/run_e2e.sh --tier 3
bash e2e/run_e2e.sh --tier 4

# Run full suite across all 4 tiers and both viewports
bash e2e/run_e2e.sh

# Filter by viewport project
bash e2e/run_e2e.sh --tier 1 --project desktop
bash e2e/run_e2e.sh --tier 1 --project mobile

# Point at an already-running preview server
E2E_BASE_URL="http://127.0.0.1:4173/datos-bo/" bash e2e/run_e2e.sh

# Self-verify harness & anti-tautology failure (uses isolated /tmp fixture, 0 web/ touches)
bash e2e/run_e2e.sh --verify-harness
```
