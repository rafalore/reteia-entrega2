/**
 * event-bus.ts - Bus de eventos interno del runtime agentico (CW-93, slice 1).
 *
 * Pub/sub en proceso, tipado por los eventos que pueden disparar goals:
 *   webhook.received  -> un webhook entrante llego con token valido.
 *   inbox.message     -> entro un mensaje a la bandeja (canal interno).
 *   rss.items         -> un poll de RSS trajo items (puede ser lista vacia).
 *   schedule.due      -> un cron de schedule llego a su hora.
 *
 * Reglas duras:
 * - El emit NUNCA bloquea al emisor: los handlers corren fire-and-forget y
 *   sus errores se loguean sin cortar a los demas handlers.
 * - El bus solo despacha: las decisiones (guardrails, deny-list, niveles de
 *   autonomia) las toma el trigger-engine (slice 2), que es el unico
 *   suscriptor de estos eventos.
 * - Nada de red aca: las fuentes (rutas, polls) emiten eventos ya masticados.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/**
 * @summary Tipos de eventos que pueden disparar goals.
 */
export const AGENTIC_TRIGGER_EVENT_TYPES = [
  'webhook.received',
  'inbox.message',
  'rss.items',
  'schedule.due',
] as const;

export type AgenticTriggerEventType = (typeof AGENTIC_TRIGGER_EVENT_TYPES)[number];

/**
 * @summary Evento del bus. El payload es libre pero acotado por las fuentes
 * (el webhook entrante, por ejemplo, guarda el body parseado).
 */
export interface AgenticTriggerEvent {
  type: AgenticTriggerEventType;
  tenantId: string;
  payload: Record<string, unknown>;
  at: string;
}

export type AgenticEventHandler = (event: AgenticTriggerEvent) => void | Promise<void>;

const handlers = new Map<AgenticTriggerEventType, Set<AgenticEventHandler>>();

/**
 * @summary Suscribe un handler a un tipo de evento.
 * @returns Funcion para desuscribirse (idempotente).
 */
export function onAgenticEvent(type: AgenticTriggerEventType, handler: AgenticEventHandler): () => void {
  let set = handlers.get(type);
  if (!set) {
    set = new Set();
    handlers.set(type, set);
  }
  set.add(handler);
  return () => {
    handlers.get(type)?.delete(handler);
  };
}

/**
 * @summary Emite un evento: despacha a todos los handlers suscritos.
 * @description Fire-and-forget: devuelve void y no espera a los handlers. Un
 * handler que tira error se loguea y no afecta a los demas. El emisor nunca
 * se entera del resultado: para eso estan los resultados del engine.
 */
export function emitAgenticEvent(
  type: AgenticTriggerEventType,
  tenantId: string,
  payload: Record<string, unknown> = {}
): void {
  const event: AgenticTriggerEvent = { type, tenantId, payload, at: new Date().toISOString() };
  const set = handlers.get(type);
  if (!set || set.size === 0) return;
  for (const handler of [...set]) {
    void Promise.resolve()
      .then(() => handler(event))
      .catch((err) => {
        console.error(`[event-bus] handler de "${type}" fallo:`, err instanceof Error ? err.message : err);
      });
  }
}

/**
 * @summary Limpia todas las suscripciones (tests).
 */
export function clearAgenticEventHandlers(): void {
  handlers.clear();
}
