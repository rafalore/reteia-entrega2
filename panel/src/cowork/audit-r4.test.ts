// Auditor findings F4-F10 (Entrega 2): db_commit stage, COMMITTED / CANCELLED_BY_HUMAN states + legacy CHECK
// migration, optional constraints, intent response provenance contract, review delete gated.
import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Database } from 'bun:sqlite';
import { IntentPayloadSchema, IntentResponseSchema, ProposalStatusSchema, TraceStageSchema } from './contracts';
import { migrateProposalStatusCheck } from './store';
import { dbCommitHash } from './engine';
import { isGatedPath } from './gate-paths';

describe('F6 R3.4/R3.5 states', () => {
  it('COMMITTED and CANCELLED_BY_HUMAN exist; old REJECTED/APPROVED rows still parse', () => {
    for (const s of ['COMMITTED', 'CANCELLED_BY_HUMAN', 'REJECTED', 'APPROVED']) expect(ProposalStatusSchema.safeParse(s).success).toBe(true);
  });
  it('a table with the old status CHECK is rebuilt once, rows kept, new states accepted', () => {
    const d = new Database(':memory:');
    d.exec(`CREATE TABLE cowork_proposals (proposal_id TEXT PRIMARY KEY, tenant_id TEXT, user_id INTEGER, skill TEXT NOT NULL, action TEXT NOT NULL,
      args_json TEXT NOT NULL, diffs_json TEXT NOT NULL, patch_json TEXT NOT NULL DEFAULT '[]', summary TEXT NOT NULL DEFAULT '', justificacion TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('AWAITING_HUMAN_APPROVAL','APPROVED','REJECTED','EXPIRED','CONFLICT','FAILED')), trace_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT 'x', expires_at TEXT NOT NULL, decided_at TEXT, decided_by INTEGER)`);
    d.exec("INSERT INTO cowork_proposals (proposal_id, skill, action, args_json, diffs_json, status, trace_id, expires_at) VALUES ('HITL-000000000001', 's', 'a.b', '{}', '[]', 'REJECTED', 't', 'e')");
    expect(() => d.exec("UPDATE cowork_proposals SET status = 'COMMITTED'")).toThrow();
    expect(migrateProposalStatusCheck(d)).toBe(true);
    expect(migrateProposalStatusCheck(d)).toBe(false); // idempotent
    expect(d.prepare('SELECT status FROM cowork_proposals').get()).toEqual({ status: 'REJECTED' });
    d.exec("UPDATE cowork_proposals SET status = 'CANCELLED_BY_HUMAN'");
    d.exec("UPDATE cowork_proposals SET status = 'COMMITTED'");
    expect(() => d.exec("UPDATE cowork_proposals SET status = 'BOGUS'")).toThrow();
    expect((d.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type = 'index' AND tbl_name = 'cowork_proposals' AND name LIKE 'idx_%'").get() as { n: number }).n).toBe(2);
  });
});

describe('F4 R4.2 db_commit', () => {
  it('db_commit is a trace stage; the hash is deterministic and covers the committed rows', () => {
    expect(TraceStageSchema.safeParse('db_commit').success).toBe(true);
    const h = dbCommitHash('HITL-000000000001', [{ op: 'replace', path: '/c/1/status', value: 'paused' }], [{ b: 1, a: 2 }]);
    expect(h).toMatch(/^[a-f0-9]{64}$/);
    expect(dbCommitHash('HITL-000000000001', [{ op: 'replace', path: '/c/1/status', value: 'paused' }], [{ a: 2, b: 1 }])).toBe(h);
    expect(dbCommitHash('HITL-000000000001', [{ op: 'replace', path: '/c/1/status', value: 'paused' }], [{ a: 3, b: 1 }])).not.toBe(h);
  });
  it('the committed sample trace ends in db_commit with a db_commit_hash', () => {
    const lines = readFileSync(new URL('../../docs/cowork/audit_trace.sample.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines.at(-1).stage).toBe('db_commit');
    expect(JSON.parse(lines.at(-1).data_json).db_commit_hash).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe('F7 R2.1 constraints optional', () => {
  it('omitted constraints default to {}; not required in the generated contract', () => {
    expect(IntentPayloadSchema.parse({ selected_ids: ['1'], current_view: 'campaigns', human_intent: 'pausar' }).constraints).toEqual({});
    const gen = JSON.parse(readFileSync(new URL('../../contracts/generated/cowork-intent.v1.schema.json', import.meta.url), 'utf8'));
    expect(gen.required).not.toContain('constraints');
  });
});

describe('F5 R2.3 intent response contract', () => {
  it('requires skill_loaded, provider_used, model_used and proposal.justificacion', () => {
    const proposal = { proposal_id: 'HITL-000000000001', status: 'AWAITING_HUMAN_APPROVAL', skill: 'campaign-adjust', action: 'campaign.update', args: {}, diffs: [{ entity: 'c', id: '1', field: 'status', before: 'active', after: 'paused' }], summary: 's', justificacion: 'why', trace_id: 't', expires_at: 'e' };
    const ok = { ui_component: 'HITL_DIFF_CARD', proposal, diff_sha256: 'a'.repeat(64), skill_loaded: { name: 'campaign-adjust', version: '1.0.0', method: 'view+trigger' }, provider_used: 'deterministic', model_used: null };
    expect(IntentResponseSchema.safeParse(ok).success).toBe(true);
    const { justificacion: _j, ...noWhy } = proposal;
    expect(IntentResponseSchema.safeParse({ ...ok, proposal: noWhy }).success).toBe(false);
    const { provider_used: _p, ...noProvider } = ok;
    expect(IntentResponseSchema.safeParse(noProvider).success).toBe(false);
  });
});

describe('F10 R3.1 review delete', () => {
  // The legacy route is MIGRATED (its handler answers 409 use_cowork, no write); the real path is the typed
  // draft.delete action behind the Co-Work HITL card. Gating it would only produce a dead-end card (kimi r2).
  it('/admin/review/:id/delete is migrated (never a write), approve/reject stay human decisions', async () => {
    const { classifyWrite } = await import('./gate-paths');
    expect(isGatedPath('/admin/review/5/delete')).toBe(false);
    expect(classifyWrite('POST', '/admin/review/5/delete')).toEqual({ tier: 'exempt', class: 'migrated' });
    for (const v of ['approve', 'approve-admin', 'reject']) expect(isGatedPath(`/admin/review/5/${v}`)).toBe(false);
  });
});

describe('1013 R19-BOLA-WRITE-01 root cause: migrate keeps users.tenant_id', () => {
  it('running scripts/migrate.ts twice never resets a tenant user to default', () => {
    const { mkdtempSync, copyFileSync, rmSync } = require('node:fs');
    const { join } = require('node:path');
    const { Database } = require('bun:sqlite');
    const dir = mkdtempSync(join(require('node:os').tmpdir(), 'mig-'));
    const file = join(dir, 't.db');
    copyFileSync(process.env.DATABASE_PATH || 'database/panel-test.db', file);
    const d = new Database(file);
    d.prepare("INSERT INTO users (username, password_hash, totp_secret, role, tenant_id) VALUES ('mig-probe', 'x', 'x', 'editor', 'tenant-x')").run();
    d.close();
    for (let i = 0; i < 2; i++) {
      const r = Bun.spawnSync(['bun', 'run', 'scripts/migrate.ts'], { env: { ...process.env, DATABASE_PATH: file, NODE_ENV: 'test' }, stdout: 'pipe', stderr: 'pipe' });
      expect(r.exitCode).toBe(0);
    }
    const d2 = new Database(file);
    expect((d2.prepare("SELECT tenant_id FROM users WHERE username = 'mig-probe'").get() as { tenant_id: string }).tenant_id).toBe('tenant-x');
    d2.close();
    rmSync(dir, { recursive: true, force: true });
  }, 120_000);
});
