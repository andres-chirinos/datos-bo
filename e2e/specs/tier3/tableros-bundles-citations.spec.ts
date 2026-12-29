import { expect, test } from '@playwright/test';
import {
  assertForce11ShaFixity,
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  openCitationWidget,
  PROMOTED_FEDERATED_BUNDLES,
} from '../../helpers/catalog-fixtures';
import { CANONICAL_ORIGIN_PREFIX } from '../../helpers/jsonld-validator';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 3 — Pairwise: /tableros Visible URLs × Promoted Federated Bundles × FORCE11 Citations (T3-19..T3-22)', () => {
  test('T3-19: RF-08 × RF-09 × RF-11 — /tableros Federated Card (0 iframes, datos-bo-stats excluded) -> /paquetes/<bundle> -> FORCE11 Citations', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/tableros', { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-19:tableros');

    await expect(page.locator('iframe')).toHaveCount(0);
    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Paquete federado\s*\+\s*Tablero/i);
    expect(mainText).toMatch(/Tablero del ecosistema/i);
    expect(mainText).toMatch(/www\.andreschirinos\.com\/obscd/i);

    const obscdBundleLink = page.locator('main a[href$="/paquetes/obscd"]').first();
    await expect(obscdBundleLink).toBeVisible();
    await obscdBundleLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/obscd');
    await expect(page.locator('main')).toContainText(/www\.andreschirinos\.com\/obscd/i);

    const citation = await openCitationWidget(page);
    const citText = await citation.innerText();
    expect(citText).toContain('10.5281/zenodo.22986311');
    expect(citText).toContain(`${CANONICAL_ORIGIN_PREFIX}/paquetes/obscd`);
    guard.assertCleanEditorialSurface('T3-19');
  });

  test('T3-20: RF-08 × RF-09 × RF-03 — Promoted Active Bundles (ciencia, bcb-data, seprec-data, obs-organo-judicial) × bcb-semanal <-> bcb-data Sibling Link', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/catalogo?tab=paquetes', { baseURL });
    await assertInstitutionalPortalShell(page, 'T3-20:catalogo');

    for (const slug of PROMOTED_FEDERATED_BUNDLES) {
      await gotoApp(page, `/paquetes/${slug}`, { baseURL });
      await assertInstitutionalPortalShell(page, `T3-20:${slug}`);
      await expect(page.locator('main h1').first()).toBeVisible();
    }

    await gotoApp(page, '/paquetes/bcb-semanal', { baseURL });
    const siblingLink = page.locator('main a[href$="/paquetes/bcb-data"]').first();
    await expect(siblingLink).toBeVisible();
    await siblingLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/bcb-data');
    guard.assertCleanEditorialSurface('T3-20');
  });

  test('T3-21: RF-02 × RF-08 × RF-12 — Inicio Block 3 Featured Dashboards × Clipboard Copy URL × Mobile 390x844 Ergonomics', async ({
    page,
    context,
    baseURL,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width: 390, height: 844 });
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/', { baseURL });
    await assertZeroHorizontalOverflow(page, 'T3-21');

    const copyBtn = page
      .locator('main button')
      .filter({ hasText: /Copiar/i })
      .first();
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();

    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toMatch(/^https?:\/\//i);
    await assertZeroHorizontalOverflow(page, 'T3-21:after-copy');
    guard.assertCleanEditorialSurface('T3-21');
  });

  test('T3-22: RF-11 × RF-10 × RF-07 — FORCE11 "Citar este recurso" Cross-Granularity Parity Across Bundle × OWID Chart × Dataset', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    for (const route of [
      '/paquetes/ine-dpa',
      '/paquetes/ine-dpa/views/mapa_departamentos',
      '/paquetes/bcb-semanal/dataset',
    ]) {
      await gotoApp(page, route, { baseURL });
      const widget = await openCitationWidget(page);
      const text = await widget.innerText();

      expect(text).toMatch(/APA/i);
      expect(text).toMatch(/BibTeX/i);
      expect(text).toMatch(/CSL/i);
      expect(text).toMatch(/datos_bo|python/i);
      expect(text).toContain('10.5281/zenodo.22986311');
      expect(text).toContain(`${CANONICAL_ORIGIN_PREFIX}${route}`);
      assertForce11ShaFixity(text, `T3-22:${route}`);
      expect(text).not.toContain('https://andreschirinos.com/datos-bo');
      expect(text).not.toContain('#/concepto/');
    }
    guard.assertCleanEditorialSurface('T3-22');
  });
});
