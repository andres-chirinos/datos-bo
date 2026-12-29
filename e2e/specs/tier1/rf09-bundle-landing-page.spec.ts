import { expect, test } from '@playwright/test';
import {
  assertForce11ShaFixity,
  assertInstitutionalPortalShell,
  openCitationWidget,
} from '../../helpers/catalog-fixtures';
import { CANONICAL_ORIGIN_PREFIX } from '../../helpers/jsonld-validator';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 1 — RF-09: /paquetes/<bundle> Canonical Bundle Context Landing Page', () => {
  test('T1-RF09-01: /paquetes/ine-dpa renders breadcrumbs, single primary <h1>, and full index.md overview_markdown narrative', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF09-01');

    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('main h1').first()).toContainText(/INE|DPA|Territorial/i);

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Inicio/i);
    expect(mainText).toMatch(/Cat[aá]logo/i);
    expect(mainText.length).toBeGreaterThan(250);
    guard.assertCleanEditorialSurface('T1-RF09-01');
  });

  test('T1-RF09-02: Bundle Institutional Infobox displays source institution, human Spanish license, coverage, verification provenance, and tabular-nums counts', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF09-02');

    const infobox = page.locator('main aside, main dl, main table').first();
    await expect(infobox).toBeVisible();
    const text = await page.locator('main').innerText();
    expect(text).toMatch(/INE|Instituto Nacional de Estad[ií]stica/i);
    expect(text).toMatch(/Licencia|Datos p[uú]blicos|Creative Commons|Dominio/i);
    expect(text).toMatch(/Nacional|Bolivia|departamentos|Cobertura/i);

    const hasTabular = await page.evaluate(() =>
      Array.from(document.querySelectorAll('main aside *, main dl *, main span')).some((el) => {
        if (!/\d/.test(el.textContent || '')) return false;
        const cs = window.getComputedStyle(el);
        return (
          cs.fontVariantNumeric.includes('tabular-nums') ||
          cs.fontFeatureSettings.includes('tnum')
        );
      })
    );
    expect(hasTabular).toBe(true);
    guard.assertCleanEditorialSurface('T1-RF09-02');
  });

  test('T1-RF09-03: Federated bundle with live dashboard (/paquetes/obscd) renders its Environment Dashboard card with visible public URL pill', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/obscd', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF09-03');

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/www\.andreschirinos\.com\/obscd/i);

    const externalLaunch = page
      .locator('main a[target="_blank"][href*="obscd"]')
      .first();
    await expect(externalLaunch).toBeVisible();
    expect((await externalLaunch.getAttribute('rel')) || '').toContain('noopener');
    guard.assertCleanEditorialSurface('T1-RF09-03');
  });

  test('T1-RF09-04: Bundle precalculated OWID charts section displays bundle views at 0 KB WASM and links to /paquetes/<bundle>/views/<vista>', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF09-04');

    const bundleViews = page.locator('main a[href*="/paquetes/ine-dpa/views/"]');
    expect(await bundleViews.count()).toBeGreaterThanOrEqual(2);

    await bundleViews.first().click();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toMatch(/^\/paquetes\/ine-dpa\/views\/.+/);
    await expect(page.getByRole('tablist').first()).toBeVisible();
    guard.assertCleanEditorialSurface('T1-RF09-04');
  });

  test('T1-RF09-05: Role-grouped concept directory organizes bundle concepts by Spanish semantic role and routes cleanly to concept pages', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF09-05');

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Clasificaciones/i);
    expect(mainText).toMatch(/Pasarelas|Crosswalks/i);
    expect(mainText).toMatch(/Variables/i);

    const deptConceptLink = page
      .locator('main a[href$="/paquetes/ine-dpa/departamentos"]')
      .first();
    await expect(deptConceptLink).toBeVisible();
    await deptConceptLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/departamentos');
    await expect(page.locator('main h1').first()).toContainText(/Departamentos/i);
    guard.assertCleanEditorialSurface('T1-RF09-05');
  });

  test('T1-RF09-06: "Citar este recurso" on /paquetes/ine-dpa offers APA (español), BibTeX, CSL-JSON with Zenodo DOI + SHA fixity, and Python/R snippets', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa', { baseURL });
    const citation = await openCitationWidget(page);

    const citationText = await citation.innerText();
    expect(citationText).toMatch(/APA/i);
    expect(citationText).toMatch(/BibTeX/i);
    expect(citationText).toMatch(/CSL/i);
    expect(citationText).toContain('10.5281/zenodo.22986311');
    expect(citationText).toContain(`${CANONICAL_ORIGIN_PREFIX}/paquetes/ine-dpa`);
    assertForce11ShaFixity(citationText, 'T1-RF09-06');
    expect(citationText).toMatch(/datos_bo|python/i);
    expect(citationText).toMatch(/\bR\b|read\.csv|read_csv|jsonlite|httr/i);
    guard.assertCleanEditorialSurface('T1-RF09-06');
  });
});
