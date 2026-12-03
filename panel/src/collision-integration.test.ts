/**
 * collision-integration.test.ts - Integration tests for the collision lock system.
 *
 * This file exercises the REST and SSE endpoints that manage optimistic
 * locking on shared resources (e.g., drafts) in the Reteia panel. It verifies
 * lock acquisition, conflict detection, heartbeat renewal, release, and
 * real-time event streaming across concurrent editor sessions.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db, isLocked, createCampaign } from './db';
import { getRoleByName, setUserRoles } from './rbac';
import { createUser, createSession, generateTOTPSecret } from './auth';

/** Lazily imported test application instance. */
let app: any;
/** Administrator fixture used across collision lock scenarios. */
let adminUser: Awaited<ReturnType<typeof createUser>>;
/** Session cookie/token issued to adminUser before each test. */
let sessionToken: string;
/** CSRF token issued to adminUser before each test. */
let csrfToken: string;

/**
 * beforeAll - Bootstrap the test application and environment.
 *
 * Binds to an ephemeral port, switches NODE_ENV to test, and ensures the
 * session secret and encryption key are present before importing the app.
 */
beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  // Fallback to a deterministic test secret if none is configured.
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  // Fallback to a deterministic test key if none is configured or it is too short.
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;
});

/**
 * cleanupTestData - Remove collision-related rows created during tests.
 *
 * Wipes collision_locks and any drafts/users prefixed with the test
 * identifier to keep the database fixture clean between runs.
 */
function cleanupTestData() {
  db.exec('DELETE FROM collision_locks');
  db.exec("DELETE FROM drafts WHERE title LIKE 'collision-int-%'");
  db.exec("DELETE FROM campaigns WHERE name LIKE 'collision-int-%'");
  db.exec("DELETE FROM users WHERE username LIKE 'collision-int-%'");
}

/**
 * beforeEach - Reset fixtures and authenticate as the admin user.
 *
 * Cleans leftover test rows, creates a fresh admin account, configures
 * TOTP, and establishes a valid session with CSRF tokens.
 */
beforeEach(async () => {
  cleanupTestData();
  adminUser = await createUser('collision-int-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('collision-int-admin');
  // Persist the TOTP secret so session creation can validate it.
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

/**
 * afterAll - Tear down collision-related test data.
 *
 * Performs a final cleanup of rows created by the collision integration
 * suite after all tests have finished.
 */
afterAll(() => {
  cleanupTestData();
});

/**
 * authRequest - Build an authenticated Request for the test app.
 *
 * @param method - HTTP method for the request.
 * @param path - URL path appended to http://localhost.
 * @param body - Optional JSON-serializable request body.
 * @param tokenOverrides - Optional session and CSRF token overrides.
 * @returns A Request initialized with JSON, cookie, and CSRF headers.
 */
function authRequest(method: string, path: string, body?: unknown, tokenOverrides?: { session?: string; csrf?: string }) {
  const token = tokenOverrides?.csrf ?? csrfToken;
  const session = tokenOverrides?.session ?? sessionToken;
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Cookie: `session=${session}; csrf_token=${token}`,
      'x-csrf-token': token,
      Accept: 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

/**
 * htmlAuthRequest - Build an authenticated HTML Request for the test app.
 *
 * @param method - HTTP method for the request.
 * @param path - URL path appended to http://localhost.
 * @param tokenOverrides - Optional session and CSRF token overrides.
 * @returns A Request initialized with cookie and CSRF headers for HTML pages.
 */
function htmlAuthRequest(method: string, path: string, tokenOverrides?: { session?: string; csrf?: string }) {
  const token = tokenOverrides?.csrf ?? csrfToken;
  const session = tokenOverrides?.session ?? sessionToken;
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${session}; csrf_token=${token}`,
      'x-csrf-token': token,
      Accept: 'text/html',
    },
  });
}

/**
 * createLocalUser - Insert a minimal editor user directly into the database.
 *
 * @param username - Unique username for the new user.
 * @returns The numeric id of the inserted user.
 */
function createLocalUser(username: string, role = 'editor') {
  const userId = Number(
    db
      .prepare("INSERT INTO users (username, password_hash, totp_secret, role, tenant_id) VALUES (?, ?, ?, ?, 'default')")
      .run(username, 'hash', 'secret', role).lastInsertRowid
  );
  const roleRecord = getRoleByName(role);
  if (roleRecord) {
    setUserRoles(userId, [roleRecord.id]);
  }
  return userId;
}

/**
 * createDraft - Insert a pending draft directly into the database.
 *
 * @param title - Title for the new draft, typically prefixed for test cleanup.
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
 * createSessionFor - Create an authenticated session for an existing user.
 *
 * @param userId - Database id of the user.
 * @param username - Username used to generate the TOTP secret.
 * @returns The session object containing session and CSRF tokens.
 */
async function createSessionFor(userId: number, username: string) {
  // Minimal user shape required by createSession; role matches inserted editor users.
  const user = { id: userId, username, role: 'editor' } as any;
  const secret = generateTOTPSecret(username);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, userId);
  return createSession(user);
}

/**
 * Collision lock REST endpoints - Validate the lock/unlock HTTP API.
 *
 * Covers successful acquisition, 409 conflict reporting, heartbeat
 * expiration refresh, and explicit lock release.
 */
describe('Collision lock REST endpoints', () => {
  it('acquires a collision lock successfully', async () => {
    const draftId = createDraft('collision-int-draft-1');
    const res = await app.fetch(authRequest('POST', '/admin/api/collision/lock', { resourceType: 'draft', resourceId: String(draftId) }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.lock.resource_type).toBe('draft');
    expect(body.lock.resource_id).toBe(String(draftId));
  });

  it('returns 409 with owner username when another user holds the lock', async () => {
    const aliceId = createLocalUser('collision-int-alice');
    const bobId = createLocalUser('collision-int-bob');
    const draftId = createDraft('collision-int-draft-2');

    const aliceSession = await createSessionFor(aliceId, 'collision-int-alice');
    const bobSession = await createSessionFor(bobId, 'collision-int-bob');

    const first = await app.fetch(
      authRequest('POST', '/admin/api/collision/lock', { resourceType: 'draft', resourceId: String(draftId) }, { session: aliceSession.session, csrf: aliceSession.csrf })
    );
    expect(first.status).toBe(200);

    const conflict = await app.fetch(
      authRequest('POST', '/admin/api/collision/lock', { resourceType: 'draft', resourceId: String(draftId) }, { session: bobSession.session, csrf: bobSession.csrf })
    );
    expect(conflict.status).toBe(409);
    const body = await conflict.json();
    expect(body.success).toBe(false);
    expect(body.error).toContain('collision-int-alice');
  });

  it('heartbeat refreshes the lock expiration', async () => {
    const draftId = createDraft('collision-int-draft-3');
    const res = await app.fetch(authRequest('POST', '/admin/api/collision/lock', { resourceType: 'draft', resourceId: String(draftId) }));
    expect(res.status).toBe(200);

    const before = isLocked('draft', String(draftId))!;
    // Short delay so the heartbeat produces a measurably later expiration.
    await new Promise(r => setTimeout(r, 50));

    const heartbeat = await app.fetch(authRequest('POST', '/admin/api/collision/heartbeat', { resourceType: 'draft', resourceId: String(draftId) }));
    expect(heartbeat.status).toBe(200);
    const heartbeatBody = await heartbeat.json();
    expect(heartbeatBody.success).toBe(true);

    const after = isLocked('draft', String(draftId))!;
    expect(new Date(after.expires_at).getTime()).toBeGreaterThan(new Date(before.expires_at).getTime());
  });

  it('releases a collision lock on unlock', async () => {
    const draftId = createDraft('collision-int-draft-4');
    const lock = await app.fetch(authRequest('POST', '/admin/api/collision/lock', { resourceType: 'draft', resourceId: String(draftId) }));
    expect(lock.status).toBe(200);

    const unlock = await app.fetch(authRequest('POST', '/admin/api/collision/unlock', { resourceType: 'draft', resourceId: String(draftId) }));
    expect(unlock.status).toBe(200);
    const body = await unlock.json();
    expect(body.success).toBe(true);
    expect(isLocked('draft', String(draftId))).toBeUndefined();
  });
});

/**
 * Collision lock SSE stream - Validate server-sent lock events.
 *
 * Opens an event stream for a resource, performs lock/unlock actions,
 * and asserts that the client receives the corresponding events.
 */
describe('Collision lock SSE stream', () => {
  it('streams lock/unlock events for a resource', async () => {
    const aliceId = createLocalUser('collision-int-alice-sse');
    const draftId = createDraft('collision-int-draft-sse');
    const aliceSession = await createSessionFor(aliceId, 'collision-int-alice-sse');

    const streamRes = await app.fetch(
      authRequest('GET', `/admin/api/collision/stream?resource_type=draft&resource_id=${draftId}`, undefined, { session: aliceSession.session, csrf: aliceSession.csrf })
    );
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('text/event-stream');

    // Non-null body is safe because the endpoint returns a streaming response.
    const reader = streamRes.body!.getReader();
    const decoder = new TextDecoder();
    const events: any[] = [];

    let collecting = true;
    const collectPromise = (async () => {
      while (collecting) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value);
        for (const line of text.split('\n')) {
          const trimmed = line.trim();
          if (trimmed.startsWith('data: ')) {
            events.push(JSON.parse(trimmed.slice(6)));
          }
        }
      }
    })();

    // Allow the SSE reader to start before emitting lock events.
    await new Promise(r => setTimeout(r, 50));
    const lock = await app.fetch(
      authRequest('POST', '/admin/api/collision/lock', { resourceType: 'draft', resourceId: String(draftId) }, { session: aliceSession.session, csrf: aliceSession.csrf })
    );
    expect(lock.status).toBe(200);

    // Wait for the lock event to propagate through the stream.
    await new Promise(r => setTimeout(r, 50));
    const unlock = await app.fetch(
      authRequest('POST', '/admin/api/collision/unlock', { resourceType: 'draft', resourceId: String(draftId) }, { session: aliceSession.session, csrf: aliceSession.csrf })
    );
    expect(unlock.status).toBe(200);

    // Give the unlock event enough time to arrive before closing the reader.
    await new Promise(r => setTimeout(r, 400));
    collecting = false;
    await reader.cancel();

    expect(events.some(e => e.type === 'lock-acquired' && e.resourceType === 'draft' && String(e.resourceId) === String(draftId) && e.username === 'collision-int-alice-sse')).toBe(true);
    expect(events.some(e => e.type === 'lock-released' && e.resourceType === 'draft' && String(e.resourceId) === String(draftId))).toBe(true);

    await reader.cancel();
  });
});

/**
 * Collision active locks endpoint - Validate listing active locks.
 *
 * Exercises GET /admin/api/collision/active with optional resourceTypes filter.
 */
describe('Collision active locks endpoint', () => {
  it('lists active collision locks', async () => {
    const draftId = createDraft('collision-int-draft-active');
    const res = await app.fetch(authRequest('POST', '/admin/api/collision/lock', { resourceType: 'draft', resourceId: String(draftId) }));
    expect(res.status).toBe(200);

    const all = await app.fetch(authRequest('GET', '/admin/api/collision/active'));
    expect(all.status).toBe(200);
    const allBody = await all.json();
    expect(allBody.locks.some((l: any) => l.resource_type === 'draft' && String(l.resource_id) === String(draftId))).toBe(true);

    const filtered = await app.fetch(authRequest('GET', '/admin/api/collision/active?resourceTypes=draft'));
    expect(filtered.status).toBe(200);
    const filteredBody = await filtered.json();
    expect(filteredBody.locks.some((l: any) => l.resource_type === 'draft' && String(l.resource_id) === String(draftId))).toBe(true);

    const other = await app.fetch(authRequest('GET', '/admin/api/collision/active?resourceTypes=campaign'));
    expect(other.status).toBe(200);
    const otherBody = await other.json();
    expect(otherBody.locks.some((l: any) => l.resource_type === 'draft' && String(l.resource_id) === String(draftId))).toBe(false);
  });
});

/**
 * Campaign detail collision integration - Validate UI-level lock banner.
 *
 * Alice opens a campaign detail page, acquiring the lock. Bob then opens the
 * same page and should see the read-only banner and disabled guarded controls.
 */
describe('Campaign detail collision integration', () => {
  it('shows lock banner to a second user viewing the campaign', async () => {
    const campaign = createCampaign({
      name: 'collision-int-campaign-1',
      description: 'Test campaign',
      desiredPosts: 3,
      status: 'active',
    });

    const bobId = createLocalUser('collision-int-bob-campaign', 'admin');
    const bobSession = await createSessionFor(bobId, 'collision-int-bob-campaign');

    // Alice (default admin) opens the campaign detail page first.
    const aliceRes = await app.fetch(htmlAuthRequest('GET', `/admin/campaigns/${campaign.id}`));
    expect(aliceRes.status).toBe(200);
    const aliceHtml = await aliceRes.text();
    expect(aliceHtml).toContain('<div id="collision-lock-banner-container"></div>');
    expect(aliceHtml).toContain('/admin/api/collision/lock');

    // Bob opens the same campaign detail page afterwards.
    const bobRes = await app.fetch(htmlAuthRequest('GET', `/admin/campaigns/${campaign.id}`, { session: bobSession.session, csrf: bobSession.csrf }));
    expect(bobRes.status).toBe(200);
    const bobHtml = await bobRes.text();
    expect(bobHtml).toContain('<div id="collision-lock-banner-container"><div class="alert error" id="collision-lock-banner">');
    expect(bobHtml).toContain('/admin/api/collision/lock');
    expect(bobHtml).toContain('collision-int-admin');
    expect(bobHtml).toContain('lock-guarded');
  });
});
