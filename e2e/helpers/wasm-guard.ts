import { expect, type Page, type Request, type Response } from '@playwright/test';

export interface WasmAndNetworkGuardOptions {
  /**
   * Allow initial document 404 status ONLY when testing static-server `404.html` SPA fallback
   * on un-prerendered dynamic routes (e.g. 339+ municipalities `/paquetes/ine-dpa/municipios/020101`
   * or cold flat `/concepto/...` redirects).
   */
  allowInitialDocument404Fallback?: boolean;
  /** Allow external map tiles ONLY when `/laboratorio` Leaflet map is explicitly tested. */
  allowExternalMapTiles?: boolean;
  /** Ignore intentionally aborted third-party requests during offline isolation tests. */
  ignoreAbortedThirdParty?: boolean;
}

export interface RecordedWasmHit {
  url: string;
  contentType: string;
  resourceType: string;
  phase: 'request' | 'response';
}

export interface GuardSnapshot {
  totalRequests: number;
  documentResponses: number;
  wasmHits: RecordedWasmHit[];
  analyticalChunkHits: string[];
  externalFontHits: string[];
  externalCdnHits: string[];
  externalTileHits: string[];
  failedSubresources: Array<{ url: string; status: number; resourceType: string }>;
  consoleErrors: string[];
  pageErrors: string[];
  localWoff2Loaded: string[];
}

const WASM_URL_RE = /\.wasm(?:$|\?)|duckdb[-_].*(?:\.wasm|worker)/i;
const ANALYTICAL_CHUNK_RE = /\.wasm(?:$|\?)|duckdb|vega(?:-lite|-embed)?|leaflet/i;
const EXTERNAL_FONT_RE = /fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit\.net/i;
const EXTERNAL_CDN_RE =
  /fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit\.net|unpkg\.com|cdn\.jsdelivr\.net/i;
const EXTERNAL_TILE_RE =
  /tile\.openstreetmap\.org|api\.mapbox\.com|basemaps\.cartocdn\.com/i;

export class WasmAndNetworkGuard {
  private totalRequests = 0;
  private documentResponses = 0;
  private wasmHits: RecordedWasmHit[] = [];
  private analyticalChunkHits: string[] = [];
  private externalFontHits: string[] = [];
  private externalCdnHits: string[] = [];
  private externalTileHits: string[] = [];
  private failedSubresources: Array<{ url: string; status: number; resourceType: string }> = [];
  private consoleErrors: string[] = [];
  private pageErrors: string[] = [];
  private localWoff2Loaded: string[] = [];
  private readonly page: Page;
  private options: WasmAndNetworkGuardOptions;

  private constructor(page: Page, options: WasmAndNetworkGuardOptions = {}) {
    this.page = page;
    this.options = { ...options };
    this.bindListeners();
  }

  static attach(page: Page, options?: WasmAndNetworkGuardOptions): WasmAndNetworkGuard {
    return new WasmAndNetworkGuard(page, options);
  }

  setAllowInitialDocument404Fallback(allow: boolean): void {
    this.options.allowInitialDocument404Fallback = allow;
  }

  resetForLaboratorioTransition(): void {
    this.wasmHits = [];
    this.analyticalChunkHits = [];
    this.options.allowExternalMapTiles = true;
  }

  private bindListeners(): void {
    this.page.on('request', (req: Request) => {
      this.totalRequests += 1;
      const url = req.url();
      const resourceType = req.resourceType();

      if (WASM_URL_RE.test(url)) {
        this.wasmHits.push({
          url,
          contentType: '',
          resourceType,
          phase: 'request',
        });
      }
      if (ANALYTICAL_CHUNK_RE.test(url)) {
        this.analyticalChunkHits.push(url);
      }
      if (EXTERNAL_FONT_RE.test(url)) {
        this.externalFontHits.push(url);
      }
      if (EXTERNAL_CDN_RE.test(url)) {
        this.externalCdnHits.push(url);
      }
      if (EXTERNAL_TILE_RE.test(url)) {
        this.externalTileHits.push(url);
      }
    });

    this.page.on('response', (res: Response) => {
      const req = res.request();
      const url = res.url();
      const status = res.status();
      const resourceType = req.resourceType();
      const headers = res.headers();
      const contentType = headers['content-type'] || '';

      if (resourceType === 'document') {
        this.documentResponses += 1;
      }

      if (contentType.toLowerCase().includes('application/wasm') || WASM_URL_RE.test(url)) {
        const alreadyRecorded = this.wasmHits.some((h) => h.url === url && h.phase === 'response');
        if (!alreadyRecorded) {
          this.wasmHits.push({
            url,
            contentType,
            resourceType,
            phase: 'response',
          });
        }
      }

      if (
        status === 200 &&
        (/\.woff2(?:$|\?)/i.test(url) || contentType.toLowerCase().includes('font/woff2'))
      ) {
        if (!this.localWoff2Loaded.includes(url)) {
          this.localWoff2Loaded.push(url);
        }
      }

      if (status >= 400) {
        const isSpa404Fallback =
          resourceType === 'document' &&
          status === 404 &&
          this.options.allowInitialDocument404Fallback &&
          headers['x-static-fallback'] === '404.html';

        if (!isSpa404Fallback) {
          this.failedSubresources.push({
            url,
            status,
            resourceType,
          });
        }
      }
    });

    this.page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (
          this.options.allowInitialDocument404Fallback &&
          /Failed to load resource: the server responded with a status of 404/i.test(text) &&
          this.failedSubresources.length === 0
        ) {
          return;
        }
        if (
          this.options.ignoreAbortedThirdParty &&
          /ERR_FAILED|ERR_BLOCKED_BY_CLIENT/i.test(text)
        ) {
          return;
        }
        this.consoleErrors.push(text);
      }
    });

    this.page.on('pageerror', (err) => {
      this.pageErrors.push(err?.stack || err?.message || String(err));
    });
  }

  snapshot(): GuardSnapshot {
    return {
      totalRequests: this.totalRequests,
      documentResponses: this.documentResponses,
      wasmHits: [...this.wasmHits],
      analyticalChunkHits: [...this.analyticalChunkHits],
      externalFontHits: [...this.externalFontHits],
      externalCdnHits: [...this.externalCdnHits],
      externalTileHits: [...this.externalTileHits],
      failedSubresources: [...this.failedSubresources],
      consoleErrors: [...this.consoleErrors],
      pageErrors: [...this.pageErrors],
      localWoff2Loaded: [...this.localWoff2Loaded],
    };
  }

  assertCleanEditorialSurface(label: string): void {
    const snap = this.snapshot();
    expect(
      snap.totalRequests,
      `[${label}] WasmAndNetworkGuard must be attached BEFORE page.goto()`
    ).toBeGreaterThan(0);
    expect(
      snap.documentResponses,
      `[${label}] Expected at least 1 document HTTP response`
    ).toBeGreaterThanOrEqual(1);
    expect(
      snap.wasmHits,
      `[${label}] Expected strict 0 KB WASM outside /laboratorio`
    ).toEqual([]);
    expect(
      snap.externalFontHits,
      `[${label}] Expected 0 external Google Fonts / Typekit CDN requests`
    ).toEqual([]);
    if (!this.options.allowExternalMapTiles) {
      expect(
        snap.externalTileHits,
        `[${label}] Expected 0 external map tile requests outside /laboratorio`
      ).toEqual([]);
    }
    expect(
      snap.failedSubresources,
      `[${label}] Expected 0 failed HTTP >= 400 responses`
    ).toEqual([]);
    expect(
      snap.pageErrors,
      `[${label}] Expected 0 uncaught pageerror exceptions`
    ).toEqual([]);
    expect(
      snap.consoleErrors,
      `[${label}] Expected 0 console.error messages`
    ).toEqual([]);
  }

  async assertLaboratorioWorkbenchLoaded(label = 'laboratorio'): Promise<void> {
    const snap = this.snapshot();
    expect(
      snap.pageErrors,
      `[${label}] Expected 0 uncaught pageerror exceptions in /laboratorio`
    ).toEqual([]);
    expect(
      snap.failedSubresources,
      `[${label}] Expected 0 failed subresources in /laboratorio`
    ).toEqual([]);

    const editorOrControls = this.page.locator(
      'textarea, [contenteditable="true"], .cm-content, [role="textbox"], button:has-text("Ejecutar"), button:has-text("Consultar")'
    );
    await expect(
      editorOrControls.first(),
      `[${label}] Expected SQL workbench editor/controls on /laboratorio`
    ).toBeVisible();

    const loadedLazyAnalyticalAssets =
      snap.wasmHits.length > 0 || snap.analyticalChunkHits.length > 0;
    const hasSqlUiText = await this.page
      .locator('main')
      .innerText()
      .then((t) => /SQL|SELECT|DuckDB|Laboratorio|Consulta/i.test(t));

    expect(
      loadedLazyAnalyticalAssets || hasSqlUiText,
      `[${label}] Expected /laboratorio to lazy-load analytical SQL workbench`
    ).toBe(true);
  }
}
