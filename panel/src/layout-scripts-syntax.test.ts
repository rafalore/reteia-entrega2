/**
 * Blindaje de sintaxis de los <script> del layout.
 *
 * El layout inyecta bloques de JS inline (listeners delegados de copiar,
 * data-action, etc.). Un error de sintaxis en cualquiera de esos bloques
 * mata TODO el script de la página y rompe botones en cascata (CSP sin
 * unsafe-inline, no hay onclick de respaldo). Este test renderiza layout()
 * y valida la sintaxis de cada bloque <script> inline con new Function.
 */
import { describe, expect, it } from 'bun:test';
import { layout } from './views';

describe('scripts inline del layout', () => {
  it('todos los bloques <script> inline tienen sintaxis JS válida', () => {
    const html = layout('Test', '<p>contenido</p>', {
      username: 'tester',
      role: 'admin',
      id: 1,
    });
    const blocks: string[] = [];
    const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
    for (const m of html.matchAll(re)) {
      if (m[1].trim()) blocks.push(m[1]);
    }
    expect(blocks.length).toBeGreaterThan(0);
    for (const [i, js] of blocks.entries()) {
      let parsed: string | null = null;
      try {
        // Compilamos sin ejecutar para validar sintaxis.
        new Function(js);
        parsed = 'ok';
      } catch (err) {
        parsed = String(err);
      }
      expect(parsed, `bloque script #${i + 1} inválido: ${parsed}\n---\n${js.slice(0, 300)}`).toBe('ok');
    }
  });

  it('el listener delegado de data-copy está presente y bien formado', () => {
    const html = layout('Test', '<p>x</p>', { username: 't', role: 'admin' });
    expect(html).toContain('window.reteiaCopyText');
    expect(html).toContain("[data-copy], [data-copy-from], [data-copy-join]");
    // Regresión: ternario roto "target && target.closest('...') : null"
    // (faltaba el '?'). Los ternarios válidos tienen "closest ? ... : null".
    expect(html).not.toMatch(/&&\s*ev\.target\.closest\('[^']*'\)\s*:/);
    expect(html).not.toMatch(/&&\s*e\.target\.closest\('[^']*'\)\s*:/);
  });
});
