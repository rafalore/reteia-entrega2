/**
 * runtime-db.test.ts - Test suite para la capa de datos del runtime agentico.
 *
 * Cubre las tablas congeladas del contrato (workflow_events, agent_runs,
 * llm_calls, blackboard_entries, tenant_budgets, agent_roles): orden y
 * dedup de eventos, contadores de presupuesto, TTL del blackboard,
 * guardrails por tenant/dia y CRUD de roles. Corre contra la base de
 * datos de test; no toca red ni LLMs.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

/**
 * beforeAll - Bootstrap determinístico del entorno de test.
 *
 * Garantiza los secretos minimos antes de importar modulos que los
 * requieren, con valores fijos para que las pruebas sean reproducibles.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db } from '../db';
import {
  createAgentRun,
  getAgentRun,
  getRunBudget,
  updateAgentRunStatus,
  listAgentRuns,
  appendWorkflowEvent,
  listWorkflowEvents,
  recordLlmCall,
  listLlmCalls,
  setBlackboardEntry,
  getBlackboardEntry,
  listBlackboardEntries,
  deleteBlackboardEntry,
  setTenantBudgetLimits,
  getTenantBudget,
  checkTenantBudget,
  consumeTenantBudget,
  resetTenantBudget,
  ensureTenantBudgetDefaults,
  DEFAULT_TENANT_BUDGET_CAPS,
  setFeatureOverride,
  clearFeatureOverrides,
  upsertAgentRole,
  getAgentRole,
  listAgentRoles,
  setAgentRoleEnabled,
  deleteAgentRole,
  createWorkflowDefinition,
  getWorkflowDefinitionByName,
} from '../db';

const TENANT = 'tenant-runtime-test';

/**
 * Limpia las tablas del runtime agentico para arrancar cada test desde cero.
 */
function cleanRuntimeTables(): void {
  db.exec('DELETE FROM workflow_events');
  db.exec('DELETE FROM llm_calls');
  db.exec('DELETE FROM blackboard_entries');
  db.exec('DELETE FROM agent_runs');
  db.exec('DELETE FROM agent_roles');
  db.exec('DELETE FROM workflow_definitions');
  db.exec("DELETE FROM tenant_budgets WHERE tenant_id LIKE 'tenant-runtime-%'");
}

/**
 * Runtime agentico (capa de datos) - valida el contrato CW-90 slice 1.
 */
describe('Runtime agentico (capa de datos)', () => {
  beforeEach(() => {
    cleanRuntimeTables();
  });

  afterEach(() => {
    cleanRuntimeTables();
  });

  /**
   * it - Verifica orden monotónico de seq y dedup por idempotency_key.
   *
   * Los eventos se ordenan por seq por corrida; repetir la misma clave de
   * idempotencia devuelve la fila existente sin consumir un seq nuevo.
   */
  it('appendWorkflowEvent: ordena por seq y deduplica por idempotency_key', () => {
    const run = createAgentRun(TENANT);
    const e1 = appendWorkflowEvent(run.id, TENANT, 'agentic.plan', { plan_id: 'p1' });
    const e2 = appendWorkflowEvent(run.id, TENANT, 'agentic.reflect', { verdict: 'PASS' });
    const e3 = appendWorkflowEvent(run.id, TENANT, 'agentic.synthesis', { sources: [] });

    expect(e1.seq).toBe(1);
    expect(e2.seq).toBe(2);
    expect(e3.seq).toBe(3);

    // Dedup: misma clave = mismo evento, sin fila nueva ni seq reusado.
    const first = appendWorkflowEvent(run.id, TENANT, 'agentic.handoff', { from_agent: 'supervisor' }, 'idem-e1');
    const again = appendWorkflowEvent(run.id, TENANT, 'agentic.handoff', { from_agent: 'planner' }, 'idem-e1');
    expect(again.id).toBe(first.id);
    expect(again.seq).toBe(first.seq);
    expect(JSON.parse(again.payload_json)).toEqual({ from_agent: 'supervisor' });

    // El evento nuevo sigue con seq 5 (el duplicado no consumio seq nuevo,
    // pero el primer insert con clave si ocupo el 4).
    const e4 = appendWorkflowEvent(run.id, TENANT, 'agentic.replan', { attempt: 1 });
    expect(e4.seq).toBe(5);

    const events = listWorkflowEvents(run.id);
    expect(events).toHaveLength(5);
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  /**
   * it - Confirma que los contadores del presupuesto del run suben con cada llamada.
   */
  it('recordLlmCall: actualiza contadores de presupuesto del run en la misma tx', () => {
    const run = createAgentRun(TENANT);
    recordLlmCall({
      runId: run.id,
      tenantId: TENANT,
      agentRole: 'planner',
      provider: 'ollama',
      model: 'qwen2.5',
      tokensIn: 100,
      tokensOut: 50,
    });
    recordLlmCall({
      runId: run.id,
      tenantId: TENANT,
      agentRole: 'critic',
      provider: 'ollama',
      model: 'qwen2.5',
      tokensIn: 200,
      tokensOut: 100,
    });

    const updated = getAgentRun(run.id)!;
    const budget = getRunBudget(updated);
    expect(budget.llm_calls).toBe(2);
    expect(budget.tokens).toBe(450);
    expect(budget.caps.llm_calls).toBe(12);
    expect(listLlmCalls(run.id)).toHaveLength(2);
  });

  /**
   * it - Verifica que la dedup por idempotency_key no cuenta dos veces.
   */
  it('recordLlmCall: idempotency_key evita doble conteo', () => {
    const run = createAgentRun(TENANT);
    const first = recordLlmCall({
      runId: run.id,
      tenantId: TENANT,
      agentRole: 'executor',
      provider: 'ollama',
      model: 'qwen2.5',
      tokensIn: 10,
      tokensOut: 5,
      idempotencyKey: 'llm-idem-1',
    });
    const second = recordLlmCall({
      runId: run.id,
      tenantId: TENANT,
      agentRole: 'executor',
      provider: 'ollama',
      model: 'qwen2.5',
      tokensIn: 999,
      tokensOut: 999,
      idempotencyKey: 'llm-idem-1',
    });

    expect(second.id).toBe(first.id);
    const budget = getRunBudget(getAgentRun(run.id)!);
    expect(budget.llm_calls).toBe(1);
    expect(budget.tokens).toBe(15);
    expect(listLlmCalls(run.id)).toHaveLength(1);
  });

  /**
   * it - Comprueba que el blackboard respeta el TTL y filtra entradas expiradas.
   */
  it('blackboard: TTL expira entradas y get/list las filtran', () => {
    const run = createAgentRun(TENANT);
    setBlackboardEntry(run.id, TENANT, 'draft:1', { text: 'hola' }, 3600);
    setBlackboardEntry(run.id, TENANT, 'permanente', { text: 'sin ttl' });

    const alive = getBlackboardEntry(run.id, 'draft:1');
    expect(alive).not.toBeUndefined();
    expect(JSON.parse(alive!.value_json)).toEqual({ text: 'hola' });

    // Forzar expiración escribiendo un TTL en el pasado.
    db.prepare("UPDATE blackboard_entries SET ttl_expires_at = '2020-01-01T00:00:00.000Z' WHERE run_id = ? AND key = 'draft:1'").run(
      run.id
    );
    expect(getBlackboardEntry(run.id, 'draft:1')).toBeUndefined();
    expect(listBlackboardEntries(run.id)).toHaveLength(1);
    expect(listBlackboardEntries(run.id)[0].key).toBe('permanente');

    // Sobrescribir sin TTL limpia la expiración.
    setBlackboardEntry(run.id, TENANT, 'draft:1', { text: 'renovado' });
    const renewed = getBlackboardEntry(run.id, 'draft:1');
    expect(renewed).not.toBeUndefined();
    expect(renewed!.ttl_expires_at).toBeNull();

    deleteBlackboardEntry(run.id, 'draft:1');
    expect(getBlackboardEntry(run.id, 'draft:1')).toBeUndefined();
  });

  /**
   * it - Valida chequeo y consumo de presupuesto por tenant/dia.
   */
  it('tenant_budgets: consume dentro del limite y rechaza sin consumir parcial', () => {
    setTenantBudgetLimits(TENANT, { tokensLimit: 1000, usdLimit: 1 });

    const before = checkTenantBudget(TENANT, { tokens: 500 });
    expect(before.allowed).toBe(true);

    const after = consumeTenantBudget(TENANT, { tokens: 600, usd: 0.5 });
    expect(after.allowed).toBe(true);
    expect(after.tokens_used).toBe(600);
    expect(after.usd_used).toBeCloseTo(0.5);

    // Exceder el limite de tokens: rechaza y no consume nada (ni usd).
    const denied = consumeTenantBudget(TENANT, { tokens: 500, usd: 0.6 });
    expect(denied.allowed).toBe(false);
    const row = getTenantBudget(TENANT)!;
    expect(row.tokens_used).toBe(600);
    expect(row.usd_used).toBeCloseTo(0.5);

    // Chequeo sin consumo no muta nada.
    checkTenantBudget(TENANT, { tokens: 99999 });
    expect(getTenantBudget(TENANT)!.tokens_used).toBe(600);

    resetTenantBudget(TENANT);
    const reset = getTenantBudget(TENANT)!;
    expect(reset.tokens_used).toBe(0);
    expect(reset.usd_used).toBe(0);
    // Los limites sobreviven al reset.
    expect(reset.tokens_limit).toBe(1000);
    expect(reset.usd_limit).toBe(1);
  });

  /**
   * it - Aísla presupuestos por periodo (dia distinto = fila distinta).
   */
  it('tenant_budgets: periodos distintos no comparten contadores', () => {
    setTenantBudgetLimits(TENANT, { tokensLimit: 100 }, '2026-09-15');
    setTenantBudgetLimits(TENANT, { tokensLimit: 100 }, '2026-09-16');
    consumeTenantBudget(TENANT, { tokens: 80 }, '2026-09-15');

    const day15 = checkTenantBudget(TENANT, { tokens: 30 }, '2026-09-15');
    expect(day15.allowed).toBe(false);
    const day16 = checkTenantBudget(TENANT, { tokens: 30 }, '2026-09-16');
    expect(day16.allowed).toBe(true);
  });

  /**
   * it - Recorre el CRUD de roles: alta, lectura, listado, toggle y borrado.
   */
  it('agent_roles: CRUD completo por tenant', () => {
    upsertAgentRole(TENANT, 'supervisor', { prompt: 'coordina' }, { preset: 'equilibrado' });
    upsertAgentRole(TENANT, 'critic', { prompt: 'evalua' }, { enabled: false });

    const sup = getAgentRole(TENANT, 'supervisor')!;
    expect(JSON.parse(sup.config_json)).toEqual({ prompt: 'coordina' });
    expect(sup.enabled).toBe(1);

    expect(listAgentRoles(TENANT)).toHaveLength(2);

    // Upsert actualiza config sin crear fila nueva.
    upsertAgentRole(TENANT, 'supervisor', { prompt: 'coordina v2' });
    expect(listAgentRoles(TENANT)).toHaveLength(2);
    expect(JSON.parse(getAgentRole(TENANT, 'supervisor')!.config_json)).toEqual({ prompt: 'coordina v2' });

    setAgentRoleEnabled(TENANT, 'critic', true);
    expect(getAgentRole(TENANT, 'critic')!.enabled).toBe(1);

    deleteAgentRole(TENANT, 'supervisor');
    expect(getAgentRole(TENANT, 'supervisor')).toBeUndefined();
    expect(listAgentRoles(TENANT)).toHaveLength(1);

    // Otro tenant no ve los roles.
    expect(listAgentRoles('tenant-runtime-otro')).toHaveLength(0);
  });

  /**
   * it - Verifica idempotencia de createAgentRun y transición de status.
   */
  it('agent_runs: createAgentRun deduplica por idempotency_key y actualiza status', () => {
    const a = createAgentRun(TENANT, { goalId: 'goal-1', idempotencyKey: 'run-idem-1' });
    const b = createAgentRun(TENANT, { goalId: 'goal-2', idempotencyKey: 'run-idem-1' });
    expect(b.id).toBe(a.id);
    expect(getAgentRun(a.id)!.goal_id).toBe('goal-1');
    expect(listAgentRuns(TENANT)).toHaveLength(1);

    expect(a.status).toBe('pending');
    expect(a.preset).toBe('equilibrado');
    updateAgentRunStatus(a.id, 'running');
    expect(getAgentRun(a.id)!.status).toBe('running');
    expect(listAgentRuns(TENANT, 'running')).toHaveLength(1);
    expect(listAgentRuns(TENANT, 'pending')).toHaveLength(0);
  });

  /**
   * it - Comprueba resolución de definiciones: tenant override cae al default del sistema.
   */
  it('workflow_definitions: override por tenant con fallback al default del sistema', () => {
    const sys = createWorkflowDefinition({ name: 'publicar-post', graph: { nodes: ['a'] } });
    createWorkflowDefinition({ name: 'publicar-post', tenantId: TENANT, graph: { nodes: ['b'] }, version: 2 });

    const forTenant = getWorkflowDefinitionByName('publicar-post', TENANT)!;
    expect(forTenant.tenant_id).toBe(TENANT);
    expect(JSON.parse(forTenant.graph_json)).toEqual({ nodes: ['b'] });

    const fallback = getWorkflowDefinitionByName('publicar-post', 'tenant-runtime-sin-def')!;
    expect(fallback.id).toBe(sys.id);
  });

  /**
   * it - CW-131.2: caps default del wallet al activar el runtime agentico.
   */
  it('tenant_budgets: ensureTenantBudgetDefaults crea la fila con caps default y no pisa una existente', () => {
    const t = 'tenant-runtime-cw1312';
    db.prepare("DELETE FROM tenant_budgets WHERE tenant_id = ?").run(t);

    const created = ensureTenantBudgetDefaults(t);
    expect(created.tokens_limit).toBe(DEFAULT_TENANT_BUDGET_CAPS.tokens);
    expect(created.usd_limit).toBe(DEFAULT_TENANT_BUDGET_CAPS.usd);
    expect(created.tokens_used).toBe(0);
    expect(created.usd_used).toBe(0);

    // Idempotente: una segunda llamada no pisa consumos ni límites.
    consumeTenantBudget(t, { tokens: 100 }, created.period);
    const again = ensureTenantBudgetDefaults(t);
    expect(again.tokens_used).toBe(100);
    expect(again.tokens_limit).toBe(DEFAULT_TENANT_BUDGET_CAPS.tokens);

    // Si el tenant ya configuró sus límites, se respetan.
    const custom = 'tenant-runtime-cw1312-custom';
    setTenantBudgetLimits(custom, { tokensLimit: 42, usdLimit: 1 }, created.period);
    const kept = ensureTenantBudgetDefaults(custom, created.period);
    expect(kept.tokens_limit).toBe(42);
    expect(kept.usd_limit).toBe(1);
  });

  /**
   * it - CW-131.2: prender el runtime garantiza wallet con caps para ese tenant.
   */
  it('feature_overrides: activar agentic_runtime asegura tenant_budgets (owner global -> default)', () => {
    const t = 'tenant-runtime-cw1312-rt';
    db.prepare("DELETE FROM tenant_budgets WHERE tenant_id = ?").run(t);
    db.prepare("DELETE FROM feature_overrides WHERE tenant_id IN ('', ?) AND feature = 'agentic_runtime'").run(t);

    // Override global (owner): la fila va al tenant simbólico 'default'.
    setFeatureOverride('agentic_runtime', true);
    expect(getTenantBudget('default')!.tokens_limit).toBe(DEFAULT_TENANT_BUDGET_CAPS.tokens);

    // Override por tenant: la fila va a ese tenant.
    setFeatureOverride('agentic_runtime', true, t);
    expect(getTenantBudget(t)!.usd_limit).toBe(DEFAULT_TENANT_BUDGET_CAPS.usd);

    // Apagar el flag no toca el presupuesto.
    setFeatureOverride('agentic_runtime', false, t);
    expect(getTenantBudget(t)).toBeDefined();
    clearFeatureOverrides();
    db.prepare("DELETE FROM tenant_budgets WHERE tenant_id IN ('default', ?)").run(t);
  });
});
