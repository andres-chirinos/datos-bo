import { expect, test } from '@playwright/test';
import {
  CANONICAL_9_DEPARTMENTS,
  loadPortalFixtures,
} from '../../helpers/catalog-fixtures';
import {
  assertStaticShellHydrationParity,
  assertValidStaticShell,
  CANONICAL_ORIGIN_PREFIX,
  fetchAndParseStaticShell,
} from '../../helpers/jsonld-validator';
import { fetchApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 4 — End-User Journey J04: Semantic Web / W3C DCAT v3 & Schema.org FAIR Crawler (0 JS Raw HTTP + Hydration Parity)', () => {
  test('T4-J04: Crawl sitemap.xml & llms.txt -> validate 0-JS static shells across top routes, Bundle, Dataset, DefinedTerm Concept, OWID View & all 9 Departments -> verify SPA hydration parity', async ({
    page,
    request,
    baseURL,
  }) => {
    const fixtures = await loadPortalFixtures(request, baseURL);

    // 1. Crawl sitemap.xml
    const sitemapRes = await fetchApp(request, '/sitemap.xml', baseURL);
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    const locs = Array.from(sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) =>
      m[1].trim()
    );
    expect(locs.length).toBeGreaterThanOrEqual(50);
    for (const loc of locs) {
      expect(loc.startsWith(CANONICAL_ORIGIN_PREFIX)).toBe(true);
      expect(loc).not.toContain('#/');
    }

    // 2. Crawl llms.txt
    const llmsRes = await fetchApp(request, '/llms.txt', baseURL);
    expect(llmsRes.status()).toBe(200);
    const llmsTxt = await llmsRes.text();
    expect(llmsTxt).toContain(`${CANONICAL_ORIGIN_PREFIX}/paquetes/`);
    expect(llmsTxt).not.toContain('https://andreschirinos.com/datos-bo');

    // 3. Validate 5 top-level static shells (0 JS)
    for (const topRoute of ['/', '/graficas', '/tableros', '/catalogo', '/acerca'] as const) {
      const shell = await fetchAndParseStaticShell(request, topRoute, baseURL);
      const kind =
        topRoute === '/' ? 'home' : topRoute === '/tableros' ? 'tableros' : 'top-route';
      assertValidStaticShell(shell, kind, topRoute);
    }

    // 4. Validate Bundle & Dataset shells (Dataset -> isPartOf + DCAT v3)
    const bundleShell = await fetchAndParseStaticShell(
      request,
      '/paquetes/bcb-semanal',
      baseURL
    );
    assertValidStaticShell(bundleShell, 'bundle', '/paquetes/bcb-semanal');

    const datasetShell = await fetchAndParseStaticShell(
      request,
      fixtures.datasetWithVariablesAndSha256.canonicalRoute,
      baseURL
    );
    assertValidStaticShell(
      datasetShell,
      'dataset',
      fixtures.datasetWithVariablesAndSha256.canonicalRoute
    );

    // 5. Validate Semantic Concept shells (DefinedTerm.isPartOf === undefined)
    for (const conceptRoute of [
      fixtures.conceptWithAliases.canonicalRoute,
      fixtures.conceptWithFootnotesAndMdLinks.canonicalRoute,
    ]) {
      const cShell = await fetchAndParseStaticShell(request, conceptRoute, baseURL);
      assertValidStaticShell(cShell, 'concept', conceptRoute);
    }

    // 6. Validate OWID View shell & ALL 9 Department shells (01..09)
    const viewShell = await fetchAndParseStaticShell(
      request,
      fixtures.timeSeriesView.canonicalRoute,
      baseURL
    );
    assertValidStaticShell(
      viewShell,
      'owid-view',
      fixtures.timeSeriesView.canonicalRoute
    );

    for (const dept of CANONICAL_9_DEPARTMENTS) {
      const deptShell = await fetchAndParseStaticShell(request, dept.route, baseURL);
      assertValidStaticShell(deptShell, 'department', dept.route);
    }

    // 7. Verify live browser hydration parity
    const guard = WasmAndNetworkGuard.attach(page);
    await assertStaticShellHydrationParity(
      request,
      page,
      fixtures.conceptWithAliases.canonicalRoute,
      'concept',
      fixtures.conceptWithAliases.canonicalRoute,
      baseURL
    );
    await assertStaticShellHydrationParity(
      request,
      page,
      '/paquetes/ine-dpa/departamentos/02',
      'department',
      '/paquetes/ine-dpa/departamentos/02',
      baseURL
    );
    guard.assertCleanEditorialSurface('T4-J04');
  });
});
