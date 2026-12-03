/**
 * inbound-notify.test.ts - Test suite del router de avisos de mensajes
 * entrantes (CW-140, semantica revertida CW-144: SgChat primero, email solo
 * como fallback cuando SgChat no esta integrado).
 *
 * Cubre:
 *   - Gate OFF-by-default: sin override del feature `inbound_notify` no se
 *     llama a ningún sender (byte-identico, no-op).
 *   - Flag global y per-tenant (row del tenant gana sobre la global).
 *   - Entrega CW-144: con SgChat integrado el outcome es 'sgchat' (SOLO chat,
 *     nunca duplica por email); sin SgChat (null) / SgChat !ok / throw →
 *     'email' (fallback a responsables del área o cadena global).
 *   - Fail-open: ambos senders fallan → null, sin unhandled rejection.
 *   - Idempotencia: item ya existente (por external id) → 'existing', sin
 *     sender; first-seen con itemDbId → despacha.
 *
 * Corre contra la DB default del panel (mismo patrón que ops-emitter.test.ts):
 * inyecta los senders (nada de red) y restaura feature_overrides + inbox rows.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';

import {
  INBOUND_NOTIFY_FEATURE,
  INBOUND_NOTIFY_IDENTITY,
  isInboundNotifyEnabled,
  buildInboundNotifyMessage,
  deliverInboundNotification,
  maybeNotifyInboundItem,
  __setInboundSendersForTest,
  type InboundNotifyItem,
  type InboundEmailPayload,
  type InboundSgChatPayload,
} from './inbound-notify';
import { getTenantTimezone } from '../time-context';

type DbModule = typeof import('../db');

let dbMod: DbModule;

const TEST_CHANNEL = 'inbound-notify-test';
const OTHER_TENANT = 'inbound-notify-test-tenant';
const TOUCHED_SCOPES: (string | undefined)[] = [undefined, OTHER_TENANT];

let sgchatCalls: InboundSgChatPayload[] = [];
let emailCalls: InboundEmailPayload[] = [];
let sgchatBehavior: (payload: InboundSgChatPayload) => Promise<unknown> = async () => ({ ok: true, result: { reply: 'ok' } });
let emailBehavior: (payload: InboundEmailPayload) => Promise<void> = async () => {};

function makeItem(overrides: Partial<InboundNotifyItem> = {}): InboundNotifyItem {
  return {
    channel: TEST_CHANNEL,
    accountId: 1,
    externalItemId: `ext-${Math.random().toString(36).slice(2)}`,
    itemType: 'comment',
    authorName: 'María Pérez',
    authorHandle: '@mariap',
    content: 'Hola, quiero info del servicio',
    url: 'https://example.com/post/1',
    ...overrides,
  };
}

function insertInboxRow(item: InboundNotifyItem): void {
  dbMod.createSocialInboxItem({
    channel: item.channel,
    account_id: item.accountId,
    external_item_id: item.externalItemId,
    item_type: (item.itemType as 'comment') || 'comment',
    author_name: item.authorName ?? null,
    author_handle: item.authorHandle ?? null,
    content: item.content ?? null,
    url: item.url ?? null,
    status: 'unread',
    replied_with_publication_id: null,
    raw_json: null,
    sentiment: null,
    priority: null,
    suggested_reply: null,
  });
}

describe('inbound-notify (CW-140)', () => {
  beforeAll(async () => {
    dbMod = await import('../db');
    for (const scope of TOUCHED_SCOPES) {
      dbMod.deleteFeatureOverride(INBOUND_NOTIFY_FEATURE, scope);
    }
    __setInboundSendersForTest({
      sgchat: (payload) => {
        sgchatCalls.push(payload);
        return sgchatBehavior(payload);
      },
      email: (payload) => {
        emailCalls.push(payload);
        return emailBehavior(payload);
      },
    });
  });

  beforeEach(() => {
    sgchatCalls = [];
    emailCalls = [];
    sgchatBehavior = async () => ({ ok: true, result: { reply: 'ok' } });
    emailBehavior = async () => {};
  });

  afterAll(async () => {
    __setInboundSendersForTest();
    for (const scope of TOUCHED_SCOPES) {
      dbMod.deleteFeatureOverride(INBOUND_NOTIFY_FEATURE, scope);
    }
    dbMod.db.prepare('DELETE FROM social_inbox_items WHERE channel = ?').run(TEST_CHANNEL);
  });

  // ------------------------------------------------------------------
  // Gate
  // ------------------------------------------------------------------

  it('gate: OFF por default (sin override) y fail-closed', () => {
    expect(isInboundNotifyEnabled('default')).toBe(false);
    const outcome = maybeNotifyInboundItem(makeItem());
    expect(outcome).toBe('gated');
    expect(sgchatCalls.length).toBe(0);
    expect(emailCalls.length).toBe(0);
  });

  it('gate: override global prende; row del tenant gana sobre la global', () => {
    dbMod.setFeatureOverride(INBOUND_NOTIFY_FEATURE, true);
    expect(isInboundNotifyEnabled('default')).toBe(true);
    // Tenant-specific OFF sobre global ON: ese tenant queda apagado.
    dbMod.setFeatureOverride(INBOUND_NOTIFY_FEATURE, false, OTHER_TENANT);
    expect(isInboundNotifyEnabled(OTHER_TENANT)).toBe(false);
    expect(isInboundNotifyEnabled('default')).toBe(true);
    dbMod.deleteFeatureOverride(INBOUND_NOTIFY_FEATURE, OTHER_TENANT);
    // Tenant-specific ON sobre global OFF: solo ese tenant prende.
    dbMod.deleteFeatureOverride(INBOUND_NOTIFY_FEATURE, undefined);
    expect(isInboundNotifyEnabled('default')).toBe(false);
    dbMod.setFeatureOverride(INBOUND_NOTIFY_FEATURE, true, OTHER_TENANT);
    expect(isInboundNotifyEnabled(OTHER_TENANT)).toBe(true);
    expect(isInboundNotifyEnabled('default')).toBe(false);
    dbMod.deleteFeatureOverride(INBOUND_NOTIFY_FEATURE, OTHER_TENANT);
  });

  it('maybeNotify: flag ON despacha fire-and-forget (null) y llama al sender', async () => {
    dbMod.setFeatureOverride(INBOUND_NOTIFY_FEATURE, true);
    const item = makeItem();
    const outcome = maybeNotifyInboundItem(item);
    expect(outcome).toBe(null);
    await new Promise((r) => setTimeout(r, 20));
    // CW-144: SgChat integrado → SOLO chat, nunca duplica por email.
    expect(sgchatCalls.length).toBe(1);
    expect(emailCalls.length).toBe(0);
    expect(sgchatCalls[0].identityId).toBe(INBOUND_NOTIFY_IDENTITY);
    expect(sgchatCalls[0].channel).toBe(TEST_CHANNEL);
    expect(sgchatCalls[0].message).toContain('comentario');
    expect(sgchatCalls[0].message).toContain('María Pérez');
    expect(sgchatCalls[0].message).toContain('Hola, quiero info del servicio');
    dbMod.deleteFeatureOverride(INBOUND_NOTIFY_FEATURE, undefined);
  });

  // ------------------------------------------------------------------
  // Entrega: SgChat primero, email solo como fallback (CW-144)
  // ------------------------------------------------------------------

  it('deliver: con SgChat integrado el aviso va SOLO por el chat (outcome sgchat)', async () => {
    const item = makeItem({ itemType: 'mention' });
    const outcome = await deliverInboundNotification(item);
    expect(outcome).toBe('sgchat');
    expect(sgchatCalls.length).toBe(1);
    expect(emailCalls.length).toBe(0);
    expect(sgchatCalls[0].identityId).toBe(INBOUND_NOTIFY_IDENTITY);
    expect(sgchatCalls[0].message).toContain('mención');
    expect(sgchatCalls[0].message).toContain(TEST_CHANNEL);
    expect(sgchatCalls[0].message).toContain(item.content!);
    // Contexto temporal del tenant: la timezone del tenant tras la fecha.
    const tz = getTenantTimezone();
    expect(sgchatCalls[0].message).toContain(`, ${tz})`);
  });

  // ------------------------------------------------------------------
  // SgChat no disponible: fallback por email (CW-144)
  // ------------------------------------------------------------------

  it('deliver: SgChat null (integración apagada) → solo email', async () => {
    sgchatBehavior = async () => null;
    const item = makeItem({ itemType: 'dm' });
    const outcome = await deliverInboundNotification(item);
    expect(outcome).toBe('email');
    expect(emailCalls.length).toBe(1);
    expect(sgchatCalls.length).toBe(1); // intento SgChat registrado, devolvió null
    const mail = emailCalls[0];
    expect(mail.event).toBe('inbound_message');
    expect(mail.type).toBe('info');
    expect(mail.title).toContain('mensaje privado');
    expect(mail.title).toContain(TEST_CHANNEL);
    expect(mail.message).toContain(item.content!);
    expect(mail.link).toBe('/admin/social-inbox');
  });

  it('deliver: SgChat !ok (error MCP) → solo email', async () => {
    sgchatBehavior = async () => ({ ok: false, error: 'timeout' });
    const outcome = await deliverInboundNotification(makeItem());
    expect(outcome).toBe('email');
    expect(emailCalls.length).toBe(1);
  });

  it('deliver: SgChat throw (unreachable) → solo email', async () => {
    sgchatBehavior = async () => {
      throw new Error('ECONNREFUSED');
    };
    const outcome = await deliverInboundNotification(makeItem());
    expect(outcome).toBe('email');
    expect(emailCalls.length).toBe(1);
  });

  it('deliver: ambos fallan → null, fail-open sin rejection', async () => {
    sgchatBehavior = async () => {
      throw new Error('down');
    };
    emailBehavior = async () => {
      throw new Error('smtp down');
    };
    const outcome = await deliverInboundNotification(makeItem());
    expect(outcome).toBe(null);
    // Restaurar comportamientos default para los tests siguientes.
    sgchatBehavior = async () => ({ ok: true, result: { reply: 'ok' } });
    emailBehavior = async () => {};
  });

  it('recipients: el email delega en notifyExternal (evento inbound_message, link al inbox)', async () => {
    sgchatBehavior = async () => null;
    const outcome = await deliverInboundNotification(makeItem({ itemType: 'review' }));
    expect(outcome).toBe('email');
    const mail = emailCalls[0];
    expect(mail.event).toBe('inbound_message');
    expect(mail.link).toBe('/admin/social-inbox');
    expect(mail.message).toContain('reseña');
  });

  // ------------------------------------------------------------------
  // Idempotencia
  // ------------------------------------------------------------------

  it('idempotencia: item ya existente (sin itemDbId) → existing, sin sender', () => {
    const item = makeItem();
    insertInboxRow(item);
    dbMod.setFeatureOverride(INBOUND_NOTIFY_FEATURE, true);
    const outcome = maybeNotifyInboundItem(item); // sin itemDbId: chequea dedupe
    expect(outcome).toBe('existing');
    expect(sgchatCalls.length).toBe(0);
    expect(emailCalls.length).toBe(0);
    dbMod.deleteFeatureOverride(INBOUND_NOTIFY_FEATURE, undefined);
  });

  it('idempotencia: item desconocido (sin itemDbId) → despacha (first-seen)', async () => {
    dbMod.setFeatureOverride(INBOUND_NOTIFY_FEATURE, true);
    const outcome = maybeNotifyInboundItem(makeItem());
    expect(outcome).toBe(null);
    await new Promise((r) => setTimeout(r, 20));
    expect(sgchatCalls.length).toBe(1);
    dbMod.deleteFeatureOverride(INBOUND_NOTIFY_FEATURE, undefined);
  });

  // ------------------------------------------------------------------
  // Mensaje
  // ------------------------------------------------------------------

  it('buildInboundNotifyMessage: label por item_type y cita el contenido', () => {
    const msg = buildInboundNotifyMessage(makeItem({ itemType: 'review', content: 'Excelente atención' }));
    expect(msg).toContain('reseña');
    expect(msg).toContain('"Excelente atención"');
    expect(msg).toContain(TEST_CHANNEL);
    const dmMsg = buildInboundNotifyMessage(makeItem({ itemType: 'dm' }));
    expect(dmMsg).toContain('mensaje privado');
  });
});
