import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import {
  assertInstitutionalPortalShell,
  clickTopNavEntry,
  loadPortalFixtures,
  openCitationWidget,
} from '../../helpers/catalog-fixtures';
import { assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { CANONICAL_ORIGIN_PREFIX } from '../../helpers/jsonld-validator';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 4 — End-User Journey J01: Data Journalist Publishing an OWID-Style Macro Story', () => {
  test('T4-J01: Inicio -> /graficas -> 5-tab OWID view -> % mode & shareable URL -> Tabla sort -> Fuentes & Data Page -> SVG/PNG/CSV/metadata exports -> FORCE11 Spanish APA (0 KB WASM)', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    // 1. Land on Inicio (4 blocks, 0 jargon)
    const homeRes = await gotoApp(page, '/', { baseURL });
    expect(homeRes?.status()).toBe(200);
    await assertInstitutionalPortalShell(page, 'J01:home');
    await assertZeroLayer1Jargon(page, 'J01:home-jargon');

    // 2. Navigate via 5-entry top navbar to /graficas
    await clickTopNavEntry(page, 'Gráficas');
    await expect.poll(() => extractAppPathname(page.url(), baseURL)).toBe('/graficas');
    const chartCards = page.locator('main a[href*="/paquetes/"][href*="/views/"]');
    expect(await chartCards.count()).toBeGreaterThan(25);

    // 3. Open multi-point OWID chart
    const targetCard = page
      .locator(`main a[href$="${fixtures.timeSeriesView.canonicalRoute}"]`)
      .first();
    await expect(targetCard).toBeVisible();
    await targetCard.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe(fixtures.timeSeriesView.canonicalRoute);
    await expect(page.getByRole('tablist').first()).toBeVisible();
    expect(await page.locator('[role="tabpanel"][hidden="until-found"]').count()).toBe(4);

    // 4. Customize chart (% relative change) and verify URL reload persistence
    const relativeToggle = page
      .locator('button, label, input')
      .filter({ hasText: /relativo|cambio|%/i })
      .first();
    await expect(relativeToggle).toBeVisible();
    await relativeToggle.click();
    await expect.poll(() => page.url()).toMatch(/mode=/i);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await assertInstitutionalPortalShell(page, 'J01:reloaded-view');
    expect(page.url()).toMatch(/mode=/i);

    // 5. Audit Tabla tab (tabular-nums + sortable th[aria-sort])
    await page.getByRole('tab', { name: /^Tabla$/i }).first().click();
    const table = page.locator('[role="tabpanel"]:not([hidden]) table').first();
    await expect(table).toBeVisible();
    await table.locator('thead th button').first().click();
    expect(await table.locator('thead th[aria-sort]').count()).toBe(1);

    // 6. Audit Fuentes tab & below-chart Data Page
    await page.getByRole('tab', { name: /^Fuentes$/i }).first().click();
    await expect(page.locator('[role="tabpanel"]:not([hidden])').first()).toContainText(
      /BCB|Banco Central|Fuente/i
    );
    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Lo que debes saber sobre estos datos/i);
    expect(mainText).toMatch(/Fuentes y procesamiento/i);

    // 7. Export assets from Descargar tab (.csv, .metadata.json, baked-text .svg, .png)
    await page.getByRole('tab', { name: /^Descargar$/i }).first().click();
    const dlPanel = page.locator('[role="tabpanel"]:not([hidden])').first();

    const [csvDl] = await Promise.all([
      page.waitForEvent('download'),
      dlPanel.locator('button, a[download]').filter({ hasText: /\.csv|\bCSV\b/i }).first().click(),
    ]);
    expect(
      fs.readFileSync((await csvDl.path())!, 'utf8').split(/\r?\n/).filter(Boolean).length
    ).toBeGreaterThan(2);

    const [metaDl] = await Promise.all([
      page.waitForEvent('download'),
      dlPanel
        .locator('button, a[download]')
        .filter({ hasText: /metadata\.json|metadatos/i })
        .first()
        .click(),
    ]);
    const metaParsed = JSON.parse(fs.readFileSync((await metaDl.path())!, 'utf8')) as Record<
      string,
      unknown
    >;
    expect(String(metaParsed.title || metaParsed.name || '')).toBeTruthy();

    const [svgDl] = await Promise.all([
      page.waitForEvent('download'),
      dlPanel.locator('button, a[download]').filter({ hasText: /\.svg|\bSVG\b/i }).first().click(),
    ]);
    const svgText = fs.readFileSync((await svgDl.path())!, 'utf8');
    expect(svgText).toContain('<svg');
    expect(svgText).toContain('<text');
    expect(svgText).toMatch(/Fuente|Datos Bolivia/i);

    const [pngDl] = await Promise.all([
      page.waitForEvent('download'),
      dlPanel.locator('button, a[download]').filter({ hasText: /\.png|\bPNG\b/i }).first().click(),
    ]);
    const pngBytes = fs.readFileSync((await pngDl.path())!);
    expect(pngBytes.byteLength).toBeGreaterThan(1024);
    expect(pngBytes[0]).toBe(0x89);
    expect(pngBytes[1]).toBe(0x50);

    // 8. Copy FORCE11 Spanish APA citation
    const citation = await openCitationWidget(page);
    const citText = await citation.innerText();
    expect(citText).toContain('10.5281/zenodo.22986311');
    expect(citText).toContain(
      `${CANONICAL_ORIGIN_PREFIX}${fixtures.timeSeriesView.canonicalRoute}`
    );

    guard.assertCleanEditorialSurface('T4-J01');
  });
});
