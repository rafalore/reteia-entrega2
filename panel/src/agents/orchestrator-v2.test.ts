/**
 * orchestrator-v2.test.ts - Test suite del nucleo del runtime agentico v2.
 *
 * Cubre el runner orientado a eventos: fan-out paralelo con barreras,
 * timeout -> reintento -> agotamiento (replan/awaiting_human), cancelacion,
 * resume tras crash (skip de nodos completados), guardrails de presupuesto,
 * degradacion a Ollama y re-drive idempotente. Los executors son funciones
 * inyectadas (sin providers reales) y los timeouts/backoffs se mantienen en
 * 5-50ms para que la suite sea rapida.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, mock } from 'bun:test';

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

import { db } from '../db';
import {
  createAgentRun,
  getAgentRun,
  getRunBudget,
  appendWorkflowEvent,
  listWorkflowEvents,
  getTenantBudget,
  setTenantBudgetLimits,
  resetTenantBudget,
  upsertAgentRole,
  deleteAgentRole,
} from '../db';
import {
  startAgentRunV2,
  resumeAgentRun,
  cancelAgentRun,
  resolveNodeApproval,
  editNodeArtifact,
  type V2Graph,
  type V2NodeExecutor,
  type V2NodeResult,
} from './orchestrator-v2';
import * as actualLlm from '../llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { resetEntitlementsCache } from '../entitlements';

/**
 * Captura de las llamadas al fallback Ollama (CW-103 HIGH-2): el default
 * executor debe reconstruir el prompt (paso + goal_type + inputs) y pasar un
 * system de piso en vez de correr `config.prompt` crudo con system vacio.
 */
const ollamaCalls: Array<{ prompt: string; system?: string }> = [];
mock.module('../llm', () => ({
  ...actualLlm,
  generateWithOllama: async (prompt: string, _model: string, system?: string) => {
    ollamaCalls.push({ prompt, system });
    return { success: true, text: 'respuesta ollama mock' };
  },
}));
afterAll(() => {
  mock.module('../llm', () => __realLlm);
});

const TENANT = 'tenant-orch-v2';

/**
 * Limpia las tablas que toca esta suite.
 */
function cleanTables(): void {
  db.exec('DELETE FROM workflow_events');
  db.exec('DELETE FROM llm_calls');
  db.exec('DELETE FROM blackboard_entries');
  db.exec('DELETE FROM agent_runs');
  db.exec('DELETE FROM workflow_definitions');
  db.exec("DELETE FROM notifications WHERE title LIKE 'Agentes: %'");
  db.exec("DELETE FROM tenant_budgets WHERE tenant_id LIKE 'tenant-orch-%'");
  deleteAgentRole(TENANT, 'supervisor');
}

/**
 * Devuelve las notificaciones no leidas que el runtime agentico creo (filtra
 * por el prefijo del titulo para no mezclar con avisos de otros modulos).
 */
function unreadNotifications(): Array<{ id: number; type: string; title: string; message: string; link: string | null }> {
  return db.prepare("SELECT id, type, title, message, link FROM notifications WHERE is_read = 0 AND title LIKE 'Agentes: %' ORDER BY id").all() as Array<{
    id: number;
    type: string;
    title: string;
    message: string;
    link: string | null;
  }>;
}

/**
 * Devuelve los tipos de evento de una corrida en orden de seq.
 */
function eventTypes(runId: string): Array<{ type: string; seq: number; payload: Record<string, unknown> }> {
  return listWorkflowEvents(runId).map((e) => ({
    type: e.type,
    seq: e.seq,
    payload: JSON.parse(e.payload_json || '{}'),
  }));
}

function seqOf(events: Array<{ type: string; seq: number; payload: Record<string, unknown> }>, type: string, nodeId?: string): number {
  const found = events.find((e) => e.type === type && (nodeId === undefined || e.payload.node_id === nodeId));
  if (!found) throw new Error(`evento ${type} ${nodeId ?? ''} no encontrado`);
  return found.seq;
}

/**
 * Orchestrator v2 - valida el runner orientado a eventos (CW-90 slice 2).
 */
describe('Orchestrator v2', () => {
  beforeEach(() => {
    cleanTables();
  });

  afterEach(() => {
    cleanTables();
  });

  /**
   * it - Verifica fan-out paralelo real y que la barrera espera a todas las deps.
   *
   * a tarda 30ms y b 5ms: si fueran secuenciales, b no podria completar antes
   * que a. La barrera debe completar despues de ambas, y c despues de la barrera.
   */
  it('fan-out paralelo: la barrera espera a todas sus dependencias', async () => {
    const delays: Record<string, number> = { a: 30, b: 5 };
    const llmExecutor: V2NodeExecutor = async (ctx) => {
      await new Promise((r) => setTimeout(r, delays[ctx.nodeId] ?? 1));
      return { ok: true, value: ctx.nodeId, usage: { provider: 'fake', model: 'm', tokens_in: 1, tokens_out: 1 } };
    };
    const graph: V2Graph = {
      nodes: [
        { id: 'a', type: 'llm' },
        { id: 'b', type: 'llm' },
        { id: 'sync', type: 'barrier', depends_on: ['a', 'b'] },
        { id: 'c', type: 'llm', depends_on: ['sync'] },
      ],
    };

    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { llm: llmExecutor },
      defaultTimeoutMs: 2000,
      backoffBaseMs: 1,
    });

    expect(outcome.status).toBe('completed');
    const events = eventTypes(outcome.runId);
    const startedA = seqOf(events, 'agentic.node_started', 'a');
    const startedB = seqOf(events, 'agentic.node_started', 'b');
    const completedA = seqOf(events, 'agentic.node_completed', 'a');
    const completedB = seqOf(events, 'agentic.node_completed', 'b');
    const completedSync = seqOf(events, 'agentic.node_completed', 'sync');
    const completedC = seqOf(events, 'agentic.node_completed', 'c');

    // Paralelismo real: ambos arrancan antes de que termine cualquiera,
    // y el mas rapido (b) completa antes que el lento (a).
    expect(startedA).toBeLessThan(completedB);
    expect(startedB).toBeLessThan(completedA);
    expect(completedB).toBeLessThan(completedA);
    // Barrera: completa despues de todas sus dependencias; c despues de ella.
    expect(completedSync).toBeGreaterThan(completedA);
    expect(completedSync).toBeGreaterThan(completedB);
    expect(completedC).toBeGreaterThan(completedSync);
    // Plan emitido al inicio (evento agentic.plan).
    expect(events[0].type).toBe('agentic.plan');
  });

  /**
   * it - Cubre timeout -> reintento -> agotamiento -> replan (paused) ->
   * resume -> segundo agotamiento -> awaiting_human con abstain.
   */
  it('timeout con reintentos agotados: replan + paused, luego awaiting_human', async () => {
    let calls = 0;
    const slowExecutor: V2NodeExecutor = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 50));
      return { ok: true, value: 'listo' };
    };
    const graph: V2Graph = {
      nodes: [{ id: 'lento', type: 'tool', timeout_ms: 10, retries: 1 }],
    };
    const opts = {
      tenantId: TENANT,
      graph,
      executors: { tool: slowExecutor },
      backoffBaseMs: 1,
    } as const;

    const first = await startAgentRunV2(opts);
    expect(first.status).toBe('paused');
    expect(calls).toBe(2); // intento 1 + reintento
    let events = eventTypes(first.runId);
    expect(events.filter((e) => e.type === 'agentic.node_failed')).toHaveLength(2);
    const replan = events.find((e) => e.type === 'agentic.replan');
    expect(replan).toBeDefined();
    expect(replan!.payload.attempt).toBe(1);
    expect(replan!.payload.run_id).toBe(first.runId);

    // Resume: re-drive con intentos 3 y 4, sin replans disponibles -> awaiting_human.
    const second = await resumeAgentRun(first.runId, opts);
    expect(second.status).toBe('awaiting_human');
    expect(calls).toBe(4);
    events = eventTypes(first.runId);
    expect(events.filter((e) => e.type === 'agentic.node_failed')).toHaveLength(4);
    expect(events.filter((e) => e.type === 'agentic.replan')).toHaveLength(1);
    const abstain = events.find((e) => e.type === 'agentic.abstain');
    expect(abstain).toBeDefined();
    expect(abstain!.payload.escalate_to).toBe('HUMAN');
    expect(abstain!.payload.reason).toBe('node_failed');
  });

  /**
   * it - Confirma que cancelar aborta la corrida y corta la emision de eventos.
   */
  it('cancelacion: aborta la corrida y los nodos en vuelo no emiten mas eventos', async () => {
    const graph: V2Graph = {
      nodes: [
        { id: 'a', type: 'tool' },
        { id: 'b', type: 'tool', depends_on: ['a'] },
      ],
    };
    let startedResolve: (() => void) | null = null;
    const started = new Promise<void>((r) => { startedResolve = r; });
    const executorA: V2NodeExecutor = async (ctx) => {
      startedResolve?.();
      // Espera la senal de abort (o un tope de seguridad para no colgar el test).
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 5000);
        ctx.signal.addEventListener('abort', () => {
          clearTimeout(t);
          resolve();
        });
      });
      return { ok: true, value: 'a' };
    };
    const executorB: V2NodeExecutor = async () => ({ ok: true, value: 'b' });

    const promise = startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: (ctx) => (ctx.nodeId === 'a' ? executorA(ctx) : executorB(ctx)) },
      backoffBaseMs: 1,
    });
    await started;
    // El runId no se expone hasta que termina; lo buscamos por tenant/status.
    const row = db.prepare("SELECT id FROM agent_runs WHERE tenant_id = ? AND status = 'running'").get(TENANT) as { id: string };
    expect(row).toBeDefined();

    cancelAgentRun(row.id);
    const outcome = await promise;
    expect(outcome.status).toBe('aborted');

    const events = eventTypes(row.id);
    expect(events.some((e) => e.type === 'agentic.node_completed')).toBe(false);
    expect(events.some((e) => e.payload.node_id === 'b')).toBe(false);
    expect(getAgentRun(row.id)!.status).toBe('aborted');
  });

  /**
   * it - Simula crash: un nodo completado en el log se salta al reanudar.
   */
  it('crash resume: reconstruye desde workflow_events y solo ejecuta lo pendiente', async () => {
    const run = createAgentRun(TENANT);
    const graph: V2Graph = {
      nodes: [
        { id: 'a', type: 'tool' },
        { id: 'b', type: 'tool' },
      ],
    };
    // Estado previo al crash: plan + nodo a completo (b quedo pendiente).
    appendWorkflowEvent(run.id, TENANT, 'agentic.plan', { plan_id: 'p', steps: [], difficulty_tier: 'NORMAL' }, `${run.id}:plan`);
    appendWorkflowEvent(run.id, TENANT, 'agentic.node_started', { run_id: run.id, node_id: 'a', attempt: 1 }, `${run.id}:a:1:start`);
    appendWorkflowEvent(run.id, TENANT, 'agentic.node_completed', { run_id: run.id, node_id: 'a', attempt: 1 }, `${run.id}:a:1:ok`);

    const executed: string[] = [];
    const toolExecutor: V2NodeExecutor = async (ctx) => {
      executed.push(ctx.nodeId);
      return { ok: true, value: ctx.nodeId };
    };

    const outcome = await resumeAgentRun(run.id, {
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
    });

    expect(outcome.status).toBe('completed');
    expect(executed).toEqual(['b']); // 'a' no se re-ejecuto

    // Re-drive idempotente: resumir de nuevo no ejecuta ni emite nada nuevo.
    const eventsBefore = listWorkflowEvents(run.id).length;
    const again = await resumeAgentRun(run.id, {
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
    });
    expect(again.status).toBe('completed');
    expect(executed).toEqual(['b']);
    expect(listWorkflowEvents(run.id)).toHaveLength(eventsBefore);
  });

  /**
   * it - Agotamiento de presupuesto del tenant: pausa + abstain, y el resume
   * solo avanza cuando el presupuesto se libera.
   */
  it('presupuesto: budget_exhausted pausa con abstain y resume tras reset', async () => {
    setTenantBudgetLimits(TENANT, { tokensLimit: 10 });
    const graph: V2Graph = { nodes: [{ id: 'gen', type: 'llm' }] };
    let llmCalls = 0;
    const llmExecutor: V2NodeExecutor = async () => {
      llmCalls += 1;
      return { ok: true, value: 'texto', usage: { provider: 'fake', model: 'm', tokens_in: 60, tokens_out: 40 } };
    };
    const opts = { tenantId: TENANT, graph, executors: { llm: llmExecutor }, backoffBaseMs: 1 } as const;

    const first = await startAgentRunV2(opts);
    expect(first.status).toBe('paused');
    expect(llmCalls).toBe(1); // la llamada se hizo, el consume no cupo
    let events = eventTypes(first.runId);
    const abstain = events.find((e) => e.type === 'agentic.abstain');
    expect(abstain).toBeDefined();
    expect(abstain!.payload.reason).toBe('budget_exhausted');
    expect(abstain!.payload.escalate_to).toBe('HUMAN');
    // El nodo no completo: no hay evento de completed.
    expect(events.some((e) => e.type === 'agentic.node_completed')).toBe(false);

    // Resume sin liberar presupuesto: vuelve a pausar (dedup del abstain).
    const second = await resumeAgentRun(first.runId, opts);
    expect(second.status).toBe('paused');
    expect(llmCalls).toBe(2);
    events = eventTypes(first.runId);
    expect(events.filter((e) => e.type === 'agentic.abstain')).toHaveLength(1);

    // Se libera y amplia el presupuesto: resume completa y contabiliza.
    resetTenantBudget(TENANT);
    setTenantBudgetLimits(TENANT, { tokensLimit: 1000 });
    const third = await resumeAgentRun(first.runId, opts);
    expect(third.status).toBe('completed');
    const finalEvents = eventTypes(first.runId);
    expect(finalEvents.some((e) => e.type === 'agentic.node_completed')).toBe(true);
    expect(getTenantBudget(TENANT)!.tokens_used).toBe(100);
    expect(getRunBudget(getAgentRun(first.runId)!).llm_calls).toBe(1);
  });

  /**
   * it - CW-131.2: wallet gate de cuota mensual. Sin cupo de llm_calls el nodo
   * llm pausa ANTES de llamar al executor, con abstain quota_exhausted.
   */
  it('CW-131.2: quota_exhausted pausa un nodo llm sin cupo (fail-closed, sin ejecutar el LLM)', async () => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    resetEntitlementsCache();
    db.prepare(
      `INSERT INTO entitlement_snapshots (tenant_id, payload, fetched_at) VALUES (?, ?, ?)
       ON CONFLICT(tenant_id) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`
    ).run(
      TENANT,
      JSON.stringify({
        tenantId: TENANT,
        status: 'active',
        plan: 'growth',
        flags: { llm_calls_month: 0 },
        partnerId: null,
        fetchedAt: Date.now(),
      }),
      new Date().toISOString()
    );

    const graph: V2Graph = { nodes: [{ id: 'gen', type: 'llm' }] };
    let llmCalls = 0;
    const llmExecutor: V2NodeExecutor = async () => {
      llmCalls += 1;
      return { ok: true, value: 'texto', usage: { provider: 'fake', model: 'm', tokens_in: 1, tokens_out: 1 } };
    };

    const first = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { llm: llmExecutor },
      backoffBaseMs: 1,
    });
    expect(first.status).toBe('paused');
    expect(llmCalls).toBe(0); // el gate freno antes del executor: nada se gasto.
    const abstain = eventTypes(first.runId).find((e) => e.type === 'agentic.abstain');
    expect(abstain).toBeDefined();
    expect(abstain!.payload.reason).toBe('quota_exhausted');
    expect(abstain!.payload.detail).toBe('quota_llm_calls');
    expect(eventTypes(first.runId).some((e) => e.type === 'agentic.node_completed')).toBe(false);

    delete process.env.ENTITLEMENTS_BACKEND;
    resetEntitlementsCache();
    db.prepare('DELETE FROM entitlement_snapshots WHERE tenant_id = ?').run(TENANT);
    db.prepare('DELETE FROM quota_usage WHERE tenant_id = ?').run(TENANT);
  });

  /**
   * it - CW-131.3: defense-in-depth cross-tenant. Las rutas ya validan
   * pertenencia (404 fail-closed), pero los helpers run-scoped son publicos
   * para callers internos: si el caller declara tenantId y no coincide con
   * el de la corrida, tiene que lanzar.
   */
  it('CW-131.3: cross-tenant access denied en start/resume/gate/edit', async () => {
    const OTHER = 'tenant-orch-v2-otro';
    const graph: V2Graph = { nodes: [{ id: 'gen', type: 'tool' }] };
    const toolExecutor: V2NodeExecutor = async () => ({ ok: true, value: 'listo' });
    const opts = {
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
    } as const;

    const done = await startAgentRunV2(opts);
    expect(done.status).toBe('completed');

    // startAgentRunV2 re-disparando una corrida ajena.
    await expect(startAgentRunV2({ ...opts, runId: done.runId, tenantId: OTHER })).rejects.toThrow(
      /Cross-tenant access denied/
    );
    // resumeAgentRun ajeno: lanza aunque la corrida este completada.
    await expect(resumeAgentRun(done.runId, { ...opts, tenantId: OTHER })).rejects.toThrow(
      /Cross-tenant access denied/
    );

    // resolveNodeApproval / editNodeArtifact con tenantId ajeno.
    expect(() => resolveNodeApproval(done.runId, 'gen', { approve: true }, { tenantId: OTHER })).toThrow(
      /Cross-tenant access denied/
    );
    expect(() => editNodeArtifact(done.runId, 'gen', 'valor', { tenantId: OTHER })).toThrow(
      /Cross-tenant access denied/
    );

    // Con el tenant correcto (o sin declararlo) no lanza.
    expect(resolveNodeApproval(done.runId, 'gen', { approve: true }, { tenantId: TENANT })).toBe('completed');
    expect(editNodeArtifact(done.runId, 'gen', 'valor corregido', { tenantId: TENANT })).toBe('completed');
    expect(editNodeArtifact(done.runId, 'gen', 'valor legacy', {})).toBe('completed');
  });

  /**
   * it - Degradacion a Ollama: con el flag del tenant, un provider que falla
   * se reintenta contra Ollama y la corrida completa; sin el flag, falla.
   */
  it('ollama fallback: opt-in por tenant rescata un nodo LLM con provider caido', async () => {
    const graph: V2Graph = { nodes: [{ id: 'gen', type: 'llm', retries: 0 }] };
    const failingProvider: V2NodeExecutor = async () => ({ ok: false, error: 'HTTP 429: quota exceeded' });
    const ollamaMock: V2NodeExecutor = async () => ({
      ok: true,
      value: 'respuesta local',
      usage: { provider: 'ollama', model: 'comway-default', tokens_out: 7 },
    });

    // OFF por default: el nodo falla y (sin replans en retries=0 -> replan 1) pausa.
    const off = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { llm: failingProvider },
      ollamaExecutor: ollamaMock,
      backoffBaseMs: 1,
    });
    expect(off.status).toBe('paused');
    expect(eventTypes(off.runId).some((e) => e.type === 'agentic.node_completed')).toBe(false);

    // ON: el fallback rescata la corrida.
    upsertAgentRole(TENANT, 'supervisor', { ollama_fallback_enabled: true });
    const on = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { llm: failingProvider },
      ollamaExecutor: ollamaMock,
      backoffBaseMs: 1,
    });
    expect(on.status).toBe('completed');
    const events = eventTypes(on.runId);
    const completed = events.find((e) => e.type === 'agentic.node_completed');
    expect(completed).toBeDefined();
    expect(completed!.payload.fallback).toBe('ollama');
    expect(getRunBudget(getAgentRun(on.runId)!).llm_calls).toBe(1);
  });

  /**
   * it - CW-103 HIGH-2: el executor Ollama DEFAULT (sin inyeccion) reconstruye
   * el prompt desde goal_type/inputs y siempre manda system de piso.
   */
  it('ollama fallback default: reconstruye el prompt y manda system de piso (CW-103)', async () => {
    upsertAgentRole(TENANT, 'supervisor', { ollama_fallback_enabled: true });
    ollamaCalls.length = 0;
    const graph: V2Graph = {
      nodes: [
        {
          id: 'gen',
          type: 'llm',
          retries: 0,
          config: { goal_type: 'generate_text', inputs: { tema: 'WiFi 7' } },
        },
      ],
    };
    const failingProvider: V2NodeExecutor = async () => ({ ok: false, error: 'HTTP 500: provider caido' });
    const run = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { llm: failingProvider },
      backoffBaseMs: 1,
    });
    expect(run.status).toBe('completed');
    expect(ollamaCalls).toHaveLength(1);
    expect(ollamaCalls[0].prompt).toContain('Paso: gen');
    expect(ollamaCalls[0].prompt).toContain('generate_text');
    expect(ollamaCalls[0].prompt).toContain('WiFi 7');
    expect(typeof ollamaCalls[0].system).toBe('string');
    expect((ollamaCalls[0].system ?? '').length).toBeGreaterThan(0);
  });

  /**
   * it - El resume es seguro: no-op sobre corrida completada, en curso o abortada.
   */
  it('resume seguro: no-op sobre corrida completada, en curso o abortada', async () => {
    const graph: V2Graph = { nodes: [{ id: 'a', type: 'tool' }] };
    const toolExecutor: V2NodeExecutor = async () => ({ ok: true, value: 'a' });
    const opts = { tenantId: TENANT, graph, executors: { tool: toolExecutor }, backoffBaseMs: 1 } as const;

    // Completada: resume no hace nada.
    const done = await startAgentRunV2(opts);
    expect(done.status).toBe('completed');
    expect((await resumeAgentRun(done.runId, opts)).status).toBe('completed');

    // En curso: resume devuelve el status actual sin interferir.
    const run2 = createAgentRun(TENANT);
    const slowOpts = {
      tenantId: TENANT,
      runId: run2.id,
      graph: { nodes: [{ id: 'z', type: 'tool' }] } as V2Graph,
      executors: {
        tool: async (ctx: { signal: AbortSignal }) => {
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, 5000);
            ctx.signal.addEventListener('abort', () => {
              clearTimeout(t);
              resolve();
            });
          });
          return { ok: true, value: 'z' };
        },
      },
      backoffBaseMs: 1,
    };
    const pending = startAgentRunV2(slowOpts);
    await new Promise((r) => setTimeout(r, 30));
    const during = await resumeAgentRun(run2.id, { ...slowOpts, executors: { tool: toolExecutor } });
    expect(during.status).toBe('running');
    cancelAgentRun(run2.id);
    const outcome = await pending;
    expect(outcome.status).toBe('aborted');
    expect((await resumeAgentRun(run2.id, slowOpts)).status).toBe('aborted');
  });

  /**
   * it - Al pausarse por presupuesto, el usuario recibe UNA notificacion no
   * leida que explica que paso y como reanudar.
   */
  it('notificaciones: budget_exhausted avisa una vez y explica como reanudar', async () => {
    setTenantBudgetLimits(TENANT, { tokensLimit: 10 });
    const graph: V2Graph = { nodes: [{ id: 'gen', type: 'llm' }] };
    const llmExecutor: V2NodeExecutor = async () => ({
      ok: true,
      value: 'texto',
      usage: { provider: 'fake', model: 'm', tokens_in: 60, tokens_out: 40 },
    });

    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { llm: llmExecutor },
      backoffBaseMs: 1,
    });
    expect(outcome.status).toBe('paused');

    const notifs = unreadNotifications();
    expect(notifs).toHaveLength(1);
    expect(notifs[0].type).toBe('warning');
    expect(notifs[0].title).toContain(outcome.runId.slice(0, 8));
    expect(notifs[0].message).toContain('presupuesto');
    expect(notifs[0].message).toContain('reanud');
  });

  /**
   * it - Pausar dos veces la misma corrida (resume sin liberar presupuesto)
   * no duplica el aviso: el dedup por corrida + tipo mantiene una sola
   * notificacion.
   */
  it('notificaciones: pausar dos veces la misma corrida no duplica el aviso', async () => {
    setTenantBudgetLimits(TENANT, { tokensLimit: 10 });
    const graph: V2Graph = { nodes: [{ id: 'gen', type: 'llm' }] };
    const llmExecutor: V2NodeExecutor = async () => ({
      ok: true,
      value: 'texto',
      usage: { provider: 'fake', model: 'm', tokens_in: 60, tokens_out: 40 },
    });
    const opts = { tenantId: TENANT, graph, executors: { llm: llmExecutor }, backoffBaseMs: 1 } as const;

    const first = await startAgentRunV2(opts);
    expect(first.status).toBe('paused');
    expect(unreadNotifications()).toHaveLength(1);

    const second = await resumeAgentRun(first.runId, opts);
    expect(second.status).toBe('paused');
    expect(unreadNotifications()).toHaveLength(1);
  });

  /**
   * it - Replan y escalacion a humano generan avisos distintos para la misma
   * corrida: una por tipo, ambos accionables.
   */
  it('notificaciones: replan y escalacion generan un aviso por tipo por corrida', async () => {
    let calls = 0;
    const slowExecutor: V2NodeExecutor = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 50));
      return { ok: true, value: 'listo' };
    };
    const graph: V2Graph = { nodes: [{ id: 'lento', type: 'tool', timeout_ms: 10, retries: 1 }] };
    const opts = { tenantId: TENANT, graph, executors: { tool: slowExecutor }, backoffBaseMs: 1 } as const;

    const first = await startAgentRunV2(opts);
    expect(first.status).toBe('paused');
    let notifs = unreadNotifications();
    expect(notifs).toHaveLength(1);
    expect(notifs[0].title).toContain('reintentar');

    const second = await resumeAgentRun(first.runId, opts);
    expect(second.status).toBe('awaiting_human');
    notifs = unreadNotifications();
    expect(notifs).toHaveLength(2);
    // Primera la del replan, segunda la de la escalacion (orden de creacion).
    expect(notifs[0].title).toContain('reintentar');
    expect(notifs[1].title).toContain('revisión');
    expect(notifs[0].title).toContain(first.runId.slice(0, 8));
    expect(notifs[1].title).toContain(first.runId.slice(0, 8));
    expect(notifs[1].message).toContain('reanud');
  });
});
