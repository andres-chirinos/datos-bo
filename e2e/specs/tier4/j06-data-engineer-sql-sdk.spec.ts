import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  loadPortalFixtures,
  openCitationWidget,
  triggerBeforeMatchAndAssertRevealed,
  WIKIDATA_BOX_HEADING_RES,
} from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 4 — End-User Journey J06: Data Engineer Auditing Wikidata Box 3/Box 2, Reproducible Python/BibTeX & Entering /laboratorio (DuckDB-WASM)', () => {
  test('T4-J06: /catalogo (0 KB WASM) -> Dataset Wikidata Box 3 & beforematch SHA-256 Box 2 -> Python datos_bo & BibTeX -> /documentacion (0 KB WASM) -> "Cruzar en Laboratorio SQL" -> /laboratorio SQL execution', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    // 1. Browse /catalogo at 0 KB WASM and open Dataset
    await gotoApp(page, '/catalogo', { baseURL });
    await assertInstitutionalPortalShell(page, 'J06:catalogo');

    const searchInput = page
      .locator('main input[type="search"], main input[type="text"]')
      .first();
    await searchInput.fill('Reservas Internacionales');
    const dsLink = page
      .locator(
        `main a[href$="${fixtures.datasetWithVariablesAndSha256.canonicalRoute}"]`
      )
      .first();
    await expect(dsLink).toBeVisible();
    await dsLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe(fixtures.datasetWithVariablesAndSha256.canonicalRoute);

    // 2. Verify Wikidata Box 3 (variables & contracts) is open by default
    await expect(page.locator('main')).toContainText(WIKIDATA_BOX_HEADING_RES[3]);
    expect(await page.locator('main [hidden="until-found"]').count()).toBeGreaterThanOrEqual(3);

    // 3. Reveal Wikidata Box 2 (SHA-256 distributions) via beforematch
    const shaBoxPanel = page
      .locator('main [hidden="until-found"]')
      .filter({
        hasText: new RegExp(
          `${fixtures.datasetWithVariablesAndSha256.searchableHiddenToken}|reservas\\.csv|SHA-256`,
          'i'
        ),
      })
      .first();
    await triggerBeforeMatchAndAssertRevealed(
      page,
      shaBoxPanel,
      'T4-J06:box2-sha256'
    );
    await expect(page.locator('main')).toContainText(/75ae7d49|SHA-256/i);

    // 4. Verify Python datos_bo, R & BibTeX in "Citar este recurso"
    const citation = await openCitationWidget(page);
    const citText = await citation.innerText();
    expect(citText).toMatch(/BibTeX/i);
    expect(citText).toMatch(/datos_bo|python/i);
    expect(citText).toContain('10.5281/zenodo.22986311');

    // 5. Inspect /documentacion (SDK, CLI, MCP) still at 0 KB WASM!
    await gotoApp(page, '/documentacion', { baseURL });
    await assertInstitutionalPortalShell(page, 'J06:documentacion');
    await expect(page.locator('main')).toContainText(/datos-bo|Python|MCP/i);
    guard.assertCleanEditorialSurface('J06:pre-lab-zero-wasm');

    // 6. Contextual transition to /laboratorio
    await gotoApp(
      page,
      fixtures.datasetWithVariablesAndSha256.canonicalRoute,
      { baseURL }
    );
    const sqlCta = page
      .locator('main a[href*="/laboratorio"], main button, footer a[href*="/laboratorio"]')
      .filter({ hasText: /Laboratorio SQL|Cruzar en Laboratorio/i })
      .first();
    await expect(sqlCta).toBeVisible();

    guard.resetForLaboratorioTransition();
    await sqlCta.click();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/laboratorio');
    await guard.assertLaboratorioWorkbenchLoaded('J06:lab');

    // 7. Execute deterministic SQL query (SELECT 1 AS ok;)
    const sqlEditor = page
      .locator('main textarea, main [contenteditable="true"], main [role="textbox"]')
      .first();
    await expect(sqlEditor).toBeVisible();
    await sqlEditor.click();
    await sqlEditor.fill('SELECT 42 AS verificacion_e2e;');

    const runBtn = page
      .locator('main button')
      .filter({ hasText: /Ejecutar|Consultar|Correr|Run/i })
      .first();
    await expect(runBtn).toBeVisible();
    await runBtn.click();

    await expect(page.locator('main')).toContainText('42');
    expect(guard.snapshot().pageErrors).toEqual([]);
  });
});
