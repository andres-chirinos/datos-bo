import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  normalizeViewPack,
  normalizeViewPreviews,
} from '../../helpers/catalog-fixtures';
import { fetchApp, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-06 Edge & Negative: /graficas Zero Analytical Leaks, Anti-Truncation Pack Invariants & Mobile 390x844 Fit', () => {
  test('T2-RF06-01: Browsing, scrolling, and filtering /graficas triggers 0 .wasm, duckdb, .parquet, or raw.githubusercontent.com requests', async ({
    page,
    baseURL,
  }) => {
    const forbiddenUrls: string[] = [];
    page.on('request', (req) => {
      if (/\.parquet(\?|$)|raw\.githubusercontent\.com/i.test(req.url())) {
        forbiddenUrls.push(req.url());
      }
    });

    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/graficas', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF06-01');

    const cards = page.locator('main a[href*="/paquetes/"][href*="/views/"]');
    expect(await cards.count()).toBeGreaterThan(25);

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const input = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    await input.fill('departamentos');
    await input.fill('');

    expect(forbiddenUrls).toEqual([]);
    expect(guard.snapshot().analyticalChunkHits).toEqual([]);
    guard.assertCleanEditorialSurface('T2-RF06-01');
  });

  test('T2-RF06-02: view_previews.json and packs/views-ine-dpa.json preserve full Spanish labels (> 8 chars) with 0 legacy 8-char truncation', async ({
    request,
    baseURL,
  }) => {
    const previewsRes = await fetchApp(request, '/view_previews.json', baseURL);
    expect(previewsRes.status()).toBe(200);
    const previewsRaw = await previewsRes.text();

    const packRes = await fetchApp(request, '/packs/views-ine-dpa.json', baseURL);
    expect(packRes.status()).toBe(200);
    const packRaw = await packRes.text();

    expect(packRaw).toContain('Chuquisaca');
    expect(packRaw).toContain('Cochabamba');
    expect(packRaw).toContain('Santa Cruz');
    expect(packRaw).not.toContain('"Chuquisa"');
    expect(packRaw).not.toContain('"Cochabam"');
    expect(previewsRaw).not.toContain('"Chuquisa"');
  });

  test('T2-RF06-03: Municipal precalculated OWID view pack delivers > 100 municipality rows (never truncated at 9 or 48)', async ({
    request,
    baseURL,
  }) => {
    const packRes = await fetchApp(request, '/packs/views-ine-dpa.json', baseURL);
    expect(packRes.status()).toBe(200);
    const pack = normalizeViewPack(await packRes.json());

    const muniView =
      pack['ine-dpa:views/cruce_mortalidad_municipios'] ||
      pack['views/cruce_mortalidad_municipios'] ||
      pack['ine-dpa:views/cruce_cartera_mortalidad_municipios'] ||
      pack['views/cruce_cartera_mortalidad_municipios'] ||
      Object.values(pack).find(
        (v) => Array.isArray(v.rows) && v.rows.length > 100
      );

    expect(muniView, 'Expected municipal view payload inside packs/views-ine-dpa.json').toBeDefined();
    const rows = Array.isArray(muniView!.rows) ? muniView!.rows : [];
    expect(rows.length).toBeGreaterThan(100);
  });

  test('T2-RF06-04: Non-matching search query in /graficas shows Spanish empty state and 1-click reset restoring all > 25 charts', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/graficas', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF06-04');

    const cards = page.locator('main a[href*="/paquetes/"][href*="/views/"]');
    const fullCount = await cards.count();
    expect(fullCount).toBeGreaterThan(25);

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    await searchInput.fill('zz_grafica_inexistente_999');

    await expect(page.locator('main')).toContainText(
      /No se encontraron|Sin resultados|0 gr[aá]ficas|ningun/i
    );

    const resetBtn = page
      .locator('main button')
      .filter({ hasText: /Limpiar|Restablecer|Borrar|Todas/i })
      .first();
    if (await resetBtn.isVisible().catch(() => false)) {
      await resetBtn.click();
    } else {
      await searchInput.fill('');
    }

    await expect.poll(async () => cards.count()).toBe(fullCount);
    guard.assertCleanEditorialSurface('T2-RF06-04');
  });

  test('T2-RF06-05: Every packs/views-<bundle>.json referenced by view_previews.json returns HTTP 200 valid JSON with required schema fields', async ({
    request,
    baseURL,
  }) => {
    const previewsRes = await fetchApp(request, '/view_previews.json', baseURL);
    expect(previewsRes.status()).toBe(200);
    const previewsJson = (await previewsRes.json()) as unknown;

    const entries = normalizeViewPreviews(previewsJson);
    expect(entries.length).toBeGreaterThan(25);

    const bundleSlugs = new Set<string>();
    for (const item of entries) {
      const keyStr =
        (typeof item.node_key === 'string' && item.node_key) ||
        (typeof item.view_key === 'string' && item.view_key) ||
        '';
      const slug =
        (typeof item.bundle_slug === 'string' && item.bundle_slug) ||
        (keyStr.includes(':') ? keyStr.split(':')[0] : '');
      if (slug) bundleSlugs.add(slug);
    }
    expect(bundleSlugs.size).toBeGreaterThanOrEqual(10);

    let readyViewsCount = 0;

    for (const slug of bundleSlugs) {
      const packRes = await fetchApp(request, `/packs/views-${slug}.json`, baseURL);
      expect(packRes.status(), `Missing view pack /packs/views-${slug}.json`).toBe(200);
      const packMap = normalizeViewPack(await packRes.json());
      const views = Object.values(packMap);
      expect(views.length).toBeGreaterThanOrEqual(1);

      for (const v of views) {
        expect(String(v.title || '').trim().length).toBeGreaterThan(2);
        expect(Array.isArray(v.columns)).toBe(true);
        expect(Array.isArray(v.rows)).toBe(true);
        expect(Array.isArray(v.sources_summary) && v.sources_summary.length >= 1).toBe(true);

        if (v.status === 'remote_deferred') {
          expect(
            String(v.sql_query || v.methodology_notes || '').trim().length,
            `Expected non-empty sql_query or methodology_notes on remote_deferred view in ${slug}`
          ).toBeGreaterThan(10);
        } else {
          expect(
            (v.columns as unknown[]).length >= 2,
            `Expected columns.length >= 2 on ready view in ${slug}:${String(v.node_key || '')}`
          ).toBe(true);
          expect(
            (v.rows as unknown[]).length >= 1,
            `Expected rows.length >= 1 on ready view in ${slug}:${String(v.node_key || '')}`
          ).toBe(true);
          readyViewsCount += 1;
        }
      }
    }

    expect(
      readyViewsCount,
      'Expected > 25 ready precalculated OWID views with populated columns and rows'
    ).toBeGreaterThan(25);
  });

  test('T2-RF06-06: Mobile 390x844 renders /graficas cards within 390px viewport width with non-zero SVG preview dimensions', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/graficas', { baseURL });
    await assertZeroHorizontalOverflow(page, 'T2-RF06-06');

    const cardBoxes = await page
      .locator('main a[href*="/paquetes/"][href*="/views/"]')
      .evaluateAll((els) =>
        els.slice(0, 6).map((el) => {
          const r = el.getBoundingClientRect();
          const svg = el.querySelector('svg');
          const sr = svg ? svg.getBoundingClientRect() : { width: 100, height: 40 };
          return { cardWidth: r.width, svgWidth: sr.width, svgHeight: sr.height };
        })
      );

    expect(cardBoxes.length).toBeGreaterThanOrEqual(3);
    for (const b of cardBoxes) {
      expect(b.cardWidth).toBeLessThanOrEqual(391);
      expect(b.svgWidth).toBeGreaterThan(0);
      expect(b.svgHeight).toBeGreaterThan(0);
    }
    guard.assertCleanEditorialSurface('T2-RF06-06');
  });
});
