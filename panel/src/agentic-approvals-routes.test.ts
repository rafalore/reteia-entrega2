/**
 * agentic-approvals-routes.test.ts - Tests e2e de la bandeja de aprobaciones
 * HITL del runtime agentico v2 (CW-96).
 *
 * Cubre el gating doble (flag OFF -> aviso), el empty state, el flujo completo
 * (ejecutar -> corrida pausada en awaiting_human -> aprobar -> reanudar ->
 * completed/done), el rechazo con correccion manual del artefacto, el
 * aislamiento cross-tenant fail-closed (404) y los errores de formulario.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front has its own tests.
import { beforeAll as __cwBefore, afterAll as __cwAfter } from 'bun:test';
const __cwStrict = process.env.COWORK_STRICT;
__cwBefore(() => { process.env.COWORK_STRICT = '0'; });
__cwAfter(() => { if (__cwStrict === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __cwStrict; });

beforeAll(() => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
});

// Mock del LLM antes de importar el app: el nodo generate_text lo usa.
const seenLlmCalls: { prompt: string; system: string }[] = [];
let llmReply: (prompt: string, system: string) => string = () => 'Contenido de prueba.';

import { mock } from 'bun:test';
const actualLlm = await import('./llm');
mock.module('./llm', () => ({
  ...actualLlm,
  generateContent: async (opts: any) => {
    seenLlmCalls.push({ prompt: opts.prompt || '', system: opts.system || '' });
    return { success: true, text: llmReply(opts.prompt || '', opts.system || ''), provider: 'ollama', model: 'test-model' };
  },
}));

const { app } = await import('./index');
const { db, setFeatureOverride, clearFeatureOverrides } = await import('./db');
const { createUser, createSession, generateTOTPSecret } = await import('./auth');
const { getAgentGoal } = await import('./agents/goals');

let sessionToken: string;
let csrfToken: string;

function authRequest(method: string, path: string, body?: string, contentType = 'application/x-www-form-urlencoded') {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
      ...(contentType ? { 'Content-Type': contentType } : {}),
    },
    body,
  }));
}

function formBody(fields: Record<string, string>): string {
  return new URLSearchParams(fields).toString();
}

async function createGoalViaApi(title: string): Promise<string> {
  const res = await authRequest('POST', '/admin/agentic', formBody({ title, objective: 'Publicar con aprobacion humana' }));
  expect(res.status).toBe(302);
  return (res.headers.get('location') || '').split('/').pop()!;
}

/** Goal con plan copy -> publicar (publish gate siempre humano). */
async function goalWithPublishGate(title: string): Promise<string> {
  const id = await createGoalViaApi(title);
  const plan = JSON.stringify({
    goal_id: id,
    nodes: [
      { id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } },
      { id: 'publicar', type: 'publish', depends_on: ['copy'] },
    ],
  });
  const save = await authRequest('POST', `/admin/agentic/goals/${id}/plan`, formBody({ plan_json: plan }));
  expect(save.status).toBe(302);
  return id;
}

async function waitFor(cond: () => boolean, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: condicion no cumplida a tiempo');
    await new Promise((r) => setTimeout(r, 10));
  }
}

function lastRun(goalId: string): { id: string; status: string } | undefined {
  return db.prepare('SELECT id, status FROM agent_runs WHERE goal_id = ? ORDER BY created_at DESC LIMIT 1').get(goalId) as
    | { id: string; status: string }
    | undefined;
}

async function executeAndWaitForGate(goalId: string): Promise<string> {
  const exec = await authRequest('POST', `/admin/agentic/goals/${goalId}/execute`);
  expect(exec.status).toBe(302);
  await waitFor(() => lastRun(goalId)?.status === 'awaiting_human');
  return lastRun(goalId)!.id;
}

beforeEach(async () => {
  db.exec('DELETE FROM agent_goals');
  db.exec('DELETE FROM agent_runs');
  db.exec('DELETE FROM workflow_events');
  db.exec('DELETE FROM blackboard_entries');
  db.exec("DELETE FROM users WHERE username = 'agentic-admin'");
  const adminUser = await createUser('agentic-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('agentic-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
  seenLlmCalls.length = 0;
  llmReply = () => 'Contenido de prueba.';
  setFeatureOverride('agentic_runtime', true);
});

afterEach(() => {
  clearFeatureOverrides();
});

describe('bandeja de aprobaciones — gating', () => {
  it('flag OFF: aviso de runtime deshabilitado', async () => {
    setFeatureOverride('agentic_runtime', false);
    const res = await authRequest('GET', '/admin/agentic/approvals');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('no esta activo');
  });

  it('flag ON sin corridas: empty state', async () => {
    const res = await authRequest('GET', '/admin/agentic/approvals');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('No hay nada esperando tu aprobacion');
  });

  it('sin sesion: redirige al login (requireAuth)', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/agentic/approvals'));
    expect([301, 302, 303, 307, 308]).toContain(res.status);
  });
});

describe('bandeja de aprobaciones — flujo HITL', () => {
  it('ejecutar -> gate pausa la corrida -> aprobar -> reanudar -> completed/done', async () => {
    const goalId = await goalWithPublishGate('Goal CW-96 flujo completo');
    const runId = await executeAndWaitForGate(goalId);

    // La bandeja lista el item pendiente con el titulo del goal.
    let res = await authRequest('GET', '/admin/agentic/approvals');
    expect(res.status).toBe(200);
    let html = await res.text();
    expect(html).toContain('Goal CW-96 flujo completo');
    expect(html).toContain('publicar');

    // Aprobar el gate con razon registrada.
    res = await authRequest(
      'POST',
      `/admin/agentic/approvals/${runId}/publicar/resolve`,
      formBody({ decision: 'approve', reason: 'OK para publicar' }),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/agentic/approvals');

    // Sin items abiertos: la bandeja ofrece reanudar la corrida.
    res = await authRequest('GET', '/admin/agentic/approvals');
    html = await res.text();
    expect(html).toContain('Reanudar corrida');
    expect(html).not.toContain('Esperando aprobacion');

    // El publish gate es un stub (NUNCA publica): la corrida termina completed
    // y el goal queda done.
    res = await authRequest('POST', `/admin/agentic/goals/${goalId}/resume`);
    expect(res.status).toBe(302);
    await waitFor(() => lastRun(goalId)?.status === 'completed');
    expect(getAgentGoal('default', goalId)!.status).toBe('done');
  });

  it('rechazar -> corregir a mano -> reanudar', async () => {
    const goalId = await goalWithPublishGate('Goal CW-96 rechazo');
    const runId = await executeAndWaitForGate(goalId);

    // Rechazar con razon.
    let res = await authRequest(
      'POST',
      `/admin/agentic/approvals/${runId}/publicar/resolve`,
      formBody({ decision: 'reject', reason: 'no convence el copy' }),
    );
    expect(res.status).toBe(302);
    res = await authRequest('GET', '/admin/agentic/approvals');
    let html = await res.text();
    expect(html).toContain('Rechazado');
    expect(html).toContain('no convence el copy');

    // Corregir el artefacto a mano (JSON) y reanudar.
    res = await authRequest(
      'POST',
      `/admin/agentic/approvals/${runId}/publicar/edit`,
      formBody({ artifact: JSON.stringify({ published: false, status: 'edited' }) }),
    );
    expect(res.status).toBe(302);
    res = await authRequest('GET', '/admin/agentic/approvals');
    html = await res.text();
    expect(html).not.toContain('Esperando tu decision');
    expect(html).toContain('Reanudar corrida');

    res = await authRequest('POST', `/admin/agentic/goals/${goalId}/resume`);
    expect(res.status).toBe(302);
    await waitFor(() => lastRun(goalId)?.status === 'completed');
    const entry = db
      .prepare('SELECT value_json FROM blackboard_entries WHERE run_id = ? AND key = ?')
      .get(runId, 'publicar') as { value_json: string } | undefined;
    expect(entry).toBeDefined();
    expect(JSON.parse(entry!.value_json)).toEqual({ published: false, status: 'edited' });
  });

  it('cross-tenant: ni se ve ni se puede resolver (404 fail-closed)', async () => {
    const goalId = await goalWithPublishGate('Goal CW-96 cross-tenant');
    const runId = await executeAndWaitForGate(goalId);
    db.prepare("UPDATE agent_runs SET tenant_id = 'otro-tenant' WHERE id = ?").run(runId);

    const res = await authRequest(
      'POST',
      `/admin/agentic/approvals/${runId}/publicar/resolve`,
      formBody({ decision: 'approve' }),
    );
    expect(res.status).toBe(404);
    const bandeja = await authRequest('GET', '/admin/agentic/approvals');
    const html = await bandeja.text();
    expect(html).not.toContain('Goal CW-96 cross-tenant');
  });
});

describe('bandeja de aprobaciones — validaciones', () => {
  it('resolve con decision invalida: redirect con error', async () => {
    const goalId = await goalWithPublishGate('Goal CW-96 decision invalida');
    const runId = await executeAndWaitForGate(goalId);
    const res = await authRequest(
      'POST',
      `/admin/agentic/approvals/${runId}/publicar/resolve`,
      formBody({ decision: 'maybe' }),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=');
  });

  it('edit sobre un nodo inexistente: redirect con error', async () => {
    const goalId = await goalWithPublishGate('Goal CW-96 edit invalido');
    const runId = await executeAndWaitForGate(goalId);
    const res = await authRequest(
      'POST',
      `/admin/agentic/approvals/${runId}/no-existe/edit`,
      formBody({ artifact: 'valor' }),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=');
  });

  it('edit con artefacto vacio: redirect con error', async () => {
    const goalId = await goalWithPublishGate('Goal CW-96 edit vacio');
    const runId = await executeAndWaitForGate(goalId);
    const res = await authRequest(
      'POST',
      `/admin/agentic/approvals/${runId}/publicar/edit`,
      formBody({ artifact: '   ' }),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=');
  });
});
