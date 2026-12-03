/**
 * gdpr.test.ts - Unit tests for GDPR/LGPD data lifecycle helpers.
 *
 * Covers retention policies, personal-data inventory, data export, deletion
 * requests and cookie-consent storage.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, afterAll } from 'bun:test';
import { db } from './db';
import {
  getAllRetentionPolicies,
  upsertRetentionPolicy,
  getRetentionPolicyByTable,
  deleteRetentionPolicy,
  buildPersonalDataInventory,
  createDataExportRequest,
  completeDataExport,
  getDataExportById,
  getDataExportsByUser,
  createDeletionRequest,
  getDeletionRequestById,
  approveDeletionRequest,
  executeDeletionRequest,
  saveCookieConsent,
  getCookieConsentById,
  parseConsentPreferences,
} from './gdpr';

/**
 * cleanupTestData - Remove rows created by GDPR tests.
 */
function cleanupTestData() {
  db.exec("DELETE FROM cookie_consent WHERE consent_id LIKE 'gdpr-test-%'");
  db.exec("DELETE FROM user_data_exports WHERE requested_by IN (SELECT id FROM users WHERE username LIKE 'gdpr-test-%')");
  db.exec("DELETE FROM gdpr_deletion_requests WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'gdpr-test-%')");
  db.exec("DELETE FROM collision_locks WHERE locked_by IN (SELECT id FROM users WHERE username LIKE 'gdpr-test-%')");
  db.exec("DELETE FROM data_retention_policies WHERE table_name LIKE 'gdpr_test_%'");
  db.exec("DELETE FROM login_attempts WHERE username LIKE 'gdpr-test-%'");
  db.exec("DELETE FROM users WHERE username LIKE 'gdpr-test-%'");
}

/**
 * createUser - Insert a minimal test user and return its numeric ID.
 */
function createUser(username: string) {
  return Number(
    db
      .prepare('INSERT INTO users (username, password_hash, totp_secret, role) VALUES (?, ?, ?, ?)')
      .run(username, 'hash', 'secret', 'editor').lastInsertRowid
  );
}

beforeEach(() => {
  cleanupTestData();
});

afterAll(() => {
  cleanupTestData();
});

describe('GDPR / LGPD', () => {
  it('upserts and deletes retention policies', () => {
    const tableName = 'gdpr_test_docs';
    const created = upsertRetentionPolicy({
      table_name: tableName,
      retention_days: 180,
      purpose: 'Test documents',
      legal_basis: 'contract',
      automatic_deletion: 1,
    });
    expect(created.table_name).toBe(tableName);
    expect(created.retention_days).toBe(180);
    expect(created.legal_basis).toBe('contract');

    const found = getRetentionPolicyByTable(tableName);
    expect(found).toBeDefined();
    expect(found?.id).toBe(created.id);

    deleteRetentionPolicy(created.id);
    expect(getRetentionPolicyByTable(tableName)).toBeNull();
  });

  it('builds a personal-data inventory for a user', () => {
    const userId = createUser('gdpr-test-inventory');
    const inventory = buildPersonalDataInventory(userId);
    expect(inventory.user_id).toBe(userId);
    expect(inventory.total_records).toBeGreaterThan(0);
    expect(inventory.tables.some((t) => t.table === 'users')).toBe(true);
  });

  it('creates and completes a data export', () => {
    const userId = createUser('gdpr-test-export');
    const request = createDataExportRequest(userId, userId);
    expect(request.status).toBe('pending');

    const payload = { sample: 'data', user_id: userId };
    const completed = completeDataExport(request.id, payload);
    expect(completed.status).toBe('ready');
    expect(completed.result_json).toContain('sample');

    const exports = getDataExportsByUser(userId);
    expect(exports.length).toBe(1);
    expect(exports[0].status).toBe('ready');
  });

  it('executes a deletion request and removes personal data', () => {
    const userId = createUser('gdpr-test-delete');
    db.prepare('INSERT INTO collision_locks (resource_type, resource_id, locked_by, expires_at, session_id) VALUES (?, ?, ?, ?, ?)').run(
      'test_resource',
      '42',
      userId,
      '2099-12-31T23:59:59Z',
      'session-gdpr'
    );

    const request = createDeletionRequest(userId, 'Test deletion');
    expect(request.status).toBe('pending');

    const approved = approveDeletionRequest(request.id, userId);
    expect(approved.status).toBe('approved');

    const { request: executed, summary } = executeDeletionRequest(request.id, userId);
    expect(executed.status).toBe('completed');
    expect(summary.collision_locks).toBe(1);

    const after = getDeletionRequestById(request.id);
    expect(after?.status).toBe('completed');

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    expect(user).toBeNull();
    const lock = db.prepare('SELECT * FROM collision_locks WHERE locked_by = ?').get(userId);
    expect(lock).toBeNull();
  });

  it('saves and parses cookie consent', () => {
    const consentId = 'gdpr-test-consent-1';
    const saved = saveCookieConsent(consentId, { necessary: true, analytics: true, marketing: false });
    expect(saved.consent_id).toBe(consentId);

    const found = getCookieConsentById(consentId);
    expect(found).toBeDefined();

    const prefs = parseConsentPreferences(found);
    expect(prefs.necessary).toBe(true);
    expect(prefs.analytics).toBe(true);
    expect(prefs.marketing).toBe(false);
    expect(prefs.timestamp).toBeString();
  });
});
