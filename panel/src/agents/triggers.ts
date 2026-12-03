/**
 * triggers.ts - Modelo de triggers + validacion Zod + CRUD (CW-93, slice 1).
 *
 * Un trigger conecta un evento (webhook entrante, cron, mensaje de bandeja,
 * poll de RSS) con un goal: cuando el evento llega, el motor (trigger-engine,
 * slice 2) aplica los guardrails y dispara la ejecucion del goal.
 *
 * Reglas duras del contrato (CW-93):
 * - Cada tipo de trigger tiene feature flag propia OFF-by-default
 *   (agentic_trigger_<tipo>): sin override explicito no dispara nada.
 * - Tres niveles de autonomia: 0 = el disparo queda esperando tu confirmacion;
 *   1 (default) = dispara solo pero todo paso sensible frena en humano (HITL);
 *   2 = opt-in explicito, solo auto-aprueba acciones INTERNAS (publish y
 *   approval_gate quedan siempre humanos, sin excepcion).
 * - Deny-list por trigger: tipos de paso que ese trigger jamas puede ejecutar.
 *   Se chequea contra el plan del goal en cada disparo (el plan es editable,
 *   asi que se valida siempre, no al guardar).
 * - Aislamiento por tenant: un trigger solo dispara goals de su tenant.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { db } from '../db';
import { GOAL_NODE_TYPES, type GoalPlan, type GoalNodeType } from './goals';
import { parseCron } from './cron';

// ============================================================================
// Tipos del dominio
// ============================================================================

/**
 * @summary Tipos de trigger soportados (fuentes de eventos).
 */
export const TRIGGER_TYPES = ['webhook', 'schedule', 'inbox', 'rss'] as const;

export type TriggerType = (typeof TRIGGER_TYPES)[number];

/**
 * @summary Niveles de autonomia de un trigger.
 * @description 0 = confirmacion humana antes de ejecutar; 1 = dispara solo con
 * gates HITL (default, tope de la v1); 2 = opt-in explicito, auto-aprueba solo
 * acciones internas (publish/approval_gate siguen humanos siempre).
 */
export const AUTONOMY_LEVELS = [0, 1, 2] as const;

export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];

/**
 * @summary Trigger como lo consume la UI y el motor.
 */
export interface AgentTrigger {
  id: string;
  tenant_id: string;
  name: string;
  type: TriggerType;
  enabled: boolean;
  goal_id: string;
  autonomy_level: AutonomyLevel;
  config: Record<string, unknown>;
  /** Tipos de paso ( GoalNodeType ) que este trigger jamas ejecuta. */
  denied_actions: GoalNodeType[];
  /** Token del webhook entrante (solo type === 'webhook'). */
  webhook_token: string | null;
  last_fired_at: string | null;
  next_fire_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Evento de auditoria de un disparo (o intento).
 */
export interface TriggerEvent {
  id: string;
  tenant_id: string;
  trigger_id: string | null;
  type: string;
  status:
    | 'fired'
    | 'awaiting_confirmation'
    | 'confirmed'
    | 'denied'
    | 'blocked_budget'
    | 'error';
  payload: Record<string, unknown>;
  goal_id: string | null;
  run_id: string | null;
  created_at: string;
}

// ============================================================================
// Validacion Zod
// ============================================================================

const webhookConfigSchema = z.object({
  /** El servidor lo genera al crear el trigger; no se pasa a mano. */
  token: z.string().min(8).optional(),
});

const scheduleConfigSchema = z.object({
  cron: z.string().min(1, 'La agenda necesita una expresion cron (5 campos)'),
});

const inboxConfigSchema = z.object({
  /** Si esta, solo dispara cuando el texto del mensaje la contiene. */
  keyword: z.string().max(200).optional(),
});

const rssConfigSchema = z.object({
  feed_url: z.string().url('La fuente RSS necesita una URL valida'),
  /** Cada cuanto se polluea la fuente, en minutos (default 60, min 5). */
  interval_min: z.number().int().min(5).max(24 * 60).optional(),
});

const TRIGGER_CONFIG_SCHEMAS: Record<TriggerType, z.ZodTypeAny<any>> = {
  webhook: webhookConfigSchema,
  schedule: scheduleConfigSchema,
  inbox: inboxConfigSchema,
  rss: rssConfigSchema,
};

export const createTriggerSchema = z
  .object({
    name: z.string().min(1, 'Ponele un nombre al trigger').max(120),
    type: z.enum(TRIGGER_TYPES),
    goal_id: z.string().min(1, 'El trigger necesita un goal'),
    autonomy_level: z.union([z.literal(0), z.literal(1), z.literal(2)]).default(1),
    enabled: z.boolean().default(false),
    config: z.record(z.string(), z.unknown()).default({}),
    denied_actions: z.array(z.enum(GOAL_NODE_TYPES)).default([]),
  })
  .superRefine((value, ctx) => {
    const parsed = TRIGGER_CONFIG_SCHEMAS[value.type].safeParse(value.config);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Config de ${value.type}: ${issue.path.join('.') || '(raiz)'}: ${issue.message}`,
        });
      }
      return;
    }
    if (value.type === 'schedule' && !parseCron(String(parsed.data.cron))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'La expresion cron no es valida (5 campos: minuto hora dia-mes mes dia-semana)',
      });
    }
  });

export type CreateTriggerInput = z.input<typeof createTriggerSchema>;
export type ValidatedTriggerInput = z.infer<typeof createTriggerSchema>;

// ============================================================================
// Envelope del webhook entrante de triggers (CW-93, slice 3)
// ============================================================================

/**
 * Tipos emitibles desde afuera: rss.items y schedule.due los emite solo el
 * scheduler embebido; un llamante externo que los pida recibe 400 (fail-closed).
 */
export const AGENTIC_WEBHOOK_EVENT_TYPES = ['webhook.received', 'inbox.message'] as const;

export const AgenticWebhookEnvelopeSchema = z.object({
  type: z.enum(AGENTIC_WEBHOOK_EVENT_TYPES).optional(),
  event: z.string().trim().min(1, 'El evento no puede estar vacio').max(200),
  payload: z.record(z.string(), z.unknown()).optional(),
});

export type AgenticWebhookEnvelope = z.infer<typeof AgenticWebhookEnvelopeSchema>;

// ============================================================================
// CRUD (tabla trigger_definitions)
// ============================================================================

interface TriggerRow {
  id: string;
  tenant_id: string;
  name: string;
  type: string;
  enabled: number;
  goal_id: string;
  autonomy_level: number;
  config_json: string;
  denied_actions_json: string;
  webhook_token: string | null;
  last_fired_at: string | null;
  next_fire_at: string | null;
  created_at: string;
  updated_at: string;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToTrigger(row: TriggerRow): AgentTrigger {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    name: row.name,
    type: (row.type as TriggerType) || 'webhook',
    enabled: row.enabled === 1,
    goal_id: row.goal_id,
    autonomy_level: (AUTONOMY_LEVELS as readonly number[]).includes(row.autonomy_level)
      ? (row.autonomy_level as AutonomyLevel)
      : 1,
    config: parseJson<Record<string, unknown>>(row.config_json, {}),
    denied_actions: parseJson<GoalNodeType[]>(row.denied_actions_json, []),
    webhook_token: row.webhook_token,
    last_fired_at: row.last_fired_at,
    next_fire_at: row.next_fire_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * @summary Crea un trigger (validado con Zod). OFF hasta que se prenda
 * `enabled` o el flag del tipo.
 * @throws Error con mensaje amigable si el input no valida.
 */
export function createAgentTrigger(tenantId: string, input: CreateTriggerInput): AgentTrigger {
  const validated = createTriggerSchema.parse(input);
  const id = randomUUID();
  const config: Record<string, unknown> = { ...validated.config };
  let webhookToken: string | null = null;
  if (validated.type === 'webhook') {
    webhookToken = typeof config.token === 'string' && config.token.length >= 8
      ? config.token
      : randomUUID();
    config.token = webhookToken;
  }
  db.prepare(
    `INSERT INTO trigger_definitions
       (id, tenant_id, name, type, enabled, goal_id, autonomy_level, config_json,
        denied_actions_json, webhook_token, next_fire_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    tenantId,
    validated.name,
    validated.type,
    validated.enabled ? 1 : 0,
    validated.goal_id,
    validated.autonomy_level,
    JSON.stringify(config),
    JSON.stringify(validated.denied_actions),
    webhookToken,
    null
  );
  return getAgentTrigger(tenantId, id)!;
}

/**
 * @summary Trae un trigger del tenant (null si no existe o es de otro tenant).
 */
export function getAgentTrigger(tenantId: string, id: string): AgentTrigger | null {
  const row = db
    .prepare(`SELECT * FROM trigger_definitions WHERE id = ? AND tenant_id = ?`)
    .get(id, tenantId) as TriggerRow | undefined;
  return row ? rowToTrigger(row) : null;
}

/**
 * @summary Busca un trigger de webhook por su token (ruta inbound, sin tenant:
 * el token ES el secreto). Solo trae triggers de tipo webhook.
 */
export function findTriggerByWebhookToken(token: string): AgentTrigger | null {
  if (!token || token.length < 8) return null;
  const row = db
    .prepare(`SELECT * FROM trigger_definitions WHERE webhook_token = ? AND type = 'webhook'`)
    .get(token) as TriggerRow | undefined;
  return row ? rowToTrigger(row) : null;
}

/**
 * @summary Lista triggers del tenant, opcionalmente filtrados por tipo.
 */
export function listAgentTriggers(tenantId: string, type?: TriggerType): AgentTrigger[] {
  const rows = (
    type
      ? db
          .prepare(`SELECT * FROM trigger_definitions WHERE tenant_id = ? AND type = ? ORDER BY created_at DESC`)
          .all(tenantId, type)
      : db.prepare(`SELECT * FROM trigger_definitions WHERE tenant_id = ? ORDER BY created_at DESC`).all(tenantId)
  ) as unknown as TriggerRow[];
  return rows.map(rowToTrigger);
}

export type UpdateTriggerPatch = Partial<{
  name: string;
  enabled: boolean;
  goal_id: string;
  autonomy_level: AutonomyLevel;
  config: Record<string, unknown>;
  denied_actions: GoalNodeType[];
  next_fire_at: string | null;
}>;

const TRIGGER_PATCH_COLUMNS: Record<keyof UpdateTriggerPatch, string> = {
  name: 'name',
  enabled: 'enabled',
  goal_id: 'goal_id',
  autonomy_level: 'autonomy_level',
  config: 'config_json',
  denied_actions: 'denied_actions_json',
  next_fire_at: 'next_fire_at',
};

/**
 * @summary Actualiza campos del trigger. Los JSON se serializan aca; si el
 * patch toca config de schedule/rss conviene recalcular next_fire_at aparte.
 */
export function updateAgentTrigger(
  tenantId: string,
  id: string,
  patch: UpdateTriggerPatch
): AgentTrigger | null {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, column] of Object.entries(TRIGGER_PATCH_COLUMNS) as [keyof UpdateTriggerPatch, string][]) {
    const value = patch[key];
    if (value === undefined) continue;
    sets.push(`${column} = ?`);
    values.push(
      key === 'enabled' ? (value ? 1 : 0) : key === 'config' || key === 'denied_actions' ? JSON.stringify(value) : value
    );
  }
  if (sets.length === 0) return getAgentTrigger(tenantId, id);
  values.push(id, tenantId);
  const result = db
    .prepare(
      `UPDATE trigger_definitions SET ${sets.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND tenant_id = ?`
    )
    .run(...(values as never[]));
  if (result.changes === 0) return null;
  return getAgentTrigger(tenantId, id);
}

/**
 * @summary Marca el ultimo disparo y el proximo (schedule/rss).
 */
export function markTriggerFired(
  tenantId: string,
  id: string,
  nextFireAt: string | null
): void {
  db.prepare(
    `UPDATE trigger_definitions SET last_fired_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), next_fire_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND tenant_id = ?`
  ).run(nextFireAt, id, tenantId);
}

/**
 * @summary Borra un trigger del tenant (y deja su historial de eventos).
 */
export function deleteAgentTrigger(tenantId: string, id: string): boolean {
  const result = db
    .prepare(`DELETE FROM trigger_definitions WHERE id = ? AND tenant_id = ?`)
    .run(id, tenantId);
  return result.changes > 0;
}

// ============================================================================
// Deny-list
// ============================================================================

/**
 * @summary Tipos de paso del plan que estan en la deny-list del trigger.
 * @description El plan es editable en cualquier momento, asi que se valida en
 * cada disparo: si el plan actual del goal contiene pasos denegados, el
 * trigger no ejecuta nada.
 */
export function planDeniedActions(plan: GoalPlan, deniedActions: GoalNodeType[]): GoalNodeType[] {
  if (deniedActions.length === 0) return [];
  const denied = new Set(deniedActions);
  const found = new Set<GoalNodeType>();
  for (const node of plan.nodes) {
    if (denied.has(node.type)) found.add(node.type);
  }
  return [...found];
}

// ============================================================================
// Auditoria (tabla trigger_events)
// ============================================================================

interface TriggerEventRow {
  id: string;
  tenant_id: string;
  trigger_id: string | null;
  type: string;
  status: string;
  payload_json: string;
  goal_id: string | null;
  run_id: string | null;
  created_at: string;
}

function rowToTriggerEvent(row: TriggerEventRow): TriggerEvent {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    trigger_id: row.trigger_id,
    type: row.type,
    status: row.status as TriggerEvent['status'],
    payload: parseJson<Record<string, unknown>>(row.payload_json, {}),
    goal_id: row.goal_id,
    run_id: row.run_id,
    created_at: row.created_at,
  };
}

/**
 * @summary Registra un evento de auditoria de disparo.
 */
export function recordTriggerEvent(
  tenantId: string,
  event: {
    trigger_id?: string | null;
    type: string;
    status: TriggerEvent['status'];
    payload?: Record<string, unknown>;
    goal_id?: string | null;
    run_id?: string | null;
  }
): TriggerEvent {
  const id = randomUUID();
  db.prepare(
    `INSERT INTO trigger_events (id, tenant_id, trigger_id, type, status, payload_json, goal_id, run_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    tenantId,
    event.trigger_id ?? null,
    event.type,
    event.status,
    JSON.stringify(event.payload ?? {}),
    event.goal_id ?? null,
    event.run_id ?? null
  );
  const row = db.prepare(`SELECT * FROM trigger_events WHERE id = ?`).get(id) as TriggerEventRow;
  return rowToTriggerEvent(row);
}

/**
 * @summary Historial de eventos de disparo del tenant (mas recientes primero).
 */
export function listTriggerEvents(tenantId: string, limit = 50): TriggerEvent[] {
  const rows = db
    .prepare(`SELECT * FROM trigger_events WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?`)
    .all(tenantId, limit) as unknown as TriggerEventRow[];
  return rows.map(rowToTriggerEvent);
}

/**
 * @summary Trae un evento de disparo del tenant (null si no existe o es de
 * otro tenant; fail-closed para la confirmacion de nivel 0).
 */
export function getTriggerEvent(tenantId: string, eventId: string): TriggerEvent | null {
  const row = db
    .prepare(`SELECT * FROM trigger_events WHERE id = ? AND tenant_id = ?`)
    .get(eventId, tenantId) as TriggerEventRow | undefined;
  return row ? rowToTriggerEvent(row) : null;
}
