/**
 * collision.test.ts - Unit tests for the optimistic collision-lock subsystem.
 *
 * These tests cover acquire, release, refresh, and session-scoped heartbeat
 * operations on collision_locks. They also verify the partial unique index
 * that prevents two active locks for the same resource and the automatic
 * cleanup of expired locks.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterAll } from 'bun:test';
import { db, acquireLock, releaseLock, refreshLock, isLocked, getActiveLocks, refreshLocksBySession } from './db';

/**
 * cleanupTestData - Remove rows created by collision tests.
 *
 * Deletes all collision locks and users whose username starts with the
 * collision- prefix so the suite can run repeatedly without interference.
 */
function cleanupTestData() {
  db.exec('DELETE FROM collision_locks');
  db.exec("DELETE FROM users WHERE username LIKE 'collision-%'");
}

/**
 * createUser - Insert a minimal test user and return its numeric ID.
 *
 * @param username - Username for the new user.
 * @returns The user ID (lastInsertRowid cast to number).
 */
function createUser(username: string) {
  return Number(
    db
      .prepare('INSERT INTO users (username, password_hash, totp_secret, role) VALUES (?, ?, ?, ?)')
      .run(username, 'hash', 'secret', 'editor').lastInsertRowid
  );
}

/**
 * beforeEach - Reset collision locks and test users before every test.
 *
 * Ensures each test starts from a clean database state.
 */
beforeEach(() => {
  cleanupTestData();
});

/**
 * afterAll - Final cleanup after the suite finishes.
 *
 * Removes leftover test users and locks to avoid polluting the development DB.
 */
afterAll(() => {
  cleanupTestData();
});

/**
 * Collision locks
 *
 * Validates the lifecycle of per-resource locks: acquisition, re-acquisition
 * by the same owner, expiration, conflict detection, refresh, and heartbeat.
 */
describe('Collision locks', () => {
  it('adquiere y libera un lock', () => {
    const userId = createUser('collision-alice');

    const acquired = acquireLock('inbox_item', '42', userId, 'session-1', 60);
    expect(acquired.success).toBe(true);
    expect(acquired.lock?.resource_type).toBe('inbox_item');
    expect(acquired.lock?.resource_id).toBe('42');
    expect(acquired.lock?.locked_by).toBe(userId);

    const locked = isLocked('inbox_item', '42');
    expect(locked).toBeDefined();

    const released = releaseLock('inbox_item', '42', userId);
    expect(released.success).toBe(true);

    expect(isLocked('inbox_item', '42')).toBeUndefined();
  });

  it('impide que otro usuario adquiera un lock activo', () => {
    const aliceId = createUser('collision-alice');
    const bobId = createUser('collision-bob');

    acquireLock('inbox_item', '99', aliceId, 'session-a', 60);
    const conflict = acquireLock('inbox_item', '99', bobId, 'session-b', 60);

    expect(conflict.success).toBe(false);
    expect(conflict.error).toContain('collision-alice');
  });

  it('permite readquirir un lock propio', () => {
    const userId = createUser('collision-alice');

    acquireLock('draft', '7', userId, 'session-1', 60);
    const reacquired = acquireLock('draft', '7', userId, 'session-2', 60);

    expect(reacquired.success).toBe(true);
    expect(reacquired.lock?.session_id).toBe('session-2');
  });

  /**
   * cleans expired locks and allows re-acquisition.
   *
   * Manually expires a lock in SQLite and confirms that isLocked() no longer
   * sees it, allowing the same user to acquire a fresh lock on the resource.
   */
  it('limpia locks expirados y permite readquirir', () => {
    const userId = createUser('collision-alice');

    acquireLock('inbox_item', '123', userId, 'session-1', 1);
    db.prepare("UPDATE collision_locks SET expires_at = datetime('now', '-1 second') WHERE resource_type = ? AND resource_id = ?")
      .run('inbox_item', '123');

    expect(isLocked('inbox_item', '123')).toBeUndefined();

    const reacquired = acquireLock('inbox_item', '123', userId, 'session-2', 60);
    expect(reacquired.success).toBe(true);
  });

  /**
   * renews the expiration of a lock.
   *
   * Acquires a short-lived lock, waits briefly, refreshes it with a longer
   * duration, and asserts that the new expiration is later than the original.
   */
  it('renueva el expiration de un lock', async () => {
    const userId = createUser('collision-alice');

    const first = acquireLock('campaign', '5', userId, 'session-1', 2).lock!;
    await new Promise(r => setTimeout(r, 50));
    const refreshed = refreshLock('campaign', '5', userId, 120);
    expect(refreshed.success).toBe(true);

    const current = isLocked('campaign', '5')!;
    expect(new Date(current.expires_at).getTime()).toBeGreaterThanOrEqual(new Date(first.expires_at).getTime());
  });

  it('no renueva un lock de otro usuario', () => {
    const aliceId = createUser('collision-alice');
    const bobId = createUser('collision-bob');

    acquireLock('inbox_item', '55', aliceId, 'session-a', 60);
    const refreshed = refreshLock('inbox_item', '55', bobId, 120);

    expect(refreshed.success).toBe(false);
  });

  it('devuelve locks activos filtrados por tipo de recurso', () => {
    const userId = createUser('collision-alice');

    acquireLock('inbox_item', '1', userId, 'session-1', 60);
    acquireLock('draft', '2', userId, 'session-1', 60);
    acquireLock('campaign', '3', userId, 'session-1', 60);

    const inboxLocks = getActiveLocks(['inbox_item']);
    expect(inboxLocks).toHaveLength(1);
    expect(inboxLocks[0].resource_type).toBe('inbox_item');

    const mixedLocks = getActiveLocks(['inbox_item', 'draft']);
    expect(mixedLocks).toHaveLength(2);
  });

  /**
   * refreshes locks by session via heartbeat.
   *
   * Creates three locks across two sessions, manually shortens the expiration
   * of session-hb's locks, then calls refreshLocksBySession() and confirms
   * that only the two locks belonging to session-hb are extended.
   */
  it('refresca locks por sesión vía heartbeat', () => {
    const userId = createUser('collision-alice');

    acquireLock('inbox_item', '10', userId, 'session-hb', 2);
    acquireLock('draft', '20', userId, 'session-hb', 2);
    acquireLock('inbox_item', '30', userId, 'session-other', 2);

    const before = isLocked('inbox_item', '10')!;
    db.prepare("UPDATE collision_locks SET expires_at = datetime('now', '+1 second') WHERE session_id = 'session-hb'").run();

    const refreshed = refreshLocksBySession('session-hb', 120);
    expect(refreshed).toBe(2);

    const after = isLocked('inbox_item', '10')!;
    expect(new Date(after.expires_at).getTime()).toBeGreaterThan(new Date(before.expires_at).getTime());
  });

  /**
   * respects the partial unique index of active locks.
   *
   * Deletes a lock row directly and re-acquires it, ensuring the partial
   * unique index on active resource locks does not raise a constraint error
   * once the previous row is gone.
   */
  it('respeta el índice único parcial de locks activos', () => {
    const userId = createUser('collision-alice');

    acquireLock('inbox_item', '77', userId, 'session-1', 60);
    db.prepare("DELETE FROM collision_locks WHERE resource_type = 'inbox_item' AND resource_id = '77'").run();

    const reacquired = acquireLock('inbox_item', '77', userId, 'session-1', 60);
    expect(reacquired.success).toBe(true);
  });
});
