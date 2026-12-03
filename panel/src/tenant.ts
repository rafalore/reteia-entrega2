/*
 * tenant.ts - Contexto de tenant multi-tenant y helpers de queries con filtro
 * automatico (fail-closed).
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: db.ts, auth.ts, index.ts.
 * License: see the LICENSE file at the project root.
 *
 * S1 del roadmap cloud multi-tenant (docs/project/BRAINSTORM-cloud-multitenant-mcp.md).
 * Contrato firmado con SgChat (ai-bridge/ACUERDOS.md "MULTI-TENANT"):
 * - App unica, tenant_id en cada tabla de datos, filtro fail-closed.
 * - Claim ausente = deny. Cross-tenant = 403.
 * - El dueno (user id=1, tenant_id NULL) ve todo; es la unica excepcion al filtro.
 */
import type { Database, SQLQueryBindings } from 'bun:sqlite';
import type { Context } from 'hono';
import { db } from './db';
import type { User } from './db';

/**
 * @summary Tenant de la instalacion del dueno. Todas las filas existentes previas
 * a la migracion S1 quedaron con este valor.
 */
export const DEFAULT_TENANT_ID = 'default';

/**
 * @summary Alcance de tenant propagado a lo largo de la request (AsyncLocalStorage).
 *
 * El middleware requireAuth (index.ts) envuelve el handler con
 * runWithTenantScope() despues de resolver el TenantContext. Los modulos que
 * corren dentro de la request (resolver LLM/BYOK, metricas) leen el tenant
 * actual con getCurrentTenantId() sin necesidad de pasar el contexto Hono
 * por toda la cadena de llamadas. En jobs de fondo o tests sin envoltorio
 * devuelve null (sin override BYOK, metricas bajo 'default').
 */
export { runWithTenantScope, getCurrentTenantId } from './tenant-scope';
import { getCurrentTenantId, runWithTenantScope } from './tenant-scope';

/**
 * @summary Contexto de tenant resuelto por request.
 *
 * isOwner = true solo para el dueno (user id=1 con tenant_id NULL): el helper no
 * inyecta filtro y ve todos los tenants. Para el resto, tenantId obligatorio:
 * ausente = throw (fail-closed).
 */
export interface TenantContext {
  tenantId: string | null;
  partnerId: string | null;
  isOwner: boolean;
}

/**
 * @summary Resuelve el contexto de tenant para un usuario autenticado.
 *
 * Fail-closed: devuelve null (deny) cuando un usuario que no es el dueno no tiene
 * tenant asignado. El partner_id se hereda del tenant (jerarquia de revendedores,
 * "delegado-con-tope" del contrato de entitlements).
 *
 * @param user - Usuario autenticado (fila de users con tenant_id).
 * @returns El contexto de tenant, o null si el acceso debe denegarse.
 */
export function buildTenantContext(user: User): TenantContext | null {
  if (user.tenant_id) {
    const tenant = db
      .prepare('SELECT partner_id FROM tenants WHERE id = ?')
      .get(user.tenant_id) as { partner_id: string | null } | undefined;
    return {
      tenantId: user.tenant_id,
      partnerId: tenant?.partner_id ?? null,
      isOwner: false,
    };
  }
  // Dueno de la instalacion: el primer usuario (id=1, seed) o cualquier
  // administrador sin tenant asignado. El wizard de onboarding asigna tenant
  // a los usuarios que crea, pero el operador principal debe poder administrar
  // los recursos globales (LLM, prompts, settings) sin depender del seed.
  if (user.id === 1 || user.role === 'admin') {
    return { tenantId: null, partnerId: null, isOwner: true };
  }
  return null;
}

/**
 * @summary Obtiene el contexto de tenant del request actual.
 *
 * El middleware requireAuth (index.ts) lo guarda con c.set('tenantContext') despues
 * de verificar el usuario. Falla cerrado si se usa fuera de una ruta autenticada.
 *
 * @param c - Contexto Hono del request.
 * @returns El contexto de tenant del request.
 * @throws {Error} Si no hay contexto (ruta sin requireAuth o usuario denegado).
 */
export function getTenantContext(c: Context): TenantContext {
  const ctx = c.get('tenantContext') as TenantContext | undefined;
  if (!ctx) {
    throw new Error('Tenant context no disponible: la ruta debe pasar por requireAuth (fail-closed).');
  }
  return ctx;
}

/**
 * @summary Inyecta el filtro tenant_id en un SQL con WHERE.
 *
 * Para el dueno devuelve el SQL sin tocar. Para un usuario de tenant agrega
 * `AND tenant_id = ?` (o `WHERE tenant_id = ?` si no hay WHERE) antes de un
 * ORDER BY / LIMIT / GROUP BY final. Sin tenant = throw (fail-closed).
 *
 * @param ctx - Contexto de tenant del request.
 * @param sql - Consulta SQL (sin punto y coma final).
 * @param params - Parametros ya presentes en el SQL.
 * @returns SQL con filtro inyectado y parametros extendidos.
 */
export function withTenantFilter(
  ctx: TenantContext,
  sql: string,
  params: SQLQueryBindings[] = []
): { sql: string; params: SQLQueryBindings[] } {
  if (ctx.isOwner) return { sql, params };
  if (!ctx.tenantId) {
    throw new Error('Tenant requerido: query sin tenant_id (fail-closed).');
  }
  const trailing = /\b(order\s+by|group\s+by|limit\b)\b/i.exec(sql);
  const clause = /\bwhere\b/i.test(sql)
    ? ` AND tenant_id = ?`
    : ` WHERE tenant_id = ?`;
  const filtered = trailing
    ? sql.slice(0, trailing.index).trimEnd() + clause + ' ' + sql.slice(trailing.index)
    : sql + clause;
  // El placeholder del tenant se inyecta tras los placeholders del WHERE/head
  // del SQL original, no al final: los params posicionales se bindean en orden
  // de aparicion, asi que un LIMIT ? (u otro param trailing) debe quedar DESPUES
  // del valor del tenant en el array de params.
  const bindAt = (sql.slice(0, trailing ? trailing.index : sql.length).match(/\?/g) ?? []).length;
  return { sql: filtered, params: [...params.slice(0, bindAt), ctx.tenantId, ...params.slice(bindAt)] };
}

/**
 * @summary tenant_id a usar en un INSERT para el contexto actual.
 *
 * El dueno escribe en su tenant 'default'; un usuario de tenant escribe en el
 * suyo. Sin tenant (y sin ser dueno) = throw (fail-closed).
 *
 * @param ctx - Contexto de tenant del request.
 * @returns Valor de tenant_id para la nueva fila.
 */
export function tenantIdForInsert(ctx: TenantContext): string {
  if (ctx.tenantId) return ctx.tenantId;
  if (ctx.isOwner) return DEFAULT_TENANT_ID;
  throw new Error('Tenant requerido: INSERT sin tenant_id (fail-closed).');
}

/**
 * @summary SELECT multiple con filtro de tenant automatico.
 */
export function dbAllTenant(database: Database, ctx: TenantContext, sql: string, params: SQLQueryBindings[] = []) {
  const filtered = withTenantFilter(ctx, sql, params);
  return database.prepare(filtered.sql).all(...filtered.params);
}

/**
 * @summary SELECT de una fila con filtro de tenant automatico (undefined si no pertenece).
 */
export function dbGetTenant<T = unknown>(database: Database, ctx: TenantContext, sql: string, params: SQLQueryBindings[] = []): T | undefined {
  const filtered = withTenantFilter(ctx, sql, params);
  // bun:sqlite devuelve null (no undefined) cuando no hay fila: normalizamos.
  return (database.prepare(filtered.sql).get(...filtered.params) ?? undefined) as T | undefined;
}

/**
 * @summary UPDATE / DELETE con filtro de tenant automatico.
 *
 * Devuelve el resultado de better-sqlite3; si changes === 0 la fila no existia
 * o pertenecia a otro tenant (el handler decide 404 vs 403).
 */
export function dbRunTenant(database: Database, ctx: TenantContext, sql: string, params: SQLQueryBindings[] = []) {
  const filtered = withTenantFilter(ctx, sql, params);
  return database.prepare(filtered.sql).run(...filtered.params);
}

/**
 * @summary Indica si una fila existe pero pertenece a otro tenant.
 *
 * Util para devolver 403 (cross-tenant, segun contrato) en vez de 404 cuando el
 * recurso existe pero no es accesible. El dueno nunca recibe true.
 *
 * @param database - Conexion SQLite.
 * @param ctx - Contexto de tenant del request.
 * @param table - Tabla a consultar (nombre literal, no interpolado por el usuario).
 * @param id - Identificador numerico de la fila.
 * @returns True si la fila existe fuera del alcance del tenant actual.
 */
export function belongsToOtherTenant(database: Database, ctx: TenantContext, table: string, id: number): boolean {
  if (ctx.isOwner) return false;
  // Deliberately unscoped (must see the other tenant's row to answer 403 instead of 404): GNORM N36.
  const row = runWithTenantScope(null, () => database
    .prepare(`SELECT tenant_id FROM ${table} WHERE id = ?`)
    .get(id)) as { tenant_id: string } | undefined;
  return !!row && row.tenant_id !== ctx.tenantId;
}
