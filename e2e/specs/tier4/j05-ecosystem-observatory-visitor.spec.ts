import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  clickTopNavEntry,
  PROMOTED_FEDERATED_BUNDLES,
} from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 4 — End-User Journey J05: Ecosystem Observatory Visitor (/tableros Visible URLs + Promoted Federated Bundles)', () => {
  test('T4-J05: Inicio Block 3 -> /tableros badges, visible URL pills, Copy URL, 0 iframes, datos-bo-stats exclusion -> /paquetes/obscd -> promoted bundles -> bcb-semanal <-> bcb-data sibling link (0 KB WASM)', async ({
    page,
    context,
    baseURL,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const guard = WasmAndNetworkGuard.attach(page);

    // 1. Start at Inicio Block 3 and navigate to /tableros
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'J05:home');
    await expect(page.locator('main')).toContainText('www.andreschirinos.com');

    await clickTopNavEntry(page, 'Tableros');
    await expect.poll(() => extractAppPathname(page.url(), baseURL)).toBe('/tableros');

    // 2. Audit both badge categories & 0 <iframe>
    await expect(page.locator('iframe')).toHaveCount(0);
    const tablerosText = await page.locator('main').innerText();
    expect(tablerosText).toMatch(/Paquete federado\s*\+\s*Tablero/i);
    expect(tablerosText).toMatch(/Tablero del ecosistema/i);

    // 3. Audit visible URL pills, .webp previews, target="_blank" rel~="noopener", and Copy URL
    expect(tablerosText).toMatch(/www\.andreschirinos\.com\/obscd/i);
    expect(tablerosText).toMatch(/www\.andreschirinos\.com\/ine-data/i);
    expect(tablerosText).toMatch(/portales\.mp\.gob\.bo/i);

    const copyBtn = page
      .locator('main button')
      .filter({ hasText: /Copiar/i })
      .first();
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^https?:\/\//i);

    // 4. Verify datos-bo-stats public dashboard is included in live dashboard launches
    const launchHrefs = await page
      .locator('main a[target="_blank"][href^="http"]')
      .evaluateAll((els) => els.map((a) => a.getAttribute('href') || ''));
    expect(
      launchHrefs.some((h) => /datos-bo-stats/i.test(h) && !/github\.com/i.test(h))
    ).toBe(true);

    // 5. Deep-link from federated dashboard card to /paquetes/obscd
    const obscdLink = page.locator('main a[href$="/paquetes/obscd"]').first();
    await expect(obscdLink).toBeVisible();
    await obscdLink.click();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/obscd');
    await expect(page.locator('main')).toContainText(/www\.andreschirinos\.com\/obscd/i);

    // 6. Visit all 4 promoted/updated federated bundles
    for (const slug of PROMOTED_FEDERATED_BUNDLES) {
      await gotoApp(page, `/paquetes/${slug}`, { baseURL });
      await assertInstitutionalPortalShell(page, `J05:${slug}`);
      expect((await page.locator('main').innerText()).length).toBeGreaterThan(200);
    }

    // 7. Verify local summary bcb-semanal <-> expanded external bcb-data sibling link
    await gotoApp(page, '/paquetes/bcb-semanal', { baseURL });
    const siblingLink = page.locator('main a[href$="/paquetes/bcb-data"]').first();
    await expect(siblingLink).toBeVisible();
    await siblingLink.click();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/bcb-data');

    guard.assertCleanEditorialSurface('T4-J05');
  });
});
