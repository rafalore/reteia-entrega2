/**
 * config-mcp-env-override.test.ts - Unit tests for the MCP enable kill-switch (cw-95)
 *
 * Verifies that an explicitly defined MCP_SERVER_ENABLED environment variable
 * takes precedence over the mcp_server_enabled value stored in app_settings,
 * so a DB write cannot silently disable the MCP perimeter underneath the
 * infrastructure operator. When the env var is NOT defined, the DB value must
 * still be applied as before.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterEach } from 'bun:test';

/**
 * Ensures required encryption/session secrets are present before importing modules
 * that depend on them.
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
import { setAppSetting } from './db';
import { config, reloadConfigFromDb } from './config';

const MCP_SETTING_KEY = 'mcp_server_enabled';

/**
 * Restores a clean state after each test: removes the MCP env var and the DB row.
 */
afterEach(() => {
  delete process.env.MCP_SERVER_ENABLED;
  db.prepare('DELETE FROM app_settings WHERE key = ?').run(MCP_SETTING_KEY);
});

/**
 * MCP env kill-switch - env var must win over app_settings (cw-95 hardening).
 */
describe('MCP enable env kill-switch (cw-95)', () => {
  it('keeps env MCP_SERVER_ENABLED=false even when app_settings has true', () => {
    process.env.MCP_SERVER_ENABLED = 'false';
    config.mcp.enabled = false; // simulates import-time state with env defined
    setAppSetting(MCP_SETTING_KEY, 'true');
    reloadConfigFromDb();
    expect(config.mcp.enabled).toBe(false);
  });

  it('keeps env MCP_SERVER_ENABLED=true even when app_settings has false', () => {
    process.env.MCP_SERVER_ENABLED = 'true';
    config.mcp.enabled = true; // simulates import-time state with env defined
    setAppSetting(MCP_SETTING_KEY, 'false');
    reloadConfigFromDb();
    expect(config.mcp.enabled).toBe(true);
  });

  it('applies app_settings=true when the env var is not defined', () => {
    delete process.env.MCP_SERVER_ENABLED;
    config.mcp.enabled = false;
    setAppSetting(MCP_SETTING_KEY, 'true');
    reloadConfigFromDb();
    expect(config.mcp.enabled).toBe(true);
  });

  it('applies app_settings=false when the env var is not defined', () => {
    delete process.env.MCP_SERVER_ENABLED;
    config.mcp.enabled = true;
    setAppSetting(MCP_SETTING_KEY, 'false');
    reloadConfigFromDb();
    expect(config.mcp.enabled).toBe(false);
  });

  it('leaves the current value untouched when neither env nor DB define the toggle', () => {
    delete process.env.MCP_SERVER_ENABLED;
    config.mcp.enabled = true;
    reloadConfigFromDb();
    expect(config.mcp.enabled).toBe(true);
  });
});
