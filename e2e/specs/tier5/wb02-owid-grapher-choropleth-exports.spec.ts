import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  openOmnibox,
  triggerBeforeMatchAndAssertRevealed,
} from '../../helpers/catalog-fixtures';
import { assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { CANONICAL_ORIGIN_PREFIX } from '../../helpers/jsonld-validator';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 5 — White-Box Seam 2: 5-Tab OWID Grapher, Real 9-Dept & 343-Muni Choropleths, Entity Code Fallbacks & Binary Exports (T5-04..T5-06)', () => {
  test('T5-04: In-place React 19 cross-view transitions via Omnibox across 9-dept choropleth, 343-muni choropleth, zero-baseline relative series, donut, and scatter views emit 0 hook/NaN errors', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(
      page,
      '/paquetes/ine-dpa/views/feminicidios_departamentos_organo_judicial?tab=mapa&mode=relative&time=1700..3050',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T5-04:dept-map');

    const deptPaths = page.locator('main [role="tabpanel"]:not([hidden]) svg path[data-code]');
    await expect(deptPaths).toHaveCount(9);
    await expect(
      page.locator('main [role="tabpanel"]:not([hidden]) svg circle')
    ).toHaveCount(0);

    await page.getByRole('tab', { name: /^Tabla$/i }).first().click();
    const tablaText = await page.locator('main [role="tabpanel"]:not([hidden])').innerText();
    expect(tablaText).not.toMatch(/\bNaN%?|\bInfinity%?|\bundefined\b/);
    expect(tablaText).toContain('—');

    const dialog1 = await openOmnibox(page, 'button');
    await dialog1.locator('input[type="search"]').fill('nacidos_vivos_municipios_snis');
    const muniHit = dialog1
      .locator('[role="option"] button')
      .filter({ hasText: /Nacidos vivos/i })
      .first();
    await expect(muniHit).toBeVisible();
    await muniHit.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/views/nacidos_vivos_municipios_snis');
    await page.getByRole('tab', { name: /^Mapa$/i }).first().click();
    const muniPaths = page.locator('main [role="tabpanel"]:not([hidden]) svg path[data-code]');
    await expect.poll(async () => muniPaths.count()).toBeGreaterThanOrEqual(339);
    await expect(
      page.locator('main [role="tabpanel"]:not([hidden]) svg circle')
    ).toHaveCount(0);

    const dialog2 = await openOmnibox(page, 'button');
    await dialog2.locator('input[type="search"]').fill('resultados_nacionales_2020');
    await dialog2.locator('[role="option"] button').first().click();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/elecciones-bolivia/views/resultados_nacionales_2020');
    await expect(
      page.locator('main [role="tabpanel"]:not([hidden]) svg path').first()
    ).toBeVisible();
    expect(await page.locator('main').innerText()).toContain('MAS-IPSP');

    const dialog3 = await openOmnibox(page, 'button');
    await dialog3
      .locator('input[type="search"]')
      .fill('instituciones_cientificas_bolivia_ciencia');
    await dialog3.locator('[role="option"] button').first().click();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/universities-institutes/views/instituciones_cientificas_bolivia_ciencia');
    await expect
      .poll(async () =>
        page.locator('main [role="tabpanel"]:not([hidden]) svg circle').count()
      )
      .toBeGreaterThanOrEqual(20);

    await assertZeroLayer1Jargon(page, 'T5-04:scatter');
    await assertZeroHorizontalOverflow(page, 'T5-04:scatter-overflow');
    expect(guard.snapshot().documentResponses).toBe(1);
    guard.assertCleanEditorialSurface('T5-04');
  });

  test('T5-05: White-box owidUrlState entity-code fallbacks (codigo_provincia, codigo_iso, literal-comma entity key), beforematch tab reveal & es-BO table sorting', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(
      page,
      '/paquetes/ine-dpa/views/cruce_elecciones_provincias?entities=201',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T5-05:provincia');
    await expect(page.locator('main article')).toContainText('1 de 112 registros');
    await expect(page.locator('main article')).toContainText('Murillo (La Paz)');

    await gotoApp(
      page,
      '/paquetes/dolares/views/cruce_monedas_reservas_bcb?entities=XAU',
      { baseURL }
    );
    await expect(page.locator('main article')).toContainText('1 de 2 registros');
    await expect(page.locator('main article')).toContainText('Oro Monetario (XAU)');

    await gotoApp(
      page,
      '/paquetes/geobolivia-geoserver/views/capas_geobolivia?entities=wfs,wms',
      { baseURL }
    );
    await expect(page.locator('main article')).toContainText('1 de 2 registros');
    await expect(page.locator('main article')).toContainText('wfs,wms');

    await gotoApp(page, '/paquetes/ine-dpa/views/mercado_inmobiliario_departamentos', {
      baseURL,
    });
    const tablaTab = page.getByRole('tab', { name: /^Tabla$/i }).first();
    const tablaTabId = await tablaTab.getAttribute('id');
    expect(tablaTabId).toBeTruthy();

    const hiddenTablaPanel = page.locator(
      `main [role="tabpanel"][aria-labelledby="${tablaTabId}"][hidden="until-found"]`
    );
    await triggerBeforeMatchAndAssertRevealed(page, hiddenTablaPanel, 'T5-05:owid-tabla-bm');
    await expect.poll(() => new URL(page.url()).searchParams.get('tab')).toBe('tabla');
    await expect(tablaTab).toHaveAttribute('aria-selected', 'true');

    const deptTh = page
      .locator('main table thead th')
      .filter({ hasText: /Departamento/i })
      .first();
    const deptHeaderBtn = deptTh.locator('button').first();
    await deptHeaderBtn.click();
    await expect(deptTh).toHaveAttribute('aria-sort', 'ascending');
    const firstAsc = (
      await page.locator('main table tbody tr').first().innerText()
    ).trim();

    await deptHeaderBtn.click();
    await expect(deptTh).toHaveAttribute('aria-sort', 'descending');
    const firstDesc = (
      await page.locator('main table tbody tr').first().innerText()
    ).trim();
    expect(firstAsc).not.toBe(firstDesc);
    expect(firstAsc).toContain('Beni');
    expect(firstDesc).toContain('Tarija');

    await assertZeroHorizontalOverflow(page, 'T5-05:tabla-overflow');
    guard.assertCleanEditorialSurface('T5-05');
  });

  test('T5-06: OWID Descargar tab exports RFC-4180 Filtered vs Full CSV, structured .metadata.json, baked 1200x800 standalone .svg (0 CSS vars), and valid 1200x800 .png binary', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(
      page,
      '/paquetes/bcb-semanal/views/evolucion_rin?time=2020-01-01..2022-12-01&entities=Oro&mode=relative',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T5-06:exports');
    await expect(page.locator('main article')).toContainText('36 de 1079 registros');

    await page.getByRole('tab', { name: /^Descargar$/i }).first().click();

    const [dlFiltered] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('main button', { hasText: /Descargar CSV filtrado/i }).click(),
    ]);
    const filteredCsv = fs.readFileSync((await dlFiltered.path())!, 'utf8');
    const filteredLines = filteredCsv.trim().split('\n');

    const [dlFull] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('main button', { hasText: /Descargar CSV completo/i }).click(),
    ]);
    const fullCsv = fs.readFileSync((await dlFull.path())!, 'utf8');
    const fullLines = fullCsv.trim().split('\n');

    expect(filteredLines[0]).toBe('fecha,tipo,valor');
    expect(fullLines[0]).toBe(filteredLines[0]);
    expect(filteredLines.length).toBe(37);
    expect(fullLines.length).toBe(1080);

    const [dlMeta] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('main button', { hasText: /\.metadata\.json/i }).click(),
    ]);
    const metaRaw = fs.readFileSync((await dlMeta.path())!, 'utf8');
    const meta = JSON.parse(metaRaw) as Record<string, unknown>;
    expect(meta.canonical_url).toBe(
      `${CANONICAL_ORIGIN_PREFIX}/paquetes/bcb-semanal/views/evolucion_rin`
    );
    expect(meta.row_count_filtered).toBe(36);
    expect(meta.row_count_full).toBe(1079);
    expect(String(meta.doi || '')).toMatch(/^10\.\d{4,9}\//);
    expect((meta.active_filters as Record<string, unknown>)?.mode).toBe('relative');

    const [dlSvg] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('main button', { hasText: /Exportar gráfica vectorial/i }).click(),
    ]);
    const svgXml = fs.readFileSync((await dlSvg.path())!, 'utf8');
    expect(svgXml.startsWith('<?xml')).toBe(true);
    expect(svgXml).toContain('viewBox="0 0 1200 800"');
    expect(svgXml).toContain('Fuente:');
    expect(svgXml).toContain('Datos Bolivia');
    expect(svgXml).not.toContain('var(--');

    const [dlPng] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('main button', { hasText: /Exportar imagen \(\.png\)/i }).click(),
    ]);
    const pngBuf = fs.readFileSync((await dlPng.path())!);
    expect(pngBuf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(pngBuf.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect(pngBuf.readUInt32BE(16)).toBe(1200);
    expect(pngBuf.readUInt32BE(20)).toBe(800);
    expect(pngBuf.subarray(pngBuf.length - 8, pngBuf.length - 4).toString('ascii')).toBe('IEND');

    await assertZeroLayer1Jargon(page, 'T5-06:descargar-snippets');
    await assertZeroHorizontalOverflow(page, 'T5-06:descargar-overflow');
    guard.assertCleanEditorialSurface('T5-06');
  });
});
