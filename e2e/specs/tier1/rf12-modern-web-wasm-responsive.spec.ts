import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  openOmnibox,
  openTopNavIfCollapsed,
} from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

const TEN_EDITORIAL_ROUTES = [
  '/',
  '/graficas',
  '/tableros',
  '/catalogo',
  '/paquetes/ine-dpa',
  '/paquetes/agetic-data/concepts/digital_citizenship',
  '/paquetes/bcb-semanal/views/evolucion_rin',
  '/paquetes/ine-dpa/departamentos/02',
  '/acerca',
  '/documentacion',
] as const;

test.describe('Tier 1 — RF-12: Modern Web Guidance, Dual-Viewport Zero-Overflow (1440x900 & 390x844), 0 Errors, 0 KB WASM & Opt-In /laboratorio', () => {
  test('T1-RF12-01: 10-route public editorial & discovery sweep maintains strict 0 KB WASM, 0 external CDNs, and 0 console/page/HTTP errors', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    for (const route of TEN_EDITORIAL_ROUTES) {
      const res = await gotoApp(page, route, { baseURL });
      expect(res?.status(), `Expected HTTP 200 on ${route}`).toBe(200);
      await assertInstitutionalPortalShell(page, `T1-RF12-01:${route}`);
    }

    guard.assertCleanEditorialSurface('T1-RF12-01');
  });

  test('T1-RF12-02: Desktop 1440x900 zero horizontal overflow across all 10 editorial & discovery routes', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const guard = WasmAndNetworkGuard.attach(page);

    for (const route of TEN_EDITORIAL_ROUTES) {
      await gotoApp(page, route, { baseURL });
      await assertZeroHorizontalOverflow(page, `T1-RF12-02:${route}`);
    }
    guard.assertCleanEditorialSurface('T1-RF12-02');
  });

  test('T1-RF12-03: Mobile 390x844 zero horizontal overflow across all 10 editorial routes plus /paquetes/ine-dpa/municipios/020101', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    for (const route of [...TEN_EDITORIAL_ROUTES, '/paquetes/ine-dpa/municipios/020101']) {
      await gotoApp(page, route, { baseURL });
      await assertZeroHorizontalOverflow(page, `T1-RF12-03:${route}`);
    }
    guard.assertCleanEditorialSurface('T1-RF12-03');
  });

  test('T1-RF12-04: Modern HTML5 attributes (<html lang="es">, dialog[closedby="any"], [popover], [hidden="until-found"]), landmarks, and WCAG AA contrast >= 4.5', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF12-04:home');

    const lang = await page.locator('html').getAttribute('lang');
    expect(lang).toMatch(/^es/i);
    await expect(page.locator('header').first()).toBeVisible();
    await openTopNavIfCollapsed(page);
    await expect(page.locator('nav:visible').first()).toBeVisible();
    await expect(page.locator('main').first()).toBeVisible();
    await expect(page.locator('footer').first()).toBeVisible();

    const dialog = await openOmnibox(page, 'keyboard');
    expect(await dialog.getAttribute('closedby')).toBe('any');
    await page.keyboard.press('Escape');

    await gotoApp(page, '/paquetes/meteorologia-bolivia/variables/name_province', {
      baseURL,
    });
    expect(await page.locator('[popover]').count()).toBeGreaterThanOrEqual(1);
    expect(await page.locator('[hidden="until-found"]').count()).toBeGreaterThanOrEqual(2);

    const contrastRatio = await page.evaluate(() => {
      function parseRgb(str: string): [number, number, number] {
        const m = str.match(/\d+(\.\d+)?/g) || ['0', '0', '0'];
        return [Number(m[0]), Number(m[1]), Number(m[2])];
      }
      function relLum([r, g, b]: [number, number, number]): number {
        const lin = [r, g, b].map((v) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
      }
      const p = document.querySelector('main p');
      if (!p) return 0;
      const fg = relLum(parseRgb(window.getComputedStyle(p).color));
      let bgRgb: [number, number, number] = [255, 255, 255];
      let cur: Element | null = p;
      while (cur) {
        const bgStr = window.getComputedStyle(cur).backgroundColor;
        if (bgStr && bgStr !== 'rgba(0, 0, 0, 0)' && bgStr !== 'transparent') {
          bgRgb = parseRgb(bgStr);
          break;
        }
        cur = cur.parentElement;
      }
      const bg = relLum(bgRgb);
      const lighter = Math.max(fg, bg);
      const darker = Math.min(fg, bg);
      return (lighter + 0.05) / (darker + 0.05);
    });

    expect(contrastRatio, 'Expected WCAG AA prose luminance contrast >= 4.5').toBeGreaterThanOrEqual(
      4.5
    );
    guard.assertCleanEditorialSurface('T1-RF12-04');
  });

  test('T1-RF12-05: Opt-in /laboratorio loads SQL Workbench lazily on demand after verifying 0 KB WASM on Inicio', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF12-05:home');
    guard.assertCleanEditorialSurface('T1-RF12-05:before-lab');

    guard.resetForLaboratorioTransition();
    await gotoApp(page, '/laboratorio', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF12-05:lab');
    await guard.assertLaboratorioWorkbenchLoaded('T1-RF12-05');
  });

  test('T1-RF12-06: Contextual "Cruzar en Laboratorio SQL" on /paquetes/bcb-semanal/views/evolucion_rin navigates to /laboratorio with bundle/view context', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/bcb-semanal/views/evolucion_rin', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF12-06:view');
    guard.assertCleanEditorialSurface('T1-RF12-06:before-lab');

    const sqlLink = page
      .locator('main a[href*="/laboratorio"], main button')
      .filter({ hasText: /Laboratorio SQL|Cruzar en Laboratorio/i })
      .first();
    await expect(sqlLink).toBeVisible();

    guard.resetForLaboratorioTransition();
    await sqlLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/laboratorio');
    await guard.assertLaboratorioWorkbenchLoaded('T1-RF12-06');
  });
});
