import { expect, test } from '@playwright/test';
import {
  assertZeroHorizontalOverflow,
  EXPECTED_5_TOP_NAV_LABELS,
  getVisiblePrimaryNavTexts,
  loadPortalFixtures,
  openOmnibox,
} from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 4 — End-User Journey J08: Mobile Citizen End-to-End Smartphone Journey (390x844 Touch & Zero Overflow)', () => {
  test('T4-J08: Full smartphone tour at 390x844 across Inicio, 5-entry mobile nav, ⌘K -> Dept 02, OWID 5-tab Mapa & Tabla, Wikipedia [popover] footnote, and /tableros long URLs (0 KB WASM)', async ({
    page,
    request,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    // 1. Mobile Inicio (390x844)
    await gotoApp(page, '/', { baseURL });
    await assertZeroHorizontalOverflow(page, 'J08:home');

    // 2. Mobile 5-Entry Navigation
    const navTexts = await getVisiblePrimaryNavTexts(page);
    expect(navTexts).toEqual([...EXPECTED_5_TOP_NAV_LABELS]);

    // 3. Mobile ⌘K Omnibox -> Department 02
    const dialog = await openOmnibox(page, 'keyboard');
    const dlgBox = await dialog.boundingBox();
    expect(dlgBox).toBeTruthy();
    expect(dlgBox!.width).toBeLessThanOrEqual(391);

    await dialog.locator('input').first().fill('La Paz');
    const dept02Option = dialog
      .locator('a[href$="/paquetes/ine-dpa/departamentos/02"], button, [role="option"]')
      .filter({ hasText: /La Paz/i })
      .first();
    await dept02Option.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/departamentos/02');
    await assertZeroHorizontalOverflow(page, 'J08:dept02');

    // 4. Mobile OWID 5-Tab Bar & Choropleth Mapa
    await gotoApp(page, `${fixtures.departmentMapView.canonicalRoute}?tab=mapa`, {
      baseURL,
    });
    await assertZeroHorizontalOverflow(page, 'J08:owid-mapa');
    expect(
      await page.locator('[role="tabpanel"]:not([hidden]) svg path[d]').count()
    ).toBeGreaterThanOrEqual(9);

    // 5. Mobile OWID Tabla Container Scrolling
    await page.getByRole('tab', { name: /^Tabla$/i }).first().click();
    await assertZeroHorizontalOverflow(page, 'J08:owid-tabla');

    // 6. Mobile 3-Zone Wikipedia Article & [popover] Footnote containment
    await gotoApp(
      page,
      fixtures.conceptWithFootnotesAndMdLinks.canonicalRoute,
      { baseURL }
    );
    await assertZeroHorizontalOverflow(page, 'J08:wiki');

    const footnoteBtn = page
      .locator(
        'main button[popovertarget], main button[commandfor], main sup button, main [role="doc-noteref"]'
      )
      .first();
    await footnoteBtn.scrollIntoViewIfNeeded();
    await footnoteBtn.click();

    const pop = page.locator('[popover]:popover-open').first();
    await expect(pop).toBeVisible();
    const popBox = await pop.boundingBox();
    expect(popBox).toBeTruthy();
    expect(popBox!.x).toBeGreaterThanOrEqual(-2);
    expect(popBox!.x + popBox!.width).toBeLessThanOrEqual(392);
    await page.keyboard.press('Escape');

    // 7. Mobile /tableros Visible URLs
    await gotoApp(page, '/tableros', { baseURL });
    await assertZeroHorizontalOverflow(page, 'J08:tableros');

    guard.assertCleanEditorialSurface('T4-J08');
  });
});
