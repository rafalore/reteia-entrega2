/*
 * wizard-llm-probe.test.ts - CW-171: el wizard LLM tiene test de conexión real.
 *
 * Antes del fix, el paso "Test de conexión" era texto estático ("al guardar el
 * panel enviará una petición") que nunca se cumplía: applyWizardSave('llm')
 * solo persistía. Ahora:
 *   - el paso "Endpoint, modelo y parámetros" ofrece un botón que prueba la
 *     conexión (POST /admin/settings/test-llm) y carga los modelos disponibles
 *     (GET /admin/settings/models) en un selector, sin guardar nada.
 *   - el paso "Test de conexión" ejecuta el test server-side con los datos de
 *     wizard_progress y muestra el resultado real.
 *   - al finalizar, la API key se persiste en llm_configs (encriptada) y se
 *     redacta de wizard_progress (no queda en claro).
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });

const { app } = await import('./index');
const { db } = await import('./db');
const { createUser, createSession } = await import('./auth');
const { llmWizard } = await import('./wizards/llm');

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

beforeAll(async () => {
  adminUser = await createUser('wizard-llm-probe', 'TestPass123!', 'admin');
  // Las rutas /admin/settings/test-llm y /admin/settings/models son solo del
  // owner (configs LLM globales): sin tenant el rol admin resuelve isOwner.
  db.prepare('UPDATE users SET tenant_id = NULL WHERE id = ?').run(adminUser.id);
  // Secreto TOTP real (no PENDING) para evitar el redirect a /admin/setup-2fa
  // que exige requireAuth (mismo patrón que jobs-routes/tenants tests).
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run('JBSWY3DPEHPK3PXP', adminUser.id);
  const session = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(adminUser.id) as any);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterAll(() => {
  db.prepare('DELETE FROM wizard_progress WHERE user_id = ?').run(adminUser.id);
  db.prepare("DELETE FROM llm_configs WHERE provider = 'wizard-probe-test'").run();
  db.prepare('DELETE FROM users WHERE id = ?').run(adminUser.id);
});

describe('wizard LLM: test de conexión real (CW-171)', () => {
  it('paso endpoint: botón de prueba, endpoints y campo api_key presentes', () => {
    const step = llmWizard.steps.find((s) => s.id === 'endpoint')!;
    const html = step.render!({
      wizardId: 'llm', stepIndex: 2, totalSteps: 5,
      data: { provider: 'ollama' }, panelUrl: 'http://localhost',
    });
    expect(html).toContain('Probar conexión');
    expect(html).toContain('/admin/settings/test-llm');
    expect(html).toContain('/admin/settings/models');
    expect(html).toContain('name="api_key"');
    expect(html).toContain('name="model"');
    expect(html).toContain('data-provider="ollama"');
  });

  it('paso test: muestra resultado OK cuando el contexto lo trae', () => {
    const step = llmWizard.steps.find((s) => s.id === 'test')!;
    const html = step.render!({
      wizardId: 'llm', stepIndex: 3, totalSteps: 5,
      data: {}, panelUrl: 'http://localhost',
      llmTestResult: { success: true, model: 'comway-default', text: 'OK' },
    });
    expect(html).toContain('Conexión OK');
    expect(html).toContain('comway-default');
  });

  it('paso test: muestra el error cuando falla', () => {
    const step = llmWizard.steps.find((s) => s.id === 'test')!;
    const html = step.render!({
      wizardId: 'llm', stepIndex: 3, totalSteps: 5,
      data: {}, panelUrl: 'http://localhost',
      llmTestResult: { success: false, error: 'connection refused' },
    });
    expect(html).toContain('Error de conexión');
    expect(html).toContain('connection refused');
  });

  it('POST /admin/settings/test-llm sin modelo responde 400', async () => {
    const res = await authRequest('POST', '/admin/settings/test-llm', JSON.stringify({ provider: 'ollama', endpoint: 'http://localhost:11434' }), 'application/json');
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  it('paso test ejecuta el test real contra wizard_progress (falla → muestra error)', async () => {
    db.prepare('DELETE FROM wizard_progress WHERE user_id = ? AND wizard_id = ?').run(adminUser.id, 'llm');
    db.prepare('INSERT INTO wizard_progress (user_id, wizard_id, step, data_json, completed) VALUES (?,?,?,?,0)')
      .run(adminUser.id, 'llm', 3, JSON.stringify({ provider: 'ollama', endpoint: 'http://127.0.0.1:1', model: 'x', api_key: '' }));
    const res = await authRequest('GET', '/admin/wizard/llm?step=3');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Error de conexión');
    db.prepare('DELETE FROM wizard_progress WHERE user_id = ? AND wizard_id = ?').run(adminUser.id, 'llm');
  });

  it('finish del wizard redacta la api_key de wizard_progress', async () => {
    const params = new URLSearchParams();
    params.set('_action', 'finish');
    params.set('_step', '4');
    params.set('provider', 'wizard-probe-test');
    params.set('endpoint', 'http://127.0.0.1:1');
    params.set('model', 'probe-model');
    params.set('api_key', 'SECRET-KEY-QUE-NO-DEBE-QUEDAR');
    const res = await authRequest('POST', '/admin/wizard/llm', params.toString());
    expect(res.status).toBe(302);
    const row = db.prepare('SELECT data_json FROM wizard_progress WHERE user_id = ? AND wizard_id = ?').get(adminUser.id, 'llm') as any;
    expect(row).toBeTruthy();
    expect(row.data_json).not.toContain('SECRET-KEY-QUE-NO-DEBE-QUEDAR');
    expect(row.data_json).toContain('wizard-probe-test');
  });
});
