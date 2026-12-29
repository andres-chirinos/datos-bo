import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import {
  assertInstitutionalPortalShell,
  EXPECTED_5_OWID_TABS,
} from '../../helpers/catalog-fixtures';
import { fetchApp, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 1 — RF-07: 5-Tab Interactive OWID Grapher, Real 9-Dept & 339-Muni Choropleths, Sortable Table, Exports, URL State & Data Page', () => {
  test('T1-RF07-01: 5-tab OWID Grapher renders role="tablist" [Gráfico | Mapa | Tabla | Fuentes | Descargar] at 0 KB WASM with SVG chart and % relative toggle', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/bcb-semanal/views/evolucion_rin', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF07-01');

    const tablist = page.getByRole('tablist').first();
    await expect(tablist).toBeVisible();
    const tabs = tablist.getByRole('tab');
    await expect(tabs).toHaveCount(5);

    const tabLabels = await tabs.evaluateAll((els) =>
      els.map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim())
    );
    for (let i = 0; i < EXPECTED_5_OWID_TABS.length; i += 1) {
      expect(tabLabels[i]).toMatch(new RegExp(`^${EXPECTED_5_OWID_TABS[i]}$`, 'i'));
    }

    const chartSvg = page.locator('[role="tabpanel"]:not([hidden]) svg').first();
    await expect(chartSvg).toBeVisible();

    const relativeToggle = page
      .locator('button, label, input')
      .filter({ hasText: /relativo|cambio|%|\bporcentaje\b/i })
      .first();
    await expect(relativeToggle).toBeVisible();
    await relativeToggle.click();

    await expect
      .poll(() => new URL(page.url()).search)
      .toMatch(/mode=/i);
    guard.assertCleanEditorialSurface('T1-RF07-01');
  });

  test('T1-RF07-02: Departmental OWID Mapa tab renders >= 9 real Bolivia department SVG choropleth polygons from geo/bolivia_departamentos.json with clean tooltip', async ({
    page,
    request,
    baseURL,
  }) => {
    const geoRes = await fetchApp(request, '/geo/bolivia_departamentos.json', baseURL);
    expect(geoRes.status()).toBe(200);
    const geoText = await geoRes.text();
    for (const code of ['01', '02', '03', '04', '05', '06', '07', '08', '09']) {
      expect(geoText).toContain(`"${code}"`);
    }

    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/views/cruce_cartera_departamentos?tab=mapa', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T1-RF07-02');

    const mapaTab = page.getByRole('tab', { name: /^Mapa$/i }).first();
    if ((await mapaTab.getAttribute('aria-selected')) !== 'true') {
      await mapaTab.click();
    }

    const mapPaths = page.locator('[role="tabpanel"]:not([hidden]) svg path[d]');
    expect(await mapPaths.count()).toBeGreaterThanOrEqual(9);

    await mapPaths.first().hover({ force: true });
    const panelText = await page.locator('[role="tabpanel"]:not([hidden])').first().innerText();
    expect(panelText.length).toBeGreaterThan(10);
    guard.assertCleanEditorialSurface('T1-RF07-02');
  });

  test('T1-RF07-03: Municipal OWID Mapa tab renders >= 339 real Bolivia municipality SVG choropleth polygons from geo/bolivia_municipios.json at 0 KB WASM', async ({
    page,
    request,
    baseURL,
  }) => {
    const muniGeoRes = await fetchApp(request, '/geo/bolivia_municipios.json', baseURL);
    expect(muniGeoRes.status()).toBe(200);
    const muniGeoRaw = await muniGeoRes.text();
    expect(muniGeoRaw).toContain('020101');
    expect(muniGeoRaw).toContain('090503');

    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/views/cruce_mortalidad_municipios?tab=mapa', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T1-RF07-03');

    const mapaTab = page.getByRole('tab', { name: /^Mapa$/i }).first();
    if ((await mapaTab.getAttribute('aria-selected')) !== 'true') {
      await mapaTab.click();
    }

    const muniPaths = page.locator('[role="tabpanel"]:not([hidden]) svg path[d]');
    expect(await muniPaths.count()).toBeGreaterThanOrEqual(339);
    guard.assertCleanEditorialSurface('T1-RF07-03');
  });

  test('T1-RF07-04: Tabla tab renders accessible sortable tabular-nums table (aria-sort) and Fuentes tab exposes producer, package link, and methodology', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/views/cruce_cartera_departamentos', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T1-RF07-04');

    await page.getByRole('tab', { name: /^Tabla$/i }).first().click();
    const table = page.locator('[role="tabpanel"]:not([hidden]) table').first();
    await expect(table).toBeVisible();

    const sortBtn = table.locator('thead th button').first();
    await expect(sortBtn).toBeVisible();
    await sortBtn.click();

    const sortedHeaders = table.locator('thead th[aria-sort]');
    expect(await sortedHeaders.count()).toBeGreaterThanOrEqual(1);

    const hasTabular = await table.locator('tbody td').evaluateAll((cells) =>
      cells.some((c) => {
        const cs = window.getComputedStyle(c);
        return (
          cs.fontVariantNumeric.includes('tabular-nums') ||
          cs.fontFeatureSettings.includes('tnum')
        );
      })
    );
    expect(hasTabular).toBe(true);

    await page.getByRole('tab', { name: /^Fuentes$/i }).first().click();
    const fuentesPanel = page.locator('[role="tabpanel"]:not([hidden])').first();
    await expect(fuentesPanel).toBeVisible();
    expect(await fuentesPanel.innerText()).toMatch(/INE|ASFI|Periodicidad|Cobertura|Paquete|Fuente/i);
    await expect(
      page.locator('main a[href$="/paquetes/ine-dpa"]').first()
    ).toBeVisible();
    guard.assertCleanEditorialSurface('T1-RF07-04');
  });

  test('T1-RF07-05: Descargar tab exports valid .csv, .metadata.json, baked-title/subtitle/source .svg, valid .png, and Python datos_bo / R snippets', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/bcb-semanal/views/evolucion_rin', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF07-05');

    await page.getByRole('tab', { name: /^Descargar$/i }).first().click();
    const panel = page.locator('[role="tabpanel"]:not([hidden])').first();
    await expect(panel).toBeVisible();

    // 1. CSV download
    const csvTrigger = panel
      .locator('button, a[download]')
      .filter({ hasText: /\.csv|\bCSV\b/i })
      .first();
    const [csvDl] = await Promise.all([
      page.waitForEvent('download'),
      csvTrigger.click(),
    ]);
    const csvPath = await csvDl.path();
    expect(csvPath).toBeTruthy();
    const csvContent = fs.readFileSync(csvPath!, 'utf8');
    expect(csvContent.split(/\r?\n/).filter(Boolean).length).toBeGreaterThan(2);

    // 2. .metadata.json download
    const metaTrigger = panel
      .locator('button, a[download]')
      .filter({ hasText: /metadata\.json|metadatos/i })
      .first();
    const [metaDl] = await Promise.all([
      page.waitForEvent('download'),
      metaTrigger.click(),
    ]);
    const metaPath = await metaDl.path();
    const metaJson = JSON.parse(fs.readFileSync(metaPath!, 'utf8')) as Record<string, unknown>;
    expect(String(metaJson.title || metaJson.name || '').length).toBeGreaterThan(3);

    // 3. .svg download with baked title, subtitle, and source
    const svgTrigger = panel
      .locator('button, a[download]')
      .filter({ hasText: /\.svg|\bSVG\b/i })
      .first();
    const [svgDl] = await Promise.all([
      page.waitForEvent('download'),
      svgTrigger.click(),
    ]);
    const svgPath = await svgDl.path();
    const svgContent = fs.readFileSync(svgPath!, 'utf8');
    expect(svgContent).toContain('<svg');
    expect(svgContent).toContain('<text');
    expect(svgContent).toMatch(/Reservas|BCB/i);
    expect(svgContent).toMatch(/Fuente|Datos Bolivia/i);

    // 4. .png download with PNG magic bytes (89 50 4E 47)
    const pngTrigger = panel
      .locator('button, a[download]')
      .filter({ hasText: /\.png|\bPNG\b/i })
      .first();
    const [pngDl] = await Promise.all([
      page.waitForEvent('download'),
      pngTrigger.click(),
    ]);
    const pngPath = await pngDl.path();
    const pngBuf = fs.readFileSync(pngPath!);
    expect(pngBuf.byteLength).toBeGreaterThan(1024);
    expect(pngBuf[0]).toBe(0x89);
    expect(pngBuf[1]).toBe(0x50);
    expect(pngBuf[2]).toBe(0x4e);
    expect(pngBuf[3]).toBe(0x47);

    // 5. Reproducible Python datos_bo & R snippets
    const panelText = await panel.innerText();
    expect(panelText).toMatch(/datos_bo|python/i);
    expect(panelText).toMatch(/\bR\b|read\.csv|httr|jsonlite/i);
    guard.assertCleanEditorialSurface('T1-RF07-05');
  });

  test('T1-RF07-06: Cold URL query state (?tab=tabla&mode=relative) restores OWID tab/mode and renders below-chart Editorial Data Page', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(
      page,
      '/paquetes/ine-dpa/views/cruce_cartera_departamentos?tab=tabla&mode=relative',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T1-RF07-06');

    const tablaTab = page.getByRole('tab', { name: /^Tabla$/i }).first();
    await expect(tablaTab).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.locator('[role="tabpanel"]:not([hidden]) table').first()
    ).toBeVisible();

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Lo que debes saber sobre estos datos/i);
    expect(mainText).toMatch(/Fuentes y procesamiento/i);
    expect(mainText).toMatch(/Conceptos|relacionad/i);
    expect(mainText).toMatch(/Citar este recurso/i);
    await expect(
      page
        .locator('main a[href*="/laboratorio"], main button')
        .filter({ hasText: /Laboratorio SQL/i })
        .first()
    ).toBeVisible();
    guard.assertCleanEditorialSurface('T1-RF07-06');
  });
});
