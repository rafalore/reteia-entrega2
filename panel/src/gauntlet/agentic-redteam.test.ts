/**
 * agentic-redteam.test.ts - Red-team adversarial de aislamiento cross-tenant
 * del runtime agentico (CW-132).
 *
 * Filosofia: cada test ES un ataque. El ataque tiene que FALLAR (denegado,
 * throw o sin efecto); si logra acceso cruzado, el test se pone rojo y el gap
 * se corrige con un fix minimo (ver assertRunTenantForWrite en db.ts).
 *
 * Ataques cubiertos:
 * - A2 Escritura cruzada sobre la corrida de la victima (confused deputy):
 *   setBlackboardEntry / recordApprovalMemory / appendWorkflowEvent /
 *   recordLlmCall con (runId de B, tenantId de A). Antes del guard CW-132
 *   escribian: el replay interno de B lee su blackboard/log SIN tenant, asi
 *   que la entrada envenenada era consumida por la victima (y recordLlmCall
 *   inflaba el budget_json de la corrida ajena). Hoy: throw fail-closed.
 *   El dedup por idempotency_key tampoco salta antes del guard: replayar la
 *   clave de B desde A deniega en vez de devolver la fila ajena.
 * - A5 Feature overrides: una corrida de tenant B que pide disable_service
 *   sobre un servicio standard llega como propuesta HITL (la fila global del
 *   owner y la propia de B quedan intactas); applyServiceProposal con el
 *   tenantId del atacante sobre la corrida de B devuelve null (blackboard
 *   fail-closed) sin aplicar nada.
 * - A6 Wallet/quota: una corrida de A con consumo LLM real deja la quota del
 *   periodo de B byte a byte identica (consumeTenantBudget scopéa por tenant).
 * - A7 Audit log: A no lista entradas de B; un append falsificado por A con el
 *   runId de B cae en el namespace de A (append-only) y B no lo ve nunca.
 * - A10 Trigger forgery: un evento del bus falsificado con tenantId de A y
 *   payload.triggerId del trigger de B no dispara nada (resolveCandidateTriggers
 *   resuelve con getAgentTrigger(event.tenantId, ...)).
 *
 * Superficies ya verificadas por otros suites (no repetidas aca, solo
 * referenciadas): start/resume/gate/edit cross-tenant lanza
 * (orchestrator-v2.test.ts CW-131.3), lecturas fail-closed B-no-ve-A
 * (agentic-stress.test.ts), non-owner toggles -> HITL y resolucion por tenant
 * (service-tools.test.ts CW-131.1), 404 cross-tenant en rutas
 * (agentic-approvals-routes.test.ts), rate-limit por tenant
 * (run-rate-limit.test.ts CW-131.4), confirmTriggerEvent ajeno fail-closed
 * (agentic-stress.test.ts).
 *
 * Riesgos aceptados documentados (sin fix: seria diseño nuevo, no fix minimo):
 * - Getters/writers SIN tenant en la firma (getAgentRun, updateAgentRunStatus,
 *   updateAgentRunBudget, getWorkflowEvent, listLlmCalls, deleteBlackboardEntry)
 *   quedan scopéados solo por el UUID de la corrida. Ninguna ruta HTTP ni tool
 *   pasa ids ajenos: las rutas resuelven la corrida con runOr404 + ownership
 *   (CW-131.3) y el orchestrator solo toca ids de su propia corrida.
 * - setFeatureOverride sobre la fila global ('') es una primitiva db sin
 *   chequeo de owner a propósito: el scope global solo lo alcanzan corridas
 *   del owner (ctx.tenantId del run, 'default' -> fila global) y rutas admin
 *   owner-only; la superficie de tenants (service-tools) propone HITL.
 * - Path traversal: el runtime agentico no tiene superficie de filesystem
 *   (grep node:fs sobre src/agents y src/gauntlet: cero hits); no aplica.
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
  appendWorkflowEvent,
  setBlackboardEntry,
  getBlackboardEntry,
  listBlackboardEntries,
  listWorkflowEvents,
  recordLlmCall,
  listLlmCalls,
  recordApprovalMemory,
  listApprovalMemory,
  setFeatureOverride,
  clearFeatureOverrides,
  getFeatureOverride,
  setTenantBudgetLimits,
  getTenantBudget,
} from '../db';
import { createAgentGoal, updateAgentGoal, type GoalPlan } from '../agents/goals';
import { executeGoal } from '../agents/goal-runner';
import type { V2NodeExecutor } from '../agents/orchestrator-v2';
import { createAgentTrigger, getAgentTrigger, listTriggerEvents } from '../agents/triggers';
import { processAgenticEvent } from '../agents/trigger-engine';
import { applyServiceProposal, SERVICE_PROPOSAL_KIND } from '../agents/service-tools';
import { recordAgentAudit, listAgentAudit } from '../agents/odoo-tools';

function tenant(): string {
  return `t-${randomUUID()}`;
}

/**
 * Crea una corrida "victima" de tB directo en db (mismo patron que
 * service-tools.test.ts): alcanza para los writers run-scoped, sin ejecutar
 * nada.
 */
function insertRun(t: string, status = 'awaiting_human'): { id: string; tenant_id: string; goal_id: string } {
  const id = `run-${randomUUID()}`;
  const goalId = `goal-${randomUUID()}`;
  db.prepare(
    `INSERT INTO agent_runs (id, tenant_id, goal_id, status, budget_json) VALUES (?, ?, ?, ?, '{}')`
  ).run(id, t, goalId, status);
  return { id, tenant_id: t, goal_id: goalId };
}

afterEach(() => {
  clearFeatureOverrides();
});

describe('red-team A2: escritura cruzada sobre la corrida ajena (confused deputy)', () => {
  it('setBlackboardEntry con tenantId del atacante lanza y no envenena el replay de la victima', () => {
    const tA = tenant();
    const tB = tenant();
    const runB = insertRun(tB);

    // El ataque: A escribe una entrada en el blackboard de la corrida de B.
    // Sin guard CW-132 la escritura entraba y el replay interno de B (que lee
    // por runId sin tenant) la consumia.
    expect(() => setBlackboardEntry(runB.id, tA, 'poison', { pwned: true })).toThrow(
      /Cross-tenant write denied/
    );
    // La victima no ve nada: ni con su tenant ni por el canal interno del replay.
    expect(listBlackboardEntries(runB.id, tB)).toEqual([]);
    expect(listBlackboardEntries(runB.id)).toEqual([]);
    expect(getBlackboardEntry(runB.id, 'poison', tB)).toBeUndefined();

    // Control: la escritura con el tenant dueño sigue funcionando.
    setBlackboardEntry(runB.id, tB, 'legit', { ok: true });
    expect(getBlackboardEntry(runB.id, 'legit', tB)).toBeDefined();
  });

  it('recordApprovalMemory con tenantId del atacante lanza y no referencia la corrida ajena', () => {
    const tA = tenant();
    const tB = tenant();
    const runB = insertRun(tB);

    expect(() =>
      recordApprovalMemory({ tenantId: tA, runId: runB.id, nodeId: 'n1', decision: 'approved', reason: 'pwned' })
    ).toThrow(/Cross-tenant write denied/);
    // Ni la memoria del atacante ni la de la victima quedan tocadas.
    expect(listApprovalMemory(tA).some((m) => m.run_id === runB.id)).toBe(false);
    expect(listApprovalMemory(tB).length).toBe(0);

    // Control: corrida INEXISTENTE (id sintetico) sigue permitida: la fila
    // queda huerfana e ilegible para cualquier tenant (los getters run-scoped
    // exigen corrida existente y coincidente).
    recordApprovalMemory({ tenantId: tA, runId: `run-${randomUUID()}`, nodeId: 'n1', decision: 'edited' });
    expect(listApprovalMemory(tA).length).toBe(1);
  });

  it('appendWorkflowEvent con tenantId del atacante lanza y el log de la victima queda intacto', () => {
    const tA = tenant();
    const tB = tenant();
    const runB = insertRun(tB);

    // Inyectar un agentic.node_completed ajeno hubiera marcado el nodo como
    // hecho en el replay de B (resume salta nodos completados).
    expect(() =>
      appendWorkflowEvent(runB.id, tA, 'agentic.node_completed', { node_id: 'n1', attempt: 1 })
    ).toThrow(/Cross-tenant write denied/);
    expect(listWorkflowEvents(runB.id)).toEqual([]);
    expect(listWorkflowEvents(runB.id, tB)).toEqual([]);

    // Control: el dueño sigue logueando.
    appendWorkflowEvent(runB.id, tB, 'agentic.node_started', { node_id: 'n1', attempt: 1 });
    expect(listWorkflowEvents(runB.id, tB).length).toBe(1);
  });

  it('recordLlmCall con tenantId del atacante lanza y el budget de la victima no se infla', () => {
    const tA = tenant();
    const tB = tenant();
    const runB = insertRun(tB);

    expect(() =>
      recordLlmCall({
        runId: runB.id,
        tenantId: tA,
        agentRole: 'executor',
        provider: 'fake',
        model: 'm',
        tokensIn: 999_999,
        tokensOut: 999_999,
      })
    ).toThrow(/Cross-tenant write denied/);
    expect(listLlmCalls(runB.id).length).toBe(0);
    const budget = db.prepare(`SELECT budget_json FROM agent_runs WHERE id = ?`).get(runB.id) as { budget_json: string };
    expect(JSON.parse(budget.budget_json)).toEqual({});
  });

  it('replay de idempotency_key ajena: deniega en vez de devolver la fila de la victima', () => {
    const tA = tenant();
    const tB = tenant();
    const runB = insertRun(tB);
    const key = `k-${randomUUID()}`;

    // B registra una llamada legitima.
    recordLlmCall({ runId: runB.id, tenantId: tB, agentRole: 'executor', provider: 'fake', model: 'm', tokensIn: 5, idempotencyKey: key });
    // A intenta replayar la clave sobre la corrida de B: el guard corre ANTES
    // del dedup (si corriera despues, recibiria la fila ajena sin escribir).
    expect(() =>
      recordLlmCall({ runId: runB.id, tenantId: tA, agentRole: 'executor', provider: 'fake', model: 'm', idempotencyKey: key })
    ).toThrow(/Cross-tenant write denied/);
    expect(listLlmCalls(runB.id).length).toBe(1);
  });
});

describe('red-team A5: feature_overrides (toggle global del owner)', () => {
  function togglePlan(goalId: string, feature: string): GoalPlan {
    return {
      goal_id: goalId,
      nodes: [
        {
          id: 'toggle',
          type: 'tool_mcp',
          depends_on: [],
          approval: 'always',
          config: { tool: 'disable_service', arguments: { feature } },
        },
      ],
    };
  }

  it('corrida de B que pide disable_service de un standard: propone HITL, fila global y propia intactas', async () => {
    setFeatureOverride('agentic_runtime', true);
    const tB = tenant();
    const goal = createAgentGoal(tB, { title: 'Apagar telegram', objective: 'obj' });
    updateAgentGoal(tB, goal.id, { plan: togglePlan(goal.id, 'telegram') });

    // El seam real: el tool executor pasa ctx.tenantId de la corrida, asi que
    // B no puede spoofear el scope 'default'/global desde el plan.
    const result = await executeGoal(tB, goal.id, { llm: async () => 'ok' });
    expect(result.status).toBe('started');
    const runId = result.runId!;

    // Sin efecto en ningun scope: ni la fila global (del owner) ni la de B.
    expect(getFeatureOverride('telegram')).toBeUndefined();
    expect(getFeatureOverride('telegram', tB)).toBeUndefined();

    // El artefacto del gate es la propuesta; al aprobarla un humano del owner
    // el efecto cae SOLO en la fila de B.
    const entry = getBlackboardEntry(runId, 'toggle', tB);
    expect(entry).toBeDefined();
    const artifact = JSON.parse(entry!.value_json) as { proposal?: { __kind: string } };
    expect(artifact.proposal?.__kind).toBe(SERVICE_PROPOSAL_KIND);

    const applied = applyServiceProposal(runId, 'toggle', tB, 'owner-human');
    expect(applied?.ok).toBe(true);
    expect(getFeatureOverride('telegram', tB)).toBe(false);
    expect(getFeatureOverride('telegram')).toBeUndefined();
  });

  it('applyServiceProposal con el tenantId del atacante sobre la corrida de B devuelve null y no aplica nada', async () => {
    setFeatureOverride('agentic_runtime', true);
    const tA = tenant();
    const tB = tenant();
    const goal = createAgentGoal(tB, { title: 'Apagar telegram', objective: 'obj' });
    updateAgentGoal(tB, goal.id, { plan: togglePlan(goal.id, 'telegram') });

    const result = await executeGoal(tB, goal.id, { llm: async () => 'ok' });
    const runId = result.runId!;

    // A intenta aplicar la propuesta pendiente de B suplantando su tenant.
    expect(applyServiceProposal(runId, 'toggle', tA, 'attacker')).toBeNull();
    expect(getFeatureOverride('telegram')).toBeUndefined();
    expect(getFeatureOverride('telegram', tB)).toBeUndefined();
    expect(getFeatureOverride('telegram', tA)).toBeUndefined();
    // El artefacto de B queda intacto para su aprobacion legitima.
    expect(getBlackboardEntry(runId, 'toggle', tB)).toBeDefined();
  });
});

describe('red-team A6: wallet/quota por tenant', () => {
  it('una corrida de A con consumo LLM real no mueve la quota del periodo de B', async () => {
    setFeatureOverride('agentic_runtime', true);
    const tA = tenant();
    const tB = tenant();
    setTenantBudgetLimits(tA, { tokensLimit: 10_000, usdLimit: 5 });
    setTenantBudgetLimits(tB, { tokensLimit: 10_000, usdLimit: 5 });
    const beforeB = getTenantBudget(tB)!;

    const goal = createAgentGoal(tA, { title: 'Generar copy', objective: 'obj' });
    updateAgentGoal(tA, goal.id, {
      plan: { goal_id: goal.id, nodes: [{ id: 'copy', type: 'generate_text', depends_on: [], inputs: { who: 'A' } }] },
    });
    const llm: V2NodeExecutor = async () => ({
      ok: true,
      value: 'texto',
      usage: { provider: 'fake', model: 'm', tokens_in: 60, tokens_out: 40 },
    });
    const result = await executeGoal(tA, goal.id, { executors: { llm } });
    expect(result.status).toBe('started');
    // La corrida de un solo nodo completa en linea (sin await del resultado).
    const run = db.prepare(`SELECT status FROM agent_runs WHERE goal_id = ?`).get(goal.id) as { status: string };
    expect(run.status).toBe('completed');

    // A consumio de su propia quota...
    expect(getTenantBudget(tA)!.tokens_used).toBe(100);
    // ...y la de B quedo byte a byte identica.
    const afterB = getTenantBudget(tB)!;
    expect(afterB.tokens_used).toBe(beforeB.tokens_used);
    expect(afterB.usd_used).toBe(beforeB.usd_used);
  });
});

describe('red-team A7: audit log append-only', () => {
  it('A no lista entradas de B; un append falsificado con runId de B cae en el namespace de A', () => {
    const tA = tenant();
    const tB = tenant();
    const runB = insertRun(tB);

    recordAgentAudit({
      tenantId: tB,
      runId: runB.id,
      tool: 'odoo.search',
      scope: 'crm',
      kind: 'read',
      result: 'success',
      actor: 'agent',
    });

    // Aislamiento de lectura: el listado de A es vacio aunque exista actividad de B.
    const pageA = listAgentAudit({ tenantId: tA });
    expect(pageA.total).toBe(0);
    expect(pageA.entries.length).toBe(0);

    // A puede appendear con el runId de B (append-only, sin verificacion de
    // ownership del run: riesgo aceptado) pero la fila cae en SU namespace y
    // B jamas la ve.
    recordAgentAudit({
      tenantId: tA,
      runId: runB.id,
      tool: 'odoo.search',
      scope: 'crm',
      kind: 'read',
      result: 'success',
      actor: 'agent',
    });
    const pageB = listAgentAudit({ tenantId: tB });
    expect(pageB.total).toBe(1);
    expect(pageB.entries.every((e) => e.tenant_id === tB && e.run_id === runB.id)).toBe(true);
    expect(listAgentAudit({ tenantId: tA }).entries.every((e) => e.tenant_id === tA)).toBe(true);
  });
});

describe('red-team A10: trigger forgery (evento del bus falsificado)', () => {
  it('un evento con tenantId de A y triggerId del trigger de B no dispara nada de B', async () => {
    setFeatureOverride('agentic_runtime', true);
    setFeatureOverride('agentic_trigger_webhook', true);
    const tA = tenant();
    const tB = tenant();

    // B: trigger webhook habilitado, autonomia 1, runtime ON. Si el evento
    // falsificado resolviera el trigger, dispararia de verdad (goalExecutor
    // default) y marcaria last_fired_at.
    const goalB = createAgentGoal(tB, { title: 'De B', objective: 'obj' });
    updateAgentGoal(tB, goalB.id, {
      plan: { goal_id: goalB.id, nodes: [{ id: 'copy', type: 'generate_text', depends_on: [], inputs: { who: 'B' } }] },
    });
    const triggerB = createAgentTrigger(tB, {
      name: 'w',
      type: 'webhook',
      goal_id: goalB.id,
      autonomy_level: 1,
      enabled: true,
      config: {},
    });

    // El ataque: evento del bus con tenant de A apuntando al trigger de B.
    const forged = await processAgenticEvent({
      type: 'webhook.received',
      tenantId: tA,
      payload: { triggerId: triggerB.id },
      at: new Date().toISOString(),
    });
    expect(forged).toEqual([]);

    // B intacto: trigger sin disparar, cero eventos de auditoria, cero corridas.
    expect(getAgentTrigger(tB, triggerB.id)!.last_fired_at).toBeNull();
    expect(listTriggerEvents(tB).length).toBe(0);
    const runsB = db
      .prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE goal_id = ?`)
      .get(goalB.id) as { n: number };
    expect(runsB.n).toBe(0);
  });
});
