import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  EXPECTED_4_CATALOGO_TABS,
  EXPECTED_5_TOP_NAV_LABELS,
  getCatalogoTabsLocator,
  getVisiblePrimaryNavTexts,
  WIKIDATA_BOX_HEADING_RES,
} from '../../helpers/catalog-fixtures';
import { assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 3 — Pairwise: /catalogo 4-Tab Discovery Hub × Facet Persistence × SQL Lab WASM Isolation (T3-07..T3-11)', () => {
  test('T3-07: RF-03 × RF-04 × RF-12 — /catalogo Faceted Filters × Shareable URL Query Persistence Across Reload × 0 KB WASM', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-07');

    const tabs = getCatalogoTabsLocator(page);
    await expect(tabs).toHaveCount(4);

    const initialCount = await page.locator('main a[href*="/paquetes/"]').count();
    expect(initialCount).toBeGreaterThan(10);

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    await searchInput.fill('departamentos');

    await expect
      .poll(async () => page.locator('main a[href*="/paquetes/"]').count())
      .toBeLessThan(initialCount);

    const filteredCount = await page.locator('main a[href*="/paquetes/"]').count();
    expect(filteredCount).toBeGreaterThanOrEqual(1);
    expect(page.url()).toMatch(/departamentos/i);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await assertInstitutionalPortalShell(page, 'T3-07:reloaded');
    await expect
      .poll(async () => page.locator('main a[href*="/paquetes/"]').count())
      .toBe(filteredCount);
    guard.assertCleanEditorialSurface('T3-07');
  });

  test('T3-08: RF-03 × RF-12 × RF-01 — /catalogo All 4 Tabs 0 KB WASM & Zero Jargon × Contextual "Cruzar en Laboratorio SQL" -> /laboratorio WASM Transition', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });

    const tabs = getCatalogoTabsLocator(page);
    for (const tabLabel of EXPECTED_4_CATALOGO_TABS) {
      await tabs.filter({ hasText: new RegExp(tabLabel, 'i') }).first().click();
      await assertZeroLayer1Jargon(page, `T3-08:${tabLabel}`);
    }
    guard.assertCleanEditorialSurface('T3-08:pre-lab');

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
    await guard.assertLaboratorioWorkbenchLoaded('T3-08:lab');
  });

  test('T3-09: RF-03 × RF-11 × RF-09 — /catalogo Mapa de cruces 4th Tab × Shared Classification Hub -> /paquetes/<bundle>/<clasificacion>', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo?tab=cruces', { baseURL });
    await assertZeroLayer1Jargon(page, 'T3-09');

    const tabs = getCatalogoTabsLocator(page);
    await tabs.filter({ hasText: /Mapa de cruces/i }).first().click();

    const hubLink = page.locator('main a[href*="/paquetes/"]').first();
    await expect(hubLink).toBeVisible();
    await hubLink.click();

    await assertInstitutionalPortalShell(page, 'T3-09:target');
    expect(extractAppPathname(page.url(), baseURL)).toMatch(/^\/paquetes\/.+/);
    await expect(page.locator('main h1').first()).toBeVisible();
    guard.assertCleanEditorialSurface('T3-09');
  });

  test('T3-10: RF-03 × RF-10 × RF-01 — /catalogo Variables 3rd Tab + tabular-nums × Jump to Parent Dataset × Wikidata Box 3 Open', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo?tab=variables', { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-10');

    const tabs = getCatalogoTabsLocator(page);
    await tabs.filter({ hasText: /^Variables/i }).first().click();

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.fill('reservas');
    }

    const bcbLink = page
      .locator('main a[href*="/paquetes/bcb-semanal/"], main a[href*="/paquetes/"]')
      .first();
    await expect(bcbLink).toBeVisible();
    await bcbLink.click();

    await assertInstitutionalPortalShell(page, 'T3-10:target');
    await gotoApp(page, '/paquetes/bcb-semanal/dataset', { baseURL });
    await expect(page.locator('main')).toContainText(WIKIDATA_BOX_HEADING_RES[3]);
    guard.assertCleanEditorialSurface('T3-10');
  });

  test('T3-11: RF-02 × RF-03 × RF-12 — 5-Entry Top Navbar Consistency × Relocated AiQuickConnectBar Across / vs /acerca & /documentacion', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    for (const route of ['/', '/graficas', '/tableros', '/catalogo', '/acerca']) {
      await gotoApp(page, route, { baseURL });
      const navTexts = await getVisiblePrimaryNavTexts(page);
      expect(navTexts).toEqual([...EXPECTED_5_TOP_NAV_LABELS]);
    }

    await gotoApp(page, '/', { baseURL });
    const block2Top = (
      await page
        .locator('main section')
        .filter({ has: page.locator('a[href*="/views/"], a[href*="/graficas"]') })
        .first()
        .boundingBox()
    )!.y;
    const heroText = await page.evaluate((cutoff: number) => {
      return Array.from(document.querySelectorAll('main *'))
        .filter((el) => el.getBoundingClientRect().top < cutoff && el.children.length === 0)
        .map((el) => el.textContent || '')
        .join(' ');
    }, block2Top);
    expect(heroText).not.toMatch(/mcp-datos-bo\.andreschirinos\.com/i);

    await gotoApp(page, '/documentacion', { baseURL });
    await expect(page.locator('body')).toContainText(/MCP|mcp-datos-bo/i);
    guard.assertCleanEditorialSurface('T3-11');
  });
});
