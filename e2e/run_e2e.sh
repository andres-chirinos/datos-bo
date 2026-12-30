#!/usr/bin/env bash
set -euo pipefail

E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$E2E_DIR/.." && pwd)"

TIER="all"
PROJECT="all"
VERIFY_HARNESS=0
EXTRA_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --tier)
      if [[ $# -lt 2 || "$2" == --* ]]; then
        echo "[e2e][ERROR] Missing value for $1 (expected 1|2|3|4|all)" >&2
        exit 1
      fi
      TIER="$2"
      shift 2
      ;;
    --tier=*)
      TIER="${1#*=}"
      if [[ -z "$TIER" ]]; then
        echo "[e2e][ERROR] Missing value for --tier= (expected 1|2|3|4|all)" >&2
        exit 1
      fi
      shift
      ;;
    --project)
      if [[ $# -lt 2 || "$2" == --* ]]; then
        echo "[e2e][ERROR] Missing value for $1 (expected desktop|mobile|all)" >&2
        exit 1
      fi
      PROJECT="$2"
      shift 2
      ;;
    --project=*)
      PROJECT="${1#*=}"
      if [[ -z "$PROJECT" ]]; then
        echo "[e2e][ERROR] Missing value for --project= (expected desktop|mobile|all)" >&2
        exit 1
      fi
      shift
      ;;
    --verify-harness)
      VERIFY_HARNESS=1
      shift
      ;;
    --help|-h)
      cat <<'EOF'
Usage: bash e2e/run_e2e.sh [options] [-- extra playwright args]

Options:
  --tier 1|2|3|4|all                         Select requirement tier (default: all)
  --project desktop|mobile|desktop-chromium|mobile-chromium|all
                                             Select viewport project (default: all)
  --verify-harness                           Self-verify static server, Chromium launch, and
                                             anti-tautology failure across Tiers 1-4 using an
                                             isolated /tmp stub fixture (zero web/ mutation)

Environment variables:
  E2E_BASE_URL     Target an already-running preview URL (skips local static-server.mjs)
  E2E_DIST_DIR     Static build directory to serve when E2E_BASE_URL is unset (default: ../web/dist)
  E2E_BASE_PATH    Base URL prefix for local static server: /datos-bo, /, or auto (default: auto)
EOF
      exit 0
      ;;
    --)
      shift
      EXTRA_ARGS+=("$@")
      break
      ;;
    *)
      EXTRA_ARGS+=("$1")
      shift
      ;;
  esac
done

# Ensure npm dependencies exist in e2e/
if [[ ! -d "$E2E_DIR/node_modules/@playwright/test" ]]; then
  echo "[e2e] Installing e2e dependencies..."
  npm --prefix "$E2E_DIR" install --no-audit --no-fund
fi

# Verify Chromium executable exists (already pre-installed in /opt/ms-playwright/chromium-1255)
CHROMIUM_OK="$(node -e "
  const { chromium } = require('$E2E_DIR/node_modules/@playwright/test');
  const fs = require('node:fs');
  const p = chromium.executablePath();
  process.stdout.write(fs.existsSync(p) ? 'yes' : 'no');
")"
if [[ "$CHROMIUM_OK" != "yes" ]]; then
  echo "[e2e] Playwright Chromium binary missing; installing chromium..."
  npx --prefix "$E2E_DIR" playwright install chromium
fi

SERVER_PID=""
TMP_HARNESS_DIR=""

cleanup() {
  if [[ -n "$SERVER_PID" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  if [[ -n "$TMP_HARNESS_DIR" && -d "$TMP_HARNESS_DIR" ]]; then
    rm -rf "$TMP_HARNESS_DIR"
  fi
}
trap cleanup EXIT INT TERM

if [[ "$VERIFY_HARNESS" -eq 1 ]]; then
  TMP_HARNESS_DIR="$(mktemp -d /tmp/datos-bo-e2e-harness.XXXXXX)"
  STUB_DIST="$TMP_HARNESS_DIR/dist"
  mkdir -p "$STUB_DIST/paquetes/ine-dpa"

  cat > "$STUB_DIST/index.html" <<'EOF'
<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Stub Unimplemented Fixture</title>
  <link rel="stylesheet" href="/datos-bo/stub.css">
</head>
<body>
  <main>
    <h1>Stub Unimplemented Fixture</h1>
    <p>Isolated temporary fixture used solely to verify Playwright harness and anti-tautology failure.</p>
  </main>
  <script src="/datos-bo/stub.js"></script>
</body>
</html>
EOF

  cat > "$STUB_DIST/paquetes/ine-dpa/index.html" <<'EOF'
<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>Stub Bundle Shell</title></head>
<body><main><h1>Stub Bundle Shell</h1></main></body>
</html>
EOF

  cat > "$STUB_DIST/404.html" <<'EOF'
<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>Stub 404 SPA Fallback</title></head>
<body>
  <div id="spa-fallback-marker" data-fallback="404.html">SPA Fallback Active</div>
</body>
</html>
EOF

  printf 'body { margin: 0; font-family: sans-serif; }\n' > "$STUB_DIST/stub.css"
  printf 'window.__STUB_LOADED__ = true;\n' > "$STUB_DIST/stub.js"
  printf '{"bundle_slug":"stub"}\n' > "$STUB_DIST/sample.ndjson"
  # Minimal valid 8-byte WebAssembly module header (\0asm + version 1)
  node -e "require('node:fs').writeFileSync(process.argv[1], Buffer.from([0x00,0x61,0x73,0x6d,0x01,0x00,0x00,0x00]));" "$STUB_DIST/sample.wasm"

  PORT_FILE="$TMP_HARNESS_DIR/port.txt"
  node "$E2E_DIR/helpers/static-server.mjs" \
    --dist "$STUB_DIST" \
    --base-path /datos-bo \
    --port 0 \
    --port-file "$PORT_FILE" > "$TMP_HARNESS_DIR/server.log" 2>&1 &
  SERVER_PID="$!"

  for _ in $(seq 1 50); do
    if [[ -s "$PORT_FILE" ]]; then
      break
    fi
    sleep 0.1
  done

  if [[ ! -s "$PORT_FILE" ]]; then
    echo "[e2e][ERROR] Static server failed to start in --verify-harness" >&2
    cat "$TMP_HARNESS_DIR/server.log" >&2 || true
    exit 1
  fi

  HARNESS_URL="$(tr -d '\r\n' < "$PORT_FILE")"
  echo "[e2e] Static server listening on ephemeral URL: $HARNESS_URL"

  echo "[e2e] Step 1/2: Running positive static-server & dual-viewport headless Chromium smoke check..."
  HARNESS_URL="$HARNESS_URL" E2E_DIR="$E2E_DIR" node <<'NODE_SMOKE'
const assert = require('node:assert/strict');
const { chromium } = require(`${process.env.E2E_DIR}/node_modules/@playwright/test`);

(async () => {
  const baseUrl = process.env.HARNESS_URL; // http://127.0.0.1:<port>/datos-bo/
  const origin = new URL(baseUrl).origin;

  // 1. Root / -> 302 /datos-bo/
  const rootRes = await fetch(`${origin}/`, { redirect: 'manual' });
  assert.equal(rootRes.status, 302, 'Expected / to redirect 302 to /datos-bo/');
  assert.equal(rootRes.headers.get('location'), '/datos-bo/');

  // 2. /datos-bo -> 302 /datos-bo/
  const bareRes = await fetch(`${origin}/datos-bo`, { redirect: 'manual' });
  assert.equal(bareRes.status, 302, 'Expected /datos-bo to redirect 302 to /datos-bo/');
  assert.equal(bareRes.headers.get('location'), '/datos-bo/');

  // 3. /datos-bo/ -> 200 text/html
  const homeRes = await fetch(baseUrl);
  assert.equal(homeRes.status, 200);
  assert.match(String(homeRes.headers.get('content-type')), /text\/html/i);

  // 4. Nested directory index /datos-bo/paquetes/ine-dpa -> 200 text/html (no 404 fallback header)
  const nestedRes = await fetch(`${baseUrl}paquetes/ine-dpa`);
  assert.equal(nestedRes.status, 200);
  assert.equal(nestedRes.headers.get('x-static-fallback'), null);

  // 5. Non-prerendered SPA route /datos-bo/paquetes/ine-dpa/municipios/020101 -> 404.html fallback
  const spaRes = await fetch(`${baseUrl}paquetes/ine-dpa/municipios/020101`);
  assert.equal(spaRes.status, 404);
  assert.equal(spaRes.headers.get('x-static-fallback'), '404.html');
  assert.match(String(spaRes.headers.get('content-type')), /text\/html/i);
  const spaHtml = await spaRes.text();
  assert.match(spaHtml, /spa-fallback-marker/);

  // 6. MIME & Range checks (.ndjson, .wasm, missing .js)
  const ndjsonRes = await fetch(`${baseUrl}sample.ndjson`);
  assert.equal(ndjsonRes.status, 200);
  assert.match(String(ndjsonRes.headers.get('content-type')), /application\/x-ndjson/i);

  const wasmRes = await fetch(`${baseUrl}sample.wasm`);
  assert.equal(wasmRes.status, 200);
  assert.equal(wasmRes.headers.get('content-type'), 'application/wasm');

  const rangeRes = await fetch(`${baseUrl}sample.wasm`, { headers: { Range: 'bytes=0-3' } });
  assert.equal(rangeRes.status, 206);
  assert.equal((await rangeRes.arrayBuffer()).byteLength, 4);

  const missingJsRes = await fetch(`${baseUrl}missing-chunk.js`);
  assert.equal(missingJsRes.status, 404);
  assert.equal(missingJsRes.headers.get('x-static-fallback'), null);
  assert.match(String(missingJsRes.headers.get('content-type')), /text\/plain/i);

  // 7. Dual-viewport headless Chromium launch (Desktop 1440x900 & Mobile 390x844)
  const browser = await chromium.launch({ headless: true });
  try {
    for (const vp of [
      { width: 1440, height: 900, isMobile: false },
      { width: 390, height: 844, isMobile: true },
    ]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, locale: 'es-BO' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

      const resp = await page.goto(baseUrl, { waitUntil: 'networkidle' });
      assert.equal(resp.status(), 200);
      const stubLoaded = await page.evaluate(() => Boolean(window.__STUB_LOADED__));
      assert.equal(stubLoaded, true);
      const innerWidth = await page.evaluate(() => window.innerWidth);
      assert.equal(innerWidth, vp.width);
      assert.equal(errors.length, 0, `Unexpected browser errors: ${errors.join('; ')}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  console.log('[e2e] Positive static-server & dual-viewport Chromium smoke check PASSED.');
})();
NODE_SMOKE

  echo "[e2e] Step 2/2: Running anti-tautology check across Tiers 1-4 against unimplemented stub fixture..."
  REPORT_JSON="$TMP_HARNESS_DIR/anti-tautology.json"
  set +e
  E2E_VERIFY_HARNESS=1 \
  E2E_BASE_URL="$HARNESS_URL" \
  npx --prefix "$E2E_DIR" playwright test \
    --config "$E2E_DIR/playwright.config.ts" \
    specs/tier1 specs/tier2 specs/tier3 specs/tier4 \
    --project=desktop-chromium \
    --reporter=json \
    --output="$TMP_HARNESS_DIR/test-results" > "$REPORT_JSON" 2> "$TMP_HARNESS_DIR/pw-stderr.log"
  PW_RC=$?
  set -e

  if [[ "$PW_RC" -eq 0 ]]; then
    echo "[e2e][ERROR] Anti-tautology check FAILED: Playwright exited 0 against stub fixture!" >&2
    exit 1
  fi

  REPORT_JSON="$REPORT_JSON" node <<'NODE_ANTITAUTOLOGY'
const fs = require('node:fs');
const assert = require('node:assert/strict');

const raw = fs.readFileSync(process.env.REPORT_JSON, 'utf8');
const report = JSON.parse(raw);
const stats = report.stats || {};

const passedSpecs = [];
function collectPassed(suites) {
  for (const s of suites || []) {
    for (const sp of s.specs || []) {
      for (const t of sp.tests || []) {
        for (const r of t.results || []) {
          if (r.status === 'passed') {
            passedSpecs.push(`${s.file || sp.file}: ${sp.title}`);
          }
        }
      }
    }
    collectPassed(s.suites);
  }
}
collectPassed(report.suites);

console.log(`[e2e] Anti-tautology stats: expected(passed)=${stats.expected}, unexpected(failed)=${stats.unexpected}, skipped=${stats.skipped}, flaky=${stats.flaky}`);

if (passedSpecs.length > 0 || stats.expected !== 0) {
  console.error('[e2e][ERROR] Tautological tests passed against unimplemented stub fixture:');
  for (const p of passedSpecs) console.error(`  - ${p}`);
  process.exit(1);
}
assert.equal(stats.skipped, 0, 'Zero skipped tests allowed (stats.skipped must be 0)');
assert.ok(stats.unexpected >= 182, `Expected >= 182 failing tests across Tiers 1-4, got ${stats.unexpected}`);
console.log(`[e2e] Anti-tautology check PASSED: 0/${stats.unexpected} tests passed vacuously against stub fixture.`);
NODE_ANTITAUTOLOGY

  echo "HARNESS VERIFICATION PASSED"
  exit 0
fi

# Standard test execution mode
TIER_PATHS=()
case "$TIER" in
  1|tier1)
    TIER_PATHS=("specs/tier1")
    ;;
  2|tier2)
    TIER_PATHS=("specs/tier2")
    ;;
  3|tier3)
    TIER_PATHS=("specs/tier3")
    ;;
  4|tier4)
    TIER_PATHS=("specs/tier4")
    ;;
  all)
    TIER_PATHS=("specs/tier1" "specs/tier2" "specs/tier3" "specs/tier4")
    ;;
  *)
    echo "[e2e][ERROR] Unknown --tier value: $TIER (expected 1|2|3|4|all)" >&2
    exit 1
    ;;
esac

PROJECT_ARGS=()
case "$PROJECT" in
  desktop|desktop-chromium)
    PROJECT_ARGS=("--project=desktop-chromium")
    ;;
  mobile|mobile-chromium)
    PROJECT_ARGS=("--project=mobile-chromium")
    ;;
  all)
    PROJECT_ARGS=("--project=desktop-chromium" "--project=mobile-chromium")
    ;;
  *)
    echo "[e2e][ERROR] Unknown --project value: $PROJECT (expected desktop|mobile|all)" >&2
    exit 1
    ;;
esac

IS_LIST_ONLY=0
for arg in "${EXTRA_ARGS[@]}"; do
  if [[ "$arg" == "--list" ]]; then
    IS_LIST_ONLY=1
    break
  fi
done

if [[ "$IS_LIST_ONLY" -eq 1 && -z "${E2E_BASE_URL:-}" ]]; then
  export E2E_BASE_URL="http://127.0.0.1:4173/datos-bo/"
elif [[ -z "${E2E_BASE_URL:-}" ]]; then
  DIST_DIR="${E2E_DIST_DIR:-$REPO_ROOT/web/dist}"
  BASE_PATH="${E2E_BASE_PATH:-auto}"
  if [[ ! -d "$DIST_DIR" ]]; then
    echo "[e2e][ERROR] Static build directory not found: $DIST_DIR (set E2E_BASE_URL or E2E_DIST_DIR)" >&2
    exit 1
  fi
  TMP_HARNESS_DIR="$(mktemp -d /tmp/datos-bo-e2e-run.XXXXXX)"
  PORT_FILE="$TMP_HARNESS_DIR/port.txt"
  node "$E2E_DIR/helpers/static-server.mjs" \
    --dist "$DIST_DIR" \
    --base-path "$BASE_PATH" \
    --port 0 \
    --port-file "$PORT_FILE" > "$TMP_HARNESS_DIR/server.log" 2>&1 &
  SERVER_PID="$!"

  for _ in $(seq 1 50); do
    if [[ -s "$PORT_FILE" ]]; then
      break
    fi
    sleep 0.1
  done

  if [[ ! -s "$PORT_FILE" ]]; then
    echo "[e2e][ERROR] Failed to start local static-server.mjs for $DIST_DIR" >&2
    cat "$TMP_HARNESS_DIR/server.log" >&2 || true
    exit 1
  fi

  export E2E_BASE_URL="$(tr -d '\r\n' < "$PORT_FILE")"
  echo "[e2e] Serving $DIST_DIR at $E2E_BASE_URL"
fi

npx --prefix "$E2E_DIR" playwright test \
  --config "$E2E_DIR/playwright.config.ts" \
  "${TIER_PATHS[@]}" \
  "${PROJECT_ARGS[@]}" \
  "${EXTRA_ARGS[@]}"
