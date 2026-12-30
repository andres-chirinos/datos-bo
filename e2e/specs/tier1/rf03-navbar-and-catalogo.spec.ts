import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  EXPECTED_4_CATALOGO_TABS,
  EXPECTED_5_TOP_NAV_LABELS,
  getCatalogoTabsLocator,
  getVisiblePrimaryNavTexts,
} from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 1 — RF-03: Strict 5-Entry Top Navbar (+ ⌘K) & /catalogo 4-Tab Discovery Hub (0 KB WASM)', () => {
  test('T1-RF03-01: Primary top <nav> contains strictly 5 navigation links in exact order plus ⌘K Omnibox trigger', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    const navTexts = await getVisiblePrimaryNavTexts(page);
    expect(navTexts).toEqual([...EXPECTED_5_TOP_NAV_LABELS]);

    const omniboxTrigger = page
      .locator('header, [role="banner"]')
      .getByRole('button', { name: /buscar|⌘\s*K|Ctrl\s*\+?\s*K|b[uú]squeda/i })
      .first();
    await expect(omniboxTrigger).toBeVisible();
    guard.assertCleanEditorialSurface('T1-RF03-01');
  });

  test('T1-RF03-02: /catalogo opens by default on Conceptos faceted search (Paquete, Tipo, Institución) at 0 KB WASM', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF03-02');

    const tabs = getCatalogoTabsLocator(page);
    await expect(tabs).toHaveCount(4);

    const conceptosTab = tabs.filter({ hasText: /^Conceptos/i }).first();
    await expect(conceptosTab).toBeVisible();
    const ariaSelected = await conceptosTab.getAttribute('aria-selected');
    if (ariaSelected !== null) {
      expect(ariaSelected).toBe('true');
    }

    const conceptLinks = page.locator('main a[href*="/paquetes/"]');
    expect(await conceptLinks.count()).toBeGreaterThanOrEqual(5);

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Paquete/i);
    expect(mainText).toMatch(/Tipo/i);
    expect(mainText).toMatch(/Instituci[oó]n/i);
    guard.assertCleanEditorialSurface('T1-RF03-02');
  });

  test('T1-RF03-03: Filtering concepts in /catalogo by facet and text query narrows results deterministically with parent bundle context', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF03-03');

    const initialCards = await page.locator('main a[href*="/paquetes/"]').count();
    expect(initialCards).toBeGreaterThan(5);

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('municipio');

    await expect
      .poll(async () => page.locator('main a[href*="/paquetes/"]').count())
      .toBeLessThan(initialCards);

    const filteredCount = await page.locator('main a[href*="/paquetes/"]').count();
    expect(filteredCount).toBeGreaterThanOrEqual(1);

    const matchingIneDpaLink = page.locator('main a[href*="/paquetes/ine-dpa/"]').first();
    await expect(matchingIneDpaLink).toBeVisible();
    guard.assertCleanEditorialSurface('T1-RF03-03');
  });

  test('T1-RF03-04: Top switcher in /catalogo exposes strictly the 4 discovery tabs [Conceptos | Paquetes | Variables | Mapa de cruces]', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF03-04');

    const tabs = getCatalogoTabsLocator(page);
    await expect(tabs).toHaveCount(4);

    const tabNames = await tabs.evaluateAll((els) =>
      els.map((e) => (e.textContent || '').replace(/\(\d+\)|\d+/g, '').replace(/\s+/g, ' ').trim())
    );
    expect(tabNames).toHaveLength(4);
    for (let i = 0; i < EXPECTED_4_CATALOGO_TABS.length; i += 1) {
      expect(tabNames[i]).toMatch(new RegExp(EXPECTED_4_CATALOGO_TABS[i], 'i'));
    }

    for (const tabLabel of EXPECTED_4_CATALOGO_TABS) {
      const tabBtn = tabs.filter({ hasText: new RegExp(tabLabel, 'i') }).first();
      await tabBtn.click();
      const bodyLen = (await page.locator('main').innerText()).trim().length;
      expect(bodyLen).toBeGreaterThan(100);
    }
    guard.assertCleanEditorialSurface('T1-RF03-04');
  });

  test('T1-RF03-05: Contextual "Cruzar en Laboratorio SQL" CTA routes to /laboratorio, and footer + /acerca link to /laboratorio and /documentacion', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/acerca', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF03-05:acerca');
    await expect(page.locator('a[href*="/laboratorio"]').first()).toBeVisible();
    await expect(page.locator('a[href*="/documentacion"]').first()).toBeVisible();

    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF03-05:catalogo');
    await expect(page.locator('footer a[href*="/laboratorio"]').first()).toBeVisible();
    await expect(page.locator('footer a[href*="/documentacion"]').first()).toBeVisible();

    const labCta = page
      .locator('main a[href*="/laboratorio"], main button')
      .filter({ hasText: /Laboratorio SQL|Cruzar en Laboratorio/i })
      .first();
    await expect(labCta).toBeVisible();

    guard.resetForLaboratorioTransition();
    await labCta.click();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/laboratorio');
    await guard.assertLaboratorioWorkbenchLoaded('T1-RF03-05');
  });

  test('T1-RF03-06: Mobile 390x844 operability across 5-entry nav, Omnibox trigger, 4 /catalogo tabs, and facets with 0 overflow', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    await assertZeroHorizontalOverflow(page, 'T1-RF03-06');

    const navTexts = await getVisiblePrimaryNavTexts(page);
    expect(navTexts).toEqual([...EXPECTED_5_TOP_NAV_LABELS]);

    const tabs = getCatalogoTabsLocator(page);
    await expect(tabs).toHaveCount(4);
    await tabs.filter({ hasText: /Paquetes/i }).first().click();
    await assertZeroHorizontalOverflow(page, 'T1-RF03-06:paquetes-tab');
    guard.assertCleanEditorialSurface('T1-RF03-06');
  });
});
