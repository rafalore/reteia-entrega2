/**
 * api-keys.ts - API key issuance, revocation, and verification for external integrations.
 *
 * This module manages long-lived API keys stored in SQLite. Keys are hashed with
 * SHA-256 before persistence, verified in constant time, and scoped to specific
 * capabilities such as the browser extension quick-post feature. It is used by
 * the admin panel UI and by incoming API requests that authenticate via key.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { randomBytes, createHash, timingSafeEqual } from 'crypto';
import { db } from './db';
import { logger } from './logger';

/**
 * ApiKey - Persisted API key record as stored in the database.
 */
export interface ApiKey {
  id: number;
  name: string;
  key_hash: string;
  scopes: string;
  is_active: number;
  last_used_at: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * ApiKeyWithPlaintext - API key record that also exposes the one-time plaintext secret.
 *
 * The plaintext value is only available immediately after creation; the stored
 * record never contains it again.
 */
export interface ApiKeyWithPlaintext extends ApiKey {
  plaintext: string;
}

const SCOPE_EXTENSION_QUICK_POST = 'extension:quick-post';

/**
 * EXTENSION_QUICK_POST_SCOPE - Canonical capability scope for the browser extension.
 *
 * Allows the extension to publish quick posts on behalf of the panel.
 */
export const EXTENSION_QUICK_POST_SCOPE = SCOPE_EXTENSION_QUICK_POST;

/**
 * hashKey - Compute the SHA-256 digest of a plaintext key.
 * @param key - Raw key string to hash.
 * @returns Lowercase hex-encoded SHA-256 hash.
 */
function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/**
 * generateKey - Create a new random API key.
 * @returns A 65-character prefixed random key beginning with `rk_`.
 */
function generateKey(): string {
  return `rk_${randomBytes(32).toString('hex')}`;
}

/**
 * constantTimeCompare - Compare two strings without leaking timing information.
 *
 * Converts both operands to equal-length buffers before invoking
 * `crypto.timingSafeEqual`, mitigating timing attacks on key verification.
 *
 * @param a - First string to compare.
 * @param b - Second string to compare.
 * @returns True if the strings are identical, false otherwise.
 */
function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return timingSafeEqual(bufA, bufB);
}

/**
 * ensureTable - Create the api_keys table and supporting indexes if they do not exist.
 *
 * Called lazily by every data-access function so the schema is self-healing.
 */
function ensureTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      scopes TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_used_at TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_api_keys_key_hash ON api_keys(key_hash);
    CREATE INDEX IF NOT EXISTS idx_api_keys_active ON api_keys(is_active);
  `);
}

/**
 * listApiKeys - Return every API key ordered by creation date, newest first.
 * @returns Array of persisted API key records.
 */
export function listApiKeys(): ApiKey[] {
  ensureTable();
  return db.prepare('SELECT * FROM api_keys ORDER BY created_at DESC').all() as ApiKey[];
}

/**
 * getApiKeyById - Fetch a single API key by its primary key.
 * @param id - Database identifier of the key.
 * @returns The matching API key, or undefined if none exists.
 */
export function getApiKeyById(id: number): ApiKey | undefined {
  ensureTable();
  return db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id) as ApiKey | undefined;
}

/**
 * createApiKey - Generate and persist a new scoped API key.
 *
 * The plaintext secret is returned only once; subsequent lookups see only the
 * SHA-256 hash, so the caller must store the plaintext securely.
 *
 * @param name - Human-readable label for the key.
 * @param scopes - Capability scopes granted to the key; defaults to the extension quick-post scope.
 * @param createdBy - Optional identifier of the user who created the key.
 * @returns The persisted key record together with the one-time plaintext secret.
 */
export function createApiKey(name: string, scopes: string[] = [SCOPE_EXTENSION_QUICK_POST], createdBy?: number): ApiKeyWithPlaintext {
  ensureTable();
  const plaintext = generateKey();
  const keyHash = hashKey(plaintext);
  const result = db.prepare(`
    INSERT INTO api_keys (name, key_hash, scopes, created_by)
    VALUES (?, ?, ?, ?)
  `).run(name, keyHash, JSON.stringify(scopes), createdBy ?? null);
  return {
    ...(getApiKeyById(Number(result.lastInsertRowid)) as ApiKey),
    plaintext,
  };
}

/**
 * revokeApiKey - Permanently delete an API key from the database.
 * @param id - Database identifier of the key to revoke.
 * @returns True if a row was deleted, false if the id did not exist.
 */
export function revokeApiKey(id: number): boolean {
  ensureTable();
  const info = db.prepare('DELETE FROM api_keys WHERE id = ?').run(id);
  return info.changes > 0;
}

/**
 * setApiKeyActive - Enable or disable an API key without deleting it.
 * @param id - Database identifier of the key.
 * @param active - Whether the key should be active.
 * @returns True if the key was found and updated, false otherwise.
 */
export function setApiKeyActive(id: number, active: boolean): boolean {
  ensureTable();
  const info = db.prepare(`
    UPDATE api_keys SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(active ? 1 : 0, id);
  return info.changes > 0;
}

/**
 * verifyApiKey - Validate an incoming API key against the requested capability.
 *
 * Iterates over active keys and compares SHA-256 hashes in constant time. On
 * success, updates `last_used_at` and returns the matching record. A key that
 * exists but lacks the requested scope is rejected and logged.
 *
 * @param key - Plaintext API key presented by the caller.
 * @param scope - Required capability scope.
 * @returns The matching key record, or undefined if invalid or unscoped.
 */
export function verifyApiKey(key: string, scope: string): ApiKey | undefined {
  ensureTable();
  const keyHash = hashKey(key);
  // Load all active keys; constant-time comparison avoids leaking which hash matched.
  const rows = db.prepare('SELECT * FROM api_keys WHERE is_active = 1').all() as ApiKey[];
  for (const row of rows) {
    if (!constantTimeCompare(row.key_hash, keyHash)) continue;
    let scopes: string[] = [];
    try {
      scopes = JSON.parse(row.scopes);
    } catch {
      // Corrupted scope JSON: treat as no scopes and deny access.
      scopes = [];
    }
    if (!scopes.includes(scope)) {
      logger.warn('[api-keys] Key presented without required scope', { scope });
      return undefined;
    }
    // Successful verification: record usage timestamp.
    db.prepare('UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?').run(row.id);
    return row;
  }
  return undefined;
}

/**
 * hasExtensionApiKey - Check whether at least one active extension quick-post key exists.
 * @returns True when an active key with the extension scope is present.
 */
export function hasExtensionApiKey(): boolean {
  ensureTable();
  const row = db.prepare(`
    SELECT 1 FROM api_keys
    WHERE is_active = 1 AND scopes LIKE ?
    LIMIT 1
  `).get(`%${SCOPE_EXTENSION_QUICK_POST}%`) as { 1: number } | undefined;
  return !!row;
}

/**
 * getFirstExtensionApiKey - Return the newest active extension-scoped API key.
 *
 * Used by the admin UI to show or copy an existing key; the plaintext value is
 * not recoverable from this record.
 *
 * @returns The most recently created extension API key, or undefined if none exists.
 */
export function getFirstExtensionApiKey(): ApiKey | undefined {
  ensureTable();
  return db.prepare(`
    SELECT * FROM api_keys
    WHERE is_active = 1 AND scopes LIKE ?
    ORDER BY created_at DESC
    LIMIT 1
  `).get(`%${SCOPE_EXTENSION_QUICK_POST}%`) as ApiKey | undefined;
}
