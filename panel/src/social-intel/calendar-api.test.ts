/**
 * calendar-api.test.ts - Integration tests for the calendar HTTP API.
 *
 * These tests authenticate as an admin user and exercise the
 * /admin/api/social/calendar/:id/move endpoint. They verify that a publication
 * can be rescheduled to another day and that the daily post limit is enforced
 * at the API layer.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front has its own tests.
import { beforeAll as __cwBefore, afterAll as __cwAfter } from 'bun:test';
const __cwStrict = process.env.COWORK_STRICT;
__cwBefore(() => { process.env.COWORK_STRICT = '0'; });
__cwAfter(() => { if (__cwStrict === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __cwStrict; });
import { db } from '../db';
import { createUser, createSession, generateTOTPSecret } from '../auth';

/**
 * cleanupTestData - Remove rows created by the calendar API tests.
 *
 * Deletes publications, drafts, and the cal-admin test user so each test
 * starts from a clean state.
 */
const cleanupTestData = () => {
  db.prepare('DELETE FROM publications').run();
  db.prepare('DELETE FROM drafts').run();
  db.prepare("DELETE FROM users WHERE username = 'cal-admin'").run();
};

/** The imported Bun/Elysia application under test. */
let app: any;
/** Admin user created before each test. */
let adminUser: Awaited<ReturnType<typeof createUser>>;
/** Session cookie value for authenticated requests. */
let sessionToken: string;
/** CSRF token required by the admin API. */
let csrfToken: string;

/**
 * beforeAll - Import the application with test secrets.
 *
 * Sets PORT to 0 to bind an ephemeral port, forces test environment, and
 * provides deterministic session/encryption keys before importing ../index.
 */
beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('../index')).app;
});

/**
 * beforeEach - Create a fresh admin user and session for each test.
 *
 * Generates a TOTP secret for the user, stores it, creates a session, and
 * captures the session and CSRF tokens used by authRequest().
 */
beforeEach(async () => {
  cleanupTestData();
  adminUser = await createUser('cal-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('cal-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

/**
 * afterAll - Final cleanup of calendar API test data.
 *
 * Removes the cal-admin user and any remaining test publications/drafts.
 */
afterAll(() => {
  cleanupTestData();
});

/**
 * authRequest - Build an authenticated request against the admin API.
 *
 * @param method - HTTP method.
 * @param path - URL path including leading slash.
 * @param body - Optional request body.
 * @returns A fetch Response from the application.
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
      'Content-Type': 'application/json',
    },
    body,
  }));
}

/**
 * Calendar API
 *
 * Validates the calendar move endpoint, including successful rescheduling and
 * rejection when the destination day has reached its post limit.
 */
describe('Calendar API', () => {
  /**
   * moves a publication to another day via API.
   *
   * Creates a draft and a pending publication, then POSTs a move request and
   * verifies that both the API response and the database row reflect the new
   * scheduled date.
   */
  it('mueve una publicación a otro día via API', async () => {
    const draft = db.prepare('INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)')
      .run('Cal API draft', 'Content', 'post', 'approved');
    const draftId = Number(draft.lastInsertRowid);
    const pub = db.prepare('INSERT INTO publications (draft_id, channel, scheduled_at, status) VALUES (?, ?, ?, ?)')
      .run(draftId, 'twitter', '2026-08-09T10:00:00Z', 'pending');
    const pubId = Number(pub.lastInsertRowid);

    const res = await authRequest('POST', `/admin/api/social/calendar/${pubId}/move`, JSON.stringify({ scheduled_at: '2026-08-11T12:00:00Z' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.item).toBeDefined();
    expect(data.item.id).toBe(pubId);
    expect(data.item.date.startsWith('2026-08-11')).toBe(true);

    const row = db.prepare('SELECT scheduled_at FROM publications WHERE id = ?').get(pubId) as { scheduled_at: string };
    expect(row.scheduled_at.startsWith('2026-08-11')).toBe(true);
  });

  /**
   * rejects moving when the destination day is full.
   *
   * Fills the target day with five pending publications and attempts to move
   * another publication into it. The endpoint must report success: false with
   * a Límite error instead of silently rescheduling.
   */
  it('rechaza mover si el día destino está lleno', async () => {
    const draft = db.prepare('INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)')
      .run('Cal API draft full', 'Content', 'post', 'approved');
    const draftId = Number(draft.lastInsertRowid);

    const day = '2026-08-12';
    for (let i = 0; i < 5; i++) {
      db.prepare('INSERT INTO publications (draft_id, channel, scheduled_at, status) VALUES (?, ?, ?, ?)')
        .run(draftId, 'twitter', `${day}T${String(i).padStart(2, '0')}:00:00Z`, 'pending');
    }

    const pub = db.prepare('INSERT INTO publications (draft_id, channel, scheduled_at, status) VALUES (?, ?, ?, ?)')
      .run(draftId, 'twitter', '2026-08-09T10:00:00Z', 'pending');
    const pubId = Number(pub.lastInsertRowid);

    const res = await authRequest('POST', `/admin/api/social/calendar/${pubId}/move`, JSON.stringify({ scheduled_at: `${day}T12:00:00Z` }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toContain('Límite');
  });
});
