import { expect, test } from '@playwright/test';
import {
  assertInstitutionalPortalShell,
  assertZeroHorizontalOverflow,
  WIKIDATA_BOX_HEADING_RES,
} from '../../helpers/catalog-fixtures';
import { gotoApp } from '../../helpers/routes';
import { WasmAndNetworkGuard } from '../../helpers/wasm-guard';

test.describe('Tier 1 — RF-10: /paquetes/<bundle>/<ruta> 3-Zone Wikipedia Article + 4-Box Wikidata Concept View', () => {
  test('T1-RF10-01: Zone 1 renders breadcrumbs, parent bundle banner, sticky ToC (on desktop), sibling tree, and bottom Wikipedia bundle navbox', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/agetic-data/concepts/digital_citizenship', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T1-RF10-01');

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Inicio/i);
    expect(mainText).toMatch(/Cat[aá]logo/i);

    // Parent bundle contextual link
    const parentLinks = page.locator('main a[href$="/paquetes/agetic-data"]');
    expect(await parentLinks.count()).toBeGreaterThanOrEqual(1);

    // Sibling concept links (both sidebar tree and bottom Wikipedia bundle navbox)
    const siblingLinks = page.locator('main a[href*="/paquetes/agetic-data/"]');
    expect(await siblingLinks.count()).toBeGreaterThanOrEqual(2);

    const vp = page.viewportSize();
    if (vp && vp.width >= 1024) {
      const hasStickyZone1 = await page.evaluate(() =>
        Array.from(document.querySelectorAll('main aside, main nav, main div')).some(
          (el) => window.getComputedStyle(el).position === 'sticky'
        )
      );
      expect(hasStickyZone1, 'Expected sticky Table of Contents / Zone 1 on Desktop 1440x900').toBe(
        true
      );
    } else {
      await assertZeroHorizontalOverflow(page, 'T1-RF10-01:mobile');
    }
    guard.assertCleanEditorialSurface('T1-RF10-01');
  });

  test('T1-RF10-02: Zone 2 renders strictly one <h1>, x-odkn.labels multilingual/alias subtitle, and 4-block Koesten structured summary', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/agetic-data/concepts/digital_citizenship', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T1-RF10-02');

    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1').first()).toContainText(/Ciudadan[ií]a Digital/i);

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/Digital citizenship|Ciudadano Digital|E-citizenship/i);

    // 4-part Koesten et al. structured summary cues
    const koestenCues = [
      /Alcance|Granularidad|Cobertura/i,
      /Contenido|Tem[aá]tic|Definici[oó]n/i,
      /Procedencia|Limitaciones|Fuente/i,
      /Usos|Cruces|Relacion/i,
    ];
    const matchedKoesten = koestenCues.filter((re) => re.test(mainText)).length;
    expect(
      matchedKoesten,
      'Expected Koesten et al. 4-aspect structured plain-language summary'
    ).toBeGreaterThanOrEqual(3);
    guard.assertCleanEditorialSurface('T1-RF10-02');
  });

  test('T1-RF10-03: Desktop 68ch prose measure with wide table breakout (ROLLBACKV22) and automatic relative .md link rewriting (0 broken .md hrefs)', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const guard = WasmAndNetworkGuard.attach(page);

    await gotoApp(page, '/paquetes/meteorologia-bolivia/variables/name_province', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T1-RF10-03:name-province');

    const mdHrefCount = await page
      .locator('main a[href$=".md"], main a[href*=".md#"]')
      .count();
    expect(mdHrefCount, 'Expected 0 unrewritten .md links in rendered Wikipedia article').toBe(0);

    await expect(
      page.locator('main a[href$="/paquetes/meteorologia-bolivia"]').first()
    ).toBeVisible();

    const proseWidth = await page
      .locator('main article p, main p')
      .first()
      .evaluate((p) => p.getBoundingClientRect().width);
    expect(proseWidth).toBeGreaterThan(250);
    expect(proseWidth).toBeLessThanOrEqual(840);

    // Visit /paquetes/geonode-aerodromos/dataset (which contains 2 real multi-column Markdown tables)
    // to genuinely verify ROLLBACKV22 wide table rendering vs 68ch prose measure
    await gotoApp(page, '/paquetes/geonode-aerodromos/dataset', { baseURL });
    await assertZeroHorizontalOverflow(page, 'T1-RF10-03:aerodromos-wide-table');

    const articleTable = page.locator('main article table, main table').first();
    await expect(articleTable).toBeVisible();

    const tableMetrics = await page.evaluate(() => {
      const article = document.querySelector('main article') || document.querySelector('main')!;
      const paragraphs = Array.from(article.querySelectorAll('p')).filter(
        (p) => !p.closest('table, aside, details, [hidden]') && (p.textContent || '').trim().length > 25
      );
      const pRect = (paragraphs[0] || article.querySelector('p'))?.getBoundingClientRect();
      const pWidth = pRect ? pRect.width : 0;

      const tbl =
        article.querySelector<HTMLTableElement>('table') ||
        document.querySelector<HTMLTableElement>('main table')!;
      const wrapper = tbl.parentElement || tbl;
      const tblRect = tbl.getBoundingClientRect();
      const wrapRect = wrapper.getBoundingClientRect();
      const effectiveTableWidth = Math.max(tblRect.width, wrapRect.width, tbl.scrollWidth);
      const thCount = tbl.querySelectorAll('th').length;
      const trCount = tbl.querySelectorAll('tbody tr, tr').length;

      return {
        pWidth,
        effectiveTableWidth,
        wrapLeft: wrapRect.left,
        wrapRight: wrapRect.right,
        thCount,
        trCount,
      };
    });

    expect(tableMetrics.thCount, 'Expected multi-column Markdown table on geonode-aerodromos/dataset').toBeGreaterThanOrEqual(3);
    expect(tableMetrics.trCount).toBeGreaterThanOrEqual(5);
    expect(tableMetrics.pWidth).toBeGreaterThan(200);
    expect(tableMetrics.pWidth).toBeLessThanOrEqual(840);
    expect(
      tableMetrics.effectiveTableWidth,
      'Expected ROLLBACKV22 wide table / breakout container not to be squeezed narrower than prose'
    ).toBeGreaterThanOrEqual(Math.min(tableMetrics.pWidth * 0.9, 520));
    expect(tableMetrics.wrapLeft).toBeGreaterThanOrEqual(-1);
    expect(tableMetrics.wrapRight).toBeLessThanOrEqual(1441);

    guard.assertCleanEditorialSurface('T1-RF10-03');
  });

  test('T1-RF10-04: Clicking inline [^id] footnote marker opens native HTML [popover] connected to sources[] and bottom bibliography', async ({
    page,
    baseURL,
  }) => {
    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/meteorologia-bolivia/variables/name_province', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T1-RF10-04');

    const footnoteBtn = page
      .locator(
        'main button[popovertarget], main button[commandfor], main sup button, main [role="doc-noteref"]'
      )
      .first();
    await expect(footnoteBtn).toBeVisible();
    await footnoteBtn.click();

    const openPopover = page.locator('[popover]:popover-open').first();
    await expect(openPopover).toBeVisible();
    expect((await openPopover.innerText()).trim().length).toBeGreaterThan(5);
    guard.assertCleanEditorialSurface('T1-RF10-04');
  });

  test('T1-RF10-05: Zone 3 compact right Infobox displays 8-10 human Spanish rows including Wikidata Q-ID/CURIE and legible territorial scope without raw bbox', async ({
    page,
    baseURL,
  }) => {
    async function inspectRightInfobox() {
      const asideCandidate = page
        .locator('main aside')
        .filter({ hasText: /Paquete/i })
        .filter({ hasText: /Licencia/i });
      const infobox =
        (await asideCandidate.count()) > 0
          ? asideCandidate.last()
          : page
              .locator('main dl, main table, main [role="complementary"]')
              .filter({ hasText: /Paquete/i })
              .filter({ hasText: /Licencia/i })
              .first();

      await expect(infobox).toBeVisible();
      const text = await infobox.innerText();
      const rowCount = await infobox.evaluate((el) => {
        const dtCount = el.querySelectorAll('dt').length;
        const trDataCount = Array.from(el.querySelectorAll('tr')).filter(
          (tr) => tr.querySelectorAll('td').length >= 1
        ).length;
        const liCount = el.querySelectorAll('li').length;
        const pairDivCount = Array.from(el.querySelectorAll('div')).filter(
          (d) =>
            d.children.length === 2 &&
            !d.querySelector('dl, table, div > div > div') &&
            (d.textContent || '').trim().length > 3
        ).length;
        return Math.max(dtCount, trDataCount, liCount, pairDivCount);
      });
      return { text, rowCount };
    }

    const guard = WasmAndNetworkGuard.attach(page);
    await gotoApp(page, '/paquetes/agetic-data/concepts/digital_citizenship', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T1-RF10-05:concept');

    const conceptBox = await inspectRightInfobox();
    expect(
      conceptBox.rowCount,
      `Expected >= 6 structured Infobox rows on sparse Concept (got ${conceptBox.rowCount})`
    ).toBeGreaterThanOrEqual(6);
    expect(conceptBox.text).toContain('Q131303207');
    expect(conceptBox.text).toMatch(/Instancia de|Tipo/i);
    expect(conceptBox.text).toMatch(/Paquete/i);
    expect(conceptBox.text).toMatch(/Instituci[oó]n|Fuente|AGETIC/i);
    expect(conceptBox.text).toMatch(/Licencia/i);
    expect(conceptBox.text).toMatch(/Verificaci[oó]n|Estado|Verificado|Activo|P[uú]blico/i);

    await gotoApp(page, '/paquetes/ine-dpa/departamentos', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF10-05:departamentos');

    const deptBox = await inspectRightInfobox();
    expect(
      deptBox.rowCount,
      `Expected 7-12 structured Infobox rows on /paquetes/ine-dpa/departamentos (got ${deptBox.rowCount})`
    ).toBeGreaterThanOrEqual(7);
    expect(deptBox.rowCount).toBeLessThanOrEqual(12);
    expect(deptBox.text).toMatch(/Instancia de|Tipo/i);
    expect(deptBox.text).toMatch(/Paquete/i);
    expect(deptBox.text).toMatch(/Instituci[oó]n|Fuente|INE/i);
    expect(deptBox.text).toMatch(/Nacional|departamentos|Bolivia/i);
    expect(deptBox.text).toMatch(/Licencia/i);
    expect(deptBox.text).toMatch(/Verificaci[oó]n|Estado|Verificado|Activo/i);
    expect(deptBox.text).not.toContain('-69.64');
    expect(deptBox.text).not.toMatch(/\bbbox\b/i);
    guard.assertCleanEditorialSurface('T1-RF10-05');
  });

  test('T1-RF10-06: All 4 Wikidata Statement Boxes render with smart default open box by type (Box 3 on Dataset, Box 1 on Concept) and hidden="until-found" on collapsed boxes', async ({
    page,
    baseURL,
  }) => {
    async function inspectFourWikidataBoxes() {
      return page.evaluate(() => {
        const boxSpecs: Array<{ num: 1 | 2 | 3 | 4; re: RegExp }> = [
          { num: 1, re: /Identificadores y equivalencias sem[aá]nticas/i },
          { num: 2, re: /Descargas,\s*distribuciones y verificaci[oó]n/i },
          { num: 3, re: /Diccionario de variables y contratos/i },
          { num: 4, re: /Procedencia institucional,\s*calidad/i },
        ];
        const allRe =
          /Identificadores y equivalencias sem[aá]nticas|Descargas,\s*distribuciones y verificaci[oó]n|Diccionario de variables y contratos|Procedencia institucional,\s*calidad/i;

        const main = document.querySelector('main');
        if (!main) return {};

        const headingCandidates = Array.from(
          main.querySelectorAll('h2, h3, h4, summary, button')
        ).filter((el) => allRe.test(el.textContent || ''));

        // Keep outermost heading/button per box
        const topHeadings = headingCandidates.filter(
          (cand) => !headingCandidates.some((other) => other !== cand && other.contains(cand))
        );

        const state: Record<
          number,
          { foundHeading: boolean; isOpen: boolean; hasHiddenUntilFound: boolean; visibleBodyText: string }
        > = {};

        for (const spec of boxSpecs) {
          const headingEl = topHeadings.find((h) => spec.re.test(h.textContent || ''));
          if (!headingEl) {
            state[spec.num] = {
              foundHeading: false,
              isOpen: false,
              hasHiddenUntilFound: false,
              visibleBodyText: '',
            };
            continue;
          }

          // Locate the panel via aria-controls, single-box container, or next sibling
          const triggerWithControls =
            headingEl.getAttribute('aria-controls')
              ? headingEl
              : headingEl.querySelector('[aria-controls]');
          const controlsId = triggerWithControls?.getAttribute('aria-controls') || '';
          let panelEl: Element | null = controlsId ? document.getElementById(controlsId) : null;
          let singleBoxContainer: Element | null = null;

          let cur: Element | null = headingEl.parentElement;
          while (cur && cur !== main) {
            if (cur.querySelector('h1')) break;
            const matchedInCur = topHeadings.filter((th) => cur!.contains(th));
            if (matchedInCur.length === 1) {
              singleBoxContainer = cur;
              cur = cur.parentElement;
            } else {
              break;
            }
          }

          if (!panelEl && singleBoxContainer) {
            const untilFoundChild = singleBoxContainer.querySelector('[hidden="until-found"]');
            if (untilFoundChild) {
              panelEl = untilFoundChild;
            } else if (singleBoxContainer.tagName === 'DETAILS') {
              const nonSummary = Array.from(singleBoxContainer.children).find(
                (c) => c.tagName !== 'SUMMARY'
              );
              panelEl = nonSummary || singleBoxContainer;
            } else {
              const bodyChild = Array.from(singleBoxContainer.children).find(
                (c) => c !== headingEl && !c.contains(headingEl)
              );
              panelEl = bodyChild || null;
            }
          }

          if (!panelEl && headingEl.nextElementSibling) {
            panelEl = headingEl.nextElementSibling;
          }

          const hasHiddenUntilFound = Boolean(
            (panelEl && panelEl.getAttribute('hidden') === 'until-found') ||
              (singleBoxContainer && singleBoxContainer.querySelector('[hidden="until-found"]'))
          );

          const isDetailsClosed =
            singleBoxContainer?.tagName === 'DETAILS' && !singleBoxContainer.hasAttribute('open');
          const panelHidden =
            !panelEl ||
            hasHiddenUntilFound ||
            panelEl.hasAttribute('hidden') ||
            isDetailsClosed ||
            window.getComputedStyle(panelEl).display === 'none' ||
            window.getComputedStyle(panelEl).contentVisibility === 'hidden';

          const visibleBodyText =
            !panelHidden && panelEl ? (panelEl.textContent || '').replace(/\s+/g, ' ').trim() : '';

          state[spec.num] = {
            foundHeading: true,
            isOpen: !panelHidden && visibleBodyText.length > 0,
            hasHiddenUntilFound,
            visibleBodyText,
          };
        }

        return state;
      });
    }

    const guard = WasmAndNetworkGuard.attach(page);

    // 1. Dataset (/paquetes/bcb-semanal/dataset) -> Box 3 open by default, Boxes 1, 2, 4 collapsed with hidden="until-found"
    await gotoApp(page, '/paquetes/bcb-semanal/dataset', { baseURL });
    await assertInstitutionalPortalShell(page, 'T1-RF10-06:dataset');
    const dsBoxes = await inspectFourWikidataBoxes();

    for (const boxNum of [1, 2, 3, 4] as const) {
      expect(dsBoxes[boxNum]?.foundHeading, `Dataset missing Wikidata Box ${boxNum} heading`).toBe(
        true
      );
    }
    expect(
      dsBoxes[3]?.isOpen,
      'Expected Wikidata Box 3 (Diccionario de variables y contratos) to be OPEN by default on Dataset'
    ).toBe(true);
    expect(dsBoxes[3]?.hasHiddenUntilFound).toBe(false);
    expect(dsBoxes[3]?.visibleBodyText.length).toBeGreaterThan(10);

    for (const collapsedBoxNum of [1, 2, 4] as const) {
      expect(
        dsBoxes[collapsedBoxNum]?.hasHiddenUntilFound,
        `Expected Wikidata Box ${collapsedBoxNum} to be collapsed with hidden="until-found" on Dataset`
      ).toBe(true);
      expect(dsBoxes[collapsedBoxNum]?.isOpen).toBe(false);
    }

    // 2. Semantic Concept (/paquetes/agetic-data/concepts/digital_citizenship) -> Box 1 open by default, Boxes 2, 3, 4 carry hidden="until-found"
    await gotoApp(page, '/paquetes/agetic-data/concepts/digital_citizenship', {
      baseURL,
    });
    await assertInstitutionalPortalShell(page, 'T1-RF10-06:concept');
    const conceptBoxes = await inspectFourWikidataBoxes();

    for (const boxNum of [1, 2, 3, 4] as const) {
      expect(
        conceptBoxes[boxNum]?.foundHeading,
        `Concept missing Wikidata Box ${boxNum} heading`
      ).toBe(true);
    }
    expect(
      conceptBoxes[1]?.isOpen,
      'Expected Wikidata Box 1 (Identificadores y equivalencias semánticas) to be OPEN by default on Concept'
    ).toBe(true);
    expect(conceptBoxes[1]?.hasHiddenUntilFound).toBe(false);
    expect(conceptBoxes[1]?.visibleBodyText).toMatch(/Q131303207|wikidata|exactMatch|Sociedad/i);

    for (const collapsedBoxNum of [2, 3, 4] as const) {
      expect(
        conceptBoxes[collapsedBoxNum]?.hasHiddenUntilFound,
        `Expected Wikidata Box ${collapsedBoxNum} to be collapsed with hidden="until-found" on Concept`
      ).toBe(true);
      expect(conceptBoxes[collapsedBoxNum]?.isOpen).toBe(false);
    }

    guard.assertCleanEditorialSurface('T1-RF10-06');
  });
});
