/*
 * tenants.ts - ABM de tenants para el dueno (owner) de la plataforma.
 *
 * El dueno (user id=1 con tenant_id NULL) gestiona los tenants de la
 * instalacion: listar, crear, editar (name/partner_id), suspender y
 * reactivar. PROHIBIDO el borrado fisico: un tenant suspendido conserva
 * sus datos y puede reactivarse (contrato firmado con SgChat,
 * ai-bridge/ACUERDOS.md "MULTI-TENANT").
 *
 * Reglas de negocio:
 * - slug: unico, lowercase, caracteres [a-z0-9-]. Es tambien el id (TEXT PK).
 * - name: obligatorio.
 * - status: solo 'active' | 'suspended'.
 * - El tenant 'default' (instancia del dueno) no se puede suspender.
 *
 * Las funciones reciben la conexion como parametro opcional para poder
 * probarlas con bases en memoria (mismo patron que src/tenant.ts).
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: tenant.ts, db.ts,
 * scripts/migrate.ts (tabla tenants), index.ts (rutas /admin/tenants).
 * License: see the LICENSE file at the project root.
 */
import type { Database } from 'bun:sqlite';
import { db } from './db';
import { DEFAULT_TENANT_ID } from './tenant';

/**
 * @summary Fila de la tabla tenants.
 */
export interface TenantRow {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended';
  partner_id: string | null;
  created_at: string;
}

/**
 * @summary Slug valido: lowercase, solo [a-z0-9-].
 */
export const TENANT_SLUG_RE = /^[a-z0-9-]+$/;

export type TenantResult = { ok: true } | { ok: false; error: string };

/**
 * @summary Lista todos los tenants (solo la usa el dueno; sin filtro).
 */
export function listTenants(database: Database = db): TenantRow[] {
  return database.prepare('SELECT * FROM tenants ORDER BY created_at ASC').all() as TenantRow[];
}

/**
 * @summary Obtiene un tenant por id (undefined si no existe).
 */
export function getTenant(id: string, database: Database = db): TenantRow | undefined {
  return (database.prepare('SELECT * FROM tenants WHERE id = ?').get(id) ?? undefined) as TenantRow | undefined;
}

/**
 * @summary Valida name y slug de entrada. Devuelve un mensaje de error en
 * espanol (tuteo) o null si es valido.
 */
export function validateTenantInput(name: string, slug: string, database: Database = db): string | null {
  if (!name.trim()) {
    return 'El nombre es obligatorio. Poné el nombre comercial del tenant (el que ve el cliente).';
  }
  const cleanSlug = slug.trim();
  if (!cleanSlug) {
    return 'El slug es obligatorio. Es el identificador único del tenant (por ejemplo: "acme-sa").';
  }
  if (!TENANT_SLUG_RE.test(cleanSlug)) {
    return 'El slug solo puede tener letras minúsculas, números y guiones (por ejemplo: "acme-sa").';
  }
  const existing = database.prepare('SELECT id FROM tenants WHERE slug = ?').get(cleanSlug) as { id: string } | undefined;
  if (existing) {
    return `Ya existe un tenant con el slug "${cleanSlug}". Elegí otro identificador.`;
  }
  return null;
}

/**
 * @summary Crea un tenant. El id = slug (ambos TEXT, unicos).
 */
export function createTenant(
  input: { name: string; slug: string; partner_id?: string },
  database: Database = db
): TenantResult {
  const name = input.name.trim();
  const slug = input.slug.trim();
  const validationError = validateTenantInput(name, slug, database);
  if (validationError) return { ok: false, error: validationError };
  const partnerId = input.partner_id?.trim() || null;
  database.prepare('INSERT INTO tenants (id, name, slug, partner_id) VALUES (?, ?, ?, ?)').run(slug, name, slug, partnerId);
  return { ok: true };
}

/**
 * @summary Edita name y partner_id de un tenant existente.
 */
export function updateTenant(
  id: string,
  input: { name: string; partner_id?: string },
  database: Database = db
): TenantResult {
  const tenant = getTenant(id, database);
  if (!tenant) {
    return { ok: false, error: 'No encontramos ese tenant. Puede que haya sido eliminado: volvé al listado e intentá de nuevo.' };
  }
  const name = input.name.trim();
  if (!name) {
    return { ok: false, error: 'El nombre es obligatorio. Poné el nombre comercial del tenant (el que ve el cliente).' };
  }
  const partnerId = input.partner_id?.trim() || null;
  database.prepare('UPDATE tenants SET name = ?, partner_id = ? WHERE id = ?').run(name, partnerId, id);
  return { ok: true };
}

/**
 * @summary Cambia el status de un tenant (active | suspended). No borra nada.
 */
export function setTenantStatus(id: string, status: 'active' | 'suspended', database: Database = db): TenantResult {
  if (status !== 'active' && status !== 'suspended') {
    return { ok: false, error: 'Estado inválido: solo se admite "active" o "suspended".' };
  }
  const tenant = getTenant(id, database);
  if (!tenant) {
    return { ok: false, error: 'No encontramos ese tenant. Puede que haya sido eliminado: volvé al listado e intentá de nuevo.' };
  }
  if (id === DEFAULT_TENANT_ID && status === 'suspended') {
    return { ok: false, error: 'No podés suspender el tenant "default": es tu propia instalación. Si querés cortar el acceso, deshabilitá usuarios desde Configurar → Usuarios.' };
  }
  if (tenant.status === status) {
    return { ok: true };
  }
  database.prepare('UPDATE tenants SET status = ? WHERE id = ?').run(status, id);
  return { ok: true };
}

/**
 * @summary Cantidad de usuarios asignados a cada tenant (para la tabla).
 */
export function countUsersByTenant(database: Database = db): Record<string, number> {
  const rows = database.prepare('SELECT tenant_id, COUNT(*) AS n FROM users WHERE tenant_id IS NOT NULL GROUP BY tenant_id').all() as { tenant_id: string; n: number }[];
  return Object.fromEntries(rows.map(r => [r.tenant_id, r.n]));
}

/**
 * @summary Plan comercial de cada tenant, segun el ultimo snapshot de
 * entitlements disponible (tabla entitlement_snapshots, slice S2). Sin
 * snapshot = '—' (aun no se resolvieron entitlements para ese tenant).
 */
export function planByTenant(database: Database = db): Record<string, string> {
  const rows = database.prepare('SELECT tenant_id, payload FROM entitlement_snapshots').all() as { tenant_id: string; payload: string }[];
  const plans: Record<string, string> = {};
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.payload) as { plan?: string };
      if (parsed.plan) plans[row.tenant_id] = parsed.plan;
    } catch {
      // Snapshot corrupto: sin plan (fail-closed, se muestra '—').
    }
  }
  return plans;
}
