/**
 * draft-locks.test.ts - Tests for collaborative draft edit locking.
 *
 * Validates acquisition, release, refresh, expiration, and cross-user
 * isolation of draft edit locks, plus the Server-Sent Events stream and
 * list indicator used by the review UI.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db, acquireDraftEditLock, releaseDraftEditLock, refreshDraftEditLock, getDraftEditLock, cleanupExpiredDraftLocks } from './db';
import { createUser, createSession, generateTOTPSecret } from './auth';

let app: any;
let adminUser: Awaited<ReturnType<typeof createUser>>;
let sessionToken: string;
let csrfToken: string;

/**
 * beforeAll - Start the test HTTP server and seed required secrets.
 *
 * Uses an ephemeral port, sets NODE_ENV to test, and ensures the encryption
 * and session secrets are present before importing the application.
 */
beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;
});

/**
 * cleanupTestData - Remove draft locks, test drafts, and test users.
 */
function cleanupTestData() {
  db.exec('DELETE FROM draft_edit_locks');
  db.exec("DELETE FROM drafts WHERE title LIKE 'lock-%'");
  db.exec("DELETE FROM users WHERE username LIKE 'lock-%'");
}

/**
 * beforeEach - Create a fresh admin session for every test.
 */
beforeEach(async () => {
  cleanupTestData();
  adminUser = await createUser('lock-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('lock-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterAll(() => {
  cleanupTestData();
});

/**
 * authRequest - Build an authenticated Request for the test app.
 * @param method - HTTP method.
 * @param path - URL path (without host).
 * @param body - Optional request body.
 * @returns A Request carrying session and CSRF cookies/headers.
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
    },
    body,
  });
}

/**
 * createLocalUser - Insert a minimal editor user directly into SQLite.
 * @param username - Username for the new user.
 * @returns The numeric id of the inserted user.
 */
function createLocalUser(username: string) {
  return Number(
    db
      .prepare('INSERT INTO users (username, password_hash, totp_secret, role) VALUES (?, ?, ?, ?)')
      .run(username, 'hash', 'secret', 'editor').lastInsertRowid
  );
}

/**
 * createDraft - Insert a pending post draft directly into SQLite.
 * @param title - Draft title.
 * @returns The numeric id of the inserted draft.
 */
function createDraft(title: string) {
  return Number(
    db
      .prepare('INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)')
      .run(title, 'Content', 'post', 'pending').lastInsertRowid
  );
}

/**
 * Draft edit locks - Tests for the core draft lock lifecycle.
 *
 * Covers successful acquisition, rejection of concurrent users, refresh,
 * release, owner-only release, expiration cleanup, and the cleanup helper.
 */
describe('Draft edit locks', () => {
  it('adquiere lock para un borrador', () => {
    const userId = createLocalUser('lock-alice');
    const draftId = createDraft('lock-draft-1');

    const result = acquireDraftEditLock(draftId, userId, 'lock-alice');
    expect(result.success).toBe(true);
    expect(result.lock?.draft_id).toBe(draftId);
    expect(result.lock?.user_id).toBe(userId);

    const lock = getDraftEditLock(draftId);
    expect(lock).toBeDefined();
    expect(lock?.username).toBe('lock-alice');
  });

  it('bloquea a otros usuarios cuando ya hay lock activo', () => {
    const aliceId = createLocalUser('lock-alice');
    const bobId = createLocalUser('lock-bob');
    const draftId = createDraft('lock-draft-2');

    acquireDraftEditLock(draftId, aliceId, 'lock-alice');
    const result = acquireDraftEditLock(draftId, bobId, 'lock-bob');

    expect(result.success).toBe(false);
    expect(result.error).toContain('lock-alice');
  });

  it('renueva el lock del mismo usuario', async () => {
    const userId = createLocalUser('lock-alice');
    const draftId = createDraft('lock-draft-3');

    const first = acquireDraftEditLock(draftId, userId, 'lock-alice').lock!;
    await new Promise(r => setTimeout(r, 50));
    const refreshed = refreshDraftEditLock(draftId, userId);
    expect(refreshed.success).toBe(true);

    const current = getDraftEditLock(draftId)!;
    expect(new Date(current.expires_at).getTime()).toBeGreaterThanOrEqual(new Date(first.expires_at).getTime());
  });

  it('libera el lock correctamente', () => {
    const userId = createLocalUser('lock-alice');
    const draftId = createDraft('lock-draft-4');

    acquireDraftEditLock(draftId, userId, 'lock-alice');
    const released = releaseDraftEditLock(draftId, userId);
    expect(released.success).toBe(true);
    expect(getDraftEditLock(draftId)).toBeNull();
  });

  it('no permite liberar el lock de otro usuario', () => {
    const aliceId = createLocalUser('lock-alice');
    const bobId = createLocalUser('lock-bob');
    const draftId = createDraft('lock-draft-5');

    acquireDraftEditLock(draftId, aliceId, 'lock-alice');
    const released = releaseDraftEditLock(draftId, bobId);
    expect(released.success).toBe(false);
    expect(getDraftEditLock(draftId)).toBeDefined();
  });

  it('limpia locks expirados y permite readquirir', () => {
    const userId = createLocalUser('lock-alice');
    const draftId = createDraft('lock-draft-6');

    acquireDraftEditLock(draftId, userId, 'lock-alice');
    // Force the lock to expire one minute ago so cleanup paths are exercised.
    db.prepare("UPDATE draft_edit_locks SET expires_at = datetime('now', '-1 minute') WHERE draft_id = ?").run(draftId);

    const before = getDraftEditLock(draftId);
    expect(before).toBeNull();

    const reacquired = acquireDraftEditLock(draftId, userId, 'lock-alice');
    expect(reacquired.success).toBe(true);
  });

  it('cleanupExpiredDraftLocks devuelve la cantidad eliminada', () => {
    const userId = createLocalUser('lock-alice');
    const draftId = createDraft('lock-draft-7');

    acquireDraftEditLock(draftId, userId, 'lock-alice');
    // Force the lock to expire one minute ago so cleanup removes it.
    db.prepare("UPDATE draft_edit_locks SET expires_at = datetime('now', '-1 minute') WHERE draft_id = ?").run(draftId);

    const removed = cleanupExpiredDraftLocks();
    expect(removed).toBeGreaterThanOrEqual(1);
  });
});

/**
 * Draft lock SSE - Tests for the draft lock Server-Sent Events endpoint.
 *
 * Verifies that the /admin/api/drafts/lock-stream endpoint emits lock-acquired
 * and lock-released events and rejects unauthenticated requests.
 */
describe('Draft lock SSE', () => {
  it('stream recibe eventos al adquirir y liberar un lock', async () => {
    const aliceId = createLocalUser('lock-alice');
    const draftId = createDraft('lock-draft-sse');

    const res = await app.fetch(authRequest('GET', '/admin/api/drafts/lock-stream'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const events: any[] = [];

    const collectPromise = (async () => {
      while (events.length < 2) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value);
        // Parse SSE data lines and decode the JSON payload of each event.
        for (const line of text.split('\n')) {
          const trimmed = line.trim();
          if (trimmed.startsWith('data: ')) {
            events.push(JSON.parse(trimmed.slice(6)));
          }
        }
      }
    })();

    await new Promise(r => setTimeout(r, 50));
    acquireDraftEditLock(draftId, aliceId, 'lock-alice');
    await new Promise(r => setTimeout(r, 50));
    releaseDraftEditLock(draftId, aliceId);

    const timeout = new Promise((_resolve, reject) => setTimeout(() => reject(new Error('SSE timeout')), 2000));
    await Promise.race([collectPromise, timeout]);

    expect(events.some(e => e.type === 'lock-acquired' && e.draftId === draftId && e.username === 'lock-alice')).toBe(true);
    expect(events.some(e => e.type === 'lock-released' && e.draftId === draftId)).toBe(true);

    await reader.cancel();
  });

  it('rechaza stream sin autenticación', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/api/drafts/lock-stream'));
    expect(res.status).toBe(302);
  });
});

/**
 * Draft lock list indicator - Tests for the review list lock UI hint.
 *
 * Verifies that the review page renders a lock badge when a draft is locked.
 */
describe('Draft lock list indicator', () => {
  it('reviewListPage muestra indicador de lock', async () => {
    const aliceId = createLocalUser('lock-alice');
    const draftId = createDraft('lock-draft-list');

    acquireDraftEditLock(draftId, aliceId, 'lock-alice');

    const res = await app.fetch(authRequest('GET', '/admin/review'));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('🔒 Editando por @lock-alice');
  });
});
