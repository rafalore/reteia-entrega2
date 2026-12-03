/**
 * client-approval.test.ts - Tests for the client approval preview workflow
 *
 * This file exercises the end-to-end client review flow: generating signed preview
 * tokens, rendering the public client preview page, approving drafts, submitting
 * feedback, and verifying notifications and admin review UI updates.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db } from './db';
import type { Draft } from './db';
import { createUser, createSession, generateTOTPSecret } from './auth';
import { clientPreviewPage } from './client-preview-view';

/**
 * cleanupTestData - Remove all rows created during client-approval tests.
 *
 * Purges notifications, feedback, publications, drafts, and test users so each
 * test starts from a clean database state.
 */
const cleanupTestData = () => {
  db.prepare('DELETE FROM notifications').run();
  db.prepare('DELETE FROM publication_feedback').run();
  db.prepare('DELETE FROM publications').run();
  db.prepare('DELETE FROM drafts').run();
  db.prepare("DELETE FROM users WHERE username LIKE 'client-approval-%'").run();
};

// Shared test state populated by beforeAll/beforeEach and consumed by helpers.
let app: any;
let adminUser: Awaited<ReturnType<typeof createUser>>;
let sessionToken: string;
let csrfToken: string;

/**
 * beforeAll - Bootstrap the application and configure the test environment.
 *
 * Binds the server to an ephemeral port, forces NODE_ENV to 'test', and ensures
 * required secrets and encryption keys are present before dynamically importing
 * the application entry point.
 */
beforeAll(async () => {
  process.env.PORT = '0'; // ephemeral port to avoid conflicts
  process.env.NODE_ENV = 'test';
  // Provide deterministic secrets when the environment does not define them.
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.CLIENT_PREVIEW_SECRET) process.env.CLIENT_PREVIEW_SECRET = 'test-client-preview-secret-32chars!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app; // dynamic import after env is configured
});

/**
 * beforeEach - Reset state and create an authenticated admin session.
 *
 * Cleans the database, creates a fresh admin user with TOTP configured, and
 * stores the session and CSRF tokens used by subsequent authenticated requests.
 */
beforeEach(async () => {
  cleanupTestData();
  adminUser = await createUser('client-approval-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('client-approval-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

/**
 * afterAll - Tear down test fixtures after the suite finishes.
 *
 * Removes all rows created by the client-approval tests to leave the database
 * in a clean state.
 */
afterAll(() => {
  cleanupTestData();
});

/**
 * authRequest - Send an authenticated request through the test app.
 * @param method - HTTP method (e.g., 'GET', 'POST').
 * @param path - URL path, including leading slash.
 * @param body - Optional request body.
 * @returns The Response returned by the app's fetch handler.
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      // Attach the admin session cookie and CSRF cookie/header.
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
    },
    body,
  }));
}

/**
 * publicRequest - Send an unauthenticated request through the test app.
 * @param method - HTTP method (e.g., 'GET', 'POST').
 * @param path - URL path, including leading slash.
 * @param body - Optional request body.
 * @returns The Response returned by the app's fetch handler.
 */
function publicRequest(method: string, path: string, body?: BodyInit | null) {
  return app.fetch(new Request(`http://localhost${path}`, { method, body }));
}

/**
 * createDraft - Insert a test draft row and return its id.
 * @param status - Draft status; defaults to 'pending'.
 * @param network - Optional comma-separated network list.
 * @returns The numeric id of the newly created draft.
 */
async function createDraft(status: string = 'pending', network?: string) {
  const insert = db.prepare(`
    INSERT INTO drafts (title, content, content_type, status, keywords, hero_image, network)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    'Borrador cliente',
    'Contenido de prueba para aprobación del cliente.',
    'post',
    status,
    'fibra optica,internet',
    '/static/hero.jpg',
    network ?? null
  );
  return Number(insert.lastInsertRowid);
}

/**
 * createScheduledPublication - Schedule a publication for a draft.
 * @param draftId - Id of the draft to link the publication to.
 * @param scheduledAt - ISO timestamp for the scheduled publication.
 */
async function createScheduledPublication(draftId: number, scheduledAt: string) {
  db.prepare(`
    INSERT INTO publications (draft_id, channel, scheduled_at, status)
    VALUES (?, ?, ?, ?)
  `).run(draftId, 'linkedin_personal', scheduledAt, 'pending');
}

/**
 * getClientToken - Generate a client preview token for a draft as an admin.
 * @param draftId - Id of the draft to generate the token for.
 * @returns The generated preview token string.
 * @throws Test failure if the admin token endpoint does not return 200.
 */
async function getClientToken(draftId: number) {
  const res = await authRequest('POST', `/admin/api/review/${draftId}/client-preview-token`);
  expect(res.status).toBe(200);
  const data = await res.json();
  return data.token as string;
}

/**
 * describe - Client approval preview
 *
 * Covers the full client review lifecycle: token generation, token validation,
 * preview rendering, approval/feedback submission, notification creation,
 * admin review list badges, and token status checks.
 */
describe('Client approval preview', () => {
  it('responde 200 con token válido y 404 con token inválido', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);

    // Valid token should render the client preview page with draft content.
    const validRes = await publicRequest('GET', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`);
    expect(validRes.status).toBe(200);
    const html = await validRes.text();
    expect(html).toContain('Borrador cliente');
    expect(html).toContain('Contenido de prueba');

    // An invalid or malformed token must be rejected.
    const invalidRes = await publicRequest('GET', `/admin/review/${draftId}/client-preview?token=invalid-token`);
    expect(invalidRes.status).toBe(404);
  });

  it('el cliente puede aprobar un borrador via POST', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);

    // Submit the approval action as an unauthenticated client.
    const form = new URLSearchParams();
    form.append('action', 'approve');
    const res = await publicRequest('POST', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`, form);
    expect(res.status).toBe(302);

    // Verify the draft was marked as approved by the client in the database.
    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as any;
    expect(draft.status).toBe('approved');
    expect(draft.approved_by).toBe('client');
  });

  it('el cliente puede enviar feedback via POST', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);

    // Submit feedback as an unauthenticated client.
    const form = new URLSearchParams();
    form.append('action', 'feedback');
    form.append('comment', 'Necesito que sea más corto y con otro tono.');
    const res = await publicRequest('POST', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`, form);
    expect(res.status).toBe(302);

    // Verify the feedback row was stored and attributed to the client.
    const feedback = db.prepare('SELECT * FROM publication_feedback WHERE draft_id = ?').all(draftId) as any[];
    expect(feedback.length).toBe(1);
    expect(feedback[0].comment).toBe('Necesito que sea más corto y con otro tono.');
    expect(feedback[0].created_by).toBe('client');
  });

  it('el endpoint de generación de token requiere autenticación', async () => {
    const draftId = await createDraft();
    // Unauthenticated requests must not receive a valid preview token.
    const res = await publicRequest('POST', `/admin/api/review/${draftId}/client-preview-token`);
    expect(res.status).not.toBe(200);
  });

  it('el endpoint de generación de token requiere rol admin o editor', async () => {
    const draftId = await createDraft();
    // Create a non-privileged advocate user and establish a session for them.
    const advocateUser = await createUser('client-approval-advocate', 'TestPass123!', 'advocate');
    const secret = generateTOTPSecret('client-approval-advocate');
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, advocateUser.id);
    const session = await createSession(advocateUser);

    const res = await app.fetch(new Request(`http://localhost/admin/api/review/${draftId}/client-preview-token`, {
      method: 'POST',
      headers: {
        Cookie: `session=${session.session}; csrf_token=${session.csrf}`,
        'x-csrf-token': session.csrf,
      },
    }));
    // Advocate role lacks permission to generate client preview tokens.
    expect(res.status).toBe(403);
  });

  it('el token se invalida si el borrador cambia', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);

    // Modify the draft so the signed token no longer matches the current state.
    db.prepare('UPDATE drafts SET title = ?, updated_at = ? WHERE id = ?').run(
      'Título cambiado',
      new Date(Date.now() + 1000).toISOString(),
      draftId
    );

    // The preview endpoint should reject the now-stale token.
    const res = await publicRequest('GET', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`);
    expect(res.status).toBe(404);
  });

  it('muestra el historial de feedback del cliente en la vista previa', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);
    // Seed a previous feedback entry attributed to the client.
    db.prepare('INSERT INTO publication_feedback (draft_id, rating, comment, created_by) VALUES (?, ?, ?, ?)').run(
      draftId, 3, 'Primer comentario del cliente.', 'client'
    );

    const res = await publicRequest('GET', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Historial de revisiones del cliente');
    expect(html).toContain('Primer comentario del cliente.');
  });

  it('muestra la fecha programada y las redes seleccionadas', async () => {
    // Create a draft associated with multiple networks.
    const draftId = await createDraft('pending', 'linkedin,instagram');
    const token = await getClientToken(draftId);
    const scheduledAt = '2030-06-15T18:00:00.000Z';
    await createScheduledPublication(draftId, scheduledAt);

    const res = await publicRequest('GET', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Fecha programada');
    expect(html).toContain('15/6/2030');
    expect(html).toContain('LinkedIn');
    expect(html).toContain('Instagram');
    // Bluesky was not selected for this draft and must not appear.
    expect(html).not.toContain('Bluesky');
  });

  it('muestra el footer "Powered by Reteia" si no es white-label', async () => {
    // Build a complete Draft fixture to exercise the view renderer directly.
    const draft: Draft = {
      id: 1,
      title: 'Borrador cliente',
      content: 'Contenido de prueba.',
      content_html: null,
      content_type: 'post',
      tone: 'professional',
      keywords: '',
      target: '',
      hero_image: null,
      hero_alt: null,
      category: 'general',
      country: 'both',
      status: 'pending',
      ab_test_id: null,
      ab_variant: 0,
      reference_image: null,
      edit_instruction: null,
      network: null,
      campaign_id: null,
      campaign_order: 0,
      is_thread_post: 0,
      thread_parent_id: null,
      thread_order: 0,
      approved_by: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    // Render the page in default (non-white-label) branding mode.
    const html = clientPreviewPage(draft, 'token', undefined, false, { whiteLabel: false });
    expect(html).toContain('Powered by Reteia');
  });

  it('oculta el footer "Powered by Reteia" cuando white-label está habilitado', async () => {
    // Build a complete Draft fixture to exercise the view renderer directly.
    const draft: Draft = {
      id: 1,
      title: 'Borrador cliente',
      content: 'Contenido de prueba.',
      content_html: null,
      content_type: 'post',
      tone: 'professional',
      keywords: '',
      target: '',
      hero_image: null,
      hero_alt: null,
      category: 'general',
      country: 'both',
      status: 'pending',
      ab_test_id: null,
      ab_variant: 0,
      reference_image: null,
      edit_instruction: null,
      network: null,
      campaign_id: null,
      campaign_order: 0,
      is_thread_post: 0,
      thread_parent_id: null,
      thread_order: 0,
      approved_by: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    // Render the page in white-label branding mode.
    const html = clientPreviewPage(draft, 'token', undefined, false, { whiteLabel: true });
    expect(html).not.toContain('Powered by Reteia');
  });

  it('crea una notificación interna cuando el cliente aprueba', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);

    const form = new URLSearchParams();
    form.append('action', 'approve');
    await publicRequest('POST', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`, form);

    // Verify an internal notification was created for the approval.
    const notification = db.prepare("SELECT * FROM notifications WHERE title LIKE ? ORDER BY created_at DESC LIMIT 1").get(`%Cliente aprobó%`) as any;
    expect(notification).toBeTruthy();
    expect(notification.title).toContain('Cliente aprobó');
    expect(notification.link).toContain(`/admin/review/${draftId}`);
  });

  it('crea una notificación interna cuando el cliente solicita cambios', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);

    const form = new URLSearchParams();
    form.append('action', 'feedback');
    form.append('comment', 'Corregir datos de contacto.');
    await publicRequest('POST', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`, form);

    // Verify an internal notification was created for the change request.
    const notification = db.prepare("SELECT * FROM notifications WHERE title LIKE ? ORDER BY created_at DESC LIMIT 1").get(`%Cliente solicitó cambios%`) as any;
    expect(notification).toBeTruthy();
    expect(notification.title).toContain('Cliente solicitó cambios');
  });

  it('muestra badge de aprobación por cliente en el listado de revisión', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);

    const form = new URLSearchParams();
    form.append('action', 'approve');
    await publicRequest('POST', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`, form);

    // Load the admin review list as the authenticated admin.
    const res = await authRequest('GET', '/admin/review');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Aprobado por cliente');
  });

  it('muestra badge de feedback del cliente en el listado de revisión', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);

    const form = new URLSearchParams();
    form.append('action', 'feedback');
    form.append('comment', 'Cambiar el tono.');
    await publicRequest('POST', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`, form);

    // Load the admin review list as the authenticated admin.
    const res = await authRequest('GET', '/admin/review');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Con feedback del cliente');
  });

  it('el endpoint de estado del token requiere autenticación y devuelve la fecha de vencimiento', async () => {
    const draftId = await createDraft();

    // The status endpoint must reject unauthenticated callers.
    const publicRes = await publicRequest('GET', `/admin/api/review/${draftId}/client-preview-token/status`);
    expect(publicRes.status).not.toBe(200);

    // Authenticated admins can inspect token validity and expiration.
    const authRes = await authRequest('GET', `/admin/api/review/${draftId}/client-preview-token/status`);
    expect(authRes.status).toBe(200);
    const data = await authRes.json();
    expect(data.valid).toBe(true);
    expect(data.expiresAt).toBeTruthy();
    expect(data.expiresSoon).toBe(false);
  });
});

describe('client-preview token hardening (1013 MED / LOW-MED)', () => {
  it('rejects a token whose expiry was re-dated (expiry is signed)', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);
    const [, sig] = token.split('|');
    const forged = `${Math.floor(Date.now() / 1000) + 10 * 365 * 86400}|${sig}`;
    const res = await publicRequest('GET', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(forged)}`);
    expect(res.status).toBe(404);
    const form = new URLSearchParams({ action: 'feedback', comment: 'replay' });
    const post = await publicRequest('POST', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(forged)}`, form);
    expect(post.status).toBe(404);
  });

  it('rejects an expired token (feedback replay bounded by the TTL)', async () => {
    const { generateClientPreviewToken, verifyClientPreviewToken } = await import('./client-approval');
    const draft = db.prepare('SELECT id, updated_at FROM drafts WHERE id = ?').get(await createDraft()) as { id: number; updated_at: string };
    const { token } = generateClientPreviewToken(draft.id, draft.updated_at);
    expect(verifyClientPreviewToken(draft.id, draft.updated_at, token)).toBe(true);
    const realNow = Date.now;
    Date.now = () => realNow() + 8 * 24 * 60 * 60 * 1000;
    try {
      expect(verifyClientPreviewToken(draft.id, draft.updated_at, token)).toBe(false);
    } finally {
      Date.now = realNow;
    }
  });

  it('approve always kills the old token (same second) and the dead link ends in 404', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);
    const url = `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`;
    const res = await publicRequest('POST', url, new URLSearchParams({ action: 'approve' }));
    expect(res.status).toBe(302);
    // Old token is dead immediately, for GET and POST (no redirect loop).
    expect((await publicRequest('GET', url)).status).toBe(404);
    expect((await publicRequest('POST', url, new URLSearchParams({ action: 'feedback', comment: 'x' }))).status).toBe(404);
    // The confirmation redirect carries a fresh, working token.
    const loc = res.headers.get('location') || '';
    expect(loc).not.toContain(encodeURIComponent(token));
    expect((await publicRequest('GET', loc)).status).toBe(200);
  });

  it('empty feedback redirect uses message + error=1 (no duplicated error param)', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);
    const res = await publicRequest('POST', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`, new URLSearchParams({ action: 'feedback', comment: '' }));
    expect(res.status).toBe(302);
    const q = new URL(res.headers.get('location') || '', 'http://localhost').searchParams;
    expect(q.getAll('error')).toEqual(['1']);
    expect(q.get('message')).toBe('El comentario no puede estar vacío.');
  });

  it('rate-limits POSTs per draft (feedback replay bound)', async () => {
    const { resetRateLimits } = await import('./security');
    resetRateLimits();
    const draftId = await createDraft();
    const token = await getClientToken(draftId);
    const url = `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`;
    for (let i = 0; i < 10; i++) {
      expect((await publicRequest('POST', url, new URLSearchParams({ action: 'feedback', comment: `c${i}` }))).status).toBe(302);
    }
    expect((await publicRequest('POST', url, new URLSearchParams({ action: 'feedback', comment: 'replay' }))).status).toBe(429);
    resetRateLimits();
  });

  it('the preview token is redacted when a URL is logged', async () => {
    const { maskText } = await import('./logger');
    const draftId = await createDraft();
    const token = await getClientToken(draftId);
    const line = maskText(`GET /admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`);
    expect(line).not.toContain(token.split('|')[1]);
  });

  it('serves the preview with Referrer-Policy: no-referrer', async () => {
    const draftId = await createDraft();
    const token = await getClientToken(draftId);
    const res = await publicRequest('GET', `/admin/review/${draftId}/client-preview?token=${encodeURIComponent(token)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });
});
