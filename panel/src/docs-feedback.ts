/**
 * docs-feedback.ts - Public docs page feedback (👍/👎) storage + rate limit.
 *
 * Persists votes to docs/feedback.json (one JSON array, append-only, capped)
 * with an atomic temp+rename write, and applies a light in-memory
 * sliding-window rate limit per client IP. Used by POST /docs/feedback.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { logger } from './logger';

/* Max stored votes; older entries are dropped once the cap is reached. */
export const FEEDBACK_MAX_ENTRIES = 2000;
/* In-memory rate limit: max votes per IP within the sliding window. */
export const FEEDBACK_RATE_LIMIT = 10;
export const FEEDBACK_RATE_WINDOW_MS = 60_000;

/**
 * feedbackFilePath - Resolve the feedback JSON location. Tests override it
 * via DOCS_FEEDBACK_FILE so no real docs/feedback.json is touched.
 */
function feedbackFilePath(): string {
  if (process.env.DOCS_FEEDBACK_FILE) return resolve(process.env.DOCS_FEEDBACK_FILE);
  return resolve(process.cwd(), 'docs', 'feedback.json');
}

/* Sliding-window timestamps per client IP (lightweight, process-local). */
const votesByIp = new Map<string, number[]>();

/**
 * checkFeedbackRateLimit - Allow the vote when the IP has fewer than
 * FEEDBACK_RATE_LIMIT votes inside the current window.
 */
export function checkFeedbackRateLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (votesByIp.get(ip) || []).filter((t) => now - t < FEEDBACK_RATE_WINDOW_MS);
  if (recent.length >= FEEDBACK_RATE_LIMIT) {
    votesByIp.set(ip, recent);
    return false;
  }
  recent.push(now);
  votesByIp.set(ip, recent);
  /* Opportunistic sweep so the map does not grow unbounded. */
  if (votesByIp.size > 5000) {
    for (const [key, ts] of votesByIp) {
      if (ts.length === 0 || now - ts[ts.length - 1] > FEEDBACK_RATE_WINDOW_MS) votesByIp.delete(key);
    }
  }
  return true;
}

export type FeedbackResult = { ok: true } | { ok: false; status: 429 | 500; error: string };

/**
 * recordPageFeedback - Append one page vote to the feedback JSON file.
 * Atomic write (temp + rename); best-effort like the chat feedback store.
 * @param page - Docs page path (e.g. guides/TROUBLESHOOTING.md).
 * @param vote - 'up' | 'down'.
 * @param ip - Client IP for rate limiting (not persisted).
 */
export function recordPageFeedback(page: string, vote: 'up' | 'down', ip: string): FeedbackResult {
  if (!checkFeedbackRateLimit(ip)) {
    return { ok: false, status: 429, error: 'Demasiados votos. Intentá de nuevo en un minuto.' };
  }
  try {
    const path = feedbackFilePath();
    let entries: unknown[] = [];
    if (existsSync(path)) {
      try {
        const parsed = JSON.parse(readFileSync(path, 'utf-8'));
        if (Array.isArray(parsed)) entries = parsed;
      } catch {
        entries = [];
      }
    }
    entries.push({ page, vote, at: new Date().toISOString() });
    if (entries.length > FEEDBACK_MAX_ENTRIES) {
      entries = entries.slice(entries.length - FEEDBACK_MAX_ENTRIES);
    }
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(entries, null, 2), 'utf-8');
    renameSync(tmp, path);
    return { ok: true };
  } catch (err: any) {
    logger.warn(`[docs-feedback] No se pudo guardar el voto: ${err?.message || String(err)}`);
    return { ok: false, status: 500, error: 'No pudimos registrar tu voto.' };
  }
}

/**
 * feedbackPath - Exposed for tests/diagnostics.
 */
export function feedbackPath(): string {
  return feedbackFilePath();
}

/**
 * resetFeedbackRateLimit - Clear the in-memory limiter (tests).
 */
export function resetFeedbackRateLimit(): void {
  votesByIp.clear();
}
