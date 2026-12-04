// GNORM CW9: Zero Blind Buttons census over the REAL route table (Hono app.routes, full mounted paths).
// Every mutating route (POST/PUT/PATCH/DELETE) falls in exactly one tier:
//   migrated        typed Co-Work action; the old route answers 409 use_cowork
//   gated           sensitive: HITL gate (propose -> human approves exact diff -> original handler once)
//   human_decision  approve/reject on review queues & agent workflows (they ARE the human decision)
//   mediated        /admin|/advocacy POST in a NAMED low-risk write class (gate-paths.ts LOW_RISK_WRITE_CLASSES):
//                   the MCP tool cowork.mediate_write decides BEFORE the handler runs (class + redacted payload
//                   in the trace), result after (same trace)
//   hitl_gated      /admin|/advocacy POST in no named class: the HITL gate catches it (fail-closed, exact diff)
//   machine_public  API-key clients, public site forms, webhooks, MCP transport: not UI buttons
//   exempt          auth (login/logout/2FA) and Co-Work's own routes
//   blind           anything else (must be 0 for a UI button; the count may only go DOWN)
// All tiers are blocked by the kill-switch when the agent is off.
// Usage: bun run scripts/cowork-ratchet.ts [--list] [--classes] [--update] [--table <file.md>]
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

process.env.NODE_ENV ||= 'test';
process.env.DATABASE_PATH ||= 'database/panel-test.db';
process.env.SESSION_SECRET ||= 'ratchet-only-session-secret-32-chars!!';
process.env.PANEL_ENCRYPTION_KEY ||= 'ratchet-only-encryption-key-32-chars!';
process.env.PANEL_LOG_SILENT ||= '1';
const { app } = await import('../src/index');
const { isGatedPath, classifyWrite } = await import('../src/cowork/gate-paths');
const { AGENT_OFF_ALLOWED } = await import('../src/agent-killswitch');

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
// GET handlers whose body writes (SQL mutation or .run()): GETs are exempt from the gate, so they must not persist.
const getWrite: string[] = [];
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

for (const f of files('src')) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\.get\(\s*['"`](\/[^'"`]+)['"`]/g)) {
    const rest = src.slice(m.index! + m[0].length);
    // Boundary = next ROUTE registration (path starts with '/'), never searchParams.get('q') / stmt.get('x') (kimi).
    const next = rest.search(/\.(get|post|put|patch|delete|all)\(\s*['"`]\//);
    const body = next < 0 ? rest : rest.slice(0, next);
    if (/\b(?:(?:INSERT\s+(?:OR\s+\w+\s+)?|REPLACE\s+)INTO|UPDATE\s+(?:OR\s+\w+\s+)?\w+\s+SET|DELETE\s+FROM)\b|\.run\(/i.test(body)) getWrite.push(`GET ${m[1]} (${f})`);
  }
}

const concrete = (p: string) => p.replace(/:([A-Za-z0-9_]+)(\{[^}]+\})?\??/g, '1').replace(/\*$/, 'x');
const counts: Record<string, number> = { migrated: 0, gated: 0, human_decision: 0, mediated: 0, hitl_gated: 0, machine_public: 0, exempt: 0, blind: 0 };
const perClass: Record<string, number> = {};
const blind: string[] = [];
const seen = new Set<string>();
const rows: string[] = [];
const E2: Record<string, string> = { migrated: 'typed Co-Work action (cowork.propose -> HITL diff -> confirm); legacy route answers 409', gated: 'HITL gate: proposal + exact diff, human approves, original handler once', human_decision: 'is the human decision (approve/reject)', mediated: 'MCP tool cowork.mediate_write before the handler', hitl_gated: 'HITL gate (unmapped write, fail-closed)', machine_public: 'not a UI button (API key / webhook / MCP transport)', exempt: 'auth or Co-Work own route' };
for (const r of app.routes) {
  if (!MUTATING.has(r.method)) continue;
  const key = `${r.method} ${r.path}`;
  if (seen.has(key)) continue; // middleware stacks list a handler once per layer
  seen.add(key);
  const p = r.path;
  const before = { ...counts };
  if (EXEMPT.test(p)) counts.exempt++;
  else if (migratedPaths.has(p)) counts.migrated++;
  // The gate is mounted on /admin/* and /advocacy/* only: a DELETE/PUT/PATCH elsewhere is not counted as gated.
  // Gated is checked before human_decision: an approve route with an external effect is gated (kimi r2).
  else if ((['DELETE', 'PUT', 'PATCH'].includes(r.method) && /^\/(admin|advocacy)\//.test(p)) || (r.method === 'POST' && isGatedPath(concrete(p)))) counts.gated++;
  else if (HUMAN_DECISION.test(p)) counts.human_decision++;
  else if (classifyWrite(r.method, concrete(p)).tier === 'mediated') { const w = classifyWrite(r.method, concrete(p)); counts.mediated++; perClass[w.class] = (perClass[w.class] ?? 0) + 1; }
  else if (MACHINE_PUBLIC.test(p)) counts.machine_public++;
  else {
    // Only a named low-risk class counts as mediated; an unmapped panel write is caught by the HITL gate.
    const w = classifyWrite(r.method, concrete(p));
    if (w.tier === 'mediated') { counts.mediated++; perClass[w.class] = (perClass[w.class] ?? 0) + 1; }
    else if (w.tier === 'hitl') { counts.hitl_gated++; perClass[`hitl:${w.class}`] = (perClass[`hitl:${w.class}`] ?? 0) + 1; }
    else { counts.blind++; blind.push(key); }
  }
  const tier = Object.keys(counts).find((k) => counts[k] !== before[k])!;
  const cls = tier === 'mediated' || tier === 'hitl_gated' ? ` (${classifyWrite(r.method, concrete(p)).class})` : '';
  rows.push(`| \`${r.method} ${p}\` | ${tier}${cls} | ${E2[tier] ?? 'BLIND'} | ${AGENT_OFF_ALLOWED.some((re) => re.test(concrete(p))) ? 'allowed (auth / kill-switch toggle only)' : '503 agent_disabled (kill-switch)'} |`);
}

const baseJson = (() => { try { return JSON.parse(readFileSync(BASELINE, 'utf8')) as { blind?: number; get_write?: number }; } catch { return {} as { blind?: number; get_write?: number }; } })();
const base = baseJson.blind ?? Infinity;
const baseGw = baseJson.get_write ?? Infinity;
if (process.argv.includes('--list')) { for (const b of blind) console.log(b); for (const g of getWrite) console.log(g); }
if (process.argv.includes('--classes')) for (const [k, v] of Object.entries(perClass).sort()) console.log(`class ${k}=${v}`);
const tableAt = process.argv.indexOf('--table');
if (tableAt > 0) writeFileSync(process.argv[tableAt + 1]!, `# E1 blind-button audit (generated by scripts/cowork-ratchet.ts --table)\n\nEvery mutating route of the Entrega 1 panel (E1 endpoint), the Entrega 2 path it now takes (E2) and what happens with the agent/MCP off.\n\n| E1 endpoint (UI action) | E2 tier | E2 path | MCP/agent off |\n|---|---|---|---|\n${rows.join('\n')}\n`);
if (process.argv.includes('--update')) {
  if (counts.blind > base) { console.log(`COWORK_RATCHET FAIL cannot raise baseline ${base} -> ${counts.blind}`); process.exit(1); }
  if (getWrite.length > baseGw) { console.log(`COWORK_RATCHET FAIL cannot raise get_write baseline ${baseGw} -> ${getWrite.length}`); process.exit(1); }
  writeFileSync(BASELINE, `${JSON.stringify({ blind: counts.blind, get_write: getWrite.length }, null, 1)}\n`);
}
const ok = counts.blind <= base && getWrite.length <= baseGw;
console.log(`COWORK_RATCHET ${ok ? 'OK' : 'FAIL'} blind=${counts.blind} baseline=${base === Infinity ? 'none' : base} get_write=${getWrite.length} get_write_baseline=${baseGw === Infinity ? 'none' : baseGw} ${Object.entries(counts).filter(([k]) => k !== 'blind').map(([k, v]) => `${k}=${v}`).join(' ')}`);
process.exit(ok ? 0 : 1);
