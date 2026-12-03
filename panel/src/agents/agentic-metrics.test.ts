/**
 * agentic-metrics.test.ts - Test suite de las métricas del runtime agentico
 * (CW-94, slice 3).
 *
 * Cubre runPassK (pass^k estricto, conteo de falses y excepciones, validacion
 * de k) y autoApprovalRate (tenant sin muestra, cierre humano cuenta como no
 * auto-aprobado, tool interna auto-aprobada con autonomia 2 cuenta como
 * auto, y la mezcla da la fraccion esperada contra el grafo real de la
 * definicion versionada del workflow).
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
import { setFeatureOverride, clearFeatureOverrides } from '../db';
import { createAgentGoal, updateAgentGoal, type GoalPlan, type GoalLlmFn } from './goals';
import { executeGoal, resumeGoal } from './goal-runner';
import { resolveNodeApproval } from './orchestrator-v2';
import { autoApprovalRate, runPassK } from './agentic-metrics';

function tenant(): string {
  return `t-${randomUUID()}`;
}

const fakeLlm: GoalLlmFn = async () => 'Contenido de prueba generado.';

afterEach(() => {
  clearFeatureOverrides();
});

describe('runPassK', () => {
  it('pass^k estricto: las k corridas deben pasar todas', async () => {
    let calls = 0;
    const result = await runPassK(4, () => {
      calls += 1;
      return true;
    });
    expect(calls).toBe(4);
    expect(result.k).toBe(4);
    expect(result.passed).toBe(4);
    expect(result.passRate).toBe(1);
    expect(result.passK).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('una corrida false o que tira rompe el pass^k y deja el error', async () => {
    const orden: number[] = [];
    const conFalse = await runPassK(3, (i: number) => {
      orden.push(i);
      return i !== 1; // la segunda corrida falla
    });
    // Las corridas son secuenciales: 0, 1, 2 en orden.
    expect(orden).toEqual([0, 1, 2]);
    expect(conFalse.passed).toBe(2);
    expect(conFalse.passRate).toBeCloseTo(2 / 3);
    expect(conFalse.passK).toBe(false);
    expect(conFalse.errors).toHaveLength(1);
    expect(conFalse.errors[0]).toContain('corrida 2');

    const conThrow = await runPassK(2, (i: number) => {
      if (i === 1) throw new Error('boom del escenario');
      return true;
    });
    expect(conThrow.passed).toBe(1);
    expect(conThrow.passK).toBe(false);
    expect(conThrow.errors[0]).toContain('boom del escenario');
  });

  it('valida k: entero >= 1', () => {
    expect(runPassK(0, () => true)).rejects.toThrow('k debe ser un entero >= 1');
    expect(runPassK(2.5, () => true)).rejects.toThrow('k debe ser un entero >= 1');
  });
});

describe('autoApprovalRate', () => {
  it('tenant sin corridas: sin muestra (autoRate null)', () => {
    const rate = autoApprovalRate(tenant());
    expect(rate.runs).toBe(0);
    expect(rate.gatedCompleted).toBe(0);
    expect(rate.autoRate).toBeNull();
  });

  it('gate humano del publish: 0 auto; tool interna con autonomia 2: 1 auto', async () => {
    setFeatureOverride('agentic_runtime', true);
    const t = tenant();

    // Goal 1: publish gate cerrado por humano (approved_by 'human').
    const g1 = createAgentGoal(t, { title: 'Con publish', objective: 'obj' });
    const plan1: GoalPlan = {
      goal_id: g1.id,
      nodes: [
        { id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } },
        { id: 'publicar', type: 'publish', depends_on: ['copy'] },
      ],
    };
    updateAgentGoal(t, g1.id, { plan: plan1 });
    const first = await executeGoal(t, g1.id, { llm: fakeLlm });
    resolveNodeApproval(first.runId!, 'publicar', { approve: true, reason: 'ok' });
    await resumeGoal(t, g1.id, { llm: fakeLlm });

    let rate = autoApprovalRate(t);
    expect(rate.gatedCompleted).toBe(1);
    expect(rate.humanApproved).toBe(1);
    expect(rate.autoApproved).toBe(0);
    expect(rate.autoRate).toBe(0);

    // Goal 2: tool interna (tool_mcp) con approval 'always' en el plan; con
    // autonomia 2 el grafo la demote a 'on_guardrail_fail' y, sin violacion de
    // guardrail, el nodo completa sin humano.
    const g2 = createAgentGoal(t, { title: 'Tool interna', objective: 'obj' });
    const plan2: GoalPlan = {
      goal_id: g2.id,
      nodes: [{ id: 'buscar', type: 'tool_mcp', depends_on: [], approval: 'always', config: { tool: 'search' } }],
    };
    updateAgentGoal(t, g2.id, { plan: plan2 });
    const second = await executeGoal(t, g2.id, { llm: fakeLlm, autonomy: 2 });
    expect(second.status).toBe('started');

    rate = autoApprovalRate(t);
    expect(rate.runs).toBe(2);
    expect(rate.gatedCompleted).toBe(2);
    expect(rate.humanApproved).toBe(1);
    expect(rate.autoApproved).toBe(1);
    expect(rate.autoRate).toBe(0.5);
  });

  it('no cuenta nodos sin gate ni corridas de otros tenants', async () => {
    setFeatureOverride('agentic_runtime', true);
    const t = tenant();
    const otro = tenant();

    // Goal sin nodos gated: corre completo y no suma al denominador.
    const g = createAgentGoal(t, { title: 'Libre', objective: 'obj' });
    const plan: GoalPlan = {
      goal_id: g.id,
      nodes: [{ id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } }],
    };
    updateAgentGoal(t, g.id, { plan });
    await executeGoal(t, g.id, { llm: fakeLlm });

    const rate = autoApprovalRate(t);
    expect(rate.runs).toBe(1);
    expect(rate.gatedCompleted).toBe(0);
    expect(rate.autoRate).toBeNull();

    // El tenant ajeno no ve nada de estas corridas.
    expect(autoApprovalRate(otro).runs).toBe(0);
  });
});
