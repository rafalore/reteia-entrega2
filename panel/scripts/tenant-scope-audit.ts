// GNORM N39 ratchet: every db.prepare() SQL in src/ (non-test) that touches a tenant table in a shape the
// tenant-scope wrapper cannot rewrite (JOIN, subquery, compound, CTE, comma-FROM, named params) is counted.
// Fails when the count grows over scripts/tenant-scope-audit.baseline.json. Run on the test DB only.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
if (!process.env.DATABASE_PATH) process.env.DATABASE_PATH = 'database/panel-test.db';
const { db, unscopedTenantStatements, TENANT_SAFE_UNSCOPED } = await import('../src/db');
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) files.push(p); } };
walk('src');
const SQL_RE = /\.prepare\(\s*(`(?:[^`\\]|\\.)*`|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g;
let seen = 0;
const crashes: string[] = [];
for (const f of files) {
  for (const m of readFileSync(f, 'utf8').matchAll(SQL_RE)) {
    const sql = m[1].slice(1, -1).replace(/\$\{[^}]*\}/g, 'x');
    seen++;
    try { db.prepare(sql); } catch (e) {
      // invalid once interpolations are stubbed; a rewriter crash would still prepare fine unscoped, so count it apart
      try { (db as unknown as { query: (s: string) => unknown }).query(sql); } catch { continue; }
      crashes.push(`${f}: ${String((e as Error).message).slice(0, 120)}`);
    }
  }
}
// Exact-allowlisted statements (explicit tenant predicate or intended global read) are safe and not counted.
const count = [...unscopedTenantStatements.keys()].filter((k) => !TENANT_SAFE_UNSCOPED.has(k)).length;
const basePath = 'scripts/tenant-scope-audit.baseline.json';
if (process.argv.includes('--write')) writeFileSync(basePath, `${JSON.stringify({ unscoped: count, date: new Date().toISOString().slice(0, 10) })}\n`);
const base = JSON.parse(readFileSync(basePath, 'utf8')) as { unscoped: number };
const byTable = new Map<string, number>();
for (const [k, t] of unscopedTenantStatements) if (!TENANT_SAFE_UNSCOPED.has(k)) byTable.set(t, (byTable.get(t) ?? 0) + 1);
if (process.argv.includes("--sql")) for (const [q, t] of unscopedTenantStatements) console.log(`${t}\t${q.slice(0, 230)}`);
if (process.argv.includes('--list')) for (const [t, n] of [...byTable].sort((x, y) => y[1] - x[1])) console.log(`${n}\t${t}`);
for (const c of crashes) console.log(`REWRITE_CRASH ${c}`);
const ok = count <= base.unscoped && crashes.length === 0;
console.log(`TENANT_SCOPE_AUDIT ${ok ? 'OK' : 'FAIL'} statements=${seen} unscoped=${count} baseline=${base.unscoped} tables=${byTable.size} rewrite_crashes=${crashes.length}`);
process.exit(ok ? 0 : 1);
