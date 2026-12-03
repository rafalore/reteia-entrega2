/*
 * rbac.ts - Role-based access control, permissions and audit logs.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: db.ts, auth.ts.
 * License: see the LICENSE file at the project root.
 */
import { createMiddleware } from 'hono/factory';
import { db } from './db';
import { verifySession } from './auth';
import { getCookie } from 'hono/cookie';
import type { Context, Next } from 'hono';

/**
 * @summary RBAC role definition.
 */
export interface Role {
  id: number;
  name: string;
  description: string | null;
  is_default: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary RBAC permission definition.
 *
 * Permissions are named resource.action pairs, e.g. posts.publish.
 */
export interface Permission {
  id: number;
  name: string;
  description: string | null;
  resource: string;
  action: string;
  created_at: string;
}

/**
 * @summary Many-to-many link between a role and a permission.
 */
export interface RolePermission {
  role_id: number;
  permission_id: number;
}

/**
 * @summary Many-to-many link between a user and a role.
 */
export interface UserRole {
  user_id: number;
  role_id: number;
}

/**
 * @summary Audit log entry capturing who did what and from which IP.
 */
export interface AuditLog {
  id: number;
  user_id: number | null;
  username: string | null;
  action: string;
  resource: string;
  resource_id: string | null;
  details: string | null;
  ip_address: string | null;
  created_at: string;
}

// Default permissions grouped by resource.
/**
 * @summary Canonical list of RBAC permissions shipped with the panel.
 *
 * Each entry maps a dotted permission name (resource.action) to a human
 * description. Used to seed the permissions table on first run.
 */
// The canonical catalog and default role mapping live in rbac-catalog.ts so
// the runtime (this file) and scripts/migrate.ts seed from a single source.
import { ALL_SEED_PERMISSIONS, SEED_ROLE_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS } from './rbac-catalog';

export { DEFAULT_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS } from './rbac-catalog';

// Legacy role compatibility mapping (used while migrating existing users).
/**
 * @summary Compatibility alias for legacy admin/editor roles.
 *
 * Existing users with the old admin/editor role labels are mapped to the
 * equivalent permission sets until they are explicitly reassigned.
 */
export const LEGACY_ROLE_PERMISSIONS: Record<string, string[]> = {
  admin: DEFAULT_ROLE_PERMISSIONS.admin,
  editor: DEFAULT_ROLE_PERMISSIONS.editor,
};

// In-memory cache mapping user IDs to their resolved permission name sets.
let permissionCache: Map<number, Set<string>> = new Map();

/**
 * @summary Clear the per-user permission name cache.
 *
 * Must be called after any change to roles, permissions or user assignments so
 * permission checks pick up the new state.
 *
 * @returns Nothing.
 */
export function invalidatePermissionCache() {
  permissionCache = new Map();
}

/**
 * @summary Sync the full permission catalog into the database.
 *
 * The `permissions` table is global (no tenant_id), so a single seed covers
 * every tenant. Each catalog permission is upserted (description/resource/
 * action are refreshed to match the catalog) and the default role links are
 * added with INSERT ... ON CONFLICT DO NOTHING, so this is safe to run on
 * every boot: it heals catalog drift and links new permissions to their
 * default roles without ever removing existing (possibly customized) grants.
 * It never deletes permissions, roles, links, users, or tenants.
 *
 * @returns Nothing.
 */
export function ensurePermissionCatalog(): void {
  const seed = db.transaction(() => {
    const upsert = db.prepare(
      'INSERT INTO permissions (name, description, resource, action) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET description = excluded.description, resource = excluded.resource, action = excluded.action'
    );
    for (const p of ALL_SEED_PERMISSIONS) {
      upsert.run(p.name, p.description, p.resource, p.action);
    }

    const link = db.prepare(
      'INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?) ON CONFLICT DO NOTHING'
    );
    for (const [roleName, permNames] of Object.entries(SEED_ROLE_PERMISSIONS)) {
      const role = getRoleByName(roleName);
      if (!role) continue;
      for (const permName of permNames) {
        const perm = getPermissionByName(permName);
        if (perm) link.run(role.id, perm.id);
      }
    }
  });
  seed();
  invalidatePermissionCache();
}

/**
 * @summary Ensure the permission catalog (including test_reports.*) is seeded.
 *
 * Kept for backward compatibility with existing callers; delegates to
 * ensurePermissionCatalog, which is idempotent and additive-only.
 *
 * @returns Nothing.
 */
export function ensureTestReportPermissions(): void {
  ensurePermissionCatalog();
}

/**
 * @summary List all defined permissions ordered by resource and action.
 *
 * @returns Array of permission records.
 */
export function getAllPermissions(): Permission[] {
  return db.prepare('SELECT * FROM permissions ORDER BY resource, action').all() as Permission[];
}

/**
 * @summary Find a permission by its unique dotted name.
 *
 * @param name - Permission name, e.g. 'posts.publish'.
 * @returns The matching permission, or undefined if not found.
 */
export function getPermissionByName(name: string): Permission | undefined {
  return db.prepare('SELECT * FROM permissions WHERE name = ?').get(name) as Permission | undefined;
}

/**
 * @summary List all defined roles ordered by name.
 *
 * @returns Array of role records.
 */
export function getAllRoles(): Role[] {
  return db.prepare('SELECT * FROM roles ORDER BY name').all() as Role[];
}

/**
 * @summary Find a role by identifier.
 *
 * @param id - Role primary key.
 * @returns The matching role, or undefined if not found.
 */
export function getRoleById(id: number): Role | undefined {
  return db.prepare('SELECT * FROM roles WHERE id = ?').get(id) as Role | undefined;
}

/**
 * @summary Find a role by its unique name.
 *
 * @param name - Role name, e.g. 'admin'.
 * @returns The matching role, or undefined if not found.
 */
export function getRoleByName(name: string): Role | undefined {
  return db.prepare('SELECT * FROM roles WHERE name = ?').get(name) as Role | undefined;
}

/**
 * @summary List permissions assigned to a role.
 *
 * @param roleId - Role primary key.
 * @returns Array of permission records linked to the role.
 */
export function getRolePermissions(roleId: number): Permission[] {
  return db.prepare(`
    SELECT p.* FROM permissions p
    JOIN role_permissions rp ON rp.permission_id = p.id
    WHERE rp.role_id = ?
    ORDER BY p.resource, p.action
  `).all(roleId) as Permission[];
}

/**
 * @summary List roles assigned to a user.
 *
 * @param userId - User primary key.
 * @returns Array of role records assigned to the user.
 */
export function getUserRoles(userId: number): Role[] {
  return db.prepare(`
    SELECT r.* FROM roles r
    JOIN user_roles ur ON ur.role_id = r.id
    WHERE ur.user_id = ?
    ORDER BY r.name
  `).all(userId) as Role[];
}

/**
 * @summary Return the cached set of permission names for a user.
 *
 * Resolves permissions by joining user_roles → role_permissions → permissions.
 * The result is cached until a role or assignment change invalidates it.
 *
 * @param userId - User primary key.
 * @returns Set of dotted permission names (e.g. 'posts.publish').
 */
export function getUserPermissionNames(userId: number): Set<string> {
  if (permissionCache.has(userId)) {
    return permissionCache.get(userId)!;
  }

  const names = new Set<string>();
  const rows = db.prepare(`
    SELECT DISTINCT p.name FROM permissions p
    JOIN role_permissions rp ON rp.permission_id = p.id
    JOIN user_roles ur ON ur.role_id = rp.role_id
    WHERE ur.user_id = ?
  `).all(userId) as { name: string }[];

  for (const row of rows) {
    names.add(row.name);
  }

  permissionCache.set(userId, names);
  return names;
}

/**
 * @summary Check whether a user has a specific permission.
 *
 * system.admin is treated as a wildcard that grants every permission.
 *
 * @param userId - User primary key.
 * @param permission - Dotted permission name to check.
 * @returns True when the user holds the permission or is a superadmin.
 * @example
 * if (hasPermission(user.id, 'posts.publish')) { ... }
 */
export function hasPermission(userId: number, permission: string): boolean {
  return getUserPermissionNames(userId).has(permission) || getUserPermissionNames(userId).has('system.admin');
}

/**
 * @summary Check whether a user has any of the supplied permissions.
 *
 * @param userId - User primary key.
 * @param permissions - Permission names to check.
 * @returns True when the user holds at least one of the permissions or is a superadmin.
 * @example
 * if (hasAnyPermission(user.id, ['posts.edit', 'posts.publish'])) { ... }
 */
export function hasAnyPermission(userId: number, permissions: string[]): boolean {
  const perms = getUserPermissionNames(userId);
  if (perms.has('system.admin')) return true;
  return permissions.some(p => perms.has(p));
}

/**
 * @summary Assign a role to a user, ignoring duplicates.
 *
 * @param userId - User primary key.
 * @param roleId - Role primary key.
 * @returns Nothing.
 */
export function assignRoleToUser(userId: number, roleId: number) {
  db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)').run(userId, roleId);
  invalidatePermissionCache();
}

/**
 * @summary Remove a role assignment from a user.
 *
 * @param userId - User primary key.
 * @param roleId - Role primary key.
 * @returns Nothing.
 */
export function removeRoleFromUser(userId: number, roleId: number) {
  db.prepare('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?').run(userId, roleId);
  invalidatePermissionCache();
}

/**
 * @summary Replace all role assignments for a user.
 *
 * @param userId - User primary key.
 * @param roleIds - Role primary keys to assign.
 * @returns Nothing.
 * @example
 * setUserRoles(user.id, [1, 3]);
 */
export function setUserRoles(userId: number, roleIds: number[]) {
  db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(userId);
  const stmt = db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)');
  for (const roleId of roleIds) {
    stmt.run(userId, roleId);
  }
  invalidatePermissionCache();
}

/**
 * @summary Create a new RBAC role.
 *
 * @param name - Unique role name.
 * @param description - Optional human-readable description.
 * @returns The created role record.
 * @throws {Error} When the name is duplicated or the insert fails.
 */
export function createRole(name: string, description?: string): Role {
  const result = db.prepare(`
    INSERT INTO roles (name, description, is_default)
    VALUES (?, ?, 0)
  `).run(name, description || null);
  return getRoleById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update a role's name and description.
 *
 * @param id - Role primary key.
 * @param name - New role name.
 * @param description - Optional new description.
 * @returns Nothing.
 * @throws {Error} When the role is not found or the update fails.
 */
export function updateRole(id: number, name: string, description?: string) {
  db.prepare(`
    UPDATE roles SET name = ?, description = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(name, description || null, id);
}

/**
 * @summary Delete a role and its permission/user assignments.
 *
 * @param id - Role primary key.
 * @returns Nothing.
 * @throws {Error} When the delete operation fails.
 */
export function deleteRole(id: number) {
  db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(id);
  db.prepare('DELETE FROM user_roles WHERE role_id = ?').run(id);
  db.prepare('DELETE FROM roles WHERE id = ?').run(id);
  invalidatePermissionCache();
}

/**
 * @summary Replace the permissions assigned to a role.
 *
 * @param roleId - Role primary key.
 * @param permissionIds - Permission primary keys to assign.
 * @returns Nothing.
 * @example
 * setRolePermissions(adminRole.id, [1, 2, 5]);
 */
export function setRolePermissions(roleId: number, permissionIds: number[]) {
  db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleId);
  const stmt = db.prepare('INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
  for (const pid of permissionIds) {
    stmt.run(roleId, pid);
  }
  invalidatePermissionCache();
}

/**
 * @summary Persist a single audit log entry.
 *
 * @param entry - Audit log data (id and created_at are omitted).
 * @returns Nothing.
 * @throws {Error} When the database insert fails.
 */
export function createAuditLog(entry: Omit<AuditLog, 'id' | 'created_at'>) {
  db.prepare(`
    INSERT INTO audit_logs (user_id, username, action, resource, resource_id, details, ip_address)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.user_id ?? null,
    entry.username ?? null,
    entry.action,
    entry.resource,
    entry.resource_id ?? null,
    entry.details ?? null,
    entry.ip_address ?? null
  );
}

/**
 * @summary Return recent audit log entries.
 *
 * @param limit - Maximum number of entries to return (default 200).
 * @returns Array of audit log records, newest first.
 */
export function getAuditLogs(limit = 200): AuditLog[] {
  return db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?').all(limit) as AuditLog[];
}

/**
 * @summary Create an audit log entry from the current Hono request context.
 *
 * Extracts the authenticated user and client IP from the request before
 * delegating to {@link createAuditLog}.
 *
 * @param c - Hono request context.
 * @param action - Action being audited, e.g. 'posts.publish'.
 * @param resource - Resource type being acted on, e.g. 'posts'.
 * @param resourceId - Optional identifier of the affected resource.
 * @param details - Optional free-form details.
 * @returns Nothing.
 * @example
 * audit(c, 'posts.publish', 'posts', draft.id, 'Published to LinkedIn');
 */
export function audit(c: Context, action: string, resource: string, resourceId?: string | number, details?: string) {
  const user = (c as any).get('user');
  const ip = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || '';
  createAuditLog({
    user_id: user?.id ?? null,
    username: user?.username ?? null,
    action,
    resource,
    resource_id: resourceId !== undefined ? String(resourceId) : null,
    details: details ?? null,
    ip_address: ip,
  });
}

/**
 * @summary Hono middleware that requires one of the supplied permissions.
 *
 * Unauthenticated requests are redirected to /admin/login. Requests that pass
 * authentication but lack permission receive a 403 (JSON or HTML depending on
 * the Accept header). system.admin bypasses all permission checks.
 *
 * @param permissions - Permission names required to proceed.
 * @returns Hono middleware function.
 * @example
 * app.post('/admin/posts', requirePermission('posts.create'), createPostHandler);
 */
export function requirePermission(...permissions: string[]) {
  return createMiddleware(async (c: Context, next: Next) => {
    const token = getCookie(c, 'session');
    if (!token) return c.redirect('/admin/login');

    const session = await verifySession(token);
    if (!session) return c.redirect('/admin/login');

    const userId = session.id;
    const perms = getUserPermissionNames(userId);
    if (perms.has('system.admin')) {
      c.set('user', session);
      return next();
    }

    const allowed = permissions.some(p => perms.has(p));
    if (!allowed) {
      if (c.req.header('accept')?.includes('application/json')) {
        return c.json({ error: 'No tenés permiso para realizar esta acción.' }, 403);
      }
      return c.html(`<html><body><h1>403 - Acceso denegado</h1><p>No tenés permiso para realizar esta acción.</p><a href="/admin">Volver al dashboard</a></body></html>`, 403);
    }

    c.set('user', session);
    return next();
  });
}

/**
 * @summary Hono handler wrapper that ensures the caller is authenticated.
 *
 * Unlike {@link requirePermission}, this wrapper does not check a specific
 * permission; it only verifies the session and injects the user into the
 * handler.
 *
 * @param handler - Handler to execute once authenticated.
 * @returns Wrapped handler function.
 */
export function requireAuthOrPermission(handler: (c: Context, user: { id: number; username: string; role: string }) => any) {
  return async (c: Context) => {
    const token = getCookie(c, 'session');
    if (!token) return c.redirect('/admin/login');
    const session = await verifySession(token);
    if (!session) return c.redirect('/admin/login');
    return handler(c, session);
  };
}

/**
 * @summary Shorthand for {@link hasPermission}.
 *
 * @param userId - User primary key.
 * @param permission - Dotted permission name to check.
 * @returns True when the user holds the permission or is a superadmin.
 */
export function userCan(userId: number, permission: string): boolean {
  return hasPermission(userId, permission);
}
