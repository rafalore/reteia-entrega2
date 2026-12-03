// GNORM CW9: Zero Blind Buttons census over the REAL route table (Hono app.routes, full mounted paths).
// Every mutating route (POST/PUT/PATCH/DELETE) falls in exactly one tier:
//   migrated        typed Co-Work action; the old route answers 409 use_cowork
//   gated           sensitive: HITL gate (propose -> human approves exact diff -> original handler once)
//   human_decision  approve/reject on review queues & agent workflows (they ARE the human decision)
//   mediated        every other /admin (and /advocacy) write: agent mediation middleware records intent + policy decision
//                   BEFORE the handler runs (risk tier low), result after (same trace)
//   machine_public  API-key clients, public site forms, webhooks, MCP transport: not UI buttons
//   exempt          auth (login/logout/2FA) and Co-Work's own routes
//   blind           anything else (must be 0 for a UI button; the count may only go DOWN)
// All tiers are blocked by the kill-switch when the agent is off.
// Usage: bun run scripts/cowork-ratchet.ts [--list] [--update]
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

process.env.NODE_ENV ||= 'test';
process.env.DATABASE_PATH ||= 'database/panel-test.db';
process.env.SESSION_SECRET ||= 'ratchet-only-session-secret-32-chars!!';
process.env.PANEL_ENCRYPTION_KEY ||= 'ratchet-only-encryption-key-32-chars!';
process.env.PANEL_LOG_SILENT ||= '1';
const { app } = await import('../src/index');
const { isGatedPath } = await import('../src/cowork/gate-paths');

const BASELINE = 'scripts/cowork-ratchet.baseline.json';
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const EXEMPT = /^\/admin\/(login|logout|setup-2fa|2fa\/stepup)$|^\/admin\/cowork\//;
const HUMAN_DECISION = /\/(approve|approve-admin|approve-reply|reject)$/;
const MACHINE_PUBLIC = /^\/(api\/|mcp(\/|$)|webhooks\/|track-view$|docs\/|embed|health)/;

// Routes whose handler refuses direct writes (409 use_cowork): static scan of the handler heads.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.ts$/.test(n) && !/\.test\.ts$/.test(n) ? [p] : [];
  });
}
const migratedPaths = new Set<string>();
for (const f of files('src')) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\.(post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g)) {
    // Only the handler body counts: from this registration to the next route registration.
    const rest = src.slice(m.index! + m[0].length);
    const next = rest.search(/\.(get|post|put|patch|delete|all)\(\s*['"`]/);
    const body = next < 0 ? rest : rest.slice(0, next);
    if (/problem\(c, 409, [^;]*code: 'use_cowork'/.test(body)) migratedPaths.add(m[2]!);
  }
}

const concrete = (p: string) => p.replace(/:([A-Za-z0-9_]+)(\{[^}]+\})?\??/g, '1').replace(/\*$/, 'x');
const counts: Record<string, number> = { migrated: 0, gated: 0, human_decision: 0, mediated: 0, machine_public: 0, exempt: 0, blind: 0 };
const blind: string[] = [];
const seen = new Set<string>();
for (const r of app.routes) {
  if (!MUTATING.has(r.method)) continue;
  const key = `${r.method} ${r.path}`;
  if (seen.has(key)) continue; // middleware stacks list a handler once per layer
  seen.add(key);
  const p = r.path;
  if (EXEMPT.test(p)) counts.exempt++;
  else if (migratedPaths.has(p)) counts.migrated++;
  else if (HUMAN_DECISION.test(p)) counts.human_decision++;
  // The gate is mounted on /admin/* and /advocacy/* only: a DELETE/PUT/PATCH elsewhere is not counted as gated.
  else if ((['DELETE', 'PUT', 'PATCH'].includes(r.method) && /^\/(admin|advocacy)\//.test(p)) || (r.method === 'POST' && isGatedPath(concrete(p)))) counts.gated++;
  else if (MACHINE_PUBLIC.test(p)) counts.machine_public++;
  else if (p.startsWith('/admin') || p.startsWith('/advocacy')) counts.mediated++;
  else { counts.blind++; blind.push(key); }
}

const base = (() => { try { return JSON.parse(readFileSync(BASELINE, 'utf8')).blind as number; } catch { return Infinity; } })();
if (process.argv.includes('--list')) for (const b of blind) console.log(b);
if (process.argv.includes('--update')) {
  if (counts.blind > base) { console.log(`COWORK_RATCHET FAIL cannot raise baseline ${base} -> ${counts.blind}`); process.exit(1); }
  writeFileSync(BASELINE, `${JSON.stringify({ blind: counts.blind }, null, 1)}\n`);
}
const ok = counts.blind <= base;
console.log(`COWORK_RATCHET ${ok ? 'OK' : 'FAIL'} blind=${counts.blind} baseline=${base === Infinity ? 'none' : base} ${Object.entries(counts).filter(([k]) => k !== 'blind').map(([k, v]) => `${k}=${v}`).join(' ')}`);
process.exit(ok ? 0 : 1);
