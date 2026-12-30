import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  triggerBeforeMatchAndAssertRevealed,
  WIKIDATA_BOX_HEADING_RES,
} from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-10 Edge & Negative: Wikidata hidden="until-found" beforematch, Heading Deduplication, Link Rewriting & Popover Zero Scroll-Jump', () => {
  test('T2-RF10-01: Dispatching beforematch on SHA-256 digest inside collapsed [hidden="until-found"] Wikidata Box 2 auto-expands Box 2', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/departamentos', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF10-01');

    const hiddenShaPanel = page
      .locator('main [hidden="until-found"]')
      .filter({ hasText: /8016640f/i })
      .first();

    await triggerBeforeMatchAndAssertRevealed(
      page,
      hiddenShaPanel,
      'T2-RF10-01:box2-sha256'
    );
    await expect(page.locator('main')).toContainText('8016640f');
    guard.assertCleanEditorialSurface('T2-RF10-01');
  });

  test('T2-RF10-02: Strict single-<h1> deduplication holds even when frontmatter title differs slightly from Markdown leading # Heading', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    for (const route of [
      '/paquetes/ine-dpa/departamentos',
      '/paquetes/datos-gob-bo/classifications/entidades_publicas',
    ]) {
      await gotoApp(page, route, { baseURL });
      await assertInstitutionalPortalShell(page, `T2-RF10-02:${route}`);
      await expect(page.locator('h1')).toHaveCount(1);
    }
    guard.assertCleanEditorialSurface('T2-RF10-02');
  });

  test('T2-RF10-03: Sibling .md links, parent ../index.md links, #anchor ToC links, and external https://wikidata.org links resolve accurately', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/meteorologia-bolivia/variables/name_province', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T2-RF10-03');

    expect(
      await page.locator('main a[href$=".md"], main a[href*=".md#"]').count()
    ).toBe(0);

    const parentBundleAnchor = page
      .locator('main article a[href$="/paquetes/meteorologia-bolivia"], main a[href$="/paquetes/meteorologia-bolivia"]')
      .first();
    await expect(parentBundleAnchor).toBeVisible();

    await gotoApp(page, '/paquetes/agetic-data/concepts/digital_citizenship', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T2-RF10-03:wikidata-ext');
    const wikidataAnchors = page.locator('main a[href*="wikidata.org/"]');
    expect(await wikidataAnchors.count()).toBeGreaterThanOrEqual(1);

    // Verify in-page #anchor ToC click does not navigate away from concept route
    const tocAnchor = page.locator('main a[href^="#"]').first();
    if (await tocAnchor.isVisible().catch(() => false)) {
      await tocAnchor.click();
      expect(extractAppPathname(page.url(), baseURL)).toBe(
        '/paquetes/agetic-data/concepts/digital_citizenship'
      );
    }
    guard.assertCleanEditorialSurface('T2-RF10-03');
  });

  test('T2-RF10-04: Footnote [popover] dismisses cleanly on Escape and outside click with zero window.scrollY jump', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/meteorologia-bolivia/variables/name_province', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T2-RF10-04');

    const footnoteBtn = page
      .locator(
        'main button[popovertarget], main button[commandfor], main sup button, main [role="doc-noteref"]'
      )
      .first();
    await footnoteBtn.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 120));
    const scrollBefore = await page.evaluate(() => window.scrollY);

    await footnoteBtn.click();
    await expect(page.locator('[popover]:popover-open')).toHaveCount(1);

    await page.keyboard.press('Escape');
    await expect(page.locator('[popover]:popover-open')).toHaveCount(0);

    const scrollAfterEsc = await page.evaluate(() => window.scrollY);
    expect(Math.abs(scrollAfterEsc - scrollBefore)).toBeLessThan(20);

    // Re-open and click outside to verify light-dismiss
    await footnoteBtn.click();
    await expect(page.locator('[popover]:popover-open')).toHaveCount(1);
    await page.mouse.click(8, 8);
    await expect(page.locator('[popover]:popover-open')).toHaveCount(0);
    guard.assertCleanEditorialSurface('T2-RF10-04');
  });

  test('T2-RF10-05: Expanding Wikidata Boxes 2 and 3 on a pure semantic Concept displays clean Spanish empty/not-applicable notices without undefined cells', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/agetic-data/concepts/digital_citizenship', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T2-RF10-05');

    for (const boxNum of [2, 3] as const) {
      const toggle = page
        .locator('main summary, main button, main h2, main h3')
        .filter({ hasText: WIKIDATA_BOX_HEADING_RES[boxNum] })
        .first();
      await expect(toggle).toBeVisible();
      await toggle.click();
    }

    const mainText = await page.locator('main').innerText();
    expect(mainText).not.toMatch(/\bundefined\b/);
    expect(mainText).toMatch(/No aplica|Sin distribuciones|Sin variables|No registra|0\b/i);
    guard.assertCleanEditorialSurface('T2-RF10-05');
  });

  test('T2-RF10-06: Mobile 390x844 on Dataset page with all 4 Wikidata boxes expanded keeps scrollWidth <= 391', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/bcb-semanal/dataset', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF10-06');

    const collapsedPanels = page.locator('main [hidden="until-found"]');
    const collapsedCount = await collapsedPanels.count();
    expect(collapsedCount).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < collapsedCount; i += 1) {
      await triggerBeforeMatchAndAssertRevealed(
        page,
        collapsedPanels.first(),
        `T2-RF10-06:box-${i}`
      );
    }
    await expect(collapsedPanels).toHaveCount(0);

    await assertZeroHorizontalOverflow(page, 'T2-RF10-06:all-boxes-open');
    guard.assertCleanEditorialSurface('T2-RF10-06');
  });
});
