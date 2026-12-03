/**
 * tot-planner.test.ts - Test suite del Tree-of-Thoughts con poda heuristica
 * (fase 3 del SOTA course workflow, docs/workflows/sota-course-workflow.md).
 *
 * Cubre: scorePlan determinista (penaliza cantidad de pasos, costo y riesgo),
 * pruneBranches por umbral, planAlternatives con LLM mockeado (poda por
 * umbral con datos deterministas, rescate de la mejor rama cuando todas se
 * podan, maxDepth limitando la profundizacion) y la integracion con planGoal
 * (flag tot_planner ON usa ToT; schema roto / LLM que tira cae al planner
 * actual con retry-with-issues).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, afterEach } from 'bun:test';
import { randomUUID } from 'node:crypto';
import {
  planAlternatives,
  scorePlan,
  pruneBranches,
  type TotGoalDraft,
  type TotLlmFn,
} from './tot-planner';
import { planGoal, planToGraph, type GoalDraft, type GoalLlmFn, type GoalPlan } from './agents/goals';
import { setFeatureOverride, deleteFeatureOverride } from './db';

// ---------------------------------------------------------------------------
// Fixtures deterministicos
// ---------------------------------------------------------------------------

function goal(overrides: Partial<TotGoalDraft> = {}): TotGoalDraft {
  return {
    id: randomUUID(),
    title: 'Campaña de lanzamiento WiFi 7',
    description: 'Lanzamiento del nuevo servicio',
    objective: 'Generar 4 posts de Instagram en 2 semanas',
    channels: ['instagram'],
    constraints: { quantity: 4, tone: 'profesional' },
    tone: 'profesional',
    ...overrides,
  };
}

/** Plan barato y corto: score alto. */
function simplePlan(goalId: string): GoalPlan {
  return {
    goal_id: goalId,
    nodes: [
      { id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'wifi7' } },
      { id: 'publicar', type: 'publish', depends_on: ['copy'] },
    ],
  };
}

/** Plan intermedio: con critic + checklist. */
function criticPlan(goalId: string): GoalPlan {
  return {
    goal_id: goalId,
    nodes: [
      { id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'wifi7' } },
      { id: 'critica', type: 'critic', depends_on: ['copy'], checklist: ['tono', 'hashtags', 'CTA'] },
      { id: 'publicar', type: 'publish', depends_on: ['critica'] },
    ],
  };
}

/** Plan largo y riesgoso (tools externas + video): score bajo, se poda con tau=0.6. */
function riskyPlan(goalId: string): GoalPlan {
  return {
    goal_id: goalId,
    nodes: [
      { id: 't1', type: 'tool_mcp', depends_on: [] },
      { id: 't2', type: 'tool_mcp', depends_on: ['t1'] },
      { id: 't3', type: 'tool_mcp', depends_on: ['t2'] },
      { id: 'rss', type: 'fetch_rss', depends_on: ['t3'] },
      { id: 'video', type: 'generate_video', depends_on: ['rss'] },
      { id: 'publicar', type: 'publish', depends_on: ['video'] },
    ],
  };
}

function plansPayload(plans: GoalPlan[]) {
  return { plans };
}

afterEach(() => {
  deleteFeatureOverride('tot_planner');
});

// ---------------------------------------------------------------------------
// scorePlan
// ---------------------------------------------------------------------------

describe('scorePlan', () => {
  it('un plan vacio score 0', () => {
    expect(scorePlan([])).toBe(0);
  });

  it('penaliza mas pasos: mismo tipo, mas pasos = menor score', () => {
    const one = scorePlan([{ type: 'generate_text' }]);
    const two = scorePlan([{ type: 'generate_text' }, { type: 'generate_text' }]);
    const four = scorePlan([
      { type: 'generate_text' },
      { type: 'generate_text' },
      { type: 'generate_text' },
      { type: 'generate_text' },
    ]);
    expect(one).toBeGreaterThan(two);
    expect(two).toBeGreaterThan(four);
  });

  it('penaliza pasos de mayor riesgo: tool_mcp < generate_text < wait_until', () => {
    const risky = scorePlan([{ type: 'tool_mcp' }]);
    const mid = scorePlan([{ type: 'generate_text' }]);
    const safe = scorePlan([{ type: 'wait_until' }]);
    expect(risky).toBeLessThan(mid);
    expect(mid).toBeLessThan(safe);
  });

  it('devuelve scores en (0, 1] y deterministas', () => {
    const steps = [{ type: 'generate_text' }, { type: 'publish' }];
    const a = scorePlan(steps);
    const b = scorePlan(steps);
    expect(a).toBe(b);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// pruneBranches
// ---------------------------------------------------------------------------

describe('pruneBranches', () => {
  it('separa por umbral con razon explicativa', () => {
    const g = goal();
    const scored = [
      { plan: simplePlan(g.id), score: 0.9 },
      { plan: criticPlan(g.id), score: 0.5 },
    ];
    const { kept, pruned } = pruneBranches(scored, 0.6);
    expect(kept).toHaveLength(1);
    expect(pruned).toHaveLength(1);
    expect(pruned[0].score).toBe(0.5);
    expect(pruned[0].reason).toContain('umbral');
  });

  it('con umbral 0 nada se poda; con umbral 1 todo se poda', () => {
    const g = goal();
    const scored = [{ plan: simplePlan(g.id), score: 0.9 }];
    expect(pruneBranches(scored, 0).kept).toHaveLength(1);
    expect(pruneBranches(scored, 1).pruned).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// planAlternatives
// ---------------------------------------------------------------------------

describe('planAlternatives', () => {
  it('poda por umbral: el plan riesgoso queda fuera y gana el de mayor score', async () => {
    const g = goal();
    const llm: TotLlmFn = async () =>
      plansPayload([riskyPlan(g.id), criticPlan(g.id), simplePlan(g.id)]);
    const result = await planAlternatives(g, {}, { llm, maxDepth: 1 });
    expect(result.winner.nodes.map((n) => n.id)).toEqual(['copy', 'publicar']);
    expect(result.pruned).toHaveLength(1);
    expect(result.pruned[0].plan.nodes.some((n) => n.type === 'tool_mcp')).toBe(true);
    expect(result.pruned[0].score).toBeLessThan(0.6);
    // Traza completa: generate + scores + prune + keep/select.
    const events = result.trace.map((t) => t.event);
    expect(events).toContain('generate');
    expect(events).toContain('score');
    expect(events).toContain('prune');
    expect(events).toContain('keep');
  });

  it('si todas las ramas se podan, gana la de mayor score (nunca vacio)', async () => {
    const g = goal();
    const llm: TotLlmFn = async () =>
      plansPayload([riskyPlan(g.id), criticPlan(g.id), simplePlan(g.id)]);
    const result = await planAlternatives(g, {}, { llm, threshold: 0.99 });
    expect(result.winner.nodes.map((n) => n.id)).toEqual(['copy', 'publicar']);
    const select = result.trace.find((t) => t.event === 'select');
    expect(select).toBeDefined();
    expect(select!.detail).toContain('todas las ramas');
  });

  it('descarta candidatas rotas (schema zod / goal_id / sin publish) y sigue con las validas', async () => {
    const g = goal();
    const broken = { goal_id: g.id, nodes: [{ id: 'a', type: 'generate_text', depends_on: ['a'] }] };
    const wrongGoal = simplePlan(randomUUID());
    const noPublish: GoalPlan = {
      goal_id: g.id,
      nodes: [{ id: 'copy', type: 'generate_text', depends_on: [] }],
    };
    const llm: TotLlmFn = async () =>
      plansPayload([broken as never, wrongGoal as never, noPublish, simplePlan(g.id)]);
    const result = await planAlternatives(g, {}, { llm, maxDepth: 1 });
    expect(result.winner.nodes.map((n) => n.id)).toEqual(['copy', 'publicar']);
    const invalids = result.trace.filter((t) => t.event === 'invalid');
    expect(invalids.length).toBe(3);
  });

  it('materializa defaults de zod: nodo sin depends_on queda en [] y planToGraph no tira', async () => {
    const g = goal();
    // El LLM omite depends_on en el nodo raiz (default de zod).
    const rawPlan = {
      goal_id: g.id,
      nodes: [
        { id: 'copy', type: 'generate_text' },
        { id: 'publicar', type: 'publish', depends_on: ['copy'] },
      ],
    };
    const llm: TotLlmFn = async () => plansPayload([rawPlan as never]);
    const result = await planAlternatives(g, {}, { llm, maxDepth: 1 });
    const root = result.winner.nodes.find((n) => n.id === 'copy')!;
    expect(root.depends_on).toEqual([]);
    // Regresion reviewer: planToGraph lee node.depends_on.length; sin el
    // default materializado crashea en ejecucion.
    const graph = planToGraph(result.winner);
    expect(graph.nodes).toHaveLength(2);
    expect(graph.nodes.find((n) => n.id === 'copy')?.depends_on).toBeUndefined();
    expect(graph.nodes.find((n) => n.id === 'publicar')?.depends_on).toEqual(['copy']);
  });

  it('maxDepth limita la profundizacion: 1 llamada por nivel, solo en la mejor rama', async () => {
    const g = goal();
    let calls = 0;
    const llm: TotLlmFn = async () => {
      calls++;
      return plansPayload([criticPlan(g.id), simplePlan(g.id)]);
    };
    const depth1 = await planAlternatives(g, {}, { llm, maxDepth: 1 });
    expect(calls).toBe(1);
    expect(depth1.trace.every((t) => t.depth === 0)).toBe(true);

    calls = 0;
    const depth2 = await planAlternatives(g, {}, { llm, maxDepth: 2 });
    expect(calls).toBe(2);
    expect(depth2.trace.some((t) => t.event === 'refine' && t.depth === 1)).toBe(true);

    calls = 0;
    await planAlternatives(g, {}, { llm, maxDepth: 3 });
    expect(calls).toBe(3);
  });

  it('la profundizacion no degrada el ganador (solo reemplaza si mejora el score)', async () => {
    const g = goal();
    let calls = 0;
    const llm: TotLlmFn = async () => {
      calls++;
      // Nivel 0: gana simplePlan. Refinacion: devuelve el mismo simplePlan.
      return plansPayload([simplePlan(g.id)]);
    };
    const result = await planAlternatives(g, {}, { llm, maxDepth: 2 });
    expect(calls).toBe(2);
    expect(result.winner.nodes.map((n) => n.id)).toEqual(['copy', 'publicar']);
    expect(result.trace.some((t) => t.event === 'select' && t.detail.includes('mejora'))).toBe(false);
  });

  it('lanza cuando el LLM tira (fallback es responsabilidad del caller)', async () => {
    const g = goal();
    const llm: TotLlmFn = async () => {
      throw new Error('provider caido');
    };
    expect(planAlternatives(g, {}, { llm })).rejects.toThrow('provider caido');
  });

  it('lanza cuando el schema del envelope viene roto', async () => {
    const g = goal();
    const llm: TotLlmFn = async () => ({ not_plans: true }) as never;
    expect(planAlternatives(g, {}, { llm })).rejects.toThrow('plans');
  });
});

// ---------------------------------------------------------------------------
// Integracion con planGoal (flag tot_planner)
// ---------------------------------------------------------------------------

describe('planGoal con flag tot_planner', () => {
  it('flag ON: usa planAlternatives y devuelve el ganador sin reintentos del planner clasico', async () => {
    setFeatureOverride('tot_planner', true);
    const g = goal();
    const llm: GoalLlmFn = async () =>
      JSON.stringify(plansPayload([riskyPlan(g.id), criticPlan(g.id), simplePlan(g.id)]));
    const result = await planGoal({ goal: g as GoalDraft, llm });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.plan.goal_id).toBe(g.id);
      expect(result.plan.nodes.map((n) => n.id)).toEqual(['copy', 'publicar']);
    }
  });

  it('flag ON + LLM que tira: fallback al planner actual (retry-with-issues intacto)', async () => {
    setFeatureOverride('tot_planner', true);
    const g = goal();
    let calls = 0;
    const llm: GoalLlmFn = async (_prompt, system) => {
      calls++;
      if (calls === 1) {
        // Primer llamado: el path ToT lo usa y revienta.
        throw new Error('provider caido');
      }
      // Resto: el planner clasico (que recibe el system del planner estandar).
      expect(system).toContain('planner');
      return JSON.stringify(simplePlan(g.id));
    };
    const result = await planGoal({ goal: g as GoalDraft, llm });
    expect(result.ok).toBe(true);
    // 1 llamado del ToT + 1 del planner clasico (la primera respuesta ya es valida).
    expect(calls).toBe(2);
  });

  it('flag ON + schema roto (sin JSON): fallback al planner actual', async () => {
    setFeatureOverride('tot_planner', true);
    const g = goal();
    let calls = 0;
    const llm: GoalLlmFn = async () => {
      calls++;
      return calls === 1 ? 'respuesta sin json' : JSON.stringify(simplePlan(g.id));
    };
    const result = await planGoal({ goal: g as GoalDraft, llm });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.plan.nodes.map((n) => n.id)).toEqual(['copy', 'publicar']);
    expect(calls).toBe(2);
  });

  it('flag ON + Todas las alternativas rotas: fallback al planner actual', async () => {
    setFeatureOverride('tot_planner', true);
    const g = goal();
    let calls = 0;
    const llm: GoalLlmFn = async () => {
      calls++;
      if (calls === 1) {
        // Ninguna candidata valida: falta publish (canales declarados).
        return JSON.stringify(plansPayload([criticPlan(randomUUID())]));
      }
      return JSON.stringify(simplePlan(g.id));
    };
    const result = await planGoal({ goal: g as GoalDraft, llm });
    expect(result.ok).toBe(true);
    expect(calls).toBe(2);
  });

  it('flag OFF o inexistente: planificador actual exacto (1 llamada, system del planner estandar)', async () => {
    const g = goal();
    const systems: string[] = [];
    const llm: GoalLlmFn = async (_prompt, system) => {
      systems.push(system);
      return JSON.stringify(simplePlan(g.id));
    };
    const result = await planGoal({ goal: g as GoalDraft, llm });
    expect(result.ok).toBe(true);
    expect(systems).toHaveLength(1);
    expect(systems[0]).toContain('UN objeto JSON');
  });
});
