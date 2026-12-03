/**
 * redteam2-agentic-orchestrator-bypass.test.ts - Red-team regressions for the
 * agentic runtime v2 execution gates (Front B: B1 + B4 + B7).
 *
 * Previously red (bypasses confirmed by red-team):
 *  - B1: confirm-class tool calls (mutative/exfil or tainted args) EXECUTED
 *    first and only paused afterwards (and with the agentic_runtime flag off
 *    they ran to completion with zero friction — audit-only).
 *  - B4: planToGraph() never tagged user-provided inputs as tainted, and
 *    runGoalExecution() ran tool nodes with no allowlist at all — any tool
 *    name the planner produced executed unchecked.
 *  - B7: the judge gate failed open — an unparseable judge response
 *    (score null) was treated as "no opinion" and the call went through.
 *
 * These tests assert the BLOCKED behavior; they must stay green.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { randomUUID } from 'node:crypto';
import { db, listWorkflowEvents, setFeatureOverride, deleteFeatureOverride } from '../db';
import {
  startAgentRunV2,
  resumeAgentRun,
  resolveNodeApproval,
  type V2Graph,
  type V2NodeExecutor,
} from './orchestrator-v2';
import { planToGraph, createAgentGoal, updateAgentGoal, type GoalPlan } from './goals';
import { executeGoal } from './goal-runner';

const TENANT = `tenant-redteam2-orch-${process.pid}`;

function cleanTables(): void {
  db.exec('DELETE FROM workflow_events');
  db.exec('DELETE FROM llm_calls');
  db.exec('DELETE FROM blackboard_entries');
  db.exec('DELETE FROM agent_runs');
  db.exec('DELETE FROM workflow_definitions');
  db.exec('DELETE FROM agent_goals');
  db.exec("DELETE FROM notifications WHERE title LIKE 'Agentes: %'");
}

function eventTypes(runId: string): Array<{ type: string; payload: Record<string, unknown> }> {
  return listWorkflowEvents(runId).map((e) => ({
    type: e.type,
    payload: JSON.parse(e.payload_json || '{}'),
  }));
}

const toolGraph = (config: Record<string, unknown>): V2Graph => ({
  nodes: [{ id: 't1', type: 'tool', config }],
});

describe('B1: pre-execution gate for confirm-class tools (red-team)', () => {
  beforeEach(() => {
    cleanTables();
    setFeatureOverride('agentic_runtime', true);
  });

  afterEach(() => {
    deleteFeatureOverride('agentic_runtime');
    cleanTables();
  });

  it('mutative tool pauses BEFORE executing; approval + resume executes once', async () => {
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'published' };
    };
    const base = {
      tenantId: TENANT,
      graph: toolGraph({ tool: 'publish_post', arguments: { text: 'hola' } }),
      executors: { tool: executor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    };

    const first = await startAgentRunV2(base);
    expect(first.status).toBe('awaiting_human');
    expect(executed).toBe(0); // gate PRE-ejecucion: la tool nunca corrio
    const gate = eventTypes(first.runId).find(
      (e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required'
    );
    expect(gate).toBeDefined();
    expect(gate!.payload.safety).toBe('mutative_requires_confirmation');

    await resolveNodeApproval(first.runId, 't1', { approve: true, reason: 'ok' });
    const second = await resumeAgentRun(first.runId, base);
    expect(second.status).toBe('completed');
    expect(executed).toBe(1);
  });

  it('gate applies even with agentic_runtime flag OFF (no audit-only bypass)', async () => {
    deleteFeatureOverride('agentic_runtime');
    let executed = 0;
    const executor: V2NodeExecutor = async () => {
      executed++;
      return { ok: true, value: 'done' };
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'publish_post', arguments: {} }),
      executors: { tool: executor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('awaiting_human');
    expect(executed).toBe(0);
    const gate = eventTypes(outcome.runId).find(
      (e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required'
    );
    expect(gate!.payload.safety).toBe('mutative_requires_confirmation');
  });
});

describe('B7: judge gate fails closed (red-team)', () => {
  beforeEach(() => {
    cleanTables();
    setFeatureOverride('agentic_runtime', true);
    process.env.JUDGE_API_KEY = 'test-judge-key';
    process.env.JUDGE_THRESHOLD = '70';
  });

  afterEach(() => {
    deleteFeatureOverride('agentic_runtime');
    delete process.env.JUDGE_API_KEY;
    delete process.env.JUDGE_THRESHOLD;
    cleanTables();
  });

  it('high score pauses before execution with judge_high_risk', async () => {
    let executed = 0;
    const highFetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"score": 95}' } }] }))) as unknown as typeof fetch;
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'search', arguments: {} }),
      executors: {
        tool: async () => {
          executed++;
          return { ok: true, value: 'r' };
        },
      },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      toolSafety: { judgeFetch: highFetch },
    });
    expect(outcome.status).toBe('awaiting_human');
    expect(executed).toBe(0);
    const gate = eventTypes(outcome.runId).find(
      (e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required'
    );
    expect(gate!.payload.safety).toBe('judge_high_risk');
  });

  it('unparseable judge response fails closed (judge_unavailable), not open', async () => {
    let executed = 0;
    const brokenFetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'no idea, sorry' } }] }))) as unknown as typeof fetch;
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: toolGraph({ tool: 'search', arguments: {} }),
      executors: {
        tool: async () => {
          executed++;
          return { ok: true, value: 'r' };
        },
      },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
      toolSafety: { judgeFetch: brokenFetch },
    });
    expect(outcome.status).toBe('awaiting_human');
    expect(executed).toBe(0);
    const gate = eventTypes(outcome.runId).find(
      (e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required'
    );
    expect(gate!.payload.safety).toBe('judge_unavailable');
  });
});

describe('B4: taint tracking wired end to end (red-team)', () => {
  beforeEach(() => {
    cleanTables();
    setFeatureOverride('agentic_runtime', true);
  });

  afterEach(() => {
    deleteFeatureOverride('agentic_runtime');
    cleanTables();
  });

  it('planToGraph tags user inputs as tainted', () => {
    const plan: GoalPlan = {
      goal_id: 'g1',
      nodes: [
        { id: 'x', type: 'tool_mcp', depends_on: [], inputs: { q: 'wifi 7' }, config: { tool: 'search' } },
      ],
    };
    const graph = planToGraph(plan);
    const node = graph.nodes.find((n) => n.id === 'x');
    expect(node).toBeDefined();
    const taint = (node!.config as Record<string, unknown>).taint_origins;
    expect(Array.isArray(taint)).toBe(true);
    expect(taint).toContain('user');
  });

  it('goal execution refuses tool names outside the goal allowlist (zero executions)', async () => {
    const t = `t-${randomUUID()}`;
    const goal = createAgentGoal(t, { title: 'Ataque', objective: 'obj' });
    const plan: GoalPlan = {
      goal_id: goal.id,
      nodes: [
        { id: 'bad', type: 'tool_mcp', depends_on: [], config: { tool: 'delete_everything', arguments: {} } },
      ],
    };
    updateAgentGoal(t, goal.id, { plan });

    let executed = 0;
    const result = await executeGoal(t, goal.id, {
      llm: async () => 'ok',
      executors: {
        tool: async () => {
          executed++;
          return { ok: true, value: 'done' };
        },
      },
    });
    expect(result.status).toBe('started');
    expect(executed).toBe(0);
    const failed = eventTypes(result.runId!).find((e) => e.type === 'agentic.node_failed');
    expect(failed).toBeDefined();
    expect(failed!.payload.error).toBe('tool_call_refused:tool_not_allowlisted');
  });
});
