import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { fetchApp, gotoApp } from './routes';

export type ExpectedShellKind =
  | 'home'
  | 'top-route'
  | 'tableros'
  | 'bundle'
  | 'dataset'
  | 'concept'
  | 'owid-view'
  | 'department';

export interface ParsedStaticShell {
  status: number;
  title: string;
  metaDescription: string;
  ogTitle: string;
  ogDescription: string;
  ogUrl: string;
  canonicalHref: string;
  jsonLdNodes: Array<Record<string, unknown>>;
  rawHtml: string;
}

export const CANONICAL_ORIGIN_PREFIX = 'https://www.andreschirinos.com/datos-bo';

function extractTagContent(html: string, tagName: string): string {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(html);
  return m ? decodeHtmlEntities(m[1].trim()) : '';
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function parseAttributes(tagHtml: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(tagHtml)) !== null) {
    attrs[m[1].toLowerCase()] = decodeHtmlEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

function extractMetaContent(html: string, attrName: 'name' | 'property', attrValue: string): string {
  const metaRe = /<meta\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = metaRe.exec(html)) !== null) {
    const attrs = parseAttributes(m[0]);
    if ((attrs[attrName] || '').toLowerCase() === attrValue.toLowerCase()) {
      return (attrs.content || '').trim();
    }
  }
  return '';
}

function extractCanonicalHref(html: string): string {
  const linkRe = /<link\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    const attrs = parseAttributes(m[0]);
    const relTokens = (attrs.rel || '').toLowerCase().split(/\s+/);
    if (relTokens.includes('canonical')) {
      return (attrs.href || '').trim();
    }
  }
  return '';
}

function flattenJsonLdPayload(payload: unknown): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  if (Array.isArray(payload)) {
    for (const item of payload) {
      out.push(...flattenJsonLdPayload(item));
    }
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj['@graph'])) {
      for (const gNode of obj['@graph']) {
        if (gNode && typeof gNode === 'object') {
          const merged = {
            ...(obj['@context'] !== undefined && (gNode as Record<string, unknown>)['@context'] === undefined
              ? { '@context': obj['@context'] }
              : {}),
            ...(gNode as Record<string, unknown>),
          };
          out.push(merged);
        }
      }
    } else {
      out.push(obj);
    }
  }
  return out;
}

function hasExplicitJsonLdType(node: Record<string, unknown>): boolean {
  return Boolean(
    node['@type'] || node.additionalType || node['schema:additionalType']
  );
}

export function hasJsonLdType(node: Record<string, unknown>, targetType: string): boolean {
  const candidates = [
    node['@type'],
    node.additionalType,
    node['schema:additionalType'],
  ];
  const types: unknown[] = [];
  for (const raw of candidates) {
    if (Array.isArray(raw)) types.push(...raw);
    else if (raw) types.push(raw);
  }
  const lower = targetType.toLowerCase();
  return types.some((t) => {
    const s = String(t).toLowerCase();
    return (
      s === lower ||
      s === `schema:${lower}` ||
      s === `dcat:${lower}` ||
      s.endsWith(`/${lower}`) ||
      s.endsWith(`#${lower}`)
    );
  });
}

export function collectAllObjectsDeep(value: unknown): Array<Record<string, unknown>> {
  const collected: Array<Record<string, unknown>> = [];
  const seen = new Set<unknown>();
  function visit(v: unknown): void {
    if (!v || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const el of v) visit(el);
      return;
    }
    const obj = v as Record<string, unknown>;
    collected.push(obj);
    for (const val of Object.values(obj)) {
      visit(val);
    }
  }
  visit(value);
  return collected;
}

function matchesGraphNodeId(node: Record<string, unknown>, id: string): boolean {
  return (
    node['@id'] === id ||
    node.url === id ||
    node['schema:url'] === id
  );
}

function resolveGraphReference(
  refOrObj: unknown,
  allNodes: Array<Record<string, unknown>>
): Record<string, unknown> | undefined {
  if (!refOrObj) return undefined;
  if (Array.isArray(refOrObj)) {
    for (const item of refOrObj) {
      const resolved = resolveGraphReference(item, allNodes);
      if (resolved && hasExplicitJsonLdType(resolved)) return resolved;
    }
    return resolveGraphReference(refOrObj[0], allNodes);
  }
  if (typeof refOrObj === 'string') {
    return (
      allNodes.find((n) => hasExplicitJsonLdType(n) && matchesGraphNodeId(n, refOrObj)) ||
      allNodes.find((n) => Object.keys(n).length > 1 && matchesGraphNodeId(n, refOrObj)) ||
      allNodes.find((n) => matchesGraphNodeId(n, refOrObj))
    );
  }
  if (typeof refOrObj === 'object') {
    const obj = refOrObj as Record<string, unknown>;
    if (hasExplicitJsonLdType(obj)) return obj;
    const id =
      (typeof obj['@id'] === 'string' && obj['@id']) ||
      (typeof obj.url === 'string' && obj.url) ||
      (typeof obj['schema:url'] === 'string' && obj['schema:url']) ||
      '';
    if (id) {
      return (
        allNodes.find(
          (n) => n !== obj && hasExplicitJsonLdType(n) && matchesGraphNodeId(n, id)
        ) ||
        allNodes.find(
          (n) => n !== obj && Object.keys(n).length > 1 && matchesGraphNodeId(n, id)
        ) ||
        obj
      );
    }
    return obj;
  }
  return undefined;
}

function extractRefString(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(extractRefString).join(' ');
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return String(
      o['@id'] ||
        o.url ||
        o['schema:url'] ||
        o.identifier ||
        o['schema:identifier'] ||
        JSON.stringify(o)
    );
  }
  return String(value);
}

export async function fetchAndParseStaticShell(
  request: APIRequestContext,
  url: string,
  baseURL?: string
): Promise<ParsedStaticShell> {
  const res = await fetchApp(request, url, baseURL);
  const status = res.status();
  expect(status, `Expected HTTP 200 static HTML shell for ${url}`).toBe(200);
  expect(
    res.headers()['x-static-fallback'],
    `Expected real pre-rendered static HTML shell for ${url} (not 404.html fallback)`
  ).toBeUndefined();
  expect(res.headers()['content-type'] || '', `Expected text/html for ${url}`).toMatch(
    /text\/html/i
  );

  const rawHtml = await res.text();
  const title = extractTagContent(rawHtml, 'title');
  const metaDescription = extractMetaContent(rawHtml, 'name', 'description');
  const ogTitle = extractMetaContent(rawHtml, 'property', 'og:title');
  const ogDescription = extractMetaContent(rawHtml, 'property', 'og:description');
  const ogUrl = extractMetaContent(rawHtml, 'property', 'og:url');
  const canonicalHref = extractCanonicalHref(rawHtml);

  const scriptRe = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const jsonLdNodes: Array<Record<string, unknown>> = [];
  let sm: RegExpExecArray | null;
  while ((sm = scriptRe.exec(rawHtml)) !== null) {
    const rawJson = sm[1].trim();
    expect(rawJson.length, `Empty JSON-LD script block in ${url}`).toBeGreaterThan(2);
    const parsed = JSON.parse(rawJson);
    jsonLdNodes.push(...flattenJsonLdPayload(parsed));
  }

  return {
    status,
    title,
    metaDescription,
    ogTitle,
    ogDescription,
    ogUrl,
    canonicalHref,
    jsonLdNodes,
    rawHtml,
  };
}

export function assertValidStaticShell(
  shell: ParsedStaticShell,
  kind: ExpectedShellKind,
  expectedCanonicalSuffix: string
): void {
  expect(shell.status).toBe(200);
  expect(shell.title.length, 'Expected non-empty <title>').toBeGreaterThan(3);
  expect(shell.title).not.toMatch(/Stub Unimplemented/i);
  expect(shell.metaDescription.length, 'Expected non-empty <meta name="description">').toBeGreaterThan(10);
  expect(shell.ogTitle.length, 'Expected non-empty og:title').toBeGreaterThan(3);

  expect(
    shell.canonicalHref.startsWith(CANONICAL_ORIGIN_PREFIX),
    `Expected canonical href "${shell.canonicalHref}" to start with "${CANONICAL_ORIGIN_PREFIX}"`
  ).toBe(true);
  expect(shell.canonicalHref).not.toContain('https://andreschirinos.com/datos-bo');

  const normalizedSuffix =
    expectedCanonicalSuffix === '/' ? '' : expectedCanonicalSuffix.replace(/\/+$/, '');
  const normalizedCanonical = shell.canonicalHref.replace(/\/+$/, '');
  expect(normalizedCanonical).toBe(`${CANONICAL_ORIGIN_PREFIX}${normalizedSuffix}`);

  if (shell.ogUrl) {
    expect(shell.ogUrl.startsWith(CANONICAL_ORIGIN_PREFIX)).toBe(true);
  }

  expect(
    shell.jsonLdNodes.length,
    `Expected >= 1 JSON-LD node on ${expectedCanonicalSuffix}`
  ).toBeGreaterThanOrEqual(1);

  const deepObjects = collectAllObjectsDeep(shell.jsonLdNodes);

  // Global Schema.org invariant: DefinedTerm MUST NEVER have direct `isPartOf` (unprefixed or prefixed)
  for (const obj of deepObjects) {
    if (hasJsonLdType(obj, 'DefinedTerm')) {
      expect(
        'isPartOf' in obj || 'schema:isPartOf' in obj || 'dct:isPartOf' in obj,
        'Schema.org violation: DefinedTerm must NOT carry direct isPartOf / schema:isPartOf / dct:isPartOf property'
      ).toBe(false);
    }
  }

  if (kind === 'dataset') {
    const datasetNode = deepObjects.find((n) => hasJsonLdType(n, 'Dataset'));
    expect(datasetNode, 'Expected Dataset JSON-LD node on dataset shell').toBeDefined();
    const ds = datasetNode!;
    expect(
      String(ds.name || ds['schema:name'] || ds['dct:title'] || '').length
    ).toBeGreaterThan(2);
    expect(
      String(
        ds.description || ds['schema:description'] || ds['dct:description'] || ''
      ).length
    ).toBeGreaterThan(5);
    expect(
      Boolean(
        ds.license ||
          ds['schema:license'] ||
          ds['dct:license'] ||
          ds.creator ||
          ds['schema:creator'] ||
          ds.publisher ||
          ds['schema:publisher'] ||
          ds['dct:publisher']
      )
    ).toBe(true);

    const isPartOfStr = extractRefString(
      ds.isPartOf ?? ds['schema:isPartOf'] ?? ds['dct:isPartOf']
    );
    expect(
      isPartOfStr,
      'Expected Dataset.isPartOf to reference parent /paquetes/<bundle>'
    ).toContain(`${CANONICAL_ORIGIN_PREFIX}/paquetes/`);

    const rawAll = shell.rawHtml;
    expect(
      /dcat|w3\.org\/ns\/dcat/i.test(rawAll),
      'Expected W3C DCAT v3 vocabulary/semantics in Dataset JSON-LD'
    ).toBe(true);
  }

  if (kind === 'concept') {
    const webPageNode = deepObjects.find((n) => hasJsonLdType(n, 'WebPage'));
    const definedTermNode = deepObjects.find((n) => hasJsonLdType(n, 'DefinedTerm'));
    expect(
      webPageNode,
      'Expected WebPage JSON-LD node for semantic concept shell'
    ).toBeDefined();
    expect(
      definedTermNode,
      'Expected DefinedTerm JSON-LD node for semantic concept shell'
    ).toBeDefined();

    const rawMainEntity =
      webPageNode!.mainEntity ?? webPageNode!['schema:mainEntity'];
    expect(
      rawMainEntity,
      'Expected WebPage.mainEntity (or schema:mainEntity) referencing DefinedTerm'
    ).toBeDefined();
    const mainEntity = resolveGraphReference(rawMainEntity, deepObjects);
    expect(mainEntity, 'Expected resolved WebPage.mainEntity object').toBeDefined();
    expect(
      hasJsonLdType(mainEntity!, 'DefinedTerm'),
      'Expected WebPage.mainEntity to resolve to a DefinedTerm node'
    ).toBe(true);

    const dt = definedTermNode!;
    expect(
      'isPartOf' in dt || 'schema:isPartOf' in dt || 'dct:isPartOf' in dt
    ).toBe(false);
    const rawTermSet =
      dt.inDefinedTermSet ?? dt['schema:inDefinedTermSet'];
    expect(rawTermSet, 'Expected DefinedTerm.inDefinedTermSet').toBeDefined();

    const termSet = resolveGraphReference(rawTermSet, deepObjects);
    expect(termSet, 'Expected DefinedTermSet resolved from inDefinedTermSet').toBeDefined();
    expect(hasJsonLdType(termSet!, 'DefinedTermSet')).toBe(true);

    const bundleRef = extractRefString(
      termSet!.isPartOf ?? termSet!['schema:isPartOf'] ?? termSet!['dct:isPartOf']
    );
    expect(
      bundleRef,
      'Expected DefinedTermSet.isPartOf to reference parent /paquetes/<bundle>'
    ).toContain(`${CANONICAL_ORIGIN_PREFIX}/paquetes/`);
  }

  if (kind === 'bundle') {
    const bundleNode = deepObjects.find(
      (n) =>
        hasJsonLdType(n, 'DataCatalog') ||
        hasJsonLdType(n, 'Dataset') ||
        hasJsonLdType(n, 'Catalog') ||
        hasJsonLdType(n, 'CollectionPage')
    );
    expect(bundleNode, 'Expected DataCatalog/Dataset JSON-LD node on bundle shell').toBeDefined();
  }

  if (kind === 'department') {
    const deptNode = deepObjects.find(
      (n) =>
        hasJsonLdType(n, 'AdministrativeArea') ||
        hasJsonLdType(n, 'Place') ||
        hasJsonLdType(n, 'State') ||
        hasJsonLdType(n, 'DefinedTerm') ||
        hasJsonLdType(n, 'WebPage')
    );
    expect(deptNode, 'Expected territorial JSON-LD node on department shell').toBeDefined();
  }
}

export async function assertStaticShellHydrationParity(
  request: APIRequestContext,
  page: Page,
  url: string,
  kind: ExpectedShellKind,
  expectedCanonicalSuffix: string,
  baseURL?: string
): Promise<ParsedStaticShell> {
  const shell = await fetchAndParseStaticShell(request, url, baseURL);
  assertValidStaticShell(shell, kind, expectedCanonicalSuffix);

  await gotoApp(page, url, { baseURL });
  const h1 = page.locator('h1').first();
  await expect(h1).toBeVisible();
  const h1Text = (await h1.innerText()).trim();
  expect(h1Text.length).toBeGreaterThan(1);

  const hydratedCanonical = await page
    .locator('link[rel="canonical"]')
    .first()
    .getAttribute('href');
  expect(hydratedCanonical?.replace(/\/+$/, '')).toBe(shell.canonicalHref.replace(/\/+$/, ''));

  return shell;
}
