// Captura web de leads: endpoint PÚBLICO y anónimo para formularios de la
// landing. Traduce el payload simple de un formulario web (name*, email, phone,
// company, message, area) a un CanonicalLead de fuente 'web' y lo encola en la
// misma cola idempotente que el ingest M2M. Aviso (CW-144): si el flag
// `lead_notify` está ON para el tenant owner, después de encolar avisa
// intentando SgChat primero (chat integrado del sitio); solo si SgChat no
// está integrado o falla, manda email vía el notifier del panel (evento
// `lead_captured`) a los responsables del área del lead, o a la cadena
// global si no hay responsables activos del área. El aviso es opcional y
// fail-open — la captura nunca se rompe por una notificación.
//
// Honeypot anti-bots: el campo 'website' (o 'url') tiene que venir vacío; si
// viene con contenido, se trata como bot y se responde con el mismo error
// genérico de validación (422), sin filtrar que fue el honeypot.
//
// Todo detrás de DOS feature flags por tenant (fail-closed, OFF por default):
// 'lead_web_capture' (este módulo) Y 'crm_generic_mcp' (la cola de sync).
// El aviso `lead_notify` es un tercer flag independiente (también OFF por
// default) que solo se evalúa DESPUÉS de que el lead fue aceptado/encolado.
// La ruta usa siempre el tenant owner ('default'): la landing pública es del
// dueño del panel.
import { randomUUID } from 'crypto';
import { getFeatureOverride, getActiveLeadResponsiblesForArea } from '../db';
import { notifyExternal } from '../notifier';
import { sgchatChatSend } from '../mcp/sgchat';
import { logger } from '../logger';
import type { TenantContext } from '../tenant';
import { isCrmGenericEnabled } from './service';
import { isLeadArea, leadAreaLabel, type CanonicalLead } from './canonical';

export const CAPTURE_FEATURE = 'lead_web_capture';

/** Flag del aviso por email de leads capturados (CW-143, OFF por default). */
export const LEAD_NOTIFY_FEATURE = 'lead_notify';

/** Body parseado del POST /api/v1/leads/capture. */
export interface ParsedCapture {
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  message?: string;
  /** CW-144: area canonica del lead (id de LEAD_AREAS); enruta el aviso email de fallback. */
  area?: string;
  connectorId: number | null;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

/**
 * Captura web habilitada solo si AMBOS flags están ON para el tenant
 * ('lead_web_capture' y 'crm_generic_mcp'). Fail-closed: cualquiera de los
 * dos apagado = captura apagada.
 */
export function isCaptureEnabled(ctx: TenantContext): boolean {
  const tenantId = ctx.tenantId || 'default';
  return getFeatureOverride(CAPTURE_FEATURE, tenantId) === true && isCrmGenericEnabled(ctx);
}

/**
 * Valida el body del formulario web. Lanza Error con mensaje en español
 * (detalle para el 422) si algo falla. El honeypot ('website'/'url' con
 * contenido) usa un mensaje genérico: nunca se revela que existió un honeypot.
 */
export function parseCaptureBody(body: unknown): ParsedCapture {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('El payload tiene que ser un objeto JSON.');
  }
  const b = body as Record<string, unknown>;

  // Honeypot anti-bots: tiene que venir vacío. Si tiene contenido, bot.
  if (isNonEmptyString(b.website) || isNonEmptyString(b.url)) {
    throw new Error('No pudimos procesar tu mensaje. Probá de nuevo en unos minutos.');
  }

  const name = b.name;
  if (!isNonEmptyString(name)) {
    throw new Error('El campo "name" es obligatorio y no puede estar vacío.');
  }
  const email = b.email ?? undefined;
  if (email !== undefined && email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
    throw new Error(`El campo "email" no parece una dirección válida (recibido: ${JSON.stringify(b.email)}).`);
  }

  let connectorId: number | null = null;
  if (b.connector_id !== undefined && b.connector_id !== null) {
    connectorId = Number(b.connector_id);
    if (!Number.isInteger(connectorId) || connectorId <= 0) {
      throw new Error('El campo "connector_id" tiene que ser un entero positivo.');
    }
  }

  // CW-144: area canonica opcional; solo ids de LEAD_AREAS (lista cerrada).
  let area: string | undefined;
  if (b.area !== undefined && b.area !== null && String(b.area).trim() !== '') {
    const rawArea = String(b.area).trim();
    if (!isLeadArea(rawArea)) {
      throw new Error(`El campo "area" no es válido (recibido: ${JSON.stringify(b.area)}).`);
    }
    area = rawArea;
  }

  return {
    name: name.trim(),
    ...(email !== undefined && email !== null ? { email: String(email).trim() } : {}),
    ...(isNonEmptyString(b.phone) ? { phone: b.phone.trim() } : {}),
    ...(isNonEmptyString(b.company) ? { company: b.company.trim() } : {}),
    ...(isNonEmptyString(b.message) ? { message: b.message } : {}),
    ...(area !== undefined ? { area } : {}),
    connectorId,
  };
}

/**
 * Traduce el formulario parseado a un CanonicalLead de fuente 'web'. La clave
 * de dedup se genera server-side (`reteia:<uuid>`), así el formulario nunca
 * puede controlar la idempotencia.
 */
export function buildCaptureLead(parsed: ParsedCapture): CanonicalLead {
  const notas = parsed.message
    ? parsed.message + (parsed.company ? `\nEmpresa: ${parsed.company}` : '')
    : parsed.company
    ? `Empresa: ${parsed.company}`
    : undefined;
  return {
    id: `reteia:${randomUUID()}`,
    nombre: parsed.name,
    fuente: 'web',
    kind: 'lead',
    title: parsed.name,
    ...(notas !== undefined ? { notas } : {}),
    ...(parsed.email !== undefined ? { email: parsed.email } : {}),
    ...(parsed.phone !== undefined ? { telefono: parsed.phone } : {}),
    ...(parsed.area !== undefined ? { area: parsed.area } : {}),
  };
}

/**
 * Orígenes permitidos para CORS del endpoint público de captura. Lista
 * comma-separated en `LEAD_CAPTURE_CORS_ORIGINS`; `*` (default) refleja el
 * Origin de cualquier landing — el endpoint es público y anónimo de por sí
 * (la protección real es el honeypot, no CORS), y el producto es white-label:
 * cualquier dominio de tenant tiene que poder postear sin tocar config.
 */
export function allowedCaptureOrigins(): string[] {
  return (process.env.LEAD_CAPTURE_CORS_ORIGINS || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Resuelve el valor del header `Access-Control-Allow-Origin` para un Origin
 * de request. Devuelve `null` cuando el origen no está permitido (el browser
 * bloquea la respuesta, que es lo correcto).
 */
export function resolveCaptureCorsOrigin(requestOrigin: string | undefined): string | null {
  const allowed = allowedCaptureOrigins();
  if (allowed.includes('*')) return requestOrigin || '*';
  return requestOrigin && allowed.includes(requestOrigin) ? requestOrigin : null;
}

// ---------------------------------------------------------------------------
// Aviso de lead capturado (CW-144, revert de la semantica always-inform de
// CW-143: SgChat cuando esta integrado, email solo como fallback)
//
// Despues de que el lead fue ACEPTADO y encolado (nunca antes, nunca en
// duplicados), si el flag `lead_notify` esta ON para el tenant owner:
//   1. SgChat: si la integracion MCP esta enabled + reachable, se reenvia el
//      resumen del lead por chat.send (identity fija `reteia-lead-notify`,
//      channel `leads`) y NO se manda email.
//   2. Email (fallback): SOLO si SgChat no esta integrado (sender null) o
//      fallo, se manda el aviso vía el notifier del panel (evento
//      `lead_captured`, type `info`). Destinatarios: responsables ACTIVOS del
//      area del lead (tabla lead_responsibles, ABM en /admin/responsibles);
//      sin responsables del area, la cadena global habitual
//      (getEmailSubscriptionsForEvent ∪ notification_email_to).
// Fail-open absoluto: cualquier error se loguea y se traga; la captura (202)
// nunca se rompe ni se retrasa por el aviso.
// ---------------------------------------------------------------------------

/** Link al CRM (MCP), donde se ve la cola de sync con el lead. */
const LEAD_CAPTURED_LINK = '/admin/integrations/crm';

/** Gate del aviso: feature flag `lead_notify` del tenant (fail-closed). */
export function isLeadNotifyEnabled(tenantId = 'default'): boolean {
  try {
    return getFeatureOverride(LEAD_NOTIFY_FEATURE, tenantId) === true;
  } catch (err: any) {
    logger.error('[lead-capture] error leyendo feature override (fail-closed):', err?.message || err);
    return false;
  }
}

/** Identity fija usada en chat.send del aviso de lead (lado Veneia decide el HITL). */
export const LEAD_NOTIFY_IDENTITY = 'reteia-lead-notify';

/** Payload del aviso (shape del notifier, evento `lead_captured`). */
export interface LeadCapturedEmailPayload {
  event: 'lead_captured';
  type: 'info';
  title: string;
  message: string;
  link?: string;
  /** CW-144: destinatarios explicitos (responsables del area); ausente = cadena global. */
  recipients?: string[];
}

/** Payload del sender SgChat del aviso (mismo shape que inbound-notify). */
export interface LeadNotifySgChatPayload {
  identityId: string;
  message: string;
  channel?: string;
}

type LeadNotifySender = (payload: LeadCapturedEmailPayload) => Promise<void>;
type LeadNotifySgChatSender = (payload: LeadNotifySgChatPayload) => Promise<unknown>;

let injectedLeadNotifySender: LeadNotifySender | null = null;
let injectedLeadNotifySgChatSender: LeadNotifySgChatSender | null = null;

/**
 * @summary Inyecta el sender de email del aviso de lead (tests only).
 * @description Mismo patrón que `__setInboundSendersForTest`: sin argumento
 * restaura el default (notifyExternal).
 * @param sender - Sender a usar, u omitir para restaurar el default.
 */
export function __setLeadNotifySenderForTest(sender?: LeadNotifySender): void {
  injectedLeadNotifySender = sender || null;
}

/**
 * @summary Inyecta el sender SgChat del aviso de lead (tests only).
 * @description Sin argumento restaura el default (wrapper de sgchatChatSend).
 * Devuelve null = integracion apagada/no configurada (camino email).
 * @param sender - Sender a usar, u omitir para restaurar el default.
 */
export function __setLeadNotifySgChatSenderForTest(sender?: LeadNotifySgChatSender): void {
  injectedLeadNotifySgChatSender = sender || null;
}

/** Sender email default: el notifier del panel (evento `lead_captured`). */
const defaultLeadNotifySender: LeadNotifySender = (payload) => notifyExternal(payload);

/** Sender SgChat default: chat.send por MCP (null = no integrado). */
const defaultLeadNotifySgChatSender: LeadNotifySgChatSender = (payload) =>
  sgchatChatSend({
    identity_id: payload.identityId,
    message: payload.message,
    ...(payload.channel ? { channel: payload.channel } : {}),
  });

/**
 * @summary Arma el aviso legible del lead capturado (tuteo, español).
 * @description Incluye nombre, empresa, email, teléfono, mensaje, área y
 * fuente. Nunca loguea el payload completo (datos personales): el aviso es el
 * único lugar donde estos datos salen del panel, hacia los destinatarios.
 */
export function buildLeadCapturedNotification(parsed: ParsedCapture): LeadCapturedEmailPayload {
  const lines: string[] = [];
  if (parsed.company) lines.push(`Empresa: ${parsed.company}`);
  if (parsed.email) lines.push(`Email: ${parsed.email}`);
  if (parsed.phone) lines.push(`Teléfono: ${parsed.phone}`);
  if (parsed.message) lines.push(`Mensaje: ${parsed.message}`);
  if (parsed.area) lines.push(`Área: ${leadAreaLabel(parsed.area)}`);
  lines.push('Fuente: formulario web');
  return {
    event: 'lead_captured',
    type: 'info',
    title: `Nuevo lead web: ${parsed.name}`,
    message: `Se capturó un nuevo lead desde el formulario web.\n${lines.join('\n')}`,
    link: LEAD_CAPTURED_LINK,
  };
}

/**
 * @summary Entrega el aviso de lead capturado (async; tests).
 * @description Intento 1: SgChat (integrado). Si acepta, NO hay email.
 * Intento 2 (fallback): email a responsables activos del area del lead; sin
 * responsables, cadena global del notifier.
 * @returns 'sgchat' si SgChat acepto, 'email' si salio por email, null si
 * ambos caminos fallaron (fail-open, sin rejection).
 */
export async function deliverLeadCapturedNotification(
  parsed: ParsedCapture,
  opts: { tenantId?: string } = {}
): Promise<'sgchat' | 'email' | null> {
  const message = buildLeadCapturedNotification(parsed).message;

  // Intento 1: SgChat (integrado). Si acepta, el aviso ya esta entregado.
  try {
    const sgchat = injectedLeadNotifySgChatSender || defaultLeadNotifySgChatSender;
    const result: any = await sgchat({
      identityId: LEAD_NOTIFY_IDENTITY,
      message,
      channel: 'leads',
    });
    if (result && result.ok === true) {
      const out = result.result || {};
      if (out.handoff) {
        logger.info('[lead-capture] chat.send devolvió handoff (lado Veneia decide).');
      }
      if (out.blocked_reason) {
        logger.info(`[lead-capture] chat.send bloqueado: ${out.blocked_reason}`);
      }
      return 'sgchat';
    }
    if (result && result.ok === false) {
      logger.warn(`[lead-capture] chat.send falló: ${result.error || 'unknown'} (fallback email).`);
    } else {
      logger.info('[lead-capture] SgChat no integrado: se avisa por email.');
    }
  } catch (err: any) {
    logger.error('[lead-capture] error SgChat (fallback email):', err?.message || err);
  }

  // Intento 2: email (fallback). Destinatarios: responsables activos del
  // area del lead; sin area o sin responsables, cadena global del notifier.
  const tenantId = opts.tenantId ?? 'default';
  const areaRecipients = parsed.area
    ? getActiveLeadResponsiblesForArea(parsed.area, tenantId).map((r) => r.email)
    : [];
  try {
    const sender = injectedLeadNotifySender || defaultLeadNotifySender;
    await sender({
      ...buildLeadCapturedNotification(parsed),
      ...(areaRecipients.length ? { recipients: areaRecipients } : {}),
    });
    return 'email';
  } catch (err: any) {
    logger.error('[lead-capture] error notificando lead capturado (fail-open):', err?.message || err);
    return null;
  }
}

/**
 * @summary Punto de entrada sincrono: avisa por email si el flag está ON.
 * @description Fire-and-forget: la entrega nunca retrasa ni rompe al llamador
 * (la captura ya devolvió 202). Solo se llama DESPUÉS de que el lead fue
 * aceptado y encolado; un duplicado (no insertado) nunca re-avisa.
 * @returns 'gated' si el flag está apagado, null si despachó.
 */
export function maybeNotifyLeadCaptured(
  parsed: ParsedCapture,
  opts: { tenantId?: string } = {}
): 'gated' | null {
  try {
    const tenantId = opts.tenantId ?? 'default';
    if (!isLeadNotifyEnabled(tenantId)) return 'gated';
    deliverLeadCapturedNotification(parsed, opts).catch((err: any) => {
      logger.error('[lead-capture] entrega del aviso falló (fail-open):', err?.message || err);
    });
    return null;
  } catch (err: any) {
    logger.error('[lead-capture] error interno notificando (fail-open):', err?.message || err);
    return null;
  }
}
