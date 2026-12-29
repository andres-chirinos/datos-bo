import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  loadPortalFixtures,
  WIKIDATA_BOX_HEADING_RES,
} from '../../helpers/catalog-fixtures';
import {
  assertHumanSpanishMetadataLabels,
  assertZeroLayer1Jargon,
} from '../../helpers/jargon-guard';
import { assertStaticShellHydrationParity } from '../../helpers/jsonld-validator';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 3 — Pairwise: Legacy Redirects × Wikipedia Footnotes/Rewriting × Static Shell Hydration Parity × Layer-1/2 Jargon Isolation (T3-23..T3-28)', () => {
  test('T3-23: RF-04 × RF-10 × RF-09 — Legacy #/concepto & /concepto Redirects × Wikipedia Breadcrumbs/Navbox × Rewritten .md Links', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    for (const legacyRoute of [
      fixtures.conceptWithFootnotesAndMdLinks.legacyHashRoute,
      fixtures.conceptWithFootnotesAndMdLinks.legacyFlatRoute,
    ]) {
      await gotoApp(page, legacyRoute, { baseURL });
      await expect
        .poll(() => extractAppPathname(page.url(), baseURL))
        .toBe(fixtures.conceptWithFootnotesAndMdLinks.canonicalRoute);
      expect(new URL(page.url()).hash).toBe('');
    }

    await assertInstitutionalPortalShell(page, 'T3-23');
    expect(
      await page.locator('main a[href$=".md"], main a[href*=".md#"]').count()
    ).toBe(0);

    const siblingOrParent = page
      .locator(
        `main a[href*="/paquetes/${fixtures.conceptWithFootnotesAndMdLinks.bundleSlug}"]`
      )
      .first();
    await expect(siblingOrParent).toBeVisible();
    await siblingOrParent.click();
    await expect(page.locator('h1')).toHaveCount(1);
    guard.assertCleanEditorialSurface('T3-23');
  });

  test('T3-24: RF-04 × RF-03 × RF-07 — Legacy Query-Preserving Redirects (#/buscador?q=censo, #/fuentes, #/variables, #/concepto/<bundle>:views/<vista>)', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/#/buscador?q=censo', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/catalogo');
    expect(page.url()).toMatch(/censo/i);

    await gotoApp(page, '/#/fuentes', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/catalogo');
    expect(new URL(page.url()).search).toMatch(/tab=paquetes/i);

    await gotoApp(page, '/#/variables', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/catalogo');
    expect(new URL(page.url()).search).toMatch(/tab=variables/i);

    await gotoApp(page, `/#/concepto/${fixtures.timeSeriesView.nodeKey}`, {
      baseURL,
    });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe(fixtures.timeSeriesView.canonicalRoute);
    await expect(page.getByRole('tablist').first()).toBeVisible();
    guard.assertCleanEditorialSurface('T3-24');
  });

  test('T3-25: RF-10 × RF-12 — Wikipedia Interactive [popover] Footnotes [^id] × sources[] Bibliography & 68ch Prose Discipline', async ({
    page,
    request,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(
      page,
      fixtures.conceptWithFootnotesAndMdLinks.canonicalRoute,
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T3-25');
    await expect(page.locator('h1')).toHaveCount(1);

    const pWidth = await page
      .locator('main article p, main p')
      .first()
      .evaluate((p) => p.getBoundingClientRect().width);
    expect(pWidth).toBeLessThanOrEqual(840);

    const footnoteBtn = page
      .locator(
        'main button[popovertarget], main button[commandfor], main sup button, main [role="doc-noteref"]'
      )
      .first();
    await footnoteBtn.scrollIntoViewIfNeeded();
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await footnoteBtn.click();

    const pop = page.locator('[popover]:popover-open').first();
    await expect(pop).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[popover]:popover-open')).toHaveCount(0);
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThan(20);
    guard.assertCleanEditorialSurface('T3-25');
  });

  test('T3-26: RF-05 × RF-10 × RF-09 — Static HTML Shell JSON-LD (0 JS) × Live Hydrated React SPA Parity Across Bundle, Dataset, Concept & Department 02', async ({
    page,
    request,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await assertStaticShellHydrationParity(
      request,
      page,
      '/paquetes/ine-dpa',
      'bundle',
      '/paquetes/ine-dpa',
      baseURL
    );
    await assertStaticShellHydrationParity(
      request,
      page,
      '/paquetes/bcb-semanal/dataset',
      'dataset',
      '/paquetes/bcb-semanal/dataset',
      baseURL
    );
    await assertStaticShellHydrationParity(
      request,
      page,
      '/paquetes/agetic-data/concepts/digital_citizenship',
      'concept',
      '/paquetes/agetic-data/concepts/digital_citizenship',
      baseURL
    );
    await assertStaticShellHydrationParity(
      request,
      page,
      '/paquetes/ine-dpa/departamentos/02',
      'department',
      '/paquetes/ine-dpa/departamentos/02',
      baseURL
    );

    guard.assertCleanEditorialSurface('T3-26');
  });

  test('T3-27: RF-01 × RF-10 — Layer-1 Zero-Jargon Guard × Layer-2 Wikidata Box 4 Technical Governance Metadata Isolation', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(
      page,
      fixtures.datasetWithVariablesAndSha256.canonicalRoute,
      { baseURL }
    );
    await assertZeroLayer1Jargon(page, 'T3-27:layer1');
    await assertHumanSpanishMetadataLabels(page, 'T3-27:human-labels');

    const box4Toggle = page
      .locator('main summary, main button, main h2, main h3')
      .filter({ hasText: WIKIDATA_BOX_HEADING_RES[4] })
      .first();
    await expect(box4Toggle).toBeVisible();
    await box4Toggle.click();

    const expandedText = await page.locator('main').innerText();
    expect(expandedText).toMatch(/Licencia|Procedencia|-69\.64|TLP|firma|calidad/i);
    guard.assertCleanEditorialSurface('T3-27');
  });

  test('T3-28: RF-01 × RF-07 × RF-12 — Hybrid Institutional Identity + Self-Hosted .woff2 + <= 4px Hairline Cards + tabular-nums × Dual Viewports (1440x900 & 390x844)', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of [
        '/',
        '/graficas',
        '/acerca',
        fixtures.conceptWithAliases.canonicalRoute,
      ]) {
        await gotoApp(page, route, { baseURL });
        await assertZeroHorizontalOverflow(page, `T3-28:${vp.width}:${route}`);
      }
    }

    expect(guard.snapshot().localWoff2Loaded.length).toBeGreaterThanOrEqual(3);
    guard.assertCleanEditorialSurface('T3-28');
  });
});
