import { expect, type Page } from '@playwright/test';

export interface JargonViolation {
  ruleId: string;
  matchedText: string;
  snippet: string;
  tagName: string;
  landmark: string;
}

export interface Layer1ScanOptions {
  /**
   * Exclude Layer-2 Wikidata Statement Boxes (the 4 semantic/distribution/schema/provenance boxes
   * below the Concept article) and open Citation/Download code blocks (`<pre>`/`<code>`).
   * Default: true.
   */
  excludeLayer2StatementBoxesAndCitationCode?: boolean;
}

export async function scanVisibleLayer1Jargon(
  page: Page,
  options?: Layer1ScanOptions
): Promise<{
  visibleCharCount: number;
  h1Text: string;
  hasInstitutionalHeader: boolean;
  violations: JargonViolation[];
}> {
  const excludeLayer2 = options?.excludeLayer2StatementBoxesAndCitationCode !== false;

  return page.evaluate((shouldExcludeLayer2: boolean) => {
    const LAYER2_HEADING_RE =
      /Identificadores y equivalencias sem[aá]nticas|Descargas,\s*distribuciones y verificaci[oó]n|Diccionario de variables y contratos|Procedencia institucional,\s*calidad/i;

    const SKIP_TAGS = new Set([
      'SCRIPT',
      'STYLE',
      'NOSCRIPT',
      'TEMPLATE',
      'SVG',
      'MATH',
      'HEAD',
    ]);

    function isElementHidden(el: Element): boolean {
      if (el.hasAttribute('hidden')) return true; // includes hidden="until-found"
      if (el.getAttribute('aria-hidden') === 'true') return true;
      if (el.tagName === 'DIALOG' && !el.hasAttribute('open')) return true;
      if (el.hasAttribute('popover')) {
        try {
          if (!el.matches(':popover-open')) return true;
        } catch {
          return true;
        }
      }
      const parentDetails = el.parentElement?.closest('details:not([open])');
      if (parentDetails && !el.closest('summary')) {
        return true;
      }
      const style = window.getComputedStyle(el);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.contentVisibility === 'hidden' ||
        style.opacity === '0'
      ) {
        return true;
      }
      return false;
    }

    function isLayer2Container(el: Element): boolean {
      if (!shouldExcludeLayer2) return false;
      // Never classify any container holding the page <h1> (e.g. <article> or page wrapper) as Layer 2!
      if (el.querySelector('h1') !== null) {
        return false;
      }

      const dataLayer = el.getAttribute('data-layer') || el.getAttribute('data-wikidata-box');
      if (dataLayer === '2' || (dataLayer && /^[1-4]$/.test(dataLayer))) {
        return true;
      }

      // Support WAI-ARIA disclosure panels explicitly labelled by a Layer-2 box heading/button
      const labelledById = el.getAttribute('aria-labelledby');
      if (labelledById) {
        const labelEl = document.getElementById(labelledById);
        if (labelEl && LAYER2_HEADING_RE.test(labelEl.textContent || '')) {
          return true;
        }
      }

      if (
        el.tagName === 'SECTION' ||
        el.tagName === 'DETAILS' ||
        (el.tagName === 'DIV' &&
          (el.getAttribute('role') === 'region' ||
            el.querySelector('h2, h3, h4, summary, button') !== null))
      ) {
        const allMatchingHeadings = Array.from(
          el.querySelectorAll('h2, h3, h4, summary, button')
        ).filter((h) => LAYER2_HEADING_RE.test(h.textContent || ''));

        // Deduplicate nested heading+button pairs (e.g. <h3><button>4. Procedencia...</button></h3>)
        const topLevelLayer2Headings = allMatchingHeadings.filter(
          (cand) => !allMatchingHeadings.some((other) => other !== cand && other.contains(cand))
        );

        if (topLevelLayer2Headings.length === 1) {
          const singleHeading = topLevelLayer2Headings[0];
          const directHeaderCandidates = Array.from(
            el.querySelectorAll(
              ':scope > h2, :scope > h3, :scope > h4, :scope > summary, :scope > button, :scope > header, :scope > div:first-child'
            )
          );
          const isHeaderOfThisBox = directHeaderCandidates.some((hdr) => {
            if (hdr === singleHeading) return true;
            if (!hdr.contains(singleHeading)) return false;
            // Ensure a `:scope > div:first-child` header bar is not an outer multi-section body wrapper
            return hdr.querySelector('article, section, details') === null;
          });
          if (isHeaderOfThisBox) {
            return true;
          }
        }
      }

      if (el.tagName === 'PRE' || el.tagName === 'CODE') {
        const inTechnicalDrawer = el.closest(
          'dialog, [popover], footer, [data-citation], [aria-label*="Citar" i], [aria-label*="MCP" i]'
        );
        if (inTechnicalDrawer) return true;
      }
      return false;
    }

    function nearestLandmark(el: Element): string {
      const lm = el.closest('header, nav, main, article, aside, section, footer, dialog');
      if (!lm) return 'body';
      const label = lm.getAttribute('aria-label') || lm.id || '';
      return label ? `${lm.tagName.toLowerCase()}[${label}]` : lm.tagName.toLowerCase();
    }

    const rules: Array<{ id: string; re: RegExp; exactBadgeOnly?: boolean }> = [
      { id: 'raw-protocol-acronym', re: /\b(?:ODKN|DSSE|ODRL)\b/ },
      { id: 'raw-x-odkn-key', re: /\bx-odkn\b/i },
      { id: 'raw-tlp-code', re: /\bTLP\s*[:_-]\s*(?:CLEAR|GREEN|AMBER|RED)\b/i },
      { id: 'raw-trust-range', re: /\bL0\s*[–-]\s*L3\b/ },
      { id: 'raw-trust-badge', re: /^\s*L[0-3]\s*$/, exactBadgeOnly: true },
      {
        id: 'raw-internal-field',
        re: /\b(?:drift_status|schema_drift|trust_tier|okf_type|bundle_slug|node_key|overview_markdown)\b/,
      },
      { id: 'raw-bbox-token', re: /\bbbox\b/i },
      {
        id: 'raw-bbox-coords',
        re: /\[\s*-6[0-9]\.\d+\s*,\s*-(?:9|1[0-9]|2[0-3])\.\d+|\b-69\.64\s*,\s*-22\.9/,
      },
    ];

    const violations: JargonViolation[] = [];
    const collectedChunks: string[] = [];

    function walk(node: Node): void {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element;
        if (SKIP_TAGS.has(el.tagName)) return;
        if (isElementHidden(el)) return;
        if (isLayer2Container(el)) return;

        for (const child of Array.from(el.childNodes)) {
          walk(child);
        }
        return;
      }

      if (node.nodeType === Node.TEXT_NODE) {
        const raw = node.nodeValue || '';
        const text = raw.replace(/\s+/g, ' ').trim();
        if (!text) return;
        collectedChunks.push(text);

        const parentEl = node.parentElement || document.body;
        const enclosingHeadingOrToggle = parentEl.closest('h2, h3, h4, summary, button');
        const isVerbatimLayer2BoxHeading =
          shouldExcludeLayer2 &&
          enclosingHeadingOrToggle !== null &&
          enclosingHeadingOrToggle.querySelector('h1') === null &&
          LAYER2_HEADING_RE.test(enclosingHeadingOrToggle.textContent || '');

        for (const rule of rules) {
          // Exempt Box 4's mandated verbatim title ("...coordenadas técnicas (bbox)...") from raw-bbox-token
          if (rule.id === 'raw-bbox-token' && isVerbatimLayer2BoxHeading) {
            continue;
          }
          if (rule.exactBadgeOnly) {
            if (text.length <= 4 && rule.re.test(text)) {
              violations.push({
                ruleId: rule.id,
                matchedText: text,
                snippet: text,
                tagName: parentEl.tagName.toLowerCase(),
                landmark: nearestLandmark(parentEl),
              });
            }
          } else {
            const match = rule.re.exec(text);
            if (match) {
              violations.push({
                ruleId: rule.id,
                matchedText: match[0],
                snippet: text.slice(0, 140),
                tagName: parentEl.tagName.toLowerCase(),
                landmark: nearestLandmark(parentEl),
              });
            }
          }
        }
      }
    }

    if (document.body) {
      walk(document.body);
    }

    const h1 = document.querySelector('h1');
    const h1Text = (h1?.textContent || '').replace(/\s+/g, ' ').trim();

    let hasInstitutionalHeader = false;
    const headerCandidates = Array.from(
      document.querySelectorAll('header, [role="banner"], header > div')
    );
    for (const h of headerCandidates) {
      const cs = window.getComputedStyle(h);
      const bg = cs.backgroundColor;
      const border = cs.borderBottomColor;
      if (
        bg === 'rgb(255, 255, 255)' ||
        bg.startsWith('rgba(255, 255, 255,') ||
        border === 'rgb(226, 230, 234)'
      ) {
        hasInstitutionalHeader = true;
        break;
      }
    }

    return {
      visibleCharCount: collectedChunks.join(' ').length,
      h1Text,
      hasInstitutionalHeader,
      violations,
    };
  }, excludeLayer2);
}

export async function assertZeroLayer1Jargon(
  page: Page,
  contextLabel: string,
  options?: Layer1ScanOptions
): Promise<void> {
  await page
    .waitForFunction(
      () => {
        if (/Stub Unimplemented/i.test(document.title)) return true;
        if (document.querySelector('[data-route-loading="true"]')) return false;
        const h1 = document.querySelector('h1');
        if (!h1 || !(h1.textContent || '').trim()) return false;
        const headerCandidates = Array.from(
          document.querySelectorAll('header, [role="banner"], header > div')
        );
        return headerCandidates.some((h) => {
          const cs = window.getComputedStyle(h);
          const bg = cs.backgroundColor;
          const border = cs.borderBottomColor;
          return (
            bg === 'rgb(255, 255, 255)' ||
            bg.startsWith('rgba(255, 255, 255,') ||
            border === 'rgb(226, 230, 234)'
          );
        });
      },
      { timeout: 10_000 }
    )
    .catch(() => undefined);

  const result = await scanVisibleLayer1Jargon(page, options);
  expect(
    result.hasInstitutionalHeader,
    `[${contextLabel}] Expected rendered clean white institutional portal header (#FFFFFF / #E2E6EA)`
  ).toBe(true);
  expect(
    result.h1Text.length,
    `[${contextLabel}] Expected non-empty visible <h1> before checking Layer-1 jargon`
  ).toBeGreaterThan(0);
  expect(
    result.visibleCharCount,
    `[${contextLabel}] Expected >= 180 visible Layer-1 characters (got ${result.visibleCharCount})`
  ).toBeGreaterThanOrEqual(180);
  expect(
    result.violations,
    `[${contextLabel}] Forbidden Layer-1 technical jargon detected`
  ).toEqual([]);
}

export async function assertHumanSpanishMetadataLabels(
  page: Page,
  contextLabel = 'human-spanish-labels'
): Promise<void> {
  const mainText = await page.locator('main').innerText();
  const patterns = [
    /Datos p[uú]blicos abiertos|Acceso abierto|Dominio p[uú]blico|Creative Commons|Licencia/i,
    /Verificado|firma digital|integridad|comprobado|Fuente oficial/i,
    /Nacional|departamentos|municipios|Bolivia|Cobertura/i,
    /Paquete|Instituci[oó]n|Periodicidad|Actualizaci[oó]n/i,
  ];
  const matchedCount = patterns.filter((re) => re.test(mainText)).length;
  expect(
    matchedCount,
    `[${contextLabel}] Expected human-readable Spanish metadata labels in Layer 1`
  ).toBeGreaterThanOrEqual(2);
}
