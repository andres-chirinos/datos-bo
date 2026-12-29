import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  WIKIDATA_BOX_HEADING_RES,
} from '../../helpers/catalog-fixtures';
import { assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { CANONICAL_ORIGIN_PREFIX } from '../../helpers/jsonld-validator';
import { fetchApp, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-01 Edge & Negative: Zero Font CDNs, Layer-1/2 Jargon Isolation, Zero rounded-xl Drift & Offline Resilience', () => {
  test('T2-RF01-01: Raw HTML <head> and runtime network across /, /graficas, /catalogo, /acerca make 0 Google Fonts or third-party CDN requests', async ({
    page,
    request,
    baseURL,
  }) => {
    const rawHome = await fetchApp(request, '/', baseURL);
    expect(rawHome.status()).toBe(200);
    const html = await rawHome.text();
    expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/i);

    const guard = WasmAndNetworkGuard.attach(page);
    for (const route of ['/', '/graficas', '/catalogo', '/acerca']) {
      await gotoApp(page, route, { baseURL });
      await assertInstitutionalPortalShell(page, `T2-RF01-01:${route}`);
    }
    const snap = guard.snapshot();
    expect(snap.externalCdnHits).toEqual([]);
    expect(snap.localWoff2Loaded.length).toBeGreaterThanOrEqual(3);
    guard.assertCleanEditorialSurface('T2-RF01-01');
  });

  test('T2-RF01-02: Layer-1 Forbidden Jargon Scanner finds 0 raw ODKN/DSSE/ODRL/TLP:CLEAR/L0-L3/drift_status/bbox tokens on /, /graficas, /tableros, /catalogo', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    for (const route of ['/', '/graficas', '/tableros', '/catalogo']) {
      await gotoApp(page, route, { baseURL });
      await assertZeroLayer1Jargon(page, `T2-RF01-02:${route}`);
    }
    guard.assertCleanEditorialSurface('T2-RF01-02');
  });

  test('T2-RF01-03: Strict Layer-1 vs Layer-2 isolation on /paquetes/ine-dpa/departamentos (0 TLP:CLEAR or -69.64 in Layer 1, technical bbox preserved in Layer-2 Box 4)', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/departamentos', { baseURL });
    await assertZeroLayer1Jargon(page, 'T2-RF01-03:layer1');

    const infoboxText = await page.locator('main aside').last().innerText();
    expect(infoboxText).not.toMatch(/TLP\s*:\s*CLEAR/i);
    expect(infoboxText).not.toContain('-69.64');

    // Expand Layer-2 Wikidata Box 4 (Procedencia institucional, calidad, coordenadas técnicas...)
    const box4Toggle = page
      .locator('main summary, main button, main h2, main h3')
      .filter({ hasText: WIKIDATA_BOX_HEADING_RES[4] })
      .first();
    await expect(box4Toggle).toBeVisible();
    await box4Toggle.click();

    const fullMainText = await page.locator('main').innerText();
    expect(fullMainText).toMatch(/-69\.64|coordenadas|bbox|TLP|firma|licencia/i);
    guard.assertCleanEditorialSurface('T2-RF01-03');
  });

  test('T2-RF01-04: Zero rounded-xl / rounded-2xl (>= 12px border-radius) style drift on /acerca, /documentacion, and /laboratorio', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    for (const route of ['/acerca', '/documentacion']) {
      await gotoApp(page, route, { baseURL });
      await assertInstitutionalPortalShell(page, `T2-RF01-04:${route}`);

      const drift = await page.evaluate(() => {
        const borderedPanels = Array.from(
          document.querySelectorAll('main section, main article, main div, main aside')
        ).filter((el) => {
          const cs = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return (
            rect.width >= 180 &&
            rect.height >= 60 &&
            Number.parseFloat(cs.borderTopWidth) >= 1 &&
            cs.borderTopStyle !== 'none'
          );
        });
        const roundedXl = borderedPanels
          .map((el) => Number.parseFloat(window.getComputedStyle(el).borderTopLeftRadius || '0'))
          .filter((r) => r >= 12);
        return { count: borderedPanels.length, roundedXl };
      });

      expect(drift.count).toBeGreaterThanOrEqual(1);
      expect(drift.roundedXl, `Detected >= 12px rounded-xl drift on ${route}`).toEqual([]);
    }

    guard.assertCleanEditorialSurface('T2-RF01-04:editorial');

    guard.resetForLaboratorioTransition();
    await gotoApp(page, '/laboratorio', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF01-04:/laboratorio');
    const labRoundedXl = await page.evaluate(() =>
      Array.from(document.querySelectorAll('main section, main article, main div, main aside'))
        .filter((el) => {
          const cs = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return (
            rect.width >= 180 &&
            rect.height >= 60 &&
            Number.parseFloat(cs.borderTopWidth) >= 1 &&
            cs.borderTopStyle !== 'none'
          );
        })
        .map((el) => Number.parseFloat(window.getComputedStyle(el).borderTopLeftRadius || '0'))
        .filter((r) => r >= 12)
    );
    expect(labRoundedXl).toEqual([]);
  });

  test('T2-RF01-05: Zero bare non-www https://andreschirinos.com/datos-bo URLs across portal.config.json, sitemap.xml, llms.txt, and canonical link', async ({
    request,
    baseURL,
  }) => {
    for (const endpoint of ['/portal.config.json', '/sitemap.xml', '/llms.txt', '/']) {
      const res = await fetchApp(request, endpoint, baseURL);
      expect(res.status(), `Expected HTTP 200 for ${endpoint}`).toBe(200);
      const raw = await res.text();
      expect(raw).toContain(CANONICAL_ORIGIN_PREFIX);
      expect(raw).not.toContain('https://andreschirinos.com/datos-bo');
    }
  });

  test('T2-RF01-06: Aborting all external third-party https:// requests leaves / and /catalogo 100% intact with local fonts and 12 loaded institutional logos', async ({
    page,
    baseURL,
  }) => {
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/i, (route) => route.abort());
    const guard = WasmAndNetworkGuard.attach(page, { ignoreAbortedThirdParty: true });

    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF01-06:home');

    const loadedLogos = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll<HTMLImageElement>('img')).filter(
          (img) => img.complete && img.naturalWidth > 0
        ).length
    );
    expect(loadedLogos).toBeGreaterThanOrEqual(12);

    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF01-06:catalogo');
    expect(guard.snapshot().localWoff2Loaded.length).toBeGreaterThanOrEqual(3);
    expect(guard.snapshot().pageErrors).toEqual([]);
  });
});
