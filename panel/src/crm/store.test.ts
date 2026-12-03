/**
 * store.test.ts - CRUD de conectores CRM genéricos y cola de sync, con vault y aislamiento por tenant.
 */
import { describe, it, expect, beforeEach } from 'bun:test';
import { db } from '../db';
import type { TenantContext } from '../tenant';
import * as store from './store';

const ownerCtx: TenantContext = { tenantId: null, partnerId: null, isOwner: true };
const tenantACtx: TenantContext = { tenantId: 'tenant-a', partnerId: null, isOwner: false };
const tenantBCtx: TenantContext = { tenantId: 'tenant-b', partnerId: null, isOwner: false };

const baseInput = {
  name: 'CRM de prueba',
  transport: 'http' as const,
  baseUrl: 'https://crm.ejemplo.com/mcp',
  authType: 'bearer' as const,
  authToken: 'secreto-super-secreto',
  toolCallBody: 'jsonrpc' as const,
};

beforeEach(() => {
  db.exec('DELETE FROM crm_sync_queue');
  db.exec('DELETE FROM crm_mcp_connectors');
});

describe('store de conectores', () => {
  it('crea, lee, lista, actualiza y elimina', () => {
    const id = store.createConnector(ownerCtx, baseInput);
    const conn = store.getConnector(ownerCtx, id)!;
    expect(conn.name).toBe('CRM de prueba');
    expect(conn.status).toBe('pending');
    expect(conn.mapping_status).toBe('none');
    expect(store.listConnectors(ownerCtx)).toHaveLength(1);

    store.updateConnector(ownerCtx, id, { ...baseInput, name: 'Otro nombre', authToken: 'nuevo-token' });
    expect(store.getConnector(ownerCtx, id)!.name).toBe('Otro nombre');

    store.deleteConnector(ownerCtx, id);
    expect(store.getConnector(ownerCtx, id)).toBeUndefined();
  });

  it('cifra el token: en la base no aparece en claro y se recupera descifrado', () => {
    const id = store.createConnector(ownerCtx, baseInput);
    const raw = db.prepare('SELECT auth_token_encrypted FROM crm_mcp_connectors WHERE id = ?').get(id) as {
      auth_token_encrypted: string;
    };
    expect(raw.auth_token_encrypted).not.toContain('secreto-super-secreto');
    expect(store.connectorPlainToken(store.getConnector(ownerCtx, id)!)).toBe('secreto-super-secreto');
  });

  it('aisla por tenant: el tenant B no ve el conector del tenant A; el owner sí', () => {
    const id = store.createConnector(tenantACtx, baseInput);
    expect(store.getConnector(tenantBCtx, id)).toBeUndefined();
    expect(store.listConnectors(tenantBCtx)).toHaveLength(0);
    expect(store.getConnector(ownerCtx, id)).toBeDefined();
    expect(store.getConnector(tenantACtx, id)!.tenant_id).toBe('tenant-a');
  });

  it('guarda propuesta y confirmación de mapeo', () => {
    const id = store.createConnector(ownerCtx, baseInput);
    store.saveMappingProposal(ownerCtx, id, JSON.stringify({ version: 1 }));
    expect(store.getConnector(ownerCtx, id)!.mapping_status).toBe('proposed');
    store.confirmMapping(ownerCtx, id, JSON.stringify({ version: 1, confirmedAt: 'x' }));
    expect(store.getConnector(ownerCtx, id)!.mapping_status).toBe('confirmed');
  });
});

describe('cola de sync', () => {
  it('encola con idempotencia: la misma clave no duplica', () => {
    const id = store.createConnector(ownerCtx, baseInput);
    const first = store.enqueueItem(ownerCtx, {
      connectorId: id,
      direction: 'push',
      idempotencyKey: 'k-1',
      payload: { email: 'a@b.com' },
    });
    const second = store.enqueueItem(ownerCtx, {
      connectorId: id,
      direction: 'push',
      idempotencyKey: 'k-1',
      payload: { email: 'a@b.com' },
    });
    expect(first.inserted).toBe(true);
    expect(second.inserted).toBe(false);
    expect(store.listQueue(ownerCtx, id)).toHaveLength(1);
  });

  it('marca done / retry / error con intentos y último error visible', () => {
    const id = store.createConnector(ownerCtx, baseInput);
    const { id: itemId } = store.enqueueItem(ownerCtx, {
      connectorId: id,
      direction: 'push',
      idempotencyKey: 'k-2',
      payload: {},
    });
    store.markQueueRetry(itemId!, 1, 'HTTP 500', new Date(Date.now() + 30000).toISOString());
    let item = store.listQueue(ownerCtx, id)[0];
    expect(item.status).toBe('pending');
    expect(item.attempts).toBe(1);
    expect(item.last_error).toBe('HTTP 500');

    store.markQueueDone(itemId!);
    item = store.listQueue(ownerCtx, id)[0];
    expect(item.status).toBe('done');

    store.markQueueError(itemId!, 5, 'agotado');
    item = store.listQueue(ownerCtx, id)[0];
    expect(item.status).toBe('error');
    expect(item.attempts).toBe(5);
  });
});
