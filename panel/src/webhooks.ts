import { pinnedFetch } from './security';
import { createHmac } from 'crypto';
import {
  createWebhook as dbCreateWebhook,
  getWebhook as dbGetWebhook,
  listWebhooks as dbListWebhooks,
  updateWebhook as dbUpdateWebhook,
  deleteWebhook as dbDeleteWebhook,
  updateWebhookLastTriggered as dbUpdateWebhookLastTriggered,
} from './db';
import { encryptSecret, decryptSecret } from './crypto';
import { logger } from './logger';
import { containsHoneyToken } from './agentic/honey-token';
import { assertOutboundWebhookUrl } from './ssrf-guard';
import type { Webhook } from './db';

export type { Webhook };

export const SUPPORTED_WEBHOOK_EVENTS = [
  'post.published',
  'post.scheduled',
  'post.failed',
  'comment.received',
  'campaign.completed',
  'credit.low',
  'insight.generated',
] as const;

export type SupportedWebhookEvent = (typeof SUPPORTED_WEBHOOK_EVENTS)[number];

interface WebhookUpdateFields {
  name?: string;
  url?: string;
  events?: string[];
  secret?: string | null;
  isActive?: boolean;
}

function eventsJson(events: string[]): string {
  return JSON.stringify(events);
}

export function createWebhook(
  name: string,
  url: string,
  events: string[],
  secret?: string,
  isActive = true
): Webhook {
  const serialized = eventsJson(events);
  const encryptedSecret = secret ? encryptSecret(secret) : null;
  logger.info(`[webhooks] Creating webhook "${name}" for events ${serialized}`);
  return dbCreateWebhook({
    name,
    url,
    events,
    secret,
    isActive,
  });
}

export function updateWebhook(id: number, fields: WebhookUpdateFields): void {
  const serialized = fields.events !== undefined ? eventsJson(fields.events) : undefined;
  const encryptedSecret =
    fields.secret !== undefined ? (fields.secret ? encryptSecret(fields.secret) : null) : undefined;
  logger.info(`[webhooks] Updating webhook ${id}${serialized ? ` events=${serialized}` : ''}`);
  dbUpdateWebhook(id, {
    name: fields.name,
    url: fields.url,
    events: fields.events as any,
    secret: fields.secret as any,
    is_active: fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : undefined,
  } as any);
}

export function deleteWebhook(id: number): void {
  logger.info(`[webhooks] Deleting webhook ${id}`);
  dbDeleteWebhook(id);
}

export function getWebhook(id: number): Webhook | undefined {
  return dbGetWebhook(id) ?? undefined;
}

export function listWebhooks(activeOnly = false): Webhook[] {
  return dbListWebhooks(activeOnly);
}

export function signWebhookPayload(secret: string, payload: unknown): string {
  return createHmac('sha256', secret).update(JSON.stringify(payload)).digest('hex');
}

export interface TriggerWebhookResult {
  triggered: number;
  errors: string[];
}

export async function triggerWebhook(
  event: SupportedWebhookEvent | string,
  payload: Record<string, unknown>
): Promise<TriggerWebhookResult> {
  const result: TriggerWebhookResult = { triggered: 0, errors: [] };

  // CW-156: if the payload carries the honey token, an agentic attack has
  // exfiltrated the canary into data destined for a third-party endpoint.
  // Refuse delivery entirely: nothing must leave the panel with the token.
  if (containsHoneyToken(JSON.stringify(payload))) {
    logger.error('honey_token_exfil', { channel: 'webhook', event });
    result.errors.push('Delivery blocked: payload contains a protected credential marker');
    return result;
  }

  const webhooks = dbListWebhooks(true);

  for (const hook of webhooks) {
    let subscribedEvents: string[] = [];
    try {
      subscribedEvents = JSON.parse(hook.events || '[]');
    } catch (err: any) {
      logger.warn(`[webhooks] Invalid events JSON for webhook ${hook.id}:`, err.message);
      dbUpdateWebhookLastTriggered(hook.id, `Invalid events JSON: ${err.message}`);
      result.errors.push(`Webhook ${hook.id}: invalid events JSON`);
      continue;
    }

    if (!subscribedEvents.includes(event)) continue;

    const secret = hook.secret ? decryptSecret(hook.secret) : null;
    if (!secret) {
      logger.warn(`[webhooks] Webhook ${hook.id} has no usable secret; skipping ${event}`);
      dbUpdateWebhookLastTriggered(hook.id, 'Missing or unreadable secret');
      result.errors.push(`Webhook ${hook.id}: missing secret`);
      continue;
    }

    const signature = signWebhookPayload(secret, payload);
    const body = JSON.stringify(payload);

    try {
      // CW-163: never POST to non-https URLs or private/reserved IP literals.
      assertOutboundWebhookUrl(hook.url);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);

      const res = await pinnedFetch(hook.url, {
        redirect: 'manual', // 1013 residual 4a: DNS-validated, pinned send; redirects never followed
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Signature': signature,
          'X-Webhook-Event': event,
        },
        body,
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!res.ok) {
        const text = await res.text().catch(() => `HTTP ${res.status}`);
        throw new Error(`HTTP ${res.status}: ${text}`);
      }

      dbUpdateWebhookLastTriggered(hook.id, null);
      result.triggered += 1;
      logger.info(`[webhooks] Triggered webhook ${hook.id} for ${event}`);
    } catch (err: any) {
      const message = err?.message || String(err);
      logger.error(`[webhooks] Failed to trigger webhook ${hook.id} for ${event}:`, message);
      dbUpdateWebhookLastTriggered(hook.id, message);
      result.errors.push(`Webhook ${hook.id}: ${message}`);
    }
  }

  return result;
}

export async function testWebhook(
  webhookId: number,
  event: SupportedWebhookEvent | string = 'post.published'
): Promise<TriggerWebhookResult> {
  const hook = dbGetWebhook(webhookId);
  if (!hook) {
    return { triggered: 0, errors: [`Webhook ${webhookId} not found`] };
  }

  const testPayload = {
    event,
    webhook_id: hook.id,
    webhook_name: hook.name,
    test: true,
    timestamp: new Date().toISOString(),
  };

  return triggerWebhook(event, testPayload);
}
