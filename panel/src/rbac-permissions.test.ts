/**
 * rbac-permissions.test.ts - RBAC permission tests for social and intel modules
 *
 * Validates that default roles (admin, editor, viewer, superadmin) receive
 * the correct permissions for social management and social intelligence
 * features. It seeds temporary users, assigns roles, and asserts access
 * using the RBAC helpers against the application database.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';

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
  DEFAULT_PERMISSIONS,
} from './rbac';

/**
 * RBAC permissions for Fases 1-3 - Validate social and social_intel permissions per role.
 *
 * Seeds transient users, binds them to built-in roles, and asserts that
 * each role grants or denies the expected social and intelligence
 * permissions.
 */
describe('RBAC permissions for Fases 1-3', () => {
  /**
   * beforeEach - Remove leftover RBAC test users.
   *
   * Deletes any user whose username starts with 'rbac-' so that each test
   * starts from a clean authorization state.
   */
  beforeEach(() => {
    db.prepare("DELETE FROM users WHERE username LIKE 'rbac-%'").run();
  });

  it('los permisos social.* y social_intel.* existen', () => {
    const names = DEFAULT_PERMISSIONS.map(p => p.name);
    expect(names).toContain('social.view');
    expect(names).toContain('social.edit');
    expect(names).toContain('social_intel.view');
    expect(names).toContain('social_intel.refresh');
  });

  it('admin tiene todos los permisos sociales e inteligencia', async () => {
    const user = await createUser('rbac-admin', 'RbacPass123!', 'admin');
    const adminRole = getRoleByName('admin');
    expect(adminRole).toBeTruthy();
    setUserRoles(user.id, [adminRole!.id]); // Bind the user to the admin role.

    expect(hasPermission(user.id, 'social.view')).toBe(true);
    expect(hasPermission(user.id, 'social.edit')).toBe(true);
    expect(hasPermission(user.id, 'social_intel.view')).toBe(true);
    expect(hasPermission(user.id, 'social_intel.refresh')).toBe(true);
    expect(hasPermission(user.id, 'billing.view')).toBe(true);
    expect(hasPermission(user.id, 'billing.edit')).toBe(true);

    deleteUser(user.id); // Remove the transient test user.
  });

  it('editor solo tiene permisos view de social e inteligencia', async () => {
    const user = await createUser('rbac-editor', 'RbacPass123!', 'editor');
    const editorRole = getRoleByName('editor');
    expect(editorRole).toBeTruthy();
    setUserRoles(user.id, [editorRole!.id]); // Bind the user to the editor role.

    expect(hasPermission(user.id, 'social.view')).toBe(true);
    expect(hasPermission(user.id, 'social_intel.view')).toBe(true);
    expect(hasPermission(user.id, 'billing.view')).toBe(true);

    expect(hasPermission(user.id, 'social.edit')).toBe(false);
    expect(hasPermission(user.id, 'social_intel.refresh')).toBe(false);
    expect(hasPermission(user.id, 'billing.edit')).toBe(false);

    deleteUser(user.id); // Remove the transient test user.
  });

  it('viewer no tiene permisos sociales ni de inteligencia', async () => {
    const user = await createUser('rbac-viewer', 'RbacPass123!', 'editor');
    const viewerRole = getRoleByName('viewer');
    expect(viewerRole).toBeTruthy();
    setUserRoles(user.id, [viewerRole!.id]); // Bind the user to the viewer role.

    expect(hasPermission(user.id, 'social.view')).toBe(false);
    expect(hasPermission(user.id, 'social.edit')).toBe(false);
    expect(hasPermission(user.id, 'social_intel.view')).toBe(false);
    expect(hasPermission(user.id, 'social_intel.refresh')).toBe(false);
    expect(hasPermission(user.id, 'billing.view')).toBe(true);

    deleteUser(user.id); // Remove the transient test user.
  });

  it('superadmin tiene acceso total', async () => {
    const user = await createUser('rbac-super', 'RbacPass123!', 'admin');
    const superRole = getRoleByName('superadmin');
    expect(superRole).toBeTruthy();
    setUserRoles(user.id, [superRole!.id]); // Bind the user to the superadmin role.

    expect(hasPermission(user.id, 'social.view')).toBe(true);
    expect(hasPermission(user.id, 'social.edit')).toBe(true);
    expect(hasPermission(user.id, 'social_intel.view')).toBe(true);
    expect(hasPermission(user.id, 'social_intel.refresh')).toBe(true);

    deleteUser(user.id); // Remove the transient test user.
  });
});
