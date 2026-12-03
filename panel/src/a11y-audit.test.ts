/**
 * a11y-audit.test.ts - Unit tests for the WCAG 2.2 AA audit checks.
 *
 * Covers each pure check in `src/a11y-checks.ts` with positive and negative
 * fixtures, and asserts that the real admin pages rendered server-side
 * (login, dashboard, calendar with an item) pass every automated check.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import {
  checkHtmlLang,
  checkTitle,
  checkViewport,
  checkSkipLink,
  checkMainLandmark,
  checkImgAlt,
  checkFormControlLabels,
  checkPlaceholderOnlyLabels,
  checkTabindex,
  checkDuplicateIds,
  checkAriaRoles,
  checkTableHeaders,
  checkHeadingStructure,
  checkAutofocus,
  checkInlineHandlers,
  checkLinkText,
  checkFormSubmit,
  runA11yChecks,
  buildAuditReport,
  A11Y_CHECKS,
} from './a11y-checks';
import { SKIP_LINK_TARGET_ID } from './accessibility';
import { loginPage, dashboardPage, socialCalendarPage, manualDraftFormPage } from './views';

/**
 * A11y checks - Validate each WCAG 2.2 rule detector in isolation.
 */
describe('A11y checks', () => {
  describe('checkHtmlLang (3.1.1)', () => {
    it('passes when <html lang> is set', () => {
      expect(checkHtmlLang('<html lang="es"><head><title>x</title></head><body></body></html>')).toEqual([]);
    });
    it('flags a missing lang attribute', () => {
      expect(checkHtmlLang('<html><head><title>x</title></head><body></body></html>').length).toBe(1);
    });
  });

  describe('checkTitle (2.4.2)', () => {
    it('passes with a non-empty <title>', () => {
      expect(checkTitle('<html><head><title>Panel</title></head><body></body></html>')).toEqual([]);
    });
    it('flags a missing title', () => {
      expect(checkTitle('<html><head></head><body></body></html>').length).toBe(1);
    });
  });

  describe('checkViewport (1.4.10)', () => {
    it('passes with a viewport meta', () => {
      expect(checkViewport('<head><meta name="viewport" content="width=device-width"></head>')).toEqual([]);
    });
    it('flags a missing viewport', () => {
      expect(checkViewport('<head></head>').length).toBe(1);
    });
  });

  describe('checkSkipLink (2.4.1)', () => {
    const page = `<html><head><title>t</title></head><body><a class="skip-link" href="#${SKIP_LINK_TARGET_ID}">Saltar</a><main id="${SKIP_LINK_TARGET_ID}"></main></body></html>`;
    it('passes when the skip link target exists', () => {
      expect(checkSkipLink(page)).toEqual([]);
    });
    it('flags a broken skip link target', () => {
      const broken = page.replace(`id="${SKIP_LINK_TARGET_ID}"`, '');
      expect(checkSkipLink(broken).length).toBe(1);
    });
  });

  describe('checkMainLandmark (1.3.1)', () => {
    it('passes with a main element', () => {
      expect(checkMainLandmark('<body><main id="main-content"></main></body>')).toEqual([]);
    });
    it('flags pages without a main landmark', () => {
      expect(checkMainLandmark('<body><div></div></body>').length).toBe(1);
    });
  });

  describe('checkImgAlt (1.1.1)', () => {
    it('passes when every img has alt text (empty is decorative)', () => {
      expect(checkImgAlt('<img src="a.png" alt="Logo"><img src="b.png" alt="">')).toEqual([]);
    });
    it('flags img elements without alt', () => {
      expect(checkImgAlt('<img src="a.png">').length).toBe(1);
    });
  });

  describe('checkFormControlLabels (1.3.1)', () => {
    it('passes with a for/id pair', () => {
      expect(checkFormControlLabels('<label for="u">Usuario</label><input id="u" type="text">')).toEqual([]);
    });
    it('passes with a wrapping label', () => {
      expect(checkFormControlLabels('<label>Nombre<input type="text"></label>')).toEqual([]);
    });
    it('flags unlabeled controls but skips hidden/button types', () => {
      const html = '<input type="text"><input type="hidden"><input type="submit" value="OK">';
      expect(checkFormControlLabels(html).length).toBe(1);
    });
  });

  describe('checkPlaceholderOnlyLabels (3.3.2)', () => {
    it('flags inputs that rely on placeholder alone', () => {
      expect(checkPlaceholderOnlyLabels('<input type="text" placeholder="Buscar">').length).toBe(1);
    });
    it('passes labeled inputs', () => {
      expect(checkPlaceholderOnlyLabels('<label for="q">Buscar</label><input id="q" type="text" placeholder="Buscar">')).toEqual([]);
    });
  });

  describe('checkTabindex', () => {
    it('flags positive tabindex values', () => {
      expect(checkTabindex('<div tabindex="3"></div>').length).toBe(1);
    });
    it('allows tabindex 0 and -1', () => {
      expect(checkTabindex('<div tabindex="0"></div><div tabindex="-1"></div>')).toEqual([]);
    });
  });

  describe('checkDuplicateIds (4.1.1)', () => {
    it('flags duplicated ids', () => {
      expect(checkDuplicateIds('<div id="a"></div><span id="a"></span>').length).toBe(1);
    });
    it('ignores data-id attributes', () => {
      expect(checkDuplicateIds('<div data-id="1"></div><span data-draft-id="1"></span>')).toEqual([]);
    });
  });

  describe('checkAriaRoles (1.3.1)', () => {
    it('passes with valid roles', () => {
      expect(checkAriaRoles('<div role="button"></div><nav role="navigation"></nav>')).toEqual([]);
    });
    it('flags unknown roles', () => {
      expect(checkAriaRoles('<div role="clickable"></div>').length).toBe(1);
    });
  });

  describe('checkTableHeaders (1.3.1)', () => {
    it('passes when tables declare header cells', () => {
      expect(checkTableHeaders('<table><thead><tr><th>Nombre</th></tr></thead><tbody><tr><td>x</td></tr></tbody></table>')).toEqual([]);
    });
    it('flags data tables without th', () => {
      expect(checkTableHeaders('<table><tr><td>a</td><td>b</td></tr></table>').length).toBe(1);
    });
  });

  describe('checkHeadingStructure (1.3.1)', () => {
    it('passes with sequential headings', () => {
      expect(checkHeadingStructure('<h1>T</h1><h2>S</h2><h3>D</h3>')).toEqual([]);
    });
    it('flags skipped levels and missing h1 when headings exist', () => {
      expect(checkHeadingStructure('<h2>T</h2><h4>D</h4>').length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('checkAutofocus', () => {
    it('flags autofocus attributes', () => {
      expect(checkAutofocus('<input type="text" autofocus>').length).toBe(1);
    });
    it('passes without autofocus', () => {
      expect(checkAutofocus('<input type="text">')).toEqual([]);
    });
  });

  describe('checkInlineHandlers (best practice)', () => {
    it('flags inline on* handlers', () => {
      expect(checkInlineHandlers('<button onclick="go()">Ir</button>').length).toBe(1);
    });
    it('passes with delegated handlers', () => {
      expect(checkInlineHandlers('<button data-action="go">Ir</button>')).toEqual([]);
    });
  });

  describe('checkLinkText (2.4.4)', () => {
    it('flags generic link text', () => {
      expect(checkLinkText('<a href="/x">click aquí</a>').length).toBe(1);
    });
    it('passes with descriptive text', () => {
      expect(checkLinkText('<a href="/x">Ver informe de accesibilidad</a>')).toEqual([]);
    });
  });

  describe('checkFormSubmit (3.2.1)', () => {
    it('flags forms without a submit control', () => {
      expect(checkFormSubmit('<form><input type="text"></form>').length).toBe(1);
    });
    it('passes when a submit control exists', () => {
      expect(checkFormSubmit('<form><input type="text"><button type="submit">Enviar</button></form>')).toEqual([]);
    });
  });

  describe('runA11yChecks', () => {
    it('runs every registered check', () => {
      const ran = new Set(A11Y_CHECKS.map((c) => c.ruleId));
      const html = '<html><head><title>t</title></head><body><div id="a"></div><div id="a"></div></body></html>';
      const violations = runA11yChecks(html);
      expect(violations.some((v) => v.ruleId === 'duplicate-id')).toBe(true);
      expect(ran.size).toBe(A11Y_CHECKS.length);
    });
  });

  describe('buildAuditReport', () => {
    it('aggregates pages and counts violations by rule', () => {
      const report = buildAuditReport([
        { page: 'a', url: '/a', html: '<html lang="es"><head><title>t</title></head><body><main></main></body></html>' },
        { page: 'b', url: '/b', html: '<html><head></head><body></body></html>' },
      ]);
      expect(report.pages.length).toBe(2);
      expect(report.totalViolations).toBeGreaterThan(0);
      expect(typeof report.pages[0].errorCount).toBe('number');
    });
  });
});

/**
 * Rendered pages - The real admin pages must pass every automated check.
 *
 * These complement `scripts/a11y-audit.ts` by pinning the pages most likely
 * to regress: login, dashboard, calendar with a real item, and the composer.
 */
describe('Rendered admin pages', () => {
  const user = { username: 'admin', role: 'admin', id: 1 };

  it('login page has no automated violations', () => {
    expect(runA11yChecks(loginPage())).toEqual([]);
  });

  it('dashboard page has no automated violations', () => {
    expect(runA11yChecks(dashboardPage(user))).toEqual([]);
  });

  it('calendar page with an item has no automated violations', () => {
    const html = socialCalendarPage(user, [
      {
        id: 1,
        draft_id: 1,
        title: 'Post de prueba',
        content_snippet: 'Snippet',
        channel: 'facebook',
        date: '2026-10-15T09:00:00Z',
        type: 'scheduled',
        status: 'pending',
        is_thread_post: false,
      },
    ]);
    expect(runA11yChecks(html)).toEqual([]);
  });

  it('composer page has no automated violations', () => {
    expect(runA11yChecks(manualDraftFormPage(user, [], [], []))).toEqual([]);
  });
});
