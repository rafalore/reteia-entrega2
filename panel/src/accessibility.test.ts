/**
 * accessibility.test.ts - Unit tests for accessibility helpers.
 *
 * Covers skip-link generation, ARIA live regions, label association fixes
 * and placeholder-only label detection used by the WCAG audit utilities.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import {
  escapeHtml,
  renderSkipLink,
  renderAriaLiveRegion,
  associateLabels,
  findPlaceholderOnlyLabels,
  focusableSelector,
  accessibilityBadge,
  SKIP_LINK_TARGET_ID,
  GLOBAL_ANNOUNCER_ID,
} from './accessibility';

/**
 * Accessibility helpers - Validate reusable a11y fragments and utilities.
 */
describe('Accessibility helpers', () => {
  /**
   * escapeHtml
   *
   * Ensures dynamic strings are neutralized before being rendered as HTML.
   */
  describe('escapeHtml', () => {
    it('escapes HTML metacharacters', () => {
      expect(escapeHtml('<script>alert("x")</script>')).toBe(
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
      );
    });

    it('leaves plain text unchanged', () => {
      expect(escapeHtml('Usuario')).toBe('Usuario');
    });
  });

  /**
   * renderSkipLink
   *
   * Provides the first focusable element on every page for keyboard users.
   */
  describe('renderSkipLink', () => {
    it('renders a link pointing to the default main-content target', () => {
      const html = renderSkipLink();
      expect(html).toContain(`href="#${SKIP_LINK_TARGET_ID}"`);
      expect(html).toContain('class="skip-link"');
      expect(html).toContain('Saltar al contenido principal');
    });

    it('allows custom target and label', () => {
      const html = renderSkipLink('login-card', 'Saltar al formulario');
      expect(html).toContain('href="#login-card"');
      expect(html).toContain('Saltar al formulario');
    });

    it('escapes malicious target and label values', () => {
      const html = renderSkipLink('x" onblur="alert(1)', 'Etiqueta <script>');
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('" onblur="');
      expect(html).toContain('&quot;');
    });
  });

  /**
   * renderAriaLiveRegion
   *
   * Creates a polite announcement channel for screen-reader users.
   */
  describe('renderAriaLiveRegion', () => {
    it('renders a polite live region with the default id', () => {
      const html = renderAriaLiveRegion();
      expect(html).toContain(`id="${GLOBAL_ANNOUNCER_ID}"`);
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain('class="sr-only"');
    });

    it('supports assertive politeness', () => {
      const html = renderAriaLiveRegion('errors', 'assertive');
      expect(html).toContain('id="errors"');
      expect(html).toContain('aria-live="assertive"');
    });
  });

  /**
   * focusableSelector
   *
   * Matches all naturally focusable elements for focus-trap calculations.
   */
  describe('focusableSelector', () => {
    it('includes links, buttons and form controls', () => {
      const selector = focusableSelector();
      expect(selector).toContain('a[href]');
      expect(selector).toContain('button:not([disabled])');
      expect(selector).toContain('input:not([disabled])');
      expect(selector).toContain('[tabindex]:not([tabindex="-1"])');
    });
  });

  /**
   * associateLabels
   *
   * Adds implicit label associations when both label and control lack ids.
   */
  describe('associateLabels', () => {
    it('adds for/id to an orphan label/input pair', () => {
      const html = '<label>Usuario</label>\n<input type="text" name="username">';
      const fixed = associateLabels(html);
      expect(fixed).toContain('for="');
      expect(fixed).toContain('id="');
      expect(fixed).toMatch(/<label[^>]*for="[^"]+"[^>]*>Usuario<\/label>/);
      expect(fixed).toMatch(/<input[^>]*id="[^"]+"[^>]*>/);
    });

    it('does not change already associated pairs', () => {
      const html = '<label for="user">Usuario</label><input id="user" type="text">';
      expect(associateLabels(html)).toBe(html);
    });

    it('works with select and textarea controls', () => {
      const html = '<label>País</label><select name="country"><option>AR</option></select>';
      const fixed = associateLabels(html);
      expect(fixed).toContain('for="');
      expect(fixed).toContain('id="');
    });
  });

  /**
   * findPlaceholderOnlyLabels
   *
   * Flags inputs whose only visible label is the placeholder attribute.
   */
  describe('findPlaceholderOnlyLabels', () => {
    it('detects inputs that rely only on placeholders', () => {
      const html = '<input type="text" placeholder="Buscar...">';
      expect(findPlaceholderOnlyLabels(html)).toEqual(['Buscar...']);
    });

    it('ignores inputs with explicit labels', () => {
      const html = '<label for="q">Buscar</label><input id="q" type="text" placeholder="Buscar...">';
      expect(findPlaceholderOnlyLabels(html)).toEqual([]);
    });

    it('ignores inputs with aria-label', () => {
      const html = '<input type="text" placeholder="Buscar..." aria-label="Buscar">';
      expect(findPlaceholderOnlyLabels(html)).toEqual([]);
    });
  });

  /**
   * accessibilityBadge
   *
   * Returns a status badge used in audit reports.
   */
  describe('accessibilityBadge', () => {
    it('renders success badge with zero violations', () => {
      expect(accessibilityBadge(0)).toContain('WCAG OK');
      expect(accessibilityBadge(0)).toContain('success');
    });

    it('renders danger badge with violations', () => {
      expect(accessibilityBadge(3)).toContain('3 problemas WCAG');
      expect(accessibilityBadge(3)).toContain('danger');
    });

    it('uses singular form for one violation', () => {
      expect(accessibilityBadge(1)).toContain('1 problema WCAG');
    });
  });
});
