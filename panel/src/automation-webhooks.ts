import { pinnedFetch } from './security';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  createWebhookIntegration as dbCreateWebhookIntegration,
  getWebhookIntegration as dbGetWebhookIntegration,
  getWebhookIntegrationByProvider as dbGetWebhookIntegrationByProvider,
  listWebhookIntegrations as dbListWebhookIntegrations,
  updateWebhookIntegration as dbUpdateWebhookIntegration,
  deleteWebhookIntegration as dbDeleteWebhookIntegration,
  updateWebhookIntegrationLastTriggered as dbUpdateWebhookIntegrationLastTriggered,
  createWebhookLog as dbCreateWebhookLog,
  listWebhookLogs as dbListWebhookLogs,
  listWebhookLogsByIntegration as dbListWebhookLogsByIntegration,
} from './db';
import { decryptSecret } from './crypto';
import { logger } from './logger';
import { isDuplicateEvent, isTimestampFresh } from './webhook-dedupe';
import { containsHoneyToken } from './agentic/honey-token';
import { assertOutboundWebhookUrl } from './ssrf-guard';
import type { WebhookIntegration, WebhookLog } from './db';

// Kept as a re-export: earlier revisions defined the guard in this module.
export { assertOutboundWebhookUrl };

export type { WebhookIntegration, WebhookLog };

export const AUTOMATION_PROVIDERS = ['zapier', 'make', 'n8n', 'custom'] as const;
export type AutomationProvider = (typeof AUTOMATION_PROVIDERS)[number];

export const AUTOMATION_OUTBOUND_EVENTS = [
  'post.published',
  'post.scheduled',
  'post.failed',
  'draft.approved',
] as const;
export type AutomationOutboundEvent = (typeof AUTOMATION_OUTBOUND_EVENTS)[number];

export interface TriggerAutomationResult {
  triggered: number;
  errors: string[];
}

export interface InboundWebhookResult {
  ok: boolean;
  verified: boolean;
  integrationId?: number;
  /** true cuando el evento ya fue procesado dentro del TTL (replay). */
  duplicated?: boolean;
  error?: string;
}

/**
 * @summary Sign a webhook body with HMAC-SHA256.
 *
 * @param secret - Shared secret.
 * @param body - Raw body string to sign.
 * @returns Hex signature.
 */
export function signAutomationBody(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

function signatureHeaderNames(): string[] {
  return [
    'x-webhook-signature',
    'x-hook-signature',
    'x-signature',
    'x-n8n-signature',
    'x-zapier-signature',
    'x-make-signature',
  ];
}

function extractSignature(headers: Record<string, string | undefined>): string | null {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) {
      normalized[key.toLowerCase()] = value;
    }
  }
  for (const name of signatureHeaderNames()) {
    const value = normalized[name];
    if (value) return value;
  }
  return null;
}

function timingSafeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}

function normalizeSignature(value: string): string {
  return value.trim().replace(/^sha256=/i, '').toLowerCase();
}

/** @summary Lee un header de forma case-insensitive desde un record plano. */
function headerCi(headers: Record<string, string | undefined>, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower && value !== undefined) return value;
  }
  return undefined;
}

/**
 * @summary Verify an inbound HMAC-SHA256 signature.
 *
 * @param secret - Shared secret.
 * @param signature - Signature header value.
 * @param rawBody - Raw request body.
 * @returns Whether the signature is valid.
 */
export function verifyAutomationSignature(secret: string, signature: string, rawBody: string): boolean {
  const expected = signAutomationBody(secret, rawBody);
  return timingSafeCompare(normalizeSignature(signature), expected);
}

/**
 * @summary Receive and verify an inbound webhook from an automation provider.
 *
 * @param provider - Provider identifier (zapier, make, n8n, custom).
 * @param rawBody - Raw request body.
 * @param headers - Request headers.
 * @returns Result including verification status.
 */
export function receiveInboundWebhook(
  provider: string,
  rawBody: string,
  headers: Record<string, string | undefined>
): InboundWebhookResult {
  const integration = dbGetWebhookIntegrationByProvider(provider);

  if (!integration) {
    dbCreateWebhookLog({
      provider,
      direction: 'inbound',
      event: null,
      status: 'ignored',
      requestBody: rawBody,
      errorMessage: `No integration configured for provider ${provider}`,
      signatureValid: false,
    });
    return { ok: false, verified: false, error: `No integration configured for provider ${provider}` };
  }

  if (!integration.is_active) {
    dbCreateWebhookLog({
      integrationId: integration.id,
      provider,
      direction: 'inbound',
      event: null,
      status: 'ignored',
      requestBody: rawBody,
      errorMessage: 'Integration is inactive',
      signatureValid: null,
    });
    return { ok: false, verified: false, integrationId: integration.id, error: 'Integration is inactive' };
  }

  const signingSecret = integration.signing_secret ? decryptSecret(integration.signing_secret) : null;
  const signature = extractSignature(headers);

  // Tolerance de 5 minutos sobre el timestamp: anti-replay de una firma
  // capturada. Ausente se rechaza en modo estricto (default); solo se tolera
  // con WEBHOOK_LEGACY_UNSIGNED_TS=1 durante la transicion de los senders.
  const timestampHeader = headerCi(headers, 'x-webhook-timestamp');
  if (!isTimestampFresh(timestampHeader)) {
    dbCreateWebhookLog({
      integrationId: integration.id,
      provider,
      direction: 'inbound',
      event: null,
      status: 'error',
      requestBody: rawBody,
      errorMessage: 'Stale timestamp',
      signatureValid: null,
    });
    dbUpdateWebhookIntegrationLastTriggered(integration.id, 'Stale timestamp');
    return { ok: false, verified: false, integrationId: integration.id, error: 'Stale timestamp' };
  }

  // Fail closed: an inbound integration without a signing secret accepts
  // forged unsigned bodies. Legacy permissive behavior only with the opt-in
  // flag while senders migrate to signed deliveries.
  if (!signingSecret) {
    if (process.env.WEBHOOK_LEGACY_UNSIGNED_TS === '1') {
      dbCreateWebhookLog({
        integrationId: integration.id,
        provider,
        direction: 'inbound',
        event: null,
        status: 'success',
        requestBody: rawBody,
        signatureValid: null,
      });
      return { ok: true, verified: false, integrationId: integration.id };
    }
    dbCreateWebhookLog({
      integrationId: integration.id,
      provider,
      direction: 'inbound',
      event: null,
      status: 'error',
      requestBody: rawBody,
      errorMessage: 'No signing secret configured (fail closed)',
      signatureValid: null,
    });
    dbUpdateWebhookIntegrationLastTriggered(integration.id, 'No signing secret configured');
    return { ok: false, verified: false, integrationId: integration.id, error: 'No signing secret configured' };
  }

  if (!signature) {
    dbCreateWebhookLog({
      integrationId: integration.id,
      provider,
      direction: 'inbound',
      event: null,
      status: 'error',
      requestBody: rawBody,
      errorMessage: 'Missing signature header',
      signatureValid: false,
    });
    dbUpdateWebhookIntegrationLastTriggered(integration.id, 'Missing signature header');
    return { ok: false, verified: false, integrationId: integration.id, error: 'Missing signature header' };
  }

  // The signature MUST cover the timestamp as well: `${ts}.${rawBody}`. A
  // captured (body, signature) pair can no longer be replayed with a fresh
  // unsigned timestamp. Body-only signatures are accepted only in legacy mode.
  let verified: boolean;
  if (timestampHeader && timestampHeader.trim()) {
    const signedPayload = `${timestampHeader.trim()}.${rawBody}`;
    verified = timingSafeCompare(normalizeSignature(signature), signAutomationBody(signingSecret, signedPayload));
  } else if (process.env.WEBHOOK_LEGACY_UNSIGNED_TS === '1') {
    verified = verifyAutomationSignature(signingSecret, signature, rawBody);
  } else {
    dbCreateWebhookLog({
      integrationId: integration.id,
      provider,
      direction: 'inbound',
      event: null,
      status: 'error',
      requestBody: rawBody,
      errorMessage: 'Missing timestamp header',
      signatureValid: false,
    });
    dbUpdateWebhookIntegrationLastTriggered(integration.id, 'Missing timestamp header');
    return { ok: false, verified: false, integrationId: integration.id, error: 'Missing timestamp header' };
  }

  if (!verified) {
    dbCreateWebhookLog({
      integrationId: integration.id,
      provider,
      direction: 'inbound',
      event: null,
      status: 'error',
      requestBody: rawBody,
      errorMessage: 'Invalid signature',
      signatureValid: false,
    });
    dbUpdateWebhookIntegrationLastTriggered(integration.id, 'Invalid signature');
    return { ok: false, verified: false, integrationId: integration.id, error: 'Invalid signature' };
  }

  let event: string | null = null;
  let dedupeId: string | null = null;
  try {
    const parsed = JSON.parse(rawBody);
    event = typeof parsed.event === 'string' ? parsed.event : null;
    // Idempotencia anti-replay: el mismo id/event_id dentro de 24h se confirma
    // pero no se vuelve a procesar (los providers reenvian en retirada).
    dedupeId =
      typeof parsed.id === 'string' && parsed.id
        ? parsed.id
        : typeof parsed.event_id === 'string' && parsed.event_id
          ? parsed.event_id
          : null;
  } catch {
    event = null;
  }

  if (dedupeId && isDuplicateEvent(`automation:${provider}`, dedupeId)) {
    dbCreateWebhookLog({
      integrationId: integration.id,
      provider,
      direction: 'inbound',
      event,
      status: 'ignored',
      requestBody: rawBody,
      signatureValid: true,
    });
    return { ok: true, verified: true, duplicated: true, integrationId: integration.id };
  }

  // Anti-replay even when the body carries no id/event_id: the exact
  // (signature, timestamp) pair is remembered for 24h. Provider retries of the
  // same delivery confirm 200 marked duplicated without reprocessing.
  const replayKey = `${normalizeSignature(signature)}:${timestampHeader?.trim() ?? ''}`;
  if (isDuplicateEvent(`automation-sig:${provider}`, replayKey)) {
    dbCreateWebhookLog({
      integrationId: integration.id,
      provider,
      direction: 'inbound',
      event,
      status: 'ignored',
      requestBody: rawBody,
      signatureValid: true,
    });
    return { ok: true, verified: true, duplicated: true, integrationId: integration.id };
  }

  dbCreateWebhookLog({
    integrationId: integration.id,
    provider,
    direction: 'inbound',
    event,
    status: 'success',
    requestBody: rawBody,
    signatureValid: true,
  });
  dbUpdateWebhookIntegrationLastTriggered(integration.id, null);

  return { ok: true, verified: true, integrationId: integration.id };
}

/**
 * @summary Trigger outbound automation webhooks for a given event.
 *
 * @param event - Event name.
 * @param payload - Event payload.
 * @returns Aggregate result of all attempts.
 */
export async function triggerAutomationOutbound(
  event: AutomationOutboundEvent | string,
  payload: Record<string, unknown>
): Promise<TriggerAutomationResult> {
  const integrations = dbListWebhookIntegrations(true);
  const result: TriggerAutomationResult = { triggered: 0, errors: [] };

  for (const integration of integrations) {
    if (!integration.webhook_url) continue;
    if (integration.direction !== 'outbound' && integration.direction !== 'bidirectional') continue;

    let subscribedEvents: string[] = [];
    try {
      subscribedEvents = JSON.parse(integration.events || '[]');
    } catch (err: any) {
      logger.warn(`[automation-webhooks] Invalid events JSON for integration ${integration.id}:`, err.message);
      dbCreateWebhookLog({
        integrationId: integration.id,
        provider: integration.provider,
        direction: 'outbound',
        event,
        status: 'error',
        errorMessage: `Invalid events JSON: ${err.message}`,
      });
      dbUpdateWebhookIntegrationLastTriggered(integration.id, `Invalid events JSON: ${err.message}`);
      result.errors.push(`Integration ${integration.id}: invalid events JSON`);
      continue;
    }

    if (!subscribedEvents.includes(event)) continue;

    const secret = integration.secret ? decryptSecret(integration.secret) : null;
    const bodyPayload = {
      event,
      provider: integration.provider,
      timestamp: new Date().toISOString(),
      data: payload,
    };
    const body = JSON.stringify(bodyPayload);
    const signature = secret ? signAutomationBody(secret, body) : null;

    // B9: never POST internal targets, and never exfiltrate the honey token.
    try {
      assertOutboundWebhookUrl(integration.webhook_url);
    } catch (err: any) {
      const message = err?.message || String(err);
      logger.error(`[automation-webhooks] Blocked outbound URL for integration ${integration.id}:`, message);
      dbCreateWebhookLog({
        integrationId: integration.id,
        provider: integration.provider,
        direction: 'outbound',
        event,
        status: 'error',
        errorMessage: `Blocked URL: ${message}`,
      });
      dbUpdateWebhookIntegrationLastTriggered(integration.id, `Blocked URL: ${message}`);
      result.errors.push(`Integration ${integration.id}: blocked URL (${message})`);
      continue;
    }
    if (containsHoneyToken(body)) {
      logger.error(`[automation-webhooks] Blocked outbound event ${event}: honey token in payload`);
      dbCreateWebhookLog({
        integrationId: integration.id,
        provider: integration.provider,
        direction: 'outbound',
        event,
        status: 'error',
        errorMessage: 'Blocked: honey token in payload',
      });
      dbUpdateWebhookIntegrationLastTriggered(integration.id, 'Blocked: honey token in payload');
      result.errors.push(`Integration ${integration.id}: honey token in payload`);
      continue;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);

      const res = await pinnedFetch(integration.webhook_url, {
        redirect: 'manual', // 1013 residual 4a: DNS-validated, pinned send; redirects never followed
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(signature ? { 'X-Webhook-Signature': signature } : {}),
          'X-Webhook-Event': event,
          'X-Automation-Provider': integration.provider,
        },
        body,
        signal: controller.signal,
      });

      clearTimeout(timeout);

      const responseText = await res.text().catch(() => `HTTP ${res.status}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${responseText}`);
      }

      dbCreateWebhookLog({
        integrationId: integration.id,
        provider: integration.provider,
        direction: 'outbound',
        event,
        status: 'success',
        httpStatus: res.status,
        requestBody: body,
        responseBody: responseText,
      });
      dbUpdateWebhookIntegrationLastTriggered(integration.id, null);
      result.triggered += 1;
      logger.info(`[automation-webhooks] Triggered integration ${integration.id} for ${event}`);
    } catch (err: any) {
      const message = err?.message || String(err);
      logger.error(`[automation-webhooks] Failed to trigger integration ${integration.id} for ${event}:`, message);
      dbCreateWebhookLog({
        integrationId: integration.id,
        provider: integration.provider,
        direction: 'outbound',
        event,
        status: 'error',
        errorMessage: message,
        requestBody: body,
      });
      dbUpdateWebhookIntegrationLastTriggered(integration.id, message);
      result.errors.push(`Integration ${integration.id}: ${message}`);
    }
  }

  return result;
}

/**
 * @summary Send a test payload to a single automation webhook integration.
 *
 * @param integrationId - Integration identifier.
 * @param event - Event to test.
 * @returns Aggregate result.
 */
export async function testAutomationWebhook(
  integrationId: number,
  event: AutomationOutboundEvent | string = 'post.published'
): Promise<TriggerAutomationResult> {
  const integration = dbGetWebhookIntegration(integrationId);
  if (!integration) {
    return { triggered: 0, errors: [`Integration ${integrationId} not found`] };
  }

  const testPayload = {
    event,
    integration_id: integration.id,
    integration_name: integration.name,
    provider: integration.provider,
    test: true,
    timestamp: new Date().toISOString(),
  };

  return triggerAutomationOutbound(event, testPayload);
}

// Re-export CRUD helpers with automation-friendly names.
export {
  dbCreateWebhookIntegration as createWebhookIntegration,
  dbGetWebhookIntegration as getWebhookIntegration,
  dbGetWebhookIntegrationByProvider as getWebhookIntegrationByProvider,
  dbListWebhookIntegrations as listWebhookIntegrations,
  dbUpdateWebhookIntegration as updateWebhookIntegration,
  dbDeleteWebhookIntegration as deleteWebhookIntegration,
  dbListWebhookLogs as listWebhookLogs,
  dbListWebhookLogsByIntegration as listWebhookLogsByIntegration,
};
