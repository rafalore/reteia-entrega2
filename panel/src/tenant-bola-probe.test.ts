/**
 * A280 / GNORM N47: CI cross-tenant (BOLA, OWASP API1:2023) probe for every resource.
 * Seeds two synthetic tenants with marked rows in EVERY table that has tenant_id (fixed ids), then,
 * with tenant A's session, requests every GET /admin route by B's ids and every list page.
 * A 200 whose body contains tenant B's marker fails the build.
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createUser, createSession } from './auth';
import { db } from './db';
import { app } from './index';
import { resetRateLimits } from './security';
import { runWithTenantScope } from './tenant-scope';

const A = 'bola-probe-a';
const B = 'bola-probe-b';
const IDS: Record<string, number[]> = { [A]: [990011, 990012], [B]: [990001, 990002] };
const MARK = (t: string) => `bola-probe-mark-${t}`;
type Col = { name: string; type: string; notnull: number; dflt_value: unknown; pk: number };
const seeded: Array<[string, number]> = [];

function seedTables(): void {
  const tables = (db.query("SELECT name FROM sqlite_master WHERE type='table' AND sql LIKE '%tenant_id%'").all() as { name: string }[])
    .map((r) => r.name).filter((n) => !['tenants', 'users'].includes(n));
  for (let pass = 0; pass < 3; pass++) {
    for (const name of tables) {
      const cols = db.query(`PRAGMA table_info("${name}")`).all() as Col[];
      const idCol = cols.find((c) => c.name === 'id' && c.pk && /INT/i.test(c.type));
      if (!idCol || !cols.some((c) => c.name === 'tenant_id')) continue;
      const need = cols.filter((c) => c.name === 'id' || c.name === 'tenant_id' || (c.notnull && c.dflt_value === null && !c.pk));
      for (const t of [A, B]) {
        for (const id of IDS[t]) {
          if (db.query(`SELECT 1 FROM "${name}" WHERE id = ?`).get(id)) continue;
          const vals = need.map((c) => (c.name === 'id' ? id : c.name === 'tenant_id' ? t : /INT|REAL|NUM/i.test(c.type) ? 0 : `${MARK(t)}-${c.name}`));
          try {
            runWithTenantScope(t, () => db.prepare(`INSERT INTO "${name}" (${need.map((c) => `"${c.name}"`).join(',')}) VALUES (${need.map(() => '?').join(',')})`).run(...(vals as never[])));
            seeded.push([name, id]);
          } catch { /* FK/CHECK constraint: retried in the next pass, else left unseeded */ }
        }
      }
    }
  }
}

describe('A280 cross-tenant probe: tenant A never sees tenant B data (GNORM N47)', () => {
  let cookie = '';
  beforeAll(async () => {
    for (const t of [A, B]) db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING').run(t, t, t);
    const user = await createUser('bola-probe-a-editor', 'TestPass1234!!!', 'editor', undefined, true, A);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run('JBSWY3DPEHPK3PXP', user.id);
    cookie = `session=${(await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as never)).session}`;
    seedTables();
  });
  afterAll(() => {
    for (const [name, id] of seeded) db.prepare(`DELETE FROM "${name}" WHERE id = ?`).run(id);
    db.prepare("DELETE FROM users WHERE username = 'bola-probe-a-editor'").run();
  });

  it('seeds a meaningful share of the tenant tables', () => {
    expect(new Set(seeded.map(([n]) => n)).size).toBeGreaterThan(50);
  });

  it('no GET route by id or list page returns tenant B rows to tenant A', async () => {
    const paths = new Set<string>();
    for (const r of (app as unknown as { routes: Array<{ method: string; path: string }> }).routes) {
      // 1013 residual 2: export/download/csv by id are probed too (only long-lived streams are skipped);
      // multi-param routes get every param set to tenant B's ids.
      if (r.method !== 'GET' || !r.path.startsWith('/admin') || /\*|logout|stream|sse|events/.test(r.path)) continue;
      const params = r.path.match(/:\w+(?:\{[^}]*\})?\??/g) ?? [];
      if (params.length === 0) paths.add(r.path);
      else for (const id of IDS[B]) paths.add(params.reduce((acc, prm) => acc.replace(prm, String(id)), r.path));
    }
    const leaks: string[] = [];
    for (const p of paths) {
      resetRateLimits();
      const res = await app.request(p, { headers: { Cookie: cookie } });
      if (res.status === 200 && (await res.text()).includes(MARK(B))) leaks.push(p);
    }
    expect(paths.size).toBeGreaterThan(200);
    expect(leaks).toEqual([]);
  }, 120_000);
});
