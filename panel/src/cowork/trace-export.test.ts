// trace:export on an isolated copy of the test DB: OK on an intact chain, FAIL + exit 1 when a row was tampered with.
import { describe, it, expect } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { db } from '../db';
import { appendTrace } from './store';

function run(dbPath: string, out: string) {
  const p = Bun.spawnSync(['bun', 'run', 'scripts/trace-export.ts', out, '--tenant', 'export-t'], { env: { ...process.env, DATABASE_PATH: dbPath, PANEL_LOG_SILENT: '1' } });
  return { code: p.exitCode, stdout: p.stdout.toString() };
}

describe('trace:export', () => {
  it('exports verbatim rows and verifies the chain; a tampered copy fails with exit 1', () => {
    appendTrace({ trace_id: 'export-1', stage: 'selection', actor: 'human', data: { selected_ids: ['1'] } }, 'export-t', null);
    appendTrace({ trace_id: 'export-1', stage: 'skill', actor: 'agent', data: { skill: 'campaign-adjust' } }, 'export-t', null);
    const dir = mkdtempSync(join(tmpdir(), 'trace-export-'));
    const copy = join(dir, 'copy.db');
    db.exec(`VACUUM INTO '${copy.replace(/'/g, "''")}'`);
    const ok = run(copy, join(dir, 'ok.jsonl'));
    expect(ok.stdout).toContain('TRACE_EXPORT OK');
    expect(ok.code).toBe(0);
    const line = JSON.parse(readFileSync(join(dir, 'ok.jsonl'), 'utf8').trim().split('\n')[0]!);
    expect(line.hash_v).toBe(2);
    expect(typeof line.data_json).toBe('string');
    const t = new Database(copy);
    t.exec('DROP TRIGGER IF EXISTS cowork_trace_no_update');
    t.exec("UPDATE cowork_trace SET data_json = '{\"selected_ids\":[\"999\"]}' WHERE tenant_id = 'export-t' AND stage = 'selection'");
    t.close();
    const bad = run(copy, join(dir, 'bad.jsonl'));
    expect(bad.stdout).toContain('TRACE_EXPORT FAIL');
    expect(bad.code).toBe(1);
  }, 60_000);
});
