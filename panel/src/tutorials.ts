/**
 * tutorials.ts - Video tutorial repository and progress tracking.
 *
 * Provides DB helpers and business logic for the Reteia video-tutorial system:
 * CRUD for video tutorials, per-user progress tracking, and completion helpers.
 */

import { db } from './db';

/**
 * A persisted video tutorial record.
 */
export interface VideoTutorial {
  id: number;
  title: string;
  description: string | null;
  duration_seconds: number;
  video_url: string;
  thumbnail_url: string | null;
  category: string;
  sort_order: number;
  is_active: number;
  created_at: string;
}

/**
 * Payload used to create or update a video tutorial.
 */
export interface TutorialInput {
  title: string;
  description?: string | null;
  duration_seconds?: number;
  video_url: string;
  thumbnail_url?: string | null;
  category?: string;
  sort_order?: number;
  is_active?: boolean | number;
}

/**
 * A single user's progress row for a tutorial.
 */
export interface TutorialProgress {
  user_id: number;
  tutorial_id: number;
  progress_pct: number;
  completed_at: string | null;
  updated_at: string;
}

/**
 * Normalized user progress returned by getUserProgress.
 */
export interface UserProgress {
  tutorialId: number;
  progressPct: number;
  completedAt: string | null;
  updatedAt: string;
}

/**
 * Options supported by listTutorials.
 */
export interface ListTutorialsOptions {
  category?: string;
  activeOnly?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}

function normalizeIsActive(value?: boolean | number): number {
  if (value === true) return 1;
  if (value === false) return 0;
  if (typeof value === 'number') return value ? 1 : 0;
  return 1;
}

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function toVideoTutorial(row: unknown): VideoTutorial {
  return row as VideoTutorial;
}

function toProgress(row: unknown): TutorialProgress {
  return row as TutorialProgress;
}

/**
 * Create a new video tutorial.
 */
export function createTutorial(input: TutorialInput): VideoTutorial {
  const result = db.prepare(`
    INSERT INTO video_tutorials (
      title, description, duration_seconds, video_url, thumbnail_url,
      category, sort_order, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.title,
    input.description ?? null,
    input.duration_seconds ?? 0,
    input.video_url,
    input.thumbnail_url ?? null,
    input.category ?? 'general',
    input.sort_order ?? 0,
    normalizeIsActive(input.is_active)
  );
  const created = getTutorial(Number(result.lastInsertRowid));
  if (!created) throw new Error('No se pudo crear el tutorial.');
  return created;
}

/**
 * Fetch a single video tutorial by id.
 */
export function getTutorial(id: number): VideoTutorial | undefined {
  const row = db.prepare('SELECT * FROM video_tutorials WHERE id = ?').get(id);
  return row ? toVideoTutorial(row) : undefined;
}

/**
 * List video tutorials with optional filters and pagination.
 */
export function listTutorials(options: ListTutorialsOptions = {}): { tutorials: VideoTutorial[]; total: number } {
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (options.activeOnly === true) {
    conditions.push('is_active = 1');
  }

  if (options.category) {
    conditions.push('category = ?');
    params.push(options.category);
  }

  if (options.search) {
    conditions.push('(title LIKE ? OR description LIKE ? OR category LIKE ?)');
    const like = `%${options.search}%`;
    params.push(like, like, like);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM video_tutorials ${where}`).get(...params) as { c: number }).c;

  let sql = `SELECT * FROM video_tutorials ${where} ORDER BY sort_order ASC, id ASC`;
  const limitParams: (string | number)[] = [];
  if (typeof options.limit === 'number') {
    sql += ' LIMIT ?';
    limitParams.push(options.limit);
    if (typeof options.offset === 'number') {
      sql += ' OFFSET ?';
      limitParams.push(options.offset);
    }
  }

  const tutorials = (db.prepare(sql).all(...params, ...limitParams) as unknown[]).map(toVideoTutorial);
  return { tutorials, total };
}

/**
 * Update an existing video tutorial. Undefined fields keep their current value.
 */
export function updateTutorial(id: number, input: Partial<TutorialInput>): VideoTutorial | undefined {
  const existing = getTutorial(id);
  if (!existing) return undefined;

  db.prepare(`
    UPDATE video_tutorials SET
      title = COALESCE(?, title),
      description = COALESCE(?, description),
      duration_seconds = COALESCE(?, duration_seconds),
      video_url = COALESCE(?, video_url),
      thumbnail_url = COALESCE(?, thumbnail_url),
      category = COALESCE(?, category),
      sort_order = COALESCE(?, sort_order),
      is_active = COALESCE(?, is_active)
    WHERE id = ?
  `).run(
    input.title ?? null,
    input.description !== undefined ? input.description : null,
    input.duration_seconds ?? null,
    input.video_url ?? null,
    input.thumbnail_url !== undefined ? input.thumbnail_url : null,
    input.category ?? null,
    input.sort_order ?? null,
    input.is_active !== undefined ? normalizeIsActive(input.is_active) : null,
    id
  );

  return getTutorial(id);
}

/**
 * Delete a video tutorial and its associated progress rows.
 */
export function deleteTutorial(id: number): boolean {
  const existing = getTutorial(id);
  if (!existing) return false;
  db.prepare('DELETE FROM video_tutorials WHERE id = ?').run(id);
  return true;
}

/**
 * Record or update a user's watch progress for a tutorial.
 */
export function trackProgress(userId: number, tutorialId: number, progressPct: number): void {
  const pct = clampProgress(progressPct);
  const existing = db.prepare('SELECT progress_pct FROM tutorial_progress WHERE user_id = ? AND tutorial_id = ?').get(userId, tutorialId) as
    | { progress_pct: number }
    | undefined;

  if (existing && pct < existing.progress_pct) {
    // Never roll back progress automatically.
    return;
  }

  db.prepare(`
    INSERT INTO tutorial_progress (user_id, tutorial_id, progress_pct, completed_at, updated_at)
    VALUES (?, ?, ?, CASE WHEN ? >= 100 THEN CURRENT_TIMESTAMP ELSE NULL END, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id, tutorial_id) DO UPDATE SET
      progress_pct = excluded.progress_pct,
      completed_at = COALESCE(excluded.completed_at, tutorial_progress.completed_at),
      updated_at = CURRENT_TIMESTAMP
  `).run(userId, tutorialId, pct, pct);
}

/**
 * Mark a tutorial as fully completed for a user.
 */
export function markCompleted(userId: number, tutorialId: number): void {
  trackProgress(userId, tutorialId, 100);
}

/**
 * Return the progress map for every tutorial a user has started.
 */
export function getUserProgress(userId: number): UserProgress[] {
  const rows = (db.prepare('SELECT * FROM tutorial_progress WHERE user_id = ? ORDER BY updated_at DESC').all(userId) as unknown[])
    .map(toProgress);
  return rows.map((r) => ({
    tutorialId: r.tutorial_id,
    progressPct: r.progress_pct,
    completedAt: r.completed_at,
    updatedAt: r.updated_at,
  }));
}

/**
 * Build a lookup map from tutorial id to progress percentage for a user.
 */
export function getUserProgressMap(userId: number): Map<number, number> {
  const map = new Map<number, number>();
  for (const p of getUserProgress(userId)) {
    map.set(p.tutorialId, p.progressPct);
  }
  return map;
}

/**
 * Format seconds as mm:ss for display.
 */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
