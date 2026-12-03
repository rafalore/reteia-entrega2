/**
 * copy-buttons.test.ts - Tests the global copy-to-clipboard system
 *
 * Covers the delegated data-copy / data-copy-from buttons and the global
 * window.reteiaCopyText helper declared in the layout script. The previous
 * inline onclick handlers calling navigator.clipboard.writeText were blocked
 * by the strict CSP (no 'unsafe-inline' in script-src) and failed silently
 * outside a secure context; every copy button must now rely on the delegated
 * listener instead.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { redirectUrlBox } from './wizard-framework';
import { layout } from './views';

/**
 * Copy buttons - rendering contract.
 */
describe('Botones de copiar', () => {
  // Verifies the wizard redirect URI box copies via data-copy and carries no
  // fragile inline clipboard handler.
  it('redirectUrlBox emite data-copy con la URL y sin navigator.clipboard inline', () => {
    const url = 'https://panel.example.com/admin/linkedin/callback';
    const html = redirectUrlBox(url, 'Perfil personal');
    expect(html).toContain(`data-copy="${url}"`);
    expect(html).not.toContain('navigator.clipboard');
    expect(html).not.toContain('onclick');
    // The box is rendered three times per wizard page, so it must not emit a
    // fixed element id.
    expect(html).not.toContain('id="redirect-uri"');
  });

  // Verifies the escapeHtml-applied URL still lands intact in the attribute
  // for URLs without special characters.
  it('redirectUrlBox escapa la URL en data-copy', () => {
    const url = 'https://panel.example.com/cb?a=1&b=2';
    const html = redirectUrlBox(url);
    expect(html).toContain('data-copy="https://panel.example.com/cb?a=1&amp;b=2"');
    expect(html).not.toContain(`data-copy="${url}"`);
  });

  // Verifies the global layout script ships the helper and the delegated
  // listener that powers every data-copy button.
  it('el layout incluye window.reteiaCopyText y el listener delegado', () => {
    const html = layout('Test', '<p>hola</p>');
    expect(html).toContain('window.reteiaCopyText = function(text, btn)');
    expect(html).toContain("document.addEventListener('click', function(ev)");
    expect(html).toContain("el.getAttribute('data-copy-from')");
    expect(html).toContain("el.hasAttribute('data-copy')");
    // Fallback via temporary textarea + execCommand for non-secure contexts.
    expect(html).toContain("document.execCommand('copy')");
    expect(html).toContain('isSecureContext');
  });
});
