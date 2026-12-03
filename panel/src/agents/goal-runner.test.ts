/**
 * goal-runner.test.ts - Test suite de la integracion goal -> orchestrator v2
 * (CW-92, slice 4).
 *
 * Cubre: preflight (sin plan, plan invalido, goal inexistente), ejecucion
 * completa con LLM inyectado (corrida creada con goal_id, goal pasa a 'done',
 * definicion versionada por ejecucion), publish gate humano (approval 'always'
 * pausa la corrida en awaiting_human y el goal sigue 'active', sin efectos
 * reales), cola de concurrencia (sin cupo no se crea corrida), resolucion de
 * system prompt por role (deuda H4: prompt agent_<role> de la libreria v1,
 * fallback al default), stubs deterministicos del tool executor y critic del
 * goal-runner (CW-94, fix gap: executeGoal forwarda el critic al orchestrator;
 * default con el LLM del paso, parseo del veredicto y fail-safe FAIL ante un
 * veredicto ilegible).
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
import { db, setFeatureOverride, clearFeatureOverrides, createPrompt } from '../db';
import {
  createAgentGoal,
  getAgentGoal,
  updateAgentGoal,
  type GoalPlan,
  type GoalLlmFn,
} from './goals';
import {
  executeGoal,
  resumeGoal,
  preflightGoalExecution,
  makeLlmExecutor,
  makeToolExecutor,
} from './goal-runner';
import { resolveNodeApproval } from './orchestrator-v2';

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

function textPlan(goalId: string): GoalPlan {
  return {
    goal_id: goalId,
    nodes: [{ id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } }],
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

const fakeLlm: GoalLlmFn = async () => 'Contenido de prueba generado.';

const SAVED_MAX_CONCURRENT = process.env.AGENT_GOALS_MAX_CONCURRENT;

afterEach(() => {
  clearFeatureOverrides();
  if (SAVED_MAX_CONCURRENT === undefined) delete process.env.AGENT_GOALS_MAX_CONCURRENT;
  else process.env.AGENT_GOALS_MAX_CONCURRENT = SAVED_MAX_CONCURRENT;
});

describe('preflightGoalExecution', () => {
  it('error sin plan: nunca se ejecuta un goal sin planificar', () => {
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Sin plan', objective: 'obj' });
    const result = preflightGoalExecution(t, goal.id);
    expect(result.status).toBe('error');
    if (result.status === 'error') expect(result.error).toContain('no tiene plan');
    expect(getAgentGoal(t, goal.id)!.status).toBe('draft');
  });

  it('error con plan invalido persistido (defensa en profundidad)', () => {
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Plan roto', objective: 'obj' });
    // Simula un plan_json manipulado a mano que nunca paso validacion.
    db.prepare(`UPDATE agent_goals SET plan_json = ? WHERE id = ?`).run(
      JSON.stringify({ goal_id: goal.id, nodes: [{ id: 'x', type: 'tipo_inexistente', depends_on: [] }] }),
      goal.id
    );
    const result = preflightGoalExecution(t, goal.id);
    expect(result.status).toBe('error');
    if (result.status === 'error') expect(result.error).toContain('Plan invalido');
    const runs = db.prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE goal_id = ?`).get(goal.id) as { n: number };
    expect(runs.n).toBe(0);
  });

  it('error con goal_id del plan distinto al del goal', () => {
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Otro id', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: textPlan(randomUUID()) });
    const result = preflightGoalExecution(t, goal.id);
    expect(result.status).toBe('error');
    if (result.status === 'error') expect(result.error).toContain('no coincide');
  });

  it('error en goal inexistente', () => {
    expect(preflightGoalExecution(tenant(), randomUUID()).status).toBe('error');
  });

  it('ready cuando hay plan valido: pide cupo y deja el goal active', () => {
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Listo', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: textPlan(goal.id) });
    expect(preflightGoalExecution(t, goal.id).status).toBe('ready');
    expect(getAgentGoal(t, goal.id)!.status).toBe('active');
  });

  it('queued cuando no hay cupo: no crea corrida', () => {
    process.env.AGENT_GOALS_MAX_CONCURRENT = '1';
    const t = tenant();
    const g1 = createAgentGoal(t, { title: 'Ocupa cupo', objective: 'obj' });
    const g2 = createAgentGoal(t, { title: 'Sin cupo', objective: 'obj' });
    updateAgentGoal(t, g1.id, { plan: textPlan(g1.id) });
    updateAgentGoal(t, g2.id, { plan: textPlan(g2.id) });
    expect(preflightGoalExecution(t, g1.id).status).toBe('ready');
    expect(preflightGoalExecution(t, g2.id).status).toBe('queued');
    expect(getAgentGoal(t, g2.id)!.status).toBe('queued');
  });
});

describe('executeGoal', () => {
  it('corre el plan completo con LLM inyectado: corrida con goal_id y goal done', async () => {
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Campaña WiFi', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: textPlan(goal.id) });

    const result = await executeGoal(t, goal.id, { llm: fakeLlm });
    expect(result.status).toBe('started');
    expect(result.runId).toBeTruthy();

    const run = db.prepare(`SELECT * FROM agent_runs WHERE id = ?`).get(result.runId!) as
      | { goal_id: string | null; status: string }
      | undefined;
    expect(run).toBeDefined();
    expect(run!.goal_id).toBe(goal.id);
    expect(run!.status).toBe('completed');
    expect(getAgentGoal(t, goal.id)!.status).toBe('done');
  });

  it('versiona la definicion del workflow en cada ejecucion', async () => {
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Versionado', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: textPlan(goal.id) });

    await executeGoal(t, goal.id, { llm: fakeLlm });
    await executeGoal(t, goal.id, { llm: fakeLlm });

    const rows = db
      .prepare(
        `SELECT version FROM workflow_definitions WHERE name = ? AND tenant_id = ? ORDER BY version`
      )
      .all(`goal-${goal.id}`, t) as { version: number }[];
    expect(rows.map((r) => r.version)).toEqual([1, 2]);
  });

  it('publish gate humano: la corrida pausa en awaiting_human y el goal sigue active', async () => {
    setFeatureOverride('agentic_runtime', true);
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Con publish', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: publishPlan(goal.id) });

    const result = await executeGoal(t, goal.id, { llm: fakeLlm });
    expect(result.status).toBe('started');

    const run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(result.runId!) as { status: string };
    expect(run.status).toBe('awaiting_human');
    // El humano manda: sin aprobacion no se cierra ni se promueve nada.
    expect(getAgentGoal(t, goal.id)!.status).toBe('active');
  });

  it('queued sin cupo: no crea corrida mientras otro goal ocupa el cupo', async () => {
    process.env.AGENT_GOALS_MAX_CONCURRENT = '1';
    const t = tenant();
    const g1 = createAgentGoal(t, { title: 'Corre', objective: 'obj' });
    const g2 = createAgentGoal(t, { title: 'Encolado', objective: 'obj' });
    updateAgentGoal(t, g1.id, { plan: textPlan(g1.id) });
    updateAgentGoal(t, g2.id, { plan: textPlan(g2.id) });

    // g1 queda en vuelo (su LLM espera una senal) para ocupar el cupo.
    let releaseG1!: () => void;
    const gate = new Promise<void>((res) => {
      releaseG1 = res;
    });
    const slowLlm: GoalLlmFn = async () => {
      await gate;
      return 'listo';
    };
    const firstPromise = executeGoal(t, g1.id, { llm: slowLlm });
    await waitFor(() => getAgentGoal(t, g1.id)!.status === 'active');

    const second = await executeGoal(t, g2.id, { llm: fakeLlm });
    expect(second.status).toBe('queued');
    expect(second.runId).toBeUndefined();

    releaseG1();
    const first = await firstPromise;
    expect(first.status).toBe('started');
    expect(getAgentGoal(t, g1.id)!.status).toBe('done');
    // CW-94 (fix gap cola): al liberarse el cupo el goal encolado no solo se
    // promueve: el drain de la cola lo ejecuta de inmediato y cierra.
    expect(getAgentGoal(t, g2.id)!.status).toBe('done');

    const runs = db.prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE goal_id = ?`).get(g2.id) as { n: number };
    expect(runs.n).toBe(1);
  });

  it('al completarse promueve al siguiente encolado', async () => {
    process.env.AGENT_GOALS_MAX_CONCURRENT = '1';
    const t = tenant();
    const g1 = createAgentGoal(t, { title: 'Primero', objective: 'obj' });
    const g2 = createAgentGoal(t, { title: 'Segundo', objective: 'obj' });
    updateAgentGoal(t, g1.id, { plan: textPlan(g1.id) });
    updateAgentGoal(t, g2.id, { plan: textPlan(g2.id) });

    await executeGoal(t, g1.id, { llm: fakeLlm });
    await executeGoal(t, g2.id, { llm: fakeLlm });

    expect(getAgentGoal(t, g1.id)!.status).toBe('done');
    // g2 quedo 'queued'; al cerrarse g1 se promovio a 'active' y esta
    // segunda ejecucion la corre hasta el final.
    expect(getAgentGoal(t, g2.id)!.status).toBe('done');
  });
});

describe('resumeGoal (CW-94, cierre HITL)', () => {
  it('error en goal inexistente o sin corrida pendiente', async () => {
    const t = tenant();
    const missing = await resumeGoal(t, randomUUID(), { llm: fakeLlm });
    expect(missing.status).toBe('error');

    const goal = createAgentGoal(t, { title: 'Sin correr', objective: 'obj' });
    const notRun = await resumeGoal(t, goal.id, { llm: fakeLlm });
    expect(notRun.status).toBe('error');
  });

  it('tras aprobar el publish gate, reanuda y cierra goal + corrida', async () => {
    setFeatureOverride('agentic_runtime', true);
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Con publish', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: publishPlan(goal.id) });

    const first = await executeGoal(t, goal.id, { llm: fakeLlm });
    const runBefore = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(first.runId!) as { status: string };
    expect(runBefore.status).toBe('awaiting_human');
    resolveNodeApproval(first.runId!, 'publicar', { approve: true, reason: 'ok' });

    const resumed = await resumeGoal(t, goal.id, { llm: fakeLlm });
    expect(resumed.status).toBe('resumed');
    expect(resumed.runId).toBe(first.runId);
    const runAfter = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(first.runId!) as { status: string };
    expect(runAfter.status).toBe('completed');
    expect(getAgentGoal(t, goal.id)!.status).toBe('done');
  });
});

describe('critic del goal-runner (CW-94, fix gap critic)', () => {
  function criticPlan(goalId: string): GoalPlan {
    return {
      goal_id: goalId,
      nodes: [
        { id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } },
        { id: 'revision', type: 'critic', depends_on: ['copy'], checklist: ['Menciona el tema'] },
      ],
    };
  }

  it('critic inyectado PASS: corre el evaluator-optimizer y el goal cierra', async () => {
    setFeatureOverride('agentic_runtime', true);
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Con critic', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: criticPlan(goal.id) });

    const seenChecklists: string[][] = [];
    const result = await executeGoal(t, goal.id, {
      llm: fakeLlm,
      critic: async (ctx) => {
        seenChecklists.push(ctx.checklist);
        return { verdict: 'PASS', reasons: ['ok'] };
      },
    });
    expect(result.status).toBe('started');
    // El orchestrator recibio el critic (fix CW-94): evaluo contra el checklist del plan.
    expect(seenChecklists).toEqual([['Menciona el tema']]);

    const run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(result.runId!) as { status: string };
    expect(run.status).toBe('completed');
    expect(getAgentGoal(t, goal.id)!.status).toBe('done');
    const reflects = db
      .prepare(`SELECT COUNT(*) AS n FROM workflow_events WHERE run_id = ? AND type = 'agentic.reflect'`)
      .get(result.runId!) as { n: number };
    expect(reflects.n).toBe(1);
  });

  it('critic default: evalua con el LLM del paso y parsea el veredicto JSON', async () => {
    setFeatureOverride('agentic_runtime', true);
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Critic default', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: criticPlan(goal.id) });

    const llm: GoalLlmFn = async (prompt) => {
      if (prompt.includes('Checklist:')) return '{"verdict":"PASS","reasons":["tiene CTA"]}';
      return 'Contenido de prueba generado.';
    };
    const result = await executeGoal(t, goal.id, { llm });
    expect(result.status).toBe('started');

    const run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(result.runId!) as { status: string };
    expect(run.status).toBe('completed');
    expect(getAgentGoal(t, goal.id)!.status).toBe('done');
    const reflect = db
      .prepare(`SELECT payload_json FROM workflow_events WHERE run_id = ? AND type = 'agentic.reflect'`)
      .get(result.runId!) as { payload_json: string };
    expect(JSON.parse(reflect.payload_json).verdict).toBe('PASS');
  });

  it('critic default con veredicto ilegible: fail-safe FAIL escala a humano', async () => {
    setFeatureOverride('agentic_runtime', true);
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Critic roto', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: criticPlan(goal.id) });

    const llm: GoalLlmFn = async (prompt) => {
      if (prompt.includes('Checklist:')) return 'no hay ningun json aca';
      return 'Contenido de prueba generado.';
    };
    const result = await executeGoal(t, goal.id, { llm });
    expect(result.status).toBe('started');

    // Fail-safe: el artefacto no pasa sin evaluar; el humano decide.
    const run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(result.runId!) as { status: string };
    expect(run.status).toBe('awaiting_human');
    expect(getAgentGoal(t, goal.id)!.status).toBe('active');
    const abstain = db
      .prepare(
        `SELECT payload_json FROM workflow_events WHERE run_id = ? AND type = 'agentic.abstain' AND json_extract(payload_json, '$.reason') = 'critic_exhausted'`
      )
      .get(result.runId!) as { payload_json: string } | undefined;
    expect(abstain).toBeDefined();
    expect(JSON.parse(abstain!.payload_json).detail).toContain('evaluator_error');
  });
});

describe('makeToolExecutor', () => {
  const baseCtx = {
    runId: `run-${randomUUID()}`,
    tenantId: tenant(),
    nodeId: 'tool',
    attempt: 1,
    signal: new AbortController().signal,
  };

  it('publish NUNCA publica: stub determinístico awaiting_approval', async () => {
    const executor = makeToolExecutor();
    const result = (await executor({ ...baseCtx, config: { goal_type: 'publish', channels: ['instagram'] } })) as {
      ok: boolean;
      value?: { published: boolean; status: string; channels: string[] };
    };
    expect(result.ok).toBe(true);
    expect(result.value).toEqual({ published: false, status: 'awaiting_approval', channels: ['instagram'] });
  });

  it('fetch_rss devuelve lista vacia, wait_until sin dormir, tool_mcp con nombre', async () => {
    const executor = makeToolExecutor();
    const rss = (await executor({ ...baseCtx, config: { goal_type: 'fetch_rss' } })) as { value: { items: unknown[] } };
    expect(rss.value.items).toEqual([]);
    const wait = (await executor({ ...baseCtx, config: { goal_type: 'wait_until', until: '2026-10-01' } })) as {
      value: { waited_until: string | null };
    };
    expect(wait.value.waited_until).toBe('2026-10-01');
    const mcp = (await executor({ ...baseCtx, config: { goal_type: 'tool_mcp', tool: 'search' } })) as {
      value: { tool: string | null; result: null };
    };
    expect(mcp.value).toEqual({ tool: 'search', result: null });
  });
});

describe('makeLlmExecutor', () => {
  const baseCtx = {
    runId: `run-${randomUUID()}`,
    tenantId: tenant(),
    nodeId: 'copy',
    attempt: 1,
    signal: new AbortController().signal,
  };

  it('resuelve system prompt por role desde la libreria v1 (deuda H4)', async () => {
    createPrompt('agent_copywriter', 'Sos el copywriter de la marca. Tono: cercano.', false, 'agent');
    const seen: string[] = [];
    const executor = makeLlmExecutor(async (_prompt, system) => {
      seen.push(system);
      return 'ok';
    });
    const result = await executor({ ...baseCtx, config: { goal_type: 'generate_text', role: 'copywriter' } });
    expect((result as { ok: boolean }).ok).toBe(true);
    expect(seen).toEqual(['Sos el copywriter de la marca. Tono: cercano.']);
  });

  it('cae al system default cuando el role no tiene prompt propio', async () => {
    const seen: string[] = [];
    const executor = makeLlmExecutor(async (_prompt, system) => {
      seen.push(system);
      return 'ok';
    });
    await executor({ ...baseCtx, config: { goal_type: 'generate_text', role: 'rol_inexistente' } });
    expect(seen[0]).toContain('agente de marketing');
  });

  it('falla limpio (ok:false) cuando el LLM tira', async () => {
    const executor = makeLlmExecutor(async () => {
      throw new Error('provider caido');
    });
    const result = (await executor({ ...baseCtx, config: { goal_type: 'generate_text' } })) as {
      ok: boolean;
      error?: string;
    };
    expect(result.ok).toBe(false);
    expect(result.error).toContain('provider caido');
  });
});
