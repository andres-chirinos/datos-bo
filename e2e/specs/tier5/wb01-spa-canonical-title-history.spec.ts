import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  clickTopNavEntry,
  loadPortalFixtures,
} from '../../helpers/catalog-fixtures';
import { CANONICAL_ORIGIN_PREFIX } from '../../helpers/jsonld-validator';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 5 — White-Box Seam 1: Client-Side SPA Canonical, Document Title, Scroll Reset & 404.html / Legacy History State Machine (T5-01..T5-03)', () => {
  test('T5-01: Multi-hop client-side SPA <Link> transitions maintain strictly 1 query-stripped canonical tag, update document.title without stale chart leaks, and reset scroll position', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    // Hop 0: Homepage `/`
    await gotoApp(page, '/', { baseURL });
    await assertInstitutionalPortalShell(page, 'T5-01:home');
    await expect(page.locator('head link[rel="canonical"]')).toHaveCount(1);
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${CANONICAL_ORIGIN_PREFIX}/`
    );
    const homeTitle = await page.title();
    expect(homeTitle).toMatch(/Datos Bolivia/i);

    // Hop 1: Top-nav transition `/` -> `/graficas`
    await clickTopNavEntry(page, 'Gráficas');
    await expect.poll(() => extractAppPathname(page.url(), baseURL)).toBe('/graficas');
    await expect(page.locator('h1')).toHaveText(/^Gráficas$/);
    await expect(page.locator('head link[rel="canonical"]')).toHaveCount(1);
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${CANONICAL_ORIGIN_PREFIX}/graficas`
    );
    expect(await page.title()).toMatch(/Gr[aá]ficas/i);

    // Scroll down on `/graficas` until a mid-gallery card is visible while `window.scrollY >= 300`,
    // then click that visible card so navigation fires from a genuinely scrolled viewport.
    const scrolledCardInfo = await page.evaluate(() => {
      const cards = Array.from(
        document.querySelectorAll<HTMLAnchorElement>('main section a[href*="/paquetes/"]')
      );
      const target = cards[Math.min(8, cards.length - 1)];
      if (!target) return { href: '', scrollY: 0, idx: -1 };
      const rect = target.getBoundingClientRect();
      const desiredScroll = Math.max(360, Math.round(window.scrollY + rect.top - 180));
      window.scrollTo(0, desiredScroll);
      return {
        href: target.getAttribute('href') || '',
        scrollY: Math.round(window.scrollY),
        idx: Math.min(8, cards.length - 1),
      };
    });
    expect(scrolledCardInfo.idx).toBeGreaterThanOrEqual(0);
    expect(scrolledCardInfo.scrollY).toBeGreaterThanOrEqual(300);

    // Hop 2: Click the visible mid-gallery OWID view card
    const targetCard = page.locator('main section a[href*="/paquetes/"]').nth(scrolledCardInfo.idx);
    await targetCard.click();
    await expect(page.locator('main [role="tablist"]').first()).toBeVisible();

    const owidAppPath = extractAppPathname(page.url(), baseURL);
    expect(owidAppPath).toMatch(/^\/paquetes\/[^/]+\/views\/.+/);

    // Scroll position MUST reset to top on client-side SPA route transition (no stale 400px+ scroll leak)
    await expect
      .poll(() => page.evaluate(() => Math.round(window.scrollY)))
      .toBeLessThanOrEqual(16);

    const owidViewH1 = (await page.locator('h1').first().innerText()).trim();
    await expect.poll(async () => page.title()).toContain(owidViewH1.slice(0, 18));

    // Activate `?tab=mapa` transient UI query param: canonical href MUST stay clean!
    await page.getByRole('tab', { name: /^Mapa$/i }).first().click();
    await expect.poll(() => new URL(page.url()).searchParams.get('tab')).toBe('mapa');
    await expect(page.locator('head link[rel="canonical"]')).toHaveCount(1);
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${CANONICAL_ORIGIN_PREFIX}${owidAppPath}`
    );

    // Hop 3: Navigate via breadcrumb `<Link>` to parent `/paquetes/:bundle`
    const parentBundleSlug = owidAppPath.split('/')[2];
    const breadcrumbBundleLink = page
      .locator(`main nav[aria-label="Migas de pan"] a[href$="/paquetes/${parentBundleSlug}"]`)
      .first();
    await expect(breadcrumbBundleLink).toBeVisible();
    await breadcrumbBundleLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe(`/paquetes/${parentBundleSlug}`);
    await expect(page.locator('head link[rel="canonical"]')).toHaveCount(1);
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${CANONICAL_ORIGIN_PREFIX}/paquetes/${parentBundleSlug}`
    );
    const bundleH1 = (await page.locator('h1').first().innerText()).trim();
    await expect
      .poll(async () => page.title())
      .not.toBe(`${owidViewH1} | Datos Bolivia`);
    expect(await page.title()).toContain(bundleH1.slice(0, 18));

    // Hop 4: Top-nav transition to `/tableros`, then browser Back & Forward
    await clickTopNavEntry(page, 'Tableros');
    await expect.poll(() => extractAppPathname(page.url(), baseURL)).toBe('/tableros');
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${CANONICAL_ORIGIN_PREFIX}/tableros`
    );
    await expect.poll(async () => page.title()).toMatch(/Tableros/i);

    await page.goBack();
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe(`/paquetes/${parentBundleSlug}`);
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${CANONICAL_ORIGIN_PREFIX}/paquetes/${parentBundleSlug}`
    );
    expect(await page.title()).toContain(bundleH1.slice(0, 18));

    await page.goForward();
    await expect.poll(() => extractAppPathname(page.url(), baseURL)).toBe('/tableros');
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${CANONICAL_ORIGIN_PREFIX}/tableros`
    );
    expect(await page.title()).toMatch(/Tableros/i);

    expect(fixtures.bundleSummaries.length).toBeGreaterThanOrEqual(27);
    guard.assertCleanEditorialSurface('T5-01');
  });

  test('T5-02: Cold 404.html SPA fallback on un-prerendered Municipality 020101 & Province 0201 consumes sessionStorage guards cleanly and synchronizes canonical + document.title', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page, {
      allowInitialDocument404Fallback: true,
    });

    for (const dynamicEntity of [
      {
        route: '/paquetes/ine-dpa/municipios/020101',
        expectedH1Re: /La Paz.*020101/i,
        expectedTitleRe: /La Paz|020101/i,
      },
      {
        route: '/paquetes/ine-dpa/provincias/0201',
        expectedH1Re: /Murillo.*0201/i,
        expectedTitleRe: /Murillo|0201/i,
      },
    ]) {
      await gotoApp(page, dynamicEntity.route, { baseURL });
      await expect
        .poll(() => extractAppPathname(page.url(), baseURL))
        .toBe(dynamicEntity.route);

      await expect(page.locator('h1').first()).toContainText(dynamicEntity.expectedH1Re);

      const residualStorage = await page.evaluate(() => ({
        redirect: window.sessionStorage.getItem('datos_bo_spa_redirect'),
        guard: window.sessionStorage.getItem('datos_bo_spa_redirect_guard'),
      }));
      expect(residualStorage).toEqual({ redirect: null, guard: null });

      await expect(page.locator('head link[rel="canonical"]')).toHaveCount(1);
      await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
        'href',
        `${CANONICAL_ORIGIN_PREFIX}${dynamicEntity.route}`
      );

      await expect
        .poll(async () => page.title())
        .toMatch(dynamicEntity.expectedTitleRe);
      expect(await page.title()).not.toMatch(
        /^Datos Bolivia — Portal Institucional de Datos Abiertos, Gráficas y Conceptos$/i
      );

      await assertZeroHorizontalOverflow(page, `T5-02:${dynamicEntity.route}`);
    }

    guard.assertCleanEditorialSurface('T5-02');
  });

  test('T5-03: Pre-mount applyBootUrlNormalization rewrites subroute legacy #/buscador hash, root #/concepto hash, and blocks authority-like #//evil.example open-redirect payloads while syncing canonical & title', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(
      page,
      `${fixtures.conceptWithAliases.canonicalRoute}#/buscador?q=censo`,
      { baseURL }
    );
    await expect.poll(() => extractAppPathname(page.url(), baseURL)).toBe('/catalogo');
    expect(new URL(page.url()).searchParams.get('q')).toBe('censo');
    expect(new URL(page.url()).hash).toBe('');
    await expect(page.locator('h1').first()).toHaveText(/^Catálogo$/);
    await expect(page.locator('head link[rel="canonical"]')).toHaveCount(1);
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${CANONICAL_ORIGIN_PREFIX}/catalogo`
    );
    await expect.poll(async () => page.title()).toMatch(/Cat[aá]logo/i);

    await gotoApp(page, '/#/concepto/bcb-semanal%3Adataset', { baseURL });
    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/bcb-semanal/dataset');
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${CANONICAL_ORIGIN_PREFIX}/paquetes/bcb-semanal/dataset`
    );
    await expect.poll(async () => page.title()).toMatch(/Reservas|BCB/i);

    const expectedOrigin = new URL(page.url()).origin;
    await gotoApp(page, '/#//evil.example/phish', { baseURL });
    expect(new URL(page.url()).origin).toBe(expectedOrigin);
    expect(extractAppPathname(page.url(), baseURL)).toBe('/');
    expect(new URL(page.url()).hash).toBe('');
    await assertInstitutionalPortalShell(page, 'T5-03:open-redirect-scrubbed');

    guard.assertCleanEditorialSurface('T5-03');
  });
});
