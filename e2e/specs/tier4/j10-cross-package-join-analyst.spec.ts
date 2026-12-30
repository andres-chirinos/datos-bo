import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  getCatalogoTabsLocator,
  loadPortalFixtures,
} from '../../helpers/catalog-fixtures';
import { assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 4 — End-User Journey J10: Cross-Package Join Analyst (/catalogo 4 Tabs -> Shared Entity Coverage Matrix -> Multi-Bundle Datasets)', () => {
  test('T4-J10: /catalogo all 4 tabs (Conceptos -> Paquetes -> Variables -> Mapa de cruces, 0 5th SQL tab, 0 KB WASM) -> Department 02 cross-bundle coverage matrix -> multi-bundle datasets & INE Shared Institution Sheet', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    // 1. Tab 1: Conceptos (default) — strict 4-tab bar, 0 5th SQL tab
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'J10:conceptos');
    const tabs = getCatalogoTabsLocator(page);
    await expect(tabs).toHaveCount(4);

    // 2. Tab 2: Paquetes
    await tabs.filter({ hasText: /^Paquetes/i }).first().click();
    await assertZeroLayer1Jargon(page, 'J10:paquetes');
    await expect(page.locator('main a[href$="/paquetes/ine-dpa"]').first()).toBeVisible();

    // 3. Tab 3: Variables
    await tabs.filter({ hasText: /^Variables/i }).first().click();
    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.fill('departamento');
    }
    expect(
      await page.locator('main a[href*="/paquetes/"]').count()
    ).toBeGreaterThanOrEqual(2);

    // 4. Tab 4: Mapa de cruces
    await tabs.filter({ hasText: /Mapa de cruces/i }).first().click();
    await assertZeroLayer1Jargon(page, 'J10:cruces');

    // 5. Inspect Department 02 (La Paz) Shared Entity Coverage Matrix
    await gotoApp(page, '/paquetes/ine-dpa/departamentos/02', { baseURL });
    await assertInstitutionalPortalShell(page, 'J10:dept02');
    expect(await page.locator('main a[href*="/views/"]').count()).toBeGreaterThanOrEqual(1);

    const coveredHrefs = await page
      .locator('main a[href*="/paquetes/"]')
      .evaluateAll((els) =>
        Array.from(
          new Set(
            els
              .map((a) => a.getAttribute('href') || '')
              .filter((h) => /\/paquetes\/[^/]+\/(?!views\/)[^?#]+/.test(h))
          )
        )
      );
    expect(coveredHrefs.length).toBeGreaterThanOrEqual(2);

    // 6. Traverse into covered dataset and Public Institution INE Shared Entity Sheet
    await gotoApp(page, coveredHrefs[0], { baseURL });
    await assertInstitutionalPortalShell(page, 'J10:covered-node');
    await expect(page.locator('h1')).toHaveCount(1);

    await gotoApp(page, fixtures.sharedInstitutionRoute, { baseURL });
    await assertInstitutionalPortalShell(page, 'J10:institution-ine');
    await expect(page.locator('main')).toContainText(/INE|Estad[ií]stica/i);

    // 7. Strict 0 KB WASM across the entire cross-package analysis flow
    guard.assertCleanEditorialSurface('T4-J10');
  });
});
