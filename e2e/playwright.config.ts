import { defineConfig } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const isVerifyHarness = process.env.E2E_VERIFY_HARNESS === '1';

function detectBasePath(distDir: string, rawBasePath?: string): string {
  if (rawBasePath && rawBasePath !== 'auto') {
    if (rawBasePath === '/') return '/';
    return `/${rawBasePath.replace(/^\/+|\/+$/g, '')}`;
  }
  const indexHtml = path.join(distDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    try {
      const content = fs.readFileSync(indexHtml, 'utf8');
      if (/["']\/datos-bo\//.test(content)) {
        return '/datos-bo';
      }
      return '/';
    } catch {
      return '/datos-bo';
    }
  }
  return '/datos-bo';
}

function allocateEphemeralPort(): number {
  if (process.env.__E2E_INTERNAL_PORT) {
    return Number(process.env.__E2E_INTERNAL_PORT);
  }
  const out = execFileSync(
    process.execPath,
    [
      '-e',
      "const net=require('node:net');const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const a=s.address();process.stdout.write(String(a.port));s.close();});",
    ],
    { encoding: 'utf8' }
  ).trim();
  process.env.__E2E_INTERNAL_PORT = out;
  return Number(out);
}

const explicitBaseUrl = process.env.E2E_BASE_URL?.trim();
const distDir = path.resolve(process.env.E2E_DIST_DIR || path.resolve(__dirname, '../web/dist'));
const resolvedBasePath = detectBasePath(distDir, process.env.E2E_BASE_PATH);

let computedBaseUrl = explicitBaseUrl;
let webServerConfig:
  | {
      command: string;
      url: string;
      reuseExistingServer: boolean;
      timeout: number;
    }
  | undefined;

if (!computedBaseUrl) {
  const ephemeralPort = allocateEphemeralPort();
  const trailingBase = resolvedBasePath === '/' ? '/' : `${resolvedBasePath}/`;
  computedBaseUrl = `http://127.0.0.1:${ephemeralPort}${trailingBase}`;
  const staticServerPath = path.resolve(__dirname, 'helpers/static-server.mjs');
  webServerConfig = {
    command: `${JSON.stringify(process.execPath)} ${JSON.stringify(staticServerPath)} --dist ${JSON.stringify(distDir)} --base-path ${JSON.stringify(resolvedBasePath)} --port ${ephemeralPort}`,
    url: computedBaseUrl,
    reuseExistingServer: false,
    timeout: 20_000,
  };
} else if (!computedBaseUrl.endsWith('/')) {
  computedBaseUrl = `${computedBaseUrl}/`;
}

process.env.E2E_BASE_URL = computedBaseUrl;

export default defineConfig({
  testDir: './specs',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: isVerifyHarness ? 0 : process.env.CI ? 1 : 0,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 4,
  timeout: Number(process.env.E2E_TEST_TIMEOUT_MS || (isVerifyHarness ? 5_000 : 35_000)),
  expect: {
    timeout: Number(process.env.E2E_EXPECT_TIMEOUT_MS || (isVerifyHarness ? 900 : 8_000)),
  },
  reporter: process.env.E2E_REPORTER
    ? [[process.env.E2E_REPORTER]]
    : [['list']],
  use: {
    baseURL: computedBaseUrl,
    locale: 'es-BO',
    timezoneId: 'America/La_Paz',
    trace: isVerifyHarness ? 'off' : 'retain-on-failure',
    screenshot: isVerifyHarness ? 'off' : 'only-on-failure',
    video: 'off',
  },
  webServer: webServerConfig,
  projects: [
    {
      name: 'desktop-chromium',
      use: {
        browserName: 'chromium',
        viewport: { width: 1440, height: 900 },
        isMobile: false,
        hasTouch: false,
        deviceScaleFactor: 1,
      },
    },
    {
      name: 'mobile-chromium',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
      },
    },
  ],
});
