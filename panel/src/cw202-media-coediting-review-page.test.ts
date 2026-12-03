/**
 * cw202-media-coediting-review-page.test.ts - CW-202 (agente MEDIA): el
 * backend de co-editing (cursor + field edits + SSE) estaba completo pero el
 * script cliente nunca se incluía en la pantalla de revisión.
 *
 * Estos tests verifican que la página de revisión incluya el wiring del
 * script (EventSource a /admin/api/coediting/stream, endpoints REST y los
 * selectores del composer real) y que los endpoints que el script consume
 * respondan con sesión y CSRF reales, con estado persistido en DB.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db, createManualDraft } from './db';
import { createUser, createSession, generateTOTPSecret } from './auth';

const RUN = Date.now();
const DRAFT_TITLE = `cw202-coediting-draft-${RUN}`;

let app: any;
let adminUser: Awaited<ReturnType<typeof createUser>>;
let sessionToken = '';
let csrfToken = '';
let draftId = 0;

/**
 * cleanupTestData - Removes rows created during these tests.
 */
const cleanupTestData = () => {
  db.prepare('DELETE FROM draft_field_edits WHERE draft_id = ?').run(draftId);
  db.prepare('DELETE FROM draft_cursor_positions WHERE draft_id = ?').run(draftId);
  db.prepare('DELETE FROM draft_revisions WHERE draft_id = ?').run(draftId);
  if (draftId) db.prepare('DELETE FROM drafts WHERE id = ?').run(draftId);
  db.prepare("DELETE FROM users WHERE username = 'cw202-coe-admin'").run();
};

beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;
});

beforeEach(async () => {
  if (draftId) cleanupTestData();
  adminUser = await createUser('cw202-coe-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('cw202-coe-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
  const draft = createManualDraft({ title: DRAFT_TITLE, content: 'Contenido cw202', content_type: 'post', status: 'pending' });
  draftId = draft.id;
});

afterAll(() => {
  cleanupTestData();
});

/**
 * authRequest - Builds an authenticated HTTP request against the test app.
 *
 * @param method - HTTP method.
 * @param path - URL path.
 * @param body - Optional request body.
 * @param csrf - CSRF token; pass '' to omit header and cookie (negative tests).
 * @param json - Whether to send a JSON body with JSON content type.
 * @returns The Response returned by app.fetch.
 */
function authRequest(method: string, path: string, body: BodyInit | null | undefined, csrf: string, json = false) {
  const headers: Record<string, string> = {};
  if (csrf) {
    headers['Cookie'] = `session=${sessionToken}; csrf_token=${csrf}`;
    headers['x-csrf-token'] = csrf;
  } else {
    headers['Cookie'] = `session=${sessionToken}`;
  }
  if (json) headers['Content-Type'] = 'application/json';
  return app.fetch(new Request(`http://localhost${path}`, { method, headers, body }));
}

/**
 * Página de revisión - inclusión del script cliente de co-editing.
 */
describe('CW-202: script de co-editing en la página de revisión', () => {
  it('la página del borrador incluye el wiring del cliente de co-editing', async () => {
    const res = await authRequest('GET', `/admin/review/${draftId}`, null, csrfToken);
    expect(res.status).toBe(200);
    const html = await res.text();
    // El script abre el stream SSE y publica al backend REST de co-editing.
    expect(html).toContain('/admin/api/coediting/stream');
    expect(html).toContain('/admin/api/coediting/cursor');
    expect(html).toContain('/admin/api/coediting/field');
    // Cableado al composer real: título y editor WYSIWYG del borrador.
    expect(html).toContain('#review-title');
    expect(html).toContain('#review-editor');
    // El stream SSE apunta al draft editado (no al stream genérico de locks).
    expect(html).toContain(`/admin/api/coediting/stream?draft_id=' + encodeURIComponent(draftId)`);
  });
});

/**
 * Endpoints consumidos por el script - verificación E2E con CSRF real.
 */
describe('CW-202: endpoints de co-editing consumidos por la página', () => {
  it('POST /admin/api/coediting/field persiste la edición y responde success', async () => {
    const res = await authRequest('POST', '/admin/api/coediting/field', JSON.stringify({ draft_id: draftId, field_name: 'title', value: 'Título remoto cw202' }), csrfToken, true);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.edit.fieldName).toBe('title');
    const row = db.prepare('SELECT * FROM draft_field_edits WHERE draft_id = ? AND field_name = ?').get(draftId, 'title') as any;
    expect(row).toBeTruthy();
    expect(row.value).toBe('Título remoto cw202');
    expect(row.username).toBe('cw202-coe-admin');
  });

  it('POST /admin/api/coediting/field sin CSRF responde 403', async () => {
    const res = await authRequest('POST', '/admin/api/coediting/field', JSON.stringify({ draft_id: draftId, field_name: 'content', value: 'x' }), '', true);
    expect(res.status).toBe(403);
  });

  it('POST /admin/api/coediting/cursor persiste la posición', async () => {
    const res = await authRequest('POST', '/admin/api/coediting/cursor', JSON.stringify({ draft_id: draftId, cursor_range: { field: 'content', start: 3, end: 9 } }), csrfToken, true);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.cursor.cursorRange.start).toBe(3);
    const row = db.prepare('SELECT * FROM draft_cursor_positions WHERE draft_id = ?').get(draftId) as any;
    expect(row).toBeTruthy();
    expect(row.username).toBe('cw202-coe-admin');
  });

  it('GET /admin/api/coediting/state devuelve cursors y field edits', async () => {
    await authRequest('POST', '/admin/api/coediting/cursor', JSON.stringify({ draft_id: draftId, cursor_range: { field: 'title', start: 1, end: 2 } }), csrfToken, true);
    await authRequest('POST', '/admin/api/coediting/field', JSON.stringify({ draft_id: draftId, field_name: 'content', value: 'Valor cw202' }), csrfToken, true);
    const res = await authRequest('GET', `/admin/api/coediting/state?draft_id=${draftId}`, null, csrfToken);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.state.draftId).toBe(draftId);
    expect(json.state.cursors.length).toBeGreaterThanOrEqual(1);
    expect(json.state.fieldEdits.length).toBeGreaterThanOrEqual(1);
  });
});
