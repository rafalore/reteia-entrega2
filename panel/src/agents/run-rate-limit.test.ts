/**
 * run-rate-limit.test.ts - Test suite del rate-limit de corridas por tenant
 * (CW-131.4).
 *
 * Cubre: limite efectivo (default 20/hora, override AGENTIC_MAX_RUNS_PER_HOUR,
 * valores invalidos caen al default), conteo por ventana deslizante sobre
 * agent_runs.created_at (ISO lexicografico), enforcement en el preflight del
 * goal-runner (transicion fresca bloqueada sin crear corrida ni pedir cupo,
 * re-disparo idempotente de un goal 'active' no se pisa) y en executeGoal
 * (error sin crear corrida).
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
import { db, createAgentRun } from '../db';
import { createAgentGoal, getAgentGoal, updateAgentGoal, type GoalPlan } from './goals';
import { preflightGoalExecution, executeGoal } from './goal-runner';
import {
  checkRunRateLimit,
  maxRunsPerHour,
  recentRunsCount,
  DEFAULT_MAX_RUNS_PER_HOUR,
  RUN_RATE_WINDOW_MS,
} from './run-rate-limit';

function tenant(): string {
  return `t-${randomUUID()}`;
}

function textPlan(goalId: string): GoalPlan {
  return {
    goal_id: goalId,
    nodes: [{ id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } }],
  };
}

const SAVED_LIMIT = process.env.AGENTIC_MAX_RUNS_PER_HOUR;

afterEach(() => {
  if (SAVED_LIMIT === undefined) delete process.env.AGENTIC_MAX_RUNS_PER_HOUR;
  else process.env.AGENTIC_MAX_RUNS_PER_HOUR = SAVED_LIMIT;
});

describe('run-rate-limit (helper)', () => {
  it('default 20/hora y override por env; valores invalidos caen al default', () => {
    delete process.env.AGENTIC_MAX_RUNS_PER_HOUR;
    expect(maxRunsPerHour()).toBe(DEFAULT_MAX_RUNS_PER_HOUR);

    process.env.AGENTIC_MAX_RUNS_PER_HOUR = '3';
    expect(maxRunsPerHour()).toBe(3);

    process.env.AGENTIC_MAX_RUNS_PER_HOUR = '0';
    expect(maxRunsPerHour()).toBe(DEFAULT_MAX_RUNS_PER_HOUR);

    process.env.AGENTIC_MAX_RUNS_PER_HOUR = 'no-es-numero';
    expect(maxRunsPerHour()).toBe(DEFAULT_MAX_RUNS_PER_HOUR);
  });

  it('recentRunsCount cuenta solo corridas dentro de la ventana', () => {
    const t = tenant();
    const now = new Date();
    const hace2h = new Date(now.getTime() - RUN_RATE_WINDOW_MS * 2).toISOString();
    const hace30m = new Date(now.getTime() - RUN_RATE_WINDOW_MS / 2).toISOString();

    const vieja = createAgentRun(t);
    const reciente = createAgentRun(t);
    db.prepare(`UPDATE agent_runs SET created_at = ? WHERE id = ?`).run(hace2h, vieja.id);
    db.prepare(`UPDATE agent_runs SET created_at = ? WHERE id = ?`).run(hace30m, reciente.id);

    const since = new Date(now.getTime() - RUN_RATE_WINDOW_MS).toISOString();
    expect(recentRunsCount(t, since)).toBe(1); // solo la de hace 30 min.
    // Otro tenant no cuenta.
    expect(recentRunsCount(tenant(), since)).toBe(0);
  });

  it('checkRunRateLimit: allowed=false cuando la ventana esta llena', () => {
    process.env.AGENTIC_MAX_RUNS_PER_HOUR = '1';
    const t = tenant();
    createAgentRun(t);

    const result = checkRunRateLimit(t);
    expect(result.allowed).toBe(false);
    expect(result.limit).toBe(1);
    expect(result.count).toBe(1);

    // Otro tenant tiene su propia ventana: sigue libre.
    expect(checkRunRateLimit(tenant()).allowed).toBe(true);
  });
});

describe('run-rate-limit (enforcement en goal-runner)', () => {
  it('preflight bloquea la transicion frescha: rate_limited sin corrida ni cupo', () => {
    process.env.AGENTIC_MAX_RUNS_PER_HOUR = '1';
    const t = tenant();
    createAgentRun(t); // llena la ventana (1/1)

    const goal = createAgentGoal(t, { title: 'Bloqueado', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: textPlan(goal.id) });

    const result = preflightGoalExecution(t, goal.id);
    expect(result.status).toBe('rate_limited');
    // Sin cupo tomado ni corrida creada.
    expect(getAgentGoal(t, goal.id)!.status).toBe('draft');
    const runs = db.prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE goal_id = ?`).get(goal.id) as { n: number };
    expect(runs.n).toBe(0);
  });

  it('re-disparo idempotente de un goal active no re-evalua la ventana', () => {
    process.env.AGENTIC_MAX_RUNS_PER_HOUR = '1';
    const t = tenant();
    const goal = createAgentGoal(t, { title: 'Ya activo', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: textPlan(goal.id) });

    // Primera transicion fresca: entra (ventana vacia) y crea la corrida.
    expect(preflightGoalExecution(t, goal.id).status).toBe('ready');
    createAgentRun(t, { goalId: goal.id }); // 1/1: ventana llena.

    // Re-post del mismo goal (refresh): idempotente, no se pisa por el limit.
    expect(preflightGoalExecution(t, goal.id).status).toBe('ready');
  });

  it('executeGoal devuelve error cuando la ventana esta llena', async () => {
    process.env.AGENTIC_MAX_RUNS_PER_HOUR = '1';
    const t = tenant();
    createAgentRun(t); // llena la ventana

    const goal = createAgentGoal(t, { title: 'Ejecutar', objective: 'obj' });
    updateAgentGoal(t, goal.id, { plan: textPlan(goal.id) });

    const result = await executeGoal(t, goal.id);
    expect(result.status).toBe('error');
    if (result.status === 'error') expect(result.error).toContain('Limite de corridas por hora');
    expect(getAgentGoal(t, goal.id)!.status).toBe('draft');
    const runs = db.prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE goal_id = ?`).get(goal.id) as { n: number };
    expect(runs.n).toBe(0);
  });
});
