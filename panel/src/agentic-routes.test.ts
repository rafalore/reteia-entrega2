/**
 * agentic-routes.test.ts - Tests e2e de las rutas del wizard de goals del
 * runtime agentico v2 (CW-92, slice 3).
 *
 * Cubre el gating doble (flag opt-in estricto OFF -> pagina informativa con
 * CTA a /admin/modules), CRUD del wizard, dialogo con el supervisor (mock de
 * LLM), generacion de plan con IA (mock de LLM), edicion manual validada con
 * Zod (nunca se guarda un plan invalido) y ejecucion contra el orchestrator
 * v2 (slice 4: corrida en background con goal_id, goal a done, versionado de
 * la definicion, error sin plan, 404 cross-tenant). Los goals se scopean por
 * tenant.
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

// Mock del LLM antes de importar el app: el supervisor y el planner lo usan.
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

let adminUser: any;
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

function formBody(fields: Record<string, string | string[]>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) for (const v of value) params.append(key, v);
    else params.set(key, value);
  }
  return params.toString();
}

async function createGoalViaApi(fields: Record<string, string | string[]>): Promise<Response> {
  return authRequest('POST', '/admin/agentic', formBody({
    title: 'Goal e2e',
    objective: 'Generar 2 posts',
    preset: 'equilibrado',
    ...fields,
  }));
}

beforeEach(async () => {
  db.exec("DELETE FROM agent_goals");
  db.exec("DELETE FROM users WHERE username = 'agentic-admin'");
  adminUser = await createUser('agentic-admin', 'TestPass123!', 'admin');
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

describe('rutas /admin/agentic — gating', () => {
  it('flag OFF: pagina informativa con CTA a /admin/modules', async () => {
    setFeatureOverride('agentic_runtime', false);
    const res = await authRequest('GET', '/admin/agentic');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('no esta activo');
    expect(html).toContain('/admin/modules');
  });

  it('flag ON: lista accesible', async () => {
    const res = await authRequest('GET', '/admin/agentic');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Goals autonomos');
    expect(html).toContain('Crear mi primer goal');
  });

  it('sin sesion: redirige al login (requireAuth)', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/agentic'));
    expect([301, 302, 303, 307, 308]).toContain(res.status);
  });
});

describe('rutas /admin/agentic — wizard', () => {
  it('crea el goal por formulario y redirige al detalle', async () => {
    const res = await createGoalViaApi({
      'channels[]': ['instagram', 'linkedin'],
      quantity: '4',
      deadline: '2026-10-01',
      tone: 'profesional',
    });
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toMatch(/^\/admin\/agentic\/goals\//);
    const id = location.split('/').pop()!;
    const goal = getAgentGoal('default', id)!;
    expect(goal.title).toBe('Goal e2e');
    expect(goal.status).toBe('draft');
    expect(goal.channels).toEqual(['instagram', 'linkedin']);
    expect(goal.constraints).toEqual({ quantity: 4, deadline: '2026-10-01', tone: 'profesional' });
    expect(goal.tone).toBe('profesional');
  });

  it('titulo u objetivo vacios: 400 con error en el wizard', async () => {
    const res = await authRequest('POST', '/admin/agentic', formBody({ title: '', objective: '' }));
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('obligatorios');
  });

  it('el detalle muestra el goal y el plan editable', async () => {
    const res = await createGoalViaApi({});
    const id = (res.headers.get('location') || '').split('/').pop()!;
    const detail = await authRequest('GET', `/admin/agentic/goals/${id}`);
    expect(detail.status).toBe(200);
    const html = await detail.text();
    expect(html).toContain('Goal e2e');
    expect(html).toContain('plan_json');
    expect(html).toContain('el humano manda');
  });

  it('goal de otro tenant: 404 fail-closed', async () => {
    const res = await createGoalViaApi({});
    const id = (res.headers.get('location') || '').split('/').pop()!;
    db.prepare("UPDATE agent_goals SET tenant_id = 'otro-tenant' WHERE id = ?").run(id);
    const detail = await authRequest('GET', `/admin/agentic/goals/${id}`);
    expect(detail.status).toBe(404);
  });
});

describe('rutas /admin/agentic — dialogo del supervisor', () => {
  it('la respuesta del usuario dispara una nueva ronda del supervisor', async () => {
    llmReply = (prompt, system) => {
      if (system.includes('planner')) {
        return JSON.stringify({
          goal_id: prompt.match(/Goal id: (.+)/)?.[1] ?? 'x',
          nodes: [{ id: 'a', type: 'generate_text', depends_on: [] }],
        });
      }
      return JSON.stringify({ sufficient: false, questions: ['¿Para que fecha lo necesitas?'] });
    };
    const res = await createGoalViaApi({});
    const id = (res.headers.get('location') || '').split('/').pop()!;

    const reply = await authRequest('POST', `/admin/agentic/goals/${id}/dialogue`, formBody({ answer: 'Para fin de mes' }));
    expect(reply.status).toBe(302);
    const goal = getAgentGoal('default', id)!;
    expect(goal.dialogue.map((t: any) => t.role)).toEqual(['user', 'supervisor']);
    expect(goal.dialogue[1].content).toContain('fecha');

    const detail = await authRequest('GET', `/admin/agentic/goals/${id}`);
    const html = await detail.text();
    expect(html).toContain('Tu respuesta');
  });

  it('respuesta vacia: redirect con error sin tocar el dialogo', async () => {
    const res = await createGoalViaApi({});
    const id = (res.headers.get('location') || '').split('/').pop()!;
    const reply = await authRequest('POST', `/admin/agentic/goals/${id}/dialogue`, formBody({ answer: '  ' }));
    expect(reply.status).toBe(302);
    expect(reply.headers.get('location')).toContain('error=');
    expect(getAgentGoal('default', id)!.dialogue).toHaveLength(0);
  });
});

describe('rutas /admin/agentic — plan', () => {
  it('genera el plan con IA y lo guarda validado', async () => {
    llmReply = (prompt) => JSON.stringify({
      goal_id: prompt.match(/Goal id: (.+)/)?.[1] ?? 'x',
      nodes: [
        { id: 'brief', type: 'generate_text', depends_on: [] },
        { id: 'pub', type: 'publish', depends_on: ['brief'] },
      ],
    });
    const res = await createGoalViaApi({});
    const id = (res.headers.get('location') || '').split('/').pop()!;
    const gen = await authRequest('POST', `/admin/agentic/goals/${id}/plan/generate`);
    expect(gen.status).toBe(302);
    const goal = getAgentGoal('default', id)!;
    expect(goal.plan?.nodes).toHaveLength(2);
  });

  it('guarda el plan editado a mano', async () => {
    const res = await createGoalViaApi({});
    const id = (res.headers.get('location') || '').split('/').pop()!;
    const plan = JSON.stringify({
      goal_id: id,
      nodes: [{ id: 'solo-report', type: 'report', depends_on: [] }],
    });
    const save = await authRequest('POST', `/admin/agentic/goals/${id}/plan`, formBody({ plan_json: plan }));
    expect(save.status).toBe(302);
    expect(getAgentGoal('default', id)!.plan?.nodes[0].id).toBe('solo-report');
  });

  it('rechaza plan invalido (ciclo) sin guardar nada', async () => {
    const res = await createGoalViaApi({});
    const id = (res.headers.get('location') || '').split('/').pop()!;
    const cyclic = JSON.stringify({
      goal_id: id,
      nodes: [
        { id: 'a', type: 'generate_text', depends_on: ['b'] },
        { id: 'b', type: 'report', depends_on: ['a'] },
      ],
    });
    const save = await authRequest('POST', `/admin/agentic/goals/${id}/plan`, formBody({ plan_json: cyclic }));
    expect(save.status).toBe(302);
    expect(save.headers.get('location')).toContain('error=');
    expect(getAgentGoal('default', id)!.plan).toBeNull();
  });

  it('rechaza plan cuyo goal_id no coincide con el goal', async () => {
    const res = await createGoalViaApi({});
    const id = (res.headers.get('location') || '').split('/').pop()!;
    const foreign = JSON.stringify({ goal_id: 'otro-id', nodes: [{ id: 'a', type: 'report' }] });
    const save = await authRequest('POST', `/admin/agentic/goals/${id}/plan`, formBody({ plan_json: foreign }));
    expect(save.status).toBe(302);
    expect(decodeURIComponent(save.headers.get('location') || '')).toContain('no coincide');
  });
});

describe('rutas /admin/agentic — ejecucion (CW-92, slice 4)', () => {
  async function waitFor(cond: () => boolean, timeoutMs = 15000): Promise<void> {
    const start = Date.now();
    while (!cond()) {
      if (Date.now() - start > timeoutMs) throw new Error('waitFor: condicion no cumplida a tiempo');
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  async function goalWithPlan(): Promise<string> {
    const res = await createGoalViaApi({});
    const id = (res.headers.get('location') || '').split('/').pop()!;
    const plan = JSON.stringify({
      goal_id: id,
      nodes: [{ id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } }],
    });
    const save = await authRequest('POST', `/admin/agentic/goals/${id}/plan`, formBody({ plan_json: plan }));
    expect(save.status).toBe(302);
    return id;
  }

  it('execute dispara la corrida en background: run con goal_id y goal done', async () => {
    const id = await goalWithPlan();
    const exec = await authRequest('POST', `/admin/agentic/goals/${id}/execute`);
    expect(exec.status).toBe(302);
    expect(decodeURIComponent(exec.headers.get('location') || '')).toContain('message=');

    // La corrida corre en background: esperamos a que aparezca y termine.
    await waitFor(() => {
      const row = db.prepare(`SELECT status FROM agent_runs WHERE goal_id = ?`).get(id) as
        | { status: string }
        | undefined;
      return row?.status === 'completed';
    });
    // The goal closes right after the run (background hook): wait for it instead of racing it.
    await waitFor(() => getAgentGoal('default', id)!.status === 'done');
    expect(getAgentGoal('default', id)!.status).toBe('done');

    // Segunda ejecucion: la definicion del workflow se versiona.
    const exec2 = await authRequest('POST', `/admin/agentic/goals/${id}/execute`);
    expect(exec2.status).toBe(302);
    await waitFor(() => {
      const versions = db
        .prepare(`SELECT COUNT(*) AS n FROM workflow_definitions WHERE name = ? AND tenant_id = 'default'`)
        .get(`goal-${id}`) as { n: number };
      return versions.n >= 2;
    });
  });

  it('execute sin plan: redirect con error, sin corrida', async () => {
    const res = await createGoalViaApi({});
    const id = (res.headers.get('location') || '').split('/').pop()!;
    const exec = await authRequest('POST', `/admin/agentic/goals/${id}/execute`);
    expect(exec.status).toBe(302);
    expect(decodeURIComponent(exec.headers.get('location') || '')).toContain('error=');
    const runs = db.prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE goal_id = ?`).get(id) as { n: number };
    expect(runs.n).toBe(0);
  });

  it('goal de otro tenant: execute 404 fail-closed', async () => {
    const id = await goalWithPlan();
    db.prepare("UPDATE agent_goals SET tenant_id = 'otro-tenant' WHERE id = ?").run(id);
    const exec = await authRequest('POST', `/admin/agentic/goals/${id}/execute`);
    expect(exec.status).toBe(404);
  });
});
