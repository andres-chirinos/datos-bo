import { expect, test } from '@playwright/test';
import { assertInstitutionalPortalShell } from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 1 — RF-04: Clean Hierarchical BrowserRouter URLs, Legacy Redirects & 404.html SPA Fallback', () => {
  test('T1-RF04-01: Cold HTTP load and SPA navigation resolve clean /paquetes/<bundle> URLs without #/ hashes', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    const res = await gotoApp(page, '/paquetes/ine-dpa', { baseURL });
    expect(res?.status()).toBe(200);
    await assertInstitutionalPortalShell(page, 'T1-RF04-01:ine-dpa');
    expect(extractAppPathname(page.url(), baseURL)).toBe('/paquetes/ine-dpa');
    expect(new URL(page.url()).hash).toBe('');

    await gotoApp(page, '/catalogo?tab=paquetes', { baseURL });
    const bcbBundleLink = page.locator('main a[href$="/paquetes/bcb-semanal"]').first();
    await expect(bcbBundleLink).toBeVisible();
    await bcbBundleLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/bcb-semanal');
    expect(new URL(page.url()).hash).toBe('');
    await expect(page.locator('main h1').first()).toContainText(/BCB|Reservas|Banco Central/i);
    guard.assertCleanEditorialSurface('T1-RF04-01');
  });

  test('T1-RF04-02: Hierarchical concept routes (/paquetes/<bundle>/<ruta>) preserve exact relative paths and prevent dataset slug collisions', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/paquetes/agetic-data/concepts/digital_citizenship', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF04-02:digital-citizenship');
    await expect(page.locator('main h1').first()).toContainText(/Ciudadan[ií]a Digital/i);

    await gotoApp(page, '/paquetes/bcb-semanal/dataset', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF04-02:bcb-dataset');
    const bcbTitle = await page.locator('main h1').first().innerText();

    await gotoApp(page, '/paquetes/agetic-data/dataset', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF04-02:agetic-dataset');
    const ageticTitle = await page.locator('main h1').first().innerText();

    expect(bcbTitle).not.toBe(ageticTitle);
    expect(bcbTitle).toMatch(/BCB|Reservas|Banco Central/i);
    guard.assertCleanEditorialSurface('T1-RF04-02');
  });

  test('T1-RF04-03: Hierarchical OWID chart routes (/paquetes/<bundle>/views/<vista>) render 5-tab OWID Grapher inside parent bundle context', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    for (const item of [
      { route: '/paquetes/bcb-semanal/views/evolucion_rin', bundle: 'bcb-semanal' },
      { route: '/paquetes/ine-dpa/views/mapa_departamentos', bundle: 'ine-dpa' },
    ]) {
      const res = await gotoApp(page, item.route, { baseURL });
      expect(res?.status()).toBe(200);
      await assertInstitutionalPortalShell(page, `T1-RF04-03:${item.route}`);
      await expect(page.getByRole('tablist').first()).toBeVisible();
      await expect(
        page.locator(`main a[href$="/paquetes/${item.bundle}"]`).first()
      ).toBeVisible();
    }
    guard.assertCleanEditorialSurface('T1-RF04-03');
  });

  test('T1-RF04-04: Cross-cutting Shared Entity routes (/paquetes/<bundle>/<clasificacion>/<codigo>) render Department 02 and Public Entity AGETIC', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    const deptRes = await gotoApp(page, '/paquetes/ine-dpa/departamentos/02', { baseURL });
    expect(deptRes?.status()).toBe(200);
    await assertInstitutionalPortalShell(page, 'T1-RF04-04:dept-02');
    await expect(page.locator('main h1').first()).toContainText(/La Paz/i);
    expect(await page.locator('main').innerText()).toMatch(/\b02\b/);

    // Individual public entities (34 rows) resolve via 404.html SPA fallback like 339+ municipalities
    guard.setAllowInitialDocument404Fallback(true);
    await gotoApp(
      page,
      '/paquetes/datos-gob-bo/classifications/entidades_publicas/AGETIC',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T1-RF04-04:entity-agetic');
    await expect(page.locator('main h1').first()).toContainText(/AGETIC|Agencia de Gobierno/i);
    guard.assertCleanEditorialSurface('T1-RF04-04');
  });

  test('T1-RF04-05: Non-prerendered municipality route /paquetes/ine-dpa/municipios/020101 resolves via 404.html SPA fallback', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    await gotoApp(page, '/paquetes/ine-dpa/municipios/020101', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF04-05:muni-020101');

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/municipios/020101');

    await expect(page.locator('main h1').first()).toContainText(/La Paz/i);
    expect(await page.locator('main').innerText()).toContain('020101');
    guard.assertCleanEditorialSurface('T1-RF04-05');
  });

  test('T1-RF04-06: Legacy #/ hash and flat /concepto/:nodeKey URLs redirect automatically to canonical hierarchical routes', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    const redirectPairs: Array<{ legacy: string; expectedPath: string; expectedTabRe?: RegExp }> = [
      {
        legacy: '/#/concepto/ine-dpa%3Adepartamentos',
        expectedPath: '/paquetes/ine-dpa/departamentos',
      },
      {
        legacy: '/concepto/bcb-semanal%3Adataset',
        expectedPath: '/paquetes/bcb-semanal/dataset',
      },
      {
        legacy: '/#/buscador',
        expectedPath: '/catalogo',
      },
      {
        legacy: '/#/fuentes',
        expectedPath: '/catalogo',
        expectedTabRe: /tab=paquetes/i,
      },
      {
        legacy: '/#/variables',
        expectedPath: '/catalogo',
        expectedTabRe: /tab=variables/i,
      },
    ];

    for (const pair of redirectPairs) {
      await gotoApp(page, pair.legacy, { baseURL });
      await assertInstitutionalPortalShell(page, `T1-RF04-06:${pair.legacy}`);
      await expect
        .poll(() => extractAppPathname(page.url(), baseURL))
        .toBe(pair.expectedPath);
      expect(new URL(page.url()).hash).toBe('');
      if (pair.expectedTabRe) {
        expect(new URL(page.url()).search).toMatch(pair.expectedTabRe);
      }
    }

    guard.assertCleanEditorialSurface('T1-RF04-06:pre-lab');

    // Legacy #/explorador redirects to /laboratorio
    guard.resetForLaboratorioTransition();
    await gotoApp(page, '/#/explorador', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/laboratorio');
    expect(new URL(page.url()).hash).toBe('');
    await guard.assertLaboratorioWorkbenchLoaded('T1-RF04-06:explorador');
  });
});
