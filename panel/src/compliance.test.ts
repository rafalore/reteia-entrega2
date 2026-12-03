/**
 * compliance.test.ts - Unit tests for the automatic GDPR/LGPD compliance checks.
 *
 * Covers the shape of every check result and the real behaviour of each check
 * against the test database (settings, audit activity, retention policies,
 * RBAC and the personal-data inventory counts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, afterEach } from 'bun:test';
import { db, getAppSetting, setAppSetting, deleteAppSetting } from './db';
import { runComplianceChecks, getPersonalDataCounts } from './compliance';
import { compliancePage } from './views';

/**
 * cleanupTestData - Restore app_settings touched by these tests.
 */
function cleanupTestData() {
  for (const key of ['privacy_contact_email', 'privacy_policy_url']) {
    const prev = initialSettings.get(key);
    if (prev === undefined) deleteAppSetting(key);
    else setAppSetting(key, prev);
  }
  db.exec("DELETE FROM audit_logs WHERE action = 'compliance-test'");
}

const initialSettings = new Map<string, string | undefined>([
  ['privacy_contact_email', getAppSetting('privacy_contact_email')],
  ['privacy_policy_url', getAppSetting('privacy_policy_url')],
]);

afterEach(() => {
  cleanupTestData();
});

describe('compliance checks', () => {
  it('cada check devuelve { id, label, ok, detail }', () => {
    const checks = runComplianceChecks();
    expect(checks.length).toBeGreaterThanOrEqual(6);
    const ids = new Set<string>();
    for (const check of checks) {
      expect(typeof check.id).toBe('string');
      expect(check.id.length).toBeGreaterThan(0);
      expect(typeof check.label).toBe('string');
      expect(check.label.length).toBeGreaterThan(0);
      expect(typeof check.ok).toBe('boolean');
      expect(typeof check.detail).toBe('string');
      expect(ids.has(check.id)).toBe(false);
      ids.add(check.id);
    }
  });

  it('privacy-contact OK cuando privacy_contact_email es un email válido', () => {
    setAppSetting('privacy_contact_email', 'privacidad@example.com');
    const check = runComplianceChecks().find(c => c.id === 'privacy-contact');
    expect(check?.ok).toBe(true);
    expect(check?.detail).toContain('privacidad@example.com');

    setAppSetting('privacy_contact_email', 'no-es-un-email');
    expect(runComplianceChecks().find(c => c.id === 'privacy-contact')?.ok).toBe(false);

    deleteAppSetting('privacy_contact_email');
    const missing = runComplianceChecks().find(c => c.id === 'privacy-contact');
    expect(missing?.ok).toBe(false);
    expect(missing?.detail).toContain('GAP');
  });

  it('privacy-policy-url OK solo con URL http(s) configurada', () => {
    setAppSetting('privacy_policy_url', 'https://example.com/privacidad');
    expect(runComplianceChecks().find(c => c.id === 'privacy-policy-url')?.ok).toBe(true);

    setAppSetting('privacy_policy_url', 'example.com/privacidad');
    expect(runComplianceChecks().find(c => c.id === 'privacy-policy-url')?.ok).toBe(false);

    deleteAppSetting('privacy_policy_url');
    const missing = runComplianceChecks().find(c => c.id === 'privacy-policy-url');
    expect(missing?.ok).toBe(false);
    expect(missing?.detail).toContain('GAP');
  });

  it('encryption-key OK cuando PANEL_ENCRYPTION_KEY tiene 16+ caracteres', () => {
    const prev = process.env.PANEL_ENCRYPTION_KEY;
    process.env.PANEL_ENCRYPTION_KEY = 'clave-de-test-de-32-caracteres!!';
    expect(runComplianceChecks().find(c => c.id === 'encryption-key')?.ok).toBe(true);

    process.env.PANEL_ENCRYPTION_KEY = 'corta';
    const check = runComplianceChecks().find(c => c.id === 'encryption-key');
    expect(check?.ok).toBe(false);
    expect(check?.detail).toContain('GAP');

    if (prev === undefined) delete process.env.PANEL_ENCRYPTION_KEY;
    else process.env.PANEL_ENCRYPTION_KEY = prev;
  });

  it('audit-active OK cuando hay entradas de auditoría recientes', () => {
    db.prepare(
      "INSERT INTO audit_logs (user_id, username, action, resource, created_at) VALUES (NULL, NULL, 'compliance-test', 'test', datetime('now'))"
    ).run();
    const check = runComplianceChecks().find(c => c.id === 'audit-active');
    expect(check?.ok).toBe(true);
    expect(check?.detail).toMatch(/\d+ entradas/);
  });

  it('retention-configured OK con las políticas sembradas por defecto', () => {
    const check = runComplianceChecks().find(c => c.id === 'retention-configured');
    expect(check?.ok).toBe(true);
  });

  it('rbac-active OK con roles y permisos sembrados', () => {
    const check = runComplianceChecks().find(c => c.id === 'rbac-active');
    expect(check?.ok).toBe(true);
    expect(check?.detail).toMatch(/\d+ roles y \d+ permisos/);
  });

  it('deletion-workflow OK con las tablas GDPR disponibles', () => {
    const check = runComplianceChecks().find(c => c.id === 'deletion-workflow');
    expect(check?.ok).toBe(true);
  });
});

describe('compliancePage', () => {
  it('renderiza los checks con estado OK/GAP y el inventario de tablas', () => {
    const checks = runComplianceChecks();
    const counts = getPersonalDataCounts();
    const html = compliancePage({ username: 'admin', role: 'admin' }, { checks, counts });
    expect(html).toContain('Estado de cumplimiento GDPR / LGPD');
    expect(html).toContain('Checks automáticos');
    expect(html).toContain('Registros con datos personales por tabla');
    expect(html).toContain('/admin/docs/GDPR_LGPD.md');
    expect(html).toContain('<code>users</code>');
    const okCount = checks.filter(c => c.ok).length;
    expect(html).toContain(`${okCount}/${checks.length} OK`);
  });
});

describe('personal data inventory counts', () => {  it('devuelve conteos por tabla sin lanzar excepciones', () => {
    const before = getPersonalDataCounts().find(c => c.table === 'users')?.count ?? 0;
    db.prepare(
      "INSERT INTO users (username, password_hash, totp_secret, role) VALUES ('compliance-test-user', 'hash', 'secret', 'editor')"
    ).run();
    try {
      const counts = getPersonalDataCounts();
      expect(counts.length).toBeGreaterThan(10);
      const users = counts.find(c => c.table === 'users');
      expect(users).toBeDefined();
      expect(users?.count).toBe(before + 1);
      for (const entry of counts) {
        expect(typeof entry.count).toBe('number');
        expect(entry.count).toBeGreaterThanOrEqual(0);
        expect(entry.description.length).toBeGreaterThan(0);
      }
    } finally {
      db.exec("DELETE FROM users WHERE username = 'compliance-test-user'");
    }
  });

  it('incluye las categorías de datos personales documentadas', () => {
    const tables = new Set(getPersonalDataCounts().map(c => c.table));
    for (const expected of [
      'users',
      'email_subscriptions',
      'social_inbox_items',
      'login_attempts',
      'audit_logs',
      'cookie_consent',
      'gdpr_deletion_requests',
      'user_data_exports',
    ]) {
      expect(tables.has(expected)).toBe(true);
    }
  });
});
