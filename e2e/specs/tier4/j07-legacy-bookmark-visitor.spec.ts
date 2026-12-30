import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  WIKIDATA_BOX_HEADING_RES,
} from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 4 — End-User Journey J07: Legacy Bookmark Visitor Upgrading Cleanly Across All Pre-Redesign Hash & Flat URLs', () => {
  test('T4-J07: Sequential migration across 7 legacy URLs (#/concepto, /concepto, #/concepto view, #/buscador?q=, #/fuentes, #/variables, #/acerca, #/explorador) with Back-button history hygiene', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    // 1. Legacy Hash Concept
    await gotoApp(
      page,
      '/#/concepto/agetic-data:concepts/digital_citizenship',
      { baseURL }
    );
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/agetic-data/concepts/digital_citizenship');
    expect(new URL(page.url()).hash).toBe('');
    await assertInstitutionalPortalShell(page, 'J07:step1');

    // 2. Legacy Flat Dataset
    await gotoApp(page, '/concepto/bcb-semanal:dataset', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/bcb-semanal/dataset');
    await expect(page.locator('main')).toContainText(WIKIDATA_BOX_HEADING_RES[3]);

    // 3. Legacy Hash OWID View -> 5-tab OWID Grapher!
    await gotoApp(page, '/#/concepto/bcb-semanal:views/evolucion_rin', {
      baseURL,
    });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/bcb-semanal/views/evolucion_rin');
    await expect(page.getByRole('tablist').first()).toBeVisible();

    // 4. Legacy Search with ?q= preservation
    await gotoApp(page, '/#/buscador?q=inflacion', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/catalogo');
    expect(page.url()).toMatch(/inflacion/i);

    // 5. Legacy Sources/Packages tab
    await gotoApp(page, '/#/fuentes', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/catalogo');
    expect(new URL(page.url()).search).toMatch(/tab=paquetes/i);

    // 6. Legacy Variables tab & #/acerca + Back-button history-replace hygiene
    await gotoApp(page, '/#/variables', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/catalogo');
    expect(new URL(page.url()).search).toMatch(/tab=variables/i);

    await gotoApp(page, '/#/acerca', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/acerca');
    await assertInstitutionalPortalShell(page, 'J07:acerca');

    await page.goBack();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/catalogo');

    guard.assertCleanEditorialSurface('J07:pre-explorador');

    // 7. Legacy #/explorador -> /laboratorio
    guard.resetForLaboratorioTransition();
    await gotoApp(page, '/#/explorador', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/laboratorio');
    await guard.assertLaboratorioWorkbenchLoaded('J07:explorador');
  });
});
