/**
 * goals.test.ts - Test suite del modelo de goals + planner Zod + dialogo del
 * supervisor (CW-92, slice 1).
 *
 * Cubre: validacion del plan (schema, ids duplicados, deps inexistentes,
 * ciclos, handoff sin destino), mapping planToGraph hacia el grafo v2 (publish
 * y approval_gate siempre humanos, critic con checklist, handoff con routing),
 * planner con LLM inyectado (parseo de fences, reintento con feedback, nunca
 * devuelve un plan invalido), dialogo del supervisor (maximo de rondas,
 * fail-safe ante JSON roto) y CRUD con scoping por tenant.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';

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
  goalPlanSchema,
  planToGraph,
  extractJson,
  planGoal,
  supervisorConverse,
  canAskMore,
  dialogueRoundsUsed,
  MAX_DIALOGUE_ROUNDS,
  DEFAULT_SUPERVISOR_QUESTION,
  createAgentGoal,
  getAgentGoal,
  updateAgentGoal,
  listAgentGoals,
  appendGoalDialogue,
  handoffRequestSchema,
  makeHandoffExecutor,
  goalsMaxConcurrent,
  countActiveGoals,
  requestGoalExecution,
  promoteNextQueuedGoal,
  onGoalRunFinished,
  type GoalDraft,
  type GoalPlan,
  type GoalLlmFn,
} from './goals';
import { db } from '../db';
import { startAgentRunV2 } from './orchestrator-v2';

function draft(overrides: Partial<GoalDraft> = {}): GoalDraft {
  return {
    id: randomUUID(),
    title: 'Campaña de lanzamiento WiFi 7',
    description: 'Lanzamiento del nuevo servicio',
    objective: 'Generar 4 posts de Instagram en 2 semanas',
    channels: ['instagram'],
    constraints: { quantity: 4, deadline: '2026-10-01', tone: 'profesional' },
    tone: 'profesional',
    ...overrides,
  };
}

function validPlan(goalId: string): GoalPlan {
  return {
    goal_id: goalId,
    nodes: [
      { id: 'brief', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } },
      {
        id: 'revisar',
        type: 'critic',
        depends_on: ['brief'],
        checklist: ['Menciona el beneficio principal', 'Tono profesional', 'Sin claims medicos'],
      },
      { id: 'publicar', type: 'publish', depends_on: ['revisar'] },
    ],
  };
}

describe('goalPlanSchema', () => {
  it('acepta un plan valido', () => {
    const goalId = randomUUID();
    const result = goalPlanSchema.safeParse(validPlan(goalId));
    expect(result.success).toBe(true);
  });

  it('rechaza ids duplicados', () => {
    const goalId = randomUUID();
    const plan = {
      goal_id: goalId,
      nodes: [
        { id: 'a', type: 'generate_text', depends_on: [] },
        { id: 'a', type: 'report', depends_on: [] },
      ],
    };
    const result = goalPlanSchema.safeParse(plan);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.message.includes('duplicado'))).toBe(true);
    }
  });

  it('rechaza dependencias inexistentes y auto-dependencia', () => {
    const goalId = randomUUID();
    const result = goalPlanSchema.safeParse({
      goal_id: goalId,
      nodes: [
        { id: 'a', type: 'generate_text', depends_on: ['fantasma'] },
        { id: 'b', type: 'report', depends_on: ['b'] },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const messages = result.error.issues.map((i) => i.message).join(' | ');
      expect(messages).toContain('fantasma');
      expect(messages).toContain('sí mismo');
    }
  });

  it('rechaza ciclos', () => {
    const goalId = randomUUID();
    const result = goalPlanSchema.safeParse({
      goal_id: goalId,
      nodes: [
        { id: 'a', type: 'generate_text', depends_on: ['b'] },
        { id: 'b', type: 'report', depends_on: ['a'] },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.message.includes('ciclo'))).toBe(true);
    }
  });

  it('rechaza handoff sin config.handoff_to', () => {
    const goalId = randomUUID();
    const result = goalPlanSchema.safeParse({
      goal_id: goalId,
      nodes: [{ id: 'h', type: 'handoff', depends_on: [], config: {} }],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.message.includes('handoff_to'))).toBe(true);
    }
  });

  it('rechaza handoff con payload que no es objeto', () => {
    const goalId = randomUUID();
    const result = goalPlanSchema.safeParse({
      goal_id: goalId,
      nodes: [{ id: 'h', type: 'handoff', depends_on: [], config: { handoff_to: 'community', payload: [1, 2] } }],
    });
    expect(result.success).toBe(false);
  });

  it('rechaza critic sin checklist', () => {
    const goalId = randomUUID();
    const result = goalPlanSchema.safeParse({
      goal_id: goalId,
      nodes: [{ id: 'c', type: 'critic', depends_on: [] }],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.message.includes('checklist'))).toBe(true);
    }
  });

  it('aplica default de depends_on vacio', () => {
    const goalId = randomUUID();
    const result = goalPlanSchema.parse({ goal_id: goalId, nodes: [{ id: 'a', type: 'report' }] });
    expect(result.nodes[0].depends_on).toEqual([]);
  });

  it('rechaza publish/approval_gate con approval never (gate humano obligatorio, CW-103)', () => {
    const goalId = randomUUID();
    for (const type of ['publish', 'approval_gate'] as const) {
      const plan = {
        goal_id: goalId,
        nodes: [
          { id: 'a', type: 'generate_text', depends_on: [] },
          { id: 'b', type, depends_on: ['a'], approval: 'never' },
        ],
      };
      const result = goalPlanSchema.safeParse(plan);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.message.includes('gate humano'))).toBe(true);
      }
    }
  });
});

describe('planToGraph', () => {
  it('mapea generate_* y report a nodos llm con tool_hint', () => {
    const goalId = randomUUID();
    const graph = planToGraph({
      goal_id: goalId,
      nodes: [
        { id: 't', type: 'generate_text', depends_on: [], inputs: { tema: 'x' } },
        { id: 'r', type: 'report', depends_on: ['t'] },
      ],
    });
    expect(graph.nodes).toHaveLength(2);
    expect(graph.nodes[0]).toMatchObject({ id: 't', type: 'llm', tool_hint: 'generate_text' });
    expect(graph.nodes[1]).toMatchObject({ id: 'r', type: 'llm', tool_hint: 'report', depends_on: ['t'] });
    expect(graph.nodes[0].config?.inputs).toEqual({ tema: 'x' });
  });

  it('publish y approval_gate son siempre approval always (gate humano)', () => {
    const goalId = randomUUID();
    const graph = planToGraph({
      goal_id: goalId,
      nodes: [
        { id: 'g', type: 'approval_gate', depends_on: [] },
        { id: 'p', type: 'publish', depends_on: ['g'], approval: 'never' },
      ],
    });
    const gate = graph.nodes.find((n) => n.id === 'g')!;
    const pub = graph.nodes.find((n) => n.id === 'p')!;
    expect(gate.type).toBe('barrier');
    expect(gate.approval).toBe('always');
    expect(pub.type).toBe('tool');
    expect(pub.tool_hint).toBe('publish');
    // Aunque el plan diga 'never', el publish gate es siempre humano.
    expect(pub.approval).toBe('always');
  });

  it('critic conserva checklist y handoff conserva routing + payload', () => {
    const goalId = randomUUID();
    const graph = planToGraph({
      goal_id: goalId,
      nodes: [
        {
          id: 'h',
          type: 'handoff',
          depends_on: [],
          config: { handoff_to: 'community', payload: { pieza: 'post-1' } },
        },
        { id: 'c', type: 'critic', depends_on: ['h'], when: 'community', checklist: ['item a'] },
      ],
    });
    const handoff = graph.nodes.find((n) => n.id === 'h')!;
    const critic = graph.nodes.find((n) => n.id === 'c')!;
    expect(handoff.type).toBe('branch');
    expect(handoff.tool_hint).toBe('handoff');
    expect(handoff.config?.handoff_to).toBe('community');
    expect(critic.critic).toEqual({ checklist: ['item a'] });
    expect(critic.when).toBe('community');
  });

  it('mapea timeouts, reintentos, escalacion y role', () => {
    const goalId = randomUUID();
    const graph = planToGraph({
      goal_id: goalId,
      nodes: [
        {
          id: 't',
          type: 'generate_text',
          depends_on: [],
          timeout_s: 30,
          max_retries: 2,
          escalation_after: 3,
          role: 'writer',
        },
      ],
    });
    expect(graph.nodes[0]).toMatchObject({
      timeout_ms: 30000,
      retries: 2,
      escalation_after: 3,
    });
    expect(graph.nodes[0].config?.role).toBe('writer');
  });
});

describe('extractJson', () => {
  it('parsea JSON puro, con fences y con prosa alrededor', () => {
    const obj = { a: 1 };
    expect(extractJson(JSON.stringify(obj))).toEqual({ ok: true, value: obj });
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ ok: true, value: obj });
    expect(extractJson('Claro, aca va:\n{"a":1}\nListo.')).toEqual({ ok: true, value: obj });
  });

  it('falla limpio sin JSON', () => {
    const result = extractJson('no hay nada');
    expect(result.ok).toBe(false);
  });
});

describe('planGoal', () => {
  it('planifica con LLM inyectado que devuelve JSON valido', async () => {
    const goal = draft();
    const plan = validPlan(goal.id);
    const llm: GoalLlmFn = async () => `\`\`\`json\n${JSON.stringify(plan)}\n\`\`\``;
    const result = await planGoal({ goal, llm });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.plan.goal_id).toBe(goal.id);
  });

  it('reintenta una vez con feedback y acepta la correccion', async () => {
    const goal = draft();
    const good = validPlan(goal.id);
    const calls: string[] = [];
    const llm: GoalLlmFn = async (prompt) => {
      calls.push(prompt);
      return calls.length === 1 ? '{"goal_id":"x","nodes":[]}' : JSON.stringify(good);
    };
    const result = await planGoal({ goal, llm });
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain('invalida');
  });

  it('nunca devuelve un plan invalido: tras 2 fallos reporta error', async () => {
    const goal = draft();
    let calls = 0;
    const llm: GoalLlmFn = async () => {
      calls++;
      return 'plan sin json';
    };
    const result = await planGoal({ goal, llm });
    expect(result.ok).toBe(false);
    expect(calls).toBe(2);
    if (!result.ok) {
      expect(result.error).toContain('plan valido');
      expect(result.issues.length).toBeGreaterThan(0);
    }
  });

  it('exige que goal_id coincida con el goal', async () => {
    const goal = draft();
    const llm: GoalLlmFn = async () => JSON.stringify(validPlan(randomUUID()));
    const result = await planGoal({ goal, llm, maxAttempts: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.includes('goal_id'))).toBe(true);
    }
  });

  it('rechaza plan sin nodo publish cuando el goal declara canales (CW-103)', async () => {
    const goal = draft();
    const plan = {
      goal_id: goal.id,
      nodes: [{ id: 'brief', type: 'generate_text', depends_on: [] }],
    };
    let calls = 0;
    const llm: GoalLlmFn = async () => {
      calls++;
      return JSON.stringify(plan);
    };
    const result = await planGoal({ goal, llm });
    expect(result.ok).toBe(false);
    expect(calls).toBe(2);
    if (!result.ok) {
      expect(result.issues.some((i) => i.includes('publish'))).toBe(true);
    }
  });

  it('reintenta con feedback cuando publish tiene approval never y acepta la correccion (CW-103)', async () => {
    const goal = draft();
    const good = validPlan(goal.id);
    const bad = {
      goal_id: goal.id,
      nodes: [
        { id: 'brief', type: 'generate_text', depends_on: [] },
        { id: 'publicar', type: 'publish', depends_on: ['brief'], approval: 'never' },
      ],
    };
    const calls: string[] = [];
    const llm: GoalLlmFn = async (prompt) => {
      calls.push(prompt);
      return calls.length === 1 ? JSON.stringify(bad) : JSON.stringify(good);
    };
    const result = await planGoal({ goal, llm });
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain('gate humano');
  });

  it('acepta plan sin publish cuando el goal no declara canales (sin falsos positivos, CW-103)', async () => {
    const goal = draft({ channels: [] });
    const plan = {
      goal_id: goal.id,
      nodes: [{ id: 'reporte', type: 'report', depends_on: [] }],
    };
    const llm: GoalLlmFn = async () => JSON.stringify(plan);
    const result = await planGoal({ goal, llm });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.plan.nodes).toHaveLength(1);
  });
});

describe('supervisorConverse', () => {
  const goal = draft();

  it('devuelve preguntas cuando el supervisor necesita contexto', async () => {
    const llm: GoalLlmFn = async () => JSON.stringify({ sufficient: false, questions: ['¿Para qué fecha?', '¿Cuántas piezas?'] });
    const reply = await supervisorConverse({ goal, dialogue: [], llm });
    expect(reply).toEqual({ sufficient: false, questions: ['¿Para qué fecha?', '¿Cuántas piezas?'] });
  });

  it('acepta suficiencia y limpia preguntas', async () => {
    const llm: GoalLlmFn = async () => JSON.stringify({ sufficient: true, questions: ['¿Algo?'] });
    const reply = await supervisorConverse({ goal, dialogue: [], llm });
    expect(reply).toEqual({ sufficient: true, questions: [] });
  });

  it('fail-safe: JSON roto devuelve la pregunta de respaldo sin frenar el wizard', async () => {
    const llm: GoalLlmFn = async () => 'no es json';
    const reply = await supervisorConverse({ goal, dialogue: [], llm });
    expect(reply.sufficient).toBe(false);
    expect(reply.questions).toEqual([DEFAULT_SUPERVISOR_QUESTION]);
  });

  it('respeta el maximo de rondas configurado', () => {
    const dialogue = Array.from({ length: MAX_DIALOGUE_ROUNDS }, (_, i) => ({
      role: 'supervisor' as const,
      content: `Pregunta ${i}`,
      at: new Date().toISOString(),
    }));
    expect(dialogueRoundsUsed(dialogue)).toBe(MAX_DIALOGUE_ROUNDS);
    expect(canAskMore(dialogue)).toBe(false);
    expect(canAskMore([])).toBe(true);
  });
});

describe('CRUD agent_goals', () => {
  const tenant = `t-${randomUUID()}`;
  const other = `t-${randomUUID()}`;

  it('crea en draft, lee y scopea por tenant', () => {
    const goal = createAgentGoal(tenant, {
      title: 'Goal A',
      objective: 'objetivo A',
      channels: ['instagram'],
      constraints: { quantity: 2 },
      tone: 'casual',
    });
    expect(goal.status).toBe('draft');
    expect(goal.channels).toEqual(['instagram']);
    expect(goal.constraints).toEqual({ quantity: 2 });
    expect(goal.tone).toBe('casual');
    expect(getAgentGoal(tenant, goal.id)?.title).toBe('Goal A');
    expect(getAgentGoal(other, goal.id)).toBeNull();
  });

  it('update parcial conserva campos y serializa JSON', () => {
    const goal = createAgentGoal(tenant, { title: 'Goal B', objective: 'obj' });
    const plan = validPlan(goal.id);
    const updated = updateAgentGoal(tenant, goal.id, {
      status: 'active',
      plan,
      channels: ['linkedin', 'x'],
    })!;
    expect(updated.status).toBe('active');
    expect(updated.plan?.goal_id).toBe(goal.id);
    expect(updated.channels).toEqual(['linkedin', 'x']);
    expect(updated.title).toBe('Goal B');
    expect(getAgentGoal(tenant, goal.id)!.plan?.nodes).toHaveLength(3);
  });

  it('update en goal ajeno devuelve null', () => {
    const goal = createAgentGoal(tenant, { title: 'Goal C', objective: 'obj' });
    expect(updateAgentGoal(other, goal.id, { title: 'Hackeado' })).toBeNull();
    expect(getAgentGoal(tenant, goal.id)!.title).toBe('Goal C');
  });

  it('lista por tenant y filtra por status', () => {
    createAgentGoal(tenant, { title: 'Lista 1', objective: 'obj' });
    const done = createAgentGoal(tenant, { title: 'Lista 2', objective: 'obj' });
    updateAgentGoal(tenant, done.id, { status: 'done' });
    const all = listAgentGoals(tenant);
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(listAgentGoals(tenant, 'done').some((g) => g.id === done.id)).toBe(true);
    expect(listAgentGoals(other)).toHaveLength(0);
  });

  it('appendGoalDialogue agrega turnos con timestamp', () => {
    const goal = createAgentGoal(tenant, { title: 'Dialogo', objective: 'obj' });
    const updated = appendGoalDialogue(tenant, goal.id, { role: 'supervisor', content: '¿Canales?' })!;
    expect(updated.dialogue).toHaveLength(1);
    expect(updated.dialogue[0].role).toBe('supervisor');
    expect(updated.dialogue[0].at).toBeTruthy();
    const again = appendGoalDialogue(tenant, goal.id, { role: 'user', content: 'Instagram' })!;
    expect(again.dialogue).toHaveLength(2);
    expect(getAgentGoal(tenant, goal.id)!.dialogue).toHaveLength(2);
  });
});

describe('handoffRequestSchema', () => {
  it('exige handoff_to no vacio y payload objeto', () => {
    expect(handoffRequestSchema.safeParse({ handoff_to: 'community' }).success).toBe(true);
    expect(handoffRequestSchema.safeParse({ handoff_to: 'community', payload: { a: 1 } }).success).toBe(true);
    expect(handoffRequestSchema.safeParse({ handoff_to: '' }).success).toBe(false);
    expect(handoffRequestSchema.safeParse({ payload: {} }).success).toBe(false);
    expect(handoffRequestSchema.safeParse({ handoff_to: 'x', payload: 'no-objeto' }).success).toBe(false);
  });
});

describe('makeHandoffExecutor', () => {
  const runId = `run-${randomUUID()}`;
  const tenant = `t-${randomUUID()}`;

  it('emite agentic.handoff y completa con la rama de destino', async () => {
    const executor = makeHandoffExecutor();
    const result = (await executor({
      runId,
      tenantId: tenant,
      nodeId: 'h',
      attempt: 1,
      config: { handoff_to: 'community', payload: { pieza: 'post-1' } },
      signal: new AbortController().signal,
    })) as { ok: boolean; value?: unknown };
    expect(result.ok).toBe(true);
    expect(result.value).toEqual({ branch: 'community' });
    const event = db
      .prepare(`SELECT payload_json FROM workflow_events WHERE run_id = ? AND type = 'agentic.handoff'`)
      .get(runId) as { payload_json: string } | undefined;
    expect(event).toBeDefined();
    const payload = JSON.parse(event!.payload_json);
    expect(payload.node_id).toBe('h');
    expect(payload.handoff_to).toBe('community');
    expect(payload.payload).toEqual({ pieza: 'post-1' });
  });

  it('falla descriptivo cuando la request es invalida (nunca ejecuta a medias)', async () => {
    const executor = makeHandoffExecutor();
    const result = (await executor({
      runId,
      tenantId: tenant,
      nodeId: 'h2',
      attempt: 1,
      config: { payload: { x: 1 } },
      signal: new AbortController().signal,
    })) as { ok: boolean; error?: string };
    expect(result.ok).toBe(false);
    expect(result.error).toContain('handoff_to');
  });
});

describe('routing condicional via handoff (integracion orchestrator v2)', () => {
  it('solo corren los hijos cuyo when coincide con la rama del handoff', async () => {
    const tenant = `t-${randomUUID()}`;
    const graph = planToGraph({
      goal_id: randomUUID(),
      nodes: [
        {
          id: 'decidir',
          type: 'handoff',
          depends_on: [],
          config: { handoff_to: 'community' },
        },
        { id: 'rama-community', type: 'generate_text', depends_on: ['decidir'], when: 'community' },
        { id: 'rama-legal', type: 'generate_text', depends_on: ['decidir'], when: 'legal' },
      ],
    });
    const ran: string[] = [];
    const outcome = await startAgentRunV2({
      tenantId: tenant,
      graph,
      executors: {
        branch: makeHandoffExecutor(),
        llm: async (ctx) => {
          ran.push(ctx.nodeId);
          return { ok: true, value: 'texto' };
        },
      },
      defaultTimeoutMs: 2000,
      backoffBaseMs: 1,
    });
    expect(outcome.status).toBe('completed');
    expect(ran).toEqual(['rama-community']);
    const events = db
      .prepare(`SELECT type, payload_json FROM workflow_events WHERE run_id = ? ORDER BY seq`)
      .all(outcome.runId) as { type: string; payload_json: string }[];
    const skipped = events.filter((e) => e.type === 'agentic.node_skipped');
    expect(skipped).toHaveLength(1);
    expect(JSON.parse(skipped[0].payload_json).node_id).toBe('rama-legal');
    const completed = events.filter((e) => e.type === 'agentic.node_completed');
    expect(completed.some((e) => JSON.parse(e.payload_json).branch === 'community')).toBe(true);
  });
});

describe('cola de concurrencia de goals', () => {
  const tenant = `t-${randomUUID()}`;

  it('limite configurable por env con default 2', () => {
    const previous = process.env.AGENT_GOALS_MAX_CONCURRENT;
    delete process.env.AGENT_GOALS_MAX_CONCURRENT;
    expect(goalsMaxConcurrent()).toBe(2);
    process.env.AGENT_GOALS_MAX_CONCURRENT = '3';
    expect(goalsMaxConcurrent()).toBe(3);
    process.env.AGENT_GOALS_MAX_CONCURRENT = 'garbage';
    expect(goalsMaxConcurrent()).toBe(2);
    if (previous === undefined) delete process.env.AGENT_GOALS_MAX_CONCURRENT;
    else process.env.AGENT_GOALS_MAX_CONCURRENT = previous;
  });

  it('encola en FIFO cuando se agota el cupo y promueve al cerrar', () => {
    process.env.AGENT_GOALS_MAX_CONCURRENT = '1';
    try {
      const g1 = createAgentGoal(tenant, { title: 'C1', objective: 'obj' });
      const g2 = createAgentGoal(tenant, { title: 'C2', objective: 'obj' });
      const g3 = createAgentGoal(tenant, { title: 'C3', objective: 'obj' });

      expect(requestGoalExecution(tenant, g1.id)).toBe('active');
      expect(requestGoalExecution(tenant, g2.id)).toBe('queued');
      expect(requestGoalExecution(tenant, g3.id)).toBe('queued');
      expect(countActiveGoals(tenant)).toBe(1);

      // Idempotente: re-pedir no duplica ni pierde la posicion.
      expect(requestGoalExecution(tenant, g2.id)).toBe('queued');

      const promoted = onGoalRunFinished(tenant, g1.id);
      expect(promoted?.id).toBe(g2.id);
      expect(promoted?.status).toBe('active');
      expect(getAgentGoal(tenant, g1.id)?.status).toBe('done');
      expect(getAgentGoal(tenant, g3.id)?.status).toBe('queued');

      const next = onGoalRunFinished(tenant, g2.id);
      expect(next?.id).toBe(g3.id);
      expect(onGoalRunFinished(tenant, g3.id)).toBeNull();
      expect(listAgentGoals(tenant, 'done')).toHaveLength(3);
    } finally {
      delete process.env.AGENT_GOALS_MAX_CONCURRENT;
    }
  });

  it('no pisa goals pausados al cerrar la corrida', () => {
    process.env.AGENT_GOALS_MAX_CONCURRENT = '1';
    try {
      const g = createAgentGoal(tenant, { title: 'Pausado', objective: 'obj' });
      expect(requestGoalExecution(tenant, g.id)).toBe('active');
      updateAgentGoal(tenant, g.id, { status: 'paused' });
      onGoalRunFinished(tenant, g.id);
      expect(getAgentGoal(tenant, g.id)?.status).toBe('paused');
    } finally {
      delete process.env.AGENT_GOALS_MAX_CONCURRENT;
    }
  });

  it('requestGoalExecution devuelve null en goal ajeno', () => {
    const g = createAgentGoal(`t-${randomUUID()}`, { title: 'Otro tenant', objective: 'obj' });
    expect(requestGoalExecution(tenant, g.id)).toBeNull();
    expect(promoteNextQueuedGoal(`t-${randomUUID()}`)).toBeNull();
  });
});
