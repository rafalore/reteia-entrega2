/**
 * test-env.ts - Safe environment defaults for the knowledge module tests.
 *
 * Imported FIRST by the connector tests (import order matters: module side
 * effects run before later imports) so config.ts never throws on a machine
 * without SESSION_SECRET, and so a stray run without DATABASE_PATH never
 * touches the real panel database.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

if (process.env.NODE_ENV !== 'test') process.env.NODE_ENV = 'test';
if (!process.env.SESSION_SECRET) {
  process.env.SESSION_SECRET = 'test-session-secret-with-at-least-32-characters!!';
}
if (!process.env.PANEL_ENCRYPTION_KEY) {
  process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-0000000';
}
if (!process.env.DATABASE_PATH) {
  process.env.DATABASE_PATH = 'database/panel-test-conn.db';
}
