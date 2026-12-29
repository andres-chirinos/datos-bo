import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  fetchBundleSummariesNdjson,
} from '../../helpers/catalog-fixtures';
import { assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { extractAppPathname, fetchApp, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-09 Edge & Negative: Bundle overview_markdown Frontmatter/Link Hygiene, Optional Section Omission & High-Cardinality Resilience', () => {
  test('T2-RF09-01: Bundle overview_markdown on /paquetes/monitorbolivia and /paquetes/meteorologia-bolivia strips YAML frontmatter and rewrites relative .md links', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    for (const slug of ['monitorbolivia', 'meteorologia-bolivia']) {
      await gotoApp(page, `/paquetes/${slug}`, { baseURL });
      await assertInstitutionalPortalShell(page, `T2-RF09-01:${slug}`);

      const mainText = await page.locator('main').innerText();
      expect(mainText).not.toContain('okf_version:');
      expect(mainText).not.toContain('x-odkn:');
      expect(
        await page.locator('main a[href$=".md"], main a[href*=".md#"]').count()
      ).toBe(0);
    }

    await gotoApp(page, '/paquetes/monitorbolivia', { baseURL });
    const datasetLink = page
      .locator('main a[href$="/paquetes/monitorbolivia/dataset"]')
      .first();
    await expect(datasetLink).toBeVisible();
    await datasetLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/monitorbolivia/dataset');
    guard.assertCleanEditorialSurface('T2-RF09-01');
  });

  test('T2-RF09-02: Active bundle without dashboard_url cleanly omits Environment Dashboard card without broken images or "undefined"', async ({
    page,
    request,
    baseURL,
  }) => {
    const bundleRows = await fetchBundleSummariesNdjson(request, baseURL);
    const cfgRes = await fetchApp(request, '/portal.config.json', baseURL);
    expect(cfgRes.status(), 'Expected HTTP 200 on /portal.config.json').toBe(200);
    const cfg = (await cfgRes.json()) as {
      environment_dashboards?: Array<{ bundle_slug?: string | null; dashboard_url?: string | null }>;
    };
    const envDashSlugs = new Set(
      (cfg.environment_dashboards || [])
        .filter((d) => Boolean(d.dashboard_url) && typeof d.bundle_slug === 'string')
        .map((d) => String(d.bundle_slug))
    );

    const noDashRow = bundleRows.find((row) => {
      const slug = typeof row.bundle_slug === 'string' ? row.bundle_slug : '';
      return (
        slug.length > 0 &&
        slug !== 'datos-bo-stats' &&
        !row.dashboard_url &&
        !envDashSlugs.has(slug)
      );
    });
    expect(
      noDashRow,
      'Expected at least one active bundle without dashboard_url or environment_dashboards[] entry'
    ).toBeDefined();

    const targetSlug = String(noDashRow!.bundle_slug);
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, `/paquetes/${targetSlug}`, { baseURL });
    await assertInstitutionalPortalShell(page, `T2-RF09-02:${targetSlug}`);

    const mainText = await page.locator('main').innerText();
    expect(mainText).not.toMatch(/\bundefined\b|\bnull\b/);
    await expect(
      page.locator('main a').filter({ hasText: /Abrir tablero/i })
    ).toHaveCount(0);

    const brokenImgs = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll<HTMLImageElement>('main img')).filter(
          (img) => !img.complete || img.naturalWidth === 0
        ).length
    );
    expect(brokenImgs).toBe(0);
    guard.assertCleanEditorialSurface('T2-RF09-02');
  });

  test('T2-RF09-03: Bundle without local OWID views (/paquetes/agetic-data) renders populated concept groups cleanly with 0 console errors', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/agetic-data', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF09-03');

    await expect(
      page
        .locator('main a[href$="/paquetes/agetic-data/concepts/digital_citizenship"]')
        .first()
    ).toBeVisible();
    guard.assertCleanEditorialSurface('T2-RF09-03');
  });

  test('T2-RF09-04: High-cardinality federated bundle (/paquetes/snis and /paquetes/ine-data) renders responsively without browser freeze or pageerror', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    for (const slug of ['snis', 'ine-data']) {
      await gotoApp(page, `/paquetes/${slug}`, { baseURL });
      await assertInstitutionalPortalShell(page, `T2-RF09-04:${slug}`);
      await expect(page.locator('main h1').first()).toBeVisible();
      expect(
        await page.locator(`main a[href*="/paquetes/${slug}/"]`).count()
      ).toBeGreaterThanOrEqual(3);
    }
    guard.assertCleanEditorialSurface('T2-RF09-04');
  });

  test('T2-RF09-05: Layer-1 Forbidden Jargon Scanner passes cleanly across /paquetes/ine-dpa and /paquetes/bcb-semanal landing pages', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    for (const route of ['/paquetes/ine-dpa', '/paquetes/bcb-semanal']) {
      await gotoApp(page, route, { baseURL });
      await assertZeroLayer1Jargon(page, `T2-RF09-05:${route}`);
    }
    guard.assertCleanEditorialSurface('T2-RF09-05');
  });

  test('T2-RF09-06: Mobile 390x844 stacks /paquetes/ine-dpa narrative, Infobox, OWID views, and concept directory with 0 horizontal overflow', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa', { baseURL });
    await assertZeroHorizontalOverflow(page, 'T2-RF09-06');

    const deptLink = page
      .locator('main a[href$="/paquetes/ine-dpa/departamentos"]')
      .first();
    await expect(deptLink).toBeVisible();
    guard.assertCleanEditorialSurface('T2-RF09-06');
  });
});
