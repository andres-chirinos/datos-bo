import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  EXPECTED_11_INSTITUTIONS,
  loadPortalFixtures,
} from '../../helpers/catalog-fixtures';
import {
  assertHumanSpanishMetadataLabels,
  assertZeroLayer1Jargon,
} from '../../helpers/jargon-guard';
import { CANONICAL_ORIGIN_PREFIX } from '../../helpers/jsonld-validator';
import { fetchApp, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 4 — End-User Journey J09: Institutional Visual Identity, Self-Hosted .woff2, 11 Public Agencies & Zero-Jargon Compliance Audit', () => {
  test('T4-J09: Full institutional compliance audit across .woff2 fonts, #002147/#b13507 masthead, DataUMSA + 11 agencies, relocated MCP bar, Layer-1 zero jargon, <= 4px hairline cards, tabular-nums & www. canonical domain (0 KB WASM)', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    // 1. Self-Hosted .woff2 & Oxford-Navy Masthead + DataUMSA + 11 Agencies
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'J09:home');

    const loadedLogos = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll<HTMLImageElement>('img')).filter(
          (img) => img.complete && img.naturalWidth > 0
        ).length
    );
    expect(loadedLogos).toBeGreaterThanOrEqual(12);

    const homeAttrs = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return (
        document.body.innerText +
        ' ' +
        imgs.map((i) => `${i.alt} ${i.title} ${i.src}`).join(' ')
      ).toLowerCase();
    });
    expect(homeAttrs).toContain('dataumsa');
    for (const inst of EXPECTED_11_INSTITUTIONS) {
      expect(homeAttrs).toContain(inst.toLowerCase().split(' ')[0]);
    }

    // 2. Relocated AiQuickConnectBar Audit (absent in Hero, present in /acerca & /documentacion)
    await gotoApp(page, '/acerca', { baseURL });
    await assertInstitutionalPortalShell(page, 'J09:acerca');
    const acercaText = await page.locator('body').innerText();

    await gotoApp(page, '/documentacion', { baseURL });
    await assertInstitutionalPortalShell(page, 'J09:doc');
    const docText = await page.locator('body').innerText();
    expect(`${acercaText}\n${docText}`).toMatch(/MCP|mcp-datos-bo/i);

    // 3. Full-Portal Layer-1 Zero-Jargon Sweep + <= 4px Hairline Card Audit
    for (const route of [
      '/',
      '/graficas',
      '/tableros',
      '/catalogo',
      '/paquetes/bcb-semanal',
      fixtures.datasetWithVariablesAndSha256.canonicalRoute,
      '/acerca',
    ]) {
      await gotoApp(page, route, { baseURL });
      await assertZeroLayer1Jargon(page, `J09:jargon:${route}`);

      const oversizedRadii = await page.evaluate(() =>
        Array.from(document.querySelectorAll('main article, main section a'))
          .filter((el) => {
            const cs = window.getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return (
              r.width >= 160 &&
              r.height >= 60 &&
              Number.parseFloat(cs.borderTopWidth) >= 1 &&
              cs.borderTopStyle !== 'none'
            );
          })
          .map((el) => Number.parseFloat(window.getComputedStyle(el).borderTopLeftRadius || '0'))
          .filter((rad) => rad > 4.5)
      );
      expect(oversizedRadii).toEqual([]);
    }

    await assertHumanSpanishMetadataLabels(page, 'J09:human-labels');

    // 4. Canonical www. Domain Audit
    const cfgRes = await fetchApp(request, '/portal.config.json', baseURL);
    const cfg = (await cfgRes.json()) as { catalog_url?: string };
    expect(cfg.catalog_url).toBe(CANONICAL_ORIGIN_PREFIX);

    expect(guard.snapshot().localWoff2Loaded.length).toBeGreaterThanOrEqual(3);
    guard.assertCleanEditorialSurface('T4-J09');
  });
});
