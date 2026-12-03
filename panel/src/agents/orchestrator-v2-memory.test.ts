/**
 * orchestrator-v2-memory.test.ts - Memoria episodica de aprobaciones del runtime
 * agentico v2 (CW-91, slice 4).
 *
 * Cubre `approval_memory`: cada aprobacion/rechazo/edicion humana se persiste
 * con decision + motivo (recordApprovalMemory via resolveNodeApproval y
 * editNodeArtifact), y las decisiones mas recientes del tenant se inyectan al
 * writer como few-shot en `V2ExecutorContext.approvalMemory` (tope 5, orden
 * cronologico). Todo solo aplica con el flag agentic_runtime activo.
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

import {
  db,
  listWorkflowEvents,
  listApprovalMemory,
  recordApprovalMemory,
  setFeatureOverride,
  deleteFeatureOverride,
} from '../db';
import {
  startAgentRunV2,
  resumeAgentRun,
  resolveNodeApproval,
  editNodeArtifact,
  type V2Graph,
  type V2NodeExecutor,
} from './orchestrator-v2';

const TENANT = 'tenant-orch-memory';

/**
 * Limpia las tablas que toca esta suite.
 */
function cleanTables(): void {
  db.exec('DELETE FROM workflow_events');
  db.exec('DELETE FROM llm_calls');
  db.exec('DELETE FROM blackboard_entries');
  db.exec('DELETE FROM approval_memory');
  db.exec('DELETE FROM agent_runs');
  db.exec('DELETE FROM workflow_definitions');
  db.exec("DELETE FROM notifications WHERE title LIKE 'Agentes: %'");
}

describe('Orchestrator v2 - memoria episodica de aprobaciones (CW-91 slice 4)', () => {
  beforeEach(() => {
    cleanTables();
    setFeatureOverride('agentic_runtime', true);
  });

  afterEach(() => {
    deleteFeatureOverride('agentic_runtime');
    cleanTables();
  });

  it('aprobar, rechazar y editar persisten en approval_memory con decision y motivo', async () => {
    const graph: V2Graph = {
      nodes: [
        { id: 'a', type: 'tool', approval: 'always' },
        { id: 'b', type: 'tool', approval: 'always' },
        { id: 'c', type: 'tool', depends_on: ['a', 'b'] },
      ],
    };
    const toolExecutor: V2NodeExecutor = async (ctx) => ({ ok: true, value: `v-${ctx.nodeId}` });
    const opts = { tenantId: TENANT, graph, executors: { tool: toolExecutor }, backoffBaseMs: 1, defaultTimeoutMs: 100 };

    // Aprobacion con motivo.
    const run1 = await startAgentRunV2(opts);
    expect(run1.status).toBe('awaiting_human');
    resolveNodeApproval(run1.runId, 'a', { approve: true, reason: 'correo ok' });

    // Rechazo con motivo.
    const run2 = await startAgentRunV2(opts);
    expect(run2.status).toBe('awaiting_human');
    resolveNodeApproval(run2.runId, 'a', { approve: false, reason: 'tono incorrecto' });

    // Edicion con motivo (usa el artefacto del nodo b del run2).
    editNodeArtifact(run2.runId, 'b', 'version editada', { reason: 'reescrito a mano' });

    const memory = listApprovalMemory(TENANT, 10);
    expect(memory).toHaveLength(3);
    expect(memory.map((m) => m.decision)).toEqual(['approved', 'rejected', 'edited']);
    expect(memory.map((m) => m.node_id)).toEqual(['a', 'a', 'b']);
    expect(memory.map((m) => m.reason)).toEqual(['correo ok', 'tono incorrecto', 'reescrito a mano']);
    expect(memory.every((m) => m.tenant_id === TENANT)).toBe(true);
    expect(memory.every((m) => typeof m.run_id === 'string' && m.run_id.length > 0)).toBe(true);
  });

  it('el writer recibe el few-shot de decisiones previas del tenant en ctx.approvalMemory', async () => {
    // Historial previo registrado directo (simula corridas anteriores).
    recordApprovalMemory({ tenantId: TENANT, runId: 'run-previo', nodeId: 'draft', decision: 'rejected', reason: 'muy largo' });
    recordApprovalMemory({ tenantId: TENANT, runId: 'run-previo', nodeId: 'draft', decision: 'approved', reason: 'conciso' });

    const graph: V2Graph = { nodes: [{ id: 'a', type: 'tool' }] };
    let captured: string[] | undefined;
    const toolExecutor: V2NodeExecutor = async (ctx) => {
      captured = ctx.approvalMemory;
      return { ok: true, value: 'v' };
    };
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
    expect(captured).toBeDefined();
    expect(captured).toContain('RECHAZADO (nodo draft: muy largo)');
    expect(captured).toContain('APROBADO (nodo draft: conciso)');
  });

  it('el few-shot trae como maximo las 5 decisiones mas recientes, en orden cronologico', async () => {
    for (let i = 1; i <= 7; i++) {
      recordApprovalMemory({ tenantId: TENANT, runId: `run-h${i}`, nodeId: `n${i}`, decision: 'approved', reason: `motivo ${i}` });
    }

    const graph: V2Graph = { nodes: [{ id: 'a', type: 'tool' }] };
    let captured: string[] | undefined;
    const toolExecutor: V2NodeExecutor = async (ctx) => {
      captured = ctx.approvalMemory;
      return { ok: true, value: 'v' };
    };
    await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(captured).toBeDefined();
    expect(captured).toHaveLength(5);
    // Las 5 mas recientes (motivos 3..7) en orden cronologico ascendente.
    expect(captured!.map((line) => line.match(/motivo (\d+)/)?.[1])).toEqual(['3', '4', '5', '6', '7']);
  });

  it('una entrada sin motivo se formatea sin dos puntos', () => {
    recordApprovalMemory({ tenantId: TENANT, runId: 'run-x', nodeId: 'n1', decision: 'edited' });
    const graph: V2Graph = { nodes: [{ id: 'a', type: 'tool' }] };
    let captured: string[] | undefined;
    const toolExecutor: V2NodeExecutor = async (ctx) => {
      captured = ctx.approvalMemory;
      return { ok: true, value: 'v' };
    };
    return startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    }).then((outcome) => {
      expect(outcome.status).toBe('completed');
      expect(captured).toEqual(['EDITADO (nodo n1)']);
    });
  });

  it('flag agentic_runtime OFF: ctx.approvalMemory queda undefined y no se lee historial', async () => {
    deleteFeatureOverride('agentic_runtime');
    recordApprovalMemory({ tenantId: TENANT, runId: 'run-previo', nodeId: 'draft', decision: 'approved', reason: 'conciso' });

    const graph: V2Graph = { nodes: [{ id: 'a', type: 'tool', approval: 'always' }] };
    let captured: string[] | undefined;
    const toolExecutor: V2NodeExecutor = async (ctx) => {
      captured = ctx.approvalMemory;
      return { ok: true, value: 'v' };
    };
    // Con flag OFF el gate 'always' no aplica: completa sin pausar.
    const outcome = await startAgentRunV2({
      tenantId: TENANT,
      graph,
      executors: { tool: toolExecutor },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
    expect(captured).toBeUndefined();
    expect(listWorkflowEvents(outcome.runId).some((e) => e.type === 'agentic.abstain')).toBe(false);
  });
});
