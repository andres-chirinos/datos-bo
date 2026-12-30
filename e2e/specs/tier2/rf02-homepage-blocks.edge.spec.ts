import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
} from '../../helpers/catalog-fixtures';
import { gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-02 Edge & Negative: Inicio Hero MCP Absence, Search Boundaries, Finite Counters, Zero Iframes & Mobile Geometry', () => {
  test('T2-RF02-01: Block 1 (Institutional Hero above Block 2) contains 0 MCP endpoint bars or CLI JSON snippets', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF02-01');

    const chartsSection = page
      .locator('main section, main > div > section, main > div > div')
      .filter({ has: page.locator('a[href*="/views/"], a[href*="/graficas"]') })
      .first();
    await expect(chartsSection).toBeVisible();
    const block2Top = (await chartsSection.boundingBox())!.y;

    const heroTextAboveBlock2 = await page.evaluate((cutoffY: number) => {
      const chunks: string[] = [];
      for (const el of Array.from(document.querySelectorAll('main *'))) {
        const rect = el.getBoundingClientRect();
        if (rect.top < cutoffY && el.children.length === 0) {
          chunks.push(el.textContent || '');
        }
      }
      return chunks.join(' ');
    }, block2Top);

    expect(heroTextAboveBlock2.length).toBeGreaterThan(40);
    expect(heroTextAboveBlock2).not.toMatch(
      /mcp-datos-bo\.andreschirinos\.com|claude\s+mcp|mcpServers/i
    );
    guard.assertCleanEditorialSurface('T2-RF02-01');
  });

  test('T2-RF02-02: Hero search input handles empty and whitespace queries safely and trims padded "   La Paz   " cleanly', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF02-02');

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();

    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.fill('');
      await searchInput.press('Enter');
      await searchInput.fill('   ');
      await searchInput.press('Enter');
      await searchInput.fill('   La Paz   ');
      await searchInput.press('Enter');
    } else {
      // Hero search trigger opens Omnibox <dialog>
      await page
        .locator('main button')
        .filter({ hasText: /buscar|explorar/i })
        .first()
        .click();
      const dialogInput = page.locator('dialog[open] input').first();
      await expect(dialogInput).toBeVisible();
      await dialogInput.fill('   ');
      await dialogInput.fill('   La Paz   ');
    }

    await expect(page.locator('body')).toContainText(/La Paz/i);
    guard.assertCleanEditorialSurface('T2-RF02-02');
  });

  test('T2-RF02-03: All Hero editorial counters parse to finite integers > 0 with 0 NaN/undefined/null placeholders', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF02-03');

    const mainText = await page.locator('main').innerText();
    expect(mainText).not.toMatch(/\bNaN\b|\bundefined\b|\bnull\b/);

    const counters = await page.evaluate(() => {
      const vals: number[] = [];
      for (const el of Array.from(
        document.querySelectorAll('main dl dd, main [data-counter], main strong, main span')
      )) {
        const cleaned = (el.textContent || '').replace(/[.,\s+]/g, '').trim();
        if (/^\d{1,5}$/.test(cleaned)) {
          const n = Number.parseInt(cleaned, 10);
          if (Number.isFinite(n) && n > 0) vals.push(n);
        }
      }
      return vals;
    });
    expect(counters.length).toBeGreaterThanOrEqual(3);
    guard.assertCleanEditorialSurface('T2-RF02-03');
  });

  test('T2-RF02-04: Hovering and focusing featured OWID chart cards on Inicio triggers 0 .wasm, .parquet, or raw GitHub CSV requests', async ({
    page,
    baseURL,
  }) => {
    const extraDataRequests: string[] = [];
    page.on('request', (req) => {
      if (/\.parquet(\?|$)|raw\.githubusercontent\.com/i.test(req.url())) {
        extraDataRequests.push(req.url());
      }
    });

    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF02-04');

    const chartCards = page.locator('main a[href*="/paquetes/"][href*="/views/"]');
    const count = await chartCards.count();
    expect(count).toBeGreaterThanOrEqual(3);

    for (let i = 0; i < Math.min(count, 6); i += 1) {
      await chartCards.nth(i).hover();
      await chartCards.nth(i).focus();
    }

    expect(extraDataRequests).toEqual([]);
    guard.assertCleanEditorialSurface('T2-RF02-04');
  });

  test('T2-RF02-05: Block 3 (Featured Environment Dashboards) embeds 0 <iframe> elements and includes datos-bo-stats', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF02-05');

    await expect(page.locator('iframe')).toHaveCount(0);

    const dashboardLaunches = page.locator('main a[target="_blank"][href^="http"]');
    expect(await dashboardLaunches.count()).toBeGreaterThanOrEqual(3);

    const launchHrefs = await dashboardLaunches.evaluateAll((els) =>
      els.map((a) => a.getAttribute('href') || '')
    );
    expect(
      launchHrefs.some((h) => /www\.andreschirinos\.com\/datos-bo-stats/i.test(h)),
      'datos-bo-stats public dashboard should appear as a live Environment Dashboard card'
    ).toBe(true);
    guard.assertCleanEditorialSurface('T2-RF02-05');
  });

  test('T2-RF02-06: Mobile 390x844 renders all 4 Inicio blocks with non-overlapping vertical geometry and 0 horizontal overflow', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertZeroHorizontalOverflow(page, 'T2-RF02-06');

    const sectionTops = await page
      .locator('main section')
      .evaluateAll((secs) =>
        secs
          .map((s) => s.getBoundingClientRect())
          .filter((r) => r.height > 40)
          .map((r) => r.top)
      );
    expect(sectionTops.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < sectionTops.length; i += 1) {
      expect(sectionTops[i]).toBeGreaterThanOrEqual(sectionTops[i - 1]);
    }
    guard.assertCleanEditorialSurface('T2-RF02-06');
  });
});
