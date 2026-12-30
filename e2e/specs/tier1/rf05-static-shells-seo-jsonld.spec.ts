import { expect, test } from '@playwright/test';
import { CANONICAL_9_DEPARTMENTS } from '../../helpers/catalog-fixtures';
import {
  assertValidStaticShell,
  CANONICAL_ORIGIN_PREFIX,
  fetchAndParseStaticShell,
} from '../../helpers/jsonld-validator';
import { fetchApp } from '../../helpers/routes';

test.describe('Tier 1 — RF-05: Static HTML Shells (0 JS), Valid Schema.org & W3C DCAT v3 JSON-LD, 9 Departments, sitemap.xml & llms.txt', () => {
  test('T1-RF05-01: Primary 5 routes (/, /graficas, /tableros, /catalogo, /acerca) serve pre-rendered static HTML shells with canonical www. URLs', async ({
    request,
    baseURL,
  }) => {
    const routes = ['/', '/graficas', '/tableros', '/catalogo', '/acerca'] as const;
    const titles = new Set<string>();

    for (const route of routes) {
      const shell = await fetchAndParseStaticShell(request, route, baseURL);
      const kind = route === '/' ? 'home' : route === '/tableros' ? 'tableros' : 'top-route';
      assertValidStaticShell(shell, kind, route);
      titles.add(shell.title);
    }

    expect(titles.size, 'Expected distinct <title> across primary routes').toBe(5);
  });

  test('T1-RF05-02: Bundle shell (/paquetes/ine-dpa) and OWID chart shell (/paquetes/bcb-semanal/views/evolucion_rin) expose route-specific SEO & JSON-LD', async ({
    request,
    baseURL,
  }) => {
    const bundleShell = await fetchAndParseStaticShell(
      request,
      '/paquetes/ine-dpa',
      baseURL
    );
    assertValidStaticShell(bundleShell, 'bundle', '/paquetes/ine-dpa');
    expect(bundleShell.title).toMatch(/INE|DPA|Territorial/i);

    const viewShell = await fetchAndParseStaticShell(
      request,
      '/paquetes/bcb-semanal/views/evolucion_rin',
      baseURL
    );
    assertValidStaticShell(
      viewShell,
      'owid-view',
      '/paquetes/bcb-semanal/views/evolucion_rin'
    );
    expect(viewShell.title).toMatch(/Reservas|BCB/i);
  });

  test('T1-RF05-03: Dataset static shell (/paquetes/bcb-semanal/dataset) emits valid Schema.org Dataset -> isPartOf Bundle + W3C DCAT v3 semantics', async ({
    request,
    baseURL,
  }) => {
    const datasetShell = await fetchAndParseStaticShell(
      request,
      '/paquetes/bcb-semanal/dataset',
      baseURL
    );
    assertValidStaticShell(datasetShell, 'dataset', '/paquetes/bcb-semanal/dataset');
    expect(datasetShell.rawHtml).toContain(`${CANONICAL_ORIGIN_PREFIX}/paquetes/bcb-semanal`);
  });

  test('T1-RF05-04: Semantic Concept shell (/paquetes/agetic-data/concepts/digital_citizenship) models WebPage -> DefinedTerm -> inDefinedTermSet -> DefinedTermSet -> isPartOf Bundle', async ({
    request,
    baseURL,
  }) => {
    const conceptShell = await fetchAndParseStaticShell(
      request,
      '/paquetes/agetic-data/concepts/digital_citizenship',
      baseURL
    );
    assertValidStaticShell(
      conceptShell,
      'concept',
      '/paquetes/agetic-data/concepts/digital_citizenship'
    );
    expect(conceptShell.title).toMatch(/Ciudadan[ií]a Digital/i);
  });

  test('T1-RF05-05: All 9 canonical INE DPA departments (01..09) have dedicated pre-rendered static HTML shells', async ({
    request,
    baseURL,
  }) => {
    for (const dept of CANONICAL_9_DEPARTMENTS) {
      const shell = await fetchAndParseStaticShell(request, dept.route, baseURL);
      assertValidStaticShell(shell, 'department', dept.route);
      expect(
        `${shell.title} ${shell.metaDescription}`,
        `Expected department shell ${dept.code} to mention ${dept.name}`
      ).toContain(dept.name);
    }
  });

  test('T1-RF05-06: sitemap.xml and llms.txt return HTTP 200 with canonical https://www.andreschirinos.com/datos-bo URLs covering primary routes, bundles, views, and 9 departments', async ({
    request,
    baseURL,
  }) => {
    const sitemapRes = await fetchApp(request, '/sitemap.xml', baseURL);
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain('<urlset');
    expect(sitemapXml).toContain(`${CANONICAL_ORIGIN_PREFIX}/graficas`);
    expect(sitemapXml).toContain(`${CANONICAL_ORIGIN_PREFIX}/tableros`);
    expect(sitemapXml).toContain(`${CANONICAL_ORIGIN_PREFIX}/catalogo`);
    expect(sitemapXml).toContain(`${CANONICAL_ORIGIN_PREFIX}/paquetes/ine-dpa`);

    for (const dept of CANONICAL_9_DEPARTMENTS) {
      expect(sitemapXml).toContain(`${CANONICAL_ORIGIN_PREFIX}${dept.route}`);
    }

    const llmsRes = await fetchApp(request, '/llms.txt', baseURL);
    expect(llmsRes.status()).toBe(200);
    const llmsTxt = await llmsRes.text();
    expect(llmsTxt).toContain(`${CANONICAL_ORIGIN_PREFIX}/paquetes/`);
  });
});
