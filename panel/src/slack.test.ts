/**
 * slack.test.ts - Tests for Slack notification integration.
 *
 * Covers configuration loading from app_settings, alert type filtering,
 * payload construction, retry behavior, and helper alert functions.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import {
  getSlackConfig,
  sendSlackNotification,
  testSlackConnection,
  notifySlackPublishError,
  notifySlackSecurityEvent,
} from './slack-notify';
import { db, setAppSetting, getAppSetting } from './db';
import { encryptSecret } from './crypto';
import { config } from './config';

/**
 * slack-notify - Tests the Slack notification pipeline end-to-end.
 *
 * Mocks global fetch so outbound webhook calls are captured, and resets
 * app_settings and the in-memory config object before every test.
 */
describe('slack-notify', () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls: { url: string; init: RequestInit }[] = [];

  /**
   * beforeAll - Creates the app_settings table if it does not exist.
   *
   * This file may run in isolation without the project-wide migrate step.
   */
  beforeAll(() => {
    // app_settings may not exist when running this file in isolation without
    // the project-wide migrate step.
    db.exec(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
  });

  /**
   * beforeEach - Resets Slack settings, app_settings, and fetch mock state.
   */
  beforeEach(() => {
    fetchCalls = [];
    // Scrub any Slack settings left behind by other test files sharing the
    // same test database, then seed disabled defaults.
    db.prepare("DELETE FROM app_settings WHERE key LIKE 'slack_%'").run();
    setAppSetting('slack_enabled', 'false');
    setAppSetting('slack_webhook_url', '');
    setAppSetting('slack_channel', '');
    setAppSetting('slack_emoji', ':bell:');
    setAppSetting('slack_username', 'Reteia Panel');
    setAppSetting('slack_alert_errors', 'true');
    setAppSetting('slack_alert_publishes', 'true');
    setAppSetting('slack_alert_security', 'true');
    setAppSetting('slack_alert_watchdog', 'true');
    setAppSetting('slack_alert_scheduled_reports', 'true');
    // Reset the in-memory fallback so earlier reloadConfigFromDb() calls
    // (triggered by other test files) do not leak a stale webhook URL.
    config.notifications.slackWebhook = '';
  });

  /**
   * afterEach - Restores the original fetch and in-memory config fallback.
   */
  afterEach(() => {
    globalThis.fetch = originalFetch;
    config.notifications.slackWebhook = '';
  });

  /**
   * mockFetch - Replaces global fetch and records outgoing Slack requests.
   *
   * @param response - Static Response or factory to return per call.
   */
  function mockFetch(response: Response | (() => Response)) {
    const handler = async (url: unknown, init?: RequestInit) => {
      fetchCalls.push({ url: String(url), init: init || {} });
      return typeof response === 'function' ? response() : response;
    };
    globalThis.fetch = handler as any;
  }

  /**
   * returns disabled defaults when no Slack settings are stored.
   */
  it('returns default config when no UI settings are stored', () => {
    const cfg = getSlackConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.webhookUrl).toBe('');
    expect(cfg.channel).toBe('');
    expect(cfg.emoji).toBe(':bell:');
    expect(cfg.username).toBe('Reteia Panel');
    expect(cfg.alertTypes.errors).toBe(true);
    expect(cfg.alertTypes.publishes).toBe(true);
    expect(cfg.alertTypes.security).toBe(true);
  });

  /**
   * decrypts and exposes values persisted through the UI settings.
   */
  it('reads UI settings from app_settings', () => {
    setAppSetting('slack_enabled', 'true');
    setAppSetting('slack_webhook_url', encryptSecret('https://hooks.slack.com/services/TEST') ?? '');
    setAppSetting('slack_channel', '#alertas');
    setAppSetting('slack_emoji', ':rotating_light:');
    setAppSetting('slack_username', 'Test Bot');
    setAppSetting('slack_alert_errors', 'false');

    const cfg = getSlackConfig();
    expect(cfg.enabled).toBe(true);
    expect(cfg.webhookUrl).toBe('https://hooks.slack.com/services/TEST');
    expect(cfg.channel).toBe('#alertas');
    expect(cfg.emoji).toBe(':rotating_light:');
    expect(cfg.username).toBe('Test Bot');
    expect(cfg.alertTypes.errors).toBe(false);
    expect(cfg.alertTypes.security).toBe(true);
  });

  /**
   * short-circuits when Slack integration is disabled.
   */
  it('does not call fetch when Slack is disabled', async () => {
    mockFetch(new Response('ok'));
    const result = await sendSlackNotification({ message: 'hello', level: 'info' });
    expect(result.success).toBe(true);
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * skips posting when the requested alert type is turned off.
   */
  it('does not call fetch when the alert type is disabled', async () => {
    setAppSetting('slack_enabled', 'true');
    setAppSetting('slack_webhook_url', encryptSecret('https://hooks.slack.com/services/TEST') ?? '');
    setAppSetting('slack_alert_errors', 'false');
    mockFetch(new Response('ok'));

    const result = await sendSlackNotification({
      message: 'error',
      level: 'error',
      alertType: 'errors',
    });
    expect(result.success).toBe(true);
    expect(fetchCalls.length).toBe(0);
  });

  /**
   * delivers a Slack payload matching the configured webhook and channel.
   */
  it('sends a Slack payload with the configured webhook', async () => {
    setAppSetting('slack_enabled', 'true');
    setAppSetting('slack_webhook_url', encryptSecret('https://hooks.slack.com/services/TEST') ?? '');
    setAppSetting('slack_channel', '#alertas');
    mockFetch(new Response('ok'));

    const result = await sendSlackNotification({
      message: 'Test message',
      level: 'warning',
      alertType: 'security',
      details: { ip: '1.2.3.4' },
      link: '/admin/security/events',
    });

    expect(result.success).toBe(true);
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe('https://hooks.slack.com/services/TEST');

    const body = JSON.parse(String(fetchCalls[0].init.body));
    expect(body.username).toBe('Reteia Panel');
    expect(body.channel).toBe('#alertas');
    expect(body.attachments[0].color).toBe('#f59e0b');
    expect(body.attachments[0].title).toBe('Test message');
    expect(body.attachments[0].fields[0].value).toContain('1.2.3.4');
    expect(body.attachments[0].actions[0].url).toContain('/admin/security/events');
  });

  /**
   * retries failed deliveries and surfaces the last HTTP error.
   */
  it('retries on failure and returns the last error', async () => {
    setAppSetting('slack_enabled', 'true');
    setAppSetting('slack_webhook_url', encryptSecret('https://hooks.slack.com/services/TEST') ?? '');

    let attempts = 0;
    mockFetch(() => {
      attempts++;
      return new Response('Internal Server Error', { status: 500 });
    });

    const result = await sendSlackNotification({ message: 'fail', level: 'error' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('HTTP 500');
    expect(attempts).toBe(3); // initial + 2 retries
  }, 10000);

  /**
   * reports an error when the integration is disabled.
   */
  it('testSlackConnection returns error when Slack is disabled', async () => {
    const result = await testSlackConnection();
    expect(result.success).toBe(false);
    expect(result.error).toContain('disabled');
  });

  /**
   * reports an error when no webhook URL is configured.
   */
  it('testSlackConnection returns error when webhook is missing', async () => {
    setAppSetting('slack_enabled', 'true');
    const result = await testSlackConnection();
    expect(result.success).toBe(false);
    expect(result.error).toContain('webhook');
  });

  /**
   * sends a publish error alert when that alert type is enabled.
   */
  it('notifySlackPublishError sends error alert when enabled', async () => {
    setAppSetting('slack_enabled', 'true');
    setAppSetting('slack_webhook_url', encryptSecret('https://hooks.slack.com/services/TEST') ?? '');
    mockFetch(new Response('ok'));

    await notifySlackPublishError(42, 'linkedin', 'OAuth token expired');
    expect(fetchCalls.length).toBe(1);
    const body = JSON.parse(String(fetchCalls[0].init.body));
    expect(body.attachments[0].title).toContain('borrador #42');
    expect(body.attachments[0].color).toBe('#ef4444');
  });

  /**
   * sends a security alert when that alert type is enabled.
   */
  it('notifySlackSecurityEvent sends security alert when enabled', async () => {
    setAppSetting('slack_enabled', 'true');
    setAppSetting('slack_webhook_url', encryptSecret('https://hooks.slack.com/services/TEST') ?? '');
    mockFetch(new Response('ok'));

    await notifySlackSecurityEvent('repeated_auth_failure', 'high', '10.0.0.1', '5 failures');
    expect(fetchCalls.length).toBe(1);
    const body = JSON.parse(String(fetchCalls[0].init.body));
    expect(body.attachments[0].title).toContain('Alerta de seguridad');
    expect(body.attachments[0].color).toBe('#ef4444');
  });

  /**
   * keeps a webhook URL readable even if it was stored without encryption.
   */
  it('keeps legacy slack_webhook_url readable if not encrypted', () => {
    setAppSetting('slack_webhook_url', 'https://hooks.slack.com/services/LEGACY');
    const cfg = getSlackConfig();
    expect(cfg.webhookUrl).toBe('https://hooks.slack.com/services/LEGACY');
  });
});
