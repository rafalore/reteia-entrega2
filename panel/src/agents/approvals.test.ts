/**
 * approvals.test.ts - Tests unitarios de la bandeja de aprobaciones HITL
 * del runtime agentico v2 (CW-96).
 *
 * Cubre el listado "bandeja" (src/agents/approvals.ts): deteccion de gates
 * abiertos por corrida, exclusion de nodos ya aprobados/editados, flag de
 * rechazo, orden por antiguedad, preview del artefacto desde el blackboard
 * y aislamiento cross-tenant. Corre contra la base de datos de test; no
 * toca red ni LLMs.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db, createAgentRun, updateAgentRunStatus, appendWorkflowEvent, setBlackboardEntry } from '../db';
import { listPendingApprovals, countPendingApprovals } from './approvals';

const TENANT = 'tenant-approvals-test';
const OTHER = 'tenant-approvals-otro';

function cleanTables(): void {
  db.exec('DELETE FROM workflow_events');
  db.exec('DELETE FROM blackboard_entries');
  db.exec("DELETE FROM agent_runs WHERE tenant_id LIKE 'tenant-approvals-%'");
}

/**
 * Crea una corrida awaiting_human con un gate de aprobacion abierto para el
 * nodo dado (misma forma que emite el orchestrator v2).
 */
function runWithOpenGate(tenant: string, nodeId: string, opts: { rejected?: boolean } = {}): string {
  const run = createAgentRun(tenant, {});
  updateAgentRunStatus(run.id, 'awaiting_human');
  appendWorkflowEvent(run.id, tenant, 'agentic.node_started', {
    run_id: run.id,
    node_id: nodeId,
    attempt: 1,
    type: 'publish',
  });
  setBlackboardEntry(run.id, tenant, nodeId, { published: false, status: 'awaiting_approval' });
  appendWorkflowEvent(run.id, tenant, 'agentic.abstain', {
    run_id: run.id,
    node_id: nodeId,
    reason: 'approval_required',
  });
  if (opts.rejected) {
    appendWorkflowEvent(run.id, tenant, 'agentic.abstain', {
      run_id: run.id,
      node_id: nodeId,
      reason: 'approval_rejected',
      detail: 'no convence',
    });
  }
  return run.id;
}

describe('bandeja de aprobaciones (approvals.ts)', () => {
  beforeEach(cleanTables);

  it('sin corridas awaiting_human: bandeja vacia', () => {
    expect(listPendingApprovals(TENANT)).toEqual([]);
    expect(countPendingApprovals(TENANT)).toBe(0);
  });

  it('corrida con gate abierto: 1 item con artefacto, tipo de nodo y antiguedad', () => {
    const runId = runWithOpenGate(TENANT, 'publicar');
    const items = listPendingApprovals(TENANT);
    expect(items).toHaveLength(1);
    expect(items[0].runId).toBe(runId);
    expect(items[0].nodeId).toBe('publicar');
    expect(items[0].nodeType).toBe('publish');
    expect(items[0].rejected).toBe(false);
    expect(items[0].hasArtifact).toBe(true);
    expect(items[0].artifact).toEqual({ published: false, status: 'awaiting_approval' });
    expect(items[0].waitingSince).toBeTruthy();
  });

  it('nodo aprobado (node_completed posterior al gate): desaparece de la bandeja', () => {
    const runId = runWithOpenGate(TENANT, 'publicar');
    appendWorkflowEvent(runId, TENANT, 'agentic.node_completed', {
      run_id: runId,
      node_id: 'publicar',
      attempt: 1,
      approved_by: 'human',
    });
    expect(listPendingApprovals(TENANT)).toEqual([]);
  });

  it('nodo rechazado: sigue listado, marcado como rechazado (edicion recomendada)', () => {
    runWithOpenGate(TENANT, 'publicar', { rejected: true });
    const items = listPendingApprovals(TENANT);
    expect(items).toHaveLength(1);
    expect(items[0].rejected).toBe(true);
    expect(countPendingApprovals(TENANT)).toBe(1);
  });

  it('corrida completada: no lista nada aunque queden gates sin resolver', () => {
    const runId = runWithOpenGate(TENANT, 'publicar');
    updateAgentRunStatus(runId, 'completed');
    expect(listPendingApprovals(TENANT)).toEqual([]);
  });

  it('aislamiento cross-tenant: el gate de otro tenant no aparece', () => {
    runWithOpenGate(OTHER, 'publicar');
    expect(listPendingApprovals(TENANT)).toEqual([]);
    expect(listPendingApprovals(OTHER)).toHaveLength(1);
  });

  it('ordena por antiguedad del gate (el que mas espera primero)', () => {
    const runOld = createAgentRun(TENANT, {});
    updateAgentRunStatus(runOld.id, 'awaiting_human');
    appendWorkflowEvent(runOld.id, TENANT, 'agentic.abstain', {
      run_id: runOld.id,
      node_id: 'viejo',
      reason: 'approval_required',
    });
    db.prepare("UPDATE workflow_events SET created_at = '2026-09-01T00:00:00.000Z' WHERE run_id = ?").run(runOld.id);

    runWithOpenGate(TENANT, 'nuevo');
    const items = listPendingApprovals(TENANT);
    expect(items.map((i) => i.nodeId)).toEqual(['viejo', 'nuevo']);
  });

  it('corrida sin goal: item listado con goalTitle null', () => {
    const items = listPendingApprovals(TENANT);
    runWithOpenGate(TENANT, 'publicar');
    expect(listPendingApprovals(TENANT)[0].goalId).toBeNull();
    expect(listPendingApprovals(TENANT)[0].goalTitle).toBeNull();
    expect(items).toEqual([]);
  });
});
