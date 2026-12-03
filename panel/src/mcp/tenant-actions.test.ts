/*
 * tenant-actions.test.ts - Tests de las tools MCP de accion del canal MCP
 * inverso Odoo -> Reteia (slice S11: tenant.enable, tenant.set_plan,
 * tenant.suspend) y del argumento tenant_ref de entitlements.get.
 *
 * Cubre:
 *   - enable: reactiva un tenant existente, acuña slug opaco único y crea
 *     tenant cuando no viene tenant_ref, y da 404 con tenant_ref inexistente.
 *   - set_plan: upsert del snapshot conservando el status del tenant.
 *   - suspend: reason 'debt' -> suspended_debt, otro motivo ->
 *     suspended_voluntary, conserva plan/flags previos; sin snapshot previo
 *     plan 'none' + flags del tier gratis; PROHIBIDO suspender 'default' (409).
 *   - Idempotencia: replay (mismo key+hash) -> 409 idempotent_replay con el
 *     resultado original y sin reejecutar la accion; mismo key con otro hash
 *     -> 409 idempotency_conflict. Auditoria: una sola fila por ejecucion.
 *   - entitlements.get con tenant_ref (HTTP): shape v1 extendido desde el
 *     registro local, 404 para slug desconocido, 403 para scope tenant.
 *   - Scope tenant (no owner): tenant.enable bloqueada con 403 (allowlist).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { Database } from 'bun:sqlite';
import {
  executeTenantEnable,
  executeTenantSetPlan,
  executeTenantSuspend,
  type TenantActionResult,
} from './tenant-actions';
import { TENANT_SLUG_RE, getTenant, setTenantStatus } from '../tenants';
import { FREE_TIER_FLAGS, planDefaultFlags } from '../entitlements';
import { db } from '../db';
import { createMcpServer } from './server';

/**
 * Base en memoria con el mismo schema de tenants/entitlement_snapshots que
 * scripts/migrate.ts, mas las tablas de idempotencia y auditoria del slice S11
 * (mismo patron que src/tenants.test.ts).
 */
function memDb(): Database {
  const mem = new Database(':memory:');
  mem.exec(`
    CREATE TABLE tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      partner_id TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO tenants (id, name, slug) VALUES ('default', 'Default', 'default');
    CREATE TABLE entitlement_snapshots (
      tenant_id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );
    CREATE TABLE mcp_idempotency (
      key TEXT PRIMARY KEY,
      tool TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      response TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE mcp_action_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tool TEXT,
      tenant_id TEXT,
      idempotency_key TEXT,
      actor TEXT DEFAULT 'odoo-mcp',
      payload TEXT,
      result TEXT,
      created_at TEXT
    );
  `);
  return mem;
}

/** Lee el payload JSON del snapshot de un tenant (null si no hay). */
function snapshotPayload(database: Database, tenantId: string): any {
  const row = database
    .prepare('SELECT payload FROM entitlement_snapshots WHERE tenant_id = ?')
    .get(tenantId) as { payload: string } | undefined;
  return row ? JSON.parse(row.payload) : null;
}

function auditCount(database: Database, key: string): number {
  const row = database
    .prepare('SELECT COUNT(*) AS n FROM mcp_action_audit WHERE idempotency_key = ?')
    .get(key) as { n: number };
  return row.n;
}

describe('tenant-actions (base en memoria)', () => {
  it('(a) enable con tenant_ref existente reactiva el tenant y persiste plan/flags', () => {
    const mem = memDb();
    mem.prepare("INSERT INTO tenants (id, name, slug, status) VALUES ('acme', 'Acme', 'acme', 'suspended')").run();

    const out: TenantActionResult = executeTenantEnable(
      { idempotency_key: 'k-a', tenant_ref: 'acme', plan: 'pro', flags: { blog_content: true } },
      mem,
    );

    expect(out.status).toBe(200);
    const body = out.body as any;
    expect(body).toEqual({ tenant_id: 'acme', status: 'active', plan: 'pro', partner_id: null });
    expect(getTenant('acme', mem)?.status).toBe('active');
    const snap = snapshotPayload(mem, 'acme');
    expect(snap.schema_version).toBe('entitlements.get.v1');
    expect(snap.status).toBe('active');
    expect(snap.plan).toBe('pro');
    expect(snap.flags.blog_content).toBe(true);
    expect(snap.fetched_at).toBeTruthy();
  });

  it('(b) enable sin tenant_ref acuña un slug válido único y crea el tenant', () => {
    const mem = memDb();
    const args = {
      idempotency_key: 'k-b1',
      plan: 'free',
      partner_id: 'partner-9',
      flags: { blog_content: true, white_label: true, clave_desconocida: 5 },
    };
    const out1 = executeTenantEnable(args, mem);
    expect(out1.status).toBe(200);
    const id1 = (out1.body as any).tenant_id;
    expect(id1).toMatch(TENANT_SLUG_RE);
    expect(id1.startsWith('t-')).toBe(true);

    const tenant1 = getTenant(id1, mem);
    expect(tenant1?.name).toBe(`Tenant ${id1}`);
    expect(tenant1?.partner_id).toBe('partner-9');
    expect(tenant1?.status).toBe('active');

    // Flags restringidos a claves conocidas (fail-closed): la desconocida no entra.
    const snap = snapshotPayload(mem, id1);
    expect(snap.flags.blog_content).toBe(true);
    expect(snap.flags.white_label).toBe(true);
    expect(snap.flags.clave_desconocida).toBeUndefined();
    expect(snap.partner_id).toBe('partner-9');

    // Segunda creación (otra key) acuña OTRO slug único.
    const out2 = executeTenantEnable({ ...args, idempotency_key: 'k-b2' }, mem);
    expect(out2.status).toBe(200);
    const id2 = (out2.body as any).tenant_id;
    expect(id2).not.toBe(id1);
    expect(getTenant(id2, mem)?.status).toBe('active');
  });

  it('(b2) tolera el shape real de Odoo: partner_id numérico y flags como lista de nombres', () => {
    const mem = memDb();
    const out = executeTenantEnable(
      {
        idempotency_key: 'k-b2-odoo',
        plan: 'starter',
        partner_id: 2328,
        flags: ['blog_content', 'white_label'],
      } as any, // shape que envía el módulo comway_mcp de Odoo (e2e real)
      mem,
    );
    expect(out.status).toBe(200);
    const id = (out.body as any).tenant_id;
    expect(getTenant(id, mem)?.partner_id).toBe('2328');
    const snap = snapshotPayload(mem, id);
    expect(snap.flags.blog_content).toBe(true);
    expect(snap.flags.white_label).toBe(true);
    expect(snap.plan).toBe('starter');
  });

  it('(b3) defaults plan-aware: pro eleva cuotas/features; plan desconocido -> tier gratis', () => {
    const mem = memDb();
    const out = executeTenantEnable({ idempotency_key: 'k-b3-pro', tenant_ref: 'default', plan: 'Pro' }, mem);
    expect(out.status).toBe(200);
    const snap = snapshotPayload(mem, 'default');
    expect(snap.flags.llm_calls_month).toBe(1000);
    expect(snap.flags.posts_month).toBe(200);
    expect(snap.flags.users_seats).toBe(5);
    expect(snap.flags.social_networks).toBe(5);
    expect(snap.flags.blog_content).toBe(true);
    expect(snap.flags.publishing_calendar).toBe(true);

    // Plan desconocido: fail-closed al tier gratis.
    expect(planDefaultFlags('enterprise')).toEqual(FREE_TIER_FLAGS);
    expect(planDefaultFlags(undefined)).toEqual(FREE_TIER_FLAGS);
  });

  it('(b4) set_plan a otro plan reescribe las cuotas con los defaults del nuevo plan', () => {
    const mem = memDb();
    executeTenantEnable({ idempotency_key: 'k-b4-0', tenant_ref: 'default', plan: 'starter' }, mem);
    let snap = snapshotPayload(mem, 'default');
    expect(snap.flags.llm_calls_month).toBe(100);

    executeTenantSetPlan({ idempotency_key: 'k-b4-1', tenant_ref: 'default', plan: 'pro' }, mem);
    snap = snapshotPayload(mem, 'default');
    expect(snap.plan).toBe('pro');
    expect(snap.flags.llm_calls_month).toBe(1000);
    expect(snap.flags.blog_content).toBe(true);

    // Overrides explicitos de Odoo ganan sobre los defaults del plan.
    executeTenantSetPlan(
      { idempotency_key: 'k-b4-2', tenant_ref: 'default', plan: 'pro', flags: { llm_calls_month: 5000 } },
      mem,
    );
    snap = snapshotPayload(mem, 'default');
    expect(snap.flags.llm_calls_month).toBe(5000);
    expect(snap.flags.posts_month).toBe(200);
  });

  it('(c) enable con tenant_ref inexistente -> 404', () => {
    const out = executeTenantEnable({ idempotency_key: 'k-c', tenant_ref: 'no-existe', plan: 'pro' }, memDb());
    expect(out.status).toBe(404);
    expect((out.body as any).error.code).toBe('tenant_not_found');
  });

  it('(d) set_plan actualiza el snapshot y conserva el status del tenant', () => {
    const mem = memDb();
    mem.prepare("INSERT INTO tenants (id, name, slug) VALUES ('acme', 'Acme', 'acme')").run();
    executeTenantEnable({ idempotency_key: 'k-d0', tenant_ref: 'acme', plan: 'starter' }, mem);

    const out1 = executeTenantSetPlan(
      { idempotency_key: 'k-d1', tenant_ref: 'acme', plan: 'growth', flags: { social_networks: 3 } },
      mem,
    );
    expect(out1.status).toBe(200);
    expect(out1.body).toEqual({ tenant_id: 'acme', status: 'active', plan: 'growth' });
    let snap = snapshotPayload(mem, 'acme');
    expect(snap.plan).toBe('growth');
    expect(snap.status).toBe('active');
    expect(snap.flags.social_networks).toBe(3);

    // Con el tenant suspendido, set_plan conserva el status suspended.
    setTenantStatus('acme', 'suspended', mem);
    executeTenantSetPlan({ idempotency_key: 'k-d2', tenant_ref: 'acme', plan: 'enterprise' }, mem);
    snap = snapshotPayload(mem, 'acme');
    expect(snap.plan).toBe('enterprise');
    expect(snap.status).toBe('suspended');

    // Tenant desconocido -> 404.
    const out404 = executeTenantSetPlan({ idempotency_key: 'k-d3', tenant_ref: 'nope', plan: 'x' }, mem);
    expect(out404.status).toBe(404);
  });

  it('(e) suspend debt/voluntary produce suspended_debt/suspended_voluntary', () => {
    const mem = memDb();
    // Tenant con snapshot previo (plan pro): suspend conserva plan/flags.
    executeTenantEnable(
      { idempotency_key: 'k-e0', tenant_ref: 'default', plan: 'pro', flags: { blog_content: true } },
      mem,
    );
    mem.prepare("INSERT INTO tenants (id, name, slug) VALUES ('acme', 'Acme', 'acme')").run();
    executeTenantEnable({ idempotency_key: 'k-e0b', tenant_ref: 'acme', plan: 'pro', flags: { blog_content: true } }, mem);
    const debt = executeTenantSuspend({ idempotency_key: 'k-e1', tenant_ref: 'acme', reason: 'debt' }, mem);
    expect(debt.status).toBe(200);
    expect(debt.body).toEqual({ tenant_id: 'acme', status: 'suspended' });
    expect(getTenant('acme', mem)?.status).toBe('suspended');
    let snap = snapshotPayload(mem, 'acme');
    expect(snap.status).toBe('suspended_debt');
    expect(snap.plan).toBe('pro');
    expect(snap.flags.blog_content).toBe(true);

    // Otro motivo -> suspended_voluntary.
    executeTenantEnable({ idempotency_key: 'k-e2', tenant_ref: 'acme', plan: 'pro' }, mem);
    const voluntary = executeTenantSuspend(
      { idempotency_key: 'k-e3', tenant_ref: 'acme', reason: 'churn del cliente' },
      mem,
    );
    expect(voluntary.status).toBe(200);
    snap = snapshotPayload(mem, 'acme');
    expect(snap.status).toBe('suspended_voluntary');
    expect(snap.plan).toBe('pro');

    // Tenant sin snapshot previo: plan 'none' y flags del tier gratis.
    mem.prepare("INSERT INTO tenants (id, name, slug) VALUES ('beta', 'Beta', 'beta')").run();
    executeTenantSuspend({ idempotency_key: 'k-e4', tenant_ref: 'beta', reason: 'debt' }, mem);
    snap = snapshotPayload(mem, 'beta');
    expect(snap.status).toBe('suspended_debt');
    expect(snap.plan).toBe('none');
    expect(snap.flags).toEqual(FREE_TIER_FLAGS);

    // Tenant desconocido -> 404.
    const out404 = executeTenantSuspend({ idempotency_key: 'k-e5', tenant_ref: 'nope', reason: 'debt' }, mem);
    expect(out404.status).toBe(404);
  });

  it('(f) suspend del tenant default -> 409 y no lo suspende', () => {
    const mem = memDb();
    const out = executeTenantSuspend({ idempotency_key: 'k-f', tenant_ref: 'default', reason: 'debt' }, mem);
    expect(out.status).toBe(409);
    expect((out.body as any).error.code).toBe('default_tenant_protected');
    expect(getTenant('default', mem)?.status).toBe('active');
  });

  it('(g) replay (mismo key+hash) -> 409 idempotent_replay y NO repite la acción', () => {
    const mem = memDb();
    const args = { idempotency_key: 'k-g', plan: 'pro', partner_id: 'partner-1' };
    const first = executeTenantEnable(args, mem);
    expect(first.status).toBe(200);
    const tenantId = (first.body as any).tenant_id;
    expect(getTenant(tenantId, mem)?.status).toBe('active');

    // Cambio externo al estado: si el replay reejecutara, volveria a activar.
    setTenantStatus(tenantId, 'suspended', mem);
    const replay = executeTenantEnable(args, mem);
    expect(replay.status).toBe(409);
    const err = (replay.body as any).error;
    expect(err.code).toBe('idempotent_replay');
    expect(err.details).toEqual(first.body);

    // La accion NO se reejecuto: el tenant quedo como quedo.
    expect(getTenant(tenantId, mem)?.status).toBe('suspended');
  });

  it('(h) mismo key con hash distinto -> 409 idempotency_conflict', () => {
    const mem = memDb();
    executeTenantEnable({ idempotency_key: 'k-h', plan: 'pro' }, mem);
    const conflict = executeTenantEnable({ idempotency_key: 'k-h', plan: 'enterprise' }, mem);
    expect(conflict.status).toBe(409);
    expect((conflict.body as any).error.code).toBe('idempotency_conflict');
  });

  it('(k) la auditoria escribe una sola fila por ejecucion (no por replay)', () => {
    const mem = memDb();
    const args = { idempotency_key: 'k-k', plan: 'pro' };
    executeTenantEnable(args, mem);
    executeTenantEnable(args, mem); // replay
    executeTenantEnable({ ...args, plan: 'enterprise' }, mem); // conflicto
    expect(auditCount(mem, 'k-k')).toBe(1);

    const row = mem
      .prepare('SELECT tool, actor, tenant_id, payload, result FROM mcp_action_audit WHERE idempotency_key = ?')
      .get('k-k') as any;
    expect(row.tool).toBe('tenant.enable');
    expect(row.actor).toBe('odoo-mcp');
    expect(row.tenant_id).toBe((JSON.parse(row.result) as any).tenant_id);
    expect(JSON.parse(row.payload).idempotency_key).toBe('k-k');
  });
});

describe('tenant-actions vía HTTP (server MCP, base de test real)', () => {
  const API_KEY = 'test-key-ta';
  const SEED_PREFIX = 'mcp-ta-';

  function makeServer(tenantId?: string) {
    return createMcpServer({ apiKey: API_KEY, tenantId });
  }

  async function mcpCall(server: ReturnType<typeof makeServer>, name: string, args: unknown) {
    const res = await server.request(
      new Request('http://localhost/v1/tools/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({ name, arguments: args }),
      }),
    );
    const data = (await res.json()) as any;
    return { res, data };
  }

  /** Extrae el body JSON del envelope MCP de un resultado exitoso. */
  function envelopeBody(data: any): any {
    return JSON.parse(data.result.content[0].text);
  }

  beforeAll(() => {
    // Asegura el DDL de las tablas nuevas del slice S11 en la base de test
    // (idempotente; la base seed puede haberse generado antes de la migracion).
    db.exec(`
      CREATE TABLE IF NOT EXISTS mcp_idempotency (
        key TEXT PRIMARY KEY,
        tool TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        response TEXT NOT NULL,
        status_code INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS mcp_action_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tool TEXT,
        tenant_id TEXT,
        idempotency_key TEXT,
        actor TEXT DEFAULT 'odoo-mcp',
        payload TEXT,
        result TEXT,
        created_at TEXT
      );
    `);
    db.prepare(
      `INSERT INTO tenants (id, name, slug, status) VALUES ('${SEED_PREFIX}acme', 'MCP TA Acme', '${SEED_PREFIX}acme', 'active')
       ON CONFLICT(id) DO NOTHING`,
    ).run();
    db.prepare(
      `INSERT INTO entitlement_snapshots (tenant_id, payload, fetched_at)
       VALUES ('${SEED_PREFIX}acme', ?, '2026-09-06T00:00:00.000Z')
       ON CONFLICT(tenant_id) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`,
    ).run(
      JSON.stringify({
        schema_version: 'entitlements.get.v1',
        tenant_id: `${SEED_PREFIX}acme`,
        status: 'active',
        plan: 'growth',
        flags: { blog_content: true, social_networks: 5 },
        partner_id: 'partner-1',
        fetched_at: '2026-09-06T00:00:00.000Z',
      }),
    );
    db.prepare(
      `INSERT INTO tenants (id, name, slug, status) VALUES ('${SEED_PREFIX}debt', 'MCP TA Debt', '${SEED_PREFIX}debt', 'suspended')
       ON CONFLICT(id) DO NOTHING`,
    ).run();
    db.prepare(
      `INSERT INTO entitlement_snapshots (tenant_id, payload, fetched_at)
       VALUES ('${SEED_PREFIX}debt', ?, '2026-09-06T00:00:00.000Z')
       ON CONFLICT(tenant_id) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`,
    ).run(
      JSON.stringify({
        schema_version: 'entitlements.get.v1',
        tenant_id: `${SEED_PREFIX}debt`,
        status: 'suspended_debt',
        plan: 'pro',
        flags: { blog_content: true },
        partner_id: 'partner-2',
        fetched_at: '2026-09-06T00:00:00.000Z',
      }),
    );
  });

  afterAll(() => {
    db.prepare(`DELETE FROM tenants WHERE id LIKE '${SEED_PREFIX}%'`).run();
    db.prepare(`DELETE FROM entitlement_snapshots WHERE tenant_id LIKE '${SEED_PREFIX}%'`).run();
    db.prepare(`DELETE FROM mcp_idempotency WHERE key LIKE '${SEED_PREFIX}%'`).run();
    db.prepare(`DELETE FROM mcp_action_audit WHERE tenant_id LIKE '${SEED_PREFIX}%'`).run();
  });

  it('(i) entitlements.get con tenant_ref devuelve el shape v1 extendido (owner)', async () => {
    const server = makeServer();
    const { res, data } = await mcpCall(server, 'entitlements.get', { tenant_ref: `${SEED_PREFIX}acme` });
    expect(res.status).toBe(200);
    const body = envelopeBody(data);
    expect(body.schema_version).toBe('entitlements.get.v1');
    expect(body.tenant_id).toBe(`${SEED_PREFIX}acme`);
    expect(body.status).toBe('active');
    expect(body.plan).toBe('growth');
    expect(body.flags.social_networks).toBe(5);
    expect(body.partner_id).toBe('partner-1');
    expect(body.fetched_at).toBe('2026-09-06T00:00:00.000Z');

    // Tenant suspendido: status extendido del snapshot (suspended_debt).
    const debt = await mcpCall(server, 'entitlements.get', { tenant_ref: `${SEED_PREFIX}debt` });
    expect(debt.res.status).toBe(200);
    expect(envelopeBody(debt.data).status).toBe('suspended_debt');
    expect(envelopeBody(debt.data).plan).toBe('pro');
  });

  it('(i) entitlements.get con tenant_ref desconocido -> 404', async () => {
    const server = makeServer();
    const { res, data } = await mcpCall(server, 'entitlements.get', { tenant_ref: `${SEED_PREFIX}nope` });
    expect(res.status).toBe(404);
    expect(data.error.message).toContain('No encontramos el tenant');
  });

  it('(i) entitlements.get con tenant_ref en scope tenant -> 403', async () => {
    const server = makeServer(`${SEED_PREFIX}acme`);
    const { res, data } = await mcpCall(server, 'entitlements.get', { tenant_ref: `${SEED_PREFIX}debt` });
    expect(res.status).toBe(403);
    expect(data.error.message).toContain('scope owner');
  });

  it('(j) scope tenant (no owner): tenant.enable -> 403 y no audita', async () => {
    const server = makeServer(`${SEED_PREFIX}acme`);
    const key = `${SEED_PREFIX}j-1`;
    const { res, data } = await mcpCall(server, 'tenant.enable', {
      idempotency_key: key,
      tenant_ref: `${SEED_PREFIX}acme`,
      plan: 'pro',
    });
    expect(res.status).toBe(403);
    expect(data.error.message).toContain('no permitida');
    const row = db
      .prepare('SELECT COUNT(*) AS n FROM mcp_action_audit WHERE idempotency_key = ?')
      .get(key) as { n: number };
    expect(row.n).toBe(0);
  });

  it('owner: tenant.enable vía HTTP activa, audita y registra idempotencia', async () => {
    const server = makeServer();
    const key = `${SEED_PREFIX}http-1`;
    const { res, data } = await mcpCall(server, 'tenant.enable', {
      idempotency_key: key,
      tenant_ref: `${SEED_PREFIX}acme`,
      plan: 'enterprise',
    });
    expect(res.status).toBe(200);
    const body = envelopeBody(data);
    expect(body).toEqual({ tenant_id: `${SEED_PREFIX}acme`, status: 'active', plan: 'enterprise', partner_id: null });

    const audit = db
      .prepare('SELECT COUNT(*) AS n FROM mcp_action_audit WHERE idempotency_key = ?')
      .get(key) as { n: number };
    expect(audit.n).toBe(1);
    const idem = db
      .prepare('SELECT tool, status_code FROM mcp_idempotency WHERE key = ?')
      .get(key) as { tool: string; status_code: number };
    expect(idem.tool).toBe('tenant.enable');
    expect(idem.status_code).toBe(200);

    // Replay vía HTTP: 409 idempotent_replay con el resultado original.
    const replay = await mcpCall(server, 'tenant.enable', {
      idempotency_key: key,
      tenant_ref: `${SEED_PREFIX}acme`,
      plan: 'enterprise',
    });
    expect(replay.res.status).toBe(409);
    expect(replay.data.error.code).toBe('idempotent_replay');
    expect(replay.data.error.details).toEqual(body);
    const auditAfter = db
      .prepare('SELECT COUNT(*) AS n FROM mcp_action_audit WHERE idempotency_key = ?')
      .get(key) as { n: number };
    expect(auditAfter.n).toBe(1);
  });
});
