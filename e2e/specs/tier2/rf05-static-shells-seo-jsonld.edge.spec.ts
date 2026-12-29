import { expect, test } from '@playwright/test';
import { CANONICAL_9_DEPARTMENTS } from '../../helpers/catalog-fixtures';
import {
  assertValidStaticShell,
  CANONICAL_ORIGIN_PREFIX,
  collectAllObjectsDeep,
  fetchAndParseStaticShell,
  hasJsonLdType,
} from '../../helpers/jsonld-validator';
import { fetchApp, resolveAppUrl } from '../../helpers/routes';

test.describe('Tier 2 — RF-05 Edge & Negative: DefinedTerm Schema.org Strictness, 404.html vs 9 Dept Shells, UTF-8 Integrity & No-JS Browser Shell', () => {
  test('T2-RF05-01: Recursive JSON-LD audit across Concept, Classification, Variable, and Crosswalk shells enforces DefinedTerm.isPartOf === undefined', async ({
    request,
    baseURL,
  }) => {
    const semanticRoutes = [
      '/paquetes/agetic-data/concepts/digital_citizenship',
      '/paquetes/ine-dpa/departamentos',
      '/paquetes/ine-dpa/variables/codigo_ine',
      '/paquetes/ine-dpa/crosswalks/municipios_a_ine',
    ];

    for (const route of semanticRoutes) {
      const shell = await fetchAndParseStaticShell(request, route, baseURL);
      assertValidStaticShell(shell, 'concept', route);

      const allObjects = collectAllObjectsDeep(shell.jsonLdNodes);
      const definedTerms = allObjects.filter((o) => hasJsonLdType(o, 'DefinedTerm'));
      expect(definedTerms.length, `Expected DefinedTerm on ${route}`).toBeGreaterThanOrEqual(1);

      for (const term of definedTerms) {
        expect(
          'isPartOf' in term || 'schema:isPartOf' in term || 'dct:isPartOf' in term
        ).toBe(false);
        expect(
          term.inDefinedTermSet ?? term['schema:inDefinedTermSet']
        ).toBeDefined();
      }
    }
  });

  test('T2-RF05-02: Static 404.html SPA bootstrap exists while all 9 departments (01..09) serve dedicated non-fallback HTML shells', async ({
    request,
    baseURL,
  }) => {
    const res404 = await fetchApp(request, '/404.html', baseURL);
    expect(res404.status()).toBe(200);
    const html404 = await res404.text();
    expect(html404).not.toMatch(/Stub 404 SPA Fallback/i);
    expect(html404).toMatch(/<script|id=["']root["']/i);

    for (const dept of CANONICAL_9_DEPARTMENTS) {
      const deptRes = await fetchApp(request, dept.route, baseURL);
      expect(deptRes.status()).toBe(200);
      expect(deptRes.headers()['x-static-fallback']).toBeUndefined();
      const deptHtml = await deptRes.text();
      expect(deptHtml).toContain(
        `${CANONICAL_ORIGIN_PREFIX}/paquetes/ine-dpa/departamentos/${dept.code}`
      );
    }
  });

  test('T2-RF05-03: sitemap.xml and llms.txt contain 0 legacy #/ hashes, 0 flat /concepto/ routes, 0 non-www URLs, and 0 duplicate <loc> tags', async ({
    request,
    baseURL,
  }) => {
    const sitemapRes = await fetchApp(request, '/sitemap.xml', baseURL);
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();

    const locs = Array.from(sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) =>
      m[1].trim()
    );
    expect(locs.length).toBeGreaterThanOrEqual(40);
    expect(new Set(locs).size, 'Expected 0 duplicate <loc> URLs in sitemap.xml').toBe(
      locs.length
    );

    for (const loc of locs) {
      expect(loc.startsWith(CANONICAL_ORIGIN_PREFIX)).toBe(true);
      expect(loc).not.toContain('#/');
      expect(loc).not.toMatch(/\/datos-bo\/concepto\//);
      expect(loc).not.toContain('https://andreschirinos.com/datos-bo');
    }

    const llmsRes = await fetchApp(request, '/llms.txt', baseURL);
    expect(llmsRes.status()).toBe(200);
    const llmsTxt = await llmsRes.text();
    expect(llmsTxt).toContain(CANONICAL_ORIGIN_PREFIX);
    expect(llmsTxt).not.toContain('#/concepto/');
    expect(llmsTxt).not.toContain('https://andreschirinos.com/datos-bo');
  });

  test('T2-RF05-04: Shells containing Spanish diacritics and dashes (Potosí, elecciones-bolivia, bo-comex) preserve valid UTF-8 and parseable JSON-LD', async ({
    request,
    baseURL,
  }) => {
    const potosiShell = await fetchAndParseStaticShell(
      request,
      '/paquetes/ine-dpa/departamentos/05',
      baseURL
    );
    assertValidStaticShell(
      potosiShell,
      'department',
      '/paquetes/ine-dpa/departamentos/05'
    );
    expect(potosiShell.rawHtml).toContain('Potosí');
    expect(potosiShell.rawHtml).not.toContain('Ã³');
    expect(potosiShell.rawHtml).not.toContain('Ã­');

    for (const bundleRoute of ['/paquetes/elecciones-bolivia', '/paquetes/bo-comex']) {
      const shell = await fetchAndParseStaticShell(request, bundleRoute, baseURL);
      assertValidStaticShell(shell, 'bundle', bundleRoute);
      expect(shell.rawHtml).not.toContain('Ã³');
    }
  });

  test('T2-RF05-05: 10 distinct static HTML shells expose 100% pairwise unique <title> and <link rel="canonical"> values', async ({
    request,
    baseURL,
  }) => {
    const tenShellRoutes = [
      '/',
      '/graficas',
      '/tableros',
      '/catalogo',
      '/paquetes/ine-dpa',
      '/paquetes/ine-dpa/departamentos',
      '/paquetes/ine-dpa/municipios',
      '/paquetes/ine-dpa/departamentos/01',
      '/paquetes/ine-dpa/departamentos/02',
      '/paquetes/bcb-semanal/views/evolucion_rin',
    ];

    const titles: string[] = [];
    const canonicals: string[] = [];

    for (const route of tenShellRoutes) {
      const shell = await fetchAndParseStaticShell(request, route, baseURL);
      titles.push(shell.title);
      canonicals.push(shell.canonicalHref);
    }

    expect(new Set(titles).size, 'Expected 10 unique <title> tags').toBe(10);
    expect(new Set(canonicals).size, 'Expected 10 unique canonical URLs').toBe(10);
  });

  test('T2-RF05-06: Browser context with javaScriptEnabled: false receives complete SEO meta tags and JSON-LD on /paquetes/agetic-data/concepts/digital_citizenship', async ({
    browser,
    baseURL,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await noJsContext.newPage();
      const target = resolveAppUrl(
        baseURL,
        '/paquetes/agetic-data/concepts/digital_citizenship'
      );
      const res = await page.goto(target, { waitUntil: 'domcontentloaded' });
      expect(res?.status()).toBe(200);

      const title = await page.title();
      expect(title).toMatch(/Ciudadan[ií]a Digital/i);

      const canonical = await page
        .locator('link[rel="canonical"]')
        .first()
        .getAttribute('href');
      expect(canonical).toBe(
        `${CANONICAL_ORIGIN_PREFIX}/paquetes/agetic-data/concepts/digital_citizenship`
      );

      const ldJsonRaw = await page
        .locator('script[type="application/ld+json"]')
        .first()
        .textContent();
      expect(ldJsonRaw).toBeTruthy();
      const parsed = JSON.parse(ldJsonRaw!);
      expect(JSON.stringify(parsed)).toContain('DefinedTerm');
    } finally {
      await noJsContext.close();
    }
  });
});
