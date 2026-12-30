import { expect, test } from '@playwright/test';
import {
  assertForce11ShaFixity,
  assertInstitutionalPortalShell,
  openCitationWidget,
  openOmnibox,
} from '../../helpers/catalog-fixtures';
import { CANONICAL_ORIGIN_PREFIX } from '../../helpers/jsonld-validator';
import { gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 1 — RF-11: Omnibox ⌘K (<dialog closedby="any">), Shared Entity Sheets & FORCE11 "Citar este recurso" Widget', () => {
  test('T1-RF11-01: Both Control+K and header ⌘K button open native <dialog open closedby="any"> with overscroll-behavior: contain and focused input', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });

    const dialogViaKey = await openOmnibox(page, 'keyboard');
    expect(await dialogViaKey.getAttribute('closedby')).toBe('any');
    expect(
      await dialogViaKey.evaluate((el) => el.matches(':modal'))
    ).toBe(true);
    expect(
      await dialogViaKey.evaluate((el) => window.getComputedStyle(el).overscrollBehavior)
    ).toContain('contain');
    await expect(dialogViaKey.locator('input').first()).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    const dialogViaBtn = await openOmnibox(page, 'button');
    expect(await dialogViaBtn.getAttribute('closedby')).toBe('any');
    guard.assertCleanEditorialSurface('T1-RF11-01');
  });

  test('T1-RF11-02: Omnibox ⌘K instantly searches x-odkn.labels aliases, accent-folded departments & 339 municipalities, dashboards, and OWID charts with [Paquete] · [Tipo] badges', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    const dialog = await openOmnibox(page, 'keyboard');
    const input = dialog.locator('input').first();

    const queries = [
      { q: 'E-citizenship', expectedMatch: /Ciudadan[ií]a Digital|agetic-data/i },
      { q: 'potosi', expectedMatch: /Potos[ií]/i },
      { q: 'nuestra senora de la paz', expectedMatch: /La Paz|020101/i },
      { q: 'obscd', expectedMatch: /obscd|Seguridad/i },
      { q: 'evolucion', expectedMatch: /Evoluci[oó]n|Reservas/i },
    ];

    for (const item of queries) {
      await input.fill(item.q);
      await expect
        .poll(async () => dialog.innerText())
        .toMatch(item.expectedMatch);
      const dialogText = await dialog.innerText();
      expect(
        dialogText,
        `Expected [Paquete] · [Tipo] contextual badge for query "${item.q}"`
      ).toMatch(/·|Concepto|Paquete|Gr[aá]fica|Vista|Tablero|Departamento|Municipio|Dataset/i);
    }
    guard.assertCleanEditorialSurface('T1-RF11-02');
  });

  test('T1-RF11-03: Shared Department Sheet (/paquetes/ine-dpa/departamentos/02) renders encyclopedic overview, official 02/LPZ Infobox, OWID chart gallery, and dataset coverage matrix', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/departamentos/02', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF11-03');

    await expect(page.locator('main h1').first()).toContainText(/La Paz/i);
    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/\b02\b/);
    expect(mainText).toMatch(/\bLPZ\b/);

    expect(
      await page.locator('main a[href*="/views/"]').count(),
      'Expected OWID chart gallery on Department 02 sheet'
    ).toBeGreaterThanOrEqual(1);
    expect(
      await page.locator('main a[href*="/paquetes/"]').count(),
      'Expected cross-bundle dataset coverage links on Department 02 sheet'
    ).toBeGreaterThanOrEqual(2);
    guard.assertCleanEditorialSurface('T1-RF11-03');
  });

  test('T1-RF11-04: Shared Municipality Sheet (/paquetes/ine-dpa/municipios/020101) renders 6-digit code 020101, Murillo hierarchy, link to Department 02, OWID charts, and dataset matrix', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });
    await gotoApp(page, '/paquetes/ine-dpa/municipios/020101', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF11-04');

    const mainText = await page.locator('main').innerText();
    expect(mainText).toContain('020101');
    expect(mainText).toMatch(/La Paz/i);
    expect(mainText).toMatch(/Murillo|0201/i);
    await expect(
      page.locator('main a[href$="/paquetes/ine-dpa/departamentos/02"]').first()
    ).toBeVisible();
    guard.assertCleanEditorialSurface('T1-RF11-04');
  });

  test('T1-RF11-05: Shared Public Institution Sheet (/paquetes/datos-gob-bo/classifications/entidades_publicas/INE) renders institutional profile, Infobox, and cross-bundle dataset coverage', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });
    await gotoApp(
      page,
      '/paquetes/datos-gob-bo/classifications/entidades_publicas/INE',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T1-RF11-05');

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Instituto Nacional de Estad[ií]stica|\bINE\b/i);
    expect(
      await page.locator('main a[href*="/paquetes/"]').count()
    ).toBeGreaterThanOrEqual(2);
    guard.assertCleanEditorialSurface('T1-RF11-05');
  });

  test('T1-RF11-06: FORCE11 "Citar este recurso" works across Bundle, OWID Chart, and Dataset with 1-click APA (español), BibTeX, CSL-JSON (Zenodo DOI + SHA fixity) and Python/R snippets', async ({
    page,
    context,
    baseURL,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const guard = WasmAndNetworkGuard.attach(page);

    for (const route of [
      '/paquetes/bcb-semanal',
      '/paquetes/bcb-semanal/views/evolucion_rin',
      '/paquetes/bcb-semanal/dataset',
    ]) {
      await gotoApp(page, route, { baseURL });
      const widget = await openCitationWidget(page);
      const widgetText = await widget.innerText();

      expect(widgetText).toMatch(/APA/i);
      expect(widgetText).toMatch(/BibTeX/i);
      expect(widgetText).toMatch(/CSL/i);
      expect(widgetText).toMatch(/datos_bo|python/i);
      expect(widgetText).toMatch(/\bR\b/i);

      const copyBtn = widget
        .locator('button')
        .filter({ hasText: /Copiar|APA|BibTeX|CSL/i })
        .first();
      await expect(copyBtn).toBeVisible();
      await copyBtn.click();

      const clip = await page.evaluate(() => navigator.clipboard.readText());
      const combined = `${widgetText}\n${clip}`;
      expect(combined).toContain('10.5281/zenodo.22986311');
      expect(combined).toContain(`${CANONICAL_ORIGIN_PREFIX}${route}`);
      assertForce11ShaFixity(combined, `T1-RF11-06:${route}`);
    }
    guard.assertCleanEditorialSurface('T1-RF11-06');
  });
});
