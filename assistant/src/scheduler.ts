/**
 * @file scheduler.ts
 * @brief In-process scheduler for scheduled RAG sources (CW-160).
 *
 * @description
 * A `setInterval` tick (default 60s) asks sources.ts for sources whose
 * per-source weekday/hour schedule is due at this moment and runs them
 * sequentially (priority first) through
 * `reindexSourceById()` — which is already serialized via withIndexLock and
 * records last_run_at/last_status/last_error on the source row. In-process
 * (not a system cron) because the whole point is that the interval is
 * configurable per source from the admin UI, and a system cron cannot read
 * the SQLite table.
 *
 * Started once from the real server entry (index.ts), never from buildApp()
 * so tests don't leak timers. `startSourceScheduler()` is idempotent.
 *
 * Related files:
 *   - `sources.ts`: due-source query + incremental reindex + bookkeeping.
 */

import { listDueSources, reindexSourceById } from './sources';

const TICK_MS = 60_000;
let timer: ReturnType<typeof setInterval> | null = null;
let ticking = false;

async function tick(): Promise<void> {
  if (ticking) return; // never overlap ticks
  ticking = true;
  try {
    for (const source of listDueSources()) {
      try {
        await reindexSourceById(source.id);
      } catch {
        // reindexSourceById already recorded last_status='error' + last_error
        // on the row; the scheduler just moves on to the next source.
      }
    }
  } finally {
    ticking = false;
  }
}

/** Start the periodic source reindex. Idempotent; no-op when already running. */
export function startSourceScheduler(intervalMs = TICK_MS): void {
  if (timer) return;
  timer = setInterval(() => void tick(), intervalMs);
}

/** Stop the scheduler (tests). */
export function stopSourceScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
