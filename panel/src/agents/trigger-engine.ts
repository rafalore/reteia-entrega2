/**
 * trigger-engine.ts - Motor de disparo de triggers (CW-93, slice 2).
 *
 * Unico suscriptor del bus de eventos agenticos: cada evento
 * (webhook.received, inbox.message, rss.items, schedule.due) se traduce en
 * una decision sobre los triggers del tenant. El bus solo despacha; las
 * decisiones viven aca.
 *
 * Pipeline por evento (en orden, fail-closed):
 *   1. Flags: agentic_runtime prendido Y flag del tipo de trigger prendido.
 *   2. Trigger habilitado (enabled) y del tenant del evento.
 *   3. Deny-list: el plan actual del goal no puede contener pasos denegados
 *      (se valida en cada disparo: el plan es editable).
 *   4. Presupuesto: si el tenant tiene presupuesto configurado, tiene que
 *      quedar cupo para arrancar (el agotamiento a mitad de corrida lo frena
 *      el orchestrator, F1).
 *   5. Nivel de autonomia: 0 = evento 'awaiting_confirmation' (el humano
 *      confirma en la UI con confirmTriggerEvent); 1 = dispara solo con los
 *      gates HITL del runtime; 2 = ademas auto-aprueba acciones INTERNAS del
 *      plan (publish y approval_gate siguen siempre humanos).
 *
 * Schedule y RSS no empujan eventos desde afuera: processDueAgenticTriggers
 * (corre en un setInterval del proceso, sin daemon) detecta vencidos y emite
 * schedule.due / rss.items al bus; de ahi en mas el pipeline es el mismo.
 *
 * Regla de oro: un evento nunca tira el proceso. Todo error de ejecucion del
 * goal queda registrado como evento 'error' en trigger_events.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { db, getTenantBudget, checkTenantBudget } from '../db';
import {
  getAgentTrigger,
  listAgentTriggers,
  planDeniedActions,
  recordTriggerEvent,
  getTriggerEvent,
  markTriggerFired,
  type AgentTrigger,
  type TriggerEvent,
  type TriggerType,
} from './triggers';
import { getAgentGoal, type GoalNodeType, type GoalPlan } from './goals';
import { parseCron, nextCronTime } from './cron';
import { isTriggerTypeEnabled } from './trigger-feature';
import { isAgenticRuntimeEnabled } from './runtime-feature';
import { onAgenticEvent, emitAgenticEvent, type AgenticTriggerEvent } from './event-bus';
import { executeGoal, type ExecuteGoalResult } from './goal-runner';

/**
 * @summary RSS item normalizado (mismo shape que el fetcher de rss.ts).
 */
export interface RssItemLite {
  title: string;
  link: string;
  summary?: string;
}

export interface TriggerEngineOptions {
  /** Ejecutor del goal inyectable (tests); default executeGoal real. */
  goalExecutor?: (tenantId: string, goalId: string, opts?: {
    autonomy?: 0 | 1 | 2;
    toolContext?: Record<string, unknown>;
  }) => Promise<ExecuteGoalResult>;
  /** Fetcher de feeds inyectable (tests, sin red); default fetchRssFeed. */
  rssFetcher?: (feedUrl: string) => Promise<RssItemLite[]>;
  /**
   * Filtro opcional de tenant para el tick del scheduler (tests: la suite
   * corre varios archivos contra la misma base y el conteo global de
   * emisiones queda expuesto a filas de otros tenants). En produccion no se
   * pasa: el scheduler procesa todos los tenants.
   */
  tenantId?: string;
}

interface TriggerRowLite {
  id: string;
  tenant_id: string;
  type: string;
  config_json: string;
  next_fire_at: string | null;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function defaultRssFetcher(feedUrl: string): Promise<RssItemLite[]> {
  return import('../rss').then((m) => m.fetchRssFeed(feedUrl));
}

function engineDeps(opts?: TriggerEngineOptions) {
  return {
    goalExecutor: opts?.goalExecutor ?? executeGoal,
    rssFetcher: opts?.rssFetcher ?? defaultRssFetcher,
  };
}

// ============================================================================
// Decisiones del pipeline
// ============================================================================

/**
 * @summary Chequeos fail-closed previos al disparo.
 * @returns null si el trigger puede disparar, o el status + razon si no.
 */
function preflightBlock(
  trigger: AgentTrigger
): { status: 'denied' | 'blocked_budget' | 'error'; reason: string } | null {
  if (!isAgenticRuntimeEnabled(trigger.tenant_id)) {
    return { status: 'error', reason: 'El modo agentes autonomos esta apagado.' };
  }
  if (!isTriggerTypeEnabled(trigger.type, trigger.tenant_id)) {
    return { status: 'error', reason: `El modulo de triggers ${trigger.type} esta apagado.` };
  }
  const goal = getAgentGoal(trigger.tenant_id, trigger.goal_id);
  if (!goal) {
    return { status: 'error', reason: 'El goal del trigger ya no existe.' };
  }
  if (goal.plan) {
    const denied = planDeniedActions(goal.plan as GoalPlan, trigger.denied_actions);
    if (denied.length > 0) {
      return {
        status: 'denied',
        reason: `El plan del goal contiene pasos denegados por este trigger: ${denied.join(', ')}.`,
      };
    }
  }
  // Misma semantica que el orchestrator (F1): sin fila de presupuesto no se
  // frena a nadie; con fila configurada se exige cupo para arrancar.
  if (getTenantBudget(trigger.tenant_id) !== undefined) {
    const check = checkTenantBudget(trigger.tenant_id, { tokens: 1 });
    if (!check.allowed) {
      return {
        status: 'blocked_budget',
        reason: `Presupuesto agotado (${check.tokens_used}/${check.tokens_limit} tokens del periodo).`,
      };
    }
  }
  return null;
}

/**
 * @summary Dispara el goal del trigger y registra el resultado.
 * @description Asume que preflightBlock ya dio luz verde. No tira: cualquier
 * fallo de ejecucion queda como evento 'error'.
 */
async function fireTrigger(
  trigger: AgentTrigger,
  payload: Record<string, unknown>,
  opts?: TriggerEngineOptions
): Promise<TriggerEvent> {
  const { goalExecutor } = engineDeps(opts);
  try {
    const result = await goalExecutor(trigger.tenant_id, trigger.goal_id, {
      autonomy: trigger.autonomy_level,
      toolContext: Array.isArray(payload.items) ? { rss_items: payload.items } : undefined,
    });
    if (result.status === 'error') {
      return recordTriggerEvent(trigger.tenant_id, {
        trigger_id: trigger.id,
        type: eventTypeFor(trigger.type),
        status: 'error',
        payload: { ...payload, error: result.error ?? 'Error desconocido al ejecutar el goal.' },
        goal_id: trigger.goal_id,
      });
    }
    return recordTriggerEvent(trigger.tenant_id, {
      trigger_id: trigger.id,
      type: eventTypeFor(trigger.type),
      status: 'fired',
      payload: result.status === 'queued' ? { ...payload, queued: true } : payload,
      goal_id: trigger.goal_id,
      run_id: result.runId ?? null,
    });
  } catch (err) {
    return recordTriggerEvent(trigger.tenant_id, {
      trigger_id: trigger.id,
      type: eventTypeFor(trigger.type),
      status: 'error',
      payload: { ...payload, error: err instanceof Error ? err.message : String(err) },
      goal_id: trigger.goal_id,
    });
  }
}

function eventTypeFor(type: TriggerType): string {
  switch (type) {
    case 'webhook':
      return 'webhook.received';
    case 'inbox':
      return 'inbox.message';
    case 'rss':
      return 'rss.items';
    case 'schedule':
      return 'schedule.due';
  }
}

// ============================================================================
// Procesamiento de eventos del bus
// ============================================================================

/**
 * @summary Resuelve a que triggers del tenant aplica un evento.
 * @description Con triggerId en el payload mira ese trigger (webhook/schedule/
 * rss siempre lo traen); inbox.message sin triggerId matchea todos los
 * triggers inbox habilitados del tenant, filtrados por keyword.
 */
function resolveCandidateTriggers(event: AgenticTriggerEvent): AgentTrigger[] {
  const triggerId = typeof event.payload.triggerId === 'string' ? event.payload.triggerId : null;
  if (triggerId) {
    const trigger = getAgentTrigger(event.tenantId, triggerId);
    return trigger ? [trigger] : [];
  }
  if (event.type !== 'inbox.message') return [];
  const text = typeof event.payload.text === 'string' ? event.payload.text.toLowerCase() : '';
  return listAgentTriggers(event.tenantId, 'inbox').filter((trigger) => {
    const keyword = typeof trigger.config.keyword === 'string' ? trigger.config.keyword.trim().toLowerCase() : '';
    if (!keyword) return true;
    return text.includes(keyword);
  });
}

/**
 * @summary Procesa un evento del bus contra los triggers del tenant.
 * @returns Los eventos de auditoria registrados (0..n por evento entrante).
 * @description Apta para await directo en tests; el bus la corre
 * fire-and-forget en produccion.
 */
export async function processAgenticEvent(
  event: AgenticTriggerEvent,
  opts?: TriggerEngineOptions
): Promise<TriggerEvent[]> {
  const out: TriggerEvent[] = [];
  for (const trigger of resolveCandidateTriggers(event)) {
    if (!trigger.enabled) continue;
    const block = preflightBlock(trigger);
    if (block) {
      out.push(
        recordTriggerEvent(event.tenantId, {
          trigger_id: trigger.id,
          type: event.type,
          status: block.status,
          payload: { ...event.payload, reason: block.reason },
          goal_id: trigger.goal_id,
        })
      );
      continue;
    }
    if (trigger.autonomy_level === 0) {
      out.push(
        recordTriggerEvent(event.tenantId, {
          trigger_id: trigger.id,
          type: event.type,
          status: 'awaiting_confirmation',
          payload: event.payload,
          goal_id: trigger.goal_id,
        })
      );
      continue;
    }
    out.push(await fireTrigger(trigger, event.payload, opts));
  }
  return out;
}

/**
 * @summary Suscribe el motor al bus. Devuelve la funcion para desuscribir.
 */
export function registerTriggerEngine(opts?: TriggerEngineOptions): () => void {
  const offs = [
    onAgenticEvent('webhook.received', (e) => {
      void processAgenticEvent(e, opts);
    }),
    onAgenticEvent('inbox.message', (e) => {
      void processAgenticEvent(e, opts);
    }),
    onAgenticEvent('rss.items', (e) => {
      void processAgenticEvent(e, opts);
    }),
    onAgenticEvent('schedule.due', (e) => {
      void processAgenticEvent(e, opts);
    }),
  ];
  return () => { for (const off of offs) off(); };
}

// ============================================================================
// Confirmacion humana (nivel de autonomia 0)
// ============================================================================

/**
 * @summary Confirma un disparo que quedo esperando (autonomia 0) y lo ejecuta.
 * @description Re-chequea todo (flags, deny-list, presupuesto): entre el evento
 * y la confirmacion pudo cambiar cualquier cosa. Fail-closed: si el evento no
 * existe, no es de este tenant o no esta esperando, no ejecuta nada.
 */
export async function confirmTriggerEvent(
  tenantId: string,
  eventId: string,
  opts?: TriggerEngineOptions
): Promise<{ ok: true; event: TriggerEvent } | { ok: false; error: string }> {
  const pending = getTriggerEvent(tenantId, eventId);
  if (!pending) return { ok: false, error: 'Evento no encontrado.' };
  if (pending.status !== 'awaiting_confirmation') {
    return { ok: false, error: 'Este evento ya fue resuelto.' };
  }
  if (!pending.trigger_id) return { ok: false, error: 'El evento no tiene trigger asociado.' };
  const trigger = getAgentTrigger(tenantId, pending.trigger_id);
  if (!trigger) return { ok: false, error: 'El trigger ya no existe.' };

  const block = preflightBlock(trigger);
  if (block) {
    const event = recordTriggerEvent(tenantId, {
      trigger_id: trigger.id,
      type: pending.type,
      status: block.status,
      payload: { ...pending.payload, reason: block.reason },
      goal_id: trigger.goal_id,
    });
    return { ok: false, error: block.reason + ` (evento ${event.id})` };
  }

  const event = await fireTrigger(trigger, pending.payload, opts);
  if (event.status === 'fired') {
    // Marca el pendiente como confirmado: la ejecucion ya quedo registrada
    // como evento 'fired' propio.
    db.prepare(`UPDATE trigger_events SET status = 'confirmed' WHERE id = ?`).run(pending.id);
    return { ok: true, event };
  }
  return { ok: false, error: `No se pudo ejecutar: ${JSON.stringify(event.payload.error ?? event.status)}` };
}

// ============================================================================
// Scheduler embebido (sin daemon): tick que emite eventos de schedule/rss
// ============================================================================

/**
 * @summary Proximo next_fire_at (ISO) para un trigger schedule/rss, o null.
 * @description Solo computa; no toca la base. schedule usa cronNext a partir de
 * `nowMs`; rss suma interval_min (default 60, min 5) al instante actual.
 */
export function computeNextFire(trigger: AgentTrigger, nowMs: number): string | null {
  if (trigger.type === 'schedule') {
    const cron = typeof trigger.config.cron === 'string' ? trigger.config.cron : '';
    const schedule = parseCron(cron);
    if (!schedule) return null;
    const next = nextCronTime(schedule, nowMs);
    return next === null ? null : new Date(next).toISOString();
  }
  if (trigger.type === 'rss') {
    const interval =
      typeof trigger.config.interval_min === 'number' && trigger.config.interval_min >= 5
        ? trigger.config.interval_min
        : 60;
    return new Date(nowMs + interval * 60 * 1000).toISOString();
  }
  return null;
}

/**
 * @summary Tick del scheduler: emite schedule.due / rss.items al bus por cada
 * trigger vencido (o recien creado, que solo se arma y no dispara).
 * @returns Cantidad de eventos emitidos.
 * @description Corre dentro del request loop del proceso (setInterval en
 * index.ts); el trabajo pesado (ejecutar goals) queda en el pipeline del bus.
 * Errores de fetch RSS: evento 'error' y se adelanta el next_fire igual (sin
 * tormenta de reintentos cada minuto).
 */
export async function processDueAgenticTriggers(
  nowMs: number = Date.now(),
  opts?: TriggerEngineOptions
): Promise<number> {
  const { rssFetcher } = engineDeps(opts);
  const nowIso = new Date(nowMs).toISOString();
  const due = db
    .prepare(
      `SELECT id, tenant_id, type, config_json, next_fire_at FROM trigger_definitions
        WHERE enabled = 1 AND type IN ('schedule', 'rss')
          AND (next_fire_at IS NULL OR next_fire_at <= ?)
          ${opts?.tenantId ? 'AND tenant_id = ?' : ''}`
    )
    .all(...(opts?.tenantId ? [nowIso, opts.tenantId] : [nowIso])) as unknown as TriggerRowLite[];

  let emitted = 0;
  for (const row of due) {
    const trigger = getAgentTrigger(row.tenant_id, row.id);
    if (!trigger) continue;

    // Recien creado (sin next_fire): solo se arma, no dispara.
    if (trigger.next_fire_at === null) {
      const next = computeNextFire(trigger, nowMs);
      if (next) markTriggerFired(trigger.tenant_id, trigger.id, next);
      continue;
    }

    if (trigger.type === 'schedule') {
      const next = computeNextFire(trigger, nowMs);
      markTriggerFired(trigger.tenant_id, trigger.id, next);
      emitAgenticEvent('schedule.due', trigger.tenant_id, { triggerId: trigger.id, fired_at: nowIso });
      emitted += 1;
      continue;
    }

    // rss: primero se fetchea (asi los items viajan en el evento), luego se
    // adelanta el next_fire y se emite.
    const feedUrl = typeof trigger.config.feed_url === 'string' ? trigger.config.feed_url : '';
    let items: RssItemLite[] = [];
    let fetchError: string | null = null;
    try {
      items = await rssFetcher(feedUrl);
    } catch (err) {
      fetchError = err instanceof Error ? err.message : String(err);
    }
    markTriggerFired(
      trigger.tenant_id,
      trigger.id,
      computeNextFire(trigger, nowMs)
    );
    if (fetchError) {
      recordTriggerEvent(trigger.tenant_id, {
        trigger_id: trigger.id,
        type: 'rss.items',
        status: 'error',
        payload: { feed_url: feedUrl, error: `No se pudo leer la fuente: ${fetchError}` },
        goal_id: trigger.goal_id,
      });
      continue;
    }
    emitAgenticEvent('rss.items', trigger.tenant_id, {
      triggerId: trigger.id,
      feed_url: feedUrl,
      items,
    });
    emitted += 1;
  }
  return emitted;
}
