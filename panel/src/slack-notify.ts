import { assertAgentEnabled } from './agent-killswitch';
import { getAppSetting } from './db';
import { decryptSecret } from './crypto';
import { config } from './config';
import { logger } from './logger';
import { getEffectiveBrand } from './brand';

export type SlackAlertLevel = 'error' | 'warning' | 'success' | 'info';
export type SlackAlertType = 'errors' | 'publishes' | 'security' | 'watchdog' | 'scheduled_reports';

export interface SlackConfig {
  enabled: boolean;
  webhookUrl: string;
  channel: string;
  emoji: string;
  username: string;
  alertTypes: Record<SlackAlertType, boolean>;
}

const DEFAULT_ALERT_TYPES: Record<SlackAlertType, boolean> = {
  errors: true,
  publishes: true,
  security: true,
  watchdog: true,
  scheduled_reports: true,
};

const ALERT_TYPE_KEYS: SlackAlertType[] = ['errors', 'publishes', 'security', 'watchdog', 'scheduled_reports'];

const LEVEL_COLORS: Record<SlackAlertLevel, string> = {
  error: '#ef4444',
  warning: '#f59e0b',
  success: '#22c55e',
  info: '#0066ff',
};

function readBoolSetting(key: string, defaultValue: boolean): boolean {
  const raw = getAppSetting(key);
  if (raw === undefined || raw === '') return defaultValue;
  return raw === 'true' || raw === '1';
}

function readStringSetting(key: string, defaultValue: string): string {
  return getAppSetting(key) || defaultValue;
}

/**
 * Load the current Slack configuration from app_settings.
 * Falls back to the legacy SLACK_WEBHOOK_URL env var when no UI config exists.
 */
export function getSlackConfig(): SlackConfig {
  const rawUrl = getAppSetting('slack_webhook_url');
  const webhookUrl = rawUrl
    ? (decryptSecret(rawUrl) || rawUrl)
    : (config.notifications.slackWebhook || '');

  const alertTypes = Object.fromEntries(
    ALERT_TYPE_KEYS.map((type) => [
      type,
      readBoolSetting(`slack_alert_${type}`, DEFAULT_ALERT_TYPES[type]),
    ])
  ) as Record<SlackAlertType, boolean>;

  return {
    enabled: readBoolSetting('slack_enabled', false),
    webhookUrl,
    channel: readStringSetting('slack_channel', ''),
    emoji: readStringSetting('slack_emoji', ':bell:'),
    username: readStringSetting('slack_username', 'Reteia Panel'),
    alertTypes,
  };
}

export interface SlackSendOptions {
  message: string;
  level: SlackAlertLevel;
  details?: Record<string, unknown> | string;
  alertType?: SlackAlertType;
  link?: string;
}

function buildPanelLink(link?: string): string {
  if (!link) return '';
  const base = config.panelUrl.replace(/\/$/, '');
  return `${base}${link}`;
}

function formatDetails(details?: Record<string, unknown> | string): string {
  if (details === undefined || details === null) return '';
  if (typeof details === 'string') return details;
  try {
    return JSON.stringify(details, null, 2);
  } catch {
    return String(details);
  }
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendSlackPayload(
  webhookUrl: string,
  payload: unknown,
  maxRetries = 2
): Promise<{ success: boolean; error?: string }> {
  let lastError = '';
  const body = JSON.stringify(payload);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      if (response.ok) {
        return { success: true };
      }
      const text = await response.text().catch(() => '');
      lastError = `HTTP ${response.status}: ${text.slice(0, 200)}`;
      logger.warn(`[slack] send attempt ${attempt + 1} failed: ${lastError}`);
    } catch (err: any) {
      lastError = err.message || String(err);
      logger.warn(`[slack] send attempt ${attempt + 1} exception: ${lastError}`);
    }

    if (attempt < maxRetries) {
      const backoff = 1000 * Math.pow(2, attempt);
      await sleep(backoff);
    }
  }

  logger.error('[slack] failed after retries:', lastError);
  return { success: false, error: lastError };
}

/**
 * Send a Slack notification using the configured incoming webhook.
 * Returns immediately with success=true if Slack is disabled or unconfigured.
 */
export async function sendSlackNotification(
  options: SlackSendOptions
): Promise<{ success: boolean; error?: string }> {
  assertAgentEnabled(); // GNORM CW1: no external send/generation while the agent is off (jobs included)
  const cfg = getSlackConfig();
  if (!cfg.enabled || !cfg.webhookUrl) {
    return { success: true };
  }
  if (options.alertType && !cfg.alertTypes[options.alertType]) {
    return { success: true };
  }

  const brand = getEffectiveBrand();
  const detailsText = formatDetails(options.details);
  const fields: Array<{ title: string; value: string; short: boolean }> = [];
  if (detailsText) {
    fields.push({
      title: 'Detalles',
      value: detailsText.slice(0, 3000),
      short: false,
    });
  }

  const attachment: Record<string, unknown> = {
    color: LEVEL_COLORS[options.level],
    title: options.message,
    text: '',
    footer: brand.panel_title || brand.company_name || 'Reteia Panel',
    ts: Math.floor(Date.now() / 1000),
    fields,
  };

  if (options.link) {
    attachment.actions = [
      {
        type: 'button',
        text: 'Abrir panel',
        url: buildPanelLink(options.link),
      },
    ];
  }

  const payload: Record<string, unknown> = {
    username: cfg.username,
    icon_emoji: cfg.emoji,
    attachments: [attachment],
  };

  if (cfg.channel) {
    payload.channel = cfg.channel;
  }

  return sendSlackPayload(cfg.webhookUrl, payload);
}

/**
 * Send a test message to Slack. Useful for the settings UI test button.
 */
export async function testSlackConnection(): Promise<{ success: boolean; error?: string }> {
  const cfg = getSlackConfig();
  if (!cfg.enabled) {
    return { success: false, error: 'Slack alerts are disabled.' };
  }
  if (!cfg.webhookUrl) {
    return { success: false, error: 'Slack webhook URL is not configured.' };
  }
  return sendSlackNotification({
    message: '🔔 Slack connection test from Reteia Panel',
    level: 'info',
  });
}

// --------------------------------------------------------------------------
// Domain-specific helpers
// --------------------------------------------------------------------------

export function notifySlackPublishError(draftId: number, channel: string, error: string) {
  return sendSlackNotification({
    message: `Publicación agendada fallida: borrador #${draftId} en ${channel}`,
    level: 'error',
    alertType: 'errors',
    details: error,
    link: '/admin/publications',
  });
}

export function notifySlackPublishSuccess(draftId: number, channel: string, url?: string | null) {
  return sendSlackNotification({
    message: `Publicación agendada exitosa: borrador #${draftId} en ${channel}`,
    level: 'success',
    alertType: 'publishes',
    details: url ? { url } : undefined,
    link: '/admin/publications',
  });
}

export function notifySlackSecurityEvent(
  eventType: string,
  severity: string,
  ip?: string,
  details?: string
) {
  const level: SlackAlertLevel =
    severity === 'critical' || severity === 'high' ? 'error' : 'warning';
  return sendSlackNotification({
    message: `Alerta de seguridad: ${eventType} (${severity})`,
    level,
    alertType: 'security',
    details: { ip: ip || '-', details: details || '-' },
    link: '/admin/security/events',
  });
}

export function notifySlackBackupCompleted(success: boolean, pathOrError: string) {
  return sendSlackNotification({
    message: success ? 'Backup remoto completado' : 'Backup remoto fallido',
    level: success ? 'success' : 'error',
    alertType: success ? 'scheduled_reports' : 'errors',
    details: pathOrError,
    link: '/admin/backups',
  });
}

export function notifySlackWatchdogCooldown(reason: string) {
  return sendSlackNotification({
    message: `Watchdog cooldown: ${reason}`,
    level: 'warning',
    alertType: 'watchdog',
    details: reason,
    link: '/admin/app-settings',
  });
}

export function notifySlackScheduledReportGenerated(reportType: string, subject: string) {
  return sendSlackNotification({
    message: `Reporte agendado generado: ${subject}`,
    level: 'success',
    alertType: 'scheduled_reports',
    details: { reportType },
    link: '/admin/email',
  });
}
