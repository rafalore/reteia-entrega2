/*
 * worker.ts - Standalone job worker for the persistent SQLite queue.
 *
 * Runs the jobs module (src/jobs.ts) independently of the web server:
 *   bun run scripts/worker.ts
 *
 * Slice S8b of the cloud multi-tenant roadmap (BRAINSTORM §2.5): scalable
 * workers for content generation, publishing and embeddings without Redis.
 *
 * Startup is idempotent: orphaned 'running' jobs (left by a previously
 * crashed worker) are reset to 'pending' via resetStaleRunningJobs before
 * the loop starts, so no job is lost or stuck after a restart. Requires the
 * jobs table to exist — run `bun run migrate` first (the installer does).
 *
 * Env (all optional, sensible defaults):
 *   WORKER_POLL_MS       idle sleep between polls (default 1000)
 *   WORKER_CONCURRENCY   handlers in parallel (default 1)
 *   WORKER_BATCH_SIZE    max jobs claimed per poll (default 5)
 *   DATABASE_PATH        same resolution as src/config.ts (default
 *                        database/panel.db next to the panel folder)
 */
import { Database } from 'bun:sqlite';
import dotenv from 'dotenv';
import { resolve } from 'path';
import { runWorker, resetStaleRunningJobs } from '../src/jobs';
import { builtinJobHandlers } from '../src/job-handlers';
import { logger } from '../src/logger';

dotenv.config({ path: resolve(import.meta.dir, '../.env') });

const databasePath = process.env.DATABASE_PATH
  ? resolve(process.env.DATABASE_PATH)
  : resolve(import.meta.dir, '../database/panel.db');

const db = new Database(databasePath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

const table = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='jobs'")
  .get();
if (!table) {
  logger.error('[worker] tabla "jobs" inexistente. Corré `bun run migrate` antes de arrancar el worker.');
  db.close();
  process.exit(1);
}

const requeued = resetStaleRunningJobs(db, Date.now());
if (requeued > 0) {
  logger.warn(`[worker] ${requeued} job(s) en "running" huerfano(s) reencolado(s) a "pending"`);
}

const handle = runWorker(db, builtinJobHandlers, {
  pollMs: parseInt(process.env.WORKER_POLL_MS || '1000', 10),
  concurrency: parseInt(process.env.WORKER_CONCURRENCY || '1', 10),
  batchSize: parseInt(process.env.WORKER_BATCH_SIZE || '5', 10),
});

logger.info(
  `[worker] started pid=${process.pid} db=${databasePath} ` +
    `handlers=[${Object.keys(builtinJobHandlers).join(', ')}] ` +
    `(poll=${process.env.WORKER_POLL_MS || 1000}ms, concurrency=${process.env.WORKER_CONCURRENCY || 1}, batch=${process.env.WORKER_BATCH_SIZE || 5})`
);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`[worker] ${signal} recibida, deteniendo...`);
  handle.stop();
  await handle.done;
  db.close();
  logger.info('[worker] detenido limpio.');
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await handle.done;
db.close();
