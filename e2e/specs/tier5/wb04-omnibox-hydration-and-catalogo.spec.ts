import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  EXPECTED_4_CATALOGO_TABS,
  getCatalogoTabsLocator,
  openOmnibox,
} from '../../helpers/catalog-fixtures';
import { assertZeroLayer1Jargon } from '../../helpers/jargon-guard';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 5 — White-Box Seam 4: Omnibox Progressive Hydration, Native <dialog> Light-Dismiss / Scroll Containment & /catalogo 4-Tab History (T5-10..T5-12)', () => {
  test('T5-10: Omnibox progressive hydration resolves x-odkn.labels aliases, snake_case concept_id tokens (0 alias jargon leak), and 343 municipalities inside native <dialog closedby="any"> with overscroll-behavior: contain', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/', { baseURL });
    const dialog = await openOmnibox(page, 'button');

    const dialogContract = await dialog.evaluate((dlg) => {
      const cs = window.getComputedStyle(dlg);
      const bodyCs = window.getComputedStyle(document.body);
      return {
        closedbyAttr: dlg.getAttribute('closedby'),
        overscrollBehavior: cs.overscrollBehavior,
        dialogH1Count: dlg.querySelectorAll('h1').length,
        totalDocH1Count: document.querySelectorAll('h1').length,
        bodyOverflowY: bodyCs.overflowY,
      };
    });
    expect(dialogContract.closedbyAttr).toBe('any');
    expect(dialogContract.overscrollBehavior).toContain('contain');
    expect(dialogContract.dialogH1Count).toBe(0);
    expect(dialogContract.totalDocH1Count).toBe(1);
    expect(dialogContract.bodyOverflowY).not.toBe('hidden');

    const input = dialog.locator('input[type="search"]');

    await input.fill('E-citizenship');
    await expect(dialog.locator('[role="option"]').first()).toContainText(
      /Ciudadan[ií]a Digital/i
    );
    await expect(dialog.locator('[role="option"]').first()).toContainText(
      /\(alias:\s*E-citizenship\)/i
    );
    await expect(dialog.locator('[role="option"]').first()).toContainText(' · ');

    await input.fill('name_province');
    const nameProvOpt = dialog.locator('[role="option"]').first();
    await expect(nameProvOpt).toContainText(/Provincia/i);
    expect(await nameProvOpt.innerText()).not.toContain('(alias:');
    expect(await nameProvOpt.innerText()).not.toContain('variables/name_province');

    await input.fill('090503');
    await expect(dialog.locator('[role="option"]').first()).toContainText(
      /Santos Mercado/i
    );

    await assertZeroHorizontalOverflow(page, 'T5-10:omnibox-open');

    await page.mouse.click(4, 4);
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    guard.assertCleanEditorialSurface('T5-10');
  });

  test('T5-11: Omnibox combobox keyboard navigation (ArrowDown, ArrowUp, aria-activedescendant, Enter auto-close) and anti-echo empty-state fallback', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/acerca', { baseURL });
    const dialog = await openOmnibox(page, 'keyboard');
    const input = dialog.locator('input[type="search"]');

    await input.fill('potosi');
    await expect
      .poll(async () => dialog.locator('[role="option"]').count())
      .toBeGreaterThanOrEqual(2);

    const activeDesc0 = await input.getAttribute('aria-activedescendant');
    expect(activeDesc0).toMatch(/-opt-0$/);

    await input.press('ArrowDown');
    const activeDesc1 = await input.getAttribute('aria-activedescendant');
    expect(activeDesc1).toMatch(/-opt-1$/);
    await expect(dialog.locator('[role="option"]').nth(1)).toHaveAttribute(
      'aria-selected',
      'true'
    );

    await input.press('ArrowUp');
    await expect(dialog.locator('[role="option"]').first()).toHaveAttribute(
      'aria-selected',
      'true'
    );

    await input.press('Enter');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .not.toBe('/acerca');

    const dialog2 = await openOmnibox(page, 'button');
    const unmatchedToken = 'token_adversarial_inexistente_7744';
    await dialog2.locator('input[type="search"]').fill(unmatchedToken);
    await expect(dialog2.locator('[role="option"]')).toHaveCount(0);

    const emptyCopy = await dialog2.locator('p').first().innerText();
    expect(emptyCopy).toContain('No se encontraron recursos ni entidades');
    expect(emptyCopy).not.toContain(unmatchedToken);

    await dialog2
      .locator('button', { hasText: /Buscar en todo el Catálogo/i })
      .click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect.poll(() => extractAppPathname(page.url(), baseURL)).toBe('/catalogo');
    expect(new URL(page.url()).searchParams.get('q')).toBe(unmatchedToken);

    guard.assertCleanEditorialSurface('T5-11');
  });

  test('T5-12: /catalogo normalizes invalid ?tab=sql to Conceptos, enforces strict 4-tab keyboard roving focus, and preserves Back/Forward tab history', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/catalogo?tab=sql', { baseURL });
    await assertInstitutionalPortalShell(page, 'T5-12:catalogo');
    await expect.poll(() => new URL(page.url()).searchParams.get('tab')).toBeNull();

    const tabs = getCatalogoTabsLocator(page);
    await expect(tabs).toHaveCount(4);
    const tabLabels = (await tabs.allInnerTexts()).map((t) =>
      t.replace(/\s+\d+.*$/, '').trim()
    );
    expect(tabLabels).toEqual([...EXPECTED_4_CATALOGO_TABS]);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');

    await tabs.nth(0).focus();
    await page.keyboard.press('ArrowRight');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    expect(new URL(page.url()).searchParams.get('tab')).toBe('paquetes');

    await page.keyboard.press('ArrowRight');
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    expect(new URL(page.url()).searchParams.get('tab')).toBe('variables');

    await page.keyboard.press('End');
    await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');
    expect(new URL(page.url()).searchParams.get('tab')).toBe('cruces');

    await page.goBack();
    await expect.poll(() => new URL(page.url()).searchParams.get('tab')).toBe('variables');
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');

    await page.goBack();
    await expect.poll(() => new URL(page.url()).searchParams.get('tab')).toBe('paquetes');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

    await page.goForward();
    await expect.poll(() => new URL(page.url()).searchParams.get('tab')).toBe('variables');
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');

    await assertZeroLayer1Jargon(page, 'T5-12:variables-jargon');
    await assertZeroHorizontalOverflow(page, 'T5-12:variables-overflow');
    guard.assertCleanEditorialSurface('T5-12');
  });
});
