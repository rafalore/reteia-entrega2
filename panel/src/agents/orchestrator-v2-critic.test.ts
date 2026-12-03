/**
 * orchestrator-v2-critic.test.ts - Critic acotado del runtime agentico v2 (CW-91, slice 3).
 *
 * Cubre el evaluator-optimizer por nodo (config `critic.checklist` + executor
 * del critic inyectado): veredicto PASS deja avanzar, REVISE re-escribe el
 * artefacto una vez, FAIL o agotar 2 evaluaciones sin PASS escala a humano con
 * `agentic.abstain` reason 'critic_exhausted'. Cada evaluacion persiste un
 * evento `agentic.reflect` (tipo del contrato agentic_events_v1.json) y el
 * presupuesto de la corrida se re-chequea antes de cada evaluacion.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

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

import { db, listWorkflowEvents, getBlackboardEntry, createAgentRun, setFeatureOverride, deleteFeatureOverride } from '../db';
import {
  startAgentRunV2,
  type V2Graph,
  type V2NodeExecutor,
  type V2CriticExecutor,
} from './orchestrator-v2';

const TENANT = 'tenant-orch-critic';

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
}

/**
 * Devuelve los eventos de una corrida con payload parseado.
 */
function eventTypes(runId: string): Array<{ type: string; seq: number; payload: Record<string, unknown> }> {
  return listWorkflowEvents(runId).map((e) => ({
    type: e.type,
    seq: e.seq,
    payload: JSON.parse(e.payload_json || '{}'),
  }));
}

describe('Orchestrator v2 - critic acotado (CW-91 slice 3)', () => {
  beforeEach(() => {
    cleanTables();
    setFeatureOverride('agentic_runtime', true);
  });

  afterEach(() => {
    deleteFeatureOverride('agentic_runtime');
    cleanTables();
  });

  const CRITIC_GRAPH: V2Graph = {
    nodes: [{ id: 'a', type: 'tool', critic: { checklist: ['tiene saludo', 'sin datos sensibles'] } }],
  };

  it('critic PASS: una sola evaluacion, un reflect y la corrida completa', async () => {
    let writerCalls = 0;
    const writer: V2NodeExecutor = async () => {
      writerCalls += 1;
      return { ok: true, value: 'borrador' };
    };
    const criticSeen: Array<{ iteration: number; checklist: string[]; artifact: unknown }> = [];
    const critic: V2CriticExecutor = async (ctx) => {
      criticSeen.push({ iteration: ctx.iteration, checklist: ctx.checklist, artifact: ctx.artifact });
      return { verdict: 'PASS', cohens_kappa: 0.9, reasons: ['todo ok'] };
    };

    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: CRITIC_GRAPH,
      executors: { tool: writer },
      criticExecutor: critic,
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
    expect(writerCalls).toBe(1);

    // El critic recibio el checklist y el artefacto del writer.
    expect(criticSeen).toHaveLength(1);
    expect(criticSeen[0].iteration).toBe(1);
    expect(criticSeen[0].checklist).toEqual(['tiene saludo', 'sin datos sensibles']);
    expect(criticSeen[0].artifact).toBe('borrador');

    const events = eventTypes(outcome.runId);
    const reflects = events.filter((e) => e.type === 'agentic.reflect');
    expect(reflects).toHaveLength(1);
    expect(reflects[0].payload.verdict).toBe('PASS');
    expect(reflects[0].payload.cohens_kappa).toBe(0.9);
    expect(reflects[0].payload.reasons).toEqual(['todo ok']);
    expect(events.some((e) => e.type === 'agentic.node_completed' && e.payload.node_id === 'a')).toBe(true);
  });

  it('critic siempre REVISE: re-escribe una vez y escala a humano tras 2 evaluaciones', async () => {
    let writerCalls = 0;
    const writer: V2NodeExecutor = async () => {
      writerCalls += 1;
      return { ok: true, value: `borrador v${writerCalls}` };
    };
    const critic: V2CriticExecutor = async () => ({ verdict: 'REVISE', reasons: ['falta firma'] });

    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: CRITIC_GRAPH,
      executors: { tool: writer },
      criticExecutor: critic,
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('awaiting_human');
    expect(writerCalls).toBe(2); // escritura inicial + una re-escritura

    const events = eventTypes(outcome.runId);
    const reflects = events.filter((e) => e.type === 'agentic.reflect');
    expect(reflects).toHaveLength(2);
    expect(reflects.map((r) => r.payload.iteration)).toEqual([1, 2]);
    expect(reflects.every((r) => r.payload.verdict === 'REVISE')).toBe(true);

    // Escalacion a humano sin node_completed.
    const abstain = events.find((e) => e.type === 'agentic.abstain');
    expect(abstain).toBeDefined();
    expect(abstain!.payload.reason).toBe('critic_exhausted');
    expect(String(abstain!.payload.detail)).toContain('2 evaluaciones sin PASS');
    expect(events.some((e) => e.type === 'agentic.node_completed')).toBe(false);

    // El ultimo artefacto quedo en el blackboard para revision/edición humana.
    const artifact = getBlackboardEntry(outcome.runId, 'a');
    expect(JSON.parse(artifact!.value_json)).toBe('borrador v2');

    const notes = db.prepare("SELECT message FROM notifications WHERE is_read = 0 AND title LIKE 'Agentes: %'").all() as Array<{ message: string }>;
    expect(notes.some((n) => n.message.includes('critic agoto 2 evaluaciones'))).toBe(true);
  });

  it('critic FAIL: escala de inmediato con una sola evaluacion', async () => {
    const writer: V2NodeExecutor = async () => ({ ok: true, value: 'borrador' });
    const critic: V2CriticExecutor = async () => ({ verdict: 'FAIL', reasons: ['contenido inaceptable'] });

    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: CRITIC_GRAPH,
      executors: { tool: writer },
      criticExecutor: critic,
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('awaiting_human');
    const events = eventTypes(outcome.runId);
    const reflects = events.filter((e) => e.type === 'agentic.reflect');
    expect(reflects).toHaveLength(1);
    expect(reflects[0].payload.verdict).toBe('FAIL');
    const abstain = events.find((e) => e.type === 'agentic.abstain');
    expect(abstain!.payload.reason).toBe('critic_exhausted');
    expect(String(abstain!.payload.detail)).toContain('FAIL');
  });

  it('presupuesto agotado a mitad del loop: pausa con budget_exhausted antes de la 2da evaluacion', async () => {
    // Cap de 2 llamadas LLM: la writer consume 1, la primera evaluacion del
    // critic (con usage) consume la 2da; la evaluacion 2 nunca llega a correr.
    const budget = {
      llm_calls: 0,
      tool_calls: 0,
      tokens: 0,
      steps: 0,
      caps: { llm_calls: 2, tool_calls: 20, tokens: 60000, steps: 16, latency_s: 45 },
    };
    const run = createAgentRun(TENANT, { budget });

    const graph: V2Graph = {
      nodes: [{ id: 'a', type: 'llm', critic: { checklist: ['ok'] } }],
    };
    const writer: V2NodeExecutor = async () => ({
      ok: true,
      value: 'borrador',
      usage: { provider: 'test', model: 'm', tokens_in: 5, tokens_out: 5 },
    });
    let criticCalls = 0;
    const critic: V2CriticExecutor = async () => {
      criticCalls += 1;
      return {
        verdict: 'REVISE',
        reasons: [`revision ${criticCalls}`],
        usage: { provider: 'test', model: 'critic', tokens_in: 2, tokens_out: 2 },
      };
    };

    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      runId: run.id,
      graph,
      executors: { llm: writer },
      criticExecutor: critic,
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('paused');
    expect(criticCalls).toBe(1);

    const events = eventTypes(run.id);
    expect(events.filter((e) => e.type === 'agentic.reflect')).toHaveLength(1);
    const abstain = events.find((e) => e.type === 'agentic.abstain');
    expect(abstain).toBeDefined();
    expect(abstain!.payload.reason).toBe('budget_exhausted');
    expect(events.some((e) => e.type === 'agentic.node_completed')).toBe(false);
  });

  it('nodo con critic pero sin criticExecutor inyectado: el loop no aplica (comportamiento base)', async () => {
    const writer: V2NodeExecutor = async () => ({ ok: true, value: 'borrador' });
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: CRITIC_GRAPH,
      executors: { tool: writer },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
    const events = eventTypes(outcome.runId);
    expect(events.some((e) => e.type === 'agentic.reflect')).toBe(false);
  });

  it('flag agentic_runtime OFF: el critic no aplica aunque este configurado', async () => {
    deleteFeatureOverride('agentic_runtime');
    let writerCalls = 0;
    const writer: V2NodeExecutor = async () => {
      writerCalls += 1;
      return { ok: true, value: 'borrador' };
    };
    const critic: V2CriticExecutor = async () => ({ verdict: 'REVISE' });
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph: CRITIC_GRAPH,
      executors: { tool: writer },
      criticExecutor: critic,
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
    expect(writerCalls).toBe(1);
    expect(eventTypes(outcome.runId).some((e) => e.type === 'agentic.reflect')).toBe(false);
  });

  it('la re-escritura del writer que falla cae en la politica normal de falla del nodo', async () => {
    const graph: V2Graph = {
      nodes: [{ id: 'a', type: 'tool', retries: 0, critic: { checklist: ['x'] } }],
    };
    let writerCalls = 0;
    const writer: V2NodeExecutor = async () => {
      writerCalls += 1;
      if (writerCalls === 2) return { ok: false, error: 'provider caido en la re-escritura' };
      return { ok: true, value: 'borrador' };
    };
    let criticCalls = 0;
    const critic: V2CriticExecutor = async () => {
      criticCalls += 1;
      return { verdict: 'REVISE', reasons: ['mejorar'] };
    };

    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: writer },
      criticExecutor: critic,
      preset: 'conservador', // replan 0: la falla escala directo
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    // La re-escritura fallo -> politica normal: awaiting_human por falla.
    expect(outcome.status).toBe('awaiting_human');
    const events = eventTypes(outcome.runId);
    expect(events.some((e) => e.type === 'agentic.node_failed')).toBe(true);
    expect(events.some((e) => e.type === 'agentic.abstain' && e.payload.reason === 'node_failed')).toBe(true);
    expect(criticCalls).toBe(1);
  });
});
