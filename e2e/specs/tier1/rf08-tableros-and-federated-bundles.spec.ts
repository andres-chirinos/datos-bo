import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  fetchBundleSummariesNdjson,
  PROMOTED_FEDERATED_BUNDLES,
} from '../../helpers/catalog-fixtures';
import { extractAppPathname, gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 1 — RF-08: /tableros Environment Dashboards Showcase with Visible Public URLs & Promoted Federated Bundles', () => {
  test('T1-RF08-01: /tableros renders both "Paquete federado + Tablero" and "Tablero del ecosistema" distinction badges at 0 KB WASM', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    const res = await gotoApp(page, '/tableros', { baseURL });
    expect(res?.status()).toBe(200);
    await assertInstitutionalPortalShell(page, 'T1-RF08-01');

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Paquete federado\s*\+\s*Tablero/i);
    expect(mainText).toMatch(/Tablero del ecosistema/i);
    guard.assertCleanEditorialSurface('T1-RF08-01');
  });

  test('T1-RF08-02: Every dashboard card displays a prominent visible public URL pill and external "Abrir tablero" CTA with target="_blank" rel~="noopener"', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/tableros', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF08-02');

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/www\.andreschirinos\.com\/obscd/i);
    expect(mainText).toMatch(/www\.andreschirinos\.com\/ine-data/i);
    expect(mainText).toMatch(/www\.andreschirinos\.com\/datos-bo-stats/i);
    expect(mainText).toMatch(/portales\.mp\.gob\.bo/i);

    const launchLinks = page
      .locator('main a[href^="http"]')
      .filter({ hasText: /Abrir tablero/i });
    const count = await launchLinks.count();
    expect(count).toBeGreaterThanOrEqual(3);

    for (let i = 0; i < count; i += 1) {
      const link = launchLinks.nth(i);
      await expect(link).toHaveAttribute('target', '_blank');
      const rel = (await link.getAttribute('rel')) || '';
      expect(rel).toContain('noopener');
    }
    guard.assertCleanEditorialSurface('T1-RF08-02');
  });

  test('T1-RF08-03: Copy URL button on /tableros writes full https:// dashboard URL to clipboard and shows confirmation', async ({
    page,
    context,
    baseURL,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/tableros', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF08-03');

    const copyBtn = page
      .locator('main button')
      .filter({ hasText: /Copiar|URL/i })
      .first();
    const fallbackCopyBtn = page
      .locator('main')
      .getByRole('button', { name: /copiar/i })
      .first();

    const activeBtn = (await copyBtn.isVisible().catch(() => false))
      ? copyBtn
      : fallbackCopyBtn;
    await expect(activeBtn).toBeVisible();
    await activeBtn.click();

    const copiedUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedUrl).toMatch(/^https?:\/\/[a-z0-9.-]+/i);
    await expect(page.locator('body')).toContainText(/Copiad/i);
    guard.assertCleanEditorialSurface('T1-RF08-03');
  });

  test('T1-RF08-04: Dashboard cards render static .webp preview images, GitHub repository links, and /paquetes/<bundle> deep-links on federated cards', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/tableros', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF08-04');

    const loadedWebpCount = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLImageElement>('main img')).filter(
        (img) =>
          img.complete &&
          img.naturalWidth > 0 &&
          /\.webp(\?|$)/i.test(img.currentSrc || img.src)
      ).length
    );
    expect(loadedWebpCount).toBeGreaterThanOrEqual(2);

    const githubLinks = page.locator('main a[href*="github.com/"]');
    expect(await githubLinks.count()).toBeGreaterThanOrEqual(2);

    const bundleDeepLinks = page.locator('main a[href*="/paquetes/"]');
    expect(await bundleDeepLinks.count()).toBeGreaterThanOrEqual(2);

    const mainText = await page.locator('main').innerText();
    expect(
      mainText,
      'Expected institution metadata rendered on /tableros cards'
    ).toMatch(/INE|Ministerio P[uú]blico|Fiscal[ií]a|BCB|SNIS|Instituci[oó]n/i);
    expect(
      mainText,
      'Expected coverage metadata rendered on /tableros cards'
    ).toMatch(/Nacional|Bolivia|departamentos|municipios|La Paz|Cobertura/i);
    guard.assertCleanEditorialSurface('T1-RF08-04');
  });

  test('T1-RF08-05: Promoted federated bundles (ciencia, bcb-data, seprec-data, obs-organo-judicial) are active with 40-hex commit_sha and render /paquetes/<slug>', async ({
    page,
    request,
    baseURL,
  }) => {
    const rows = await fetchBundleSummariesNdjson(request, baseURL);

    const guard = WasmAndNetworkGuard.attach(page);

    for (const slug of PROMOTED_FEDERATED_BUNDLES) {
      const summary = rows.find((r) => r.bundle_slug === slug);
      expect(summary, `Expected promoted bundle "${slug}" in bundle_summaries.ndjson`).toBeDefined();
      expect(
        Number(summary!.concept_count ?? summary!.node_count ?? 0),
        `Expected non-zero concept_count for promoted bundle "${slug}"`
      ).toBeGreaterThan(0);
      expect(
        String(summary!.commit_sha ?? ''),
        `Expected verified 40-hex commit_sha for promoted federated bundle "${slug}"`
      ).toMatch(/^[0-9a-f]{40}$/i);

      const res = await gotoApp(page, `/paquetes/${slug}`, { baseURL });
      expect(res?.status()).toBe(200);
      await assertInstitutionalPortalShell(page, `T1-RF08-05:${slug}`);
      expect((await page.locator('main h1').first().innerText()).trim().length).toBeGreaterThan(3);
    }
    guard.assertCleanEditorialSurface('T1-RF08-05');
  });

  test('T1-RF08-06: Local summary bundle /paquetes/bcb-semanal explicitly cross-links to expanded external federated sibling /paquetes/bcb-data', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/bcb-semanal', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF08-06');

    const siblingLink = page.locator('main a[href$="/paquetes/bcb-data"]').first();
    await expect(siblingLink).toBeVisible();
    await siblingLink.click();

    await expect
      .poll(() => extractAppPathname(page.url(), baseURL))
      .toBe('/paquetes/bcb-data');
    await expect(page.locator('main h1').first()).toBeVisible();
    guard.assertCleanEditorialSurface('T1-RF08-06');
  });
});
