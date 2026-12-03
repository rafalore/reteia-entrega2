/**
 * content-studio-ui.test.ts - UI del Estudio de contenido (modulo content_studio)
 *
 * Verifica el contrato frontend del catalogo de habilidades (13 skills cuyos
 * ids consume POST /admin/api/content-studio/run), el HTML de la pagina
 * habilitada y deshabilitada (sin handlers inline, sin georreferencia) y que
 * el script inline consuma los 4 endpoints del contrato (run, history,
 * to-draft y caption-lint).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';

/**
 * Ensures required secrets are present before importing view code that reads them.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { contentStudioPage, CONTENT_STUDIO_SKILLS } from './views';

const mockUser = { username: 'cs-ui', role: 'admin' };

/** Atributos de evento inline prohibidos por el CSP estricto. */
const INLINE_HANDLER = /\s(onclick|onchange|oninput|onsubmit|onerror|oninvalid|onload|onkeyup|onkeydown)\s*=/i;

/** Ids del contrato con el backend (POST /admin/api/content-studio/run). */
const EXPECTED_IDS = [
  'guiones', 'comentarios', 'respuestas', 'perfil', 'calendario', 'viralidad',
  'hooks', 'reels', 'feed', 'tendencias', 'comunidad', 'ideas', 'analisis',
];

/** Terminos de georreferencia prohibidos en cualquier texto visible. */
const GEO_RE = /\b(Argentina|Paraguay|Salta|Buenos Aires)\b/i;

describe('contentStudioPage (Estudio de contenido)', () => {
  it('expone el catalogo de 13 skills con ids de contrato e iconos unicos', () => {
    expect(CONTENT_STUDIO_SKILLS.length).toBe(13);
    expect(CONTENT_STUDIO_SKILLS.map(s => s.id)).toEqual(EXPECTED_IDS);
    const ids = CONTENT_STUDIO_SKILLS.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9-]+$/);
    }
    const icons = CONTENT_STUDIO_SKILLS.map(s => s.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('pagina habilitada: grilla, composer, resultado, historial y sin handlers inline', () => {
    const html = contentStudioPage(mockUser, {
      enabled: true,
      instagramAccounts: [{ id: 1, name: 'Cuenta Test', username: 'cuenta.test', status: 'active' }],
    });
    for (const skill of CONTENT_STUDIO_SKILLS) {
      expect(html).toContain(`data-cs-skill="${skill.id}"`);
    }
    expect(html).toContain('id="cs-composer"');
    expect(html).toContain('id="cs-brief"');
    expect(html).toContain('id="cs-account"');
    expect(html).toContain('id="cs-generate"');
    expect(html).toContain('id="cs-loader"');
    expect(html).toContain('id="cs-result-wrap"');
    expect(html).toContain('id="cs-output"');
    expect(html).toContain('id="cs-lint"');
    expect(html).toContain('id="cs-to-draft"');
    expect(html).toContain('id="cs-error"');
    expect(html).toContain('id="cs-history-list"');
    expect(html).toContain('Cuenta Test');
    expect(INLINE_HANDLER.exec(html)).toBeNull();
    expect(GEO_RE.exec(html)).toBeNull();
  });

  it('pagina deshabilitada: aviso de modulo inactivo con link a Modulos y sin composer', () => {
    const html = contentStudioPage(mockUser, { enabled: false });
    expect(html).toContain('Módulo no activado');
    expect(html).toContain('href="/admin/modules"');
    expect(html).not.toContain('id="cs-composer"');
    expect(html).not.toContain('data-cs-skill=');
    expect(INLINE_HANDLER.exec(html)).toBeNull();
  });

  it('el script consume los 4 endpoints del contrato', () => {
    const html = contentStudioPage(mockUser, { enabled: true });
    expect(html).toContain('/admin/api/content-studio/run');
    expect(html).toContain('/admin/api/content-studio/history?limit=20');
    expect(html).toContain("/admin/api/content-studio/' + encodeURIComponent(runId) + '/to-draft'");
    expect(html).toContain('/admin/api/caption-lint');
  });
});
