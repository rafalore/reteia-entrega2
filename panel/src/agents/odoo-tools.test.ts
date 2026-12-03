/**
 * odoo-tools.test.ts - Test suite de las tools agénticas sobre Odoo (CW-83).
 *
 * Cubre: allowlist deny-by-default (isOdooTool / resolveOdooToolScope /
 * odooToolKind / isOdooMcpName), abstención auditada de tools fuera del scope
 * (scope 'out_of_scope', result 'abstained'), masking PII recursivo
 * (maskAuditArgs: emails, teléfonos, claves), ejecución de lecturas vía el
 * transporte Odoo MCP inyectado (éxito y error auditados), propuestas de
 * escritura sin aprobación (guardrail + result 'pending_approval') y su
 * aplicación con actor humano (applyOdooProposal, con try/catch ante runId
 * inexistente), el audit log append-only (solo insert/select exportados,
 * listado con filtros y paginación) y el contraste actor humano vs agente.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterEach } from 'bun:test';

/**
 * beforeAll - Bootstrap determinístico del entorno de test.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
  delete process.env.ODOO_MCP_URL;
  delete process.env.ODOO_MCP_API_KEY;
});

import { randomUUID } from 'node:crypto';
import { db, createAgentRun, setBlackboardEntry } from '../db';
import * as odooTools from './odoo-tools';
import {
  ODOO_TOOL_NAMES,
  ODOO_PROPOSAL_KIND,
  isOdooTool,
  isOdooMcpName,
  resolveOdooToolScope,
  odooToolKind,
  maskAuditArgs,
  recordAgentAudit,
  listAgentAudit,
  runOdooTool,
  applyOdooProposal,
} from './odoo-tools';

function tenant(): string {
  return `t-${randomUUID()}`;
}

/** Tenants de los tests, para borrar sus filas de audit al final de cada uno. */
const usedTenants: string[] = [];

function track(id: string): string {
  usedTenants.push(id);
  return id;
}

afterEach(() => {
  while (usedTenants.length) {
    const id = usedTenants.pop()!;
    db.prepare('DELETE FROM agent_audit_log WHERE tenant_id = ?').run(id);
  }
});

/** Fetch falso de Odoo MCP: responde 200 con { result }. */
function fakeOdooFetch(result: unknown): typeof fetch {
  return (async () =>
    new Response(JSON.stringify({ result }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;
}

/** Fetch falso que responde 500. */
const failingOdooFetch = (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch;

function lastAuditRow(tenantId: string) {
  return db
    .prepare('SELECT * FROM agent_audit_log WHERE tenant_id = ? ORDER BY created_at DESC, id DESC LIMIT 1')
    .get(tenantId) as Record<string, unknown> | undefined;
}

describe('allowlist deny-by-default', () => {
  it('clasifica las tools conocidas por scope y kind', () => {
    expect(isOdooTool('crm.lead.list')).toBe(true);
    expect(resolveOdooToolScope('crm.lead.list')).toBe('crm');
    expect(odooToolKind('crm.lead.list')).toBe('read');
    expect(resolveOdooToolScope('crm.lead.create')).toBe('crm');
    expect(odooToolKind('crm.lead.create')).toBe('write');
    expect(resolveOdooToolScope('sale.order.get')).toBe('ventas');
    expect(resolveOdooToolScope('subscription.cancel')).toBe('suscripciones');
    expect(ODOO_TOOL_NAMES.length).toBeGreaterThanOrEqual(10);
  });

  it('deniega tools fuera de la allowlist', () => {
    expect(isOdooTool('hr.employee.list')).toBe(false);
    expect(resolveOdooToolScope('hr.employee.list')).toBeNull();
    expect(resolveOdooToolScope('crm.lead.delete')).toBeNull();
    expect(resolveOdooToolScope('list_services')).toBeNull();
    expect(odooToolKind('crm.lead.delete')).toBeNull();
  });

  it('detecta nombres estilo Odoo MCP para el dispatch del executor', () => {
    expect(isOdooMcpName('crm.lead.list')).toBe(true);
    expect(isOdooMcpName('hr.employee.list')).toBe(true);
    expect(isOdooMcpName('list_services')).toBe(false);
    expect(isOdooMcpName('CRM.Lead.List')).toBe(false);
    expect(isOdooMcpName('')).toBe(false);
    expect(isOdooMcpName(null)).toBe(false);
  });
});

describe('maskAuditArgs', () => {
  it('enmascara emails, teléfonos y claves de forma recursiva', () => {
    const masked = maskAuditArgs({
      email: 'juan.perez@empresa.com',
      phone: '+54 9 11 5555 1234',
      api_key: ('sk-live-1' + '234567890'),
      nested: { token: 'abc.def.ghi', contact: { email: 'maria@acme.ar', mobile: '11 5555 987' } },
      count: 3,
      active: true,
      note: 'sin pii',
    }) as Record<string, unknown>;

    expect(masked.email).toBe('j***@empresa.com');
    expect(masked.phone).toBe('***234');
    expect(masked.api_key).toBe('***');
    const nested = masked.nested as Record<string, unknown>;
    expect(nested.token).toBe('***');
    const contact = nested.contact as Record<string, unknown>;
    expect(contact.email).toBe('m***@acme.ar');
    expect(contact.mobile).toBe('***987');
    expect(masked.count).toBe(3);
    expect(masked.active).toBe(true);
    expect(masked.note).toBe('sin pii');
  });

  it('procesa arrays y deja null/undefined como están', () => {
    expect(maskAuditArgs(['a@b.co', 1, null])).toEqual(['a***@b.co', 1, null]);
    expect(maskAuditArgs(null)).toBeNull();
    expect(maskAuditArgs(undefined)).toBeUndefined();
  });
});

describe('runOdooTool', () => {
  it('se abstiene ante una tool fuera de scope y audita la abstención', async () => {
    const t = track(tenant());
    const res = await runOdooTool('hr.employee.list', {}, { tenantId: t, runId: 'r1', goalId: 'g1' });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('hr.employee.list');
      expect(res.error).toContain('scope');
    }
    const row = lastAuditRow(t)!;
    expect(row.scope).toBe('out_of_scope');
    expect(row.kind).toBe('abstain');
    expect(row.result).toBe('abstained');
    expect(row.actor).toBe('agent');
    expect(row.tool).toBe('hr.employee.list');
  });

  it('ejecuta lecturas con fetch inyectado y audita éxito', async () => {
    const t = track(tenant());
    const res = await runOdooTool('crm.lead.list', { limit: 5 }, {
      tenantId: t,
      odooBaseUrl: 'https://odoo.example.com',
      odooFetch: fakeOdooFetch({ leads: [] }),
    });

    expect(res.ok).toBe(true);
    const row = lastAuditRow(t)!;
    expect(row.scope).toBe('crm');
    expect(row.kind).toBe('read');
    expect(row.result).toBe('success');
    expect(row.actor).toBe('agent');
    expect(String(row.result_json)).toContain('leads');
  });

  it('audita como error cuando Odoo no responde (HTTP 500)', async () => {
    const t = track(tenant());
    const res = await runOdooTool('sale.order.list', {}, {
      tenantId: t,
      odooBaseUrl: 'https://odoo.example.com',
      odooFetch: failingOdooFetch,
    });

    expect(res.ok).toBe(false);
    const row = lastAuditRow(t)!;
    expect(row.result).toBe('error');
    expect(row.scope).toBe('ventas');
  });

  it('falla en español sin ODOO_MCP_URL y audita el error', async () => {
    const t = track(tenant());
    const res = await runOdooTool('crm.lead.list', {}, { tenantId: t });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('ODOO_MCP_URL');
    const row = lastAuditRow(t)!;
    expect(row.result).toBe('error');
  });

  it('las escrituras sin aprobación solo proponen (guardrail HITL)', async () => {
    const t = track(tenant());
    const res = await runOdooTool('crm.lead.create', { name: 'Acme', email: 'ana@acme.com' }, { tenantId: t });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.guardrail).toBe('odoo_write_requires_human_approval');
      const proposal = (res.value as { proposal: Record<string, unknown> }).proposal;
      expect(proposal.__kind).toBe(ODOO_PROPOSAL_KIND);
      expect(proposal.action).toBe('crm.lead.create');
      expect(proposal.applied).toBe(false);
    }
    const row = lastAuditRow(t)!;
    expect(row.kind).toBe('write');
    expect(row.result).toBe('pending_approval');
    expect(row.scope).toBe('crm');
    // El email del argumento quedó enmascarado en el audit.
    expect(String(row.args_json)).toContain('a***@acme.com');
    expect(String(row.args_json)).not.toContain('ana@acme.com');
  });

  it('las escrituras con approvedBy ejecutan con actor humano auditado', async () => {
    const t = track(tenant());
    const res = await runOdooTool('subscription.cancel', { subscription_id: 'S-1' }, {
      tenantId: t,
      approvedBy: 'owner',
      odooBaseUrl: 'https://odoo.example.com',
      odooFetch: fakeOdooFetch({ cancelled: true }),
    });

    expect(res.ok).toBe(true);
    const row = lastAuditRow(t)!;
    expect(row.result).toBe('success');
    expect(row.actor).toBe('human');
    expect(row.actor_id).toBe('owner');
  });
});

describe('applyOdooProposal', () => {
  it('devuelve null ante runId inexistente (ruta ya validó con runOr404)', async () => {
    const res = await applyOdooProposal('run-inexistente', 'n1', tenant(), 'owner');
    expect(res).toBeNull();
  });

  it('devuelve null cuando el artefacto no es una propuesta Odoo', async () => {
    const t = tenant();
    const run = createAgentRun(t, {});
    try {
      setBlackboardEntry(run.id, t, 'n1', { proposal: { __kind: 'service_proposal', action: 'enable_service', feature: 'x' } });
      const res = await applyOdooProposal(run.id, 'n1', t, 'owner');
      expect(res).toBeNull();
    } finally {
      // Las corridas de test se acumulan en la DB de test (mismo criterio que
      // tenant-tools.test.ts); solo el audit log se limpia por tenant.
    }
  });

  it('aplica la propuesta con actor humano y audita la ejecución', async () => {
    const t = track(tenant());
    const run = createAgentRun(t, { goalId: 'g-odoo' });
    // applyOdooProposal va por el transporte real: stub de fetch global + URL.
    const originalFetch = globalThis.fetch;
    process.env.ODOO_MCP_URL = 'https://odoo.example.com';
    globalThis.fetch = fakeOdooFetch({ quotation_id: 'Q-9' }) as typeof fetch;
    try {
      const proposal = {
        __kind: ODOO_PROPOSAL_KIND,
        action: 'sale.quotation.create',
        args: { customer: 'Acme SA', email: 'compras@acme.com' },
        scope: 'ventas',
        risk: 'protected',
        requires: 'human_approval',
        applied: false,
      };
      setBlackboardEntry(run.id, t, 'n1', { proposal });
      const res = await applyOdooProposal(run.id, 'n1', t, 'owner');

      expect(res?.ok).toBe(true);
      const row = lastAuditRow(t)!;
      expect(row.result).toBe('success');
      expect(row.actor).toBe('human');
      expect(row.actor_id).toBe('owner');
      expect(row.run_id).toBe(run.id);
      expect(String(row.args_json)).toContain('c***@acme.com');
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.ODOO_MCP_URL;
    }
  });
});

describe('audit log append-only', () => {
  it('la API expone solo insert y select (sin update/delete)', () => {
    const mutators = ['updateAgentAudit', 'deleteAgentAudit', 'deleteAgentAuditLog', 'clearAgentAudit', 'updateAuditLog'];
    for (const name of mutators) {
      expect((odooTools as Record<string, unknown>)[name]).toBeUndefined();
    }
    expect(typeof recordAgentAudit).toBe('function');
    expect(typeof listAgentAudit).toBe('function');
  });

  it('lista con filtros por scope, actor y resultado', () => {
    const t = track(tenant());
    recordAgentAudit({ tenantId: t, tool: 'crm.lead.list', scope: 'crm', kind: 'read', result: 'success', actor: 'agent' });
    recordAgentAudit({ tenantId: t, tool: 'subscription.cancel', scope: 'suscripciones', kind: 'write', result: 'error', actor: 'human', actorId: 'ana' });
    recordAgentAudit({ tenantId: t, tool: 'hr.x.y', scope: 'out_of_scope', kind: 'abstain', result: 'abstained', actor: 'agent' });

    expect(listAgentAudit({ tenantId: t }).total).toBe(3);
    expect(listAgentAudit({ tenantId: t, scope: 'crm' }).total).toBe(1);
    expect(listAgentAudit({ tenantId: t, actor: 'human' }).total).toBe(1);
    expect(listAgentAudit({ tenantId: t, result: 'abstained' }).entries[0].tool).toBe('hr.x.y');
    // Filtros con valores inválidos se ignoran (no inyectan WHERE).
    expect(listAgentAudit({ tenantId: t, scope: "' OR 1=1 --" }).total).toBe(3);
  });

  it('pagina de a 50 por defecto y respeta perPage', () => {
    const t = track(tenant());
    for (let i = 0; i < 55; i++) {
      recordAgentAudit({ tenantId: t, tool: 'crm.lead.list', scope: 'crm', kind: 'read', result: 'success', actor: 'agent' });
    }
    const p1 = listAgentAudit({ tenantId: t });
    expect(p1.total).toBe(55);
    expect(p1.entries.length).toBe(50);
    const p2 = listAgentAudit({ tenantId: t, page: 2 });
    expect(p2.entries.length).toBe(5);
    // perPage fuera de rango se acota.
    expect(listAgentAudit({ tenantId: t, perPage: 500 }).perPage).toBe(100);
  });

  it('mantiene la traza humano vs agente en la misma tabla', () => {
    const t = track(tenant());
    recordAgentAudit({
      tenantId: t, tool: 'customer.provision', scope: 'ventas', kind: 'write',
      args: { tenant_slug: 'acme', email: 'admin@acme.com' },
      resultValue: { status: 'done', ref: '42' },
      result: 'success', actor: 'human', actorId: 'owner',
    });
    const row = listAgentAudit({ tenantId: t }).entries[0];
    expect(row.actor).toBe('human');
    expect(row.actor_id).toBe('owner');
    expect(row.run_id).toBeNull();
    expect(row.args_json).toContain('a***@acme.com');
  });
});
