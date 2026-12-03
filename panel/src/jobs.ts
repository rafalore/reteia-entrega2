/*
 * jobs.ts - Persistent SQLite job queue (slice S8b of the cloud multi-tenant
 * roadmap: docs/project/BRAINSTORM-cloud-multitenant-mcp.md §2.5).
 *
 * BullMQ-equivalent without Redis: jobs live in the `jobs` table (see
 * scripts/migrate.ts) and one or more standalone workers (scripts/worker.ts)
 * claim and execute them independently of the web server. Multi-tenant:
 * every job carries an explicit tenant_id and observability queries filter
 * by it.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: job-handlers.ts,
 * scripts/worker.ts, scripts/migrate.ts.
 * License: see the LICENSE file at the project root.
 */
import { randomUUID } from 'crypto';
import type { Database, SQLQueryBindings } from 'bun:sqlite';
import { logger } from './logger';

/**
 * @summary Lifecycle states of a job row.
 */
export type JobStatus = 'pending' | 'running' | 'done' | 'failed' | 'dead';

/**
 * @summary A job row as stored in the `jobs` table (payload stays a JSON string).
 */
export interface Job {
  id: string;
  tenant_id: string;
  type: string;
  payload: string | null;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  run_at: number;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
  last_error: string | null;
}

/**
 * @summary Options accepted by {@link enqueueJob}.
 */
export interface EnqueueJobOptions {
  tenantId: string;
  type: string;
  payload?: unknown;
  /** Epoch ms; defaults to now (immediate eligibility). */
  runAt?: number;
  /** Max attempts before the job goes dead; defaults to 3. */
  maxAttempts?: number;
  /** Injectable clock for tests; defaults to Date.now(). */
  now?: number;
}

/**
 * @summary Options accepted by {@link failJob}.
 */
export interface FailJobOptions {
  /** Fixed retry delay; defaults to exponential backoff with jitter. */
  retryDelayMs?: number;
  /** Injectable clock; defaults to Date.now(). */
  now?: number;
}

/**
 * @summary Options accepted by {@link listJobs}.
 */
export interface ListJobsOptions {
  tenantId?: string;
  status?: JobStatus;
  limit?: number;
}

/**
 * @summary Execution context handed to every job handler.
 */
export interface JobHandlerContext {
  tenantId: string;
  jobId: string;
  db: Database;
}

export type JobHandler = (payload: unknown, ctx: JobHandlerContext) => Promise<void>;
export type JobHandlers = Record<string, JobHandler>;

/**
 * @summary Options accepted by {@link runWorker}.
 */
export interface WorkerOptions {
  /** Idle sleep between polls; defaults to 1000 ms. */
  pollMs?: number;
  /** Handlers executed in parallel; defaults to 1. */
  concurrency?: number;
  /** Max jobs claimed per poll; defaults to 5. */
  batchSize?: number;
  /** External stop signal (e.g. AbortController for SIGINT shutdown). */
  signal?: AbortSignal;
  /** Injectable clock; defaults to Date.now(). */
  now?: () => number;
}

/**
 * @summary Handle returned by {@link runWorker}: stop() signals the loop and
 * done resolves once the current batch has drained.
 */
export interface WorkerHandle {
  stop: () => void;
  done: Promise<void>;
}

const RETRY_BASE_MS = 1000;
const RETRY_MAX_MS = 60_000;
const RETRY_JITTER_MS = 250;

/**
 * @summary Exponential backoff with jitter for a given attempt count.
 *
 * base 1s * 2^attempts + up to 250 ms of jitter, capped at 60 s. Attempt 1
 * waits ~2 s, attempt 2 ~4 s, and so on.
 */
export function retryBackoffMs(attempts: number): number {
  const base = Math.min(RETRY_BASE_MS * 2 ** attempts, RETRY_MAX_MS);
  return base + Math.floor(Math.random() * RETRY_JITTER_MS);
}

/**
 * @summary Enqueue a job for a tenant.
 *
 * @param db - Connection SQLite.
 * @param opts - tenantId, type and payload (serialized to JSON).
 * @returns The generated job id (randomUUID).
 */
export function enqueueJob(db: Database, opts: EnqueueJobOptions): string {
  const id = randomUUID();
  const now = opts.now ?? Date.now();
  db.prepare(
    `INSERT INTO jobs (id, tenant_id, type, payload, status, attempts, max_attempts, run_at, created_at)
     VALUES (?, ?, ?, ?, 'pending', 0, ?, ?, ?)`
  ).run(
    id,
    opts.tenantId,
    opts.type,
    opts.payload === undefined ? null : JSON.stringify(opts.payload),
    opts.maxAttempts ?? 3,
    opts.runAt ?? now,
    now
  );
  return id;
}

/**
 * @summary Atomically claim the oldest eligible pending jobs.
 *
 * Runs inside BEGIN IMMEDIATE so two claimers (web server + worker, or several
 * workers) can never claim the same job: the second writer blocks until the
 * first transaction commits and then only sees rows still 'pending'.
 * Eligible = status 'pending' AND run_at <= now (backoff-delayed retries
 * included), FIFO by created_at.
 *
 * @param db - Connection SQLite.
 * @param limit - Max jobs to claim.
 * @param now - Epoch ms eligibility cutoff.
 * @returns The claimed rows (already status 'running' with started_at set).
 */
export function claimJobs(db: Database, limit: number, now: number): Job[] {
  db.exec('BEGIN IMMEDIATE');
  try {
    const rows = db
      .prepare(
        `SELECT id FROM jobs WHERE status = 'pending' AND run_at <= ? ORDER BY created_at ASC LIMIT ?`
      )
      .all(now, limit) as { id: string }[];
    if (rows.length === 0) {
      db.exec('COMMIT');
      return [];
    }
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(', ');
    const claimed = db
      .prepare(
        `UPDATE jobs SET status = 'running', started_at = ?
         WHERE id IN (${placeholders}) RETURNING *`
      )
      .all(now, ...ids) as Job[];
    db.exec('COMMIT');
    return claimed;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * @summary Mark a job as successfully completed.
 */
export function completeJob(db: Database, id: string, now: number = Date.now()): void {
  db.prepare(`UPDATE jobs SET status = 'done', finished_at = ? WHERE id = ?`).run(now, id);
}

/**
 * @summary Record a failed attempt and either requeue or bury the job.
 *
 * Increments attempts. If attempts < max_attempts the job goes back to
 * 'pending' with run_at = now + backoff (exponential with jitter, or a fixed
 * retryDelayMs). Otherwise it goes 'dead' with last_error and finished_at.
 *
 * @param db - Connection SQLite.
 * @param id - Job id.
 * @param error - The error thrown by the handler.
 * @param opts - Fixed retry delay and/or injectable clock.
 */
export function failJob(db: Database, id: string, error: unknown, opts: FailJobOptions = {}): void {
  const now = opts.now ?? Date.now();
  const message = error instanceof Error ? error.message : String(error);
  const job = db.prepare(`SELECT attempts, max_attempts FROM jobs WHERE id = ?`).get(id) as
    | { attempts: number; max_attempts: number }
    | undefined;
  if (!job) return;
  const attempts = job.attempts + 1;
  if (attempts < job.max_attempts) {
    const delay = opts.retryDelayMs ?? retryBackoffMs(attempts);
    db.prepare(
      `UPDATE jobs SET status = 'pending', attempts = ?, run_at = ?, started_at = NULL, last_error = ?
       WHERE id = ?`
    ).run(attempts, now + delay, message, id);
  } else {
    db.prepare(
      `UPDATE jobs SET status = 'dead', attempts = ?, finished_at = ?, last_error = ? WHERE id = ?`
    ).run(attempts, now, message, id);
  }
}

/**
 * @summary Fetch a single job by id (undefined if it does not exist).
 */
export function getJob(db: Database, id: string): Job | undefined {
  return (db.prepare(`SELECT * FROM jobs WHERE id = ?`).get(id) ?? undefined) as Job | undefined;
}

/**
 * @summary List jobs for observability, optionally filtered by tenant and/or
 * status, newest first.
 */
export function listJobs(db: Database, opts: ListJobsOptions = {}): Job[] {
  const where: string[] = [];
  const params: SQLQueryBindings[] = [];
  if (opts.tenantId) {
    where.push('tenant_id = ?');
    params.push(opts.tenantId);
  }
  if (opts.status) {
    where.push('status = ?');
    params.push(opts.status);
  }
  const sql =
    `SELECT * FROM jobs ${where.length ? 'WHERE ' + where.join(' AND ') : ''}` +
    ` ORDER BY created_at DESC LIMIT ?`;
  return db.prepare(sql).all(...params, opts.limit ?? 100) as Job[];
}

/**
 * @summary Requeue orphaned 'running' jobs left behind by a crashed worker.
 *
 * Called once at worker startup (scripts/worker.ts) so a restart is
 * idempotent: any job that was 'running' when the previous worker died goes
 * back to 'pending' eligible immediately (run_at = now).
 *
 * @param db - Connection SQLite.
 * @param now - Epoch ms to use as the new run_at.
 * @returns How many jobs were requeued.
 */
export function resetStaleRunningJobs(db: Database, now: number): number {
  const res = db
    .prepare(`UPDATE jobs SET status = 'pending', started_at = NULL, run_at = ? WHERE status = 'running'`)
    .run(now);
  return Number(res.changes);
}

/**
 * @summary Result of {@link retryJob}.
 */
export type RetryJobResult = { ok: true } | { ok: false; error: string };

/**
 * @summary Requeue a failed or dead job manually (admin UI retry).
 *
 * Resets the job to 'pending' with attempts = 0 (full retry budget again),
 * eligible immediately (run_at = now), clearing started_at, finished_at and
 * last_error. Jobs in any other state are not retriable: returns a human
 * readable error (es-AR) so the UI can answer 409 without re-checking state.
 *
 * @param db - Connection SQLite.
 * @param id - Job id.
 * @param now - Epoch ms for the new run_at; defaults to Date.now().
 */
export function retryJob(db: Database, id: string, now: number = Date.now()): RetryJobResult {
  const job = getJob(db, id);
  if (!job) {
    return {
      ok: false,
      error: 'No encontramos ese trabajo. Puede que haya sido eliminado: volvé al listado e intentá de nuevo.',
    };
  }
  if (job.status !== 'failed' && job.status !== 'dead') {
    const estado = job.status === 'done' ? 'listo' : job.status === 'pending' ? 'pendiente' : 'en proceso';
    return {
      ok: false,
      error: `Este trabajo está "${estado}" y no se puede reintentar. Solo podés reintentar los que fallaron o quedaron detenidos.`,
    };
  }
  db.prepare(
    `UPDATE jobs SET status = 'pending', attempts = 0, run_at = ?, started_at = NULL, finished_at = NULL, last_error = NULL
     WHERE id = ?`
  ).run(now, id);
  return { ok: true };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function executeJob(
  db: Database,
  handlers: JobHandlers,
  job: Job,
  now: () => number
): Promise<void> {
  const handler = handlers[job.type];
  if (!handler) {
    logger.warn(`[jobs] no handler registered for type "${job.type}" (job ${job.id})`);
    failJob(db, job.id, new Error(`No handler registered for job type "${job.type}"`), { now: now() });
    return;
  }
  let payload: unknown = null;
  if (job.payload) {
    try {
      payload = JSON.parse(job.payload);
    } catch {
      payload = null;
    }
  }
  try {
    await handler(payload, { tenantId: job.tenant_id, jobId: job.id, db });
    completeJob(db, job.id, now());
  } catch (err) {
    logger.error(`[jobs] job ${job.id} (${job.type}) failed:`, err instanceof Error ? err.message : err);
    failJob(db, job.id, err, { now: now() });
  }
}

/**
 * @summary Run a polling worker loop over the jobs table.
 *
 * Each tick claims up to batchSize pending jobs (atomically) and executes
 * them with up to `concurrency` handlers in parallel. Handler errors are
 * routed through {@link failJob} (retry with backoff, then dead). The loop
 * exits when stop() is called or the optional AbortSignal aborts; `done`
 * resolves after the in-flight batch drains.
 *
 * @param db - Connection SQLite (dedicated to the worker).
 * @param handlers - Registry of handlers by job type.
 * @param opts - pollMs / concurrency / batchSize / signal / now.
 * @returns A handle with stop() and done.
 */
export function runWorker(db: Database, handlers: JobHandlers, opts: WorkerOptions = {}): WorkerHandle {
  const pollMs = opts.pollMs ?? 1000;
  const concurrency = Math.max(1, opts.concurrency ?? 1);
  const batchSize = Math.max(1, opts.batchSize ?? 5);
  const now = opts.now ?? (() => Date.now());
  let stopped = false;
  opts.signal?.addEventListener('abort', () => {
    stopped = true;
  }, { once: true });

  const done = (async () => {
    while (!stopped) {
      const claimed = claimJobs(db, batchSize, now());
      if (claimed.length > 0) {
        let next = 0;
        const runner = async () => {
          while (next < claimed.length && !stopped) {
            const job = claimed[next++];
            await executeJob(db, handlers, job, now);
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(concurrency, claimed.length) }, runner)
        );
      }
      if (!stopped) await sleep(pollMs);
    }
  })();

  return {
    stop: () => {
      stopped = true;
    },
    done,
  };
}
