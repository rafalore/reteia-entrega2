import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createUser, createSession } from './auth';
import { db, maskSql, unscopedTenantStatements, createImageConfig, deleteImageConfig, updateImageConfigSortOrder } from './db';
import { app } from './index';
import { runWithTenantScope, wasCrossTenantDenied } from './tenant-scope';

const TENANT_A = 'tenant-a';
const TENANT_B = 'tenant-b';
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

function _unusedInsertDraft(tenantId: string, title: string): number {
  const res = db.prepare(
    "INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES (?, ?, 'post', 'pending', ?)"
  ).run(title, `Contenido de ${title}`, tenantId);
  return Number(res.lastInsertRowid);
}

describe('IDOR cross-tenant por id en db.ts (GNORM N35)', () => {
  let sessionA = '';
  let csrfA = '';
  let sessionOwner = '';
  let draftA = 0;
  let draftB = 0;

  // GET y POST comparten cookie de sesión; las mutaciones agregan el par
  // csrf_token (cookie) + x-csrf-token (header) que exige csrfMiddleware.
  const getHeaders = () => ({ Cookie: `session=${sessionA}` });
  const mutate = (method: string, path: string, body?: BodyInit) =>
    app.request(path, {
      method,
      headers: {
        Cookie: `session=${sessionA}; csrf_token=${csrfA}`,
        'x-csrf-token': csrfA,
      },
      body: body ?? new FormData(),
    });

  afterAll(() => { delete process.env.PANEL_TENANT_STRICT_READS; });
  beforeAll(async () => {
    delete process.env.PANEL_TENANT_STRICT_READS; // default = strict
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-a', 'Tenant A', 'tenant-a') ON CONFLICT(slug) DO NOTHING").run();
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-b', 'Tenant B', 'tenant-b') ON CONFLICT(slug) DO NOTHING").run();

    // Owner primero: en una base de prueba vacía el primer usuario es id=1 y
    // ese id es el que opera sin tenant. Si userA ocupara el id=1 quedaría
    // convertido en owner por el UPDATE de abajo y el scope dejaría de probarse.
    db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'n35-owner', 'hash', ?, 'admin', NULL) ON CONFLICT(id) DO NOTHING").run(TOTP_SECRET);
    db.prepare('UPDATE users SET tenant_id = NULL, totp_secret = ? WHERE id = 1').run(TOTP_SECRET);
    const owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    sessionOwner = (await createSession(owner)).session;

    // Permisos que las rutas mutantes exigen y que el seed de roles no trae.
    const { getRoleByName, getPermissionByName } = await import('./rbac');
    const adminRole = getRoleByName('admin');
    const perms: Array<[string, string, string, string]> = [
      ['email.send', 'Enviar email', 'email', 'send'],
      ['wordpress.publish', 'Publicar en WordPress', 'wordpress', 'publish'],
      ['posts.view', 'Ver posts', 'posts', 'view'],
    ];
    for (const [name, desc, res, act] of perms) {
      db.prepare('INSERT INTO permissions (name, description, resource, action) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO NOTHING').run(name, desc, res, act);
      const perm = getPermissionByName(name);
      if (adminRole && perm) {
        db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(adminRole.id, perm.id);
      }
    }
    // El owner se inserta a mano (no por createUser): hay que darle su rol en
    // user_roles o hasAnyPermission no le resuelve ningun permiso (403).
    if (adminRole) {
      db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (1, ?)').run(adminRole.id);
    }

    const userA = await createUser('n35-user-a', 'TestPass1234!!!', 'admin', undefined, true, TENANT_A);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, userA.id);
    const sA = await createSession(userA);
    sessionA = sA.session;
    csrfA = sA.csrf;

    for (const [table, sql] of SEED) ids[table] = Number(db.prepare(sql).run().lastInsertRowid);
  });

  // Cuentas sociales de tenant B: el detalle por id no debe verse desde tenant A.
  const SEED: Array<[string, string]> = [
    ['twitter', "INSERT INTO twitter_accounts (name, username, access_token, status, tenant_id) VALUES ('N35-B-TW', 'n35b', 'tok', 'active', 'tenant-b')"],
  ];
  const ids: Record<string, number> = {};

  it('tenant A no ve el detalle de la cuenta de X de tenant B (404, sin datos)', async () => {
    const res = await app.request(`/admin/twitter/${ids.twitter}`, { headers: getHeaders() });
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('N35-B-TW');
  });

  it('el dueño sigue viendo la cuenta (sin filtro de tenant)', async () => {
    const res = await app.request(`/admin/twitter/${ids.twitter}`, { headers: { Cookie: `session=${sessionOwner}` } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('N35-B-TW');
  });

  it('db.ts: getter por id filtra por el tenant del request y no filtra fuera de un request', async () => {
    const { runWithTenantScope } = await import('./tenant-scope');
    const { getTwitterAccountById } = await import('./db');
    expect(runWithTenantScope('tenant-a', () => getTwitterAccountById(ids.twitter))).toBeFalsy();
    expect(runWithTenantScope('tenant-b', () => getTwitterAccountById(ids.twitter))?.name).toBe('N35-B-TW');
    expect(getTwitterAccountById(ids.twitter)?.name).toBe('N35-B-TW');
  });
});

describe('PANEL_TENANT_STRICT_READS=0 (opt-out de emergencia)', () => {
  it('con opt-out el getter no filtra por tenant', async () => {
    process.env.PANEL_TENANT_STRICT_READS = '0';
    const { runWithTenantScope } = await import('./tenant-scope');
    const { getTwitterAccountById } = await import('./db');
    const id = Number(db.prepare("INSERT INTO twitter_accounts (name, username, access_token, status, tenant_id) VALUES ('N35-OFF', 'n35off', 'tok', 'active', 'tenant-b')").run().lastInsertRowid);
    expect(runWithTenantScope('tenant-a', () => getTwitterAccountById(id))?.name).toBe('N35-OFF');
    // 1013 R19 test-gap: in production the opt-out is IGNORED (read scoping cannot be switched off by config).
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try { expect(runWithTenantScope('tenant-a', () => getTwitterAccountById(id)) ?? null).toBeNull(); }
    finally { process.env.NODE_ENV = prevEnv; delete process.env.PANEL_TENANT_STRICT_READS; }
  });
});

describe('GNORM N35 fases 2-3: insert estampa tenant, update/delete por id con alcance', () => {
  it('insert dentro de un request guarda el tenant del request', async () => {
    const { runWithTenantScope } = await import('./tenant-scope');
    const id = runWithTenantScope('tenant-a', () => Number(db.prepare("INSERT INTO twitter_accounts (name, username, access_token, status) VALUES ('N35-INS', 'n35ins', 'tok', 'active')").run().lastInsertRowid));
    expect((db.prepare('SELECT tenant_id FROM twitter_accounts WHERE id = ?').get(id) as { tenant_id: string }).tenant_id).toBe('tenant-a');
    const outside = Number(db.prepare("INSERT INTO twitter_accounts (name, username, access_token, status) VALUES ('N35-INS2', 'n35ins2', 'tok', 'active')").run().lastInsertRowid);
    expect((db.prepare('SELECT tenant_id FROM twitter_accounts WHERE id = ?').get(outside) as { tenant_id: string }).tenant_id).toBe('default');
  });
  it('update/delete por id no tocan filas de otro tenant; el dueño sí', async () => {
    const { runWithTenantScope } = await import('./tenant-scope');
    const id = Number(db.prepare("INSERT INTO twitter_accounts (name, username, access_token, status, tenant_id) VALUES ('N35-MUT', 'n35mut', 'tok', 'active', 'tenant-b')").run().lastInsertRowid);
    const upd = runWithTenantScope('tenant-a', () => db.prepare("UPDATE twitter_accounts SET name = 'HACKED' WHERE id = ?").run(id));
    expect(upd.changes).toBe(0);
    const del = runWithTenantScope('tenant-a', () => db.prepare('DELETE FROM twitter_accounts WHERE id = ?').run(id));
    expect(del.changes).toBe(0);
    expect((db.prepare('SELECT name FROM twitter_accounts WHERE id = ?').get(id) as { name: string }).name).toBe('N35-MUT');
    expect(runWithTenantScope('tenant-b', () => db.prepare("UPDATE twitter_accounts SET name = 'B-OK' WHERE id = ?").run(id)).changes).toBe(1);
    expect(runWithTenantScope(null, () => db.prepare('DELETE FROM twitter_accounts WHERE id = ?').run(id)).changes).toBe(1);
  });
});

describe('GNORM N36: SELECT por id fuera de db.ts también con alcance', () => {
  it('lectura inline por id de otro tenant devuelve vacío; mismo tenant y dueño la ven', async () => {
    const { runWithTenantScope } = await import('./tenant-scope');
    const id = Number(db.prepare("INSERT INTO twitter_accounts (name, username, access_token, status, tenant_id) VALUES ('N36-B', 'n36b', 'tok', 'active', 'tenant-b')").run().lastInsertRowid);
    const read = () => db.prepare('SELECT name FROM twitter_accounts WHERE id = ?').get(id) as { name: string } | null;
    expect(runWithTenantScope('tenant-a', read)).toBeFalsy();
    expect(runWithTenantScope('tenant-b', read)?.name).toBe('N36-B');
    expect(runWithTenantScope(null, read)?.name).toBe('N36-B');
    expect(read()?.name).toBe('N36-B');
  });
});

describe('GNORM N36 r2: variantes de SQL por id (hallazgos kimi)', () => {
  it('proyección con tenant_id, AND extra, ORDER BY, LIMIT ?, values/iterate; named params fallan cerrado', async () => {
    const { runWithTenantScope } = await import('./tenant-scope');
    const id = Number(db.prepare("INSERT INTO twitter_accounts (name, username, access_token, status, tenant_id) VALUES ('N36R2', 'n36r2', 'tok', 'active', 'tenant-b')").run().lastInsertRowid);
    const asA = <T>(fn: () => T) => runWithTenantScope('tenant-a', fn);
    const asB = <T>(fn: () => T) => runWithTenantScope('tenant-b', fn);
    expect(asA(() => db.prepare('SELECT id, tenant_id FROM twitter_accounts WHERE id = ?').get(id))).toBeFalsy();
    expect(asA(() => db.prepare("SELECT name FROM twitter_accounts WHERE id = ? AND status = ?").get(id, 'active'))).toBeFalsy();
    expect((asB(() => db.prepare("SELECT name FROM twitter_accounts WHERE id = ? AND status = ?").get(id, 'active')) as { name: string }).name).toBe('N36R2');
    expect(asA(() => db.prepare('SELECT name FROM twitter_accounts WHERE id = ? ORDER BY id LIMIT ?').all(id, 5))).toEqual([]);
    expect((asB(() => db.prepare('SELECT name FROM twitter_accounts WHERE id = ? ORDER BY id LIMIT ?').all(id, 5)) as unknown[]).length).toBe(1);
    expect(asA(() => db.prepare('SELECT name FROM "twitter_accounts" WHERE id = ? LIMIT 1 OFFSET 0').get(id))).toBeFalsy();
    expect(asA(() => db.prepare('SELECT name FROM twitter_accounts WHERE id = ?').values(id))).toEqual([]);
    expect(asA(() => [...db.prepare('SELECT name FROM twitter_accounts WHERE id = ?').iterate(id)])).toEqual([]);
    expect(() => asA(() => db.prepare('SELECT name FROM twitter_accounts WHERE id = ?').get({ 1: id } as never))).toThrow();
    expect(asA(() => db.prepare("UPDATE twitter_accounts SET status = 'x' WHERE id = ? AND status = ?").run(id, 'active')).changes).toBe(0);
  });
});

describe('list/bulk tenant scoping (GNORM N39, A268 BOLA self-test)', () => {
  const inA = <T>(fn: () => T): T => runWithTenantScope('tenant-a', fn);
  let a = 0; let b = 0;
  beforeAll(() => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-a', 'Tenant A', 'tenant-a') ON CONFLICT(slug) DO NOTHING").run();
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-b', 'Tenant B', 'tenant-b') ON CONFLICT(slug) DO NOTHING").run();
    a = Number(db.prepare("INSERT INTO twitter_accounts (name, username, access_token, status, tenant_id) VALUES ('N39-A', 'n39a', 'tok', 'active', 'tenant-a')").run().lastInsertRowid);
    b = Number(db.prepare("INSERT INTO twitter_accounts (name, username, access_token, status, tenant_id) VALUES ('N39-B', 'n39b', 'tok', 'active', 'tenant-b')").run().lastInsertRowid);
  });
  afterAll(() => { db.prepare("DELETE FROM twitter_accounts WHERE name LIKE 'N39-%'").run(); });
  const names = (sql: string, ...p: unknown[]) =>
    inA(() => (db.prepare(sql).all(...(p as never[])) as { name: string }[]).map((r) => r.name).filter((n) => n.startsWith('N39-')));

  it('list without WHERE, with WHERE, ORDER BY / LIMIT tails only see the request tenant', () => {
    expect(names('SELECT * FROM twitter_accounts')).toEqual(['N39-A']);
    expect(names("SELECT name FROM twitter_accounts WHERE status = ? OR status = 'x' ORDER BY id LIMIT ?", 'active', 100)).toEqual(['N39-A']);
    expect(names('SELECT name, tenant_id FROM "main"."twitter_accounts" WHERE status = ?', 'active')).toEqual(['N39-A']);
    expect(names('SELECT name FROM `TWITTER_ACCOUNTS`')).toEqual(['N39-A']);
  });
  it('literals and comments never steer the rewrite (keywords, ?, tenant_id inside strings)', () => {
    expect(names("SELECT name, '?' AS q FROM twitter_accounts WHERE status = ? AND name <> 'order by tenant_id limit' -- join ?\n", 'active')).toEqual(['N39-A']);
    expect(names("SELECT name FROM twitter_accounts /* union select */ WHERE name LIKE 'N39-%'")).toEqual(['N39-A']);
  });
  it('JOIN: the driving table is scoped through its alias (GNORM N42)', () => {
    expect(names('SELECT t.name AS name FROM twitter_accounts t LEFT JOIN tenants x ON x.id = t.name ORDER BY t.id')).toEqual(['N39-A']);
    expect([...new Set(names('SELECT twitter_accounts.name AS name FROM twitter_accounts JOIN tenants ON 1 = 1 WHERE tenants.id = ? OR 1 = 1', 'tenant-a'))]).toEqual(['N39-A']);
  });
  it('alias shapes, params inside sub-SELECTs and correlated sub-SELECTs keep order and scope (GNORM N42)', () => {
    expect(names('SELECT twitter_accounts.name AS name FROM twitter_accounts LEFT JOIN tenants ON tenants.id = twitter_accounts.name')).toEqual(['N39-A']);
    expect(names('SELECT x.name AS name FROM twitter_accounts AS x LEFT JOIN tenants t ON t.id = x.name WHERE x.status = ?', 'active')).toEqual(['N39-A']);
    expect(names("SELECT name, (SELECT COUNT(*) FROM tenants WHERE id = ?) AS c FROM twitter_accounts WHERE name IN (SELECT name FROM twitter_accounts WHERE status = ?) AND status = ?", 'tenant-b', 'active', 'active')).toEqual(['N39-A']);
    expect(names('SELECT o.name AS name FROM twitter_accounts o WHERE EXISTS (SELECT 1 FROM twitter_accounts i WHERE i.id = o.id AND i.status = ?)', 'active')).toEqual(['N39-A']);
  });
  it('bulk UPDATE/DELETE without by-id only touch the request tenant', () => {
    expect(inA(() => db.prepare("UPDATE twitter_accounts SET status = ? WHERE name LIKE 'N39-%'").run('inactive')).changes).toBe(1);
    expect((db.prepare('SELECT status FROM twitter_accounts WHERE id = ?').get(b) as { status: string }).status).toBe('active');
    expect(inA(() => db.prepare("DELETE FROM twitter_accounts WHERE name = 'N39-B'").run()).changes).toBe(0);
  });
  it('owner / background scope (null) is unchanged; WHERE tenant_id = ? is left to the caller', () => {
    expect((db.prepare("SELECT name FROM twitter_accounts WHERE name LIKE 'N39-%' ORDER BY id").all() as { name: string }[]).map((r) => r.name)).toEqual(['N39-A', 'N39-B']);
    expect(names('SELECT name FROM twitter_accounts WHERE tenant_id = ?', 'tenant-b')).toEqual(['N39-B']);
    expect(a).toBeGreaterThan(0);
  });
  it('unsupported shapes are recorded for the audit ratchet, not rewritten', () => {
    db.prepare('SELECT name FROM twitter_accounts UNION ALL SELECT name FROM tenants');
    expect([...unscopedTenantStatements.values()]).toContain('twitter_accounts');
    expect(maskSql("a 'b''c' \"d\" -- e")).toHaveLength("a 'b''c' \"d\" -- e".length);
  });
});

describe('unscopable shapes fail closed in a tenant request (1013 residual 1)', () => {
  it('1013 R19 #2/#3: OR next to a caller tenant predicate and quoted table names fail closed for a tenant', () => {
    const orSql = 'SELECT name FROM twitter_accounts WHERE id = ? OR tenant_id IS NULL';
    expect(() => runWithTenantScope('tenant-b', () => db.prepare(orSql).all(1))).toThrow(/fail-closed/);
    const quoted = 'SELECT name FROM "twitter_accounts" ORDER BY name'; // (by-id quoted forms are already scoped by scopeById)
    const rows = runWithTenantScope('tenant-b', () => db.prepare(quoted).all()) as { name: string }[];
    const own = (db.prepare("SELECT COUNT(*) n FROM twitter_accounts WHERE tenant_id = 'tenant-b'").get() as { n: number }).n;
    expect(rows.length).toBe(own); // quoted table name is still tenant-scoped (maskSql unquotes identifiers)
    // canonical owner-or-tenant form stays allowed
    expect(() => runWithTenantScope('tenant-b', () => db.prepare('SELECT name FROM twitter_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').all(1, 'tenant-b', 'tenant-b'))).not.toThrow();
  });
  it('UNION on a tenant table throws for a tenant, runs for the owner', () => {
    const sql = 'SELECT name FROM twitter_accounts UNION ALL SELECT name FROM tenants WHERE 1 = 0';
    expect(() => runWithTenantScope('tenant-b', () => db.prepare(sql).all())).toThrow(/fail-closed/);
    expect(() => runWithTenantScope(null, () => db.prepare(sql).all())).not.toThrow();
  });
});

describe('UPDATE ... FROM is recorded, never rewritten as single-table (GNORM N39 review r2)', () => {
  it('records the statement', () => {
    db.prepare('UPDATE twitter_accounts SET status = tenants.status FROM tenants WHERE tenants.id = twitter_accounts.name AND twitter_accounts.id = 0');
    expect([...unscopedTenantStatements.keys()].some((k) => k.startsWith('UPDATE twitter_accounts SET status = tenants.status FROM'))).toBe(true);
  });
});

describe('cross-tenant write by id answers 404, not a silent redirect (GNORM N54)', () => {
  let cookie = ''; let csrf = ''; let draftB = 0; let draftA = 0; let pubA = 0; let pubB = 0;
  beforeAll(async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-a', 'Tenant A', 'tenant-a') ON CONFLICT(slug) DO NOTHING").run();
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-b', 'Tenant B', 'tenant-b') ON CONFLICT(slug) DO NOTHING").run();
    const u = await createUser('n54-a-admin', 'TestPass1234!!!', 'admin', undefined, true, 'tenant-a');
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run('JBSWY3DPEHPK3PXP', u.id);
    const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id) as never);
    cookie = `session=${s.session}; csrf_token=${s.csrf}`; csrf = s.csrf;
    draftB = Number(db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('N54-B', 'x', 'post', 'pending', 'tenant-b')").run().lastInsertRowid);
    draftA = Number(db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('N54-A', 'x', 'post', 'pending', 'tenant-a')").run().lastInsertRowid);
    // GNORM CW9: /admin/review/:id/delete moved to Co-Work; the by-id write probe now uses a still-legacy
    // by-id route (publications delete) so the data-layer 404 property keeps its coverage.
    pubB = Number(db.prepare("INSERT INTO publications (draft_id, channel, status, tenant_id) VALUES (?, 'blog', 'pending', 'tenant-b')").run(draftB).lastInsertRowid);
    pubA = Number(db.prepare("INSERT INTO publications (draft_id, channel, status, tenant_id) VALUES (?, 'blog', 'pending', 'tenant-a')").run(draftA).lastInsertRowid);
  });
  afterAll(() => {
    db.prepare('DELETE FROM publications WHERE id IN (?, ?)').run(pubA, pubB);
    db.prepare("DELETE FROM drafts WHERE title IN ('N54-A', 'N54-B')").run();
    db.prepare("DELETE FROM users WHERE username = 'n54-a-admin'").run();
  });
  const del = (id: number) => app.request(`/admin/publications/${id}/delete`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf }, body: new FormData() });
  it('A deleting B publication -> 404 and the row survives', async () => {
    expect((await del(pubB)).status).toBe(404);
    expect(db.prepare('SELECT 1 FROM publications WHERE id = ?').get(pubB)).toBeTruthy();
  });
  it('a missing id answers the same 404 (no existence oracle)', async () => {
    expect((await del(987654321)).status).toBe(404);
  });
  it('Co-Work path: A proposing to delete B draft -> 404 and the row survives', async () => {
    const r = await app.request('/admin/cowork/intent', { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' },
      body: JSON.stringify({ intent: { selected_ids: [String(draftB)], current_view: 'review', human_intent: 'eliminar borrador' }, action: 'draft.delete', args: { ids: [draftB] } }) });
    expect(r.status).toBe(404);
    expect(db.prepare('SELECT 1 FROM drafts WHERE id = ?').get(draftB)).toBeTruthy();
  });
  it('an own-row write that matches 0 rows for another reason keeps the handler response', () => {
    const r = runWithTenantScope('tenant-a', () => db.prepare("UPDATE drafts SET status = 'x' WHERE id = ? AND status = 'no-such'").run(draftA));
    expect(r.changes).toBe(0);
    expect(runWithTenantScope('tenant-a', () => { db.prepare("UPDATE drafts SET status = 'x' WHERE id = ? AND status = 'no-such'").run(draftA); return wasCrossTenantDenied(); })).toBe(false);
  });
  it('A deleting its own publication -> HITL card, approval runs the original handler, row gone', async () => {
    const card = await app.request(`/admin/publications/${pubA}/delete`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, accept: 'application/json' }, body: new FormData() });
    expect(card.status).toBe(202);
    const j = await card.json();
    const fd = new FormData(); fd.set('diff_sha256', j.diff_sha256);
    const ok = await app.request(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm-form`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf }, body: fd, redirect: 'manual' });
    expect(ok.status).toBe(302);
    expect(db.prepare('SELECT 1 FROM publications WHERE id = ?').get(pubA)).toBeFalsy();
  });
});

// 1013 white-box (image_configs delete / is_default reset / sort order / insert tenant)
const A = 'imgcfg-tenant-a';
const B = 'imgcfg-tenant-b';
const row = (id: number) => db.prepare('SELECT id, tenant_id, is_default, sort_order FROM image_configs WHERE id = ?').get(id) as
  { id: number; tenant_id: string; is_default: number; sort_order: number } | null;

describe('image_configs tenant isolation (1013 white-box)', () => {
  const a = runWithTenantScope(A, () => createImageConfig('openai', 'a-cfg', 'dall-e-3', undefined, undefined, undefined, undefined, true));
  const b = runWithTenantScope(B, () => createImageConfig('openai', 'b-cfg', 'dall-e-3', undefined, undefined, undefined, undefined, true));

  it('INSERT stamps the ambient tenant', () => {
    expect(row(a.id)?.tenant_id).toBe(A);
    expect(row(b.id)?.tenant_id).toBe(B);
  });

  it('setting a default in tenant B does not clear tenant A default', () => {
    expect(row(a.id)?.is_default).toBe(1);
    expect(row(b.id)?.is_default).toBe(1);
  });

  it('sort order update from another tenant is a no-op', () => {
    const before = row(a.id)?.sort_order;
    runWithTenantScope(B, () => updateImageConfigSortOrder(a.id, 999));
    expect(row(a.id)?.sort_order).toBe(before);
  });

  it('delete from another tenant is a no-op; own delete works', () => {
    runWithTenantScope(B, () => deleteImageConfig(a.id));
    expect(row(a.id)).toBeTruthy();
    runWithTenantScope(A, () => deleteImageConfig(a.id));
    runWithTenantScope(B, () => deleteImageConfig(b.id));
    expect(row(a.id)).toBeFalsy();
    expect(row(b.id)).toBeFalsy();
  });
});
