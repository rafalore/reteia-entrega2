/**
 * agentic-stress.test.ts - Stress + adversarial del runtime agentico
 * (CW-94, slice 2).
 *
 * Complemento del gauntlet happy path: presiona los bordes del sistema con
 * funciones reales y LLM/executors fake inyectados por API (sin mocks de
 * modulos).
 *
 * Cubre:
 * - Cola FIFO determinista: con cupo de 2 y 5 goals, la liberacion de un cupo
 *   drena la cola en orden de llegada (el drain hereda los executores de la
 *   corrida que libero, asi que el fake LLM se distingue por los inputs del
 *   plan, no por closure).
 * - Presupuesto del tenant: 4 pasos llm secuenciales de 100 tokens con tope
 *   250 pausan la corrida (abstain budget_exhausted) tras el 2do paso;
 *   resetTenantBudget + resumeGoal replayean saltando lo completado.
 * - Abort: cancelAgentRun sobre una corrida en vuelo deja el run 'aborted'
 *   sin cerrar el goal (la ejecucion interrumpida no drena la cola).
 * - Adversarial cross-tenant: un tenant B no puede leer ni mutar goals,
 *   triggers, approval memory, eventos de disparo, blackboard ni log de
 *   eventos del tenant A (fail-closed, incluye el hardening CW-94 de
 *   db.ts para getters run-scoped con tenantId).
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
  setFeatureOverride,
  clearFeatureOverrides,
  getBlackboardEntry,
  listBlackboardEntries,
  listApprovalMemory,
  listWorkflowEvents,
  setTenantBudgetLimits,
  resetTenantBudget,
} from '../db';
import {
  createAgentGoal,
  getAgentGoal,
  updateAgentGoal,
  type GoalPlan,
  type GoalLlmFn,
} from '../agents/goals';
import { executeGoal, resumeGoal } from '../agents/goal-runner';
import { cancelAgentRun, resolveNodeApproval, type V2NodeExecutor } from '../agents/orchestrator-v2';
import { createAgentTrigger, getAgentTrigger, listTriggerEvents, recordTriggerEvent } from '../agents/triggers';
import { confirmTriggerEvent } from '../agents/trigger-engine';

function tenant(): string {
  return `t-${randomUUID()}`;
}

async function waitFor(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: condicion no cumplida a tiempo');
    await new Promise((r) => setTimeout(r, 5));
  }
}

function oneStepPlan(goalId: string, who: string): GoalPlan {
  return {
    goal_id: goalId,
    nodes: [{ id: 'copy', type: 'generate_text', depends_on: [], inputs: { who } }],
  };
}

function publishPlan(goalId: string): GoalPlan {
  return {
    goal_id: goalId,
    nodes: [
      { id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } },
      { id: 'publicar', type: 'publish', depends_on: ['copy'] },
    ],
  };
}

const SAVED_MAX_CONCURRENT = process.env.AGENT_GOALS_MAX_CONCURRENT;

afterEach(() => {
  clearFeatureOverrides();
  if (SAVED_MAX_CONCURRENT === undefined) delete process.env.AGENT_GOALS_MAX_CONCURRENT;
  else process.env.AGENT_GOALS_MAX_CONCURRENT = SAVED_MAX_CONCURRENT;
});

describe('stress: cola FIFO determinista (CW-94, slice 2)', () => {
  it('con cupo 2 y 5 goals, el drain corre los encolados en orden de llegada', async () => {
    process.env.AGENT_GOALS_MAX_CONCURRENT = '2';
    const t = tenant();
    const goals = [1, 2, 3, 4, 5].map((n) => {
      const goal = createAgentGoal(t, { title: `Goal ${n}`, objective: 'obj' });
      updateAgentGoal(t, goal.id, { plan: oneStepPlan(goal.id, `g${n}`) });
      return goal;
    });

    // LLM unico: distingue el goal parseando la linea `Inputs: ` del prompt
    // (el drain hereda los executores del padre: una etiqueta por closure no
    // serviria). g1 espera el gate A, g2 el gate B; el resto resuelve al toque.
    let releaseA!: () => void;
    let releaseB!: () => void;
    const gateA = new Promise<void>((res) => {
      releaseA = res;
    });
    const gateB = new Promise<void>((res) => {
      releaseB = res;
    });
    const llmOrder: string[] = [];
    const llm: GoalLlmFn = async (prompt) => {
      const inputsLine = prompt.split('\n').find((l) => l.startsWith('Inputs: '));
      const who = (JSON.parse(inputsLine!.slice('Inputs: '.length)) as { who?: string }).who;
      if (who === 'g1') await gateA;
      if (who === 'g2') await gateB;
      llmOrder.push(who ?? '?');
      return 'x';
    };

    // p1 y p2 ocupan los 2 cupos en vuelo; g3..g5 se encolan sin corrida.
    const p1 = executeGoal(t, goals[0].id, { llm });
    const p2 = executeGoal(t, goals[1].id, { llm });
    await waitFor(() => getAgentGoal(t, goals[0].id)!.status === 'active');
    await waitFor(() => getAgentGoal(t, goals[1].id)!.status === 'active');

    for (const g of goals.slice(2)) {
      const res = await executeGoal(t, g.id, { llm });
      expect(res.status).toBe('queued');
      expect(res.runId).toBeUndefined();
      expect(getAgentGoal(t, g.id)!.status).toBe('queued');
    }
    const queuedRuns = db
      .prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE goal_id IN (SELECT id FROM agent_goals WHERE tenant_id = ?)`)
      .get(t) as { n: number };
    expect(queuedRuns.n).toBe(2); // solo g1 y g2 crearon corrida

    // Se libera el cupo de g1: el drain corre g3, g4 y g5 en orden FIFO.
    releaseA();
    const first = await p1;
    expect(first.status).toBe('started');
    expect(llmOrder).toEqual(['g1', 'g3', 'g4', 'g5']);
    for (const g of [goals[0], goals[2], goals[3], goals[4]]) {
      expect(getAgentGoal(t, g.id)!.status).toBe('done');
    }
    // g2 sigue en vuelo esperando su gate: el goal no cierra sin su corrida.
    expect(getAgentGoal(t, goals[1].id)!.status).toBe('active');

    // Se libera el cupo de g2: cierra y todos quedan done con 1 corrida cada uno.
    releaseB();
    const second = await p2;
    expect(second.status).toBe('started');
    expect(llmOrder).toEqual(['g1', 'g3', 'g4', 'g5', 'g2']);
    for (const g of goals) expect(getAgentGoal(t, g.id)!.status).toBe('done');
    const totalRuns = db
      .prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE goal_id IN (SELECT id FROM agent_goals WHERE tenant_id = ?)`)
      .get(t) as { n: number };
    expect(totalRuns.n).toBe(5);
  });
});

describe('stress: presupuesto del tenant (CW-94, slice 2)', () => {
  function chainPlan(goalId: string): GoalPlan {
    return {
      goal_id: goalId,
      nodes: [1, 2, 3, 4].map((n) => ({
        id: `n${n}`,
        type: 'generate_text' as const,
        depends_on: n === 1 ? [] : [`n${n - 1}`],
        inputs: { paso: n },
      })),
    };
  }

  it('tope de 250 tokens pausa tras 2 pasos y el resume replayea lo faltante', async () => {
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Cadena', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: chainPlan(goal.id) });

    setTenantBudgetLimits(t, { tokensLimit: 250 });
    const calls: Record<string, number> = {};
    // Executor custom via opts.executors (override): 100 tokens por llamada y
    // cuenta por ctx.nodeId para verificar el replay del resume.
    const llmExecutor: V2NodeExecutor = async (ctx) => {
      calls[ctx.nodeId] = (calls[ctx.nodeId] ?? 0) + 1;
      return { ok: true, value: 'x', usage: { provider: 'fake', model: 'm', tokens_in: 60, tokens_out: 40 } };
    };

    const first = await executeGoal(t, goal.id, { executors: { llm: llmExecutor } });
    expect(first.status).toBe('started');
    let run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(first.runId!) as { status: string };
    expect(run.status).toBe('paused');
    expect(getAgentGoal(t, goal.id)!.status).toBe('active');

    const events = listWorkflowEvents(first.runId!);
    const abstain = events.find((e) => e.type === 'agentic.abstain');
    expect(abstain).toBeDefined();
    expect(JSON.parse(abstain!.payload_json || '{}').reason).toBe('budget_exhausted');
    // n1 y n2 completaron (100 y 200 tokens); n3 agoto el tope y no completo.
    const completed = events.filter((e) => e.type === 'agentic.node_completed');
    expect(completed.map((e) => JSON.parse(e.payload_json || '{}').node_id).sort()).toEqual(['n1', 'n2']);
    expect(calls).toEqual({ n1: 1, n2: 1, n3: 1 });

    // Recarga + resume: el replay salta n1 y n2 (ya completados) y cierra.
    resetTenantBudget(t);
    const resumed = await resumeGoal(t, goal.id, { executors: { llm: llmExecutor } });
    expect(resumed.status).toBe('resumed');
    run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(first.runId!) as { status: string };
    expect(run.status).toBe('completed');
    expect(getAgentGoal(t, goal.id)!.status).toBe('done');
    expect(calls).toEqual({ n1: 1, n2: 1, n3: 2, n4: 1 });
  });
});

describe('stress: abort de corrida en vuelo (CW-94, slice 2)', () => {
  it('cancelAgentRun deja el run aborted y el goal sigue active (no drena)', async () => {
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Lento', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: oneStepPlan(goal.id, 'g1') });

    // Executor que solo despierta con la senal de abort (mismo patron que
    // orchestrator-v2.test.ts): sin senal estaria 5s en vuelo.
    const llmExecutor: V2NodeExecutor = async (ctx) => {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 5000);
        ctx.signal.addEventListener('abort', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      return { ok: true, value: 'x' };
    };

    const pending = executeGoal(t, goal.id, { executors: { llm: llmExecutor } });
    // El runId aparece cuando la corrida ya se creo (executeGoal no await).
    await waitFor(
      () =>
        (db.prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE goal_id = ?`).get(goal.id) as { n: number }).n === 1
    );
    const runId = (db.prepare(`SELECT id FROM agent_runs WHERE goal_id = ?`).get(goal.id) as { id: string }).id;

    await new Promise((r) => setTimeout(r, 30));
    cancelAgentRun(runId);
    const result = await pending;
    expect(result.status).toBe('started');

    const run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(runId) as { status: string };
    expect(run.status).toBe('aborted');
    // La corrida no completo: el goal queda active para decision humana y la
    // cola no se drena desde aca.
    expect(getAgentGoal(t, goal.id)!.status).toBe('active');
  });
});

describe('adversarial: aislamiento cross-tenant (CW-94, slice 2)', () => {
  it('tenant B no lee ni muta goals, triggers, memoria, eventos, blackboard ni log de A', async () => {
    setFeatureOverride('agentic_runtime', true);
    const tA = tenant();
    const tB = tenant();

    // A: goal con publish gate, trigger webhook y una corrida frenada en HITL.
    const goalA = createAgentGoal(tA, { title: 'De A', objective: 'obj' });
    updateAgentGoal(tA, goalA.id, { plan: publishPlan(goalA.id) });
    const triggerA = createAgentTrigger(tA, {
      name: 'w',
      type: 'webhook',
      goal_id: goalA.id,
      autonomy_level: 1,
      config: {},
    });
    const llm: GoalLlmFn = async () => 'copy de A';
    const runA = await executeGoal(tA, goalA.id, { llm });
    expect(runA.status).toBe('started');
    expect((db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(runA.runId!) as { status: string }).status).toBe(
      'awaiting_human'
    );
    // Memoria de aprobacion del gate resuelto para A.
    resolveNodeApproval(runA.runId!, 'publicar', { approve: true, reason: 'ok' });
    expect(listApprovalMemory(tA).length).toBe(1);
    const eventA = recordTriggerEvent(tA, { trigger_id: triggerA.id, type: 'webhook', status: 'fired' });

    // Goals y triggers: B no ve ni muta nada de A.
    expect(getAgentGoal(tB, goalA.id)).toBeNull();
    expect(updateAgentGoal(tB, goalA.id, { title: 'secuestrado' })).toBeNull();
    expect(getAgentTrigger(tB, triggerA.id)).toBeNull();
    // B no tiene memoria ni eventos de A (y A si tiene los suyos).
    expect(listApprovalMemory(tB).some((m) => m.run_id === runA.runId)).toBe(false);
    expect(listTriggerEvents(tB).some((e) => e.id === eventA.id)).toBe(false);
    expect(listTriggerEvents(tA).some((e) => e.id === eventA.id)).toBe(true);
    // Confirmar el evento ajeno: fail-closed.
    const confirm = await confirmTriggerEvent(tB, eventA.id);
    expect(confirm.ok).toBe(false);

    // Getters run-scoped con tenant (hardening db.ts CW-94): con el tenant
    // ajeno niegan ([]/undefined); con el propio leen normal.
    expect(getBlackboardEntry(runA.runId!, 'copy', tB)).toBeUndefined();
    expect(getBlackboardEntry(runA.runId!, 'copy', tA)).toBeDefined();
    expect(listBlackboardEntries(runA.runId!, tB)).toEqual([]);
    expect(listBlackboardEntries(runA.runId!, tA).length).toBeGreaterThan(0);
    expect(listWorkflowEvents(runA.runId!, tB)).toEqual([]);
    expect(listWorkflowEvents(runA.runId!, tA).length).toBeGreaterThan(0);
  });
});
