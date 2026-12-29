import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  loadPortalFixtures,
  openOmnibox,
  triggerBeforeMatchAndAssertRevealed,
  WIKIDATA_BOX_HEADING_RES,
} from '../../helpers/catalog-fixtures';
import { scanVisibleLayer1Jargon } from '../../helpers/jargon-guard';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 3 — Pairwise: Omnibox ⌘K × Shared Entities × 3-Zone Wikipedia & Wikidata hidden="until-found" (T3-01..T3-06)', () => {
  test('T3-01: RF-11 × RF-04 × RF-12 — Omnibox ⌘K × Shared Municipality 020101 × 0 KB WASM & Zero Scroll-Jump', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-01');

    await page.evaluate(() => window.scrollTo(0, 260));
    const scrollBefore = await page.evaluate(() => window.scrollY);

    const dialog = await openOmnibox(page, 'keyboard');
    expect(await dialog.getAttribute('closedby')).toBe('any');
    expect(await dialog.evaluate((el) => el.matches(':modal'))).toBe(true);
    expect(
      await page.evaluate(() => window.getComputedStyle(document.body).position)
    ).not.toBe('fixed');
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThan(20);

    const input = dialog.locator('input').first();
    await input.fill('020101');
    await expect.poll(async () => dialog.innerText()).toMatch(/020101|La Paz/i);
    expect(await dialog.innerText()).toMatch(/ine-dpa|Municipio/i);

    const item = dialog
      .locator('a[href*="/municipios/020101"], button, [role="option"]')
      .filter({ hasText: /020101|La Paz/i })
      .first();
    await item.click();

    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/municipios/020101');
    await expect(page.locator('main')).toContainText('020101');
    guard.assertCleanEditorialSurface('T3-01');
  });

  test('T3-02: RF-11 × RF-10 × RF-12 — Omnibox Accent-Folded Alias Search × 3-Zone Wikipedia Concept × Wikidata hidden="until-found" beforematch', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });

    const dialog = await openOmnibox(page, 'button');
    await dialog.locator('input').first().fill(fixtures.conceptWithAliases.unaccentedSearchTerm);
    await expect
      .poll(async () => dialog.innerText())
      .toMatch(/Ciudadan[ií]a Digital/i);

    const conceptChoice = dialog
      .locator('a, button, [role="option"]')
      .filter({ hasText: /Ciudadan[ií]a Digital/i })
      .first();
    await conceptChoice.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe(fixtures.conceptWithAliases.canonicalRoute);

    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('main')).toContainText(/Digital citizenship|E-citizenship/i);

    const collapsedBox = page.locator('main [hidden="until-found"]').first();
    await triggerBeforeMatchAndAssertRevealed(page, collapsedBox, 'T3-02');
    guard.assertCleanEditorialSurface('T3-02');
  });

  test('T3-03: RF-11 × RF-08 × RF-01 — Omnibox closedby="any" Light-Dismiss & Escape × /tableros Search × Layer-1 Zero-Jargon', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/tableros', { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-03');

    const dialog = await openOmnibox(page, 'button');
    await dialog.locator('input').first().fill('obscd');
    await expect.poll(async () => dialog.innerText()).toMatch(/obscd|Seguridad/i);

    const jargonResult = await scanVisibleLayer1Jargon(page);
    expect(jargonResult.violations).toEqual([]);

    // Outside click light-dismiss
    await page.mouse.click(6, 6);
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    // Reopen and dismiss via Escape
    await openOmnibox(page, 'button');
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    guard.assertCleanEditorialSurface('T3-03');
  });

  test('T3-04: RF-11 × RF-07 × RF-06 — Omnibox OWID Chart Search × Bundle-Scoped 5-Tab OWID View × 0 KB WASM', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/acerca', { baseURL });

    const dialog = await openOmnibox(page, 'keyboard');
    await dialog.locator('input').first().fill(fixtures.timeSeriesView.title.slice(0, 18));
    await expect.poll(async () => dialog.innerText()).toMatch(/Reservas/i);

    const chartChoice = dialog
      .locator('a[href*="/views/"], button, [role="option"]')
      .filter({ hasText: /Reservas/i })
      .first();
    await chartChoice.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toMatch(/^\/paquetes\/[^/]+\/views\/.+/);
    await expect(page.getByRole('tablist').first()).toBeVisible();
    expect(await page.locator('[role="tabpanel"][hidden="until-found"]').count()).toBe(4);
    guard.assertCleanEditorialSurface('T3-04');
  });

  test('T3-05: RF-11 × RF-10 × RF-09 — Department 02 Coverage Matrix -> Dataset Box 3 Open -> Parent Bundle Breadcrumb', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/departamentos/02', { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-05:dept02');

    const datasetLink = page
      .locator('main a[href*="/paquetes/"][href*="dataset"]')
      .first();
    await expect(datasetLink).toBeVisible();
    await datasetLink.click();

    await assertInstitutionalPortalShell(page, 'T3-05:dataset');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('main')).toContainText(WIKIDATA_BOX_HEADING_RES[3]);
    expect(await page.locator('main [hidden="until-found"]').count()).toBeGreaterThanOrEqual(3);

    const currentPath = extractAppPathname(page.url(), baseURL);
    const parentSlug = currentPath.split('/')[2];
    const parentCrumb = page.locator(`main a[href$="/paquetes/${parentSlug}"]`).first();
    await expect(parentCrumb).toBeVisible();
    await parentCrumb.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe(`/paquetes/${parentSlug}`);
    guard.assertCleanEditorialSurface('T3-05');
  });

  test('T3-06: RF-11 × RF-07 × RF-12 — Shared Entity OWID Gallery × OWID View Deep-Link × Mobile 390x844 Zero Overflow', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/departamentos/02', { baseURL });
    await assertZeroHorizontalOverflow(page, 'T3-06:dept02');

    const owidCard = page.locator('main a[href*="/views/"]').first();
    await expect(owidCard).toBeVisible();
    await owidCard.click();

    await expect(page.getByRole('tablist').first()).toBeVisible();
    await assertZeroHorizontalOverflow(page, 'T3-06:owid-mobile');
    guard.assertCleanEditorialSurface('T3-06');
  });
});
