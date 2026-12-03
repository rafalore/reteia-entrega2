/**
 * orchestrator-v2-hitl.test.ts - Gates HITL por nodo del runtime agentico v2 (CW-91, slice 1).
 *
 * Cubre la configuracion por nodo `approval` (always|never|on_guardrail_fail) y
 * `escalation_after`, su enforcement en executeNode (pausa en awaiting_human +
 * agentic.abstain reason 'approval_required', escalacion directa sin replan) y
 * la resolucion humana via resolveNodeApproval (aprobacion persiste como
 * node_completed approved_by:'human'; rechazo persiste approval_rejected).
 * Todo solo aplica con el flag agentic_runtime activo (opt-in estricto).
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

import { db, listWorkflowEvents, getBlackboardEntry, setFeatureOverride, deleteFeatureOverride } from '../db';
import {
  startAgentRunV2,
  resumeAgentRun,
  resolveNodeApproval,
  editNodeArtifact,
  type V2Graph,
  type V2NodeExecutor,
} from './orchestrator-v2';

const TENANT = 'tenant-orch-hitl';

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

/**
 * Devuelve las notificaciones no leidas del runtime agentico.
 */
function unreadNotifications(): Array<{ title: string; message: string }> {
  return db.prepare("SELECT title, message FROM notifications WHERE is_read = 0 AND title LIKE 'Agentes: %' ORDER BY id").all() as Array<{
    title: string;
    message: string;
  }>;
}

describe('Orchestrator v2 - gates HITL (CW-91 slice 1)', () => {
  beforeEach(() => {
    cleanTables();
    setFeatureOverride('agentic_runtime', true);
  });

  afterEach(() => {
    deleteFeatureOverride('agentic_runtime');
    cleanTables();
  });

  it("approval 'always' pausa en awaiting_human, notifica y persiste el artefacto; al aprobar, resume completa y el dependiente ve el valor aprobado", async () => {
    const graph: V2Graph = {
      nodes: [
        { id: 'a', type: 'tool', approval: 'always' },
        { id: 'b', type: 'tool', depends_on: ['a'] },
      ],
    };
    const seenByB: Record<string, unknown> = {};
    const toolExecutor: V2NodeExecutor = async (ctx) => {
      if (ctx.nodeId === 'b') {
        seenByB.value = getBlackboardEntry(ctx.runId, 'a')?.value_json ? JSON.parse(getBlackboardEntry(ctx.runId, 'a')!.value_json) : null;
      }
      return { ok: true, value: `valor-${ctx.nodeId}` };
    };
    const opts = { tenantId: TENANT, graph, executors: { tool: toolExecutor }, backoffBaseMs: 1, defaultTimeoutMs: 100 };

    const first = await startAgentRunV2(opts);
    expect(first.status).toBe('awaiting_human');

    // El gate: abstain approval_required, sin node_completed del nodo a.
    let events = eventTypes(first.runId);
    const gate = events.find((e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required');
    expect(gate).toBeDefined();
    expect(gate!.payload.node_id).toBe('a');
    expect(gate!.payload.escalate_to).toBe('HUMAN');
    expect(events.some((e) => e.type === 'agentic.node_completed' && e.payload.node_id === 'a')).toBe(false);
    expect(seenByB.value).toBeUndefined(); // b no corrio

    // El artefacto quedo en el blackboard para revision.
    const artifact = getBlackboardEntry(first.runId, 'a');
    expect(artifact).toBeDefined();
    expect(JSON.parse(artifact!.value_json)).toBe('valor-a');

    // Notificacion de escalacion al humano.
    const notes = unreadNotifications();
    expect(notes.some((n) => n.message.includes('aprobacion requerida'))).toBe(true);

    // Resolucion humana: aprueba con motivo.
    const statusAfterApprove = resolveNodeApproval(first.runId, 'a', { approve: true, reason: 'correo ok' });
    expect(statusAfterApprove).toBe('awaiting_human');
    events = eventTypes(first.runId);
    const approved = events.find((e) => e.type === 'agentic.node_completed' && e.payload.node_id === 'a');
    expect(approved).toBeDefined();
    expect(approved!.payload.approved_by).toBe('human');
    expect(approved!.payload.approval_reason).toBe('correo ok');

    // Resume: el nodo a queda hecho (replay), b avanza con el artefacto aprobado.
    const second = await resumeAgentRun(first.runId, opts);
    expect(second.status).toBe('completed');
    expect(seenByB.value).toBe('valor-a');
  });

  it("approval por default ('never') no frena: la corrida completa sin abstain", async () => {
    const graph: V2Graph = { nodes: [{ id: 'a', type: 'tool' }] };
    const toolExecutor: V2NodeExecutor = async (ctx) => ({ ok: true, value: `v-${ctx.nodeId}` });
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
    const events = eventTypes(outcome.runId);
    expect(events.some((e) => e.type === 'agentic.abstain')).toBe(false);
    expect(events.some((e) => e.type === 'agentic.node_completed' && e.payload.node_id === 'a')).toBe(true);
  });

  it("on_guardrail_fail solo dispara cuando el executor reporta violacion", async () => {
    const graph: V2Graph = { nodes: [{ id: 'a', type: 'tool', approval: 'on_guardrail_fail' }] };

    // Con guardrail reportado -> gate.
    const withViolation: V2NodeExecutor = async () => ({ ok: true, value: 'texto', guardrail: 'dato sensible detectado' });
    const gated = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: withViolation },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(gated.status).toBe('awaiting_human');
    let events = eventTypes(gated.runId);
    const gate = events.find((e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required');
    expect(gate).toBeDefined();
    expect(gate!.payload.guardrail).toBe('dato sensible detectado');

    // Sin guardrail -> completa normal.
    cleanTables();
    setFeatureOverride('agentic_runtime', true);
    const clean: V2NodeExecutor = async () => ({ ok: true, value: 'texto' });
    const cleanRun = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: clean },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(cleanRun.status).toBe('completed');
    events = eventTypes(cleanRun.runId);
    expect(events.some((e) => e.type === 'agentic.abstain')).toBe(false);
  });

  it('flag agentic_runtime OFF: los gates HITL no aplican (OFF-by-default)', async () => {
    deleteFeatureOverride('agentic_runtime');
    const graph: V2Graph = {
      nodes: [
        { id: 'a', type: 'tool', approval: 'always', escalation_after: 1 },
        { id: 'b', type: 'tool', depends_on: ['a'] },
      ],
    };
    const toolExecutor: V2NodeExecutor = async (ctx) => ({ ok: true, value: `v-${ctx.nodeId}` });
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
    const events = eventTypes(outcome.runId);
    expect(events.some((e) => e.type === 'agentic.abstain')).toBe(false);
  });

  it('escalation_after=N escala a humano directo, sin replan ni mas reintentos', async () => {
    const graph: V2Graph = { nodes: [{ id: 'a', type: 'tool', retries: 3, escalation_after: 1 }] };
    let calls = 0;
    const failing: V2NodeExecutor = async () => {
      calls += 1;
      return { ok: false, error: 'falla permanente' };
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: failing },
      preset: 'maxima', // replan_max 2: sin escalacion replanearia
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('awaiting_human');
    expect(calls).toBe(1); // sin reintentos del drive
    const events = eventTypes(outcome.runId);
    expect(events.filter((e) => e.type === 'agentic.node_failed')).toHaveLength(1);
    expect(events.some((e) => e.type === 'agentic.replan')).toBe(false);
    const abstain = events.find((e) => e.type === 'agentic.abstain');
    expect(abstain).toBeDefined();
    expect(abstain!.payload.reason).toBe('node_failed');
    expect(String(abstain!.payload.detail)).toContain('escalado tras 1 falla(s)');
    expect(unreadNotifications().some((n) => n.message.includes('escalacion por fallas'))).toBe(true);
  });

  it('rechazo: persiste approval_rejected con motivo y el gate no re-dispara al reanudar', async () => {
    const graph: V2Graph = {
      nodes: [
        { id: 'a', type: 'tool', approval: 'always' },
        { id: 'b', type: 'tool', depends_on: ['a'] },
      ],
    };
    let callsA = 0;
    const toolExecutor: V2NodeExecutor = async (ctx) => {
      if (ctx.nodeId === 'a') callsA += 1;
      return { ok: true, value: 'v' };
    };
    const opts = { tenantId: TENANT, graph, executors: { tool: toolExecutor }, backoffBaseMs: 1, defaultTimeoutMs: 100 };

    const first = await startAgentRunV2(opts);
    expect(first.status).toBe('awaiting_human');

    const status = resolveNodeApproval(first.runId, 'a', { approve: false, reason: 'contenido incorrecto' });
    expect(status).toBe('awaiting_human');
    let events = eventTypes(first.runId);
    const rejected = events.find((e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_rejected');
    expect(rejected).toBeDefined();
    expect(rejected!.payload.detail).toBe('contenido incorrecto');
    expect(unreadNotifications().some((n) => n.message.includes('aprobacion rechazada'))).toBe(true);

    // Reanudar sin intervencion: el nodo re-ejecuta pero el abstain del gate se
    // deduplica (un solo approval_required) y b nunca avanza.
    const second = await resumeAgentRun(first.runId, opts);
    expect(second.status).toBe('awaiting_human');
    events = eventTypes(first.runId);
    expect(events.filter((e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required')).toHaveLength(1);
    expect(callsA).toBe(2);
  });

  it('resolveNodeApproval sin gate pendiente es no-op', async () => {
    const graph: V2Graph = { nodes: [{ id: 'a', type: 'tool' }] };
    const toolExecutor: V2NodeExecutor = async () => ({ ok: true, value: 'v' });
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
    const eventsBefore = listWorkflowEvents(outcome.runId).length;
    // Corrida completada: no hay gate pendiente, no se emite nada.
    resolveNodeApproval(outcome.runId, 'a', { approve: true });
    expect(listWorkflowEvents(outcome.runId).length).toBe(eventsBefore);
  });
});

describe('Orchestrator v2 - edit-and-resume (CW-91 slice 2)', () => {
  beforeEach(() => {
    cleanTables();
    setFeatureOverride('agentic_runtime', true);
  });

  afterEach(() => {
    deleteFeatureOverride('agentic_runtime');
    cleanTables();
  });

  it('editar el artefacto de un nodo fallado permite reanudar: no re-ejecuta el nodo y el dependiente recibe el valor editado', async () => {
    const graph: V2Graph = {
      nodes: [
        { id: 'a', type: 'tool', retries: 0 },
        { id: 'b', type: 'tool', depends_on: ['a'] },
      ],
    };
    const calls: string[] = [];
    let valueSeenByB: unknown = null;
    const toolExecutor: V2NodeExecutor = async (ctx) => {
      calls.push(ctx.nodeId);
      if (ctx.nodeId === 'a') return { ok: false, error: 'salida ilegible' };
      const entry = getBlackboardEntry(ctx.runId, 'a');
      valueSeenByB = entry ? JSON.parse(entry.value_json) : null;
      return { ok: true, value: 'ok-b' };
    };
    const opts = {
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      preset: 'conservador' as const, // replan_max 0: primera falla escala
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    };

    const first = await startAgentRunV2(opts);
    expect(first.status).toBe('awaiting_human');
    expect(calls).toEqual(['a']);

    // El humano corrige el artefacto del paso a mano.
    editNodeArtifact(first.runId, 'a', 'texto corregido por humano', { reason: 'reescrito a mano' });

    // El evento de edicion queda como node_completed edited_by human.
    const events = eventTypes(first.runId);
    const edited = events.find((e) => e.type === 'agentic.node_completed' && e.payload.node_id === 'a');
    expect(edited).toBeDefined();
    expect(edited!.payload.edited_by).toBe('human');
    expect(edited!.payload.edit_reason).toBe('reescrito a mano');
    expect(getBlackboardEntry(first.runId, 'a')).toBeDefined();
    expect(JSON.parse(getBlackboardEntry(first.runId, 'a')!.value_json)).toBe('texto corregido por humano');

    // Resume: a no se re-ejecuta (quedo hecho por la edicion) y b avanza.
    const second = await resumeAgentRun(first.runId, opts);
    expect(second.status).toBe('completed');
    expect(calls).toEqual(['a', 'b']);
    expect(valueSeenByB).toBe('texto corregido por humano');
  });

  it('editar el artefacto de un nodo con gate de aprobacion pendiente tambien lo resuelve', async () => {
    const graph: V2Graph = {
      nodes: [
        { id: 'a', type: 'tool', approval: 'always' },
        { id: 'b', type: 'tool', depends_on: ['a'] },
      ],
    };
    const calls: string[] = [];
    const toolExecutor: V2NodeExecutor = async (ctx) => {
      calls.push(ctx.nodeId);
      return { ok: true, value: `v-${ctx.nodeId}` };
    };
    const opts = { tenantId: TENANT, graph, executors: { tool: toolExecutor }, backoffBaseMs: 1, defaultTimeoutMs: 100 };

    const first = await startAgentRunV2(opts);
    expect(first.status).toBe('awaiting_human');

    // En vez de aprobar, el humano edita el artefacto: la corrida puede seguir.
    editNodeArtifact(first.runId, 'a', 'version editada');
    const second = await resumeAgentRun(first.runId, opts);
    expect(second.status).toBe('completed');
    expect(calls).toEqual(['a', 'b']);
  });

  it('editar un nodo sin eventos en la corrida lanza error', async () => {
    const graph: V2Graph = { nodes: [{ id: 'a', type: 'tool' }] };
    const toolExecutor: V2NodeExecutor = async () => ({ ok: true, value: 'v' });
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
    expect(() => editNodeArtifact(outcome.runId, 'inexistente', 'x')).toThrow('no tiene eventos');
    expect(() => editNodeArtifact('run-inexistente', 'a', 'x')).toThrow('Corrida no encontrada');
  });
});
