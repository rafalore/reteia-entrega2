/**
 * rbac-seed.test.ts - Permission catalog seeding tests
 *
 * Validates that ensurePermissionCatalog() heals catalog drift (permissions
 * deleted or never seeded), is idempotent, and is strictly additive: it must
 * never remove custom permissions, custom roles, custom role links, users or
 * tenants. The permissions table is global (no tenant_id), so a single seed
 * must cover every tenant without touching tenant-scoped data.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

/**
 * beforeAll - Bootstrap required environment secrets for the test run.
 *
 * Sets fallback PANEL_ENCRYPTION_KEY and SESSION_SECRET values so that
 * auth and encryption helpers used by the RBAC tests can initialise.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db } from './db';
import { createUser, deleteUser } from './auth';
import {
  getRoleByName,
  getPermissionByName,
  setUserRoles,
  hasPermission,
  ensurePermissionCatalog,
} from './rbac';
import { ALL_SEED_PERMISSIONS, SEED_ROLE_PERMISSIONS } from './rbac-catalog';

/**
 * Helper: snapshot the full permissions + role_permissions tables as sorted
 * JSON strings so two states can be compared for equality.
 */
function snapshotRbacTables(): { permissions: string; rolePermissions: string } {
  const permissions = (
    db.prepare('SELECT name, description, resource, action FROM permissions ORDER BY name').all() as Array<Record<string, unknown>>
  ).map((r) => JSON.stringify(r));
  const rolePermissions = (
    db
      .prepare(
        `SELECT r.name AS role, p.name AS permission
         FROM role_permissions rp
         JOIN roles r ON r.id = rp.role_id
         JOIN permissions p ON p.id = rp.permission_id
         ORDER BY r.name, p.name`
      )
      .all() as Array<Record<string, unknown>>
  ).map((r) => JSON.stringify(r));
  return { permissions: permissions.join('\n'), rolePermissions: rolePermissions.join('\n') };
}

/**
 * Permission catalog seeding - drift healing, idempotency and additivity.
 */
describe('permission catalog seeding', () => {
  /**
   * beforeEach - Remove leftover test fixtures.
   *
   * Cleans users, tenants and custom RBAC rows created by previous runs so
   * each test starts from a clean state.
   */
  beforeEach(() => {
    db.prepare("DELETE FROM users WHERE username LIKE 'seedtest-%'").run();
    db.prepare("DELETE FROM tenants WHERE id = 'seedtest-tenant'").run();
    db.prepare("DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE name = 'seedtest-role')").run();
    db.prepare("DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles WHERE name = 'seedtest-role')").run();
    db.prepare("DELETE FROM roles WHERE name = 'seedtest-role'").run();
    db.prepare("DELETE FROM permissions WHERE name LIKE 'seedtest.%'").run();
  });

  /**
   * afterEach - Same cleanup so a failed test cannot leak fixtures.
   */
  afterEach(() => {
    db.prepare("DELETE FROM users WHERE username LIKE 'seedtest-%'").run();
    db.prepare("DELETE FROM tenants WHERE id = 'seedtest-tenant'").run();
    db.prepare("DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE name = 'seedtest-role')").run();
    db.prepare("DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles WHERE name = 'seedtest-role')").run();
    db.prepare("DELETE FROM roles WHERE name = 'seedtest-role'").run();
    db.prepare("DELETE FROM permissions WHERE name LIKE 'seedtest.%'").run();
  });

  it('heals drift: reseeds missing catalog permissions and default role links', () => {
    // Simulate drift: crm.* was never seeded (or was deleted) on this database.
    db.prepare("DELETE FROM permissions WHERE name IN ('crm.view', 'crm.manage')").run();

    ensurePermissionCatalog();

    // Full catalog present, exactly once each.
    const count = db.prepare('SELECT COUNT(*) AS n FROM permissions').get() as { n: number };
    const uniqueNames = new Set(ALL_SEED_PERMISSIONS.map((p) => p.name));
    expect(count.n).toBeGreaterThanOrEqual(uniqueNames.size);
    for (const name of uniqueNames) {
      const rows = db.prepare('SELECT COUNT(*) AS n FROM permissions WHERE name = ?').get(name) as { n: number };
      expect(rows.n).toBe(1);
      expect(getPermissionByName(name)).toBeTruthy();
    }

    // Default role links restored: admin gets crm.*, editor only crm.view.
    const adminRole = getRoleByName('admin')!;
    const editorRole = getRoleByName('editor')!;
    const linkCount = db.prepare(
      'SELECT COUNT(*) AS n FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ? AND p.name = ?'
    );
    const linksFor = (roleId: number, permName: string): number =>
      (linkCount.get(roleId, permName) as { n: number }).n;
    expect(linksFor(adminRole.id, 'crm.view')).toBe(1);
    expect(linksFor(adminRole.id, 'crm.manage')).toBe(1);
    expect(linksFor(editorRole.id, 'crm.view')).toBe(1);
    expect(linksFor(editorRole.id, 'crm.manage')).toBe(0);
  });

  it('is idempotent: repeated runs change nothing', () => {
    ensurePermissionCatalog();
    const before = snapshotRbacTables();

    ensurePermissionCatalog();
    ensurePermissionCatalog();
    const after = snapshotRbacTables();

    expect(after.permissions).toBe(before.permissions);
    expect(after.rolePermissions).toBe(before.rolePermissions);
  });

  it('is additive-only: custom permissions, roles, links, users and tenants survive', async () => {
    // Custom fixtures: permission, role, link, tenant and a tenant user.
    db.prepare("INSERT INTO permissions (name, description, resource, action) VALUES ('seedtest.custom', 'Custom', 'seedtest', 'custom')").run();
    db.prepare("INSERT INTO roles (name, description, is_default) VALUES ('seedtest-role', 'Custom role', 0)").run();
    const customPerm = getPermissionByName('seedtest.custom')!;
    const customRole = getRoleByName('seedtest-role')!;
    db.prepare('INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(customRole.id, customPerm.id);
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('seedtest-tenant', 'Seed Test', 'seedtest-tenant')").run();
    const user = await createUser('seedtest-user', 'SeedPass123!', 'admin');
    db.prepare("UPDATE users SET tenant_id = 'seedtest-tenant' WHERE id = ?").run(user.id);
    const adminRole = getRoleByName('admin')!;
    setUserRoles(user.id, [adminRole.id]);

    ensurePermissionCatalog();
    ensurePermissionCatalog();

    // All custom rows intact.
    expect(getPermissionByName('seedtest.custom')).toBeTruthy();
    expect(getRoleByName('seedtest-role')).toBeTruthy();
    const customLink = db.prepare(
      'SELECT COUNT(*) AS n FROM role_permissions WHERE role_id = ? AND permission_id = ?'
    ).get(customRole.id, customPerm.id) as { n: number };
    expect(customLink.n).toBe(1);
    const tenantRow = db.prepare("SELECT COUNT(*) AS n FROM tenants WHERE id = 'seedtest-tenant'").get() as { n: number };
    expect(tenantRow.n).toBe(1);
    const userRow = db.prepare("SELECT tenant_id FROM users WHERE id = ?").get(user.id) as { tenant_id: string };
    expect(userRow.tenant_id).toBe('seedtest-tenant');

    // The tenant-scoped admin can still use a catalog permission.
    expect(hasPermission(user.id, 'crm.view')).toBe(true);

    deleteUser(user.id);
  });

  it('keeps the seed map consistent with the seeded catalog', () => {
    // Every permission referenced by the role map must exist in the catalog.
    const catalogNames = new Set(ALL_SEED_PERMISSIONS.map((p) => p.name));
    for (const [role, permNames] of Object.entries(SEED_ROLE_PERMISSIONS)) {
      expect(getRoleByName(role)).toBeTruthy();
      for (const permName of permNames) {
        expect(catalogNames.has(permName)).toBe(true);
      }
    }
  });
});
