import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  triggerBeforeMatchAndAssertRevealed,
} from '../../helpers/catalog-fixtures';
import { assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 5 — White-Box Seam 3: 3-Zone Wikipedia Article, [popover] Footnotes, 4-Box Wikidata Smart Defaults & Cross-Bundle Shared Entities (T5-07..T5-09)', () => {
  test('T5-07: All 4 Wikidata smart default open-box archetypes (Box 1 Concept, Box 2 Distribution-only Dataset, Box 3 Schema Dataset, Box 4 Computation) enforce hidden="until-found" & Layer-1/2 isolation', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    const archetypes: ReadonlyArray<{
      route: string;
      expectedOpenBox: 1 | 2 | 3 | 4;
      collapsedProbeBox: 1 | 2 | 3 | 4;
    }> = [
      {
        route: '/paquetes/agetic-data/concepts/digital_citizenship',
        expectedOpenBox: 1,
        collapsedProbeBox: 4,
      },
      {
        route: '/paquetes/catalogo-prueba-sociest-org/censo_agropecuario_2013',
        expectedOpenBox: 2,
        collapsedProbeBox: 1,
      },
      {
        route: '/paquetes/bcb-semanal/dataset',
        expectedOpenBox: 3,
        collapsedProbeBox: 2,
      },
      {
        route: '/paquetes/air-quality-lapaz/computations/resumen_nacional_departamental',
        expectedOpenBox: 4,
        collapsedProbeBox: 1,
      },
    ];

    for (const item of archetypes) {
      await gotoApp(page, item.route, { baseURL });
      await assertInstitutionalPortalShell(page, `T5-07:${item.route}`);
      await expect(page.locator('h1')).toHaveCount(1);

      await expect
        .poll(async () =>
          page.evaluate(() =>
            Array.from(document.querySelectorAll('[data-wikidata-box]'))
              .filter(
                (sec) =>
                  sec
                    .querySelector('h2 button[aria-expanded]')
                    ?.getAttribute('aria-expanded') === 'true'
              )
              .map((sec) => Number(sec.getAttribute('data-wikidata-box')))
          )
        )
        .toEqual([item.expectedOpenBox]);

      const collapsedPanel = page.locator(
        `[data-wikidata-box="${item.collapsedProbeBox}"] > div[role="region"][hidden="until-found"]`
      );
      await expect(collapsedPanel).toHaveCount(1);

      await assertZeroLayer1Jargon(page, `T5-07:jargon:${item.route}`);

      await triggerBeforeMatchAndAssertRevealed(
        page,
        collapsedPanel,
        `T5-07:bm:${item.route}`
      );
      await expect(
        page.locator(
          `[data-wikidata-box="${item.collapsedProbeBox}"] h2 button[aria-expanded]`
        )
      ).toHaveAttribute('aria-expanded', 'true');
    }

    guard.assertCleanEditorialSurface('T5-07');
  });

  test('T5-08: Wikipedia [popover] footnotes open and light-dismiss via Escape and outside click with 0px scroll jump, 0 raw .md links, and 0 horizontal overflow', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/paquetes/meteorologia-bolivia/variables/name_province', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T5-08:wiki');
    await expect(page.locator('h1')).toHaveCount(1);

    const noterefBtn = page.locator('main [role="doc-noteref"]').first();
    await expect(noterefBtn).toBeVisible();

    expect(
      await page.locator('main a[href$=".md"], main a[href*=".md#"], main a[href*=".md?"]').count()
    ).toBe(0);

    await noterefBtn.scrollIntoViewIfNeeded();
    const scrollBeforeOpen = await page.evaluate(() => window.scrollY);
    await noterefBtn.click();

    const openPop = page.locator('[popover]:popover-open').first();
    await expect(openPop).toBeVisible();
    await expect(openPop).toContainText(/Nota al pie/i);
    const scrollWhileOpen = await page.evaluate(() => window.scrollY);
    expect(Math.abs(scrollWhileOpen - scrollBeforeOpen)).toBeLessThanOrEqual(5);

    await page.keyboard.press('Escape');
    await expect(page.locator('[popover]:popover-open')).toHaveCount(0);
    const scrollAfterEsc = await page.evaluate(() => window.scrollY);
    expect(Math.abs(scrollAfterEsc - scrollBeforeOpen)).toBeLessThanOrEqual(5);

    await noterefBtn.click();
    await expect(page.locator('[popover]:popover-open')).toHaveCount(1);
    await page.mouse.click(14, 92);
    await expect(page.locator('[popover]:popover-open')).toHaveCount(0);
    const scrollAfterOutside = await page.evaluate(() => window.scrollY);
    expect(Math.abs(scrollAfterOutside - scrollBeforeOpen)).toBeLessThanOrEqual(5);

    await assertZeroHorizontalOverflow(page, 'T5-08:wiki-overflow');
    guard.assertCleanEditorialSurface('T5-08');
  });

  test('T5-09: Cross-bundle Shared Entity traversal (/catalogo?tab=cruces -> Provincias -> /paquetes/ine-dpa/provincias/0201 -> ?entities=0201 OWID chart + SENAMHI institution sheet)', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    await gotoApp(page, '/catalogo?tab=cruces', { baseURL });
    await assertInstitutionalPortalShell(page, 'T5-09:cruces');

    const provinciasBtn = page
      .locator('main button')
      .filter({ hasText: /^Provincias\s*\d+/i })
      .first();
    await expect(provinciasBtn).toBeVisible();
    await provinciasBtn.click();

    const murilloChip = page
      .locator('main button')
      .filter({ hasText: /Murillo.*0201/i })
      .first();
    await expect(murilloChip).toBeVisible();
    await murilloChip.click();

    const openEntitySheetLink = page
      .locator('main a', { hasText: /Abrir ficha de entidad/i })
      .first();
    await expect(openEntitySheetLink).toBeVisible();
    await openEntitySheetLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/provincias/0201');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1').first()).toContainText(/Murillo.*0201/i);

    const matrixTable = page.locator(
      'main [aria-label="Matriz de cobertura de conjuntos de datos"] table'
    );
    await expect(matrixTable).toBeVisible();
    const firstMatrixHeaderBtn = matrixTable.locator('thead th').first().locator('button');
    await firstMatrixHeaderBtn.click();
    await expect(matrixTable.locator('thead th').first()).toHaveAttribute(
      'aria-sort',
      'ascending'
    );

    const owidDeepLink = page
      .locator('main a[href*="/views/cruce_elecciones_provincias?entities=0201"]')
      .first();
    await expect(owidDeepLink).toBeVisible();
    await owidDeepLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/views/cruce_elecciones_provincias');
    expect(new URL(page.url()).searchParams.get('entities')).toBe('0201');
    await expect(page.locator('main article')).toContainText('1 de 112 registros');

    await gotoApp(
      page,
      '/paquetes/datos-gob-bo/classifications/entidades_publicas/SENAMHI',
      { baseURL }
    );
    await expect(page.locator('h1').first()).toContainText(/SENAMHI/i);
    await expect(
      page.locator('main a[href$="/paquetes/meteorologia-bolivia"]').first()
    ).toBeVisible();
    await assertZeroLayer1Jargon(page, 'T5-09:senamhi');
    await assertZeroHorizontalOverflow(page, 'T5-09:senamhi-overflow');

    guard.assertCleanEditorialSurface('T5-09');
  });
});
