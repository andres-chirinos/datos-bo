import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  loadPortalFixtures,
  openOmnibox,
} from '../../helpers/catalog-fixtures';
import { assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 4 — End-User Journey J02: Municipal Policy Planner (Cold 020101 404.html SPA Load + 339-Municipality Choropleth + ⌘K Entity Switching)', () => {
  test('T4-J02: Cold load /paquetes/ine-dpa/municipios/020101 -> Infobox & coverage matrix -> 339-muni choropleth -> ⌘K accent-folded switch to 050101 Potosí -> parent Department 05 (0 KB WASM)', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    // 1. Cold SPA fallback load of Municipality 020101 (Nuestra Señora de La Paz)
    await gotoApp(page, fixtures.coldLoadMunicipality.route, { baseURL });
    await assertInstitutionalPortalShell(page, 'J02:muni-020101');
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/municipios/020101');

    // 2. Audit Municipal Infobox & Layer-1 human labels
    await assertZeroLayer1Jargon(page, 'J02:muni-020101-jargon');
    const muniText = await page.locator('main').innerText();
    expect(muniText).toContain('020101');
    expect(muniText).toMatch(/La Paz/i);
    await expect(
      page.locator('main a[href$="/paquetes/ine-dpa/departamentos/02"]').first()
    ).toBeVisible();

    // 3. Audit Entity Dataset Coverage Matrix
    expect(
      await page.locator('main a[href*="/paquetes/"]').count()
    ).toBeGreaterThanOrEqual(2);

    // 4. Inspect 339-Municipality Real Choropleth Map
    await gotoApp(page, `${fixtures.municipalityMapView.canonicalRoute}?tab=mapa`, {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'J02:muni-choropleth');
    const mapaPanel = page.locator('[role="tabpanel"]:not([hidden])').first();
    expect(await mapaPanel.locator('svg path[d]').count()).toBeGreaterThanOrEqual(339);
    expect(await mapaPanel.locator('svg circle').count()).toBe(0);

    // 5. Switch Municipality via ⌘K Omnibox using accent-folded query ("050101" / "potosi")
    const dialog = await openOmnibox(page, 'keyboard');
    const input = dialog.locator('input').first();
    await input.fill('potosi');
    await expect.poll(async () => dialog.innerText()).toMatch(/Potos[ií]/i);

    await input.fill('050101');
    await expect.poll(async () => dialog.innerText()).toMatch(/050101|Potos[ií]/i);

    const potosiMuniOption = dialog
      .locator('a[href*="/municipios/050101"], button, [role="option"]')
      .filter({ hasText: /050101|Potos[ií]/i })
      .first();
    await potosiMuniOption.click();

    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/municipios/050101');
    await expect(page.locator('main')).toContainText('050101');

    // 6. Traverse up to parent Department 05 (Potosí) Shared Entity Sheet
    const dept05Link = page
      .locator('main a[href$="/paquetes/ine-dpa/departamentos/05"]')
      .first();
    await expect(dept05Link).toBeVisible();
    await dept05Link.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/departamentos/05');
    await expect(page.locator('main h1').first()).toContainText(/Potos[ií]/i);

    // 7. Strict 0 KB WASM & 0 errors throughout
    guard.assertCleanEditorialSurface('T4-J02');
  });
});
