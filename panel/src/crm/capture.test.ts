/**
 * capture.test.ts - Captura web de leads (formularios públicos, endpoint
 * anónimo /api/v1/leads/capture): validación 422 (incluye honeypot sin
 * filtrar su existencia), traducción a CanonicalLead de fuente 'web', flag
 * OFF = 403 (fail-closed por default), conector default con mapeo
 * confirmado, idempotencia con clave server-side `reteia:<uuid>`.
 *
 * CW-144: semantica del aviso revertida (SgChat primero, email solo como
 * fallback), area canonica opcional del lead y enrutamiento del email de
 * fallback a responsables activos del area (tabla lead_responsibles).
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { Hono } from 'hono';
import { db, setFeatureOverride, getFeatureOverride, deleteFeatureOverride, createLeadResponsible } from '../db';
import type { TenantContext } from '../tenant';
import * as store from './store';
import * as service from './service';
import * as capture from './capture';
import { parseCaptureBody, buildCaptureLead, isCaptureEnabled, CAPTURE_FEATURE } from './capture';
import {
  LEAD_NOTIFY_FEATURE,
  LEAD_NOTIFY_IDENTITY,
  isLeadNotifyEnabled,
  buildLeadCapturedNotification,
  deliverLeadCapturedNotification,
  maybeNotifyLeadCaptured,
  __setLeadNotifySenderForTest,
  __setLeadNotifySgChatSenderForTest,
  type LeadCapturedEmailPayload,
  type LeadNotifySgChatPayload,
} from './capture';
import { registerLeadCaptureRoute } from './routes';

const ownerCtx: TenantContext = { tenantId: null, partnerId: null, isOwner: true };

let app: Hono;

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
});

beforeEach(() => {
  db.exec('DELETE FROM crm_sync_queue');
  db.exec('DELETE FROM crm_mcp_connectors');
  db.exec('DELETE FROM crm_ingest_api_keys');
  db.exec('DELETE FROM crm_client_linkage');
  setFeatureOverride(capture.CAPTURE_FEATURE, true, 'default');
  setFeatureOverride(service.CRM_GENERIC_FEATURE, true, 'default');
  app = new Hono();
  registerLeadCaptureRoute(app);
});

/** Crea un conector activo con mapeo confirmado para el tenant owner. */
function makeConfirmedConnector(ctx: TenantContext): number {
  const id = store.createConnector(ctx, {
    name: `CRM ${ctx.tenantId ?? 'default'}`,
    transport: 'http',
    baseUrl: 'https://crm.ejemplo.com/mcp',
    authType: 'bearer',
    authToken: 'token-123',
    toolCallBody: 'jsonrpc',
  });
  store.setConnectorEnabled(ctx, id, true);
  store.confirmMapping(ctx, id, JSON.stringify({
    version: 1,
    generatedAt: new Date().toISOString(),
    allTools: [],
    entities: [],
    confirmedAt: new Date().toISOString(),
  }));
  return id;
}

function postCapture(body: unknown) {
  return app.request('/api/v1/leads/capture', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const VALID_FORM = {
  name: 'Ana Pérez',
  email: 'ana@ejemplo.com',
  phone: '+54 9 11 5555 5555',
  company: 'Comway SRL',
  message: 'Quiero fibra 600Mb en CABA',
  website: '',
};

describe('parseCaptureBody (unitario)', () => {  it('rechaza body que no es un objeto JSON', () => {
    for (const bad of [null, 'texto', [1, 2], 42]) {
      expect(() => parseCaptureBody(bad)).toThrow(/objeto JSON/);
    }
  });

  it('rechaza sin name, con detalle en español', () => {
    expect(() => parseCaptureBody({ email: 'ana@ejemplo.com' })).toThrow(/"name" es obligatorio/);
    expect(() => parseCaptureBody({ name: '   ' })).toThrow(/"name" es obligatorio/);
  });

  it('rechaza email con formato inválido', () => {
    expect(() => parseCaptureBody({ name: 'Ana', email: 'no-es-email' })).toThrow(/"email"/);
    expect(() => parseCaptureBody({ name: 'Ana', email: 'ana@' })).toThrow(/"email"/);
    expect(() => parseCaptureBody({ name: 'Ana', email: 'ana@ejemplo.com' })).not.toThrow();
  });

  it('rechaza honeypot "website" o "url" con contenido (sin filtrar el motivo)', () => {
    for (const hp of [{ website: 'https://spam.bots' }, { url: 'http://bot' }]) {
      let msg = '';
      try {
        parseCaptureBody({ name: 'Ana', ...hp });
      } catch (err) {
        msg = err instanceof Error ? err.message : String(err);
      }
      expect(msg.length).toBeGreaterThan(0);
      expect(msg).not.toMatch(/honeypot|website|url/i);
    }
    // Honeypot vacío (string vacío) pasa normal.
    expect(() => parseCaptureBody({ name: 'Ana', website: '' })).not.toThrow();
  });

  it('rechaza connector_id no entero positivo', () => {
    expect(() => parseCaptureBody({ name: 'Ana', connector_id: 'abc' })).toThrow(/connector_id/);
    expect(() => parseCaptureBody({ name: 'Ana', connector_id: -2 })).toThrow(/connector_id/);
  });

  it('CW-144: area opcional validada contra la lista cerrada LEAD_AREAS', () => {
    // Ausente o vacía: sin area (cae a la cadena global del aviso).
    expect(parseCaptureBody({ name: 'Ana' }).area).toBeUndefined();
    expect(parseCaptureBody({ name: 'Ana', area: '' }).area).toBeUndefined();
    expect(parseCaptureBody({ name: 'Ana', area: '   ' }).area).toBeUndefined();
    // Id válido: se conserva.
    expect(parseCaptureBody({ name: 'Ana', area: 'ventas' }).area).toBe('ventas');
    // Id inválido: 422 con detalle del campo.
    expect(() => parseCaptureBody({ name: 'Ana', area: 'no-existe' })).toThrow(/"area"/);
    expect(() => parseCaptureBody({ name: 'Ana', area: 42 })).toThrow(/"area"/);
  });

  it('acepta solo name y deja el resto opcional', () => {
    const parsed = parseCaptureBody({ name: 'Ana' });
    expect(parsed.name).toBe('Ana');
    expect(parsed.connectorId).toBeNull();
    expect(parsed.email).toBeUndefined();
  });
});

describe('buildCaptureLead (unitario)', () => {
  it('arma el CanonicalLead con fuente "web", kind "lead" e id reteia:<uuid>', () => {
    const lead = buildCaptureLead(parseCaptureBody(VALID_FORM));
    expect(lead.id).toMatch(/^reteia:[0-9a-f-]{36}$/);
    expect(lead.nombre).toBe('Ana Pérez');
    expect(lead.title).toBe('Ana Pérez');
    expect(lead.fuente).toBe('web');
    expect(lead.kind).toBe('lead');
    expect(lead.email).toBe('ana@ejemplo.com');
    expect(lead.telefono).toBe('+54 9 11 5555 5555');
  });

  it('las notas incluyen el mensaje y la empresa', () => {
    const lead = buildCaptureLead(parseCaptureBody(VALID_FORM));
    expect(lead.notas).toContain('Quiero fibra 600Mb en CABA');
    expect(lead.notas).toContain('Empresa: Comway SRL');
    const leadSinMsg = buildCaptureLead(parseCaptureBody({ name: 'Ana', company: 'Comway SRL' }));
    expect(leadSinMsg.notas).toBe('Empresa: Comway SRL');
    expect(buildCaptureLead(parseCaptureBody({ name: 'Ana' })).notas).toBeUndefined();
  });

  it('CW-144: propaga el area canonica al CanonicalLead', () => {
    const lead = buildCaptureLead(parseCaptureBody({ ...VALID_FORM, area: 'ventas' }));
    expect(lead.area).toBe('ventas');
    expect(buildCaptureLead(parseCaptureBody(VALID_FORM)).area).toBeUndefined();
  });
});

describe('isCaptureEnabled (unitario)', () => {
  it('exige AMBOS flags ON (lead_web_capture Y crm_generic_mcp)', () => {
    const ctx: TenantContext = { tenantId: 'default', partnerId: null, isOwner: false };
    setFeatureOverride(CAPTURE_FEATURE, true, 'default');
    setFeatureOverride(service.CRM_GENERIC_FEATURE, true, 'default');
    expect(isCaptureEnabled(ctx)).toBe(true);

    setFeatureOverride(CAPTURE_FEATURE, false, 'default');
    expect(isCaptureEnabled(ctx)).toBe(false);

    setFeatureOverride(CAPTURE_FEATURE, true, 'default');
    setFeatureOverride(service.CRM_GENERIC_FEATURE, false, 'default');
    expect(isCaptureEnabled(ctx)).toBe(false);
  });
});

describe('CORS del endpoint de captura (preflight + respuesta)', () => {
  const originalCorsEnv = process.env.LEAD_CAPTURE_CORS_ORIGINS;

  it('OPTIONS con Origin permitido => 204 con ACAO/ACAM/ACAH', async () => {
    delete process.env.LEAD_CAPTURE_CORS_ORIGINS; // default '*'
    const app2 = new Hono();
    registerLeadCaptureRoute(app2);
    const res = await app2.request('/api/v1/leads/capture', {
      method: 'OPTIONS',
      headers: { Origin: 'https://landing-cliente.com' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://landing-cliente.com');
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Content-Type');
  });

  it('OPTIONS con allowlist: origen fuera de la lista => 403 sin ACAO', async () => {
    process.env.LEAD_CAPTURE_CORS_ORIGINS = 'https://comway.com.ar,https://comway.com.py';
    const app2 = new Hono();
    registerLeadCaptureRoute(app2);
    const res = await app2.request('/api/v1/leads/capture', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    });
    expect(res.status).toBe(403);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    process.env.LEAD_CAPTURE_CORS_ORIGINS = originalCorsEnv;
  });

  it('POST refleja ACAO en la respuesta (browser puede leer el status)', async () => {
    delete process.env.LEAD_CAPTURE_CORS_ORIGINS;
    const app2 = new Hono();
    registerLeadCaptureRoute(app2);
    makeConfirmedConnector(ownerCtx);
    const res = await app2.request('/api/v1/leads/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://comway.com.ar' },
      body: JSON.stringify(VALID_FORM),
    });
    expect(res.status).toBe(202);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://comway.com.ar');
    process.env.LEAD_CAPTURE_CORS_ORIGINS = originalCorsEnv;
  });
});

describe('POST /api/v1/leads/capture (ruta)', () => {
  it('400 con body que no es JSON', async () => {
    const res = await app.request('/api/v1/leads/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{no-json',
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/JSON inválido/);
  });

  it('202 con flags ON + conector confirmado: encola el lead (fuente web)', async () => {
    const connectorId = makeConfirmedConnector(ownerCtx);
    const res = await postCapture(VALID_FORM);
    expect(res.status).toBe(202);
    const json = (await res.json()) as { ok: boolean; queued: boolean; idempotency_key: string };
    expect(json.ok).toBe(true);
    expect(json.queued).toBe(true);
    expect(json.idempotency_key).toBeTruthy();

    const queue = store.listQueue(ownerCtx, connectorId);
    expect(queue).toHaveLength(1);
    const payload = JSON.parse(queue[0].payload) as Record<string, unknown>;
    expect(payload.fuente).toBe('web');
    expect(payload.kind).toBe('lead');
    expect(payload.nombre).toBe('Ana Pérez');
    expect(payload.title).toBe('Ana Pérez');
    expect(payload.email).toBe('ana@ejemplo.com');
    // Clave de dedup server-side en formato CW-81.
    expect((payload.id as string)).toMatch(/^reteia:/);
    expect(json.idempotency_key).toBe(queue[0].idempotency_key);
  });

  it('403 con flags apagados (estado default: fail-closed)', async () => {
    // Estado default: ninguno de los dos flags ON para el tenant.
    makeConfirmedConnector(ownerCtx);
    setFeatureOverride(capture.CAPTURE_FEATURE, false, 'default');
    setFeatureOverride(service.CRM_GENERIC_FEATURE, false, 'default');
    const resDefault = await postCapture(VALID_FORM);
    expect(resDefault.status).toBe(403);
    expect(((await resDefault.json()) as { error: string }).error).toMatch(/Captura web de leads apagada/);

    // crm_generic_mcp ON pero lead_web_capture OFF: sigue apagada.
    setFeatureOverride(capture.CAPTURE_FEATURE, false, 'default');
    setFeatureOverride(service.CRM_GENERIC_FEATURE, true, 'default');
    const resOff = await postCapture(VALID_FORM);
    expect(resOff.status).toBe(403);

    // Ambos ON: funciona.
    setFeatureOverride(capture.CAPTURE_FEATURE, true, 'default');
    const resOn = await postCapture(VALID_FORM);
    expect(resOn.status).toBe(202);
  });

  it('422 con honeypot lleno o name vacío', async () => {
    makeConfirmedConnector(ownerCtx);
    const resHp = await postCapture({ ...VALID_FORM, website: 'https://spam.bots' });
    expect(resHp.status).toBe(422);
    const resName = await postCapture({ email: 'ana@ejemplo.com' });
    expect(resName.status).toBe(422);
    expect(((await resName.json()) as { error: string }).error).toMatch(/"name"/);
    // Nada se encoló.
    expect(store.pendingQueueItems(ownerCtx)).toHaveLength(0);
  });

  it('404 sin conector confirmado y 409 con mapeo sin confirmar', async () => {
    // Flags ON pero sin ningún conector.
    const res404 = await postCapture(VALID_FORM);
    expect(res404.status).toBe(404);

    // Conector activo pero sin mapeo confirmado (con connector_id explícito).
    const id = store.createConnector(ownerCtx, {
      name: 'CRM sin mapeo',
      transport: 'http',
      baseUrl: 'https://crm.ejemplo.com/mcp',
      authType: 'none',
      authToken: '',
      toolCallBody: 'jsonrpc',
    });
    store.setConnectorEnabled(ownerCtx, id, true);
    const res409 = await postCapture({ ...VALID_FORM, connector_id: id });
    expect(res409.status).toBe(409);

    const res404b = await postCapture({ ...VALID_FORM, connector_id: 99999 });
    expect(res404b.status).toBe(404);
  });

  it('no es idempotente por payload: cada envío encola un lead nuevo', async () => {
    const connectorId = makeConfirmedConnector(ownerCtx);
    const first = await postCapture(VALID_FORM);
    const second = await postCapture(VALID_FORM);
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(store.listQueue(ownerCtx, connectorId)).toHaveLength(2);
  });

  it('getFeatureOverride refleja el toggle del flag por tenant', () => {
    setFeatureOverride(CAPTURE_FEATURE, true, 'default');
    expect(getFeatureOverride(CAPTURE_FEATURE, 'default')).toBe(true);
    setFeatureOverride(CAPTURE_FEATURE, false, 'default');
    expect(getFeatureOverride(CAPTURE_FEATURE, 'default')).toBe(false);
  });
});

describe('Aviso de lead capturado (CW-143 gate + CW-144 semantica SgChat-primero)', () => {
  const TEST_NOTIFY_TENANT = 'lead-notify-test';
  let notifyCalls: LeadCapturedEmailPayload[] = [];
  let notifyBehavior: (payload: LeadCapturedEmailPayload) => Promise<void> = async () => {};
  let sgchatCalls: LeadNotifySgChatPayload[] = [];
  let sgchatBehavior: (payload: LeadNotifySgChatPayload) => Promise<unknown> = async () => null;

  beforeEach(() => {
    notifyCalls = [];
    notifyBehavior = async () => {};
    sgchatCalls = [];
    // Default: SgChat NO integrado (null) → el camino de tests HTTP ejerce el
    // fallback por email. Los tests de SgChat integrado lo sobreescriben.
    sgchatBehavior = async () => null;
    capture.__setLeadNotifySenderForTest((payload) => {
      notifyCalls.push(payload);
      return notifyBehavior(payload);
    });
    capture.__setLeadNotifySgChatSenderForTest((payload) => {
      sgchatCalls.push(payload);
      return sgchatBehavior(payload);
    });
    db.prepare('DELETE FROM lead_responsibles WHERE tenant_id = ?').run(TEST_NOTIFY_TENANT);
    // Estado default del flag: OFF (fail-closed).
    deleteFeatureOverride(LEAD_NOTIFY_FEATURE, 'default');
  });

  afterAll(() => {
    capture.__setLeadNotifySenderForTest();
    capture.__setLeadNotifySgChatSenderForTest();
    deleteFeatureOverride(LEAD_NOTIFY_FEATURE, 'default');
    db.prepare('DELETE FROM lead_responsibles WHERE tenant_id = ?').run(TEST_NOTIFY_TENANT);
  });

  it('gate: OFF por default (sin override) y fail-closed', () => {
    expect(isLeadNotifyEnabled('default')).toBe(false);
    const parsed = parseCaptureBody(VALID_FORM);
    expect(maybeNotifyLeadCaptured(parsed)).toBe('gated');
    expect(notifyCalls.length).toBe(0);
  });

  it('buildLeadCapturedNotification: payload con name, email, phone, company, source y link', () => {
    const payload = buildLeadCapturedNotification(parseCaptureBody(VALID_FORM));
    expect(payload.event).toBe('lead_captured');
    expect(payload.type).toBe('info');
    expect(payload.title).toContain('Ana Pérez');
    expect(payload.message).toContain('Empresa: Comway SRL');
    expect(payload.message).toContain('Email: ana@ejemplo.com');
    expect(payload.message).toContain('Teléfono: +54 9 11 5555 5555');
    expect(payload.message).toContain('Quiero fibra 600Mb en CABA');
    expect(payload.message).toContain('Fuente: formulario web');
    expect(payload.link).toBe('/admin/integrations/crm');
  });

  it('CW-144: buildLeadCapturedNotification incluye la linea del area', () => {
    const payload = buildLeadCapturedNotification(parseCaptureBody({ ...VALID_FORM, area: 'ventas' }));
    expect(payload.message).toContain('Área: Ventas');
    const sinArea = buildLeadCapturedNotification(parseCaptureBody(VALID_FORM));
    expect(sinArea.message).not.toContain('Área:');
  });

  it('flag OFF = silencioso: captura 202 y no se notifica', async () => {
    makeConfirmedConnector(ownerCtx);
    const res = await postCapture(VALID_FORM);
    expect(res.status).toBe(202);
    await new Promise((r) => setTimeout(r, 20));
    expect(notifyCalls.length).toBe(0);
    expect(sgchatCalls.length).toBe(0);
  });

  it('flag ON = notifica al aceptar/encolar, con el payload del lead', async () => {
    setFeatureOverride(LEAD_NOTIFY_FEATURE, true, 'default');
    makeConfirmedConnector(ownerCtx);
    const res = await postCapture(VALID_FORM);
    expect(res.status).toBe(202);
    await new Promise((r) => setTimeout(r, 20));
    expect(notifyCalls.length).toBe(1);
    expect(notifyCalls[0].event).toBe('lead_captured');
    expect(notifyCalls[0].title).toContain('Ana Pérez');
    expect(notifyCalls[0].message).toContain('ana@ejemplo.com');
    expect(notifyCalls[0].message).toContain('Comway SRL');
  });

  it('flag ON pero la captura se rechaza (404 sin conector): NO notifica', async () => {
    setFeatureOverride(LEAD_NOTIFY_FEATURE, true, 'default');
    // Sin conector confirmado: el lead nunca se acepta.
    const res = await postCapture(VALID_FORM);
    expect(res.status).toBe(404);
    await new Promise((r) => setTimeout(r, 20));
    expect(notifyCalls.length).toBe(0);
  });

  it('fail-open: el notifier falla y la captura igual responde 202', async () => {
    setFeatureOverride(LEAD_NOTIFY_FEATURE, true, 'default');
    notifyBehavior = async () => {
      throw new Error('smtp down');
    };
    makeConfirmedConnector(ownerCtx);
    const res = await postCapture(VALID_FORM);
    expect(res.status).toBe(202);
    await new Promise((r) => setTimeout(r, 20));
    // El intento se registró (fail-open: el error se traga, no rompe nada).
    expect(notifyCalls.length).toBe(1);
    deleteFeatureOverride(LEAD_NOTIFY_FEATURE, 'default');
  });

  it('deliver: error del sender → null, fail-open sin rejection', async () => {
    notifyBehavior = async () => {
      throw new Error('smtp down');
    };
    const outcome = await deliverLeadCapturedNotification(parseCaptureBody(VALID_FORM));
    expect(outcome).toBe(null);
  });

  it('deliver: sender ok → email', async () => {
    const outcome = await deliverLeadCapturedNotification(parseCaptureBody(VALID_FORM));
    expect(outcome).toBe('email');
  });

  // ------------------------------------------------------------------
  // CW-144: SgChat integrado → SOLO chat (nunca duplica por email)
  // ------------------------------------------------------------------

  it('deliver: SgChat integrado (ok) → outcome sgchat y cero emails', async () => {
    sgchatBehavior = async () => ({ ok: true, result: { reply: 'ok' } });
    const outcome = await deliverLeadCapturedNotification(parseCaptureBody(VALID_FORM));
    expect(outcome).toBe('sgchat');
    expect(sgchatCalls.length).toBe(1);
    expect(notifyCalls.length).toBe(0);
    expect(sgchatCalls[0].identityId).toBe(LEAD_NOTIFY_IDENTITY);
    expect(sgchatCalls[0].channel).toBe('leads');
    expect(sgchatCalls[0].message).toContain('Empresa: Comway SRL');
    expect(sgchatCalls[0].message).toContain('Fuente: formulario web');
  });

  it('deliver: SgChat integrado aunque haya responsables del area → sigue sin email', async () => {
    sgchatBehavior = async () => ({ ok: true, result: { reply: 'ok' } });
    createLeadResponsible(TEST_NOTIFY_TENANT, { name: 'Ana Resp', email: 'ana.resp@example.com', areas: ['ventas'] });
    const outcome = await deliverLeadCapturedNotification(
      parseCaptureBody({ ...VALID_FORM, area: 'ventas' }),
      { tenantId: TEST_NOTIFY_TENANT }
    );
    expect(outcome).toBe('sgchat');
    expect(notifyCalls.length).toBe(0);
  });

  // ------------------------------------------------------------------
  // CW-144: fallback email enrutado a responsables activos del area
  // ------------------------------------------------------------------

  it('deliver: sin responsables del area → recipients ausente (cadena global)', async () => {
    const outcome = await deliverLeadCapturedNotification(
      parseCaptureBody({ ...VALID_FORM, area: 'ventas' }),
      { tenantId: TEST_NOTIFY_TENANT }
    );
    expect(outcome).toBe('email');
    expect(notifyCalls.length).toBe(1);
    expect(notifyCalls[0].recipients).toBeUndefined();
  });

  it('deliver: con responsable activo del area → recipients = [email del responsable]', async () => {
    createLeadResponsible(TEST_NOTIFY_TENANT, { name: 'Ana Resp', email: 'ana.resp@example.com', areas: ['ventas'] });
    const outcome = await deliverLeadCapturedNotification(
      parseCaptureBody({ ...VALID_FORM, area: 'ventas' }),
      { tenantId: TEST_NOTIFY_TENANT }
    );
    expect(outcome).toBe('email');
    expect(notifyCalls[0].recipients).toEqual(['ana.resp@example.com']);
  });

  it('deliver: responsable de OTRA area u otro tenant → no recibe (cadena global)', async () => {
    // Mismo area pero otro tenant.
    createLeadResponsible('otro-tenant', { name: 'Otro', email: 'otro@example.com', areas: ['ventas'] });
    // Mismo tenant pero otra area.
    createLeadResponsible(TEST_NOTIFY_TENANT, { name: 'Soporte', email: 'soporte@example.com', areas: ['soporte'] });
    const outcome = await deliverLeadCapturedNotification(
      parseCaptureBody({ ...VALID_FORM, area: 'ventas' }),
      { tenantId: TEST_NOTIFY_TENANT }
    );
    expect(outcome).toBe('email');
    expect(notifyCalls[0].recipients).toBeUndefined();
    db.prepare("DELETE FROM lead_responsibles WHERE tenant_id = 'otro-tenant'").run();
  });

  it('deliver: responsable inactivo del area → ignorado (cadena global)', async () => {
    const created = createLeadResponsible(TEST_NOTIFY_TENANT, { name: 'Inactivo', email: 'inactivo@example.com', areas: ['ventas'], active: false });
    expect(created.active).toBe(0);
    const outcome = await deliverLeadCapturedNotification(
      parseCaptureBody({ ...VALID_FORM, area: 'ventas' }),
      { tenantId: TEST_NOTIFY_TENANT }
    );
    expect(outcome).toBe('email');
    expect(notifyCalls[0].recipients).toBeUndefined();
  });
});
