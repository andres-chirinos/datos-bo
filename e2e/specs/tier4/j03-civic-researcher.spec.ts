import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  loadPortalFixtures,
  openCitationWidget,
  triggerBeforeMatchAndAssertRevealed,
} from '../../helpers/catalog-fixtures';
import { assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 4 — End-User Journey J03: Civic Researcher Studying Concepts in Bundle Context ([popover] Footnotes, Rewritten .md Links, Navbox & Wikidata beforematch)', () => {
  test('T4-J03: /catalogo independent discovery -> 3-Zone Wikipedia article -> [popover] footnote -> rewritten intra-bundle link & navbox -> parent bundle narrative -> Wikidata beforematch -> BibTeX & CSL-JSON (0 KB WASM)', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    // 1. Discover concept independently in /catalogo (default Conceptos tab)
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'J03:catalogo');

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    await searchInput.fill('name_province');
    const targetCard = page
      .locator(
        `main a[href$="${fixtures.conceptWithFootnotesAndMdLinks.canonicalRoute}"]`
      )
      .first();
    await expect(targetCard).toBeVisible();
    await targetCard.click();

    // 2. Verify Zone 1 & Zone 2 Wikipedia discipline
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe(fixtures.conceptWithFootnotesAndMdLinks.canonicalRoute);
    await expect(page.locator('h1')).toHaveCount(1);
    await assertZeroLayer1Jargon(page, 'J03:wiki-article');
    expect(
      await page.locator('main a[href$=".md"], main a[href*=".md#"]').count()
    ).toBe(0);

    // 3. Open native [popover] footnote ([^id]) and close with Escape (0 scroll jump)
    const footnoteBtn = page
      .locator(
        'main button[popovertarget], main button[commandfor], main sup button, main [role="doc-noteref"]'
      )
      .first();
    await expect(footnoteBtn).toBeVisible();
    await footnoteBtn.click();
    await expect(page.locator('[popover]:popover-open').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[popover]:popover-open')).toHaveCount(0);

    // 4. Follow rewritten intra-bundle / parent bundle link and verify full index.md narrative
    const parentBundleLink = page
      .locator(
        `main a[href$="/paquetes/${fixtures.conceptWithFootnotesAndMdLinks.bundleSlug}"]`
      )
      .first();
    await expect(parentBundleLink).toBeVisible();
    await parentBundleLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe(`/paquetes/${fixtures.conceptWithFootnotesAndMdLinks.bundleSlug}`);
    await expect(page.locator('h1')).toHaveCount(1);
    expect((await page.locator('main').innerText()).length).toBeGreaterThan(200);

    // 5. Inspect semantic Concept with aliases + Wikidata Q-ID and trigger beforematch reveal
    await gotoApp(page, fixtures.conceptWithAliases.canonicalRoute, { baseURL });
    await assertInstitutionalPortalShell(page, 'J03:digital-citizenship');
    await expect(page.locator('main')).toContainText('Q131303207');
    await expect(page.locator('main')).toContainText(/Digital citizenship|E-citizenship/i);

    const collapsedPanel = page.locator('main [hidden="until-found"]').first();
    await triggerBeforeMatchAndAssertRevealed(page, collapsedPanel, 'T4-J03');

    // 6. Export BibTeX & CSL-JSON citations
    const citation = await openCitationWidget(page);
    const citText = await citation.innerText();
    expect(citText).toMatch(/BibTeX/i);
    expect(citText).toMatch(/CSL/i);
    expect(citText).toContain('10.5281/zenodo.22986311');

    guard.assertCleanEditorialSurface('T4-J03');
  });
});
