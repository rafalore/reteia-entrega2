// GNORM CW: export the Co-Work audit trail as audit_trace.jsonl (one JSON object per line), with the
// hash-chain verification result per tenant. Usage: bun run trace:export [out=audit_trace.jsonl] [--tenant <id>]
import { writeFileSync } from 'node:fs';
import { db } from '../src/db';
import { verifyTraceChain } from '../src/cowork/store';

const args = process.argv.slice(2);
let out = 'audit_trace.jsonl';
let tenant: string | null | undefined;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--tenant') { tenant = args[++i] ?? null; continue; }
  if (!args[i]!.startsWith('--')) out = args[i]!;
}
const rows = (tenant === undefined
  ? db.prepare('SELECT id, tenant_id, trace_id, stage, actor, user_id, data_json, prev_hash, hash, created_at, hash_v FROM cowork_trace ORDER BY id').all()
  : db.prepare('SELECT id, tenant_id, trace_id, stage, actor, user_id, data_json, prev_hash, hash, created_at, hash_v FROM cowork_trace WHERE tenant_id IS ? ORDER BY id').all(tenant as never)) as Array<Record<string, unknown> & { data_json: string; tenant_id: string | null }>;
writeFileSync(out, rows.map(({ data_json, ...r }) => JSON.stringify({ ...r, data_json, data: JSON.parse(data_json) }) /* data_json verbatim: links recomputable */).join('\n') + (rows.length ? '\n' : ''));
const tenants = [...new Set(rows.map((r) => r.tenant_id))];
const chains = tenants.map((t) => ({ tenant: t, ...verifyTraceChain(t) }));
const ok = chains.every((c) => c.ok);
console.log(`TRACE_EXPORT ${ok ? 'OK' : 'FAIL'} events=${rows.length} tenants=${tenants.length} chain=${ok ? 'intact' : JSON.stringify(chains.filter((c) => !c.ok))} out=${out}`);
process.exit(ok ? 0 : 1);
