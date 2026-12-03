/**
 * test-isolation.test.ts — Production DB isolation guard (CW-179).
 *
 * Locks in the invariant that the Bun test suite never resolves the
 * production database: test-setup.ts (preload via bunfig.toml) must point
 * DATABASE_PATH at an isolated panel-test* copy before src/config.ts builds
 * config.databasePath, and the defensive guard in resolveDatabasePath() must
 * keep the production default out of reach for test-like processes.
 *
 * Note: assertions run against config.databasePath (resolved when config.ts
 * is first imported, before any test body can mutate process.env), because
 * other test files mutate process.env.DATABASE_PATH in-place.
 */
import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from './config';

const PROD_DB = resolve(import.meta.dir, '../database/panel.db');

describe('test database isolation (CW-179)', () => {
  test('config.databasePath never resolves to the production default', () => {
    expect(config.databasePath).not.toBe(PROD_DB);
    expect(config.databasePath).toMatch(/panel-test/);
  });

  test('the resolved test DB copy exists on disk (seeded by test-setup)', () => {
    expect(existsSync(config.databasePath)).toBe(true);
  });
});
