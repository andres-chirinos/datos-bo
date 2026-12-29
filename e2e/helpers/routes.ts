import type { APIRequestContext, APIResponse, Page, Response } from '@playwright/test';

export function getNormalizedBaseUrl(baseURL?: string): string {
  const raw = (baseURL ?? process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173/datos-bo/').trim();
  return raw.replace(/\/+$/, '');
}

export function getBasePathPrefix(baseURL?: string): string {
  const parsed = new URL(`${getNormalizedBaseUrl(baseURL)}/`);
  return parsed.pathname.replace(/\/+$/, '');
}

/**
 * Subpath-safe URL resolver that preserves `/datos-bo` when `baseURL` includes a base path.
 * Avoids standard `new URL('/graficas', 'http://127.0.0.1:4173/datos-bo/')` stripping `/datos-bo/`.
 */
export function resolveAppUrl(baseURL: string | undefined, appPath: string): string {
  if (/^https?:\/\//i.test(appPath)) {
    return appPath;
  }
  const base = getNormalizedBaseUrl(baseURL);
  const basePrefix = getBasePathPrefix(baseURL);

  let target = appPath.trim();
  if (target === '' || target === '/') {
    return `${base}/`;
  }

  if (basePrefix && basePrefix !== '' && (target === basePrefix || target.startsWith(`${basePrefix}/`))) {
    target = target.slice(basePrefix.length) || '/';
    if (target === '/') {
      return `${base}/`;
    }
  }

  if (target.startsWith('/#') || target.startsWith('/?')) {
    return `${base}${target}`;
  }
  if (target.startsWith('#') || target.startsWith('?')) {
    return `${base}/${target}`;
  }

  const normalized = target.startsWith('/') ? target : `/${target}`;
  return `${base}${normalized}`;
}

/**
 * Extracts the portal-relative pathname (stripping `/datos-bo` base prefix if present).
 * Example: `http://127.0.0.1:45123/datos-bo/paquetes/ine-dpa` -> `/paquetes/ine-dpa`
 */
export function extractAppPathname(fullUrl: string, baseURL?: string): string {
  const parsed = new URL(fullUrl);
  const basePrefix = getBasePathPrefix(baseURL);
  let pathname = parsed.pathname;
  if (basePrefix && (pathname === basePrefix || pathname.startsWith(`${basePrefix}/`))) {
    pathname = pathname.slice(basePrefix.length) || '/';
  }
  if (pathname.length > 1) {
    pathname = pathname.replace(/\/+$/, '');
  }
  return pathname || '/';
}

export async function gotoApp(
  page: Page,
  appPath: string,
  options?: {
    baseURL?: string;
    waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' | 'commit';
  }
): Promise<Response | null> {
  const targetUrl = resolveAppUrl(options?.baseURL, appPath);
  return page.goto(targetUrl, {
    waitUntil: options?.waitUntil ?? 'domcontentloaded',
  });
}

export async function fetchApp(
  request: APIRequestContext,
  appPath: string,
  baseURL?: string
): Promise<APIResponse> {
  const targetUrl = resolveAppUrl(baseURL, appPath);
  return request.get(targetUrl);
}
