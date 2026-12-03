/**
 * tenant-tools.test.ts - Test suite de las tools agénticas de gestión de
 * tenants (CW-108).
 *
 * Cubre: dispatch por nombre (isTenantTool), clasificación de riesgo
 * (protected/standard), aislamiento fail-closed entre tenants (una corrida
 * que no es del dueño solo ve/toca su propio tenant), guardrails de
 * runTenantTool (default = deny dura para suspender la instalación del dueño,
 * protegido = propuesta sin efecto hasta la aprobación humana, estándar =
 * cambio directo de metadata), baseline mínimo al crear (sin overrides de
 * funciones), aplicación de la propuesta al aprobar el gate
 * (applyTenantProposal, con try/catch ante runId inexistente) y el flujo
 * completo goal -> tool_mcp -> gate HITL -> aprobación con efecto real.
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
});

import { randomUUID } from 'node:crypto';
import {
  db,
  getFeatureOverride,
  setFeatureOverride,
  clearFeatureOverrides,
  listFeatureOverrides,
} from '../db';
import { getTenant } from '../tenants';
import { DEFAULT_TENANT_ID } from '../tenant';
import { DEFAULT_OFF_FEATURES } from '../modules';
import { createAgentGoal, getAgentGoal, updateAgentGoal, type GoalPlan } from './goals';
import { executeGoal, resumeGoal, makeToolExecutor } from './goal-runner';
import { resolveNodeApproval } from './orchestrator-v2';
import { listPendingApprovals } from './approvals';
import {
  TENANT_TOOL_NAMES,
  TENANT_PROPOSAL_KIND,
  isTenantTool,
  tenantRisk,
  runTenantTool,
  applyTenantProposal,
} from './tenant-tools';

function tenant(): string {
  return `t-${randomUUID()}`;
}

/** Tenants creados por los tests, para limpiarlos al final de cada uno. */
const createdTenants: string[] = [];

function track(id: string): string {
  createdTenants.push(id);
  return id;
}

function newSlug(): string {
  return `tt-${randomUUID().slice(0, 8)}`;
}

afterEach(() => {
  clearFeatureOverrides();
  while (createdTenants.length) {
    const id = createdTenants.pop()!;
    db.prepare('DELETE FROM tenants WHERE id = ?').run(id);
  }
});

describe('isTenantTool (dispatch por nombre)', () => {
  it('reconoce las 6 tools de tenants y rechaza el resto', () => {
    expect(TENANT_TOOL_NAMES).toEqual([
      'list_tenants',
      'tenant_get',
      'create_tenant',
      'update_tenant',
      'suspend_tenant',
      'reactivate_tenant',
    ]);
    for (const name of TENANT_TOOL_NAMES) expect(isTenantTool(name)).toBe(true);
    expect(isTenantTool('list_services')).toBe(false);
    expect(isTenantTool('odoo.search')).toBe(false);
    expect(isTenantTool(undefined)).toBe(false);
    expect(isTenantTool(null)).toBe(false);
    expect(isTenantTool(42)).toBe(false);
  });
});

describe('tenantRisk (clasificación por riesgo)', () => {
  it('protected: create, suspend y reactivate frenan en humano', () => {
    expect(tenantRisk('create_tenant')).toBe('protected');
    expect(tenantRisk('suspend_tenant')).toBe('protected');
    expect(tenantRisk('reactivate_tenant')).toBe('protected');
  });

  it('standard: lecturas y metadata no sensible', () => {
    expect(tenantRisk('list_tenants')).toBe('standard');
    expect(tenantRisk('tenant_get')).toBe('standard');
    expect(tenantRisk('update_tenant')).toBe('standard');
  });
});

describe('aislamiento fail-closed entre tenants', () => {
  it('list_tenants: el dueño ve todo; un tenant solo se ve a sí mismo', () => {
    const t = tenant();
    const owner = runTenantTool('list_tenants', undefined, { tenantId: DEFAULT_TENANT_ID });
    expect(owner.ok).toBe(true);
    if (owner.ok) {
      const ids = (owner.value.tenants as Array<{ id: string }>).map((x) => x.id);
      expect(ids).toContain(DEFAULT_TENANT_ID);
    }
    const scoped = runTenantTool('list_tenants', undefined, { tenantId: t });
    expect(scoped.ok).toBe(true);
    if (scoped.ok) {
      expect(scoped.value.tenants).toEqual([]);
    }
  });

  it('tenant_get: cross-tenant denegado, propio tenant permitido', () => {
    const t = tenant();
    const cross = runTenantTool('tenant_get', { tenant_id: DEFAULT_TENANT_ID }, { tenantId: t });
    expect(cross.ok).toBe(false);
    if (!cross.ok) expect(cross.error).toContain('Aislamiento');

    const own = runTenantTool('tenant_get', { tenant_id: t }, { tenantId: t });
    expect(own.ok).toBe(false); // el tenant no existe: error de "no encontramos"
    if (!own.ok) expect(own.error).toContain('No encontramos');

    const ownerSees = runTenantTool('tenant_get', { tenant_id: DEFAULT_TENANT_ID }, { tenantId: DEFAULT_TENANT_ID });
    expect(ownerSees.ok).toBe(true);
  });

  it('update_tenant: cross-tenant denegado', () => {
    const t = tenant();
    const cross = runTenantTool('update_tenant', { tenant_id: DEFAULT_TENANT_ID, name: 'X' }, { tenantId: t });
    expect(cross.ok).toBe(false);
    if (!cross.ok) expect(cross.error).toContain('Aislamiento');
  });
});

describe('runTenantTool (guardrails por riesgo)', () => {
  it('create_tenant sin aprobación: propone SIN efecto real (frena en el gate HITL)', () => {
    const slug = newSlug();
    const result = runTenantTool('create_tenant', { name: 'Acme de prueba', slug });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.guardrail).toBe('tenant_change_requires_human_approval');
    const value = result.value as { applied: boolean; proposal: Record<string, unknown> };
    expect(value.applied).toBe(false);
    expect(value.proposal.__kind).toBe(TENANT_PROPOSAL_KIND);
    expect(value.proposal).toMatchObject({
      action: 'create_tenant',
      risk: 'protected',
      requires: 'human_approval',
    });
    // Guardrail central: sin approvedBy NO se crea nada.
    expect(getTenant(slug)).toBeUndefined();
  });

  it('create_tenant con approvedBy: crea y deja baseline mínimo (sin overrides)', () => {
    clearFeatureOverrides();
    const slug = track(newSlug());
    const result = runTenantTool('create_tenant', { name: 'Acme de prueba', slug }, { approvedBy: 'tester' });
    expect(result.ok).toBe(true);
    const created = getTenant(slug);
    expect(created).toBeDefined();
    expect(created!.status).toBe('active');
    // Baseline: la creación NO toca feature_overrides y los default-OFF
    // siguen apagados (ley de activación progresiva).
    expect(listFeatureOverrides()).toEqual([]);
    for (const f of DEFAULT_OFF_FEATURES) expect(getFeatureOverride(f)).toBeUndefined();
  });

  it('create_tenant valida name/slug (misma regla que el ABM manual)', () => {
    const result = runTenantTool('create_tenant', { name: '', slug: '' }, { approvedBy: 'tester' });
    expect(result.ok).toBe(false);
    const bad = runTenantTool('create_tenant', { name: 'X', slug: 'Mayusculas' }, { approvedBy: 'tester' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('minúsculas');
  });

  it('suspend_tenant: propuesta sin efecto; con approvedBy aplica; default es intocable', () => {
    const slug = track(newSlug());
    runTenantTool('create_tenant', { name: 'Acme', slug }, { approvedBy: 'tester' });

    const proposal = runTenantTool('suspend_tenant', { tenant_id: slug });
    expect(proposal.ok).toBe(true);
    if (proposal.ok) {
      expect(proposal.guardrail).toBe('tenant_change_requires_human_approval');
      expect((proposal.value as { applied: boolean }).applied).toBe(false);
    }
    expect(getTenant(slug)!.status).toBe('active');

    const applied = runTenantTool('suspend_tenant', { tenant_id: slug }, { approvedBy: 'tester' });
    expect(applied.ok).toBe(true);
    expect(getTenant(slug)!.status).toBe('suspended');

    // Deny-list dura: ni propuesta ni aplicación sobre el tenant del dueño.
    const denyDefault = runTenantTool('suspend_tenant', { tenant_id: DEFAULT_TENANT_ID });
    expect(denyDefault.ok).toBe(false);
    if (!denyDefault.ok) expect(denyDefault.error).toContain('default');
  });

  it('reactivate_tenant: propuesta y aplicación', () => {
    const slug = track(newSlug());
    runTenantTool('create_tenant', { name: 'Acme', slug }, { approvedBy: 'tester' });
    runTenantTool('suspend_tenant', { tenant_id: slug }, { approvedBy: 'tester' });

    const proposal = runTenantTool('reactivate_tenant', { tenant_id: slug });
    expect(proposal.ok).toBe(true);
    expect(getTenant(slug)!.status).toBe('suspended');

    const applied = runTenantTool('reactivate_tenant', { tenant_id: slug }, { approvedBy: 'tester' });
    expect(applied.ok).toBe(true);
    expect(getTenant(slug)!.status).toBe('active');
  });

  it('update_tenant estándar: metadata directa; rechaza status/plan/limits', () => {
    const slug = track(newSlug());
    runTenantTool('create_tenant', { name: 'Acme', slug }, { approvedBy: 'tester' });

    const updated = runTenantTool('update_tenant', { tenant_id: slug, name: 'Acme SA' });
    expect(updated.ok).toBe(true);
    expect(getTenant(slug)!.name).toBe('Acme SA');

    // Sensibles tienen su vía propia (suspend/reactivate o entitlements).
    for (const forbidden of ['status', 'plan', 'limits']) {
      const rejected = runTenantTool('update_tenant', { tenant_id: slug, name: 'X', [forbidden]: 'gold' });
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) expect(rejected.error).toContain('suspend_tenant');
    }
  });

  it('argumentos faltantes: errores claros', () => {
    const noArgs = runTenantTool('suspend_tenant', undefined);
    expect(noArgs.ok).toBe(false);
    if (!noArgs.ok) expect(noArgs.error).toContain('tenant_id');
    const getNoArgs = runTenantTool('tenant_get', {});
    expect(getNoArgs.ok).toBe(false);
  });
});

describe('dispatch en makeToolExecutor (goal-runner)', () => {
  const baseCtx = {
    runId: `run-${randomUUID()}`,
    tenantId: DEFAULT_TENANT_ID,
    nodeId: 'tool',
    attempt: 1,
    signal: new AbortController().signal,
  };

  it('tool_mcp de tenants despacha real; las demás tools conservan el stub', async () => {
    const executor = makeToolExecutor();

    const stub = (await executor({ ...baseCtx, config: { goal_type: 'tool_mcp', tool: 'search' } })) as {
      value: { tool: string | null; result: null };
    };
    expect(stub.value).toEqual({ tool: 'search', result: null });

    const slug = newSlug();
    const protectedResult = (await executor({
      ...baseCtx,
      config: { goal_type: 'tool_mcp', tool: 'create_tenant', arguments: { name: 'Acme', slug } },
    })) as { ok: boolean; guardrail?: string; value: { applied: boolean; proposal?: { __kind: string } } };
    expect(protectedResult.ok).toBe(true);
    expect(protectedResult.guardrail).toBe('tenant_change_requires_human_approval');
    expect(protectedResult.value.applied).toBe(false);
    expect(protectedResult.value.proposal?.__kind).toBe(TENANT_PROPOSAL_KIND);
    expect(getTenant(slug)).toBeUndefined();

    // Aislamiento desde el executor: corrida de un tenant ajeno no ve al dueño.
    const t = tenant();
    const isolated = (await executor({
      ...baseCtx,
      tenantId: t,
      config: { goal_type: 'tool_mcp', tool: 'list_tenants' },
    })) as { ok: boolean; value: { tenants: Array<{ id: string }> } };
    expect(isolated.ok).toBe(true);
    expect(isolated.value.tenants.map((x) => x.id)).not.toContain(DEFAULT_TENANT_ID);
  });
});

describe('applyTenantProposal (efecto real al aprobar el gate)', () => {
  function tenantPlan(goalId: string): GoalPlan {
    return {
      goal_id: goalId,
      nodes: [
        {
          id: 'crear',
          type: 'tool_mcp',
          depends_on: [],
          approval: 'always',
          config: { tool: 'create_tenant', arguments: { name: 'Empresa de prueba', slug: '' } },
        },
      ],
    };
  }

  it('null cuando el nodo no tiene propuesta de tenant o el run no existe', () => {
    expect(applyTenantProposal(`run-${randomUUID()}`, 'crear', tenant(), 'tester')).toBeNull();
    expect(applyTenantProposal(`run-${randomUUID()}`, 'crear', DEFAULT_TENANT_ID, 'tester')).toBeNull();
  });

  it('flujo completo: propuesta -> bandeja -> aprobación humana -> tenant creado -> goal cierra', async () => {
    clearFeatureOverrides();
    setFeatureOverride('agentic_runtime', true);
    const t = DEFAULT_TENANT_ID;
    const slug = track(newSlug());
    const goal = createAgentGoal(t, { title: 'Crear tenant de prueba', objective: 'obj' });
    const plan = tenantPlan(goal.id);
    (plan.nodes[0].config as { arguments: { slug: string } }).arguments.slug = slug;
    updateAgentGoal(t, goal.id, { plan });

    const result = await executeGoal(t, goal.id, { llm: async () => 'ok' });
    expect(result.status).toBe('started');
    const runId = result.runId!;

    // El guardrail frena la corrida en el gate: el tenant NO se creó todavía.
    const run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(runId) as { status: string };
    expect(run.status).toBe('awaiting_human');
    expect(getTenant(slug)).toBeUndefined();
    expect(getAgentGoal(t, goal.id)!.status).toBe('active');

    // La bandeja lista el nodo con la propuesta como artefacto.
    const pending = listPendingApprovals(t);
    const item = pending.find((p) => p.runId === runId && p.nodeId === 'crear');
    expect(item).toBeDefined();
    expect((item!.artifact as { proposal?: { __kind: string } })?.proposal?.__kind).toBe(TENANT_PROPOSAL_KIND);

    // La ruta de aprobación (mismo orden que agentic-routes.ts): primero el
    // efecto real con actor humano, después resolveNodeApproval.
    const applied = applyTenantProposal(runId, 'crear', t, 'tester');
    expect(applied?.ok).toBe(true);
    expect(getTenant(slug)).toBeDefined();
    expect(getTenant(slug)!.status).toBe('active');

    resolveNodeApproval(runId, 'crear', { approve: true, reason: 'ok' });
    const resumed = await resumeGoal(t, goal.id, { llm: async () => 'ok' });
    expect(resumed.status).toBe('resumed');
    const runAfter = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(runId) as { status: string };
    expect(runAfter.status).toBe('completed');
    expect(getAgentGoal(t, goal.id)!.status).toBe('done');
  });
});
