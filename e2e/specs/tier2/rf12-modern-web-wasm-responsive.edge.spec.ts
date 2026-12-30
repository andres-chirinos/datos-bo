import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  clickTopNavEntry,
  openOmnibox,
  triggerBeforeMatchAndAssertRevealed,
} from '../../helpers/catalog-fixtures';
import { gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-12 Edge & Negative: Analytical Chunk Isolation, Zero Scroll-Jump, Mobile 64-Hex SHA-256 Containment, Focus Rings & /laboratorio Teardown', () => {
  test('T2-RF12-01: Cold loads of /, /graficas, /tableros, /catalogo, and /paquetes/agetic-data/concepts/digital_citizenship fetch 0 wasm/duckdb/vega/leaflet chunks', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    for (const route of [
      '/',
      '/graficas',
      '/tableros',
      '/catalogo',
      '/paquetes/agetic-data/concepts/digital_citizenship',
    ]) {
      await gotoApp(page, route, { baseURL });
      await assertInstitutionalPortalShell(page, `T2-RF12-01:${route}`);
    }

    const snap = guard.snapshot();
    expect(snap.wasmHits).toEqual([]);
    expect(snap.analyticalChunkHits).toEqual([]);
    guard.assertCleanEditorialSurface('T2-RF12-01');
  });

  test('T2-RF12-02: Opening/closing Omnibox ⌘K, footnote [popover], and switching OWID tabs cause zero window.scrollY jump', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/paquetes/ine-dpa/views/cruce_cartera_departamentos', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T2-RF12-02');

    await page.evaluate(() => window.scrollTo(0, 260));
    const baseScroll = await page.evaluate(() => window.scrollY);
    expect(baseScroll).toBeGreaterThan(100);

    await openOmnibox(page, 'keyboard');
    const duringModalScroll = await page.evaluate(() => window.scrollY);
    expect(Math.abs(duringModalScroll - baseScroll)).toBeLessThan(20);

    await page.keyboard.press('Escape');
    const afterModalScroll = await page.evaluate(() => window.scrollY);
    expect(Math.abs(afterModalScroll - baseScroll)).toBeLessThan(20);

    await page.getByRole('tab', { name: /^Tabla$/i }).first().click();
    await page.getByRole('tab', { name: /^Gr[aá]fico$/i }).first().click();
    const afterTabScroll = await page.evaluate(() => window.scrollY);
    expect(Math.abs(afterTabScroll - baseScroll)).toBeLessThan(40);
    guard.assertCleanEditorialSurface('T2-RF12-02');
  });

  test('T2-RF12-03: Mobile 390x844 contains 64-hex SHA-256 digests, long Wikidata URLs, and /tableros URL pills within 390px viewport', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(
      page,
      '/paquetes/datos-gob-bo/classifications/entidades_publicas',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T2-RF12-03:concept');

    const hiddenPanels = page.locator('main [hidden="until-found"]');
    const count = await hiddenPanels.count();
    expect(count).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < count; i += 1) {
      await triggerBeforeMatchAndAssertRevealed(
        page,
        hiddenPanels.first(),
        `T2-RF12-03:panel-${i}`
      );
    }
    await expect(hiddenPanels).toHaveCount(0);
    await assertZeroHorizontalOverflow(page, 'T2-RF12-03:sha256-expanded');

    await gotoApp(page, '/tableros', { baseURL });
    await assertZeroHorizontalOverflow(page, 'T2-RF12-03:tableros');
    guard.assertCleanEditorialSurface('T2-RF12-03');
  });

  test('T2-RF12-04: Keyboard Tab navigation under prefers-reduced-motion: reduce advances focus cleanly with visible focus indicators', async ({
    page,
    baseURL,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF12-04');

    const focusedTags: string[] = [];
    let hasVisibleFocusRing = false;

    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return { tag: 'BODY', ring: false };
        const cs = window.getComputedStyle(el);
        const ring =
          (cs.outlineStyle !== 'none' && Number.parseFloat(cs.outlineWidth) > 0) ||
          cs.boxShadow !== 'none';
        return { tag: el.tagName, ring };
      });
      focusedTags.push(info.tag);
      if (info.ring) hasVisibleFocusRing = true;
    }

    expect(focusedTags.filter((t) => t !== 'BODY').length).toBeGreaterThanOrEqual(3);
    expect(hasVisibleFocusRing, 'Expected visible keyboard focus ring on focused controls').toBe(
      true
    );
    guard.assertCleanEditorialSurface('T2-RF12-04');
  });

  test('T2-RF12-05: Rapid navigation from /laboratorio -> /graficas -> /catalogo during lazy initialization causes 0 unhandled pageerror exceptions', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, { allowExternalMapTiles: true });
    await gotoApp(page, '/laboratorio', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF12-05:lab');

    await clickTopNavEntry(page, 'Gráficas');
    await assertInstitutionalPortalShell(page, 'T2-RF12-05:graficas');
    expect(
      await page.locator('main a[href*="/views/"]').count()
    ).toBeGreaterThan(25);

    await clickTopNavEntry(page, 'Catálogo');
    await assertInstitutionalPortalShell(page, 'T2-RF12-05:catalogo');
    expect(guard.snapshot().pageErrors).toEqual([]);
  });

  test('T2-RF12-06: Submitting invalid SQL inside /laboratorio displays a controlled user-facing error message with 0 uncaught pageerror crashes', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, { allowExternalMapTiles: true });
    await gotoApp(page, '/laboratorio', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF12-06');
    await guard.assertLaboratorioWorkbenchLoaded('T2-RF12-06');

    const sqlInput = page
      .locator('main textarea, main [contenteditable="true"], main [role="textbox"]')
      .first();
    await expect(sqlInput).toBeVisible();
    await sqlInput.click();
    await sqlInput.fill('SELECT * FROM tabla_inexistente_xyz_999;');

    const runBtn = page
      .locator('main button')
      .filter({ hasText: /Ejecutar|Consultar|Correr|Run/i })
      .first();
    await expect(runBtn).toBeVisible();
    await runBtn.click();

    await expect(page.locator('main')).toContainText(
      /error|tabla_inexistente_xyz_999|no existe|not found|Catalog Error|Parser/i
    );
    expect(guard.snapshot().pageErrors).toEqual([]);
  });
});
