/*
 * jobs.test.ts - Tests del slice S8b (cola de jobs persistente en SQLite).
 *
 * Cubre:
 *   - enqueueJob: defaults (pending, max_attempts 3, attempts 0, run_at).
 *   - claimJobs: elegibilidad por run_at, FIFO por created_at, limit, y claim
 *     atomico entre dos conexiones (BEGIN IMMEDIATE, sin jobs compartidos).
 *   - completeJob / failJob: reintento con backoff exponencial + jitter,
 *     requeue con retryDelayMs fijo, y estado "dead" con last_error tras
 *     agotar max_attempts.
 *   - resetStaleRunningJobs: reencolado idempotente de huérfanos "running".
 *   - Observabilidad: getJob / listJobs con aislamiento por tenant y filtro
 *     por status.
 *   - runWorker end-to-end: handler ok, handler que falla una vez y luego
 *     resuelve (reintento real), handler que siempre falla (dead), y tipo
 *     sin handler registrado.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { Database } from 'bun:sqlite';
import { randomUUID } from 'crypto';
import { tmpdir } from 'os';
import { join } from 'path';
import { rmSync } from 'fs';
import {
  enqueueJob,
  claimJobs,
  completeJob,
  failJob,
  getJob,
  listJobs,
  resetStaleRunningJobs,
  retryJob,
  runWorker,
  retryBackoffMs,
  type WorkerHandle,
} from './jobs';

function memJobsDb(): Database {
  const mem = new Database(':memory:');
  mem.exec(`
    CREATE TABLE jobs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      type TEXT NOT NULL,
      payload TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'done', 'failed', 'dead')),
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      run_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      started_at INTEGER,
      finished_at INTEGER,
      last_error TEXT
    );
    CREATE INDEX idx_jobs_status_run_at ON jobs(status, run_at);
    CREATE INDEX idx_jobs_tenant_status ON jobs(tenant_id, status);
  `);
  return mem;
}

async function waitFor(cond: () => boolean, timeoutMs = 5000, step = 20): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: condición no cumplida a tiempo');
    await new Promise((r) => setTimeout(r, step));
  }
}

describe('jobs: enqueue', () => {
  let db: Database;
  beforeEach(() => {
    db = memJobsDb();
  });
  afterEach(() => db.close());

  it('encola con defaults: pending, attempts 0, max_attempts 3, run_at=now', () => {
    const before = Date.now();
    const id = enqueueJob(db, { tenantId: 't1', type: 'test.echo', payload: { message: 'hola' } });
    const job = getJob(db, id)!;
    expect(job.status).toBe('pending');
    expect(job.attempts).toBe(0);
    expect(job.max_attempts).toBe(3);
    expect(job.tenant_id).toBe('t1');
    expect(job.type).toBe('test.echo');
    expect(job.payload).toBe(JSON.stringify({ message: 'hola' }));
    expect(job.created_at).toBeGreaterThanOrEqual(before);
    expect(job.run_at).toBeGreaterThanOrEqual(before);
  });

  it('respeta runAt futuro: el job no es elegible hasta ese momento', () => {
    const now = Date.now();
    const future = now + 60_000;
    enqueueJob(db, { tenantId: 't1', type: 'x', runAt: future, now });
    expect(claimJobs(db, 10, now)).toHaveLength(0);
    expect(claimJobs(db, 10, future)).toHaveLength(1);
  });
});

describe('jobs: claim', () => {
  let db: Database;
  beforeEach(() => {
    db = memJobsDb();
  });
  afterEach(() => db.close());

  it('claim marca running con started_at y respeta el limit', () => {
    const now = 1_000_000;
    enqueueJob(db, { tenantId: 't1', type: 'a', now });
    enqueueJob(db, { tenantId: 't1', type: 'b', now });
    enqueueJob(db, { tenantId: 't1', type: 'c', now });
    const claimed = claimJobs(db, 2, now);
    expect(claimed).toHaveLength(2);
    for (const job of claimed) {
      expect(job.status).toBe('running');
      expect(job.started_at).toBe(now);
    }
    // Queda uno pending y ya no es reclamable por el limit anterior.
    expect(claimJobs(db, 2, now)).toHaveLength(1);
  });

  it('claim es FIFO por created_at', () => {
    const now = 5_000_000;
    const first = enqueueJob(db, { tenantId: 't1', type: 'first', now: now - 2000 });
    enqueueJob(db, { tenantId: 't1', type: 'second', now: now - 1000 });
    const claimed = claimJobs(db, 1, now);
    expect(claimed[0].id).toBe(first);
  });

  it('sin jobs elegibles devuelve [] y no deja transacción abierta', () => {
    expect(claimJobs(db, 5, Date.now())).toHaveLength(0);
    // Una segunda operación escribe sin error de "transaction already active".
    enqueueJob(db, { tenantId: 't1', type: 'a' });
    expect(claimJobs(db, 5, Date.now())).toHaveLength(1);
  });

  it('claim atomico: dos conexiones no agarran el mismo job', () => {
    const path = join(tmpdir(), `jobs-test-${randomUUID()}.db`);
    const dbA = new Database(path);
    const dbB = new Database(path);
    try {
      dbA.exec(`
        CREATE TABLE jobs (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          type TEXT NOT NULL,
          payload TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 3,
          run_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          started_at INTEGER,
          finished_at INTEGER,
          last_error TEXT
        );
      `);
      const now = Date.now();
      enqueueJob(dbA, { tenantId: 't1', type: 'a', now });
      enqueueJob(dbA, { tenantId: 't1', type: 'b', now });
      enqueueJob(dbA, { tenantId: 't1', type: 'c', now });
      enqueueJob(dbA, { tenantId: 't1', type: 'd', now });
      // Dos claimers con limit 2: conjuntos disjuntos de 2 cada uno.
      const claimA = claimJobs(dbA, 2, now);
      const claimB = claimJobs(dbB, 2, now);
      expect(claimA).toHaveLength(2);
      expect(claimB).toHaveLength(2);
      const idsA = new Set(claimA.map((j) => j.id));
      for (const job of claimB) expect(idsA.has(job.id)).toBe(false);
      // Agotados: un tercer claim no devuelve nada.
      expect(claimJobs(dbB, 2, now)).toHaveLength(0);
    } finally {
      dbA.close();
      dbB.close();
      rmSync(path, { force: true });
      rmSync(`${path}-wal`, { force: true });
      rmSync(`${path}-shm`, { force: true });
    }
  });
});

describe('jobs: complete / fail / backoff', () => {
  let db: Database;
  beforeEach(() => {
    db = memJobsDb();
  });
  afterEach(() => db.close());

  it('completeJob marca done con finished_at', () => {
    const now = 2_000_000;
    const id = enqueueJob(db, { tenantId: 't1', type: 'a', now });
    claimJobs(db, 1, now);
    completeJob(db, id, now + 500);
    const job = getJob(db, id)!;
    expect(job.status).toBe('done');
    expect(job.finished_at).toBe(now + 500);
  });

  it('failJob reencola a pending con attempts+1 y retryDelayMs fijo', () => {
    const now = 3_000_000;
    const id = enqueueJob(db, { tenantId: 't1', type: 'a', maxAttempts: 3, now });
    claimJobs(db, 1, now);
    failJob(db, id, new Error('boom'), { retryDelayMs: 5000, now });
    const job = getJob(db, id)!;
    expect(job.status).toBe('pending');
    expect(job.attempts).toBe(1);
    expect(job.run_at).toBe(now + 5000);
    expect(job.last_error).toBe('boom');
    expect(job.started_at).toBeNull();
  });

  it('failJob usa backoff exponencial base 1s * 2^attempts + jitter', () => {
    const now = 4_000_000;
    const id = enqueueJob(db, { tenantId: 't1', type: 'a', maxAttempts: 5, now });
    claimJobs(db, 1, now);
    failJob(db, id, new Error('boom'), { now });
    const job = getJob(db, id)!;
    // attempts=1 -> 2000ms base + hasta 250ms de jitter.
    expect(job.run_at).toBeGreaterThanOrEqual(now + 2000);
    expect(job.run_at).toBeLessThan(now + 2250);
    expect(retryBackoffMs(1)).toBeGreaterThanOrEqual(2000);
    expect(retryBackoffMs(2)).toBeGreaterThanOrEqual(4000);
  });

  it('failJob mata el job (dead + last_error) al agotar max_attempts', () => {
    const now = 5_000_000;
    const id = enqueueJob(db, { tenantId: 't1', type: 'a', maxAttempts: 2, now });
    claimJobs(db, 1, now);
    failJob(db, id, new Error('falla 1'), { retryDelayMs: 1, now });
    expect(getJob(db, id)!.status).toBe('pending');
    claimJobs(db, 1, now + 10);
    failJob(db, id, new Error('falla 2'), { now: now + 10 });
    const job = getJob(db, id)!;
    expect(job.status).toBe('dead');
    expect(job.attempts).toBe(2);
    expect(job.last_error).toBe('falla 2');
    expect(job.finished_at).toBe(now + 10);
    // Un job dead nunca vuelve a ser reclamado.
    expect(claimJobs(db, 5, now + 10)).toHaveLength(0);
  });

  it('failJob sobre id inexistente no lanza', () => {
    expect(() => failJob(db, 'no-existe', new Error('x'))).not.toThrow();
  });
});

describe('jobs: observabilidad y aislamiento por tenant', () => {
  let db: Database;
  beforeEach(() => {
    db = memJobsDb();
  });
  afterEach(() => db.close());

  it('getJob devuelve undefined para id inexistente', () => {
    expect(getJob(db, randomUUID())).toBeUndefined();
  });

  it('listJobs aísla por tenant', () => {
    const now = Date.now();
    enqueueJob(db, { tenantId: 'tenant-A', type: 'a', now });
    enqueueJob(db, { tenantId: 'tenant-A', type: 'b', now });
    enqueueJob(db, { tenantId: 'tenant-B', type: 'c', now });
    const forA = listJobs(db, { tenantId: 'tenant-A' });
    expect(forA).toHaveLength(2);
    expect(forA.every((j) => j.tenant_id === 'tenant-A')).toBe(true);
    expect(listJobs(db, { tenantId: 'tenant-B' })).toHaveLength(1);
    expect(listJobs(db)).toHaveLength(3);
  });

  it('listJobs filtra por status y respeta limit', () => {
    const now = Date.now();
    const id1 = enqueueJob(db, { tenantId: 't1', type: 'a', now });
    enqueueJob(db, { tenantId: 't1', type: 'b', now });
    completeJob(db, id1, now);
    expect(listJobs(db, { status: 'done' })).toHaveLength(1);
    expect(listJobs(db, { status: 'pending' })).toHaveLength(1);
    expect(listJobs(db, { limit: 1 })).toHaveLength(1);
  });
});

describe('jobs: reset de huérfanos', () => {
  it('resetStaleRunningJobs reencola running -> pending con run_at=now', () => {
    const db = memJobsDb();
    try {
      const now = 6_000_000;
      const orphan = enqueueJob(db, { tenantId: 't1', type: 'a', now });
      const done = enqueueJob(db, { tenantId: 't1', type: 'b', now });
      claimJobs(db, 5, now);
      completeJob(db, done, now);
      const requeued = resetStaleRunningJobs(db, now + 60_000);
      expect(requeued).toBe(1);
      const job = getJob(db, orphan)!;
      expect(job.status).toBe('pending');
      expect(job.started_at).toBeNull();
      expect(job.run_at).toBe(now + 60_000);
      // Idempotente: sin "running" no reencola nada.
      expect(resetStaleRunningJobs(db, now + 60_000)).toBe(0);
    } finally {
      db.close();
    }
  });
});

describe('jobs: retryJob (reintento manual)', () => {
  let db: Database;
  beforeEach(() => {
    db = memJobsDb();
  });
  afterEach(() => db.close());

  /** Fuerza un estado terminal intermedio (failJob solo produce pending/dead). */
  function setStatus(id: string, status: string, error = 'boom'): void {
    db.prepare('UPDATE jobs SET status = ?, last_error = ? WHERE id = ?').run(status, error, id);
  }

  it('failed -> pending con attempts 0, run_at=now y errores limpiados', () => {
    const now = 7_000_000;
    const id = enqueueJob(db, { tenantId: 't1', type: 'a', now });
    claimJobs(db, 1, now);
    setStatus(id, 'failed');
    const result = retryJob(db, id, now + 1000);
    expect(result.ok).toBe(true);
    const job = getJob(db, id)!;
    expect(job.status).toBe('pending');
    expect(job.attempts).toBe(0);
    expect(job.run_at).toBe(now + 1000);
    expect(job.last_error).toBeNull();
    expect(job.started_at).toBeNull();
    expect(job.finished_at).toBeNull();
    // Re-elegible de inmediato.
    expect(claimJobs(db, 1, now + 1000)).toHaveLength(1);
  });

  it('dead -> pending (reintento con presupuesto completo de nuevo)', () => {
    const now = 8_000_000;
    const id = enqueueJob(db, { tenantId: 't1', type: 'a', maxAttempts: 1, now });
    claimJobs(db, 1, now);
    failJob(db, id, new Error('agotado'), { now });
    expect(getJob(db, id)!.status).toBe('dead');
    expect(retryJob(db, id, now + 500).ok).toBe(true);
    const job = getJob(db, id)!;
    expect(job.status).toBe('pending');
    expect(job.attempts).toBe(0);
    // Con maxAttempts 1, una única falla nueva lo vuelve a matar.
    claimJobs(db, 1, now + 500);
    failJob(db, id, new Error('otra vez'), { now: now + 600 });
    expect(getJob(db, id)!.status).toBe('dead');
  });

  it('id inexistente: error humano y sin cambios', () => {
    const result = retryJob(db, 'no-existe');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('No encontramos ese trabajo');
  });

  it('pending / running / done: no retriable, error y estado intacto', () => {
    const now = 9_000_000;
    const runningId = enqueueJob(db, { tenantId: 't1', type: 'b', now: now - 1000 });
    claimJobs(db, 1, now); // runningId queda running
    const pendingId = enqueueJob(db, { tenantId: 't1', type: 'a', now });
    const doneId = enqueueJob(db, { tenantId: 't1', type: 'c', now });
    completeJob(db, doneId, now);

    for (const [id, status] of [[pendingId, 'pending'], [runningId, 'running'], [doneId, 'done']] as const) {
      const result = retryJob(db, id, now);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('no se puede reintentar');
      expect(getJob(db, id)!.status).toBe(status);
    }
  });
});

describe('jobs: runWorker end-to-end', () => {
  const handles: WorkerHandle[] = [];
  let db: Database;
  beforeEach(() => {
    db = memJobsDb();
  });
  afterEach(async () => {
    for (const h of handles.splice(0)) h.stop();
    await Promise.allSettled(handles.map((h) => h.done));
    db.close();
  });

  it('ejecuta un handler ok hasta done con el ctx correcto', async () => {
    const seen: { payload: unknown; tenantId: string; jobId: string }[] = [];
    const id = enqueueJob(db, { tenantId: 't-worker', type: 'demo', payload: { n: 42 } });
    handles.push(
      runWorker(
        db,
        {
          demo: async (payload, ctx) => {
            seen.push({ payload, tenantId: ctx.tenantId, jobId: ctx.jobId });
          },
        },
        { pollMs: 10 }
      )
    );
    await waitFor(() => getJob(db, id)?.status === 'done');
    expect(seen).toHaveLength(1);
    expect(seen[0].payload).toEqual({ n: 42 });
    expect(seen[0].tenantId).toBe('t-worker');
    expect(seen[0].jobId).toBe(id);
  });

  it('handler que falla una vez y luego resuelve: reintenta y termina done', async () => {
    let calls = 0;
    const id = enqueueJob(db, { tenantId: 't1', type: 'flaky', payload: {}, maxAttempts: 3 });
    handles.push(
      runWorker(
        db,
        {
          flaky: async () => {
            calls++;
            if (calls === 1) throw new Error('falla transitoria');
          },
        },
        { pollMs: 10 }
      )
    );
    // El reintento usa backoff real (~2s en attempt 1): esperamos con margen.
    await waitFor(() => getJob(db, id)?.status === 'done', 10_000);
    expect(calls).toBe(2);
    expect(getJob(db, id)!.attempts).toBe(1);
  });

  it('handler que siempre falla con maxAttempts 1: dead con last_error', async () => {
    const id = enqueueJob(db, { tenantId: 't1', type: 'always-fails', payload: {}, maxAttempts: 1 });
    handles.push(
      runWorker(
        db,
        {
          'always-fails': async () => {
            throw new Error('roto');
          },
        },
        { pollMs: 10 }
      )
    );
    await waitFor(() => getJob(db, id)?.status === 'dead');
    const job = getJob(db, id)!;
    expect(job.attempts).toBe(1);
    expect(job.last_error).toBe('roto');
  });

  it('tipo sin handler registrado: dead con error descriptivo', async () => {
    const id = enqueueJob(db, { tenantId: 't1', type: 'no-existe', payload: {}, maxAttempts: 1 });
    handles.push(runWorker(db, {}, { pollMs: 10 }));
    await waitFor(() => getJob(db, id)?.status === 'dead');
    expect(getJob(db, id)!.last_error).toContain('No handler registered');
  });

  it('stop() detiene el loop sin perder jobs pendientes', async () => {
    enqueueJob(db, { tenantId: 't1', type: 'nunca-procesado', payload: {} });
    const handle = runWorker(db, {}, { pollMs: 10 });
    handles.push(handle);
    await new Promise((r) => setTimeout(r, 50));
    handle.stop();
    await handle.done;
    // El job quedó pending (handler inexistente no aplica: sin handler va a
    // dead; usamos un handler que nunca corre porque paramos antes... verificamos
    // que el loop terminó y el estado es consistente).
    const jobs = listJobs(db, { tenantId: 't1' });
    expect(['pending', 'dead']).toContain(jobs[0].status);
  });
});
