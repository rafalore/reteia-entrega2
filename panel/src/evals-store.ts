/**
 * evals-store.ts - Persistence layer for the AI evaluations module (CW-198).
 *
 * Tables (created by the final migration block in src/db.ts):
 *   evals_cases - golden set cases: what to generate (channel + brief) and
 *     what is expected of the output (free-text expectations, JSON string).
 *   evals_runs  - one row per (case, attempt): generation judged by the LLM
 *     judge with a 0-1 score, a PASS/FAIL verdict and the full judge output.
 *
 * Every function takes an explicit Database (jobs.ts style) so callers can
 * inject the module connection or a test one, and every query is scoped by
 * tenant_id (tenantId null = owner-wide scope, resolved one level up by the
 * routes).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Database } from 'bun:sqlite';

/** One golden set case row. */
export interface EvalsCaseRow {
  id: number;
  tenant_id: string;
  channel: string;
  brief: string;
  /** JSON string (free-text expectations list); may be null. */
  expectations_json: string | null;
  created_at: string;
}

/** One judged generation attempt row. */
export interface EvalsRunRow {
  id: number;
  case_id: number;
  tenant_id: string;
  model: string;
  /** Judge score in [0, 1]. */
  score: number;
  /** 'PASS' | 'FAIL' (strict fold of the judge verdict). */
  verdict: string;
  /** JSON string with the full judge output (reasons, output excerpt...). */
  judge_json: string | null;
  created_at: string;
}

/**
 * @summary Cases of one tenant (tenantId null = owner sees all tenants).
 */
export function listEvalsCases(db: Database, tenantId: string | null, channel?: string, limit = 500): EvalsCaseRow[] {
  if (tenantId === null) {
    if (channel) {
      return db.prepare('SELECT * FROM evals_cases WHERE channel = ? ORDER BY id DESC LIMIT ?').all(channel, limit) as EvalsCaseRow[];
    }
    return db.prepare('SELECT * FROM evals_cases ORDER BY id DESC LIMIT ?').all(limit) as EvalsCaseRow[];
  }
  if (channel) {
    return db.prepare('SELECT * FROM evals_cases WHERE tenant_id = ? AND channel = ? ORDER BY id DESC LIMIT ?').all(tenantId, channel, limit) as EvalsCaseRow[];
  }
  return db.prepare('SELECT * FROM evals_cases WHERE tenant_id = ? ORDER BY id DESC LIMIT ?').all(tenantId, limit) as EvalsCaseRow[];
}

/**
 * @summary One case by id, scoped by tenant (null = any tenant, owner scope).
 */
export function getEvalsCase(db: Database, tenantId: string | null, id: number): EvalsCaseRow | undefined {
  const row = tenantId === null
    ? db.prepare('SELECT * FROM evals_cases WHERE id = ?').get(id)
    : db.prepare('SELECT * FROM evals_cases WHERE id = ? AND tenant_id = ?').get(id, tenantId);
  return (row ?? undefined) as EvalsCaseRow | undefined;
}

/**
 * @summary Insert a golden set case; returns the new row id.
 */
export function insertEvalsCase(db: Database, tenantId: string, channel: string, brief: string, expectationsJson: string | null): number {
  const res = db.prepare('INSERT INTO evals_cases (tenant_id, channel, brief, expectations_json) VALUES (?, ?, ?, ?)').run(tenantId, channel, brief, expectationsJson);
  return Number(res.lastInsertRowid);
}

/**
 * @summary Delete a case and its runs, scoped by tenant (no cross-tenant).
 * @returns True when the case row was actually removed.
 */
export function deleteEvalsCase(db: Database, tenantId: string, id: number): boolean {
  const res = db.prepare('DELETE FROM evals_cases WHERE id = ? AND tenant_id = ?').run(id, tenantId);
  if (Number(res.changes) === 0) return false;
  db.prepare('DELETE FROM evals_runs WHERE case_id = ? AND tenant_id = ?').run(id, tenantId);
  return true;
}

/**
 * @summary Insert one judged run; returns the new row id.
 */
export function insertEvalsRun(db: Database, tenantId: string, caseId: number, model: string, score: number, verdict: string, judgeJson: string | null): number {
  const res = db.prepare('INSERT INTO evals_runs (tenant_id, case_id, model, score, verdict, judge_json) VALUES (?, ?, ?, ?, ?, ?)').run(tenantId, caseId, model, score, verdict, judgeJson);
  return Number(res.lastInsertRowid);
}

/**
 * @summary Runs of one tenant, optionally filtered by case (newest first).
 */
export function listEvalsRuns(db: Database, tenantId: string | null, opts: { caseId?: number; limit?: number } = {}): EvalsRunRow[] {
  const limit = opts.limit ?? 500;
  if (tenantId === null) {
    if (opts.caseId !== undefined) {
      return db.prepare('SELECT * FROM evals_runs WHERE case_id = ? ORDER BY id DESC LIMIT ?').all(opts.caseId, limit) as EvalsRunRow[];
    }
    return db.prepare('SELECT * FROM evals_runs ORDER BY id DESC LIMIT ?').all(limit) as EvalsRunRow[];
  }
  if (opts.caseId !== undefined) {
    return db.prepare('SELECT * FROM evals_runs WHERE tenant_id = ? AND case_id = ? ORDER BY id DESC LIMIT ?').all(tenantId, opts.caseId, limit) as EvalsRunRow[];
  }
  return db.prepare('SELECT * FROM evals_runs WHERE tenant_id = ? ORDER BY id DESC LIMIT ?').all(tenantId, limit) as EvalsRunRow[];
}

/**
 * @summary Latest run per case for the cases status table.
 * @description For each case id present in evals_runs of the scope, picks the
 * row with the highest id (last inserted = newest). Returns a map caseId → run.
 */
export function latestEvalsRunPerCase(db: Database, tenantId: string | null): Map<number, EvalsRunRow> {
  const runs = listEvalsRuns(db, tenantId, { limit: 5000 });
  const latest = new Map<number, EvalsRunRow>();
  for (const run of runs) {
    const current = latest.get(run.case_id);
    if (!current || run.id > current.id) latest.set(run.case_id, run);
  }
  return latest;
}

/**
 * @summary Run count per case for the cases status table.
 */
export function countEvalsRunsPerCase(db: Database, tenantId: string | null): Map<number, number> {
  const rows = (tenantId === null
    ? db.prepare('SELECT case_id, COUNT(*) AS n FROM evals_runs GROUP BY case_id').all()
    : db.prepare('SELECT case_id, COUNT(*) AS n FROM evals_runs WHERE tenant_id = ? GROUP BY case_id').all(tenantId)) as Array<{ case_id: number; n: number }>;
  return new Map(rows.map((r) => [r.case_id, r.n]));
}

/**
 * @summary Case/run counts for the status card.
 */
export function evalsCounts(db: Database, tenantId: string | null): { cases: number; runs: number } {
  const cases = tenantId === null
    ? (db.prepare('SELECT COUNT(*) AS n FROM evals_cases').get() as { n: number }).n
    : (db.prepare('SELECT COUNT(*) AS n FROM evals_cases WHERE tenant_id = ?').get(tenantId) as { n: number }).n;
  const runs = tenantId === null
    ? (db.prepare('SELECT COUNT(*) AS n FROM evals_runs').get() as { n: number }).n
    : (db.prepare('SELECT COUNT(*) AS n FROM evals_runs WHERE tenant_id = ?').get(tenantId) as { n: number }).n;
  return { cases, runs };
}
