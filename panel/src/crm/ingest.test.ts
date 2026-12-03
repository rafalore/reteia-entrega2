/**
 * ingest.test.ts - Ingest M2M de leads (contrato canonical v1):
 * auth por X-Reteia-Api-Key (key cifrada por tenant), validación 422 del
 * payload, enqueue con y sin external_id, idempotencia por external_id,
 * flag OFF = 403, scoping por tenant y upsert de linkage triple.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';
import { Hono } from 'hono';
import { db, setFeatureOverride } from '../db';
import type { TenantContext } from '../tenant';
import * as store from './store';
import * as service from './service';
import { registerCrmIngestRoute } from './routes';

const ownerCtx: TenantContext = { tenantId: null, partnerId: null, isOwner: true };
const tenantACtx: TenantContext = { tenantId: 'tenant-a', partnerId: null, isOwner: false };
const tenantBCtx: TenantContext = { tenantId: 'tenant-b', partnerId: null, isOwner: false };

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
  setFeatureOverride(service.CRM_GENERIC_FEATURE, true, 'default');
  setFeatureOverride(service.CRM_GENERIC_FEATURE, true, 'tenant-a');
  setFeatureOverride(service.CRM_GENERIC_FEATURE, true, 'tenant-b');
  app = new Hono();
  registerCrmIngestRoute(app);
});

/** Crea una key activa para el tenant y devuelve el plaintext (reveal-once). */
function makeKey(ctx: TenantContext): string {
  const plaintext = store.generateIngestApiKeyPlaintext();
  store.createIngestApiKey(ctx, plaintext, 1);
  return plaintext;
}

/** Crea un conector activo con mapeo confirmado para el tenant. */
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

function postIngest(apiKey: string | undefined, body: unknown, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { 'Content-Type': 'application/json', ...headers };
  if (apiKey !== undefined) h['X-Reteia-Api-Key'] = apiKey;
  return app.request('/api/v1/crm/leads/ingest', {
    method: 'POST',
    headers: h,
    body: JSON.stringify(body),
  });
}

const VALID_LEAD = {
  title: 'Consulta por fibra 600Mb',
  contact_name: 'Ana Pérez',
  email: 'ana@ejemplo.com',
  source: 'sgchat',
  score: 80,
  kind: 'lead',
  external_id: 'sgchat:uuid-1',
};

describe('auth por API key', () => {
  it('401 sin header X-Reteia-Api-Key', async () => {
    makeConfirmedConnector(ownerCtx);
    const res = await postIngest(undefined, VALID_LEAD);
    expect(res.status).toBe(401);
    const json = (await res.json()) as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).toMatch(/X-Reteia-Api-Key/);
  });

  it('401 con key inválida y con key revocada', async () => {
    makeConfirmedConnector(ownerCtx);
    const resInvalid = await postIngest('rl_no_existe', VALID_LEAD);
    expect(resInvalid.status).toBe(401);

    const plaintext = makeKey(ownerCtx);
    store.revokeAllActiveIngestApiKeys(ownerCtx);
    const resRevoked = await postIngest(plaintext, VALID_LEAD);
    expect(resRevoked.status).toBe(401);
  });

  it('202 con key válida y refresca last_used_at', async () => {
    const connectorId = makeConfirmedConnector(ownerCtx);
    const plaintext = makeKey(ownerCtx);
    const res = await postIngest(plaintext, { ...VALID_LEAD, connector_id: connectorId });
    expect(res.status).toBe(202);
    const json = (await res.json()) as { ok: boolean; queued: boolean; idempotency_key: string };
    expect(json.ok).toBe(true);
    expect(json.queued).toBe(true);
    expect(json.idempotency_key).toBeTruthy();
    expect(store.listQueue(ownerCtx, connectorId)).toHaveLength(1);
    const active = store.getActiveIngestApiKey(ownerCtx)!;
    expect(active.last_used_at).toBeTruthy();
  });
});

describe('validación del payload (422)', () => {
  it('rechaza sin title, con detalle en español', async () => {
    makeConfirmedConnector(ownerCtx);
    const key = makeKey(ownerCtx);
    const res = await postIngest(key, { contact_name: 'Ana', score: 50 });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toMatch(/title/);
  });

  it('rechaza score fuera de 0..100', async () => {
    makeConfirmedConnector(ownerCtx);
    const key = makeKey(ownerCtx);
    for (const score of [-1, 101, 'alta']) {
      const res = await postIngest(key, { ...VALID_LEAD, score });
      expect(res.status).toBe(422);
      expect(((await res.json()) as { error: string }).error).toMatch(/score/);
    }
  });

  it('rechaza kind fuera del enum', async () => {
    makeConfirmedConnector(ownerCtx);
    const key = makeKey(ownerCtx);
    const res = await postIngest(key, { ...VALID_LEAD, kind: 'deal' });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toMatch(/kind/);
  });

  it('rechaza email inválido e ispcube_id no entero', async () => {
    makeConfirmedConnector(ownerCtx);
    const key = makeKey(ownerCtx);
    const resEmail = await postIngest(key, { ...VALID_LEAD, email: 'no-es-email' });
    expect(resEmail.status).toBe(422);
    const resIsp = await postIngest(key, { ...VALID_LEAD, ispcube_id: 'abc' });
    expect(resIsp.status).toBe(422);
    expect(((await resIsp.json()) as { error: string }).error).toMatch(/ispcube_id/);
  });
});

describe('enqueue e idempotencia', () => {
  it('usa el conector por defecto cuando no viene connector_id', async () => {
    const connectorId = makeConfirmedConnector(ownerCtx);
    const key = makeKey(ownerCtx);
    const res = await postIngest(key, VALID_LEAD);
    expect(res.status).toBe(202);
    expect(store.listQueue(ownerCtx, connectorId)).toHaveLength(1);
    const item = store.listQueue(ownerCtx, connectorId)[0];
    const payload = JSON.parse(item.payload) as Record<string, unknown>;
    expect(payload.external_id).toBe('sgchat:uuid-1');
    expect(payload.kind).toBe('lead');
    expect(payload.nombre).toBe('Ana Pérez');
  });

  it('mismo external_id dos veces = 1 ítem (200 idempotente la 2da)', async () => {
    const connectorId = makeConfirmedConnector(ownerCtx);
    const key = makeKey(ownerCtx);
    const first = await postIngest(key, VALID_LEAD);
    expect(first.status).toBe(202);
    const second = await postIngest(key, { ...VALID_LEAD, notes: 'cambiado' });
    expect(second.status).toBe(200);
    const json = (await second.json()) as { ok: boolean; queued: boolean; duplicate: boolean };
    expect(json.ok).toBe(true);
    expect(json.queued).toBe(false);
    expect(json.duplicate).toBe(true);
    expect(store.listQueue(ownerCtx, connectorId)).toHaveLength(1);
  });

  it('sin external_id encola igual (id interno generado)', async () => {
    const connectorId = makeConfirmedConnector(ownerCtx);
    const key = makeKey(ownerCtx);
    const { external_id, ...withoutExt } = VALID_LEAD;
    const res = await postIngest(key, withoutExt);
    expect(res.status).toBe(202);
    const item = store.listQueue(ownerCtx, connectorId)[0];
    const payload = JSON.parse(item.payload) as { id: string; external_id?: string };
    expect(payload.id).toBeTruthy();
    expect(payload.external_id).toBeUndefined();
  });

  it('409 si el mapeo del conector no está confirmado y 404 si no existe', async () => {
    const key = makeKey(ownerCtx);
    const id = store.createConnector(ownerCtx, {
      name: 'CRM sin mapeo',
      transport: 'http',
      baseUrl: 'https://crm.ejemplo.com/mcp',
      authType: 'none',
      authToken: '',
      toolCallBody: 'jsonrpc',
    });
    store.setConnectorEnabled(ownerCtx, id, true);
    const res409 = await postIngest(key, { ...VALID_LEAD, connector_id: id });
    expect(res409.status).toBe(409);
    const res404 = await postIngest(key, { ...VALID_LEAD, connector_id: 99999 });
    expect(res404.status).toBe(404);
  });
});

describe('feature flag y scoping por tenant', () => {
  it('403 cuando el flag está apagado para el tenant de la key', async () => {
    makeConfirmedConnector(ownerCtx);
    const key = makeKey(ownerCtx);
    setFeatureOverride(service.CRM_GENERIC_FEATURE, false, 'default');
    const res = await postIngest(key, VALID_LEAD);
    expect(res.status).toBe(403);
  });

  it('la key de un tenant no encola en el conector de otro tenant', async () => {
    const connectorB = makeConfirmedConnector(tenantBCtx);
    const keyA = makeKey(tenantACtx);
    const res = await postIngest(keyA, { ...VALID_LEAD, connector_id: connectorB });
    expect(res.status).toBe(404);
    // Conteo via store (listQueue/pendingQueueItems filtran por tenant): ningun
    // tenant recibio el lead encolado.
    expect(store.listQueue(tenantBCtx, connectorB)).toHaveLength(0);
    expect(store.pendingQueueItems(tenantBCtx)).toHaveLength(0);
    expect(store.pendingQueueItems(tenantACtx)).toHaveLength(0);
  });

  it('una sola key activa por tenant: regenerar desactiva la anterior', async () => {
    const first = store.generateIngestApiKeyPlaintext();
    store.createIngestApiKey(tenantACtx, first, 1);
    store.revokeAllActiveIngestApiKeys(tenantACtx);
    const second = store.generateIngestApiKeyPlaintext();
    store.createIngestApiKey(tenantACtx, second, 1);

    const active = store.getActiveIngestApiKey(tenantACtx)!;
    expect(store.ingestKeyPlaintext(active)).toBe(second);

    // La key vieja ya no verifica; la nueva sí y resuelve el tenant correcto.
    expect(store.verifyIngestApiKey(first)).toBeUndefined();
    const verified = store.verifyIngestApiKey(second)!;
    expect(verified.tenant_id).toBe('tenant-a');
  });
});

describe('linkage triple vía ingest', () => {
  it('upsert: crea con ispcube_id + sgchat y actualiza sin duplicar', async () => {
    makeConfirmedConnector(ownerCtx);
    const key = makeKey(ownerCtx);
    const res1 = await postIngest(key, { ...VALID_LEAD, ispcube_id: 10234, sgchat_conversation_id: 'conv-1' });
    expect(res1.status).toBe(202);
    const linkages = store.listClientLinkages(ownerCtx);
    expect(linkages).toHaveLength(1);
    expect(linkages[0].ispcube_id).toBe(10234);
    expect(linkages[0].display_label).toBe('Ana Pérez');

    // Segundo lead, misma conversación: actualiza el ispcube, no duplica.
    const res2 = await postIngest(key, {
      title: 'Otra consulta',
      external_id: 'sgchat:uuid-2',
      ispcube_id: 10299,
      sgchat_conversation_id: 'conv-1',
    });
    expect(res2.status).toBe(202);
    const after = store.listClientLinkages(ownerCtx);
    expect(after).toHaveLength(1);
    expect(after[0].ispcube_id).toBe(10299);
  });

  it('sin ids de linkage no toca crm_client_linkage', async () => {
    makeConfirmedConnector(ownerCtx);
    const key = makeKey(ownerCtx);
    await postIngest(key, VALID_LEAD);
    expect(store.listClientLinkages(ownerCtx)).toHaveLength(0);
  });
});
