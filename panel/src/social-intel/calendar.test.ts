/**
 * calendar.test.ts - Unit tests for the social-calendar drag-and-drop helpers.
 *
 * These tests validate the helper functions that back the content calendar:
 * listing scheduled items, moving publications between days, and enforcing the
 * per-day post limit. They exercise the SQLite tables directly without going
 * through the HTTP layer.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';
import { db } from '../db';

/**
 * beforeAll - Ensure required secrets are present for module import.
 *
 * The calendar module and its dependencies may read encryption/session secrets
 * at load time; provide deterministic test values when they are missing.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { getCalendarItems, updatePublicationSchedule, countScheduledPostsForDay, getMaxPostsPerDay } from './calendar';

/**
 * Calendar drag & drop
 *
 * Tests reading calendar items and moving publications while respecting the
 * daily scheduling cap enforced by updatePublicationSchedule().
 */
describe('Calendar drag & drop', () => {
  /**
   * beforeEach - Remove rows created by previous calendar tests.
   *
   * Filters deletions by the cal- title prefixes and the cal username so the
   * suite does not disturb unrelated data.
   */
  beforeEach(() => {
    db.prepare("DELETE FROM publications WHERE draft_id IN (SELECT id FROM drafts WHERE title LIKE 'cal-%' OR title LIKE 'Draft cal%' OR title LIKE 'cal-draft%')").run();
    db.prepare("DELETE FROM drafts WHERE title LIKE 'cal-%' OR title LIKE 'Draft cal%' OR title LIKE 'cal-draft%'").run();
    db.prepare("DELETE FROM users WHERE username = 'cal'").run();
  });

  /**
   * returns calendar items.
   *
   * After inserting a user, draft, and pending publication, getCalendarItems()
   * must expose the scheduled publication with its channel.
   */
  it('devuelve items del calendario', () => {
    const user = db.prepare('INSERT INTO users (username, password_hash, totp_secret, role) VALUES (?, ?, ?, ?)')
      .run('cal', 'hash', 'secret', 'editor');
    const draft = db.prepare('INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)')
      .run('cal-draft', 'Content', 'post', 'approved');
    const now = new Date().toISOString();
    db.prepare('INSERT INTO publications (draft_id, channel, scheduled_at, status) VALUES (?, ?, ?, ?)')
      .run(Number(draft.lastInsertRowid), 'linkedin_personal', now, 'pending');

    const items = getCalendarItems();
    expect(items.length).toBe(1);
    expect(items[0].channel).toBe('linkedin_personal');
  });

  /**
   * updates scheduled_at and validates conflicts.
   *
   * Fills a target day to the daily limit, then attempts to move another
   * publication into that day. The move must fail with a Límite error, while
   * moving to an unconstrained day succeeds.
   */
  it('actualiza scheduled_at y valida conflictos', () => {
    const draft = db.prepare('INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)')
      .run('cal-draft-limit', 'Content', 'post', 'approved');
    const draftId = Number(draft.lastInsertRowid);

    // Insert the maximum number of posts allowed for one day.
    const day = '2026-08-10';
    for (let i = 0; i < getMaxPostsPerDay(); i++) {
      db.prepare('INSERT INTO publications (draft_id, channel, scheduled_at, status) VALUES (?, ?, ?, ?)')
        .run(draftId, 'twitter', `${day}T${String(i).padStart(2, '0')}:00:00Z`, 'pending');
    }

    const pub = db.prepare('INSERT INTO publications (draft_id, channel, scheduled_at, status) VALUES (?, ?, ?, ?)')
      .run(draftId, 'twitter', '2026-08-09T10:00:00Z', 'pending');
    const pubId = Number(pub.lastInsertRowid);

    const ok = updatePublicationSchedule(pubId, `${day}T12:00:00Z`);
    expect(ok.success).toBe(false);
    expect(ok.error).toContain('Límite');

    const ok2 = updatePublicationSchedule(pubId, '2026-08-11T12:00:00Z');
    expect(ok2.success).toBe(true);
  });
});
