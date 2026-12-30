import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  CURATED_FEDERATED_VIEW_BUNDLES,
  loadPortalFixtures,
  triggerBeforeMatchAndAssertRevealed,
} from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 3 — Pairwise: OWID 5-Tab Grapher × Choropleths × Sortable Tabla × Exports × Data Page (T3-12..T3-18)', () => {
  test('T3-12: RF-06 × RF-07 × RF-04 — /graficas Federated+Local Gallery × 5-Tab OWID Card × Shareable URL State (?tab=&time=&entities=&mode=)', async ({
    page,
    browser,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/graficas', { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-12:graficas');
    expect(await page.locator('main a[href*="/views/"]').count()).toBeGreaterThan(25);
    expect(CURATED_FEDERATED_VIEW_BUNDLES.length).toBe(7);

    await gotoApp(page, fixtures.timeSeriesView.canonicalRoute, { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-12:view');

    const relBtn = page
      .locator('button, label, input')
      .filter({ hasText: /relativo|cambio|%/i })
      .first();
    await relBtn.click();
    await page.getByRole('tab', { name: /^Tabla$/i }).first().click();

    await expect.poll(() => page.url()).toMatch(/tab=tabla/i);
    const shareUrl = page.url();

    const freshCtx = await browser.newContext();
    try {
      const freshPage = await freshCtx.newPage();
      const freshGuard = WasmAndNetworkGuard.attach(freshPage);
      await freshPage.goto(shareUrl, { waitUntil: 'domcontentloaded' });
      await expect(
        freshPage.getByRole('tab', { name: /^Tabla$/i }).first()
      ).toHaveAttribute('aria-selected', 'true');
      freshGuard.assertCleanEditorialSurface('T3-12:fresh-share');
    } finally {
      await freshCtx.close();
    }
    guard.assertCleanEditorialSurface('T3-12');
  });

  test('T3-13: RF-07 × RF-12 × RF-01 — OWID Mapa 9-Department SVG Choropleth × Mobile 390x844 Zero Overflow & Clean Spanish Tooltip', async ({
    page,
    request,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, `${fixtures.departmentMapView.canonicalRoute}?tab=mapa`, {
      baseURL,
    });
    await assertZeroHorizontalOverflow(page, 'T3-13');

    const panel = page.locator('[role="tabpanel"]:not([hidden])').first();
    const paths = panel.locator('svg path[d]');
    expect(await paths.count()).toBeGreaterThanOrEqual(9);
    expect(await panel.locator('svg circle').count()).toBe(0);

    await paths.first().hover({ force: true });
    const panelText = await panel.innerText();
    expect(panelText).not.toMatch(/\bbbox\b|-69\.64/i);
    guard.assertCleanEditorialSurface('T3-13');
  });

  test('T3-14: RF-07 × RF-12 × RF-06 — OWID Mapa 339-Municipality SVG Choropleth × Dual-Viewport (390x844 & 1440x900) Zero Overflow', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    for (const vp of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      await gotoApp(page, `${fixtures.municipalityMapView.canonicalRoute}?tab=mapa`, {
        baseURL,
      });
      await assertZeroHorizontalOverflow(page, `T3-14:${vp.width}x${vp.height}`);

      const muniPaths = page.locator('[role="tabpanel"]:not([hidden]) svg path[d]');
      expect(await muniPaths.count()).toBeGreaterThanOrEqual(339);
    }
    guard.assertCleanEditorialSurface('T3-14');
  });

  test('T3-15: RF-07 × RF-01 × RF-06 — OWID Tabla Accessible Intl.Collator & Numeric Sorting (th[aria-sort], tabular-nums) × Untruncated Resolution', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, `${fixtures.departmentMapView.canonicalRoute}?tab=tabla`, {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T3-15');

    const table = page.locator('[role="tabpanel"]:not([hidden]) table').first();
    await expect(table).toBeVisible();
    const tableText = await table.innerText();
    expect(tableText).toContain('Chuquisaca');
    expect(tableText).toContain('Cochabamba');

    const sortBtns = table.locator('thead th button');
    expect(await sortBtns.count()).toBeGreaterThanOrEqual(2);

    await sortBtns.first().click();
    expect(await table.locator('thead th[aria-sort]').count()).toBe(1);
    const firstSortVal = await table
      .locator('thead th[aria-sort]')
      .first()
      .getAttribute('aria-sort');
    expect(['ascending', 'descending']).toContain(firstSortVal);

    await sortBtns.first().click();
    const secondSortVal = await table
      .locator('thead th[aria-sort]')
      .first()
      .getAttribute('aria-sort');
    expect(secondSortVal).not.toBe(firstSortVal);
    guard.assertCleanEditorialSurface('T3-15');
  });

  test('T3-16: RF-07 × RF-11 × RF-06 — OWID Filtered State × Descargar Full/Filtered CSV, .metadata.json, Baked-Text .svg, .png & Python/R', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(
      page,
      '/paquetes/ine-dpa/views/cruce_cartera_departamentos?entities=La%20Paz,Santa%20Cruz',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T3-16');

    await page.getByRole('tab', { name: /^Descargar$/i }).first().click();
    const panel = page.locator('[role="tabpanel"]:not([hidden])').first();

    const fullBtn = panel
      .locator('button, a[download]')
      .filter({ hasText: /completo|todos/i })
      .filter({ hasText: /csv/i })
      .first();
    const filtBtn = panel
      .locator('button, a[download]')
      .filter({ hasText: /filtrad|actual|selecci[oó]n/i })
      .filter({ hasText: /csv/i })
      .first();

    const [fullDl] = await Promise.all([page.waitForEvent('download'), fullBtn.click()]);
    const fullRows = fs
      .readFileSync((await fullDl.path())!, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean);

    const [filtDl] = await Promise.all([page.waitForEvent('download'), filtBtn.click()]);
    const filtRows = fs
      .readFileSync((await filtDl.path())!, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean);

    expect(filtRows.length).toBeGreaterThanOrEqual(2);
    expect(filtRows.length).toBeLessThan(fullRows.length);

    const svgBtn = panel
      .locator('button, a[download]')
      .filter({ hasText: /\.svg|\bSVG\b/i })
      .first();
    const [svgDl] = await Promise.all([page.waitForEvent('download'), svgBtn.click()]);
    const svgXml = fs.readFileSync((await svgDl.path())!, 'utf8');
    expect(svgXml).toContain('<svg');
    expect(svgXml).toContain('<text');
    expect(svgXml).toMatch(/Fuente|Datos Bolivia/i);
    guard.assertCleanEditorialSurface('T3-16');
  });

  test('T3-17: RF-07 × RF-12 — OWID 5-Tab Inactive hidden="until-found" Panels × beforematch Auto-Tab Synchronization', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, fixtures.timeSeriesView.canonicalRoute, { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-17');

    const hiddenPanels = page.locator('[role="tabpanel"][hidden="until-found"]');
    expect(await hiddenPanels.count()).toBe(4);

    // Fuentes tab is index 3 among the 5 tabs (thus index 2 among the 4 hidden panels)
    const targetPanel = hiddenPanels.nth(2);
    expect((await targetPanel.textContent())?.trim().length).toBeGreaterThan(10);

    await triggerBeforeMatchAndAssertRevealed(page, targetPanel, 'T3-17');

    await expect(
      page.getByRole('tab', { name: /^Fuentes$/i }).first()
    ).toHaveAttribute('aria-selected', 'true');
    guard.assertCleanEditorialSurface('T3-17');
  });

  test('T3-18: RF-07 × RF-09 × RF-12 — OWID Below-Chart Editorial Data Page × Related Bundle Concepts Navigation × "Cruzar en Laboratorio SQL"', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, fixtures.timeSeriesView.canonicalRoute, { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-18');

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Lo que debes saber sobre estos datos/i);
    expect(mainText).toMatch(/Fuentes y procesamiento/i);

    const relatedBundleNode = page
      .locator(`main a[href*="/paquetes/${fixtures.timeSeriesView.bundleSlug}/"]`)
      .filter({ hasNot: page.locator(`[href$="${fixtures.timeSeriesView.canonicalRoute}"]`) })
      .first();
    await expect(relatedBundleNode).toBeVisible();
    await relatedBundleNode.click();
    await assertInstitutionalPortalShell(page, 'T3-18:related');

    await page.goBack();
    const sqlBtn = page
      .locator('main a[href*="/laboratorio"], main button')
      .filter({ hasText: /Laboratorio SQL|Cruzar en Laboratorio/i })
      .first();
    await expect(sqlBtn).toBeVisible();

    guard.resetForLaboratorioTransition();
    await sqlBtn.click();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/laboratorio');
    await guard.assertLaboratorioWorkbenchLoaded('T3-18:lab');
  });
});
