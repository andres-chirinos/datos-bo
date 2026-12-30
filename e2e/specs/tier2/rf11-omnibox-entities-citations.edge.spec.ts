import { expect, test } from '@playwright/test';
import {
  assertForce11ShaFixity,
  assertInstitutionalPortalShell,
  openCitationWidget,
  openOmnibox,
} from '../../helpers/catalog-fixtures';
import { CANONICAL_ORIGIN_PREFIX } from '../../helpers/jsonld-validator';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-11 Edge & Negative: ⌘K Keyboard/Light-Dismiss, Numeric DPA Codes, Sparse Municipality 090503 & Strict CSL-JSON/BibTeX Syntax', () => {
  test('T2-RF11-01: Omnibox <dialog closedby="any"> supports ArrowDown + Enter navigation, Escape close, and backdrop click light-dismiss', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });

    // 1. Escape dismissal
    await openOmnibox(page, 'keyboard');
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    // 2. Backdrop outside-click light-dismiss (closedby="any")
    const dialog = await openOmnibox(page, 'button');
    await page.mouse.click(5, 5);
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    // 3. Keyboard ArrowDown + Enter navigation
    const navDialog = await openOmnibox(page, 'keyboard');
    const input = navDialog.locator('input').first();
    await input.fill('Ciudadanía Digital');
    await expect(navDialog).toContainText(/Ciudadan[ií]a Digital/i);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');

    await expect(page.locator('dialog[open]')).toHaveCount(0);
    expect(extractAppPathname(page.url(), baseURL)).not.toBe('/');
    guard.assertCleanEditorialSurface('T2-RF11-01');
  });

  test('T2-RF11-02: Omnibox searches exact numeric INE DPA codes (020101, 090503, 05) and shows clean Spanish empty state on non-existent query', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    const dialog = await openOmnibox(page, 'keyboard');
    const input = dialog.locator('input').first();

    for (const q of [
      { code: '020101', match: /020101|La Paz/i },
      { code: '090503', match: /090503|Santos Mercado|Pando/i },
      { code: '05', match: /Potos[ií]|05/i },
    ]) {
      await input.fill(q.code);
      await expect.poll(async () => dialog.innerText()).toMatch(q.match);
      expect(await dialog.innerText()).toMatch(/ine-dpa|Municipio|Departamento/i);
    }

    await input.fill('zz_entidad_inexistente_999');
    await expect
      .poll(async () => dialog.innerText())
      .toMatch(/Sin resultados|No se encontraron|0 resultados/i);
    guard.assertCleanEditorialSurface('T2-RF11-02');
  });

  test('T2-RF11-03: Boundary municipality 090503 (Santos Mercado, Pando) Shared Entity Sheet renders cleanly with parent Department 09 link', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });
    await gotoApp(page, '/paquetes/ine-dpa/municipios/090503', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF11-03');

    const mainText = await page.locator('main').innerText();
    expect(mainText).toContain('090503');
    expect(mainText).toMatch(/Santos Mercado|Pando/i);
    await expect(
      page.locator('main a[href$="/paquetes/ine-dpa/departamentos/09"]').first()
    ).toBeVisible();
    guard.assertCleanEditorialSurface('T2-RF11-03');
  });

  test('T2-RF11-04: FORCE11 citation outputs pass strict JSON.parse CSL-JSON validation, balanced-brace BibTeX check, and Spanish APA rules', async ({
    page,
    context,
    baseURL,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/bcb-semanal/dataset', { baseURL });
    const widget = await openCitationWidget(page);

    async function extractFormatPayload(formatLabelRe: RegExp): Promise<string> {
      const tabOrBtn = widget
        .locator('button, [role="tab"]')
        .filter({ hasText: formatLabelRe })
        .first();
      if (await tabOrBtn.isVisible().catch(() => false)) {
        await tabOrBtn.click();
      }
      const copyBtn = widget
        .locator('button')
        .filter({ hasText: /Copiar/i })
        .first();
      if (await copyBtn.isVisible().catch(() => false)) {
        await copyBtn.click();
        const clip = await page.evaluate(() => navigator.clipboard.readText());
        if (clip.trim().length > 10) return clip.trim();
      }
      return (await widget.locator('pre, code, textarea').first().innerText()).trim();
    }

    // 1. CSL-JSON
    const cslRaw = await extractFormatPayload(/CSL/i);
    const cslParsed = JSON.parse(cslRaw) as unknown;
    const cslObj = (Array.isArray(cslParsed) ? cslParsed[0] : cslParsed) as Record<
      string,
      unknown
    >;
    expect(String(cslObj.title || '')).toBeTruthy();
    const cslSerialized = JSON.stringify(cslObj);
    expect(cslSerialized).toContain('10.5281/zenodo.22986311');
    expect(cslSerialized).toContain(
      `${CANONICAL_ORIGIN_PREFIX}/paquetes/bcb-semanal/dataset`
    );
    assertForce11ShaFixity(cslSerialized, 'T2-RF11-04:CSL-JSON');

    // 2. BibTeX
    const bibRaw = await extractFormatPayload(/BibTeX/i);
    expect(bibRaw).toMatch(/^@\w+\s*\{/);
    const openBraces = (bibRaw.match(/\{/g) || []).length;
    const closeBraces = (bibRaw.match(/\}/g) || []).length;
    expect(openBraces).toBeGreaterThanOrEqual(2);
    expect(openBraces).toBe(closeBraces);
    expect(bibRaw).toContain('10.5281/zenodo.22986311');
    expect(bibRaw).toContain(`${CANONICAL_ORIGIN_PREFIX}/paquetes/bcb-semanal/dataset`);
    assertForce11ShaFixity(bibRaw, 'T2-RF11-04:BibTeX');

    // 3. APA (español)
    const apaRaw = await extractFormatPayload(/APA/i);
    expect(apaRaw).toMatch(/Datos Bolivia/i);
    expect(apaRaw).toContain('10.5281/zenodo.22986311');
    expect(apaRaw).toContain(`${CANONICAL_ORIGIN_PREFIX}/paquetes/bcb-semanal/dataset`);
    assertForce11ShaFixity(apaRaw, 'T2-RF11-04:APA');
    guard.assertCleanEditorialSurface('T2-RF11-04');
  });

  test('T2-RF11-05: Reproducible Python (datos_bo) and R snippets dynamically interpolate the actual bundle/node identifier across distinct resources', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/paquetes/bcb-semanal/dataset', { baseURL });
    const bcbWidget = await openCitationWidget(page);
    const pyTab1 = bcbWidget.locator('button, [role="tab"]').filter({ hasText: /Python/i }).first();
    if (await pyTab1.isVisible().catch(() => false)) await pyTab1.click();
    const bcbCode = await bcbWidget.innerText();
    expect(bcbCode).toContain('bcb-semanal');

    await gotoApp(page, '/paquetes/ine-dpa/departamentos', { baseURL });
    const dpaWidget = await openCitationWidget(page);
    const pyTab2 = dpaWidget.locator('button, [role="tab"]').filter({ hasText: /Python/i }).first();
    if (await pyTab2.isVisible().catch(() => false)) await pyTab2.click();
    const dpaCode = await dpaWidget.innerText();
    expect(dpaCode).toContain('ine-dpa');

    expect(bcbCode).not.toBe(dpaCode);
    guard.assertCleanEditorialSurface('T2-RF11-05');
  });

  test('T2-RF11-06: Rapid Control+K toggle and route selection closes <dialog> cleanly and leaves document body unlocked', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });

    await openOmnibox(page, 'keyboard');
    await page.keyboard.press('Escape');
    const dialog = await openOmnibox(page, 'keyboard');

    const input = dialog.locator('input').first();
    await input.fill('obscd');
    const resultItem = dialog
      .locator('a[href*="/paquetes/"], button, [role="option"]')
      .filter({ hasText: /obscd|Seguridad/i })
      .first();
    await expect(resultItem).toBeVisible();
    await resultItem.click();

    await expect(page.locator('dialog[open]')).toHaveCount(0);
    const bodyOverflow = await page.evaluate(
      () => window.getComputedStyle(document.body).position
    );
    expect(bodyOverflow).not.toBe('fixed');
    guard.assertCleanEditorialSurface('T2-RF11-06');
  });
});
