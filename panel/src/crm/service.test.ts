/**
 * service.test.ts - Servicio CRM genérico vía MCP con fetch mockeado:
 * test de conexión (initialize + tools/list), propuesta de mapeo, push idempotente
 * con backoff, y no-op sin flag o sin mapeo confirmado.
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { db, setFeatureOverride } from '../db';
import type { TenantContext } from '../tenant';
import * as store from './store';
import * as service from './service';
import { isMappingConfirmed } from './matching';

const ownerCtx: TenantContext = { tenantId: null, partnerId: null, isOwner: true };

const TOOLS = [
  {
    name: 'list_leads',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } } },
  },
  {
    name: 'create_lead',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
        lead_score: { type: 'number' },
        source: { type: 'string' },
      },
      required: ['email'],
    },
  },
];

let originalFetch: typeof fetch;
let callLog: { url: string; body: any }[];
let callBehavior: 'ok' | 'fail' | 'fail-once';

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  db.exec('DELETE FROM crm_sync_queue');
  db.exec('DELETE FROM crm_mcp_connectors');
  setFeatureOverride(service.CRM_GENERIC_FEATURE, true, 'default');
  callLog = [];
  callBehavior = 'ok';
  let failOnceRemaining = 0;
  originalFetch = globalThis.fetch;
  // @ts-ignore
  globalThis.fetch = async (url: any, init: any) => {
    const body = JSON.parse(String(init?.body ?? '{}'));
    callLog.push({ url: String(url), body });
    if (callBehavior === 'fail') return jsonResponse(500, { error: 'boom' });
    const method = body.method ?? (String(url).endsWith('tools/call') ? 'tools/call' : '');
    if (method === 'initialize') {
      return jsonResponse(200, { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2024-11-05', capabilities: {} } });
    }
    if (method === 'tools/list') {
      return jsonResponse(200, { jsonrpc: '2.0', id: 2, result: { tools: TOOLS } });
    }
    if (method === 'tools/call') {
      if (callBehavior === 'fail-once' && failOnceRemaining > 0) {
        failOnceRemaining -= 1;
        return jsonResponse(500, { error: 'boom temporal' });
      }
      return jsonResponse(200, { jsonrpc: '2.0', id: 3, result: { created: true } });
    }
    return jsonResponse(404, { error: 'not found' });
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function createTestConnector(): number {
  return store.createConnector(ownerCtx, {
    name: 'CRM mock',
    transport: 'http',
    baseUrl: 'https://crm.ejemplo.com/mcp',
    authType: 'bearer',
    authToken: 'token-123',
    toolCallBody: 'jsonrpc',
  });
}

describe('testConnectorConnection', () => {
  it('ejecuta initialize + tools/list y guarda estado connected', async () => {
    const id = createTestConnector();
    const outcome = await service.testConnectorConnection(ownerCtx, id);
    expect(outcome.ok).toBe(true);
    expect(outcome.protocolVersion).toBe('2024-11-05');
    expect(outcome.toolsCount).toBe(2);
    const conn = store.getConnector(ownerCtx, id)!;
    expect(conn.status).toBe('connected');
    expect(conn.protocol_version).toBe('2024-11-05');
    expect(conn.last_error).toBeNull();
    expect(callLog.map((c) => c.body.method)).toEqual(['initialize', 'tools/list']);
  });

  it('con HTTP 500 marca error y guarda el mensaje', async () => {
    callBehavior = 'fail';
    const id = createTestConnector();
    const outcome = await service.testConnectorConnection(ownerCtx, id);
    expect(outcome.ok).toBe(false);
    const conn = store.getConnector(ownerCtx, id)!;
    expect(conn.status).toBe('error');
    expect(conn.last_error).toContain('500');
  });
});

describe('generateMappingProposal', () => {
  it('guarda la propuesta con estado proposed (nunca decidido)', async () => {
    const id = createTestConnector();
    const proposal = await service.generateMappingProposal(ownerCtx, id);
    expect(proposal.entities.find((e) => e.entity === 'lead')!.writeTool).toBe('create_lead');
    const conn = store.getConnector(ownerCtx, id)!;
    expect(conn.mapping_status).toBe('proposed');
    expect(isMappingConfirmed(service.getMapping(conn)!)).toBe(false);
  });
});

describe('push de leads (sync acotada)', () => {
  async function readyConnector(): Promise<number> {
    const id = createTestConnector();
    store.setConnectorEnabled(ownerCtx, id, true);
    const proposal = await service.generateMappingProposal(ownerCtx, id);
    service.confirmMapping(ownerCtx, id, proposal);
    return id;
  }

  it('ejecuta la tool de escritura con el payload mapeado', async () => {
    const id = await readyConnector();
    service.enqueueQualifiedLead(ownerCtx, id, {
      id: 'lead-1',
      nombre: 'Ana',
      email: 'ana@ejemplo.com',
      score: 90,
    });
    const counts = await service.processQueue(ownerCtx);
    expect(counts.done).toBe(1);
    const call = callLog.find((c) => c.body.method === 'tools/call');
    expect(call).toBeDefined();
    expect(call!.body.params.name).toBe('create_lead');
    expect(call!.body.params.arguments).toEqual({
      name: 'Ana',
      email: 'ana@ejemplo.com',
      lead_score: 90,
    });
    expect(store.listQueue(ownerCtx, id)[0].status).toBe('done');
  });

  it('no duplica: la idempotency key es estable por tenant + conector + lead', async () => {
    const id = await readyConnector();
    const lead = { id: 'lead-1', email: 'a@b.com' };
    const first = service.enqueueQualifiedLead(ownerCtx, id, lead);
    const second = service.enqueueQualifiedLead(ownerCtx, id, lead);
    expect(first.inserted).toBe(true);
    expect(second.inserted).toBe(false);
    expect(first.idempotencyKey).toBe(second.idempotencyKey);
    const counts = await service.processQueue(ownerCtx);
    expect(counts.done).toBe(1);
  });

  it('reintenta con backoff tras un error y agota a los 5 intentos', async () => {
    const id = await readyConnector();
    service.enqueueQualifiedLead(ownerCtx, id, { id: 'lead-9', email: 'x@y.com' });
    callBehavior = 'fail';
    let counts = await service.processQueue(ownerCtx);
    expect(counts.retry).toBe(1);
    let item = store.listQueue(ownerCtx, id)[0];
    expect(item.attempts).toBe(1);
    expect(item.status).toBe('pending');
    expect(item.next_retry_at).toBeTruthy();

    // Fuerza los reintentos restantes.
    for (let i = 0; i < 4; i++) {
      db.prepare(`UPDATE crm_sync_queue SET next_retry_at = NULL WHERE id = ?`).run(item.id);
      counts = await service.processQueue(ownerCtx);
    }
    item = store.listQueue(ownerCtx, id)[0];
    expect(item.status).toBe('error');
    expect(item.attempts).toBe(5);
    expect(item.last_error).toContain('500');

    // Con el servidor sano de nuevo, el ítem en error no se reejecuta solo.
    callBehavior = 'ok';
    db.prepare(`UPDATE crm_sync_queue SET next_retry_at = NULL WHERE id = ?`).run(item.id);
    counts = await service.processQueue(ownerCtx);
    expect(counts.done).toBe(0);
  });

  it('no-op con el feature flag apagado', async () => {
    const id = await readyConnector();
    service.enqueueQualifiedLead(ownerCtx, id, { id: 'lead-2', email: 'a@b.com' });
    setFeatureOverride(service.CRM_GENERIC_FEATURE, false, 'default');
    const counts = await service.processQueue(ownerCtx);
    expect(counts.skipped).toBe(1);
    expect(callLog.some((c) => c.body.method === 'tools/call')).toBe(false);
  });

  it('no-op sin mapeo confirmado', async () => {
    const id = createTestConnector();
    store.setConnectorEnabled(ownerCtx, id, true);
    await service.generateMappingProposal(ownerCtx, id); // queda 'proposed'
    service.enqueueQualifiedLead(ownerCtx, id, { id: 'lead-3', email: 'a@b.com' });
    const counts = await service.processQueue(ownerCtx);
    expect(counts.skipped).toBe(1);
    expect(callLog.some((c) => c.body.method === 'tools/call')).toBe(false);
  });
});

describe('runSampleRead', () => {
  it('lee un registro de muestra con la tool de lectura mapeada', async () => {
    const id = createTestConnector();
    const proposal = await service.generateMappingProposal(ownerCtx, id);
    service.confirmMapping(ownerCtx, id, proposal);
    const sample = await service.runSampleRead(ownerCtx, id);
    expect(sample.ok).toBe(true);
    expect(sample.tool).toBe('list_leads');
  });
});
