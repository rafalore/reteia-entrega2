/*
 * tenant-actions.ts - Tools MCP de accion del canal MCP inverso Odoo -> Reteia.
 *
 * Odoo es el motor comercial y llama a estas tools (scope owner unicamente;
 * quedan FUERA de la allowlist de scope tenant, contrato SgChat) para
 * provisionar, cambiar de plan y suspender tenants:
 *
 * - tenant.enable: reactiva un tenant existente (tenant_ref) o acuna un slug
 *   opaco y lo crea; persiste plan/flags en entitlement_snapshots.
 * - tenant.set_plan: upsert de plan/flags conservando el status actual.
 * - tenant.suspend: soft-suspend (reason 'debt' -> suspended_debt; cualquier
 *   otro motivo -> suspended_voluntary). PROHIBIDO suspender 'default'.
 *
 * Idempotencia: cada llamada lleva idempotency_key; el request_hash (sha256
 * del JSON canonico de los args) se guarda en mcp_idempotency. Mismo key+hash
 * = replay 409 con el resultado original (sin reejecutar la accion); mismo
 * key con otro hash = conflicto 409. Cada ejecucion (no replay) audita una
 * fila en mcp_action_audit.
 *
 * Las funciones reciben la conexion como parametro opcional para poder
 * probarlas con bases en memoria (mismo patron que src/tenants.ts).
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: tenants.ts,
 * entitlements.ts, tenant.ts, mcp/server.ts, scripts/migrate.ts
 * (tablas mcp_idempotency y mcp_action_audit, slice S11).
 * License: see the LICENSE file at the project root.
 */
import type { Database } from 'bun:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db';
import { DEFAULT_TENANT_ID } from '../tenant';
import {
  createTenant,
  getTenant,
  setTenantStatus,
  updateTenant,
  TENANT_SLUG_RE,
} from '../tenants';
import { BUNDLE_FLAGS, FREE_TIER_FLAGS, planDefaultFlags } from '../entitlements';

/**
 * @summary partner_id tolerante: Odoo envía el id numérico de res.partner;
 * normalizamos a string (contrato canónico del snapshot).
 */
const partnerIdField = z
  .union([z.string(), z.number().int()])
  .transform((v) => String(v))
  .optional();

/**
 * @summary flags tolerante: acepta el record canónico (clave -> numero|bool)
 * o la lista de nombres de flag que envía Odoo (cada nombre = true).
 */
const flagsField = z
  .union([z.record(z.string(), z.union([z.number(), z.boolean()])), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? Object.fromEntries(v.map((f) => [f, true])) : v))
  .optional();

/**
 * @summary Schema de tenant.enable (shape firmado con Odoo).
 */
export const tenantEnableSchema = z.object({
  idempotency_key: z.string().min(1, 'La idempotency_key es obligatoria.'),
  tenant_ref: z.string().min(1).optional(),
  partner_id: partnerIdField,
  plan: z.string().min(1, 'El plan es obligatorio.'),
  flags: flagsField,
  effective_at: z.string().optional(),
  reason: z.string().optional(),
}).strict();

/**
 * @summary Schema de tenant.set_plan (shape firmado con Odoo).
 */
export const tenantSetPlanSchema = z.object({
  idempotency_key: z.string().min(1, 'La idempotency_key es obligatoria.'),
  tenant_ref: z.string().min(1, 'El tenant_ref es obligatorio.'),
  plan: z.string().min(1, 'El plan es obligatorio.'),
  flags: flagsField,
  effective_at: z.string().optional(),
  reason: z.string().optional(),
}).strict();

/**
 * @summary Schema de tenant.suspend (shape firmado con Odoo).
 */
export const tenantSuspendSchema = z.object({
  idempotency_key: z.string().min(1, 'La idempotency_key es obligatoria.'),
  tenant_ref: z.string().min(1, 'El tenant_ref es obligatorio.'),
  reason: z.string().min(1, 'El motivo (reason) es obligatorio.'),
  effective_at: z.string().optional(),
}).strict();

/**
 * @summary Resultado HTTP ya resuelto de una accion (el server lo enchufa).
 */
export interface TenantActionResult {
  status: number;
  body: unknown;
}

/**
 * @summary Resultado interno de la accion: suma el tenant afectado (auditoria).
 */
interface ActionOutcome {
  status: number;
  body: unknown;
  /** Tenant afectado (para mcp_action_audit); no se expone en la respuesta. */
  tenantId?: string | null;
}

/**
 * @summary Payload de un snapshot leido de entitlement_snapshots (tolerante).
 *
 * Acepta tanto el shape snake_case que escriben estas acciones
 * ({schema_version, tenant_id, status, plan, flags, partner_id, fetched_at})
 * como el camelCase que persiste entitlements.ts (TenantEntitlements JSON).
 */
export interface LastSnapshotPayload {
  status?: unknown;
  plan?: unknown;
  flags?: unknown;
  partner_id?: unknown;
  partnerId?: unknown;
  fetched_at?: unknown;
  fetchedAt?: unknown;
}

/**
 * @summary Lee el ultimo snapshot de entitlements de un tenant (sin validar).
 * @returns El payload parseado (null si no hay o esta corrupto) y fetched_at crudo de la fila.
 */
export function readLastSnapshot(
  database: Database,
  tenantId: string,
): { snap: LastSnapshotPayload | null; fetchedAtRaw: string | null } {
  const row = database
    .prepare('SELECT payload, fetched_at FROM entitlement_snapshots WHERE tenant_id = ?')
    .get(tenantId) as { payload: string; fetched_at: string } | undefined;
  if (!row) return { snap: null, fetchedAtRaw: null };
  try {
    return { snap: JSON.parse(row.payload) as LastSnapshotPayload, fetchedAtRaw: row.fetched_at };
  } catch {
    // Snapshot corrupto: se trata como ausente (fail-closed).
    return { snap: null, fetchedAtRaw: row.fetched_at };
  }
}

/**
 * @summary Serializa un valor a JSON canonico (claves ordenadas, deterministico).
 */
function canonicalize(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(',')}}`;
}

/**
 * @summary sha256 hex del JSON canonico de los args (request_hash de idempotencia).
 */
export function requestHash(args: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalize(args)).digest('hex');
}

/**
 * @summary Acuna un slug opaco unico: 't-' + 8 hex aleatorios (TENANT_SLUG_RE).
 * @throws {Error} Si no se logra un slug unico en 20 intentos.
 */
export function mintTenantSlug(database: Database): string {
  for (let i = 0; i < 20; i++) {
    const slug = `t-${randomBytes(4).toString('hex')}`;
    if (!TENANT_SLUG_RE.test(slug)) continue;
    if (!getTenant(slug, database)) return slug;
  }
  throw new Error('No se pudo acuñar un slug de tenant único.');
}

/**
 * @summary Mergea overrides de flags sobre una base, restringido a claves
 * conocidas del bundle (BUNDLE_FLAGS) y valores numericos/booleanos validos.
 * Claves desconocidas se ignoran (fail-closed).
 */
export function mergeFlags(
  base: Record<string, number | boolean>,
  overrides: Record<string, number | boolean> | undefined,
): Record<string, number | boolean> {
  const merged: Record<string, number | boolean> = { ...base };
  if (!overrides) return merged;
  const known = new Set<string>(BUNDLE_FLAGS);
  for (const [key, value] of Object.entries(overrides)) {
    if (!known.has(key)) continue;
    if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) {
      merged[key] = value;
    }
  }
  return merged;
}

/**
 * @summary Flags base del ultimo snapshot, o tier gratis si no hay snapshot util.
 */
export function baseFlagsFromSnapshot(snap: LastSnapshotPayload | null): Record<string, number | boolean> {
  const flags = snap?.flags;
  if (flags && typeof flags === 'object' && !Array.isArray(flags)) {
    return { ...(flags as Record<string, number | boolean>) };
  }
  return { ...FREE_TIER_FLAGS };
}

/**
 * @summary Persiste el snapshot de entitlements del tenant (upsert por tenant_id).
 */
function saveSnapshot(database: Database, tenantId: string, payload: unknown, fetchedAtIso: string): void {
  database
    .prepare(
      `INSERT INTO entitlement_snapshots (tenant_id, payload, fetched_at)
       VALUES (?, ?, ?)
       ON CONFLICT(tenant_id) DO UPDATE SET
         payload = excluded.payload,
         fetched_at = excluded.fetched_at`,
    )
    .run(tenantId, JSON.stringify(payload), fetchedAtIso);
}

/**
 * @summary Wrapper de idempotencia + auditoria para las tools de accion.
 *
 * 1. Mismo key+hash ya registrado -> 409 idempotent_replay con el response
 *    original en details; NO se reejecuta la accion ni se audita de nuevo.
 * 2. Mismo key con hash distinto -> 409 idempotency_conflict.
 * 3. Caso nuevo: ejecuta la accion y, en una sola transaccion sqlite, guarda
 *    el registro de idempotencia (solo si fue 200) y la fila de auditoria.
 *    Si la accion devuelve error (404/409/500) no se registra la key: un
 *    retry legitimo puede reintentar.
 */
function runIdempotent(
  tool: string,
  args: Record<string, unknown>,
  database: Database,
  action: () => ActionOutcome,
): TenantActionResult {
  const key = String(args.idempotency_key ?? '');
  const hash = requestHash(args);

  const existing = database
    .prepare('SELECT request_hash, response, status_code FROM mcp_idempotency WHERE key = ?')
    .get(key) as { request_hash: string; response: string; status_code: number } | undefined;
  if (existing) {
    if (existing.request_hash === hash) {
      let details: unknown = existing.response;
      try {
        details = JSON.parse(existing.response);
      } catch {
        // Response corrupto: se devuelve crudo (nunca deberia pasar).
      }
      return {
        status: 409,
        body: {
          error: {
            code: 'idempotent_replay',
            message: 'Esta idempotency_key ya fue procesada: se devuelve el resultado original sin reejecutar la acción.',
            details,
          },
        },
      };
    }
    return {
      status: 409,
      body: {
        error: {
          code: 'idempotency_conflict',
          message: 'Esta idempotency_key ya fue usada con otros argumentos. Revisá la solicitud o usá otra clave.',
        },
      },
    };
  }

  const outcome = action();

  const persist = database.transaction(() => {
    if (outcome.status === 200) {
      database
        .prepare(
          'INSERT INTO mcp_idempotency (key, tool, request_hash, response, status_code, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(key, tool, hash, JSON.stringify(outcome.body), outcome.status, new Date().toISOString());
    }
    // Auditoria: una fila por ejecucion (no por replay).
    database
      .prepare(
        'INSERT INTO mcp_action_audit (tool, tenant_id, idempotency_key, actor, payload, result, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        tool,
        outcome.tenantId ?? null,
        key,
        'odoo-mcp',
        JSON.stringify(args),
        JSON.stringify(outcome.body),
        new Date().toISOString(),
      );
  });
  persist();

  return { status: outcome.status, body: outcome.body };
}

/**
 * @summary Error 400 de argumentos invalidos (misma forma que el error MCP).
 */
function invalidArguments(error: z.ZodError): TenantActionResult {
  return {
    status: 400,
    body: { error: { code: 'invalid_arguments', message: error.issues[0]?.message ?? 'Argumentos inválidos.' } },
  };
}

/**
 * @summary tenant.enable: activa/reactiva o crea un tenant y persiste plan/flags.
 *
 * HITL (C19-03d7a5): these executeTenant* functions are NOT reachable from MCP directly. The MCP tools tenant.*
 * only PROPOSE (src/mcp/server.ts -> cowork propose, AWAITING_HUMAN_APPROVAL, exact diff); the only caller is the
 * typed Co-Work action apply() in src/cowork/tenant-actions.ts, run by engine.confirm() after a human approval.
 *
 * Con tenant_ref: reactiva ese tenant (404 si no existe). Sin tenant_ref:
 * acuña un slug opaco unico y crea el tenant (name 'Tenant <slug>'). En ambos
 * casos deja el tenant activo y graba el snapshot de entitlements
 * (schema_version entitlements.get.v1) con plan y flags mergeados fail-closed.
 */
export function executeTenantEnable(args: unknown, database: Database = db): TenantActionResult {
  const parsed = tenantEnableSchema.safeParse(args);
  if (!parsed.success) return invalidArguments(parsed.error);
  const a = parsed.data;

  return runIdempotent('tenant.enable', a, database, () => {
    const now = new Date().toISOString();
    let tenantId: string;

    if (a.tenant_ref) {
      const tenant = getTenant(a.tenant_ref, database);
      if (!tenant) {
        return {
          status: 404,
          tenantId: a.tenant_ref,
          body: { error: { code: 'tenant_not_found', message: `No encontramos el tenant "${a.tenant_ref}".` } },
        };
      }
      tenantId = tenant.id;
      // partner_id provisto: provisiona/sobreescribe el del tenant existente.
      const partnerId = a.partner_id?.trim() || null;
      if (partnerId !== null && partnerId !== (tenant.partner_id ?? null)) {
        const upd = updateTenant(tenantId, { name: tenant.name, partner_id: a.partner_id }, database);
        if (!upd.ok) {
          return { status: 500, tenantId, body: { error: { code: 'tenant_update_failed', message: upd.error } } };
        }
      }
    } else {
      tenantId = mintTenantSlug(database);
      const created = createTenant(
        { name: `Tenant ${tenantId}`, slug: tenantId, partner_id: a.partner_id },
        database,
      );
      if (!created.ok) {
        return { status: 500, tenantId, body: { error: { code: 'tenant_create_failed', message: created.error } } };
      }
    }

    const st = setTenantStatus(tenantId, 'active', database);
    if (!st.ok) {
      return { status: 500, tenantId, body: { error: { code: 'status_update_failed', message: st.error } } };
    }
    const tenant = getTenant(tenantId, database);
    const partnerId = tenant?.partner_id ?? null;
    const flags = mergeFlags(planDefaultFlags(a.plan), a.flags);
    saveSnapshot(
      database,
      tenantId,
      {
        schema_version: 'entitlements.get.v1',
        tenant_id: tenantId,
        status: 'active',
        plan: a.plan,
        flags,
        partner_id: partnerId,
        fetched_at: now,
      },
      now,
    );

    return {
      status: 200,
      tenantId,
      body: { tenant_id: tenantId, status: 'active', plan: a.plan, partner_id: partnerId },
    };
  });
}

/**
 * @summary tenant.set_plan: upsert de plan/flags conservando el status actual.
 *
 * 404 si el tenant no existe. El snapshot se escribe con el status vigente del
 * tenant (active/suspended); flags = defaults del NUEVO plan (plan desconocido
 * -> tier gratis) mergeado con los overrides validos. La base no se hereda del
 * snapshot anterior: cambiar de plan tiene que reescribir las cuotas.
 */
export function executeTenantSetPlan(args: unknown, database: Database = db): TenantActionResult {
  const parsed = tenantSetPlanSchema.safeParse(args);
  if (!parsed.success) return invalidArguments(parsed.error);
  const a = parsed.data;

  return runIdempotent('tenant.set_plan', a, database, () => {
    const tenant = getTenant(a.tenant_ref, database);
    if (!tenant) {
      return {
        status: 404,
        tenantId: a.tenant_ref,
        body: { error: { code: 'tenant_not_found', message: `No encontramos el tenant "${a.tenant_ref}".` } },
      };
    }
    const now = new Date().toISOString();
    const { snap } = readLastSnapshot(database, tenant.id);
    const flags = mergeFlags(planDefaultFlags(a.plan), a.flags);
    const snapPartnerId =
      typeof snap?.partner_id === 'string' ? snap.partner_id
      : typeof snap?.partnerId === 'string' ? snap.partnerId
      : null;
    const partnerId = tenant.partner_id ?? snapPartnerId;

    saveSnapshot(
      database,
      tenant.id,
      {
        schema_version: 'entitlements.get.v1',
        tenant_id: tenant.id,
        status: tenant.status,
        plan: a.plan,
        flags,
        partner_id: partnerId,
        fetched_at: now,
      },
      now,
    );

    return { status: 200, tenantId: tenant.id, body: { tenant_id: tenant.id, status: tenant.status, plan: a.plan } };
  });
}

/**
 * @summary tenant.suspend: soft-suspend con motivo extendido en el snapshot.
 *
 * 404 si no existe; 409 si se intenta suspender el tenant 'default'. El status
 * del snapshot queda 'suspended_debt' si reason === 'debt' y
 * 'suspended_voluntary' en cualquier otro caso, conservando plan/flags del
 * ultimo snapshot (sin snapshot: plan 'none' y flags del tier gratis).
 */
export function executeTenantSuspend(args: unknown, database: Database = db): TenantActionResult {
  const parsed = tenantSuspendSchema.safeParse(args);
  if (!parsed.success) return invalidArguments(parsed.error);
  const a = parsed.data;

  return runIdempotent('tenant.suspend', a, database, () => {
    if (a.tenant_ref === DEFAULT_TENANT_ID) {
      return {
        status: 409,
        tenantId: a.tenant_ref,
        body: {
          error: {
            code: 'default_tenant_protected',
            message: 'No podés suspender el tenant "default": es la instalación del dueño. Si querés cortar el acceso, deshabilitá usuarios desde Configurar → Usuarios.',
          },
        },
      };
    }
    const tenant = getTenant(a.tenant_ref, database);
    if (!tenant) {
      return {
        status: 404,
        tenantId: a.tenant_ref,
        body: { error: { code: 'tenant_not_found', message: `No encontramos el tenant "${a.tenant_ref}".` } },
      };
    }
    const st = setTenantStatus(tenant.id, 'suspended', database);
    if (!st.ok) {
      return { status: 500, tenantId: tenant.id, body: { error: { code: 'status_update_failed', message: st.error } } };
    }

    const now = new Date().toISOString();
    const { snap } = readLastSnapshot(database, tenant.id);
    const snapStatus = a.reason === 'debt' ? 'suspended_debt' : 'suspended_voluntary';
    const plan = typeof snap?.plan === 'string' && snap.plan ? snap.plan : 'none';
    const flags = baseFlagsFromSnapshot(snap);
    const snapPartnerId =
      typeof snap?.partner_id === 'string' ? snap.partner_id
      : typeof snap?.partnerId === 'string' ? snap.partnerId
      : null;
    const partnerId = tenant.partner_id ?? snapPartnerId;

    saveSnapshot(
      database,
      tenant.id,
      {
        schema_version: 'entitlements.get.v1',
        tenant_id: tenant.id,
        status: snapStatus,
        plan,
        flags,
        partner_id: partnerId,
        fetched_at: now,
      },
      now,
    );

    return { status: 200, tenantId: tenant.id, body: { tenant_id: tenant.id, status: 'suspended' } };
  });
}
