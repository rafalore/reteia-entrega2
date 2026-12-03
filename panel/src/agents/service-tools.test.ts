/**
 * service-tools.test.ts - Test suite de las tools agénticas de gestión de
 * servicios (CW-106).
 *
 * Cubre: dispatch por nombre (isServiceTool), clasificación de riesgo
 * (core/protected/standard), estado efectivo (misma semántica que modules.ts),
 * catálogo (listServices), guardrails de runServiceTool (core = deny sin
 * efecto, protegido = propuesta sin efecto hasta la aprobación humana,
 * standard = cambio directo), aplicación de la propuesta al aprobar el gate
 * (applyServiceProposal) y el flujo completo goal -> tool_mcp -> gate HITL ->
 * aprobación con efecto real en feature_overrides. CW-131.1: resolución por
 * tenant (fila del tenant gana, fallback global) y corridas de tenant
 * no-owner proponen hasta cambios standard (HITL) en vez de aplicarlos.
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
import { db, getFeatureOverride, setFeatureOverride, deleteFeatureOverride, clearFeatureOverrides, setBlackboardEntry } from '../db';
import { CORE_MODULES, DEFAULT_OFF_FEATURES, MODULE_GROUPS, MODULES_BY_FEATURE } from '../modules';
import { createAgentGoal, getAgentGoal, updateAgentGoal, type GoalPlan } from './goals';
import { executeGoal, resumeGoal, makeToolExecutor } from './goal-runner';
import { resolveNodeApproval } from './orchestrator-v2';
import { listPendingApprovals } from './approvals';
import {
  SERVICE_TOOL_NAMES,
  SERVICE_PROPOSAL_KIND,
  isServiceTool,
  serviceRisk,
  serviceState,
  listServices,
  runServiceTool,
  applyServiceProposal,
} from './service-tools';

function tenant(): string {
  return `t-${randomUUID()}`;
}

afterEach(() => {
  clearFeatureOverrides();
});

describe('isServiceTool (dispatch por nombre)', () => {
  it('reconoce las 4 tools de servicios y rechaza el resto', () => {
    expect(SERVICE_TOOL_NAMES).toEqual(['list_services', 'service_status', 'enable_service', 'disable_service']);
    for (const name of SERVICE_TOOL_NAMES) expect(isServiceTool(name)).toBe(true);
    expect(isServiceTool('odoo.search')).toBe(false);
    expect(isServiceTool('publish')).toBe(false);
    expect(isServiceTool(undefined)).toBe(false);
    expect(isServiceTool(null)).toBe(false);
    expect(isServiceTool(42)).toBe(false);
  });
});

describe('serviceRisk (clasificación por riesgo)', () => {
  it('core: los módulos base sin toggle son inmodificables', () => {
    for (const m of CORE_MODULES) expect(serviceRisk(m.id)).toBe('core');
  });

  it('protected: default-OFF y premium', () => {
    for (const f of DEFAULT_OFF_FEATURES) expect(serviceRisk(f)).toBe('protected');
    // premium no default-OFF (ej: video_generation) también es protected.
    expect(serviceRisk('video_generation')).toBe('protected');
  });

  it('standard: el resto de los toggleables', () => {
    expect(serviceRisk('social_inbox')).toBe('standard');
    expect(serviceRisk('telegram')).toBe('standard');
    expect(serviceRisk('reports')).toBe('standard');
  });

  it('null: servicio desconocido', () => {
    expect(serviceRisk('feature_inexistente')).toBeNull();
  });
});

describe('serviceState (misma semántica que modules.ts)', () => {
  it('base encendido por default, se apaga con override false y vuelve al borrar', () => {
    expect(serviceState('social_inbox')).toBe('on');
    runServiceTool('disable_service', { feature: 'social_inbox' });
    expect(serviceState('social_inbox')).toBe('off');
    expect(getFeatureOverride('social_inbox')).toBe(false);
  });

  it('default-OFF apagado salvo override explicito true', () => {
    for (const f of DEFAULT_OFF_FEATURES) expect(serviceState(f)).toBe('off');
  });
});

describe('listServices (catálogo para el agente)', () => {
  it('expone grupos, core de solo lectura y URL de gestión', () => {
    const catalog = listServices();
    expect(catalog.groups.length).toBe(MODULE_GROUPS.length);
    expect(catalog.core.length).toBe(CORE_MODULES.length);
    expect(catalog.manageUrl).toBe('/admin/modules');
    let moduleCount = 0;
    for (const g of catalog.groups) {
      for (const m of g.modules) {
        moduleCount += 1;
        expect(m.actionable).toBe(true);
        expect(['on', 'off']).toContain(m.state);
        expect(['protected', 'standard']).toContain(m.risk);
      }
    }
    expect(moduleCount).toBe(MODULES_BY_FEATURE.size);
  });
});

describe('runServiceTool (guardrails por riesgo)', () => {
  it('list_services no necesita argumentos', () => {
    const result = runServiceTool('list_services', undefined);
    expect(result.ok).toBe(true);
    if (result.ok) expect((result.value as { services: unknown }).services).toBeDefined();
  });

  it('enable/disable sin arguments.feature: error claro', () => {
    const result = runServiceTool('enable_service', undefined);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('feature');
  });

  it('servicio desconocido: error que remite al catálogo', () => {
    const result = runServiceTool('disable_service', { feature: 'nope' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('list_services');
  });

  it('core: deny-list dura, sin efecto y sin propuesta', () => {
    const result = runServiceTool('disable_service', { feature: 'auth' });
    expect(result.ok).toBe(false);
    expect(getFeatureOverride('auth')).toBeUndefined();
    const status = runServiceTool('service_status', { feature: 'auth' });
    expect(status.ok).toBe(true);
    if (status.ok) {
      expect(status.value).toMatchObject({ feature: 'auth', risk: 'core', actionable: false });
    }
  });

  it('protected sin aprobación: propone SIN efecto real (frena en el gate HITL)', () => {
    expect(getFeatureOverride('agentic_trigger_schedule')).toBeUndefined();
    const result = runServiceTool('enable_service', { feature: 'agentic_trigger_schedule' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.guardrail).toBe('service_change_requires_human_approval');
    const value = result.value as { applied: boolean; proposal: Record<string, unknown> };
    expect(value.applied).toBe(false);
    expect(value.proposal.__kind).toBe(SERVICE_PROPOSAL_KIND);
    expect(value.proposal).toMatchObject({
      action: 'enable_service',
      feature: 'agentic_trigger_schedule',
      risk: 'protected',
      requires: 'human_approval',
    });
    // Guardrail central: sin approvedBy NO se toca feature_overrides.
    expect(getFeatureOverride('agentic_trigger_schedule')).toBeUndefined();
  });

  it('premium también es protected (propuesta sin efecto)', () => {
    const result = runServiceTool('disable_service', { feature: 'video_generation' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.guardrail).toBe('service_change_requires_human_approval');
    expect(getFeatureOverride('video_generation')).toBeUndefined();
  });

  it('protected con approvedBy: aplica con override true (default-OFF)', () => {
    const result = runServiceTool('enable_service', { feature: 'agentic_trigger_schedule' }, { approvedBy: 'tester' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toMatchObject({ applied: true, state: 'on' });
    expect(getFeatureOverride('agentic_trigger_schedule')).toBe(true);
  });

  it('standard: cambio directo, con semántica de enable igual que el toggle manual', () => {
    const off = runServiceTool('disable_service', { feature: 'social_inbox' });
    expect(off.ok).toBe(true);
    expect(getFeatureOverride('social_inbox')).toBe(false);
    // enable de un base NO default-OFF borra el override (vuelve al default).
    const on = runServiceTool('enable_service', { feature: 'social_inbox' });
    expect(on.ok).toBe(true);
    expect(getFeatureOverride('social_inbox')).toBeUndefined();
    expect(serviceState('social_inbox')).toBe('on');
  });
});

describe('dispatch en makeToolExecutor (goal-runner)', () => {
  const baseCtx = {
    runId: `run-${randomUUID()}`,
    tenantId: tenant(),
    nodeId: 'tool',
    attempt: 1,
    signal: new AbortController().signal,
  };

  it('tool_mcp de servicios despacha real; las demás tools conservan el stub', async () => {
    const executor = makeToolExecutor();

    const stub = (await executor({ ...baseCtx, config: { goal_type: 'tool_mcp', tool: 'search' } })) as {
      value: { tool: string | null; result: null };
    };
    expect(stub.value).toEqual({ tool: 'search', result: null });

    const protectedResult = (await executor({
      ...baseCtx,
      config: { goal_type: 'tool_mcp', tool: 'enable_service', arguments: { feature: 'agentic_runtime' } },
    })) as { ok: boolean; guardrail?: string; value: { applied: boolean; proposal?: { __kind: string } } };
    expect(protectedResult.ok).toBe(true);
    expect(protectedResult.guardrail).toBe('service_change_requires_human_approval');
    expect(protectedResult.value.applied).toBe(false);
    expect(protectedResult.value.proposal?.__kind).toBe(SERVICE_PROPOSAL_KIND);
    expect(getFeatureOverride('agentic_runtime')).toBeUndefined();

    const standardResult = (await executor({
      ...baseCtx,
      tenantId: 'default',
      config: { goal_type: 'tool_mcp', tool: 'disable_service', arguments: { feature: 'telegram' } },
    })) as { ok: boolean; value: { applied: boolean } };
    expect(standardResult.ok).toBe(true);
    expect(standardResult.value.applied).toBe(true);
    expect(getFeatureOverride('telegram')).toBe(false);
  });

  it('CW-131.1: corrida de tenant no-owner hasta un servicio standard propone (sin efecto)', async () => {
    const executor = makeToolExecutor();
    const t = tenant();
    const result = (await executor({
      ...baseCtx,
      tenantId: t,
      config: { goal_type: 'tool_mcp', tool: 'disable_service', arguments: { feature: 'telegram' } },
    })) as { ok: boolean; guardrail?: string; value: { applied: boolean; proposal?: { __kind: string; risk: string } } };
    expect(result.ok).toBe(true);
    expect(result.guardrail).toBe('service_change_requires_human_approval');
    expect(result.value.applied).toBe(false);
    expect(result.value.proposal?.__kind).toBe(SERVICE_PROPOSAL_KIND);
    expect(result.value.proposal?.risk).toBe('standard');
    // Sin efecto en ningún scope: ni la fila global ni la del tenant.
    expect(getFeatureOverride('telegram')).toBeUndefined();
    expect(getFeatureOverride('telegram', t)).toBeUndefined();
    expect(serviceState('telegram', t)).toBe('on');
  });
});

describe('applyServiceProposal (efecto real al aprobar el gate)', () => {
  function servicePlan(goalId: string): GoalPlan {
    return {
      goal_id: goalId,
      nodes: [
        {
          id: 'activar',
          type: 'tool_mcp',
          depends_on: [],
          approval: 'always',
          config: { tool: 'enable_service', arguments: { feature: 'agentic_trigger_schedule' } },
        },
      ],
    };
  }

  it('null cuando el nodo no tiene propuesta de servicio', () => {
    expect(applyServiceProposal(`run-${randomUUID()}`, 'activar', tenant(), 'tester')).toBeNull();
  });

  it('flujo completo: propuesta -> bandeja -> aprobación humana -> override aplicado -> goal cierra', async () => {
    clearFeatureOverrides();
    setFeatureOverride('agentic_runtime', true);
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Encender trigger por horario', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: servicePlan(goal.id) });

    const result = await executeGoal(t, goal.id, { llm: async () => 'ok' });
    expect(result.status).toBe('started');
    const runId = result.runId!;

    // El guardrail frena la corrida en el gate: la propuesta NO tuvo efecto.
    const run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(runId) as { status: string };
    expect(run.status).toBe('awaiting_human');
    expect(getFeatureOverride('agentic_trigger_schedule')).toBeUndefined();
    expect(getAgentGoal(t, goal.id)!.status).toBe('active');

    // La bandeja lista el nodo con la propuesta como artefacto.
    const pending = listPendingApprovals(t);
    const item = pending.find((p) => p.runId === runId && p.nodeId === 'activar');
    expect(item).toBeDefined();
    expect((item!.artifact as { proposal?: { __kind: string } })?.proposal?.__kind).toBe(SERVICE_PROPOSAL_KIND);

    // La ruta de aprobación (mismo orden que agentic-routes.ts): primero el
    // efecto real con actor humano, después resolveNodeApproval. CW-131.1: el
    // override queda en la fila del tenant (la global no se toca).
    const applied = applyServiceProposal(runId, 'activar', t, 'tester');
    expect(applied?.ok).toBe(true);
    expect(getFeatureOverride('agentic_trigger_schedule', t)).toBe(true);
    expect(getFeatureOverride('agentic_trigger_schedule')).toBeUndefined();
    expect(serviceState('agentic_trigger_schedule', t)).toBe('on');

    resolveNodeApproval(runId, 'activar', { approve: true, reason: 'ok' });
    const resumed = await resumeGoal(t, goal.id, { llm: async () => 'ok' });
    expect(resumed.status).toBe('resumed');
    const runAfter = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(runId) as { status: string };
    expect(runAfter.status).toBe('completed');
    expect(getAgentGoal(t, goal.id)!.status).toBe('done');
  });
});

describe('CW-131.1: feature_overrides por tenant', () => {
  it('fila del tenant gana sobre la global; sin fila del tenant hereda la global', () => {
    const t = tenant();
    setFeatureOverride('social_inbox', false); // global off
    expect(getFeatureOverride('social_inbox')).toBe(false);
    expect(getFeatureOverride('social_inbox', t)).toBe(false); // hereda global
    setFeatureOverride('social_inbox', true, t); // tenant la prende solo para él
    expect(getFeatureOverride('social_inbox', t)).toBe(true);
    expect(getFeatureOverride('social_inbox')).toBe(false); // global intacta
    expect(serviceState('social_inbox', t)).toBe('on');
    expect(serviceState('social_inbox')).toBe('off');
  });

  it('back-compat: sin tenantId resuelve la fila global (comportamiento pre-CW-131)', () => {
    setFeatureOverride('telegram', false, 'acme-corp');
    expect(getFeatureOverride('telegram')).toBeUndefined();
    expect(getFeatureOverride('telegram', 'acme-corp')).toBe(false);
    setFeatureOverride('telegram', false); // global
    expect(getFeatureOverride('telegram')).toBe(false);
  });

  it('deleteFeatureOverride por tenant no toca la global y viceversa', () => {
    const t = tenant();
    setFeatureOverride('social_inbox', false);
    setFeatureOverride('social_inbox', true, t);
    deleteFeatureOverride('social_inbox', t);
    expect(getFeatureOverride('social_inbox', t)).toBe(false); // vuelve a heredar global
    expect(getFeatureOverride('social_inbox')).toBe(false);
    deleteFeatureOverride('social_inbox');
    expect(getFeatureOverride('social_inbox', t)).toBeUndefined();
  });

  it('corrida del owner (tenant default) aplica directo sobre la fila global', () => {
    const result = runServiceTool('disable_service', { feature: 'telegram' }, { tenantId: 'default' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toMatchObject({ applied: true, state: 'off' });
    expect(getFeatureOverride('telegram')).toBe(false);
  });

  it('aprobar la propuesta de un tenant escribe su fila; la bandeja del owner ve el global intacto', () => {
    const t = tenant();
    const runId = `run-${randomUUID()}`;
    db.prepare(`INSERT INTO agent_runs (id, tenant_id, goal_id, status, budget_json) VALUES (?, ?, ?, 'awaiting_human', '{}')`).run(
      runId,
      t,
      `goal-${randomUUID()}`
    );
    // Simula el artefacto persistido por el gate HITL (mismo shape que el executor).
    setBlackboardEntry(runId, t, 'n1', {
      proposal: {
        __kind: SERVICE_PROPOSAL_KIND,
        action: 'disable_service',
        feature: 'telegram',
        label: 'Telegram',
        risk: 'standard',
        requires: 'human_approval',
        applied: false,
      },
    });
    const applied = applyServiceProposal(runId, 'n1', t, 'owner-human');
    expect(applied?.ok).toBe(true);
    expect(getFeatureOverride('telegram', t)).toBe(false);
    expect(getFeatureOverride('telegram')).toBeUndefined();
  });
});
