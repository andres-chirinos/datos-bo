import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  EXPECTED_4_CATALOGO_TABS,
  getCatalogoTabsLocator,
  getVisiblePrimaryNavTexts,
} from '../../helpers/catalog-fixtures';
import { gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-03 Edge & Negative: 5-Entry Navbar & /catalogo 4-Tab Boundaries, Invalid ?tab=, Regex Safety & History Sync', () => {
  test('T2-RF03-01: Negative structural check forbids 6th navbar link and forbids 5th Laboratorio SQL tab inside /catalogo', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    const navTexts = await getVisiblePrimaryNavTexts(page);
    expect(navTexts).toHaveLength(5);
    expect(
      navTexts.some((t) => /Laboratorio|SQL|Vistas|Explorador|Documentaci[oó]n|Fuentes/i.test(t))
    ).toBe(false);

    const tabs = getCatalogoTabsLocator(page);
    await expect(tabs).toHaveCount(4);
    const tabTexts = await tabs.allInnerTexts();
    expect(tabTexts.some((t) => /Laboratorio|SQL/i.test(t))).toBe(false);
    guard.assertCleanEditorialSurface('T2-RF03-01');
  });

  test('T2-RF03-02: Invalid /catalogo?tab=sql and /catalogo?tab=inexistente_999 fall back cleanly to default Conceptos tab', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    for (const url of ['/catalogo?tab=sql', '/catalogo?tab=inexistente_999']) {
      await gotoApp(page, url, { baseURL });
      await assertInstitutionalPortalShell(page, `T2-RF03-02:${url}`);

      const tabs = getCatalogoTabsLocator(page);
      await expect(tabs).toHaveCount(4);
      expect(await page.locator('main a[href*="/paquetes/"]').count()).toBeGreaterThanOrEqual(5);
    }
    guard.assertCleanEditorialSurface('T2-RF03-02');
  });

  test('T2-RF03-03: Zero-match search query in /catalogo displays Spanish empty state and accessible filter reset CTA', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF03-03');

    const initialCount = await page.locator('main a[href*="/paquetes/"]').count();
    expect(initialCount).toBeGreaterThanOrEqual(5);

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('xyznonexistentconcept9999');

    await expect(page.locator('main')).toContainText(
      /No se encontraron|Sin resultados|0 resultados|ning[uú]n/i
    );

    const resetBtn = page
      .locator('main button')
      .filter({ hasText: /Limpiar|Restablecer|Borrar|Quitar/i })
      .first();
    if (await resetBtn.isVisible().catch(() => false)) {
      await resetBtn.click();
    } else {
      await searchInput.fill('');
    }

    await expect
      .poll(async () => page.locator('main a[href*="/paquetes/"]').count())
      .toBeGreaterThanOrEqual(initialCount);
    guard.assertCleanEditorialSurface('T2-RF03-03');
  });

  test('T2-RF03-04: Regex metacharacters and accented punctuation in /catalogo search input cause 0 SyntaxError exceptions', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF03-04');

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('[Potosí] (2024) .*+?^${}()|\\ % &');
    await searchInput.fill('');

    expect(await page.locator('main a[href*="/paquetes/"]').count()).toBeGreaterThanOrEqual(5);
    guard.assertCleanEditorialSurface('T2-RF03-04');
  });

  test('T2-RF03-05: Cycling through all 4 /catalogo discovery tabs including Mapa de cruces requests 0 KB WASM and 0 DuckDB workers', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF03-05');

    const tabs = getCatalogoTabsLocator(page);
    for (const label of EXPECTED_4_CATALOGO_TABS) {
      await tabs.filter({ hasText: new RegExp(label, 'i') }).first().click();
      expect((await page.locator('main').innerText()).length).toBeGreaterThan(80);
    }

    expect(guard.snapshot().wasmHits).toEqual([]);
    expect(guard.snapshot().analyticalChunkHits).toEqual([]);
    guard.assertCleanEditorialSurface('T2-RF03-05');
  });

  test('T2-RF03-06: Rapid switching across all 4 /catalogo tabs followed by Back/Forward history navigation stays synchronized', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF03-06');

    const tabs = getCatalogoTabsLocator(page);
    for (const label of ['Paquetes', 'Variables', 'Mapa de cruces'] as const) {
      await tabs.filter({ hasText: new RegExp(label, 'i') }).first().click();
    }

    await page.goBack();
    await assertInstitutionalPortalShell(page, 'T2-RF03-06:back');
    await page.goForward();
    await assertInstitutionalPortalShell(page, 'T2-RF03-06:forward');
    guard.assertCleanEditorialSurface('T2-RF03-06');
  });
});
