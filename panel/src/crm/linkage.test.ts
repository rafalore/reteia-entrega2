/**
 * linkage.test.ts - CRUD de vinculación de clientes (linkage triple), con
 * validaciones y aislamiento por tenant (fail-closed).
 *
 * Contrato: la clave cross-sistema de cliente es ispcube_id (entero, owned
 * por Odoo/ISPCube). Reteia solo referencia; Odoo es read-only mirror.
 */
import { describe, it, expect, beforeEach } from 'bun:test';
import { db } from '../db';
import type { TenantContext } from '../tenant';
import * as store from './store';

const ownerCtx: TenantContext = { tenantId: null, partnerId: null, isOwner: true };
const tenantACtx: TenantContext = { tenantId: 'tenant-a', partnerId: null, isOwner: false };
const tenantBCtx: TenantContext = { tenantId: 'tenant-b', partnerId: null, isOwner: false };

beforeEach(() => {
  db.exec('DELETE FROM crm_client_linkage');
});

describe('vinculación de clientes (linkage triple)', () => {
  it('crea, lee, lista, actualiza y elimina', () => {
    const id = store.createClientLinkage(tenantACtx, {
      sgchatConversationId: 'conv-1',
      ispcubeId: 10234,
      displayLabel: 'Comway SRL',
    });
    const l = store.getClientLinkage(tenantACtx, id)!;
    expect(l.tenant_id).toBe('tenant-a');
    expect(l.sgchat_conversation_id).toBe('conv-1');
    expect(l.ispcube_id).toBe(10234);
    expect(l.display_label).toBe('Comway SRL');
    expect(store.listClientLinkages(tenantACtx)).toHaveLength(1);

    store.updateClientLinkage(tenantACtx, id, {
      sgchatConversationId: 'conv-1b',
      ispcubeId: null,
      displayLabel: 'Comway S.A.',
    });
    const updated = store.getClientLinkage(tenantACtx, id)!;
    expect(updated.sgchat_conversation_id).toBe('conv-1b');
    expect(updated.ispcube_id).toBeNull();
    expect(updated.display_label).toBe('Comway S.A.');

    store.deleteClientLinkage(tenantACtx, id);
    expect(store.getClientLinkage(tenantACtx, id)).toBeUndefined();
  });

  it('permite solo uno de los dos ids cuando el otro está presente', () => {
    const onlySgchat = store.createClientLinkage(tenantACtx, { sgchatConversationId: 'conv-x' });
    expect(store.getClientLinkage(tenantACtx, onlySgchat)!.ispcube_id).toBeNull();
    const onlyIspcube = store.createClientLinkage(tenantACtx, { ispcubeId: 7 });
    expect(store.getClientLinkage(tenantACtx, onlyIspcube)!.sgchat_conversation_id).toBeNull();
  });

  it('rechaza crear/actualizar sin ningún id', () => {
    expect(() => store.createClientLinkage(tenantACtx, { displayLabel: 'Sin ids' })).toThrow(/al menos uno/i);
    const id = store.createClientLinkage(tenantACtx, { ispcubeId: 5 });
    expect(() => store.updateClientLinkage(tenantACtx, id, {})).toThrow(/al menos uno/i);
  });

  it('rechaza ispcube_id que no sea entero positivo', () => {
    expect(() => store.createClientLinkage(tenantACtx, { ispcubeId: 0 })).toThrow(/entero positivo/i);
    expect(() => store.createClientLinkage(tenantACtx, { ispcubeId: -3 })).toThrow(/entero positivo/i);
    expect(() => store.createClientLinkage(tenantACtx, { ispcubeId: 1.5 })).toThrow(/entero positivo/i);
    expect(() => store.createClientLinkage(tenantACtx, { ispcubeId: Number('abc') })).toThrow(/entero positivo/i);
  });

  it('impone UNIQUE parcial por (tenant_id, sgchat_conversation_id)', () => {
    store.createClientLinkage(tenantACtx, { sgchatConversationId: 'conv-dup', ispcubeId: 1 });
    expect(() => store.createClientLinkage(tenantACtx, { sgchatConversationId: 'conv-dup', ispcubeId: 2 })).toThrow();
    // Mismo sgchat en otro tenant sí se permite; NULL no choca nunca.
    expect(() => store.createClientLinkage(tenantBCtx, { sgchatConversationId: 'conv-dup', ispcubeId: 3 })).not.toThrow();
    store.createClientLinkage(tenantACtx, { ispcubeId: 9 });
    store.createClientLinkage(tenantACtx, { ispcubeId: 10 });
    expect(store.listClientLinkages(tenantACtx)).toHaveLength(3);
    expect(store.listClientLinkages(tenantBCtx)).toHaveLength(1);
  });

  it('aisla por tenant: el tenant B no ve, lee, actualiza ni borra lo del A; el owner sí ve', () => {
    const id = store.createClientLinkage(tenantACtx, { sgchatConversationId: 'conv-a', ispcubeId: 42 });
    expect(store.getClientLinkage(tenantBCtx, id)).toBeUndefined();
    expect(store.listClientLinkages(tenantBCtx)).toHaveLength(0);

    store.updateClientLinkage(tenantBCtx, id, { ispcubeId: 99, displayLabel: 'intento cross-tenant' });
    expect(store.getClientLinkage(ownerCtx, id)!.display_label).toBeNull();
    expect(store.getClientLinkage(ownerCtx, id)!.ispcube_id).toBe(42);

    store.deleteClientLinkage(tenantBCtx, id);
    expect(store.getClientLinkage(tenantACtx, id)).toBeDefined();

    expect(store.getClientLinkage(ownerCtx, id)).toBeDefined();
    expect(store.listClientLinkages(ownerCtx).some((l) => l.id === id)).toBe(true);
  });
});
