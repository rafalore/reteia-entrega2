// GNORM CW3: Co-Work persistence. cowork_proposals = HITL state machine; cowork_trace = append-only,
// per-tenant hash-chained audit (selection -> skill -> proposal -> approval -> applied).
import { createHash } from 'node:crypto';
import { db } from '../db';
import type { Database } from 'bun:sqlite';
import type { Proposal, ProposalStatus, TraceEvent, JsonPatchOp } from './contracts';

export function ensureCoworkTables(d: Database = db): void {
  d.exec(`
    CREATE TABLE IF NOT EXISTS cowork_proposals (
      proposal_id TEXT PRIMARY KEY,
      tenant_id TEXT,
      user_id INTEGER,
      skill TEXT NOT NULL,
      action TEXT NOT NULL,
      args_json TEXT NOT NULL,
      diffs_json TEXT NOT NULL,
      patch_json TEXT NOT NULL DEFAULT '[]',
      summary TEXT NOT NULL DEFAULT '',
      justificacion TEXT NOT NULL DEFAULT '',
      datos_faltantes_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL CHECK(status IN ('AWAITING_HUMAN_APPROVAL','APPROVED','COMMITTED','CANCELLED_BY_HUMAN','REJECTED','EXPIRED','CONFLICT','FAILED')),
      trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      expires_at TEXT NOT NULL,
      decided_at TEXT,
      decided_by INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_cowork_proposals_tenant_status ON cowork_proposals(tenant_id, status);
    CREATE INDEX IF NOT EXISTS idx_cowork_proposals_trace ON cowork_proposals(trace_id);
    CREATE TABLE IF NOT EXISTS cowork_trace (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT,
      trace_id TEXT NOT NULL,
      stage TEXT NOT NULL,
      actor TEXT NOT NULL CHECK(actor IN ('human','agent','system')),
      user_id INTEGER,
      data_json TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_cowork_trace_tenant_trace ON cowork_trace(tenant_id, trace_id);
    CREATE INDEX IF NOT EXISTS idx_cowork_trace_trace_id ON cowork_trace(trace_id, id);
    CREATE TRIGGER IF NOT EXISTS cowork_trace_no_update BEFORE UPDATE ON cowork_trace
      BEGIN SELECT RAISE(ABORT, 'cowork_trace is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS cowork_trace_no_delete BEFORE DELETE ON cowork_trace
      BEGIN SELECT RAISE(ABORT, 'cowork_trace is append-only'); END;
  `);
}

const PROPOSAL_COLS = 'proposal_id, tenant_id, user_id, skill, action, args_json, diffs_json, patch_json, summary, justificacion, datos_faltantes_json, status, trace_id, created_at, expires_at, decided_at, decided_by';
/** R3.4/R3.5: tables created with the old status CHECK (no COMMITTED/CANCELLED_BY_HUMAN) are rebuilt once; rows are kept verbatim. */
export function migrateProposalStatusCheck(d: Database = db): boolean {
  const t = d.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'cowork_proposals'").get() as { sql: string } | null;
  if (!t || t.sql.includes('CANCELLED_BY_HUMAN')) return false;
  d.transaction(() => {
    d.exec('DROP TABLE IF EXISTS cowork_proposals_pre_r35'); // leftover of an interrupted run never blocks startup
    d.exec('ALTER TABLE cowork_proposals RENAME TO cowork_proposals_pre_r35');
    d.exec('DROP INDEX IF EXISTS idx_cowork_proposals_tenant_status');
    d.exec('DROP INDEX IF EXISTS idx_cowork_proposals_trace');
    ensureCoworkTables(d);
    try { d.exec("ALTER TABLE cowork_proposals_pre_r35 ADD COLUMN datos_faltantes_json TEXT NOT NULL DEFAULT '[]'"); } catch { /* already present */ }
    d.exec(`INSERT INTO cowork_proposals (${PROPOSAL_COLS}) SELECT ${PROPOSAL_COLS} FROM cowork_proposals_pre_r35`);
    d.exec('DROP TABLE cowork_proposals_pre_r35');
  })();
  return true;
}
ensureCoworkTables();
// Tables created before the patch column existed get it here (idempotent).
try { db.exec("ALTER TABLE cowork_proposals ADD COLUMN patch_json TEXT NOT NULL DEFAULT '[]'"); } catch { /* already present */ }
try { db.exec("ALTER TABLE cowork_proposals ADD COLUMN justificacion TEXT NOT NULL DEFAULT ''"); } catch { /* already present */ }
try { db.exec("ALTER TABLE cowork_proposals ADD COLUMN datos_faltantes_json TEXT NOT NULL DEFAULT '[]'"); } catch { /* already present */ }
migrateProposalStatusCheck();

// hash_v 2 (exam rehearsal r3): the timestamp is part of the chained hash. Rows written before keep v1.
try { db.exec('ALTER TABLE cowork_trace ADD COLUMN hash_v INTEGER NOT NULL DEFAULT 1'); } catch { /* already present */ }

const ZERO = '0'.repeat(64);

/** JSON with recursively sorted object keys (stable hash input). */
export function canonical(v: unknown): string {
  const norm = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(norm);
    if (x && typeof x === 'object') {
      return Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, norm((x as Record<string, unknown>)[k])]));
    }
    return x === undefined ? null : x;
  };
  return JSON.stringify(norm(v));
}

/** v2: sha256(JSON [prev, tenant, trace_id, stage, actor, user_id, data_json, created_at]); v1 (legacy rows): without created_at. */
export function chainHash(prev: string, tenantId: string | null, traceId: string, stage: string, actor: string, userId: number | null, dataJson: string, createdAt?: string, v = 2): string {
  const parts: unknown[] = [prev, tenantId, traceId, stage, actor, userId, dataJson];
  if (v >= 2) parts.push(createdAt ?? null);
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export function appendTrace(ev: TraceEvent, tenantId: string | null, userId: number | null): { id: number; hash: string } {
  return db.transaction(() => {
    const last = db.prepare('SELECT hash FROM cowork_trace WHERE tenant_id IS ? ORDER BY id DESC LIMIT 1').get(tenantId as never) as { hash: string } | null;
    const prev = last?.hash ?? ZERO;
    const dataJson = canonical(ev.data);
    const createdAt = new Date().toISOString();
    const hash = chainHash(prev, tenantId, ev.trace_id, ev.stage, ev.actor, userId, dataJson, createdAt, 2);
    const r = db.prepare('INSERT INTO cowork_trace (tenant_id, trace_id, stage, actor, user_id, data_json, prev_hash, hash, created_at, hash_v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 2)')
      .run(tenantId as never, ev.trace_id, ev.stage, ev.actor, userId as never, dataJson, prev, hash, createdAt);
    return { id: Number(r.lastInsertRowid), hash };
  })();
}

export function verifyTraceChain(tenantId: string | null): { ok: boolean; rows: number; brokenAt?: number } {
  const rows = db.prepare('SELECT id, trace_id, stage, actor, user_id, data_json, prev_hash, hash, created_at, hash_v FROM cowork_trace WHERE tenant_id IS ? ORDER BY id').all(tenantId as never) as
    Array<{ id: number; trace_id: string; stage: string; actor: string; user_id: number | null; data_json: string; prev_hash: string; hash: string; created_at: string; hash_v: number }>;
  let prev = ZERO;
  for (const r of rows) {
    if (r.prev_hash !== prev || chainHash(prev, tenantId, r.trace_id, r.stage, r.actor, r.user_id, r.data_json, r.created_at, r.hash_v) !== r.hash) {
      return { ok: false, rows: rows.length, brokenAt: r.id };
    }
    prev = r.hash;
  }
  return { ok: true, rows: rows.length };
}

export function getTrace(traceId: string, tenantId: string | null) {
  const rows = db.prepare('SELECT id, stage, actor, user_id, data_json, created_at, hash FROM cowork_trace WHERE trace_id = ? AND tenant_id IS ? ORDER BY id').all(traceId, tenantId as never) as
    Array<{ id: number; stage: string; actor: string; user_id: number | null; data_json: string; created_at: string; hash: string }>;
  return rows.map(({ data_json, ...r }) => ({ ...r, data: JSON.parse(data_json) as unknown }));
}

export function insertProposal(p: Proposal, tenantId: string | null, userId: number | null, patch: JsonPatchOp[]): void {
  // The RFC 6902 patch is computed from the in-memory diffs at propose time and stored verbatim:
  // JSON has no undefined, so re-deriving ops from stored diffs would turn 'remove' into 'replace null'.
  db.prepare(`INSERT INTO cowork_proposals (proposal_id, tenant_id, user_id, skill, action, args_json, diffs_json, patch_json, summary, justificacion, datos_faltantes_json, status, trace_id, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    p.proposal_id, tenantId as never, userId as never, p.skill, p.action, JSON.stringify(p.args),
    JSON.stringify(p.diffs, (_k, v) => (v === undefined ? null : v)), JSON.stringify(patch), p.summary, p.justificacion, JSON.stringify(p.datos_faltantes ?? []), p.status, p.trace_id, p.expires_at,
  );
}

type Row = { patch_json: string; proposal_id: string; tenant_id: string | null; user_id: number | null; skill: string; action: string; args_json: string; diffs_json: string; summary: string; justificacion: string | null; datos_faltantes_json: string | null; status: ProposalStatus; trace_id: string; expires_at: string };

export function getProposal(id: string, tenantId: string | null): (Proposal & { tenant_id: string | null; user_id: number | null; patch: JsonPatchOp[] }) | null {
  const r = db.prepare('SELECT * FROM cowork_proposals WHERE proposal_id = ? AND tenant_id IS ?').get(id, tenantId as never) as Row | null;
  if (!r) return null;
  return {
    proposal_id: r.proposal_id, status: r.status, skill: r.skill, action: r.action,
    args: JSON.parse(r.args_json) as Record<string, unknown>, diffs: JSON.parse(r.diffs_json) as Proposal['diffs'],
    summary: r.summary, justificacion: r.justificacion ?? '', datos_faltantes: JSON.parse(r.datos_faltantes_json || '[]') as string[], trace_id: r.trace_id, expires_at: r.expires_at, tenant_id: r.tenant_id, user_id: r.user_id,
    patch: JSON.parse(r.patch_json || '[]') as JsonPatchOp[],
  };
}

/** Atomic state transition (compare-and-set on status): prevents double confirm/reject. */
export function setProposalStatus(id: string, tenantId: string | null, from: ProposalStatus, to: ProposalStatus, decidedBy: number | null): boolean {
  const r = db.prepare('UPDATE cowork_proposals SET status = ?, decided_at = ?, decided_by = ? WHERE proposal_id = ? AND tenant_id IS ? AND status = ?')
    .run(to, new Date().toISOString(), decidedBy as never, id, tenantId as never, from);
  return r.changes === 1;
}

/** Runs fn inside one transaction (nests as a savepoint inside an outer one). */
export function tx<T>(fn: () => T): T {
  return db.transaction(fn)();
}

/** Terminal/state transition and its audit event commit together, or not at all. */
export function transitionWithTrace(id: string, tenantId: string | null, from: ProposalStatus, to: ProposalStatus, decidedBy: number | null, ev: TraceEvent): boolean {
  return tx(() => {
    if (!setProposalStatus(id, tenantId, from, to, decidedBy)) return false;
    appendTrace(ev, tenantId, decidedBy);
    return true;
  });
}

export function expireProposals(nowIso: string): number {
  const rows = db.prepare("SELECT proposal_id, tenant_id, trace_id FROM cowork_proposals WHERE status = 'AWAITING_HUMAN_APPROVAL' AND expires_at < ?").all(nowIso) as Array<{ proposal_id: string; tenant_id: string | null; trace_id: string }>;
  let n = 0;
  for (const r of rows) {
    if (transitionWithTrace(r.proposal_id, r.tenant_id, 'AWAITING_HUMAN_APPROVAL', 'EXPIRED', null, { trace_id: r.trace_id, stage: 'expired', actor: 'system', data: { proposal_id: r.proposal_id } })) n++;
  }
  return n;
}

/** Pending proposals of a tenant, newest first (the human approvals queue). */
export function listPending(tenantId: string | null, limit = 100): Array<Proposal & { created_at: string }> {
  const rows = db.prepare("SELECT * FROM cowork_proposals WHERE tenant_id IS ? AND status = 'AWAITING_HUMAN_APPROVAL' ORDER BY created_at DESC LIMIT ?").all(tenantId as never, limit) as Array<Row & { created_at: string }>;
  return rows.map((r) => ({
    proposal_id: r.proposal_id, status: r.status, skill: r.skill, action: r.action, args: JSON.parse(r.args_json),
    diffs: JSON.parse(r.diffs_json), summary: r.summary, justificacion: r.justificacion ?? '', datos_faltantes: JSON.parse(r.datos_faltantes_json || '[]') as string[], trace_id: r.trace_id, expires_at: r.expires_at, created_at: r.created_at,
  }));
}
