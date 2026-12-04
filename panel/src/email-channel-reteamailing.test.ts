/*
 * email-channel-reteamailing.test.ts - Reteia mailing como proveedor del wizard
 * de canal de email.
 *
 * Cubre:
 *   - el select del paso "provider" lista «Reteia mailing» (value reteiamailing);
 *   - el paso de credenciales usa placeholder genérico y NO muestra los links
 *     de documentación de Brevo/Resend/Mailchimp para Reteia mailing;
 *   - el paso "test" muestra el resultado del test de CONEXIÓN (no el campo
 *     test_email) cuando el provider es reteiamailing, y mantiene el campo
 *     test_email para los demás providers;
 *   - GET /admin/wizard/email-channel?step=2 ejecuta el test real contra la
 *     API key guardada en wizard_progress (fetch mockeado);
 *   - al finalizar el wizard, applyWizardSave guarda el EmailConfig y además
 *     propaga la API key encriptada a envialosimple_api_key/enabled;
 *   - el CHECK de email_configs acepta el provider 'reteiamailing' (migración
 *     de schema aplicada al arrancar db.ts).
 */

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'bun:test';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });

const { app } = await import('./index');
const { db, getAppSetting } = await import('./db');
const { createUser, createSession } = await import('./auth');
const { decryptSecret } = await import('./crypto');
const { emailChannelWizard } = await import('./wizards/email-channel');
const { renderStepBody } = await import('./wizard-framework');
const { testEnvialoSimpleConnection } = await import('./envialosimple');

let adminUser: any;
let sessionToken: string;
let csrfToken: string;
const originalFetch = globalThis.fetch;
let fetchCalls: { url: string; init: RequestInit }[] = [];

function mockFetch(response: Response | (() => Response)) {
  const handler = async (url: unknown, init?: RequestInit) => {
    fetchCalls.push({ url: String(url), init: init || {} });
    return typeof response === 'function' ? response() : response;
  };
  globalThis.fetch = handler as any;
}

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

function stepCtx(data: Record<string, any>, extra: Record<string, any> = {}) {
  return {
    wizardId: 'email-channel',
    stepIndex: 0,
    totalSteps: emailChannelWizard.steps.length,
    data,
    panelUrl: 'http://localhost',
    ...extra,
  } as any;
}

beforeAll(async () => {
  adminUser = await createUser('email-channel-reteamailing', 'TestPass123!', 'admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run('JBSWY3DPEHPK3PXP', adminUser.id);
  const session = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(adminUser.id) as any);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  fetchCalls = [];
  db.prepare('DELETE FROM wizard_progress WHERE user_id = ? AND wizard_id = ?').run(adminUser.id, 'email-channel');
  db.prepare("DELETE FROM email_configs WHERE name = 'Canal Reteia mailing test'").run();
  db.prepare("DELETE FROM app_settings WHERE key LIKE 'envialosimple_%'").run();
});

afterAll(() => {
  db.prepare('DELETE FROM wizard_progress WHERE user_id = ?').run(adminUser.id);
  db.prepare("DELETE FROM email_configs WHERE name = 'Canal Reteia mailing test'").run();
  db.prepare("DELETE FROM app_settings WHERE key LIKE 'envialosimple_%'").run();
  db.prepare('DELETE FROM users WHERE id = ?').run(adminUser.id);
});

describe('email-channel wizard: provider Reteia mailing', () => {
  it('el select del paso provider incluye la opción «Reteia mailing»', () => {
    const step = emailChannelWizard.steps.find((s) => s.id === 'provider')!;
    const html = renderStepBody(step, stepCtx({ provider: 'brevo' }));
    expect(html).toContain('value="reteiamailing"');
    expect(html).toContain('Reteia Mailing');
  });

  it('credenciales: placeholder genérico y sin links de docs de otros providers', () => {
    const step = emailChannelWizard.steps.find((s) => s.id === 'credentials')!;
    const html = step.render!(stepCtx({ provider: 'reteiamailing' }));
    expect(html).toContain('Pegá tu API key de Reteia mailing');
    expect(html).not.toContain('developers.brevo.com');
    expect(html).not.toContain('resend.com/docs');
    expect(html).not.toContain('mailchimp.com/developer');
    expect(html).toContain('/admin/settings/envialosimple/campaigns');
  });

  it('credenciales: los demás providers siguen mostrando sus links de docs', () => {
    const step = emailChannelWizard.steps.find((s) => s.id === 'credentials')!;
    const html = step.render!(stepCtx({ provider: 'brevo' }));
    expect(html).toContain('developers.brevo.com');
    expect(html).toContain('xkeysib-...');
  });

  it('paso test: con reteiamailing muestra el resultado del test de conexión y no el campo test_email', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 7, name: 'Comway SRL', username: 'comway', email: 'info@comway.com.ar' },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const result = await testEnvialoSimpleConnection('RETEIA-TEST-KEY');
    expect(result.success).toBe(true);
    expect(fetchCalls.length).toBe(1);

    const step = emailChannelWizard.steps.find((s) => s.id === 'test')!;
    const html = step.render!(stepCtx({ provider: 'reteiamailing' }, { mailingTestResult: result }));
    expect(html).toContain('Conexión exitosa');
    expect(html).toContain('Comway SRL');
    expect(html).not.toContain('name="test_email"');
  });

  it('paso test: con reteiamailing muestra el error cuando la conexión falla', async () => {
    mockFetch(new Response(JSON.stringify({ status: 'error', code: 401, data: 'Invalid API key' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    }));
    const result = await testEnvialoSimpleConnection('RETEIA-TEST-KEY');
    expect(result.success).toBe(false);

    const step = emailChannelWizard.steps.find((s) => s.id === 'test')!;
    const html = step.render!(stepCtx({ provider: 'reteiamailing' }, { mailingTestResult: result }));
    expect(html).toContain('No se pudo conectar');
    expect(html).not.toContain('name="test_email"');
  });

  it('paso test: los demás providers mantienen el campo test_email', () => {
    const step = emailChannelWizard.steps.find((s) => s.id === 'test')!;
    const html = step.render!(stepCtx({ provider: 'brevo' }));
    expect(html).toContain('name="test_email"');
  });

  it('GET paso test ejecuta el test real con la API key de wizard_progress (fetch mockeado)', async () => {
    mockFetch(new Response(JSON.stringify({
      status: 'ok',
      code: 200,
      data: { id: 7, name: 'Comway SRL', username: 'comway', email: 'info@comway.com.ar' },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    db.prepare('INSERT INTO wizard_progress (user_id, wizard_id, step, data_json, completed) VALUES (?,?,?,?,0)')
      .run(adminUser.id, 'email-channel', 2, JSON.stringify({ provider: 'reteiamailing', api_key: 'RETEIA-TEST-KEY', name: 'Canal Reteia mailing test' }));

    const res = await authRequest('GET', '/admin/wizard/email-channel?step=2');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Conexión exitosa');
    expect(html).toContain('Comway SRL');
    expect(html).not.toContain('name="test_email"');
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toContain('/administrator/profile');
  });

  it('GET paso test con fetch fallando muestra el error sin romper el render', async () => {
    globalThis.fetch = (async () => {
      throw new Error('connection refused');
    }) as any;
    db.prepare('INSERT INTO wizard_progress (user_id, wizard_id, step, data_json, completed) VALUES (?,?,?,?,0)')
      .run(adminUser.id, 'email-channel', 2, JSON.stringify({ provider: 'reteiamailing', api_key: 'RETEIA-TEST-KEY' }));

    const res = await authRequest('GET', '/admin/wizard/email-channel?step=2');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('No se pudo conectar');
    expect(html).not.toContain('name="test_email"');
  });

  it('finish del wizard guarda el EmailConfig y propaga la API key al módulo de campañas', async () => {
    const params = new URLSearchParams();
    params.set('_action', 'finish');
    params.set('_step', '2');
    params.set('provider', 'reteiamailing');
    params.set('name', 'Canal Reteia mailing test');
    params.set('from_name', 'Reteia');
    params.set('from_email', 'noreply@reteia.com');
    params.set('api_key', 'RETEIA-TEST-KEY');
    const res = await authRequest('POST', '/admin/wizard/email-channel', params.toString());
    expect(res.status).toBe(302);

    const cfg = db.prepare("SELECT * FROM email_configs WHERE name = 'Canal Reteia mailing test'").get() as any;
    expect(cfg).toBeTruthy();
    expect(cfg.provider).toBe('reteiamailing');
    expect(decryptSecret(cfg.api_key_encrypted)).toBe('RETEIA-TEST-KEY');

    expect(getAppSetting('envialosimple_enabled')).toBe('true');
    const storedKey = getAppSetting('envialosimple_api_key');
    expect(storedKey).toBeTruthy();
    expect(storedKey).not.toContain('RETEIA-TEST-KEY');
    expect(decryptSecret(storedKey)).toBe('RETEIA-TEST-KEY');
  });

  it('schema: el CHECK de email_configs acepta reteiamailing (migración aplicada)', () => {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='email_configs'").get() as any;
    expect(row).toBeTruthy();
    expect(row.sql).toContain('reteiamailing');
  });
});
