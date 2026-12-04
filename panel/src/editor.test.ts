/**
 * editor.test.ts - Integration tests for the WYSIWYG editor admin endpoints.
 *
 * Exercises /admin/review/:id and /admin/drafts/new with authenticated requests,
 * verifying that HTML content is sanitized and persisted correctly.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db } from './db';
import { createUser, createSession, generateTOTPSecret } from './auth';

// Handler-logic test: the HITL gate in front of this route is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });

/**
 * cleanupTestData - Removes rows created during editor tests.
 *
 * Wipes asset_relations, publications, drafts, and the test admin user
 * so each test starts from a clean database state.
 */
const cleanupTestData = () => {
  db.prepare('DELETE FROM asset_relations').run();
  db.prepare('DELETE FROM publications').run();
  db.prepare('DELETE FROM drafts').run();
  db.prepare("DELETE FROM users WHERE username = 'admin-editor'").run();
};

let app: any;
let adminUser: Awaited<ReturnType<typeof createUser>>;
let sessionToken: string;
let csrfToken: string;

beforeAll(async () => {
  // Bind to an ephemeral port and set the test environment.
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  // Ensure secrets are long enough for encryption and session signing.
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;
});

beforeEach(async () => {
  cleanupTestData();
  // Create an admin user and a valid TOTP secret so session creation succeeds.
  adminUser = await createUser('admin-editor', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('admin-editor');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterAll(() => {
  cleanupTestData();
});

/**
 * authRequest - Builds an authenticated HTTP request against the test app.
 *
 * Attaches the session and CSRF cookies required by the admin routes.
 *
 * @param method - HTTP method.
 * @param path - URL path (prepended with http://localhost).
 * @param body - Optional request body.
 * @returns The Response returned by app.fetch.
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
    },
    body,
  }));
}

/**
 * Editor WYSIWYG — /admin/review/:id - Tests the rich-text editor endpoints.
 *
 * Verifies that sanitized HTML is persisted, legacy plain-text input remains
 * compatible, and manual drafts can be created with rich content.
 */
describe('Editor WYSIWYG — /admin/review/:id', () => {
  it('guarda content_html sanitizado al actualizar un borrador', async () => {
    const insert = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status)
      VALUES (?, ?, ?, ?)
    `).run('Borrador base', 'Contenido base', 'post', 'pending');
    const draftId = Number(insert.lastInsertRowid);

    const form = new URLSearchParams();
    form.append('title', 'Título enriquecido');
    form.append('content_html', '<p>Hola <strong>mundo</strong></p><script>evil()</script>');
    form.append('category', 'ia');
    form.append('country', 'both');
    form.append('action', 'save');

    const res = await authRequest('POST', `/admin/review/${draftId}`, form);
    expect(res.status).toBe(302);

    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as any;
    expect(draft.title).toBe('Título enriquecido');
    expect(draft.content_html).toBe('<p>Hola <strong>mundo</strong></p>');
    expect(draft.content).toBe('Hola mundo');
  });

  it('mantiene compatibilidad cuando no se envía content_html', async () => {
    const insert = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status)
      VALUES (?, ?, ?, ?)
    `).run('Borrador legacy', 'Contenido legacy', 'post', 'pending');
    const draftId = Number(insert.lastInsertRowid);

    const form = new URLSearchParams();
    form.append('title', 'Título legacy');
    form.append('content', 'Nuevo contenido plano');
    form.append('category', 'ia');
    form.append('country', 'both');
    form.append('action', 'save');

    const res = await authRequest('POST', `/admin/review/${draftId}`, form);
    expect(res.status).toBe(302);

    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as any;
    expect(draft.content).toBe('Nuevo contenido plano');
    expect(draft.content_html).toBeNull();
  });

  it('crea borrador manual con content_html', async () => {
    const form = new URLSearchParams();
    form.append('title', 'Post manual');
    form.append('content_html', '<p>Texto <em>enriquecido</em> <a href="https://comway.com">link</a></p>');
    form.append('content_type', 'post');

    const res = await authRequest('POST', '/admin/drafts/new', form);
    expect(res.status).toBe(302);
    const match = (res.headers.get('location') || '').match(/\/admin\/review\/(\d+)/);
    expect(match).toBeTruthy();
    const draftId = parseInt(match![1]);

    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as any;
    expect(draft.title).toBe('Post manual');
    expect(draft.content_html).toContain('<em>enriquecido</em>');
    expect(draft.content_html).toContain('<a href="https://comway.com">link</a>');
    expect(draft.content).toContain('Texto enriquecido link');
  });
});
