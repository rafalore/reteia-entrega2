/**
 * agentic-gauntlet.test.ts - Gauntlet E2E del runtime agentico (CW-94, slice 1).
 *
 * Happy path completo "de punta a punta": goal con plan -> ejecucion en
 * paralelo -> barrera -> critic (evaluator-optimizer) -> publish gate HITL ->
 * aprobacion humana -> reanudacion -> goal done.
 *
 * Ley del gauntlet: se ejecutan las funciones reales (createAgentGoal,
 * updateAgentGoal, executeGoal, resolveNodeApproval, resumeAgentRun) con un
 * LLM fake inyectado por el seam de goal-runner/orchestrator-v2; el publish
 * es el stub determinístico que NUNCA publica efectos reales. Sin mocks de
 * modulos: la unica sustitucion es el LLM y el critic (inyectables por API).
 *
 * Cubre: paralelismo real (ambas copias corren antes de la barrera), orden
 * del pipeline via seqs de workflow_events, veredicto critic persistido en
 * agentic.reflect, gate humano del publish (abstain approval_required,
 * artefacto en blackboard, goal sigue active, sin fila en approval_memory),
 * y cierre HITL (approve con motivo -> resume -> run completed, goal done,
 * memoria episodica y node_completed con approved_by 'human').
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
import {
  db,
  setFeatureOverride,
  clearFeatureOverrides,
  getBlackboardEntry,
  listApprovalMemory,
  listWorkflowEvents,
} from '../db';
import {
  createAgentGoal,
  getAgentGoal,
  updateAgentGoal,
  type GoalPlan,
  type GoalLlmFn,
} from '../agents/goals';
import { executeGoal, resumeGoal } from '../agents/goal-runner';
import { resolveNodeApproval, type V2CriticExecutor } from '../agents/orchestrator-v2';
import { runPassK } from '../agents/agentic-metrics';

function tenant(): string {
  return `t-${randomUUID()}`;
}

/**
 * Activa el surface completo del rollout (CW-94 slice 5): runtime + los 4
 * triggers. El happy path solo necesita agentic_runtime, pero el gauntlet
 * corre con todo encendido como en produccion.
 */
function enableAgenticFlags(): void {
  setFeatureOverride('agentic_runtime', true);
  setFeatureOverride('agentic_trigger_webhook', true);
  setFeatureOverride('agentic_trigger_schedule', true);
  setFeatureOverride('agentic_trigger_inbox', true);
  setFeatureOverride('agentic_trigger_rss', true);
}

/**
 * Plan "campaña de lanzamiento": dos copys en paralelo, reporte barrera que
 * depende de ambos, critic del reporte y publish siempre humano.
 */
function campaignPlan(goalId: string): GoalPlan {
  return {
    goal_id: goalId,
    nodes: [
      { id: 'copy_a', type: 'generate_text', depends_on: [], inputs: { variante: 'A', tema: 'WiFi 7' } },
      { id: 'copy_b', type: 'generate_text', depends_on: [], inputs: { variante: 'B', tema: 'WiFi 7' } },
      { id: 'reporte', type: 'report', depends_on: ['copy_a', 'copy_b'] },
      {
        id: 'revision',
        type: 'critic',
        depends_on: ['reporte'],
        checklist: ['Las dos variantes comparan la misma oferta'],
      },
      { id: 'publicar', type: 'publish', depends_on: ['revision'] },
    ],
  };
}

function seqOf(events: ReturnType<typeof listWorkflowEvents>, type: string, nodeId: string): number {
  const hit = events.find((e) => e.type === type && JSON.parse(e.payload_json || '{}').node_id === nodeId);
  if (!hit) throw new Error(`evento ${type} del nodo ${nodeId} no encontrado`);
  return hit.seq;
}

afterEach(() => {
  clearFeatureOverrides();
});

/**
 * @summary Escenario completo del happy path como funcion booleana.
 * @description Misma cadena que el test detallado de abajo, en forma
 * reejecutable: cada corrida crea su propio goal/corrida (version nueva de
 * la definicion por ejecucion) y devuelve true solo si el pipeline cerro
 * entero. Es lo que corre runPassK para la metrica de estabilidad.
 */
async function runCampaignScenario(): Promise<boolean> {
  const t = tenant();
  const goal = createAgentGoal(t, { title: `Lanzamiento ${randomUUID()}`, objective: 'Campaña de lanzamiento' });
  updateAgentGoal(t, goal.id, { plan: campaignPlan(goal.id) });

  const result = await executeGoal(t, goal.id, {
    llm: async () => 'Artefacto de prueba.',
    critic: async () => ({ verdict: 'PASS' as const, reasons: ['ok'] }),
  });
  if (result.status !== 'started') return false;
  const run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(result.runId!) as { status: string };
  if (run.status !== 'awaiting_human') return false;
  if (getAgentGoal(t, goal.id)!.status !== 'active') return false;
  if (resolveNodeApproval(result.runId!, 'publicar', { approve: true, reason: 'ok' }) !== 'awaiting_human') return false;
  const outcome = await resumeGoal(t, goal.id, {
    llm: async () => 'Artefacto de prueba.',
    critic: async () => ({ verdict: 'PASS' as const, reasons: ['ok'] }),
  });
  if (outcome.status !== 'resumed') return false;
  const runAfter = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(result.runId!) as { status: string };
  return runAfter.status === 'completed' && getAgentGoal(t, goal.id)!.status === 'done';
}

describe('gauntlet agentico - estabilidad pass^k (CW-94, slice 3)', () => {
  it('el happy path completo da pass^4: 4 corridas seguidas sin fallas', async () => {
    enableAgenticFlags();
    const passK = await runPassK(4, runCampaignScenario);
    expect(passK.passK).toBe(true);
    expect(passK.passed).toBe(4);
    expect(passK.errors).toEqual([]);
  });
});

describe('gauntlet agentico - happy path campaña (CW-94, slice 1)', () => {
  it('goal -> paralelo -> barrera -> critic -> gate HITL -> aprobacion -> goal done', async () => {
    enableAgenticFlags();
    const t = tenant();

    // 1. Goal con plan (el wizard lo valida; aca se persiste directo).
    const goal = createAgentGoal(t, { title: 'Lanzamiento WiFi 7', objective: 'Campaña de lanzamiento' });
    updateAgentGoal(t, goal.id, { plan: campaignPlan(goal.id) });

    // 2. LLM fake inyectado: registra orden de nodos (prompt "Paso: <id>").
    const llmCalls: string[] = [];
    const llm: GoalLlmFn = async (prompt) => {
      llmCalls.push(prompt.split('\n')[0].replace('Paso: ', ''));
      return `Artefacto generado para ${prompt.split('\n')[0].replace('Paso: ', '')}.`;
    };
    const criticCalls: string[][] = [];
    const critic: V2CriticExecutor = async (ctx) => {
      criticCalls.push(ctx.checklist);
      return { verdict: 'PASS', reasons: ['checklist ok'] };
    };

    // 3. Ejecucion real: debe frenar en el publish gate (humano).
    const result = await executeGoal(t, goal.id, { llm, critic });
    expect(result.status).toBe('started');
    const runId = result.runId!;

    let run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(runId) as { status: string };
    expect(run.status).toBe('awaiting_human');
    expect(getAgentGoal(t, goal.id)!.status).toBe('active');

    // 4. Paralelismo y barrera: ambas copias completan antes del reporte,
    //    y se intercalan (ninguna espera a la otra).
    const events = listWorkflowEvents(runId);
    const aDone = seqOf(events, 'agentic.node_completed', 'copy_a');
    const bDone = seqOf(events, 'agentic.node_completed', 'copy_b');
    const aStart = seqOf(events, 'agentic.node_started', 'copy_a');
    const bStart = seqOf(events, 'agentic.node_started', 'copy_b');
    const reportStart = seqOf(events, 'agentic.node_started', 'reporte');
    expect(aDone).toBeLessThan(reportStart);
    expect(bDone).toBeLessThan(reportStart);
    expect(aStart).toBeLessThan(bDone);
    expect(bStart).toBeLessThan(aDone);

    // 5. Critic: una sola evaluacion PASS contra el checklist del plan, y el
    //    orden de llamadas al LLM respeta el pipeline (copys -> reporte ->
    //    revision; el publish es tool, no llm).
    expect(criticCalls).toEqual([['Las dos variantes comparan la misma oferta']]);
    expect(llmCalls.slice(0, 2).sort()).toEqual(['copy_a', 'copy_b']);
    expect(llmCalls[2]).toBe('reporte');
    expect(llmCalls[3]).toBe('revision');
    const reflects = events.filter((e) => e.type === 'agentic.reflect');
    expect(reflects).toHaveLength(1);
    expect(JSON.parse(reflects[0].payload_json || '{}').verdict).toBe('PASS');

    // 6. Gate HITL del publish: abstain approval_required, artefacto stub en
    //    blackboard y NINGUNA decision humana registrada todavia.
    const gate = events.find(
      (e) => e.type === 'agentic.abstain' && JSON.parse(e.payload_json || '{}').reason === 'approval_required'
    );
    expect(gate).toBeDefined();
    expect(JSON.parse(gate!.payload_json || '{}').node_id).toBe('publicar');
    const publishStub = getBlackboardEntry(runId, 'publicar');
    expect(publishStub).toBeDefined();
    expect(JSON.parse(publishStub!.value_json)).toEqual({
      published: false,
      status: 'awaiting_approval',
      channels: [],
    });
    expect(events.some((e) => e.type === 'agentic.node_completed' && JSON.parse(e.payload_json || '{}').node_id === 'publicar')).toBe(false);
    expect(listApprovalMemory(t)).toHaveLength(0);

    // 7. El humano aprueba con motivo (ficha del goal / API de aprobacion).
    const statusAfterApprove = resolveNodeApproval(runId, 'publicar', { approve: true, reason: 'Copy validado por Mariana' });
    expect(statusAfterApprove).toBe('awaiting_human');

    // 8. Resume: el replay salta el nodo aprobado y cierra corrida + goal.
    const outcome = await resumeGoal(t, goal.id, { llm, critic });
    expect(outcome.status).toBe('resumed');
    expect(outcome.runId).toBe(runId);

    run = db.prepare(`SELECT status FROM agent_runs WHERE id = ?`).get(runId) as { status: string };
    expect(run.status).toBe('completed');
    expect(getAgentGoal(t, goal.id)!.status).toBe('done');

    // 9. Memoria episodica + huella del cierre humano en el evento.
    const memory = listApprovalMemory(t);
    expect(memory).toHaveLength(1);
    expect(memory[0].decision).toBe('approved');
    expect(memory[0].node_id).toBe('publicar');
    expect(memory[0].reason).toBe('Copy validado por Mariana');
    const finalEvents = listWorkflowEvents(runId);
    const publishDone = finalEvents.find(
      (e) => e.type === 'agentic.node_completed' && JSON.parse(e.payload_json || '{}').node_id === 'publicar'
    );
    expect(publishDone).toBeDefined();
    expect(JSON.parse(publishDone!.payload_json || '{}').approved_by).toBe('human');
    expect(JSON.parse(publishDone!.payload_json || '{}').approval_reason).toBe('Copy validado por Mariana');
  });
});
