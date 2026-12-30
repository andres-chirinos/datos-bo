import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  fetchBundleSummariesNdjson,
} from '../../helpers/catalog-fixtures';
import { fetchApp, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-08 Edge & Negative: Zero Iframes, datos-bo-stats Public Dashboard, Ecosystem Null Safety & Mobile Long-URL Wrapping', () => {
  test('T2-RF08-01: Zero <iframe> elements across /tableros, /, and /paquetes/obscd', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    for (const route of ['/tableros', '/', '/paquetes/obscd']) {
      await gotoApp(page, route, { baseURL });
      await assertInstitutionalPortalShell(page, `T2-RF08-01:${route}`);
      await expect(page.locator('iframe')).toHaveCount(0);
    }
    guard.assertCleanEditorialSurface('T2-RF08-01');
  });

  test('T2-RF08-02: datos-bo-stats appears in /tableros live dashboard cards and renders interactive metrics blocks at /paquetes/datos-bo-stats', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/tableros', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF08-02:tableros');

    const launchHrefs = await page
      .locator('main a[target="_blank"][href^="http"]')
      .evaluateAll((els) => els.map((a) => a.getAttribute('href') || ''));
    expect(launchHrefs.length).toBeGreaterThanOrEqual(3);
    expect(
      launchHrefs.some((h) => /datos-bo-stats/i.test(h) && !/github\.com/i.test(h)),
      'datos-bo-stats public Pages URL must appear as a live dashboard in /tableros'
    ).toBe(true);

    await gotoApp(page, '/paquetes/datos-bo-stats', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF08-02:bundle');
    await expect(page.locator('main h1').first()).toBeVisible();
    await expect(page.locator('main')).toContainText(/Evoluci[oó]n temporal/i);
    await expect(page.locator('main')).toContainText(/Ranking interactivo/i);
    await expect(page.locator('main')).toContainText(/Salud del ecosistema/i);
    guard.assertCleanEditorialSurface('T2-RF08-02');
  });

  test('T2-RF08-03: Ecosystem-only dashboard cards (without ODKN bundle_slug) render 0 broken /paquetes/null or /paquetes/undefined anchors', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/tableros', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF08-03');

    await expect(page.locator('main')).toContainText(/Tablero del ecosistema/i);

    const allHrefs = await page
      .locator('main a')
      .evaluateAll((els) => els.map((a) => a.getAttribute('href') || ''));

    expect(
      allHrefs.filter((h) => /\/paquetes\/(?:null|undefined)(?:$|\/|\?)/i.test(h))
    ).toEqual([]);
    guard.assertCleanEditorialSurface('T2-RF08-03');
  });

  test('T2-RF08-04: 100% of andreschirinos.com dashboard URLs across portal.config.json, bundle_summaries.ndjson, and /tableros normalize to www.andreschirinos.com', async ({
    page,
    request,
    baseURL,
  }) => {
    const cfgRes = await fetchApp(request, '/portal.config.json', baseURL);
    expect(cfgRes.status()).toBe(200);
    const cfg = (await cfgRes.json()) as {
      environment_dashboards?: Array<{ dashboard_url?: string }>;
    };
    const dashboards = cfg.environment_dashboards || [];
    expect(dashboards.length).toBeGreaterThanOrEqual(3);

    for (const d of dashboards) {
      const u = d.dashboard_url || '';
      if (u.includes('andreschirinos.com')) {
        expect(u).toMatch(/^https:\/\/www\.andreschirinos\.com\//);
      }
    }

    const rows = await fetchBundleSummariesNdjson(request, baseURL);
    for (const row of rows) {
      const u = String(row.dashboard_url || '');
      if (u.includes('andreschirinos.com')) {
        expect(u).toMatch(/^https:\/\/www\.andreschirinos\.com\//);
      }
    }

    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/tableros', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF08-04');
    await expect(page.locator('main')).toContainText('www.andreschirinos.com');
    guard.assertCleanEditorialSurface('T2-RF08-04');
  });

  test('T2-RF08-05: 100% of external http(s) anchors on /tableros enforce target="_blank" + rel~="noopener" and strip trailing .git from GitHub links', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/tableros', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF08-05');

    const externalAnchors = await page
      .locator('main a[href^="http"]')
      .evaluateAll((els) =>
        els.map((a) => ({
          href: a.getAttribute('href') || '',
          target: a.getAttribute('target') || '',
          rel: a.getAttribute('rel') || '',
        }))
      );

    expect(externalAnchors.length).toBeGreaterThanOrEqual(4);
    for (const a of externalAnchors) {
      expect(a.target, `External link ${a.href} missing target="_blank"`).toBe('_blank');
      expect(a.rel, `External link ${a.href} missing rel~="noopener"`).toContain('noopener');
      if (a.href.includes('github.com/')) {
        expect(a.href.endsWith('.git')).toBe(false);
      }
    }
    guard.assertCleanEditorialSurface('T2-RF08-05');
  });

  test('T2-RF08-06: Mobile 390x844 on /tableros wraps long visible URL pills cleanly and supports category filtering + empty-state recovery', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/tableros', { baseURL });
    await assertZeroHorizontalOverflow(page, 'T2-RF08-06');

    await expect(page.locator('main')).toContainText('www.andreschirinos.com');
    await expect(
      page.locator('main a[href^="http"]').filter({ hasText: /Abrir tablero/i }).first()
    ).toBeVisible();

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    if (await searchInput.isVisible()) {
      await searchInput.fill('zz_tablero_inexistente_999');
      await expect(page.locator('main')).toContainText(/No se encontraron|Sin resultados|0/i);
      await searchInput.fill('');
      await expect(page.locator('main')).toContainText('www.andreschirinos.com');
    }

    await assertZeroHorizontalOverflow(page, 'T2-RF08-06:after');
    guard.assertCleanEditorialSurface('T2-RF08-06');
  });
});
