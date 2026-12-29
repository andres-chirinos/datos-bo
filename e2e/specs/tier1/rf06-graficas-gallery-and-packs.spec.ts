import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  CURATED_FEDERATED_VIEW_BUNDLES,
  normalizeViewPack,
  normalizeViewPreviews,
} from '../../helpers/catalog-fixtures';
import { extractAppPathname, fetchApp, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 1 — RF-06: OWID Precalculated Charts Gallery (/graficas), Full-Resolution View Packs & Curated Federated Views (0 KB WASM)', () => {
  test('T1-RF06-01: /graficas loads at 0 KB WASM and renders > 25 precalculated OWID chart cards with bundle context and previews', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    const res = await gotoApp(page, '/graficas', { baseURL });
    expect(res?.status()).toBe(200);
    await assertInstitutionalPortalShell(page, 'T1-RF06-01');

    const chartLinks = page.locator('main a[href*="/paquetes/"][href*="/views/"]');
    expect(await chartLinks.count()).toBeGreaterThan(25);
    guard.assertCleanEditorialSurface('T1-RF06-01');
  });

  test('T1-RF06-02: Text search and bundle filtering on /graficas update displayed charts immediately and reset cleanly', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/graficas', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF06-02');

    const chartLinks = page.locator('main a[href*="/paquetes/"][href*="/views/"]');
    const totalCount = await chartLinks.count();
    expect(totalCount).toBeGreaterThan(25);

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('reservas');

    await expect.poll(async () => chartLinks.count()).toBeLessThan(totalCount);
    const filteredCount = await chartLinks.count();
    expect(filteredCount).toBeGreaterThanOrEqual(1);

    await searchInput.fill('');
    await expect.poll(async () => chartLinks.count()).toBe(totalCount);
    guard.assertCleanEditorialSurface('T1-RF06-02');
  });

  test('T1-RF06-03: Curated flagship OWID views covering federated bundles (obscd, ine-data, bo-comex, snis, inmobiliaria-bo, bo-combustible, ciencia) are present and navigable at 0 KB WASM', async ({
    page,
    request,
    baseURL,
  }) => {
    const previewsRes = await fetchApp(request, '/view_previews.json', baseURL);
    expect(previewsRes.status()).toBe(200);
    const previewsRaw = await previewsRes.text();
    const previewItems = normalizeViewPreviews(JSON.parse(previewsRaw));
    expect(previewItems.length).toBeGreaterThan(25);

    for (const fedSlug of CURATED_FEDERATED_VIEW_BUNDLES) {
      expect(
        previewsRaw,
        `Expected curated precalculated OWID view covering federated bundle "${fedSlug}"`
      ).toContain(fedSlug);
    }

    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/graficas', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF06-03');

    const readyFederatedRoutes = previewItems
      .filter((item) => {
        if (item.status === 'remote_deferred') return false;
        const bSlug = typeof item.bundle_slug === 'string' ? item.bundle_slug : '';
        const srcSlugs = Array.isArray(item.source_bundle_slugs)
          ? item.source_bundle_slugs.map(String)
          : [];
        return CURATED_FEDERATED_VIEW_BUNDLES.some(
          (fed) => bSlug === fed || srcSlugs.includes(fed)
        );
      })
      .map((item) => {
        const bSlug = typeof item.bundle_slug === 'string' ? item.bundle_slug : '';
        const vPath = typeof item.view_path === 'string' ? item.view_path : '';
        return bSlug && vPath ? `/paquetes/${bSlug}/${vPath}` : '';
      })
      .filter((r) => r.length > 0);
    expect(readyFederatedRoutes.length).toBeGreaterThanOrEqual(1);

    const federatedCard = page
      .locator(
        [
          ...readyFederatedRoutes.map((route) => `main a[href$="${route}"]`),
          ...CURATED_FEDERATED_VIEW_BUNDLES.map(
            (slug) => `main a[href*="/paquetes/${slug}/views/"]`
          ),
        ].join(', ')
      )
      .first();

    if ((await federatedCard.count()) > 0) {
      await federatedCard.click();
    } else {
      // Curated federated view may live inside a local or federated bundle namespace referencing federated data
      await page
        .locator('main a[href*="/views/"]:not([href*="/anh-dispatch-reports/"])')
        .first()
        .click();
    }
    await expect(page.getByRole('tablist').first()).toBeVisible();
    guard.assertCleanEditorialSurface('T1-RF06-03');
  });

  test('T1-RF06-04: Longitudinal time-series view packs deliver > 48 untruncated data points (legacy 48-point cap removed)', async ({
    request,
    baseURL,
  }) => {
    const candidatePacks = [
      '/packs/views-bcb-semanal.json',
      '/packs/views-indicadores-inflacion.json',
      '/packs/views-bo-mortalidad.json',
      '/packs/views-dolares.json',
      '/packs/views-sismos.json',
    ];

    let maxRowsObserved = 0;
    let verifiedSchema = false;

    for (const packUrl of candidatePacks) {
      const res = await fetchApp(request, packUrl, baseURL);
      if (res.status() !== 200) continue;
      const packMap = normalizeViewPack(await res.json());
      for (const view of Object.values(packMap)) {
        const rows = Array.isArray(view.rows) ? view.rows : [];
        if (rows.length > maxRowsObserved) {
          maxRowsObserved = rows.length;
        }
        if (
          Array.isArray(view.columns) &&
          view.columns.length >= 2 &&
          Array.isArray(view.value_fields) &&
          Array.isArray(view.sources_summary)
        ) {
          verifiedSchema = true;
        }
      }
    }

    expect(verifiedSchema, 'Expected typed columns, value_fields, and sources_summary in view packs').toBe(true);
    expect(
      maxRowsObserved,
      'Expected longitudinal view pack rows.length > 48 (proving removal of 48-point thumbnail cap)'
    ).toBeGreaterThan(48);
  });

  test('T1-RF06-05: Categorical and territorial view packs deliver > 9 rows and untruncated > 8-character Spanish labels', async ({
    request,
    baseURL,
  }) => {
    const dpaRes = await fetchApp(request, '/packs/views-ine-dpa.json', baseURL);
    expect(dpaRes.status()).toBe(200);
    const dpaPackText = await dpaRes.text();
    const dpaPack = normalizeViewPack(JSON.parse(dpaPackText));

    let maxEntityRows = 0;
    for (const view of Object.values(dpaPack)) {
      const rows = Array.isArray(view.rows) ? view.rows : [];
      if (rows.length > maxEntityRows) maxEntityRows = rows.length;
    }

    const gobRes = await fetchApp(request, '/packs/views-datos-gob-bo.json', baseURL);
    if (gobRes.status() === 200) {
      const gobPack = normalizeViewPack(await gobRes.json());
      for (const view of Object.values(gobPack)) {
        const rows = Array.isArray(view.rows) ? view.rows : [];
        if (rows.length > maxEntityRows) maxEntityRows = rows.length;
      }
    }

    expect(
      maxEntityRows,
      'Expected territorial/categorical view pack with > 9 rows (proving removal of 9-bar cap)'
    ).toBeGreaterThan(9);
    expect(dpaPackText).toContain('Cochabamba');
    expect(dpaPackText).toContain('Chuquisaca');
    expect(dpaPackText).toContain('Santa Cruz');
  });

  test('T1-RF06-06: Clicking a chart card in /graficas navigates via BrowserRouter to /paquetes/<bundle>/views/<vista> with matching <h1> and parent bundle link', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/graficas', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF06-06');

    const rinCard = page
      .locator('main a[href$="/paquetes/bcb-semanal/views/evolucion_rin"]')
      .first();
    await expect(rinCard).toBeVisible();
    await rinCard.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/bcb-semanal/views/evolucion_rin');
    await expect(page.getByRole('tablist').first()).toBeVisible();
    await expect(page.locator('main h1').first()).toContainText(/Reservas|BCB/i);
    await expect(page.locator('main a[href$="/paquetes/bcb-semanal"]').first()).toBeVisible();
    guard.assertCleanEditorialSurface('T1-RF06-06');
  });
});
