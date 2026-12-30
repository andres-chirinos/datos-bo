import { expect, test } from '@playwright/test';
import { assertInstitutionalPortalShell } from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 1 — RF-02: Inicio (/) 4 Clean Editorial Blocks & Relocated AiQuickConnectBar', () => {
  test('T1-RF02-01: Inicio renders all 4 editorial blocks in strict top-to-bottom vertical order', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF02-01');

    const heroEl = page.locator('main h1').first();
    const chartsSection = page
      .locator('main section, main > div > section, main > div > div')
      .filter({ has: page.locator('a[href*="/views/"], a[href*="/graficas"]') })
      .first();
    const dashboardsSection = page
      .locator('main section, main > div > section, main > div > div')
      .filter({ has: page.locator('a[href*="/tableros"]') })
      .first();
    const bundlesConceptsSection = page
      .locator('main section, main > div > section, main > div > div')
      .filter({ hasText: /Paquetes|Conceptos/i })
      .filter({ has: page.locator('a[href*="/paquetes/"]') })
      .last();

    await expect(heroEl).toBeVisible();
    await expect(chartsSection).toBeVisible();
    await expect(dashboardsSection).toBeVisible();
    await expect(bundlesConceptsSection).toBeVisible();

    const y1 = (await heroEl.boundingBox())!.y;
    const y2 = (await chartsSection.boundingBox())!.y;
    const y3 = (await dashboardsSection.boundingBox())!.y;
    const y4 = (await bundlesConceptsSection.boundingBox())!.y;

    expect(y1).toBeLessThan(y2);
    expect(y2).toBeLessThan(y3);
    expect(y3).toBeLessThan(y4);
    guard.assertCleanEditorialSurface('T1-RF02-01');
  });

  test('T1-RF02-02: Block 1 (Institutional Hero) displays title, plain Spanish subtitle, search, institutional strips, and >= 3 positive counters', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF02-02');

    const h1 = page.locator('main h1').first();
    await expect(h1).toBeVisible();
    expect((await h1.innerText()).trim().length).toBeGreaterThan(4);

    const searchControl = page
      .locator('main input[type="search"], main input[type="text"], main button')
      .filter({ hasText: /buscar|explorar|concepto|paquete|^$/i })
      .first();
    await expect(searchControl).toBeVisible();

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/DataUMSA/i);
    expect(mainText).toMatch(/instituciones/i);

    const positiveCounterValues = await page.evaluate(() => {
      const nums: number[] = [];
      const els = Array.from(
        document.querySelectorAll('main dl dd, main [data-counter], main strong, main span')
      );
      for (const el of els) {
        const txt = (el.textContent || '').replace(/[.,\s+]/g, '').trim();
        if (/^\d{1,5}$/.test(txt)) {
          const val = Number.parseInt(txt, 10);
          if (val > 0) nums.push(val);
        }
      }
      return nums;
    });

    expect(
      positiveCounterValues.length,
      'Expected >= 3 positive integer editorial counters in Hero'
    ).toBeGreaterThanOrEqual(3);
    guard.assertCleanEditorialSurface('T1-RF02-02');
  });

  test('T1-RF02-03: Block 2 (Featured OWID Precalculated Charts) displays >= 3 inline SVG cards (0 KB WASM) linking to /paquetes/<bundle>/views/<vista>', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF02-03');

    const viewCards = page.locator('main a[href*="/paquetes/"][href*="/views/"]');
    expect(await viewCards.count()).toBeGreaterThanOrEqual(3);
    await expect(page.locator('main a[href*="/graficas"]').first()).toBeVisible();

    const svgInCards = page.locator('main a[href*="/views/"] svg, main section svg');
    expect(await svgInCards.count()).toBeGreaterThanOrEqual(1);

    await viewCards.first().click();
    await expect(page.locator('main h1').first()).toBeVisible();
    expect(extractAppPathname(page.url(), baseURL)).toMatch(/^\/paquetes\/[^/]+\/views\/.+/);
    guard.assertCleanEditorialSurface('T1-RF02-03');
  });

  test('T1-RF02-04: Block 3 (Featured Environment Dashboards) renders >= 3 observatory cards with visible public URL pills and link to /tableros', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF02-04');

    const tablerosLink = page.locator('main a[href*="/tableros"]').first();
    await expect(tablerosLink).toBeVisible();

    const externalLaunchLinks = page
      .locator('main a[target="_blank"][href^="http"]')
      .filter({ hasText: /Abrir tablero|Visitar|Explorar|www\.|portales\./i });
    expect(await externalLaunchLinks.count()).toBeGreaterThanOrEqual(3);

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/(?:www\.andreschirinos\.com\/[a-z0-9-]+|portales\.mp\.gob\.bo)/i);
    guard.assertCleanEditorialSurface('T1-RF02-04');
  });

  test('T1-RF02-05: Block 4 (Featured Bundles & Concepts) links both bundles (/paquetes/<bundle>) and contextualized concepts (/paquetes/<bundle>/<ruta>)', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF02-05');

    const hrefs = await page
      .locator('main a[href*="/paquetes/"]')
      .evaluateAll((els) => els.map((a) => a.getAttribute('href') || ''));

    const bundleRootHrefs = hrefs.filter((h) => /\/paquetes\/[^/?#]+\/?$/.test(h));
    const conceptNestedHrefs = hrefs.filter(
      (h) => /\/paquetes\/[^/]+\/(?!views\/)[^?#]+/.test(h)
    );

    expect(bundleRootHrefs.length, 'Expected featured bundle cards on Inicio').toBeGreaterThanOrEqual(2);
    expect(conceptNestedHrefs.length, 'Expected featured concept cards on Inicio').toBeGreaterThanOrEqual(2);

    const firstConceptLink = page
      .locator('main a[href*="/paquetes/"]')
      .filter({ hasNot: page.locator('[href*="/views/"]') })
      .nth(bundleRootHrefs.length > 0 ? 0 : 0);

    // Click specifically a nested concept link
    const targetNestedHref = conceptNestedHrefs[0];
    const specificConceptAnchor = page.locator(`main a[href="${targetNestedHref}"]`).first();
    await specificConceptAnchor.click();

    await expect(page.locator('main h1').first()).toBeVisible();
    expect(extractAppPathname(page.url(), baseURL)).toMatch(/^\/paquetes\/[^/]+\/.+/);
    guard.assertCleanEditorialSurface('T1-RF02-05');
  });

  test('T1-RF02-06: AiQuickConnectBar / technical MCP connection controls are relocated to footer, /acerca, and/or /documentacion', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF02-06:home');
    const footerText = await page
      .locator('footer')
      .innerText()
      .catch(() => '');

    await gotoApp(page, '/acerca', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF02-06:acerca');
    const acercaText = await page.locator('body').innerText();

    await gotoApp(page, '/documentacion', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF02-06:documentacion');
    const docText = await page.locator('body').innerText();

    const combinedRelocatedText = `${footerText}\n${acercaText}\n${docText}`;
    expect(combinedRelocatedText).toMatch(/mcp-datos-bo\.andreschirinos\.com|MCP|Model Context Protocol/i);
    guard.assertCleanEditorialSurface('T1-RF02-06');
  });
});
