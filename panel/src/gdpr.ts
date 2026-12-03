/**
 * gdpr.ts - GDPR/LGPD data lifecycle helpers.
 *
 * Manages data retention policies, personal-data inventory, user exports,
 * deletion requests and cookie-consent records.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { db } from './db';
import { randomBytes } from 'crypto';

/**
 * @summary Data retention policy record.
 */
export interface DataRetentionPolicy {
  id: number;
  table_name: string;
  retention_days: number;
  purpose: string;
  legal_basis: string;
  automatic_deletion: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary User data export request record.
 */
export interface UserDataExport {
  id: number;
  user_id: number;
  requested_by: number;
  status: 'pending' | 'ready' | 'error';
  result_json: string | null;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
}

/**
 * @summary Personal data deletion request record.
 */
export interface GdprDeletionRequest {
  id: number;
  user_id: number | null;
  status: 'pending' | 'approved' | 'rejected' | 'completed';
  notes: string | null;
  created_at: string;
  completed_at: string | null;
  completed_by: number | null;
}

/**
 * @summary Cookie consent record.
 */
export interface CookieConsent {
  id: number;
  consent_id: string;
  preferences_json: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Personal data inventory entry for a single table.
 */
export interface PersonalDataInventoryItem {
  table: string;
  column: string;
  description: string;
  legal_basis: string;
  retention_days: number | null;
  sample_count: number;
}

/**
 * @summary Result of a personal data inventory for a user.
 */
export interface PersonalDataInventory {
  user_id: number;
  tables: PersonalDataInventoryItem[];
  total_records: number;
}

// --------------------------------------------------------------------------
// Schema bootstrap / migrations for GDPR tables are also present in db.ts and
// scripts/migrate.ts. The statements below keep the module self-healing when
// imported before those files run.
// --------------------------------------------------------------------------

db.exec(`
  CREATE TABLE IF NOT EXISTS data_retention_policies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_name TEXT UNIQUE NOT NULL,
    retention_days INTEGER NOT NULL DEFAULT 365,
    purpose TEXT NOT NULL DEFAULT '',
    legal_basis TEXT NOT NULL DEFAULT 'legitimate_interest',
    automatic_deletion INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_data_retention_policies_table ON data_retention_policies(table_name);

  CREATE TABLE IF NOT EXISTS user_data_exports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    requested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'ready', 'error')),
    result_json TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_user_data_exports_user_id ON user_data_exports(user_id);
  CREATE INDEX IF NOT EXISTS idx_user_data_exports_status ON user_data_exports(status);

  CREATE TABLE IF NOT EXISTS gdpr_deletion_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'completed')),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TEXT,
    completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_gdpr_deletion_requests_user_id ON gdpr_deletion_requests(user_id);
  CREATE INDEX IF NOT EXISTS idx_gdpr_deletion_requests_status ON gdpr_deletion_requests(status);

  CREATE TABLE IF NOT EXISTS cookie_consent (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    consent_id TEXT UNIQUE NOT NULL,
    preferences_json TEXT NOT NULL DEFAULT '{}',
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_cookie_consent_consent_id ON cookie_consent(consent_id);
`);

// --------------------------------------------------------------------------
// Default retention policies shipped with the panel.
// --------------------------------------------------------------------------

const DEFAULT_RETENTION_POLICIES: Omit<DataRetentionPolicy, 'id' | 'created_at' | 'updated_at'>[] = [
  { table_name: 'drafts', retention_days: 1825, purpose: 'Content drafts created by users', legal_basis: 'contract', automatic_deletion: 0 },
  { table_name: 'publications', retention_days: 1825, purpose: 'Published content history', legal_basis: 'contract', automatic_deletion: 0 },
  { table_name: 'generation_jobs', retention_days: 365, purpose: 'AI generation audit trail', legal_basis: 'legitimate_interest', automatic_deletion: 1 },
  { table_name: 'research_jobs', retention_days: 365, purpose: 'Research advisor audit trail', legal_basis: 'legitimate_interest', automatic_deletion: 1 },
  { table_name: 'login_attempts', retention_days: 90, purpose: 'Security and abuse prevention', legal_basis: 'legal_obligation', automatic_deletion: 1 },
  { table_name: 'security_events', retention_days: 365, purpose: 'Security monitoring', legal_basis: 'legal_obligation', automatic_deletion: 1 },
  { table_name: 'audit_logs', retention_days: 2555, purpose: 'Audit and compliance', legal_basis: 'legal_obligation', automatic_deletion: 0 },
  { table_name: 'media_assets', retention_days: 1825, purpose: 'Uploaded media library', legal_basis: 'contract', automatic_deletion: 0 },
  { table_name: 'social_inbox_items', retention_days: 1095, purpose: 'Social inbox messages', legal_basis: 'contract', automatic_deletion: 0 },
  { table_name: 'saved_replies', retention_days: 1825, purpose: 'Saved reply templates', legal_basis: 'contract', automatic_deletion: 0 },
];

/**
 * @summary Seed default retention policies unless they already exist.
 */
export function seedDefaultRetentionPolicies(): void {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO data_retention_policies
    (table_name, retention_days, purpose, legal_basis, automatic_deletion)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const p of DEFAULT_RETENTION_POLICIES) {
    insert.run(p.table_name, p.retention_days, p.purpose, p.legal_basis, p.automatic_deletion);
  }
}

// Seed on module load so fresh databases have sensible defaults.
seedDefaultRetentionPolicies();

// --------------------------------------------------------------------------
// Retention policy CRUD
// --------------------------------------------------------------------------

/**
 * @summary List all data retention policies ordered by table name.
 */
export function getAllRetentionPolicies(): DataRetentionPolicy[] {
  return db.prepare('SELECT * FROM data_retention_policies ORDER BY table_name').all() as DataRetentionPolicy[];
}

/**
 * @summary Find a retention policy by identifier.
 */
export function getRetentionPolicyById(id: number): DataRetentionPolicy | undefined {
  return db.prepare('SELECT * FROM data_retention_policies WHERE id = ?').get(id) as DataRetentionPolicy | undefined;
}

/**
 * @summary Find a retention policy by table name.
 */
export function getRetentionPolicyByTable(tableName: string): DataRetentionPolicy | undefined {
  return db.prepare('SELECT * FROM data_retention_policies WHERE table_name = ?').get(tableName) as DataRetentionPolicy | undefined;
}

/**
 * @summary Create or update a retention policy.
 */
export function upsertRetentionPolicy(fields: {
  table_name: string;
  retention_days: number;
  purpose: string;
  legal_basis: string;
  automatic_deletion: number;
}): DataRetentionPolicy {
  const existing = getRetentionPolicyByTable(fields.table_name);
  if (existing) {
    db.prepare(`
      UPDATE data_retention_policies
      SET retention_days = ?, purpose = ?, legal_basis = ?, automatic_deletion = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(fields.retention_days, fields.purpose, fields.legal_basis, fields.automatic_deletion, existing.id);
    return getRetentionPolicyById(existing.id)!;
  }
  const result = db.prepare(`
    INSERT INTO data_retention_policies (table_name, retention_days, purpose, legal_basis, automatic_deletion)
    VALUES (?, ?, ?, ?, ?)
  `).run(fields.table_name, fields.retention_days, fields.purpose, fields.legal_basis, fields.automatic_deletion);
  return getRetentionPolicyById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Delete a retention policy.
 */
export function deleteRetentionPolicy(id: number): void {
  db.prepare('DELETE FROM data_retention_policies WHERE id = ?').run(id);
}

// --------------------------------------------------------------------------
// Personal data inventory
// --------------------------------------------------------------------------

/**
 * @summary Known personal-data carrying tables and their owner columns.
 *
 * The inventory is intentionally explicit: each table maps to the column that
 * identifies the data subject. This keeps the GDPR report auditable and avoids
 * accidental full-table scans on large unrelated tables.
 */
const PERSONAL_DATA_TABLES: { table: string; column: string; description: string }[] = [
  { table: 'users', column: 'id', description: 'Account credentials and role' },
  { table: 'drafts', column: 'id', description: 'Drafts created by the user (inferred from authorship metadata where available)' },
  { table: 'publications', column: 'id', description: 'Published content linked to user drafts' },
  { table: 'generation_jobs', column: 'user_id', description: 'AI content generation jobs' },
  { table: 'research_jobs', column: 'user_id', description: 'Research advisor jobs' },
  { table: 'media_assets', column: 'created_by', description: 'Uploaded media files' },
  { table: 'saved_replies', column: 'created_by', description: 'Saved reply templates' },
  { table: 'social_inbox_items', column: 'account_id', description: 'Social inbox items (account-level)' },
  { table: 'draft_edit_locks', column: 'user_id', description: 'Collaborative editing locks' },
  { table: 'collision_locks', column: 'locked_by', description: 'Resource collision locks' },
  { table: 'audit_logs', column: 'user_id', description: 'Audit log entries' },
  { table: 'login_attempts', column: 'username', description: 'Login attempt records (by username)' },
  { table: 'user_data_exports', column: 'user_id', description: 'Data export requests' },
  { table: 'gdpr_deletion_requests', column: 'user_id', description: 'Deletion requests' },
];

/**
 * @summary Build a personal-data inventory for a user.
 *
 * For tables with user_id/created_by/locked_by columns the count is direct.
 * For tables where ownership is indirect (drafts, publications, inbox items)
 * the helper falls back to a best-effort approximation and never raises.
 */
export function buildPersonalDataInventory(userId: number): PersonalDataInventory {
  const user = db.prepare('SELECT username FROM users WHERE id = ?').get(userId) as { username: string } | undefined;
  const username = user?.username;
  const tables: PersonalDataInventoryItem[] = [];
  let totalRecords = 0;

  for (const meta of PERSONAL_DATA_TABLES) {
    let count = 0;
    let retentionDays: number | null = null;
    let legalBasis = 'legitimate_interest';
    try {
      const policy = getRetentionPolicyByTable(meta.table);
      if (policy) {
        retentionDays = policy.retention_days;
        legalBasis = policy.legal_basis;
      }

      if (meta.column === 'id' && meta.table === 'users') {
        count = Number((db.prepare('SELECT COUNT(*) as c FROM users WHERE id = ?').get(userId) as { c: number }).c);
      } else if (['user_id', 'created_by', 'locked_by', 'completed_by', 'requested_by'].includes(meta.column)) {
        count = Number((db.prepare(`SELECT COUNT(*) as c FROM ${meta.table} WHERE ${meta.column} = ?`).get(userId) as { c: number }).c);
      } else if (meta.table === 'login_attempts' && username) {
        count = Number((db.prepare('SELECT COUNT(*) as c FROM login_attempts WHERE username = ?').get(username) as { c: number }).c);
      } else if (meta.table === 'drafts' && username) {
        count = Number((db.prepare('SELECT COUNT(*) as c FROM drafts WHERE id IN (SELECT draft_id FROM draft_edit_locks WHERE username = ?)').get(username) as { c: number }).c);
      } else if (meta.table === 'publications' && username) {
        count = Number((db.prepare(`
          SELECT COUNT(*) as c FROM publications
          WHERE draft_id IN (SELECT draft_id FROM draft_edit_locks WHERE username = ?)
        `).get(username) as { c: number }).c);
      } else if (meta.table === 'social_inbox_items') {
        count = Number((db.prepare('SELECT COUNT(*) as c FROM social_inbox_items').get() as { c: number }).c);
      } else {
        count = 0;
      }
    } catch {
      count = 0;
    }
    if (count > 0) {
      tables.push({
        table: meta.table,
        column: meta.column,
        description: meta.description,
        legal_basis: legalBasis,
        retention_days: retentionDays,
        sample_count: count,
      });
      totalRecords += count;
    }
  }

  return { user_id: userId, tables, total_records: totalRecords };
}

// --------------------------------------------------------------------------
// Data export
// --------------------------------------------------------------------------

/**
 * @summary Export personal data for a user as a structured JSON object.
 *
 * The export includes account information, inventory summary, and a sample of
 * records from each known personal-data table. It is designed to satisfy GDPR
 * Article 15 and LGPD Chapter 2 requests without exposing passwords or secrets.
 */
export function exportUserData(userId: number): Record<string, unknown> {
  const user = db.prepare('SELECT id, username, role, created_at, updated_at FROM users WHERE id = ?').get(userId) as
    | { id: number; username: string; role: string; created_at: string; updated_at: string }
    | undefined;
  if (!user) {
    throw new Error('User not found');
  }

  const inventory = buildPersonalDataInventory(userId);
  const records: Record<string, unknown[]> = {};

  for (const item of inventory.tables) {
    try {
      let rows: unknown[] = [];
      if (item.table === 'users') {
        rows = [user];
      } else if (['user_id', 'created_by', 'locked_by', 'completed_by', 'requested_by'].includes(item.column)) {
        rows = db.prepare(`SELECT * FROM ${item.table} WHERE ${item.column} = ? LIMIT 500`).all(userId);
      } else if (item.table === 'login_attempts') {
        rows = db.prepare('SELECT * FROM login_attempts WHERE username = ? LIMIT 500').all(user.username);
      } else if (item.table === 'drafts') {
        rows = db.prepare('SELECT * FROM drafts WHERE id IN (SELECT draft_id FROM draft_edit_locks WHERE username = ?) LIMIT 500').all(user.username);
      } else if (item.table === 'publications') {
        rows = db.prepare(`
          SELECT * FROM publications
          WHERE draft_id IN (SELECT draft_id FROM draft_edit_locks WHERE username = ?)
          LIMIT 500
        `).all(user.username);
      } else if (item.table === 'social_inbox_items') {
        rows = db.prepare('SELECT * FROM social_inbox_items LIMIT 500').all();
      }
      records[item.table] = sanitizeExportRows(rows);
    } catch {
      records[item.table] = [];
    }
  }

  return {
    exported_at: new Date().toISOString(),
    user,
    inventory,
    records,
  };
}

/**
 * @summary Remove sensitive fields from exported rows.
 */
function sanitizeExportRows(rows: unknown[]): unknown[] {
  const sensitive = new Set(['password_hash', 'totp_secret', 'access_token', 'refresh_token', 'api_key']);
  return rows.map((row: any) => {
    const copy = { ...row };
    for (const key of Object.keys(copy)) {
      if (sensitive.has(key)) {
        copy[key] = '[REDACTED]';
      }
    }
    return copy;
  });
}

/**
 * @summary Create a user data export request.
 */
export function createDataExportRequest(userId: number, requestedBy: number): UserDataExport {
  const result = db.prepare(`
    INSERT INTO user_data_exports (user_id, requested_by, status, result_json)
    VALUES (?, ?, 'pending', NULL)
  `).run(userId, requestedBy);
  return getDataExportById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Find an export request by identifier.
 */
export function getDataExportById(id: number): UserDataExport | undefined {
  return db.prepare('SELECT * FROM user_data_exports WHERE id = ?').get(id) as UserDataExport | undefined;
}

/**
 * @summary List export requests for a user.
 */
export function getDataExportsByUser(userId: number): UserDataExport[] {
  return db.prepare('SELECT * FROM user_data_exports WHERE user_id = ? ORDER BY created_at DESC').all(userId) as UserDataExport[];
}

/**
 * @summary Mark an export request as ready with the exported payload.
 */
export function completeDataExport(id: number, payload: Record<string, unknown>): UserDataExport {
  db.prepare(`
    UPDATE user_data_exports
    SET status = 'ready', result_json = ?, completed_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(JSON.stringify(payload), id);
  return getDataExportById(id)!;
}

/**
 * @summary Mark an export request as failed.
 */
export function failDataExport(id: number, errorMessage: string): UserDataExport {
  db.prepare(`
    UPDATE user_data_exports
    SET status = 'error', error_message = ?, completed_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(errorMessage, id);
  return getDataExportById(id)!;
}

// --------------------------------------------------------------------------
// Deletion requests
// --------------------------------------------------------------------------

/**
 * @summary Create a personal-data deletion request.
 */
export function createDeletionRequest(userId: number, notes?: string): GdprDeletionRequest {
  const result = db.prepare(`
    INSERT INTO gdpr_deletion_requests (user_id, status, notes)
    VALUES (?, 'pending', ?)
  `).run(userId, notes ?? null);
  return getDeletionRequestById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Find a deletion request by identifier.
 */
export function getDeletionRequestById(id: number): GdprDeletionRequest | undefined {
  return db.prepare('SELECT * FROM gdpr_deletion_requests WHERE id = ?').get(id) as GdprDeletionRequest | undefined;
}

/**
 * @summary List deletion requests ordered by most recent first.
 */
export function getAllDeletionRequests(): GdprDeletionRequest[] {
  return db.prepare('SELECT * FROM gdpr_deletion_requests ORDER BY created_at DESC').all() as GdprDeletionRequest[];
}

/**
 * @summary List deletion requests for a user.
 */
export function getDeletionRequestsByUser(userId: number): GdprDeletionRequest[] {
  return db.prepare('SELECT * FROM gdpr_deletion_requests WHERE user_id = ? ORDER BY created_at DESC').all(userId) as GdprDeletionRequest[];
}

/**
 * @summary Approve a deletion request.
 */
export function approveDeletionRequest(id: number, approvedBy: number): GdprDeletionRequest {
  db.prepare(`
    UPDATE gdpr_deletion_requests
    SET status = 'approved', completed_by = ?, completed_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(approvedBy, id);
  return getDeletionRequestById(id)!;
}

/**
 * @summary Reject a deletion request.
 */
export function rejectDeletionRequest(id: number, approvedBy: number, reason: string): GdprDeletionRequest {
  db.prepare(`
    UPDATE gdpr_deletion_requests
    SET status = 'rejected', completed_by = ?, completed_at = CURRENT_TIMESTAMP, notes = ?
    WHERE id = ?
  `).run(approvedBy, reason, id);
  return getDeletionRequestById(id)!;
}

/**
 * @summary Execute an approved deletion request.
 *
 * Deletes personal data while preserving non-identifiable audit/aggregate rows
 * where required by legal obligations. Returns a summary of affected tables.
 */
export function executeDeletionRequest(id: number, approvedBy: number): { request: GdprDeletionRequest; summary: Record<string, number> } {
  const request = getDeletionRequestById(id);
  if (!request) throw new Error('Deletion request not found');
  if (request.status !== 'approved' && request.status !== 'pending') {
    throw new Error('Deletion request must be approved or pending to execute');
  }

  const summary: Record<string, number> = {};
  const userId = request.user_id;
  const user = db.prepare('SELECT username FROM users WHERE id = ?').get(userId) as { username: string } | undefined;
  const username = user?.username;

  // Delete records owned directly by the user.
  const ownedTables = [
    { table: 'generation_jobs', column: 'user_id' },
    { table: 'research_jobs', column: 'user_id' },
    { table: 'media_assets', column: 'created_by' },
    { table: 'saved_replies', column: 'created_by' },
    { table: 'draft_edit_locks', column: 'user_id' },
    { table: 'collision_locks', column: 'locked_by' },
  ];

  for (const { table, column } of ownedTables) {
    try {
      const result = db.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).run(userId);
      summary[table] = Number(result.changes);
    } catch {
      summary[table] = 0;
    }
  }

  // Anonymize login attempts by username.
  if (username) {
    try {
      const result = db.prepare('DELETE FROM login_attempts WHERE username = ?').run(username);
      summary['login_attempts'] = Number(result.changes);
    } catch {
      summary['login_attempts'] = 0;
    }
  }

  // Anonymize audit logs: keep the action but unlink the user.
  try {
    const result = db.prepare('UPDATE audit_logs SET user_id = NULL, username = NULL WHERE user_id = ?').run(userId);
    summary['audit_logs_anonymized'] = Number(result.changes);
  } catch {
    summary['audit_logs_anonymized'] = 0;
  }

  // Mark the deletion request as completed before removing the account. This
  // keeps the request record even when the user is deleted thanks to the
  // ON DELETE SET NULL foreign key on user_id.
  db.prepare(`
    UPDATE gdpr_deletion_requests
    SET status = 'completed', completed_by = ?, completed_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(approvedBy, id);

  // Finally delete the user account. If approvedBy was the same user, the
  // completed_by column will be set to NULL by ON DELETE SET NULL.
  // Count the matching account directly because cascading foreign keys would
  // inflate sqlite3_changes with related rows deleted from other tables.
  try {
    const directCount = Number(
      (db.prepare('SELECT COUNT(*) as c FROM users WHERE id = ?').get(userId) as { c: number }).c
    );
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    summary['users'] = directCount;
  } catch {
    summary['users'] = 0;
  }

  return { request: getDeletionRequestById(id)!, summary };
}

// --------------------------------------------------------------------------
// Cookie consent
// --------------------------------------------------------------------------

/**
 * @summary Parse cookie consent preferences from a JSON string.
 */
export interface ConsentPreferences {
  necessary: boolean;
  analytics: boolean;
  marketing: boolean;
  timestamp: string;
}

function defaultConsentPreferences(): ConsentPreferences {
  return { necessary: true, analytics: false, marketing: false, timestamp: new Date().toISOString() };
}

/**
 * @summary Save or update cookie consent preferences.
 */
export function saveCookieConsent(consentId: string, preferences: Partial<ConsentPreferences>, ipAddress?: string, userAgent?: string): CookieConsent {
  const merged: ConsentPreferences = { ...defaultConsentPreferences(), ...preferences, timestamp: new Date().toISOString() };
  const existing = db.prepare('SELECT id FROM cookie_consent WHERE consent_id = ?').get(consentId) as { id: number } | undefined;
  if (existing) {
    db.prepare(`
      UPDATE cookie_consent
      SET preferences_json = ?, ip_address = ?, user_agent = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(JSON.stringify(merged), ipAddress ?? null, userAgent ?? null, existing.id);
  } else {
    db.prepare(`
      INSERT INTO cookie_consent (consent_id, preferences_json, ip_address, user_agent)
      VALUES (?, ?, ?, ?)
    `).run(consentId, JSON.stringify(merged), ipAddress ?? null, userAgent ?? null);
  }
  return getCookieConsentById(consentId)!;
}

/**
 * @summary Find a cookie consent record by public identifier.
 */
export function getCookieConsentById(consentId: string): CookieConsent | undefined {
  return db.prepare('SELECT * FROM cookie_consent WHERE consent_id = ?').get(consentId) as CookieConsent | undefined;
}

/**
 * @summary Generate a new random consent identifier.
 */
export function generateConsentId(): string {
  return randomBytes(16).toString('hex');
}

/**
 * @summary Parse stored consent preferences safely.
 */
export function parseConsentPreferences(consent: CookieConsent | undefined): ConsentPreferences {
  if (!consent) return defaultConsentPreferences();
  try {
    return { ...defaultConsentPreferences(), ...JSON.parse(consent.preferences_json) };
  } catch {
    return defaultConsentPreferences();
  }
}
