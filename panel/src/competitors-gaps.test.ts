/**
 * competitors-gaps.test.ts - Regression tests for the removed "Analizar gaps" button.
 *
 * The orphaned competitorsIntelPage view rendered a button that fetched
 * /admin/api/competitors/intel, a route that never existed (404). Gap
 * analysis already ships via generateBenchmarkReport() on the live
 * /admin/competitors/report page, so the dead view (and the equally dead
 * competitorsPage, whose forms posted to nonexistent routes) was removed.
 * These tests lock the absence of the broken fetch and keep the live
 * benchmark/report pages reachable with proper auth.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { execFileSync } from 'child_process';
import { app } from './index';
import { createUser, createSession, deleteUser } from './auth';
import { db } from './db';
import { competitorsBenchmarkPage, competitorReportPage } from './views';

const TOTP_SECRET = 'JBSWY3DPEHPK3PXP'; // base32 de ejemplo (mismo patrón que docs-chat.test.ts)
const BROKEN_FETCH = '/admin/api/competitors/intel';

// Ensure the full schema exists even when the seeded test DB is missing
// (same pattern as docs-chat.test.ts: the "test" script migrates, but a
// standalone run of this file would otherwise hit an empty database).
beforeAll(() => {
  execFileSync('bun', ['run', 'scripts/migrate.ts'], {
    cwd: resolve(import.meta.dir, '..'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_PATH: process.env.DATABASE_PATH ?? resolve(import.meta.dir, '../database/panel-test.db'),
      SESSION_SECRET: process.env.SESSION_SECRET ?? 'test-session-secret-32chars-long!!',
      PANEL_ENCRYPTION_KEY: process.env.PANEL_ENCRYPTION_KEY ?? 'test-encryption-key-32chars-long!!',
    },
  });
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
  process.env.PANEL_LOG_SILENT = '1';
});

describe('botón "Analizar gaps" eliminado', () => {
  it('views.ts ya no referencia el fetch roto ni el botón', () => {
    const src = readFileSync(resolve(import.meta.dir, 'views.ts'), 'utf8');
    expect(src).not.toContain(BROKEN_FETCH);
    expect(src).not.toContain('Analizar gaps');
    expect(src).not.toContain('refresh-gaps');
  });

  it('views.ts ya no exporta las páginas muertas de competidores', () => {
    const src = readFileSync(resolve(import.meta.dir, 'views.ts'), 'utf8');
    expect(src).not.toContain('competitorsIntelPage');
    expect(src).not.toContain('competitorsPage');
  });

  it('la página viva de benchmark no contiene el botón ni el fetch roto', () => {
    const html = competitorsBenchmarkPage({ username: 'tester', role: 'admin' }, []);
    expect(html).not.toContain('Analizar gaps');
    expect(html).not.toContain(BROKEN_FETCH);
  });

  it('la ruta fantasma /admin/api/competitors/intel no existe (404)', async () => {
    const res = await app.request(BROKEN_FETCH);
    expect(res.status).toBe(404);
  });
});

describe('páginas vivas de competidores', () => {
  let session = '';
  let csrf = '';
  let userId = 0;

  beforeAll(async () => {
    const user = await createUser('compgaps-e2e', 'TestPass1234!!!', 'admin', undefined, true);
    userId = user.id;
    // createUser deja totp_secret en PENDING_SETUP y requireAuth redirige a
    // /admin/setup-2fa: le ponemos un secreto válido como hacen los otros tests.
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    ({ session, csrf } = await createSession(user));
  });
  afterAll(() => {
    deleteUser(userId);
  });

  function authedHeaders(): Record<string, string> {
    return {
      Cookie: `session=${session}; csrf_token=${csrf}`,
      'x-csrf-token': csrf,
    };
  }

  it('GET /admin/competitors exige sesión', async () => {
    const res = await app.request('/admin/competitors');
    expect([301, 302, 303, 307, 308, 401, 403]).toContain(res.status);
  });

  it('GET /admin/competitors renderiza el benchmark sin el botón roto', async () => {
    const res = await app.request('/admin/competitors', { headers: authedHeaders() });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('Analizar gaps');
    expect(html).not.toContain(BROKEN_FETCH);
    // El acceso al análisis de brechas existente sigue visible.
    expect(html).toContain('/admin/competitors/report');
  });

  it('GET /admin/competitors/report es la home del análisis de brechas', async () => {
    const res = await app.request('/admin/competitors/report', { headers: authedHeaders() });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Reporte comparativo');
  });

  it('competitorReportPage renderiza las brechas del benchmark', () => {
    const report = {
      generatedAt: new Date().toISOString(),
      competitors: [],
      own: { totalPublications: 1, totalDrafts: 0, avgPostLength: 10, topHashtags: [], topThemes: [], recentPostTitles: ['test-post'] },
      comparison: {
        totalCompetitorPosts: 2,
        avgCompetitorEngagement: 42,
        contentGaps: ['fibra optica'],
        topicSuggestions: ['Cubrir el tema "fibra optica"'],
      },
    };
    const html = competitorReportPage({ username: 'tester', role: 'admin' }, [], report);
    expect(html).toContain('Brechas de contenido');
    expect(html).toContain('fibra optica');
    expect(html).toContain('Sugerencias de temas');
  });
});
