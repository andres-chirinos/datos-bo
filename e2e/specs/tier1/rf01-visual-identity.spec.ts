import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  EXPECTED_11_INSTITUTIONS,
} from '../../helpers/catalog-fixtures';
import { assertHumanSpanishMetadataLabels, assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { fetchApp, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 1 — RF-01: Hybrid Institutional Visual Identity, Self-Hosted .woff2, Canonical www. & Human Layer-1 Labels', () => {
  test('T1-RF01-01: Oxford-navy #002147 masthead with #b13507 terracotta accent rule across /, /catalogo, and /acerca', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    for (const route of ['/', '/catalogo', '/acerca']) {
      const res = await gotoApp(page, route, { baseURL });
      expect(res?.status()).toBe(200);
      await assertInstitutionalPortalShell(page, `T1-RF01-01:${route}`);
    }
    guard.assertCleanEditorialSurface('T1-RF01-01');
  });

  test('T1-RF01-02: DataUMSA academic supporter strip and all 11 public institutions render with loaded logo images', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF01-02');

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).toMatch(/DataUMSA/i);
    expect(bodyText).toMatch(/apoyo y colaboraci[oó]n|instituciones/i);

    const htmlAndAlt = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return {
        allTextAndAttrs:
          (document.body.innerText || '') +
          ' ' +
          imgs.map((img) => `${img.alt} ${img.title} ${img.getAttribute('src') || ''}`).join(' '),
        loadedLogoCount: imgs.filter(
          (img) =>
            img.complete &&
            img.naturalWidth > 0 &&
            /logo|dataumsa|ine|bcb|asfi|anh|agetic|oep|senamhi|fiscalia|economia|cndc|geobolivia/i.test(
              `${img.src} ${img.alt}`
            )
        ).length,
      };
    });

    for (const inst of EXPECTED_11_INSTITUTIONS) {
      expect(
        htmlAndAlt.allTextAndAttrs.toLowerCase(),
        `Expected public institution "${inst}" present on homepage institutional strip`
      ).toContain(inst.toLowerCase().split(' ')[0]);
    }
    expect(
      htmlAndAlt.loadedLogoCount,
      'Expected DataUMSA + 11 public institution logos loaded with naturalWidth > 0'
    ).toBeGreaterThanOrEqual(12);
    guard.assertCleanEditorialSurface('T1-RF01-02');
  });

  test('T1-RF01-03: Self-hosted .woff2 fonts load locally (Playfair Display, Lato, JetBrains Mono) with 0 external font CDN calls', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF01-03');

    const fontAudit = await page.evaluate(async () => {
      if (document.fonts) {
        await document.fonts.ready;
      }
      const h1 = document.querySelector('h1');
      const bodyEl = document.body;
      const monoEl = document.querySelector('code, kbd, pre, [class*="mono"]');
      const registeredFamilies = document.fonts
        ? Array.from(document.fonts).map((f) => f.family.replace(/["']/g, ''))
        : [];
      return {
        h1Font: h1 ? window.getComputedStyle(h1).fontFamily : '',
        bodyFont: bodyEl ? window.getComputedStyle(bodyEl).fontFamily : '',
        monoFont: monoEl ? window.getComputedStyle(monoEl).fontFamily : '',
        registeredFamilies,
      };
    });

    const snap = guard.snapshot();
    expect(
      snap.localWoff2Loaded.length,
      'Expected >= 3 self-hosted .woff2 font files loaded with HTTP 200'
    ).toBeGreaterThanOrEqual(3);
    expect(fontAudit.h1Font).toMatch(/Playfair Display/i);
    expect(fontAudit.bodyFont).toMatch(/Lato/i);
    const allFamilies = `${fontAudit.monoFont} ${fontAudit.registeredFamilies.join(' ')}`;
    expect(allFamilies).toMatch(/JetBrains Mono/i);
    guard.assertCleanEditorialSurface('T1-RF01-03');
  });

  test('T1-RF01-04: Global tabular-nums numeric discipline on Homepage counters, /catalogo counts, and OWID Tabla cells', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    for (const route of [
      '/',
      '/catalogo',
      '/paquetes/bcb-semanal/views/evolucion_rin?tab=tabla',
    ]) {
      await gotoApp(page, route, { baseURL });
      await assertInstitutionalPortalShell(page, `T1-RF01-04:${route}`);

      const hasTabularNums = await page.evaluate(() => {
        const candidates = Array.from(
          document.querySelectorAll('main td, main dd, main span, main strong, main div, main p')
        ).filter((el) => /\d/.test(el.textContent || ''));
        return candidates.some((el) => {
          const cs = window.getComputedStyle(el);
          return (
            cs.fontVariantNumeric.includes('tabular-nums') ||
            cs.fontFeatureSettings.includes('tnum')
          );
        });
      });

      expect(
        hasTabularNums,
        `Expected tabular-nums computed style on numeric elements at ${route}`
      ).toBe(true);
    }
    guard.assertCleanEditorialSurface('T1-RF01-04');
  });

  test('T1-RF01-05: InstitutionalLayout hairline card geometry (1px borders, <= 4px sharp radius, no heavy shadows)', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    for (const route of [
      '/',
      '/graficas',
      '/tableros',
      '/catalogo',
      '/acerca',
      '/documentacion',
    ]) {
      await gotoApp(page, route, { baseURL });
      await assertInstitutionalPortalShell(page, `T1-RF01-05:${route}`);

      const cardAudit = await page.evaluate(() => {
        const cards = Array.from(
          document.querySelectorAll('main article, main section a, main [class*="card"]')
        ).filter((el) => {
          const cs = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return (
            rect.width >= 160 &&
            rect.height >= 60 &&
            Number.parseFloat(cs.borderTopWidth) >= 1 &&
            cs.borderTopStyle !== 'none'
          );
        });

        const radii = cards.map((el) =>
          Number.parseFloat(window.getComputedStyle(el).borderTopLeftRadius || '0')
        );
        const widths = cards.map((el) =>
          Number.parseFloat(window.getComputedStyle(el).borderTopWidth || '0')
        );
        const oversizedRadii = radii.filter((r) => r > 4.5);
        return { sampledCount: cards.length, oversizedRadii, has1px: widths.some((w) => w <= 1.5) };
      });

      expect(
        cardAudit.sampledCount,
        `Expected visible bordered surface cards on ${route}`
      ).toBeGreaterThanOrEqual(1);
      expect(cardAudit.has1px).toBe(true);
      expect(
        cardAudit.oversizedRadii,
        `Expected card border-radius <= 4px on ${route}`
      ).toEqual([]);
    }
    guard.assertCleanEditorialSurface('T1-RF01-05');
  });

  test('T1-RF01-06: portal.config.json exposes canonical https://www.andreschirinos.com/datos-bo and Layer-1 shows human Spanish labels', async ({
    page,
    request,
    baseURL,
  }) => {
    const configRes = await fetchApp(request, '/portal.config.json', baseURL);
    expect(configRes.status()).toBe(200);
    const configJson = (await configRes.json()) as { catalog_url?: string };
    expect(configJson.catalog_url).toBe('https://www.andreschirinos.com/datos-bo');

    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/departamentos', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF01-06');
    await assertZeroLayer1Jargon(page, 'T1-RF01-06');
    await assertHumanSpanishMetadataLabels(page, 'T1-RF01-06');
    guard.assertCleanEditorialSurface('T1-RF01-06');
  });
});
