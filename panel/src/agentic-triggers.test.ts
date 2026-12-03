/**
 * agentic-triggers.test.ts - Tests e2e del webhook entrante de triggers (CW-93,
 * slice 3).
 *
 * Cubre el endpoint POST /webhooks/agentic/:token: fail-closed total (sin
 * token configurado o con token distinto responde 404 identico, sin oraculo),
 * comparacion timing-safe, validacion Zod del envelope (400 con cuerpo
 * invalido, 400 si pide emitir tipos reservados del scheduler), encolado real
 * al bus y pipeline del engine (autonomia 0 -> awaiting_confirmation), y el
 * emit inbox.message del webhook de Reteia con firma HMAC (tenant 'default').
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import { createHmac, randomUUID } from 'node:crypto';

beforeAll(() => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  process.env.AGENTIC_WEBHOOK_TOKEN = 'test-agentic-webhook-token';
  process.env.RETEIA_WEBHOOK_SECRET = 'test-reteia-inbound-secret';
});

// Mock del LLM antes de importar el app: el analisis de sentimiento del
// webhook inbound lo usa; sin mock intenta providers reales y cuelga el test.
const seenLlmCalls: { prompt: string; system: string }[] = [];
let llmReply: (prompt: string, system: string) => string = () => 'Contenido de prueba.';

import { mock } from 'bun:test';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front of it has its own
// tests (src/cowork/legacy-gate.test.ts). COWORK_STRICT=0 lets the request reach the handler directly.
import { beforeAll as __cwBefore, afterAll as __cwAfter } from 'bun:test';
const __cwStrict = process.env.COWORK_STRICT;
__cwBefore(() => { process.env.COWORK_STRICT = '0'; });
__cwAfter(() => { if (__cwStrict === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __cwStrict; });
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
const { createAgentTrigger, listTriggerEvents } = await import('./agents/triggers');
const { createAgentGoal } = await import('./agents/goals');
const { registerTriggerEngine } = await import('./agents/trigger-engine');

// El registro del engine en el bus vive detras de import.meta.main (solo el
// proceso dueño del puerto); en tests hay que suscribirlo a mano. El gating
// por flags se re-chequea en el pipeline de cada evento, asi que es seguro.
let unsubscribeEngine: (() => void) | null = null;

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

function postWebhook(token: string, rawBody: string) {
  return app.fetch(new Request(`http://localhost/webhooks/agentic/${token}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: rawBody,
  }));
}

/** Goal con plan de un paso de texto, para colgar triggers. */
function makeGoal() {
  const goal = createAgentGoal('default', { title: 'Goal e2e triggers', objective: 'Generar copy' });
  db.prepare(`UPDATE agent_goals SET plan_json = ? WHERE id = ?`).run(
    JSON.stringify({
      goal_id: goal.id,
      nodes: [{ id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } }],
    }),
    goal.id
  );
  return goal;
}

/** El bus despacha fire-and-forget: espera un tick antes de afirmar. */
function waitTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 100));
}

beforeEach(async () => {
  if (!unsubscribeEngine) unsubscribeEngine = registerTriggerEngine();
  db.prepare(`DELETE FROM trigger_events WHERE tenant_id = 'default-e2e'`).run();
  db.prepare(`DELETE FROM trigger_definitions WHERE tenant_id = 'default-e2e'`).run();
  db.prepare(`DELETE FROM agent_goals WHERE tenant_id = 'default-e2e'`).run();
  db.prepare(`DELETE FROM agent_runs WHERE tenant_id = 'default-e2e'`).run();
  db.exec("DELETE FROM users WHERE username = 'agentic-trig-admin'");
  adminUser = await createUser('agentic-trig-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('agentic-trig-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
  setFeatureOverride('agentic_runtime', true);
});

afterEach(() => {
  clearFeatureOverrides();
});

describe('POST /webhooks/agentic/:token — fail-closed', () => {
  it('token distinto: 404 (misma respuesta que endpoint inexistente)', async () => {
    const res = await postWebhook('token-equivocado', JSON.stringify({ event: 'ping' }));
    expect(res.status).toBe(404);
  });

  it('sin token configurado en el entorno: 404 siempre', async () => {
    const prev = process.env.AGENTIC_WEBHOOK_TOKEN;
    delete process.env.AGENTIC_WEBHOOK_TOKEN;
    try {
      const res = await postWebhook('cualquiera', JSON.stringify({ event: 'ping' }));
      expect(res.status).toBe(404);
    } finally {
      process.env.AGENTIC_WEBHOOK_TOKEN = prev;
    }
  });

  it('JSON roto: 400', async () => {
    const res = await postWebhook('test-agentic-webhook-token', '{no-es-json');
    expect(res.status).toBe(400);
  });

  it('envelope invalido (sin evento): 400', async () => {
    const res = await postWebhook('test-agentic-webhook-token', JSON.stringify({ payload: { a: 1 } }));
    expect(res.status).toBe(400);
  });

  it('tipo reservado del scheduler (rss.items): 400, fail-closed', async () => {
    const res = await postWebhook(
      'test-agentic-webhook-token',
      JSON.stringify({ type: 'rss.items', event: 'forzado' })
    );
    expect(res.status).toBe(400);
  });
});

describe('POST /webhooks/agentic/:token — pipeline del engine', () => {
  it('evento valido encola al bus; autonomia 0 queda awaiting_confirmation', async () => {
    const goal = makeGoal();
    const trigger = createAgentTrigger('default', {
      name: 'web e2e',
      type: 'webhook',
      goal_id: goal.id,
      enabled: true,
      autonomy_level: 0,
      config: {},
    });
    setFeatureOverride('agentic_trigger_webhook', true);
    const res = await postWebhook(
      'test-agentic-webhook-token',
      JSON.stringify({ event: 'pedido.nuevo', payload: { triggerId: trigger.id, cliente: 'Acme' } })
    );
    expect(res.status).toBe(200);
    await waitTick();
    const events = listTriggerEvents('default').filter((e) => e.trigger_id === trigger.id);
    expect(events.length).toBe(1);
    expect(events[0].status).toBe('awaiting_confirmation');
  });

  it('triggerId inexistente: 200 en el transporte y ningun evento (fail-closed)', async () => {
    setFeatureOverride('agentic_trigger_webhook', true);
    const res = await postWebhook(
      'test-agentic-webhook-token',
      JSON.stringify({ event: 'ping', payload: { triggerId: `no-existe-${randomUUID()}` } })
    );
    expect(res.status).toBe(200);
    await waitTick();
    const stray = listTriggerEvents('default').filter((e) => e.payload.triggerId === 'no-existe');
    expect(stray.length).toBe(0);
  });
});

describe('POST /webhooks/reteia/inbound — emit inbox.message', () => {
  function postInbound(rawBody: string) {
    const signature = createHmac('sha256', 'test-reteia-inbound-secret').update(rawBody).digest('hex');
    return app.fetch(new Request('http://localhost/webhooks/reteia/inbound', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Reteia-Signature': signature },
      body: rawBody,
    }));
  }

  it('item nuevo con keyword emite inbox.message que matchea el trigger', async () => {
    // The stored setting wins over the env secret: drop one left by other test files.
    db.prepare("DELETE FROM app_settings WHERE key = 'reteia_webhook_secret'").run();
    const goal = makeGoal();
    createAgentTrigger('default', {
      name: 'inbox e2e',
      type: 'inbox',
      goal_id: goal.id,
      enabled: true,
      autonomy_level: 0,
      config: { keyword: 'fibra' },
    });
    setFeatureOverride('agentic_trigger_inbox', true);
    const externalId = `e2e-${randomUUID()}`;
    const rawBody = JSON.stringify({
      items: [{
        channel: 'instagram',
        account_id: 1,
        external_item_id: externalId,
        item_type: 'comment',
        content: 'Consulta sobre fibra optica en zona norte',
        message_id: `m-${externalId}`,
      }],
    });
    const res = await postInbound(rawBody);
    expect(res.status).toBe(200);
    const data = await res.json() as { processed: number };
    expect(data.processed).toBe(1);
    await waitTick();
    const events = listTriggerEvents('default').filter((e) => e.type === 'inbox.message' && e.payload.external_id === externalId);
    expect(events.length).toBe(1);
    expect(events[0].status).toBe('awaiting_confirmation');
    db.prepare(`DELETE FROM social_inbox_items WHERE external_item_id = ?`).run(externalId);
  });

  it('firma invalida: 401 y no emite nada', async () => {
    const res = await app.fetch(new Request('http://localhost/webhooks/reteia/inbound', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Reteia-Signature': 'deadbeef' },
      body: JSON.stringify({ items: [] }),
    }));
    expect(res.status).toBe(401);
  });
});

describe('UI /admin/agentic/triggers — gating y ABM (CW-93 slice 4)', () => {
  it('flag OFF: pagina informativa con CTA a /admin/modules', async () => {
    setFeatureOverride('agentic_runtime', false);
    const res = await authRequest('GET', '/admin/agentic/triggers');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('no esta activo');
    expect(html).toContain('/admin/modules');
  });

  it('flag ON: listado accesible', async () => {
    const res = await authRequest('GET', '/admin/agentic/triggers');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Triggers');
  });

  it('crea un trigger webhook por formulario y redirige a la ficha', async () => {
    const goal = makeGoal();
    const res = await authRequest('POST', '/admin/agentic/triggers', new URLSearchParams({
      name: 'Trigger e2e webhook',
      type: 'webhook',
      goal_id: goal.id,
      autonomy_level: '0',
      enabled: '1',
    }).toString());
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toMatch(/^\/admin\/agentic\/triggers\//);
    const id = location.split('/').pop()!.split('?')[0];
    const { getAgentTrigger } = await import('./agents/triggers');
    const trigger = getAgentTrigger('default', id)!;
    expect(trigger.name).toBe('Trigger e2e webhook');
    expect(trigger.enabled).toBe(true);
    expect(trigger.autonomy_level).toBe(0);
    expect(trigger.webhook_token).toBeTruthy();
  });

  it('crea un trigger schedule y le arma el proximo disparo', async () => {
    const goal = makeGoal();
    const res = await authRequest('POST', '/admin/agentic/triggers', new URLSearchParams({
      name: 'Trigger e2e schedule',
      type: 'schedule',
      goal_id: goal.id,
      autonomy_level: '1',
      enabled: '1',
      cron: '0 9 * * 1-5',
    }).toString());
    expect(res.status).toBe(302);
    const id = (res.headers.get('location') || '').split('/').pop()!.split('?')[0];
    const { getAgentTrigger } = await import('./agents/triggers');
    const trigger = getAgentTrigger('default', id)!;
    expect(trigger.next_fire_at).toBeTruthy();
  });

  it('cron invalido: 400 con el error del Zod, no crea nada', async () => {
    const goal = makeGoal();
    const res = await authRequest('POST', '/admin/agentic/triggers', new URLSearchParams({
      name: 'Trigger roto',
      type: 'schedule',
      goal_id: goal.id,
      autonomy_level: '1',
      enabled: '1',
      cron: 'no-es-cron',
    }).toString());
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('cron');
  });

  it('deny-list: guarda los pasos denegados', async () => {
    const goal = makeGoal();
    const body = new URLSearchParams({
      name: 'Trigger con deny',
      type: 'webhook',
      goal_id: goal.id,
      autonomy_level: '1',
      enabled: '1',
    });
    body.append('denied_actions[]', 'publish');
    body.append('denied_actions[]', 'tool_mcp');
    const res = await authRequest('POST', '/admin/agentic/triggers', body.toString());
    expect(res.status).toBe(302);
    const id = (res.headers.get('location') || '').split('/').pop()!.split('?')[0];
    const { getAgentTrigger } = await import('./agents/triggers');
    const trigger = getAgentTrigger('default', id)!;
    expect(trigger.denied_actions).toContain('publish');
    expect(trigger.denied_actions).toContain('tool_mcp');
  });

  it('edita nombre y autonomia; borra con 404 despues', async () => {
    const goal = makeGoal();
    const { getAgentTrigger } = await import('./agents/triggers');
    const created = createAgentTrigger('default', {
      name: 'Para editar',
      type: 'webhook',
      goal_id: goal.id,
      enabled: true,
      autonomy_level: 1,
      config: {},
    });
    const res = await authRequest('POST', `/admin/agentic/triggers/${created.id}`, new URLSearchParams({
      name: 'Editado',
      goal_id: goal.id,
      autonomy_level: '2',
      enabled: '1',
    }).toString());
    expect(res.status).toBe(302);
    const updated = getAgentTrigger('default', created.id)!;
    expect(updated.name).toBe('Editado');
    expect(updated.autonomy_level).toBe(2);

    const del = await authRequest('POST', `/admin/agentic/triggers/${created.id}/delete`, '');
    expect(del.status).toBe(302);
    expect(getAgentTrigger('default', created.id)).toBeNull();
    const gone = await authRequest('GET', `/admin/agentic/triggers/${created.id}`);
    expect(gone.status).toBe(404);
  });

  it('trigger de otro tenant: ficha 404 fail-closed', async () => {
    const goal = makeGoal();
    const created = createAgentTrigger('default', {
      name: 'Cross tenant',
      type: 'webhook',
      goal_id: goal.id,
      enabled: true,
      autonomy_level: 1,
      config: {},
    });
    db.prepare(`UPDATE trigger_definitions SET tenant_id = 'otro-tenant' WHERE id = ?`).run(created.id);
    const res = await authRequest('GET', `/admin/agentic/triggers/${created.id}`);
    expect(res.status).toBe(404);
  });

  it('confirmar ejecucion: dispara el goal del evento pendiente (autonomia 0)', async () => {
    const goal = makeGoal();
    const trigger = createAgentTrigger('default', {
      name: 'Para confirmar',
      type: 'webhook',
      goal_id: goal.id,
      enabled: true,
      autonomy_level: 0,
      config: {},
    });
    setFeatureOverride('agentic_trigger_webhook', true);
    const { processAgenticEvent } = await import('./agents/trigger-engine');
    await processAgenticEvent(
      { type: 'webhook.received', tenantId: 'default', payload: { triggerId: trigger.id }, at: '' },
      { goalExecutor: async () => ({ status: 'started' as const, runId: randomUUID() }) }
    );
    const pending = listTriggerEvents('default').find(
      (e) => e.trigger_id === trigger.id && e.status === 'awaiting_confirmation'
    )!;
    expect(pending).toBeTruthy();

    // La confirmacion HTTP corre el pipeline real (re-chequea flags, deny-list
    // y presupuesto) y dispara con el ejecutor real contra el plan de un paso
    // de texto; el LLM esta mockeado arriba del archivo.
    const res = await authRequest('POST', `/admin/agentic/triggers/events/${pending.id}/confirm`, '');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('message=');
    const fired = listTriggerEvents('default').find(
      (e) => e.trigger_id === trigger.id && e.status === 'fired'
    );
    expect(fired).toBeTruthy();
    const { getAgentTrigger: getT } = await import('./agents/triggers');
    expect(getT('default', trigger.id)).toBeTruthy();
  });
});
