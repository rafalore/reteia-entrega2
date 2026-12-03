/**
 * accessibility.ts - Accessibility helpers for the Reteia panel.
 *
 * Provides reusable HTML fragments (skip links, ARIA live regions) and
 * server-side utilities to detect/fix common WCAG 2.2 AA issues such as
 * missing label associations or low-contrast placeholders.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

export const SKIP_LINK_TARGET_ID = 'main-content';
export const GLOBAL_ANNOUNCER_ID = 'global-announcer';

let _idCounter = 0;

/**
 * Generate a stable, collision-resistant identifier for form fields.
 */
export function generateFieldId(prefix = 'field'): string {
  _idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${_idCounter}`;
}

/**
 * Escape HTML special characters to prevent XSS when rendering dynamic text.
 */
export function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Render a "skip to main content" link that becomes visible on focus.
 */
export function renderSkipLink(
  targetId = SKIP_LINK_TARGET_ID,
  label = 'Saltar al contenido principal'
): string {
  return `<a href="#${escapeHtml(targetId)}" class="skip-link">${escapeHtml(label)}</a>`;
}

/**
 * Render a screen-reader-only ARIA live region for dynamic announcements.
 */
export function renderAriaLiveRegion(
  id = GLOBAL_ANNOUNCER_ID,
  politeness: 'polite' | 'assertive' = 'polite'
): string {
  return `<div id="${escapeHtml(id)}" class="sr-only" aria-live="${politeness}" aria-atomic="true"></div>`;
}

/**
 * CSS selector that matches all naturally focusable elements.
 */
export function focusableSelector(): string {
  return 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
}

/**
 * Associate orphan <label> elements with the immediately following <input>,
 * <select> or <textarea> when neither has an explicit `for`/`id` pair.
 *
 * This is a pragmatic server-side patch for legacy forms; new markup should
 * use explicit associations.
 */
export function associateLabels(html: string): string {
  const labelInputRe = /<label\b([^>]*)>([\s\S]*?)<\/label>\s*(<input\b[^>]*>|<select\b[^>]*>|<textarea\b[^>]*>)/gi;

  return html.replace(labelInputRe, (match, labelAttrs, labelText, controlTag) => {
    const labelFor = /\bfor=["']([^"']+)["']/.exec(labelAttrs);
    const controlId = /\bid=["']([^"']+)["']/.exec(controlTag);

    if (labelFor || controlId) return match;

    const newId = generateFieldId('a11y');
    const newLabelAttrs = labelAttrs.trim()
      ? `${labelAttrs.trim()} for="${newId}"`
      : `for="${newId}"`;
    const newControlTag = controlTag.replace(/\s*\/?>$/, match.endsWith('/>') ? ` id="${newId}" />` : ` id="${newId}">`);

    return `<label ${newLabelAttrs}>${labelText}</label>\n${newControlTag}`;
  });
}

/**
 * Detect placeholder text that may be used as the only visible label.
 *
 * Returns an array of placeholder values for inputs that are not explicitly
 * labelled (no associated label, aria-label or aria-labelledby).
 */
export function findPlaceholderOnlyLabels(html: string): string[] {
  const inputRe = /<input\b([^>]*?)>/gi;
  const results: string[] = [];

  for (const m of html.matchAll(inputRe)) {
    const attrs = m[1];
    const placeholder = /\bplaceholder=["']([^"']+)["']/.exec(attrs)?.[1];
    const idMatch = /\bid=["']([^"']+)["']/.exec(attrs);
    const id = idMatch?.[1];
    const hasLabel =
      id !== undefined &&
      new RegExp(
        `<label[^>]*\\bfor=["']${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`,
        'i'
      ).test(html);
    const hasAriaLabel = /\baria-label=["'][^"']+["']/.test(attrs);
    const hasAriaLabelledBy = /\baria-labelledby=["'][^"']+["']/.test(attrs);

    if (placeholder && !hasLabel && !hasAriaLabel && !hasAriaLabelledBy) {
      results.push(placeholder);
    }
  }

  return results;
}

/**
 * Build the HTML for an accessibility status badge used in reports.
 */
export function accessibilityBadge(violations: number): string {
  if (violations === 0) {
    return '<span class="badge success">WCAG OK</span>';
  }
  return `<span class="badge danger">${violations} problema${violations === 1 ? '' : 's'} WCAG</span>`;
}
