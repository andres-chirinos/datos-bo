import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import {
  assertInstitutionalPortalShell,
  triggerBeforeMatchAndAssertRevealed,
} from '../../helpers/catalog-fixtures';
import { fetchApp, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-07 Edge & Negative: Anti-28-Vertex Real Choropleths, OWID hidden="until-found" beforematch, National Map Fallback & CSV Subset Filtering', () => {
  test('T2-RF07-01: Cartography JSON and rendered Mapa SVGs use real multi-polygon choropleths (9 depts & >= 339 munis, 0 bubble circles, 0 OSM tiles)', async ({
    page,
    request,
    baseURL,
  }) => {
    const deptRes = await fetchApp(request, '/geo/bolivia_departamentos.json', baseURL);
    expect(deptRes.status()).toBe(200);
    const deptRaw = await deptRes.text();
    expect(deptRaw.length, 'Expected rich 9-department geometry, never 28-vertex outline').toBeGreaterThan(
      3000
    );

    const muniRes = await fetchApp(request, '/geo/bolivia_municipios.json', baseURL);
    expect(muniRes.status()).toBe(200);
    const muniRaw = await muniRes.text();
    const sixDigitMatches = new Set(muniRaw.match(/"0[1-9]\d{4}"/g) || []);
    expect(sixDigitMatches.size).toBeGreaterThanOrEqual(339);

    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/views/mapa_departamentos?tab=mapa', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T2-RF07-01:dept-map');
    const deptPanel = page.locator('[role="tabpanel"]:not([hidden])').first();
    expect(await deptPanel.locator('svg path[d]').count()).toBeGreaterThanOrEqual(9);
    expect(await deptPanel.locator('svg circle').count()).toBe(0);

    await gotoApp(
      page,
      '/paquetes/ine-dpa/views/cruce_mortalidad_municipios?tab=mapa',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T2-RF07-01:muni-map');
    const muniPanel = page.locator('[role="tabpanel"]:not([hidden])').first();
    expect(await muniPanel.locator('svg path[d]').count()).toBeGreaterThanOrEqual(339);
    guard.assertCleanEditorialSurface('T2-RF07-01');
  });

  test('T2-RF07-02: Inactive OWID tabpanels expose hidden="until-found" (display !== "none") and auto-reveal on beforematch event', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/ine-dpa/views/cruce_cartera_departamentos', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T2-RF07-02');

    const untilFoundPanels = page.locator('[role="tabpanel"][hidden="until-found"]');
    expect(await untilFoundPanels.count()).toBe(4);

    await triggerBeforeMatchAndAssertRevealed(
      page,
      untilFoundPanels.first(),
      'T2-RF07-02'
    );
    guard.assertCleanEditorialSurface('T2-RF07-02');
  });

  test('T2-RF07-03: Opening Mapa tab on a national-only macro time-series view renders graceful Spanish explanation without broken NaN SVG', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/bcb-semanal/views/evolucion_rin?tab=mapa', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T2-RF07-03');

    await expect(page.getByRole('tablist').first()).toBeVisible();
    const mapaTab = page.getByRole('tab', { name: /^Mapa$/i }).first();
    await expect(mapaTab).toBeVisible();

    const ariaDisabled = await mapaTab.getAttribute('aria-disabled');
    const isDisabled = !(await mapaTab.isEnabled()) || ariaDisabled === 'true';

    if (!isDisabled) {
      await mapaTab.click();
      const activePanel = page.locator('[role="tabpanel"]:not([hidden])').first();
      await expect(activePanel).toBeVisible();
      const panelText = (await activePanel.innerText()).trim();
      const svgPathCount = await activePanel.locator('svg path[d]').count();
      expect(
        svgPathCount > 0 ||
          /nacional|sin desagregaci[oó]n|no disponible|departamental|municipal|serie|mapa|Bolivia/i.test(
            panelText
          ),
        'Expected non-empty Spanish national-coverage explanation or valid SVG in Mapa tabpanel'
      ).toBe(true);
    } else {
      expect(
        (await mapaTab.getAttribute('disabled')) !== null || ariaDisabled === 'true',
        'Expected explicit disabled / aria-disabled="true" attribute when Mapa tab is disabled for national-only series'
      ).toBe(true);
    }

    const html = await page.locator('main').innerHTML();
    expect(html).not.toContain('viewBox="NaN');
    expect(html).not.toContain('d="MNaN');
    guard.assertCleanEditorialSurface('T2-RF07-03');
  });

  test('T2-RF07-04: Malformed ?tab=bogus&time=1700..3050&entities=INVALID_99&mode=unknown query parameters clamp safely to valid Gráfico state', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(
      page,
      '/paquetes/ine-dpa/views/cruce_cartera_departamentos?tab=bogus&time=1700..3050&entities=INVALID_99&mode=unknown',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T2-RF07-04');

    const graficoTab = page.getByRole('tab', { name: /^Gr[aá]fico$/i }).first();
    await expect(graficoTab).toHaveAttribute('aria-selected', 'true');

    const mainHtml = await page.locator('main').innerHTML();
    expect(mainHtml).not.toContain('NaN');
    guard.assertCleanEditorialSurface('T2-RF07-04');
  });

  test('T2-RF07-05: Narrowing entities or time range produces Filtered CSV strictly smaller than Full CSV with matching headers', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/bcb-semanal/views/evolucion_rin', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF07-05');

    // Narrow time range via range slider / select / URL state
    const rangeInputs = page.locator('[role="tabpanel"]:not([hidden]) input[type="range"]');
    if ((await rangeInputs.count()) >= 1) {
      await rangeInputs.first().evaluate((el: HTMLInputElement) => {
        const min = Number(el.min || 0);
        const max = Number(el.max || 10);
        const nextVal = Math.min(max, min + Math.max(1, Math.floor((max - min) / 2)));
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value'
        )?.set;
        setter?.call(el, String(nextVal));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
    } else {
      await gotoApp(
        page,
        '/paquetes/ine-dpa/views/cruce_cartera_departamentos?entities=La%20Paz,Santa%20Cruz',
        { baseURL }
      );
    }

    await page.getByRole('tab', { name: /^Descargar$/i }).first().click();
    const panel = page.locator('[role="tabpanel"]:not([hidden])').first();

    const fullCsvBtn = panel
      .locator('button, a[download]')
      .filter({ hasText: /completo|todos/i })
      .filter({ hasText: /csv/i })
      .first();
    const filteredCsvBtn = panel
      .locator('button, a[download]')
      .filter({ hasText: /filtrad|actual|selecci[oó]n/i })
      .filter({ hasText: /csv/i })
      .first();

    await expect(fullCsvBtn).toBeVisible();
    await expect(filteredCsvBtn).toBeVisible();

    const [fullDl] = await Promise.all([
      page.waitForEvent('download'),
      fullCsvBtn.click(),
    ]);
    const fullLines = fs
      .readFileSync((await fullDl.path())!, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean);

    const [filtDl] = await Promise.all([
      page.waitForEvent('download'),
      filteredCsvBtn.click(),
    ]);
    const filtLines = fs
      .readFileSync((await filtDl.path())!, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean);

    expect(filtLines[0]).toBe(fullLines[0]);
    expect(filtLines.length).toBeGreaterThanOrEqual(2);
    expect(filtLines.length).toBeLessThan(fullLines.length);
    guard.assertCleanEditorialSurface('T2-RF07-05');
  });

  test('T2-RF07-06: Tabla Spanish Intl.Collator sorting and relative % mode never emit NaN% or Infinity%', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(
      page,
      '/paquetes/ine-dpa/views/cruce_cartera_departamentos?tab=tabla&mode=relative',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T2-RF07-06');

    const table = page.locator('[role="tabpanel"]:not([hidden]) table').first();
    await expect(table).toBeVisible();

    const headerButtons = table.locator('thead th button');
    expect(await headerButtons.count()).toBeGreaterThanOrEqual(2);
    await headerButtons.first().click();

    const tableText = await table.innerText();
    expect(tableText).not.toContain('NaN%');
    expect(tableText).not.toContain('Infinity%');
    expect(tableText).not.toMatch(/\bNaN\b|\bInfinity\b/);
    guard.assertCleanEditorialSurface('T2-RF07-06');
  });
});
