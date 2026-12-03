/**
 * inbound-notify.ts - Router de aviso para mensajes entrantes (CW-140).
 *
 * Cuando un mensaje/post ENTRANTE de redes cae en la bandeja social del
 * panel, este router decide como avisar (CW-144: revert de la semantica
 * always-inform de CW-143, de vuelta a excluyente):
 *   1. SgChat (Veneia): si la integracion MCP esta enabled + reachable, se
 *      reenvia el resumen del mensaje por chat.send (identity fija
 *      `reteia-inbound-notify`) y NO se manda email. El HITL de chat.send
 *      vive del lado de Veneia.
 *   2. Email (fallback): SOLO si SgChat no esta integrado (sender null) o
 *      fallo, se manda el aviso por email (evento `inbound_message` del
 *      notifier del panel). Destinatarios: responsables ACTIVOS del area del
 *      item (campo opcional `area`, ABM en /admin/responsibles); sin
 *      responsables del area, la cadena global habitual (email_subscriptions
 *      ∪ notification_email_to, via notifyExternal). Nunca silencio: al
 *      menos un camino siempre se intenta.
 *
 * Gates (todo OFF-by-default):
 * - Feature flag `inbound_notify` en feature_overrides (row del tenant gana
 *   sobre la row global ''; sin override = apagado). Toggleable desde
 *   Módulos (grupo engagement).
 *
 * Idempotencia: solo se avisa la PRIMERA vez que se ve un item (dedupe por
 * channel + account_id + external_item_id, misma UNIQUE del upsert de
 * createSocialInboxItem). Como el upsert no distingue insert de update, los
 * callers verifican first-seen ANTES de crear (getSocialInboxItemByExternalId)
 * y pasan `itemDbId` para saltear el SELECT de dedupe; si el router se llama
 * sin `itemDbId`, el chequea existencia el mismo. Un item ya existente nunca
 * re-avisa: reprocesar el webhook es byte-identico.
 *
 * Fail-open absoluto: cualquier error de flag, dedupe, SgChat o email se
 * loguea y se traga; el request HTTP que gatillo el item nunca se rompe ni
 * se retrasa.
 *
 * Puntos cableados (llaman `maybeNotifyInboundItem` DESPUES de persistir):
 * - src/index.ts: webhook POST /webhooks/reteia/inbound (fuente real hoy).
 * - src/social-intel/inbox-fetcher.ts saveInboxItems: punto comun de la
 *   familia fetch (hoy todos los fetchers son placeholders que devuelven [],
 *   queda cableado para cuando se implementen).
 * Los otros callers de createSocialInboxItem (linkedin/twitch/telegram/
 * twitter/tiktok/tiktok-shop) son items de la cola HITL de revision OUTBOUND,
 * no inbound: NO se cablean.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  getFeatureOverride,
  getSocialInboxItemByExternalId,
  getActiveLeadResponsiblesForArea,
} from '../db';
import { getTenantTimezone } from '../time-context';
import { sgchatChatSend } from '../mcp/sgchat';
import { notifyExternal } from '../notifier';
import { logger } from '../logger';

// ============================================================================
// Flag y tipos
// ============================================================================

/**
 * @summary Feature flag del router (toggleable en Módulos, OFF por default).
 */
export const INBOUND_NOTIFY_FEATURE = 'inbound_notify';

/**
 * @summary Item entrante normalizado (entrada minima del router).
 * @description `itemDbId` es opcional: cuando el llamador ya verificó
 * first-seen (o acaba de insertar el row) lo pasa para saltear el SELECT de
 * dedupe. Sin `itemDbId` el router chequea existencia por external id.
 */
export interface InboundNotifyItem {
  channel: string;
  accountId: number;
  externalItemId: string;
  itemType: string;
  authorName?: string | null;
  authorHandle?: string | null;
  content?: string | null;
  url?: string | null;
  itemDbId?: number;
  /** CW-144: area canonica del lead (id de LEAD_AREAS) para enrutar el email de fallback a sus responsables. */
  area?: string;
}

/**
 * @summary Resultado de la decision/despacho del router.
 * - 'gated'   : flag apagado (o error leyendolo): no-op.
 * - 'existing': el item ya existia (no es la primera vez): no-op idempotente.
 * - 'sgchat'  : solo SgChat (integrado y chat.send acepto el reenvio).
 * - 'email'   : solo email (SgChat no integrado o fallo): responsables del
 *               area si los hay, si no la cadena global del notifier.
 * - null      : despacho fire-and-forget lanzado (sin resultado sincrono).
 */
export type InboundNotifyOutcome = 'gated' | 'existing' | 'sgchat' | 'email' | null;

const ITEM_TYPE_LABELS: Record<string, string> = {
  comment: 'comentario',
  mention: 'mención',
  dm: 'mensaje privado',
  review: 'reseña',
};

// ============================================================================
// Gate
// ============================================================================

/**
 * @summary Gate del router: feature flag `inbound_notify` del tenant.
 * @description Mismo resolution order que el resto del panel (row tenant gana
 * sobre row global ''). Fails cerrado: cualquier error de lectura = apagado.
 * @param tenantId - Tenant scope; default 'default' (el inbox social es global).
 */
export function isInboundNotifyEnabled(tenantId = 'default'): boolean {
  try {
    return getFeatureOverride(INBOUND_NOTIFY_FEATURE, tenantId) === true;
  } catch (err: any) {
    logger.error('[inbound-notify] error leyendo feature override (fail-closed):', err?.message || err);
    return false;
  }
}

// ============================================================================
// Senders (inyectables, tests only)
// ============================================================================

export interface InboundSgChatPayload {
  identityId: string;
  message: string;
  channel?: string;
}

export interface InboundEmailPayload {
  event: 'inbound_message';
  type: 'info';
  title: string;
  message: string;
  link?: string;
  /** CW-144: destinatarios explicitos (responsables del area); ausente = cadena global. */
  recipients?: string[];
}

type SgChatSender = (payload: InboundSgChatPayload) => Promise<unknown>;
type EmailSender = (payload: InboundEmailPayload) => Promise<void>;

interface InboundSenders {
  sgchat?: SgChatSender;
  email?: EmailSender;
}

let injectedSenders: InboundSenders = {};

/**
 * @summary Inyecta los senders del router (tests only).
 * @description Mismo patron que `__setOpsTransportForTest` en ops-emitter.ts:
 * sin argumento restaura los defaults (sgchatChatSend + notifyExternal).
 * @param senders - Senders a usar, u omitir para restaurar los defaults.
 */
export function __setInboundSendersForTest(senders?: InboundSenders): void {
  injectedSenders = senders || {};
}

/** Identity fija usada en chat.send (lado Veneia decide el HITL). */
export const INBOUND_NOTIFY_IDENTITY = 'reteia-inbound-notify';

/** Link al inbox social del panel (ruta real: /admin/social-inbox). */
const INBOUND_NOTIFY_LINK = '/admin/social-inbox';

/**
 * @summary Sender SgChat default: chat.send por MCP. Devuelve el
 * McpCallResult (null = integracion apagada/no configurada).
 */
const defaultSgChatSender: SgChatSender = (payload) =>
  sgchatChatSend({
    identity_id: payload.identityId,
    message: payload.message,
    ...(payload.channel ? { channel: payload.channel } : {}),
  });

/** Sender email default: el notifier del panel (evento `inbound_message`). */
const defaultEmailSender: EmailSender = (payload) => notifyExternal(payload);

// ============================================================================
// Mensaje y despacho
// ============================================================================

/**
 * @summary Arma el resumen legible del item entrante (label en tuteo).
 * @description Incluye fecha/hora en la timezone del tenant (getTenantTimezone,
 * mismo helper que usa ops-emitter) y el contenido citado entre comillas.
 */
export function buildInboundNotifyMessage(item: InboundNotifyItem): string {
  const tz = getTenantTimezone();
  const when = new Intl.DateTimeFormat('es-AR', {
    timeZone: tz,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date());
  const typeLabel = ITEM_TYPE_LABELS[item.itemType] || 'mensaje';
  const author = (item.authorName || item.authorHandle || 'alguien').trim();
  const content = (item.content || '').trim();
  const quoted = content ? `:\n"${content.length > 500 ? content.slice(0, 500) + '…' : content}"` : '.';
  return `Nuevo ${typeLabel} de ${author} en ${item.channel} (${when}, ${tz})${quoted}`;
}

/**
 * @summary Entrega el aviso: SgChat primero (integrado), email solo como
 * fallback (CW-144: revert de CW-143, semantica excluyente de CW-140).
 * @description Intento 1: reenvio por chat.send. Si acepta (ok === true), el
 * aviso ya esta entregado y NO se manda email. Intento 2 (SOLO si SgChat no
 * esta integrado — sender null — o fallo): email vía notifyExternal con
 * destinatarios = responsables activos del area del item; sin responsables,
 * cadena global (email_subscriptions ∪ notification_email_to). Fail-open:
 * errores se loguean y no tiran; un fallo completo devuelve null.
 * @returns 'sgchat' si SgChat acepto, 'email' si salio por email, null si
 * ambos caminos fallaron.
 */
export async function deliverInboundNotification(
  item: InboundNotifyItem,
  opts: { tenantId?: string } = {}
): Promise<'sgchat' | 'email' | null> {
  const message = buildInboundNotifyMessage(item);
  const typeLabel = ITEM_TYPE_LABELS[item.itemType] || 'mensaje';

  // Intento 1: SgChat (integrado). Si acepta, no hay email: la integracion
  // es el canal de aviso (y de respuesta, via HITL del lado Veneia).
  try {
    const sgchat = injectedSenders.sgchat || defaultSgChatSender;
    const result: any = await sgchat({
      identityId: INBOUND_NOTIFY_IDENTITY,
      message,
      channel: item.channel,
    });
    if (result && result.ok === true) {
      const out = result.result || {};
      if (out.handoff) {
        logger.info(`[inbound-notify] chat.send devolvió handoff para ${item.channel}:${item.externalItemId} (lado Veneia decide).`);
      }
      if (out.blocked_reason) {
        logger.info(`[inbound-notify] chat.send bloqueado para ${item.channel}:${item.externalItemId}: ${out.blocked_reason}`);
      }
      return 'sgchat';
    }
    if (result && result.ok === false) {
      logger.warn(`[inbound-notify] chat.send falló para ${item.channel}:${item.externalItemId}: ${result.error || 'unknown'} (fallback email).`);
    } else {
      logger.info(`[inbound-notify] SgChat no integrado para ${item.channel}:${item.externalItemId}: se avisa por email.`);
    }
  } catch (err: any) {
    logger.error(`[inbound-notify] error SgChat para ${item.channel}:${item.externalItemId} (fallback email):`, err?.message || err);
  }

  // Intento 2: email (fallback). Destinatarios: responsables activos del
  // area; sin area o sin responsables, la cadena global del notifier.
  const tenantId = opts.tenantId ?? 'default';
  const areaRecipients = item.area
    ? getActiveLeadResponsiblesForArea(item.area, tenantId).map((r) => r.email)
    : [];
  try {
    const email = injectedSenders.email || defaultEmailSender;
    await email({
      event: 'inbound_message',
      type: 'info',
      title: `Nuevo ${typeLabel} en ${item.channel}`,
      message,
      link: INBOUND_NOTIFY_LINK,
      ...(areaRecipients.length ? { recipients: areaRecipients } : {}),
    });
    return 'email';
  } catch (err: any) {
    logger.error(`[inbound-notify] error email para ${item.channel}:${item.externalItemId} (fail-open):`, err?.message || err);
    return null;
  }
}

/**
 * @summary Punto de entrada sincrono para los callers del inbox.
 * @description Orden: flag → dedupe first-seen → despacho fire-and-forget.
 * Con todo apagado no hay costo mas alla de la lectura del flag. Idempotente:
 * un item ya existente nunca re-avisa. Nunca tira ni bloquea al llamador.
 * @param item - Item entrante normalizado.
 * @param opts - tenantId para el gate (default 'default').
 * @returns Outcome sincrono ('gated' | 'existing' | null). 'sgchat'/'email'
 * solo se observan via {@link deliverInboundNotification}.
 */
export function maybeNotifyInboundItem(
  item: InboundNotifyItem,
  opts: { tenantId?: string } = {}
): InboundNotifyOutcome {
  try {
    const tenantId = opts.tenantId ?? 'default';
    if (!isInboundNotifyEnabled(tenantId)) return 'gated';

    // Dedupe first-seen: solo se avisa la primera vez que se ve el item.
    // Mismo criterio que la UNIQUE (channel, account_id, external_item_id)
    // del upsert de createSocialInboxItem.
    if (item.itemDbId === undefined) {
      const existing = getSocialInboxItemByExternalId(item.channel, item.accountId, item.externalItemId);
      if (existing) return 'existing';
    }

    // Fire-and-forget: la entrega nunca retrasa ni rompe al llamador.
    deliverInboundNotification(item, opts).catch((err: any) => {
      logger.error(`[inbound-notify] entrega falló para ${item.channel}:${item.externalItemId} (fail-open):`, err?.message || err);
    });
    return null;
  } catch (err: any) {
    logger.error('[inbound-notify] error interno (fail-open):', err?.message || err);
    return null;
  }
}
