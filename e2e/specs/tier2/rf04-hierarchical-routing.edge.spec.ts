import { expect, test } from '@playwright/test';
import { assertInstitutionalPortalShell } from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 2 — RF-04 Edge & Negative: Encoded Hash Redirects, Query Preservation, Spanish Not-Found Recovery & History Hygiene', () => {
  test('T2-RF04-01: Percent-encoded view nodeKey and unencoded colon+slash concept nodeKey hash URLs redirect cleanly without double slashes', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/#/concepto/bcb-semanal%3Aviews%2Fevolucion_rin', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T2-RF04-01:encoded-view');
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/bcb-semanal/views/evolucion_rin');
    expect(new URL(page.url()).pathname).not.toContain('//');
    expect(new URL(page.url()).hash).toBe('');
    await expect(page.getByRole('tablist').first()).toBeVisible();

    await gotoApp(
      page,
      '/#/concepto/agetic-data:concepts/digital_citizenship',
      { baseURL }
    );
    await assertInstitutionalPortalShell(page, 'T2-RF04-01:colon-concept');
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/agetic-data/concepts/digital_citizenship');
    expect(new URL(page.url()).hash).toBe('');
    await expect(page.locator('main h1').first()).toContainText(/Ciudadan[ií]a Digital/i);
    guard.assertCleanEditorialSurface('T2-RF04-01');
  });

  test('T2-RF04-02: Legacy /#/buscador?q=inflacion and /buscador?q=inflacion redirect to /catalogo while preserving q=inflacion filter', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    for (const legacyUrl of ['/#/buscador?q=inflacion', '/buscador?q=inflacion']) {
      await gotoApp(page, legacyUrl, { baseURL });
      await assertInstitutionalPortalShell(page, `T2-RF04-02:${legacyUrl}`);
      await expect
        .poll(() => extractAppPathname(page.url(), baseURL))
        .toBe('/catalogo');
      expect(page.url()).toMatch(/inflacion/i);
      await expect(page.locator('main')).toContainText(/inflaci[oó]n/i);
    }
    guard.assertCleanEditorialSurface('T2-RF04-02');
  });

  test('T2-RF04-03: Unknown bundle slug /paquetes/paquete-inexistente-999 renders institutional Spanish not-found state with recovery link', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });
    await gotoApp(page, '/paquetes/paquete-inexistente-999', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF04-03');

    await expect(page.locator('main')).toContainText(
      /no encontrad|inexistente|no existe|404/i
    );
    await expect(
      page.locator('main a[href*="/catalogo"], main a[href$="/datos-bo/"], main a[href="/"]').first()
    ).toBeVisible();
    guard.assertCleanEditorialSurface('T2-RF04-03');
  });

  test('T2-RF04-04: Valid bundle with unknown nested concept /paquetes/ine-dpa/concepts/nodo_inexistente_999 renders recovery link to /paquetes/ine-dpa', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });
    await gotoApp(page, '/paquetes/ine-dpa/concepts/nodo_inexistente_999', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T2-RF04-04');

    await expect(page.locator('main')).toContainText(
      /no encontrad|inexistente|no existe|404/i
    );
    await expect(
      page.locator('main a[href*="/paquetes/ine-dpa"], main a[href*="/catalogo"]').first()
    ).toBeVisible();
    guard.assertCleanEditorialSurface('T2-RF04-04');
  });

  test('T2-RF04-05: Out-of-range INE DPA codes (/paquetes/ine-dpa/departamentos/99 and /municipios/999999) render graceful Spanish entity-not-found UI', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    for (const invalidEntity of [
      '/paquetes/ine-dpa/departamentos/99',
      '/paquetes/ine-dpa/municipios/999999',
    ]) {
      await gotoApp(page, invalidEntity, { baseURL });
      await assertInstitutionalPortalShell(page, `T2-RF04-05:${invalidEntity}`);
      await expect(page.locator('main')).toContainText(
        /no encontrad|no existe|inv[aá]lid|c[oó]digo|404/i
      );
      await expect(
        page.locator('main a[href*="/paquetes/ine-dpa"]').first()
      ).toBeVisible();
    }
    guard.assertCleanEditorialSurface('T2-RF04-05');
  });

  test('T2-RF04-06: Legacy hash redirect uses history replacement (replace: true) so Back button returns directly to /acerca without redirect loop', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/acerca', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF04-06:acerca');

    await gotoApp(page, '/#/concepto/ine-dpa%3Adepartamentos', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/ine-dpa/departamentos');
    expect(new URL(page.url()).hash).toBe('');

    await page.goBack();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/acerca');

    await gotoApp(page, '/paquetes/ine-dpa/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T2-RF04-06:trailing-slash');
    await expect(page.locator('main h1').first()).toContainText(/INE|DPA|Territorial/i);
    guard.assertCleanEditorialSurface('T2-RF04-06');
  });
});
