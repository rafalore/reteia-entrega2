/**
 * coediting.test.ts - Integration tests for real-time draft co-editing.
 *
 * These tests exercise the DB helpers, REST endpoints, and SSE stream using a
 * real SQLite database (no module mocking). They verify cursor positions,
 * field-level edits, state snapshots, and end-to-end event streaming.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterAll } from 'bun:test';
import { db } from './db';
import {
  updateCursorPosition,
  listCursorPositions,
  saveFieldEdit,
  getLatestFieldEdits,
  getLatestFieldEdit,
} from './coediting';
import { createCoeditingApp } from './coediting-routes';
import { coeditingComposerScript } from './coediting-views';

/**
 * Cleans up rows created by co-editing tests.
 */
function cleanupTestData() {
  db.exec('DELETE FROM draft_cursor_positions');
  db.exec('DELETE FROM draft_field_edits');
  db.exec('DELETE FROM collision_locks');
  db.exec("DELETE FROM drafts WHERE title LIKE 'coediting-test-%'");
  db.exec("DELETE FROM users WHERE username LIKE 'coediting-test-%'");
}

/**
 * Creates a minimal test user directly in the database.
 *
 * @param username - Unique username.
 * @returns Numeric user id.
 */
function createUser(username: string): number {
  return Number(
    db
      .prepare('INSERT INTO users (username, password_hash, totp_secret, role) VALUES (?, ?, ?, ?)')
      .run(username, 'hash', 'secret', 'editor').lastInsertRowid
  );
}

/**
 * Creates a minimal draft directly in the database.
 *
 * @param title - Draft title.
 * @returns Numeric draft id.
 */
function createDraft(title: string): number {
  return Number(
    db
      .prepare('INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)')
      .run(title, 'Contenido inicial', 'post', 'pending').lastInsertRowid
  );
}

/**
 * Builds an authenticated request for the standalone co-editing app.
 *
 * The test app reads user credentials from headers.
 *
 * @param method - HTTP method.
 * @param path - Request path.
 * @param body - Optional JSON body.
 * @param user - User credentials.
 * @returns Configured Request instance.
 */
function authRequest(
  method: string,
  path: string,
  body?: unknown,
  user?: { id: number; username: string }
): Request {
  const headers: Record<string, string> = {
    'x-test-user-id': String(user?.id ?? ''),
    'x-test-username': user?.username ?? '',
    Accept: 'application/json',
  };
  if (body) {
    headers['Content-Type'] = 'application/json';
  }
  return new Request(`http://localhost${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

/**
 * Collects SSE data events from a streaming response until the predicate
 * returns true or a timeout is reached.
 *
 * @param res - Streaming Response object.
 * @param predicate - Stops collection when this returns true.
 * @param timeoutMs - Maximum wait time.
 * @returns Array of parsed data events.
 */
async function collectSseEvents(
  res: Response,
  predicate: (events: any[]) => boolean,
  timeoutMs = 2000
): Promise<any[]> {
  if (!res.body) return [];
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const events: any[] = [];
  const start = Date.now();

  try {
    while (Date.now() - start < timeoutMs) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value);
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith('data: ')) {
          try {
            events.push(JSON.parse(trimmed.slice(6)));
          } catch {
            // ignore malformed lines
          }
        }
      }
      if (predicate(events)) break;
    }
  } finally {
    await reader.cancel();
  }
  return events;
}

describe('Co-editing DB helpers', () => {
  beforeEach(() => {
    cleanupTestData();
  });

  afterAll(() => {
    cleanupTestData();
  });

  it('stores and lists cursor positions for multiple users', () => {
    const aliceId = createUser('coediting-test-alice');
    const bobId = createUser('coediting-test-bob');
    const draftId = createDraft('coediting-test-draft-cursor');

    updateCursorPosition(draftId, aliceId, 'coediting-test-alice', { start: 10, end: 20, field: 'content' });
    updateCursorPosition(draftId, bobId, 'coediting-test-bob', { start: 5, end: 5, field: 'title' });

    const positions = listCursorPositions(draftId);
    expect(positions).toHaveLength(2);

    const alice = positions.find((p) => p.userId === aliceId);
    expect(alice).toBeDefined();
    expect(alice!.cursorRange).toEqual({ start: 10, end: 20, field: 'content' });

    const bob = positions.find((p) => p.userId === bobId);
    expect(bob).toBeDefined();
    expect(bob!.cursorRange).toEqual({ start: 5, end: 5, field: 'title' });
  });

  it('updates an existing cursor position instead of duplicating it', () => {
    const aliceId = createUser('coediting-test-alice');
    const draftId = createDraft('coediting-test-draft-update');

    updateCursorPosition(draftId, aliceId, 'coediting-test-alice', { start: 1, end: 2 });
    updateCursorPosition(draftId, aliceId, 'coediting-test-alice', { start: 99, end: 100 });

    const positions = listCursorPositions(draftId);
    expect(positions).toHaveLength(1);
    expect(positions[0].cursorRange).toEqual({ start: 99, end: 100, field: undefined });
  });

  it('stores and retrieves field edits', () => {
    const aliceId = createUser('coediting-test-alice');
    const draftId = createDraft('coediting-test-draft-field');

    saveFieldEdit(draftId, aliceId, 'coediting-test-alice', 'content', 'Hola mundo');
    saveFieldEdit(draftId, aliceId, 'coediting-test-alice', 'title', 'Título nuevo');

    const edits = getLatestFieldEdits(draftId);
    expect(edits).toHaveLength(2);

    const contentEdit = getLatestFieldEdit(draftId, 'content');
    expect(contentEdit).toBeDefined();
    expect(contentEdit!.value).toBe('Hola mundo');
    expect(contentEdit!.fieldName).toBe('content');
  });

  it('keeps the latest value when saving the same field twice', () => {
    const aliceId = createUser('coediting-test-alice');
    const draftId = createDraft('coediting-test-draft-same-field');

    saveFieldEdit(draftId, aliceId, 'coediting-test-alice', 'content', 'Primera versión');
    saveFieldEdit(draftId, aliceId, 'coediting-test-alice', 'content', 'Segunda versión');

    const edits = getLatestFieldEdits(draftId);
    expect(edits).toHaveLength(1);
    expect(edits[0].value).toBe('Segunda versión');
  });
});

describe('Co-editing REST endpoints', () => {
  const app = createCoeditingApp();

  beforeEach(() => {
    cleanupTestData();
  });

  afterAll(() => {
    cleanupTestData();
  });

  it('POST /admin/api/coediting/cursor stores a cursor position', async () => {
    const aliceId = createUser('coediting-test-alice');
    const draftId = createDraft('coediting-test-rest-cursor');

    const res = await app.fetch(
      authRequest(
        'POST',
        '/admin/api/coediting/cursor',
        { draft_id: draftId, cursor_range: { start: 7, end: 12, field: 'content' } },
        { id: aliceId, username: 'coediting-test-alice' }
      )
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.cursor.cursorRange).toEqual({ start: 7, end: 12, field: 'content' });
  });

  it('POST /admin/api/coediting/field stores a field edit', async () => {
    const aliceId = createUser('coediting-test-alice');
    const draftId = createDraft('coediting-test-rest-field');

    const res = await app.fetch(
      authRequest(
        'POST',
        '/admin/api/coediting/field',
        { draft_id: draftId, field_name: 'content', value: 'Valor compartido' },
        { id: aliceId, username: 'coediting-test-alice' }
      )
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.edit.fieldName).toBe('content');
    expect(body.edit.value).toBe('Valor compartido');
  });

  it('GET /admin/api/coediting/state returns cursors, edits, and lock', async () => {
    const aliceId = createUser('coediting-test-alice');
    const draftId = createDraft('coediting-test-rest-state');

    await app.fetch(
      authRequest(
        'POST',
        '/admin/api/coediting/cursor',
        { draft_id: draftId, cursor_range: { start: 1, end: 2 } },
        { id: aliceId, username: 'coediting-test-alice' }
      )
    );
    await app.fetch(
      authRequest(
        'POST',
        '/admin/api/coediting/field',
        { draft_id: draftId, field_name: 'title', value: 'Nuevo título' },
        { id: aliceId, username: 'coediting-test-alice' }
      )
    );

    const res = await app.fetch(
      authRequest('GET', `/admin/api/coediting/state?draft_id=${draftId}`, undefined, {
        id: aliceId,
        username: 'coediting-test-alice',
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.state.draftId).toBe(draftId);
    expect(body.state.cursors).toHaveLength(1);
    expect(body.state.fieldEdits).toHaveLength(1);
    expect(body.state.lock).toBeNull();
  });

  it('returns 400 when draft_id is missing or invalid', async () => {
    const aliceId = createUser('coediting-test-alice');

    const missing = await app.fetch(
      authRequest('POST', '/admin/api/coediting/cursor', {}, { id: aliceId, username: 'coediting-test-alice' })
    );
    expect(missing.status).toBe(400);

    const invalid = await app.fetch(
      authRequest(
        'GET',
        '/admin/api/coediting/state?draft_id=abc',
        undefined,
        { id: aliceId, username: 'coediting-test-alice' }
      )
    );
    expect(invalid.status).toBe(400);
  });
});

describe('Co-editing SSE stream', () => {
  const app = createCoeditingApp();

  beforeEach(() => {
    cleanupTestData();
  });

  afterAll(() => {
    cleanupTestData();
  });

  it('streams cursor-moved events end-to-end', async () => {
    const aliceId = createUser('coediting-test-alice');
    const draftId = createDraft('coediting-test-sse-cursor');

    const streamRes = await app.fetch(
      authRequest('GET', `/admin/api/coediting/stream?draft_id=${draftId}`, undefined, {
        id: aliceId,
        username: 'coediting-test-alice',
      })
    );
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('text/event-stream');

    const eventsPromise = collectSseEvents(streamRes, (events) =>
      events.some((e) => e.type === 'cursor-moved')
    );

    // Give the SSE reader time to start.
    await new Promise((r) => setTimeout(r, 50));

    const post = await app.fetch(
      authRequest(
        'POST',
        '/admin/api/coediting/cursor',
        { draft_id: draftId, cursor_range: { start: 3, end: 8, field: 'content' } },
        { id: aliceId, username: 'coediting-test-alice' }
      )
    );
    expect(post.status).toBe(200);

    const events = await eventsPromise;
    expect(events.some((e) => e.type === 'connected' && e.draftId === draftId)).toBe(true);
    expect(events.some((e) => e.type === 'cursor-moved' && e.username === 'coediting-test-alice')).toBe(true);
  });

  it('streams field-edited events end-to-end', async () => {
    const aliceId = createUser('coediting-test-alice');
    const draftId = createDraft('coediting-test-sse-field');

    const streamRes = await app.fetch(
      authRequest('GET', `/admin/api/coediting/stream?draft_id=${draftId}`, undefined, {
        id: aliceId,
        username: 'coediting-test-alice',
      })
    );
    expect(streamRes.status).toBe(200);

    const eventsPromise = collectSseEvents(streamRes, (events) =>
      events.some((e) => e.type === 'field-edited')
    );

    await new Promise((r) => setTimeout(r, 50));

    const post = await app.fetch(
      authRequest(
        'POST',
        '/admin/api/coediting/field',
        { draft_id: draftId, field_name: 'content', value: 'Editado por SSE' },
        { id: aliceId, username: 'coediting-test-alice' }
      )
    );
    expect(post.status).toBe(200);

    const events = await eventsPromise;
    const fieldEvent = events.find((e) => e.type === 'field-edited');
    expect(fieldEvent).toBeDefined();
    expect(fieldEvent.fieldName).toBe('content');
    expect(fieldEvent.value).toBe('Editado por SSE');
  });

  it('reuses the collision channel to forward lock-acquired events', async () => {
    const aliceId = createUser('coediting-test-alice');
    const draftId = createDraft('coediting-test-sse-lock');

    // Import the main app helpers from db to acquire a collision lock.
    const { acquireLock } = await import('./db');

    const streamRes = await app.fetch(
      authRequest('GET', `/admin/api/coediting/stream?draft_id=${draftId}`, undefined, {
        id: aliceId,
        username: 'coediting-test-alice',
      })
    );

    const eventsPromise = collectSseEvents(streamRes, (events) =>
      events.some((e) => e.type === 'lock-acquired')
    );

    await new Promise((r) => setTimeout(r, 50));
    acquireLock('draft', String(draftId), aliceId, 'test-session', 60);

    const events = await eventsPromise;
    expect(events.some((e) => e.type === 'lock-acquired' && String(e.resourceId) === String(draftId))).toBe(true);
  });
});

describe('coeditingComposerScript escaping (kimi review)', () => {
  it('cannot break out of the inline <script> via username or field selector', () => {
    const evil = '</script><script>alert(1)</script>';
    const out = coeditingComposerScript(1, { id: 1, username: evil }, [{ name: 'x', selector: evil }]);
    expect(out.match(/<\/script>/gi)?.length).toBe(1);
    expect(out).toContain('\\u003c/script>');
  });
});
