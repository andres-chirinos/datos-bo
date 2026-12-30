import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { fetchApp, getBasePathPrefix, resolveAppUrl } from './routes';

export interface OwidViewFixture {
  nodeKey: string;
  bundleSlug: string;
  viewPath: string;
  canonicalRoute: string;
  title: string;
  chartKind: string;
  mapLevel?: 'departamento' | 'municipio' | null;
  rowCount: number;
  timeField?: string;
  entityField?: string;
}

export interface ConceptWikiFixture {
  nodeKey: string;
  bundleSlug: string;
  relativePath: string;
  canonicalRoute: string;
  legacyHashRoute: string;
  legacyFlatRoute: string;
  title: string;
  okfType: string;
  aliases: string[];
  unaccentedSearchTerm: string;
  hasFootnotes: boolean;
  sourceCount: number;
  hasRelativeMdLinksInRawSource: boolean;
  expectedDefaultOpenWikidataBox: 1 | 2 | 3;
  searchableHiddenToken: string;
}

export const EXPECTED_11_INSTITUTIONS = [
  'INE',
  'BCB',
  'ASFI',
  'ANH',
  'AGETIC',
  'OEP',
  'SENAMHI',
  'Ministerio Público',
  'MEFP',
  'CNDC',
  'GeoBolivia',
] as const;

export const PROMOTED_FEDERATED_BUNDLES = [
  'ciencia',
  'bcb-data',
  'seprec-data',
  'obs-organo-judicial',
] as const;

export const CURATED_FEDERATED_VIEW_BUNDLES = [
  'obscd',
  'ine-data',
  'bo-comex',
  'snis',
  'inmobiliaria-bo',
  'bo-combustible',
  'ciencia',
] as const;

export const CANONICAL_9_DEPARTMENTS = [
  { code: '01', name: 'Chuquisaca', sigla: 'CHQ', route: '/paquetes/ine-dpa/departamentos/01' },
  { code: '02', name: 'La Paz', sigla: 'LPZ', route: '/paquetes/ine-dpa/departamentos/02' },
  { code: '03', name: 'Cochabamba', sigla: 'CBB', route: '/paquetes/ine-dpa/departamentos/03' },
  { code: '04', name: 'Oruro', sigla: 'ORU', route: '/paquetes/ine-dpa/departamentos/04' },
  { code: '05', name: 'Potosí', sigla: 'PTS', route: '/paquetes/ine-dpa/departamentos/05' },
  { code: '06', name: 'Tarija', sigla: 'TJA', route: '/paquetes/ine-dpa/departamentos/06' },
  { code: '07', name: 'Santa Cruz', sigla: 'SCZ', route: '/paquetes/ine-dpa/departamentos/07' },
  { code: '08', name: 'Beni', sigla: 'BEN', route: '/paquetes/ine-dpa/departamentos/08' },
  { code: '09', name: 'Pando', sigla: 'PND', route: '/paquetes/ine-dpa/departamentos/09' },
] as const;

export const EXPECTED_5_TOP_NAV_LABELS = [
  'Inicio',
  'Gráficas',
  'Tableros',
  'Catálogo',
  'Acerca',
] as const;

export const EXPECTED_4_CATALOGO_TABS = [
  'Conceptos',
  'Paquetes',
  'Variables',
  'Mapa de cruces',
] as const;

export const EXPECTED_5_OWID_TABS = [
  'Gráfico',
  'Mapa',
  'Tabla',
  'Fuentes',
  'Descargar',
] as const;

export interface PortalTestFixtures {
  basePathPrefix: string;
  resolveUrl(appRoute: string): string;
  supporterName: 'DataUMSA';
  expected11Institutions: typeof EXPECTED_11_INSTITUTIONS;
  promotedFederatedBundles: typeof PROMOTED_FEDERATED_BUNDLES;
  curatedFederatedViewBundles: typeof CURATED_FEDERATED_VIEW_BUNDLES;
  localToExternalSiblingPair: {
    localSummarySlug: string;
    expandedExternalSlug: string;
  };
  timeSeriesView: OwidViewFixture;
  departmentMapView: OwidViewFixture;
  municipalityMapView: OwidViewFixture;
  conceptWithAliases: ConceptWikiFixture;
  conceptWithFootnotesAndMdLinks: ConceptWikiFixture;
  datasetWithVariablesAndSha256: ConceptWikiFixture;
  departments9: ReadonlyArray<{ code: string; name: string; sigla: string; route: string }>;
  coldLoadMunicipality: { code: '020101'; route: '/paquetes/ine-dpa/municipios/020101' };
  sharedInstitutionRoute: string;
  bundleSummaries: Array<Record<string, unknown>>;
  portalConfig: Record<string, unknown>;
}

export function parseNdjson(rawText: string): Array<Record<string, unknown>> {
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/**
 * Fetches Stage A `bundle_summaries.ndjson` from canonical `/tables/bundle_summaries.ndjson`,
 * falling back to `/bundle_summaries.ndjson` only if `/tables/bundle_summaries.ndjson` returns 404.
 * Unconditionally asserts HTTP 200 and non-empty parsed NDJSON rows.
 */
export async function fetchBundleSummariesNdjson(
  request: APIRequestContext,
  baseURL?: string
): Promise<Array<Record<string, unknown>>> {
  let res = await fetchApp(request, '/tables/bundle_summaries.ndjson', baseURL);
  if (res.status() === 404) {
    res = await fetchApp(request, '/bundle_summaries.ndjson', baseURL);
  }
  expect(
    res.status(),
    'Expected HTTP 200 on /tables/bundle_summaries.ndjson (or fallback /bundle_summaries.ndjson)'
  ).toBe(200);
  const rows = parseNdjson(await res.text());
  expect(rows.length, 'Expected non-empty NDJSON rows in bundle_summaries.ndjson').toBeGreaterThan(
    0
  );
  return rows;
}

const VIEW_ENVELOPE_SCALAR_KEYS = new Set([
  'schema_version',
  'generated_at',
  'bundle_slug',
  'version',
  'count',
  'total',
]);

function unwrapViewPayloadMap(raw: unknown): Record<string, Record<string, unknown>> {
  if (!raw) return {};
  if (Array.isArray(raw)) {
    const out: Record<string, Record<string, unknown>> = {};
    raw.forEach((entry, idx) => {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const obj = entry as Record<string, unknown>;
        const key =
          (typeof obj.node_key === 'string' && obj.node_key) ||
          (typeof obj.view_key === 'string' && obj.view_key) ||
          (typeof obj.id === 'string' && obj.id) ||
          `item_${idx}`;
        out[key] = { node_key: key, ...obj };
      }
    });
    return out;
  }
  if (typeof raw === 'object') {
    const root = raw as Record<string, unknown>;
    if (root.items && typeof root.items === 'object') {
      return unwrapViewPayloadMap(root.items);
    }
    if (root.views && typeof root.views === 'object') {
      return unwrapViewPayloadMap(root.views);
    }
    const out: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of Object.entries(root)) {
      if (VIEW_ENVELOPE_SCALAR_KEYS.has(k)) continue;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const obj = v as Record<string, unknown>;
        const resolvedKey =
          (typeof obj.node_key === 'string' && obj.node_key) ||
          (typeof obj.view_key === 'string' && obj.view_key) ||
          k;
        out[k] = {
          node_key: resolvedKey,
          ...obj,
        };
      }
    }
    return out;
  }
  return {};
}

/**
 * Unwraps `view_previews.json` regardless of whether entries are wrapped in
 * `{ schema_version, generated_at, items: { ... } }`, `{ views: { ... } }`, `Array`,
 * or a direct `node_key -> payload` map.
 */
export function normalizeViewPreviews(raw: unknown): Array<Record<string, unknown>> {
  return Object.values(unwrapViewPayloadMap(raw));
}

/**
 * Unwraps `packs/views-<bundle>.json` into a `node_key -> payload` map, ignoring scalar
 * envelope keys (`schema_version`, `generated_at`, `bundle_slug`) and unwrapping `.items` / `.views`.
 */
export function normalizeViewPack(raw: unknown): Record<string, Record<string, unknown>> {
  return unwrapViewPayloadMap(raw);
}

/**
 * Loads public catalog JSON/NDJSON fixtures over HTTP and fails fast if the portal
 * artifacts are missing or unimplemented (guaranteed failure against stub servers).
 */
export async function loadPortalFixtures(
  request: APIRequestContext,
  baseURL?: string
): Promise<PortalTestFixtures> {
  const configRes = await fetchApp(request, '/portal.config.json', baseURL);
  expect(configRes.status(), 'Expected HTTP 200 on /portal.config.json').toBe(200);
  const portalConfig = (await configRes.json()) as Record<string, unknown>;

  const bundleSummaries = await fetchBundleSummariesNdjson(request, baseURL);
  expect(bundleSummaries.length).toBeGreaterThanOrEqual(27);

  let bcbRows = 52;
  const bcbPackRes = await fetchApp(request, '/packs/views-bcb-semanal.json', baseURL);
  if (bcbPackRes.status() === 200) {
    const bcbPack = normalizeViewPack(await bcbPackRes.json());
    const rinView =
      bcbPack['bcb-semanal:views/evolucion_rin'] ||
      bcbPack['views/evolucion_rin'] ||
      Object.values(bcbPack)[0];
    if (rinView && Array.isArray(rinView.rows)) {
      bcbRows = rinView.rows.length;
    }
  }

  return {
    basePathPrefix: getBasePathPrefix(baseURL),
    resolveUrl: (appRoute: string) => resolveAppUrl(baseURL, appRoute),
    supporterName: 'DataUMSA',
    expected11Institutions: EXPECTED_11_INSTITUTIONS,
    promotedFederatedBundles: PROMOTED_FEDERATED_BUNDLES,
    curatedFederatedViewBundles: CURATED_FEDERATED_VIEW_BUNDLES,
    localToExternalSiblingPair: {
      localSummarySlug: 'bcb-semanal',
      expandedExternalSlug: 'bcb-data',
    },
    timeSeriesView: {
      nodeKey: 'bcb-semanal:views/evolucion_rin',
      bundleSlug: 'bcb-semanal',
      viewPath: 'views/evolucion_rin',
      canonicalRoute: '/paquetes/bcb-semanal/views/evolucion_rin',
      title: 'Evolución de Reservas Internacionales',
      chartKind: 'line',
      mapLevel: null,
      rowCount: bcbRows,
      timeField: 'fecha',
    },
    departmentMapView: {
      nodeKey: 'ine-dpa:views/cruce_cartera_departamentos',
      bundleSlug: 'ine-dpa',
      viewPath: 'views/cruce_cartera_departamentos',
      canonicalRoute: '/paquetes/ine-dpa/views/cruce_cartera_departamentos',
      title: 'Cartera',
      chartKind: 'map',
      mapLevel: 'departamento',
      rowCount: 9,
      entityField: 'departamento',
    },
    municipalityMapView: {
      nodeKey: 'ine-dpa:views/cruce_mortalidad_municipios',
      bundleSlug: 'ine-dpa',
      viewPath: 'views/cruce_mortalidad_municipios',
      canonicalRoute: '/paquetes/ine-dpa/views/cruce_mortalidad_municipios',
      title: 'Defunciones Registradas por Municipio',
      chartKind: 'map',
      mapLevel: 'municipio',
      rowCount: 339,
      entityField: 'municipio',
    },
    conceptWithAliases: {
      nodeKey: 'agetic-data:concepts/digital_citizenship',
      bundleSlug: 'agetic-data',
      relativePath: 'concepts/digital_citizenship',
      canonicalRoute: '/paquetes/agetic-data/concepts/digital_citizenship',
      legacyHashRoute: '/#/concepto/agetic-data:concepts/digital_citizenship',
      legacyFlatRoute: '/concepto/agetic-data:concepts/digital_citizenship',
      title: 'Ciudadanía Digital',
      okfType: 'Concept',
      aliases: ['Digital citizenship', 'Ciudadano Digital', 'E-citizenship'],
      unaccentedSearchTerm: 'ciudadania digital',
      hasFootnotes: false,
      sourceCount: 1,
      hasRelativeMdLinksInRawSource: false,
      expectedDefaultOpenWikidataBox: 1,
      searchableHiddenToken: 'AGETIC',
    },
    conceptWithFootnotesAndMdLinks: {
      nodeKey: 'meteorologia-bolivia:variables/name_province',
      bundleSlug: 'meteorologia-bolivia',
      relativePath: 'variables/name_province',
      canonicalRoute: '/paquetes/meteorologia-bolivia/variables/name_province',
      legacyHashRoute: '/#/concepto/meteorologia-bolivia:variables/name_province',
      legacyFlatRoute: '/concepto/meteorologia-bolivia:variables/name_province',
      title: 'Provincia',
      okfType: 'Variable',
      aliases: ['name_province'],
      unaccentedSearchTerm: 'name_province',
      hasFootnotes: true,
      sourceCount: 1,
      hasRelativeMdLinksInRawSource: true,
      expectedDefaultOpenWikidataBox: 1,
      searchableHiddenToken: 'meteorologia',
    },
    datasetWithVariablesAndSha256: {
      nodeKey: 'bcb-semanal:dataset',
      bundleSlug: 'bcb-semanal',
      relativePath: 'dataset',
      canonicalRoute: '/paquetes/bcb-semanal/dataset',
      legacyHashRoute: '/#/concepto/bcb-semanal:dataset',
      legacyFlatRoute: '/concepto/bcb-semanal:dataset',
      title: 'Reservas Internacionales',
      okfType: 'Dataset',
      aliases: ['RIN', 'BCB'],
      unaccentedSearchTerm: 'reservas internacionales',
      hasFootnotes: false,
      sourceCount: 1,
      hasRelativeMdLinksInRawSource: false,
      expectedDefaultOpenWikidataBox: 3,
      searchableHiddenToken: '75ae7d49',
    },
    departments9: CANONICAL_9_DEPARTMENTS,
    coldLoadMunicipality: {
      code: '020101',
      route: '/paquetes/ine-dpa/municipios/020101',
    },
    sharedInstitutionRoute: '/paquetes/datos-gob-bo/classifications/entidades_publicas/INE',
    bundleSummaries,
    portalConfig,
  };
}

/**
 * Positively asserts that the rendered page is the genuine Datos Bolivia Minimalist Institutional
 * Portal (`#FAFAF8` paper header + `#E4E2DC` hairline rule + `#1D4E6E` slate-navy brand + `<main>`).
 * Calling this inside every negative/edge spec guarantees 100% deterministic failure against stubs!
 */
export async function assertInstitutionalPortalShell(
  page: Page,
  contextLabel = 'institutional-shell'
): Promise<void> {
  const initialIsStub = await page.evaluate(() => /Stub Unimplemented/i.test(document.title));
  expect(initialIsStub, `[${contextLabel}] Stub page must fail`).toBe(false);

  const header = page.locator('header, [role="banner"]').first();
  await expect(header, `[${contextLabel}] Expected institutional <header>`).toBeVisible();

  await page
    .waitForFunction(
      () => {
        if (/Stub Unimplemented/i.test(document.title)) return true;
        if (document.querySelector('[data-route-loading="true"]')) return false;
        const main = document.querySelector('main');
        const mainTextLen = (main?.textContent || '').trim().length;
        if (mainTextLen <= 30) return false;
        const candidates = Array.from(
          document.querySelectorAll('header, [role="banner"], header *')
        );
        let hasPaper = false;
        let hasBrand = false;
        for (const el of candidates) {
          const cs = window.getComputedStyle(el);
          if (
            cs.backgroundColor === 'rgb(255, 255, 255)' ||
            cs.backgroundColor.startsWith('rgba(255, 255, 255,') ||
            cs.borderBottomColor === 'rgb(226, 230, 234)'
          ) {
            hasPaper = true;
          }
          if (
            cs.color === 'rgb(26, 86, 142)' ||
            cs.borderBottomColor === 'rgb(26, 86, 142)' ||
            cs.backgroundColor === 'rgb(26, 86, 142)'
          ) {
            hasBrand = true;
          }
        }
        return hasPaper && hasBrand;
      },
      { timeout: 10_000 }
    )
    .catch(() => undefined);

  const styleCheck = await page.evaluate(() => {
    const candidates = Array.from(
      document.querySelectorAll('header, [role="banner"], header *')
    );
    let hasInstitutionalPaperBar = false;
    let hasSlateNavyBrand = false;

    for (const el of candidates) {
      const cs = window.getComputedStyle(el);
      if (
        cs.backgroundColor === 'rgb(255, 255, 255)' ||
        cs.backgroundColor.startsWith('rgba(255, 255, 255,') ||
        cs.borderBottomColor === 'rgb(226, 230, 234)'
      ) {
        hasInstitutionalPaperBar = true;
      }
      if (
        cs.color === 'rgb(26, 86, 142)' ||
        cs.borderBottomColor === 'rgb(26, 86, 142)' ||
        cs.backgroundColor === 'rgb(26, 86, 142)'
      ) {
        hasSlateNavyBrand = true;
      }
    }
    const main = document.querySelector('main');
    const mainTextLen = (main?.textContent || '').trim().length;
    const isStub = /Stub Unimplemented/i.test(document.title);
    return {
      hasInstitutionalPaperBar,
      hasSlateNavyBrand,
      hasMain: Boolean(main),
      mainTextLen,
      isStub,
    };
  });

  expect(styleCheck.isStub, `[${contextLabel}] Stub page must fail`).toBe(false);
  expect(
    styleCheck.hasInstitutionalPaperBar,
    `[${contextLabel}] Expected clean white institutional #FFFFFF/#E2E6EA header`
  ).toBe(true);
  expect(
    styleCheck.hasSlateNavyBrand,
    `[${contextLabel}] Expected #1A568E (rgb(26, 86, 142)) editorial blue brand/ink`
  ).toBe(true);
  expect(styleCheck.hasMain, `[${contextLabel}] Expected <main> landmark`).toBe(true);
  expect(styleCheck.mainTextLen, `[${contextLabel}] Expected rendered <main> content`).toBeGreaterThan(30);
}

const VISIBLE_PRIMARY_NAV_SELECTOR =
  'header nav:visible, [role="banner"] nav:visible, dialog[open] nav:visible, [popover]:popover-open nav:visible, header [role="navigation"]:visible';

/**
 * Opens the top mobile navigation menu if the viewport is narrow and links are collapsed.
 * Explicitly excludes search/omnibox buttons (`aria-label` / `title` / text matching
 * `/buscar|search|omnibox|⌘\s*k|ctrl/i`) so it never triggers `⌘K` by mistake.
 */
export async function openTopNavIfCollapsed(page: Page): Promise<void> {
  const inicioLink = page
    .locator(
      'header nav:visible a, [role="banner"] nav:visible a, dialog[open] nav:visible a, [popover]:popover-open nav:visible a, header [role="navigation"]:visible a'
    )
    .filter({ hasText: /^Inicio$/ })
    .first();

  if (await inicioLink.isVisible().catch(() => false)) {
    return;
  }

  const clickedNamedMenu = await page.evaluate(() => {
    const searchRe = /buscar|search|omnibox|⌘\s*k|ctrl/i;
    const menuRe = /men[uú]|navegaci[oó]n|navigation|abrir|hamburg/i;
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('header button, [role="banner"] button')
    ).filter((btn) => {
      const cs = window.getComputedStyle(btn);
      const rect = btn.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || rect.width === 0 || rect.height === 0) {
        return false;
      }
      const combinedLabel = [
        btn.textContent || '',
        btn.getAttribute('aria-label') || '',
        btn.getAttribute('title') || '',
      ].join(' ');
      return !searchRe.test(combinedLabel);
    });

    const explicitMenu = buttons.find((btn) => {
      const combinedLabel = [
        btn.textContent || '',
        btn.getAttribute('aria-label') || '',
        btn.getAttribute('title') || '',
      ].join(' ');
      return menuRe.test(combinedLabel) || btn.hasAttribute('aria-expanded');
    });

    const target = explicitMenu || buttons[0];
    if (target) {
      target.click();
      return true;
    }
    return false;
  });

  if (clickedNamedMenu) {
    await expect(
      page.locator(VISIBLE_PRIMARY_NAV_SELECTOR).first()
    ).toBeVisible();
  }
}

/**
 * Returns visible primary top-navigation links (opening mobile menu if collapsed).
 */
export async function getVisiblePrimaryNavTexts(page: Page): Promise<string[]> {
  await assertInstitutionalPortalShell(page, 'top-nav');
  await openTopNavIfCollapsed(page);

  const navCandidates = page.locator(VISIBLE_PRIMARY_NAV_SELECTOR);
  await expect(navCandidates.first()).toBeVisible();

  const texts = await navCandidates.evaluateAll((navs) => {
    const nonPrimaryNavRe = /miga|breadcrumb|contenido|[ií]ndice|toc|pie|footer/i;
    const primaryNav =
      navs.find((n) => !nonPrimaryNavRe.test(n.getAttribute('aria-label') || '')) || navs[0];
    if (!primaryNav) return [];
    return Array.from(primaryNav.querySelectorAll('a'))
      .filter((a) => {
        const cs = window.getComputedStyle(a);
        const rect = a.getBoundingClientRect();
        return (
          cs.display !== 'none' &&
          cs.visibility !== 'hidden' &&
          rect.width > 0 &&
          rect.height > 0
        );
      })
      .map((a) => (a.textContent || '').replace(/\s+/g, ' ').trim())
      .filter((t) => t.length > 0 && !/^Datos Bolivia$/i.test(t));
  });
  return texts;
}

/**
 * Clicks one of the 5 primary top-nav entries (`Inicio`, `Gráficas`, `Tableros`, `Catálogo`, `Acerca`),
 * automatically opening the mobile drawer when running under `mobile-chromium` (`390x844`).
 */
export async function clickTopNavEntry(
  page: Page,
  entryName: (typeof EXPECTED_5_TOP_NAV_LABELS)[number]
): Promise<void> {
  await openTopNavIfCollapsed(page);
  const link = page
    .locator(VISIBLE_PRIMARY_NAV_SELECTOR)
    .getByRole('link', { name: new RegExp(`^${entryName}$`, 'i') })
    .first();
  await expect(link).toBeVisible();
  await link.click();
}

/**
 * Locates the 4 discovery tabs in `/catalogo` semantically (`role="tab"` or tablist buttons).
 */
export function getCatalogoTabsLocator(page: Page): Locator {
  return page.locator(
    'main [role="tablist"] [role="tab"], main [focusgroup*="tablist"] button, main [role="tablist"] button'
  );
}

/**
 * Shared viewport zero-horizontal-overflow and landmark containment assertion.
 * Passes Playwright's configured viewport width into `page.evaluate(...)` so that under
 * `mobile-chromium` (`390x844`, `isMobile: true`), Chromium's layout-viewport auto-expansion
 * (`window.innerWidth > 390` + zoom-out) on overflowing elements is deterministically caught.
 */
export async function assertZeroHorizontalOverflow(
  page: Page,
  label: string
): Promise<void> {
  await assertInstitutionalPortalShell(page, label);
  await page.evaluate(async () => {
    if (document.fonts) {
      await document.fonts.ready;
    }
  });

  const configuredWidth = page.viewportSize()?.width ?? null;

  const metrics = await page.evaluate((cfgWidth: number | null) => {
    const innerWidth = window.innerWidth;
    const visualVw = Math.round(window.visualViewport?.width || innerWidth);
    const effectiveVw = cfgWidth ?? visualVw;
    const docScrollWidth = document.documentElement.scrollWidth;
    const bodyScrollWidth = document.body?.scrollWidth || 0;
    const maxScrollWidth = Math.max(docScrollWidth, bodyScrollWidth);

    const checkSelectors = ['header', 'main h1', 'dialog[open]', '[popover]:popover-open'];
    const overflowingLandmarks: string[] = [];

    for (const sel of checkSelectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && (rect.left < -2 || rect.right > effectiveVw + 2)) {
        overflowingLandmarks.push(
          `${sel} (left=${Math.round(rect.left)}, right=${Math.round(rect.right)}, effectiveVw=${effectiveVw})`
        );
      }
    }

    return { effectiveVw, innerWidth, maxScrollWidth, overflowingLandmarks };
  }, configuredWidth);

  expect(
    metrics.innerWidth,
    `[${label}] Expected layout viewport innerWidth (${metrics.innerWidth}) <= configured viewport (${metrics.effectiveVw} + 1)`
  ).toBeLessThanOrEqual(metrics.effectiveVw + 1);
  expect(
    metrics.maxScrollWidth,
    `[${label}] Expected 0 horizontal page overflow (maxScrollWidth=${metrics.maxScrollWidth} <= viewport=${metrics.effectiveVw} + 1)`
  ).toBeLessThanOrEqual(metrics.effectiveVw + 1);
  expect(
    metrics.overflowingLandmarks,
    `[${label}] Primary landmarks clipped outside viewport`
  ).toEqual([]);
}

export async function openOmnibox(
  page: Page,
  trigger: 'keyboard' | 'button' = 'keyboard'
): Promise<Locator> {
  await assertInstitutionalPortalShell(page, 'omnibox-shell');

  // If a mobile navigation drawer <dialog open> (without search input) is open, close it first
  const nonSearchDialog = page
    .locator('dialog[open]')
    .filter({ hasNot: page.locator('input') });
  if ((await nonSearchDialog.count()) > 0) {
    await page.keyboard.press('Escape');
  }

  if (trigger === 'keyboard') {
    await page.keyboard.press('Control+k');
  } else {
    const btn = page
      .locator('header, [role="banner"]')
      .getByRole('button', { name: /buscar|⌘\s*K|Ctrl\s*\+?\s*K|b[uú]squeda/i })
      .first();
    await expect(btn).toBeVisible();
    await btn.click();
  }
  const dialog = page
    .locator('dialog[open]')
    .filter({ has: page.locator('input') })
    .first();
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function openCitationWidget(page: Page): Promise<Locator> {
  await assertInstitutionalPortalShell(page, 'citation-shell');
  const trigger = page
    .locator('button, summary, a[role="button"]')
    .filter({ hasText: /Citar este recurso/i })
    .first();
  await expect(trigger).toBeVisible();

  const parentDetails = trigger.locator('xpath=ancestor::details[1]');
  const isDetailsOpen =
    (await parentDetails.count()) > 0 &&
    (await parentDetails.getAttribute('open')) !== null;

  if (!isDetailsOpen) {
    await trigger.click();
  }

  const container = page
    .locator('dialog[open], [popover]:popover-open, details[open], section, aside, main div')
    .filter({ hasText: /BibTeX/i })
    .filter({ hasText: /APA/i })
    .last();
  await expect(container).toBeVisible();
  return container;
}

export const WIKIDATA_BOX_HEADING_RES: Record<1 | 2 | 3 | 4, RegExp> = {
  1: /Identificadores y equivalencias sem[aá]nticas/i,
  2: /Descargas,\s*distribuciones y verificaci[oó]n/i,
  3: /Diccionario de variables y contratos/i,
  4: /Procedencia institucional,\s*calidad/i,
};

let beforeMatchMarkerSeq = 0;

/**
 * Dispatches `beforematch` on a `[hidden="until-found"]` target WITHOUT suffering from
 * Playwright lazy-locator re-evaluation after the `hidden` attribute is removed.
 * Atomically tags the element with a unique `data-e2e-bm-target` attribute inside the same
 * `.evaluate()` call that verifies `hidden === "until-found"` and `display !== "none"`,
 * polls the tagged element until `getAttribute("hidden") === null` and `height > 0`,
 * and cleans up the temporary attribute.
 */
export async function triggerBeforeMatchAndAssertRevealed(
  page: Page,
  targetHiddenLocator: Locator,
  label = 'beforematch-reveal'
): Promise<void> {
  await expect(
    targetHiddenLocator,
    `[${label}] Expected target [hidden="until-found"] element to exist before beforematch`
  ).toHaveCount(1);

  beforeMatchMarkerSeq += 1;
  const uid = `bm-${Date.now()}-${beforeMatchMarkerSeq}`;

  const preState = await targetHiddenLocator.evaluate((el, markerUid: string) => {
    const hiddenAttr = el.getAttribute('hidden');
    const display = window.getComputedStyle(el).display;
    el.setAttribute('data-e2e-bm-target', markerUid);
    el.dispatchEvent(new Event('beforematch', { bubbles: true }));
    return { hiddenAttr, display };
  }, uid);

  expect(
    preState.hiddenAttr,
    `[${label}] Expected hidden="until-found" attribute prior to beforematch`
  ).toBe('until-found');
  expect(
    preState.display,
    `[${label}] [hidden="until-found"] element must NOT have display:none`
  ).not.toBe('none');

  const revealedTarget = page.locator(`[data-e2e-bm-target="${uid}"]`);
  try {
    await expect
      .poll(async () => revealedTarget.getAttribute('hidden'), {
        message: `[${label}] Expected beforematch handler to clear hidden="until-found"`,
      })
      .toBeNull();
    await expect(
      revealedTarget,
      `[${label}] Expected revealed panel to be visible after beforematch`
    ).toBeVisible();
    const box = await revealedTarget.boundingBox();
    expect(
      box?.height ?? 0,
      `[${label}] Expected revealed panel height > 0 after beforematch`
    ).toBeGreaterThan(0);
  } finally {
    await revealedTarget
      .evaluate((el) => el.removeAttribute('data-e2e-bm-target'))
      .catch(() => {});
  }
}

/**
 * Asserts hexadecimal commit SHA or SHA-256 fixity (`/\b[0-9a-f]{7,64}\b/i`) in FORCE11 citation
 * payloads after stripping numeric Zenodo DOI suffixes (`zenodo.22986311`) so the DOI number
 * itself cannot falsely satisfy the hex SHA regex.
 */
export function assertForce11ShaFixity(citationPayload: string, label = 'force11-sha'): void {
  const withoutDoi = citationPayload
    .replace(/10\.\d+\/zenodo\.\d+/gi, '')
    .replace(/zenodo\.\d+/gi, '');
  expect(
    withoutDoi,
    `[${label}] Expected hexadecimal commit SHA or SHA-256 fixity token (/\\b[0-9a-f]{7,64}\\b/i) in FORCE11 citation`
  ).toMatch(/\b[0-9a-f]{7,64}\b/i);
}
