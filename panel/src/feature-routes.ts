/**
 * feature-routes.ts - HTTP routes for advanced panel features.
 *
 * This file aggregates routes for agent workflows, content repurposing, social
 * inbox actions, narrative reports, webhooks, calendar moves, draft edit locks,
 * MCP/SgChat settings, and the unified inbox. Most endpoints are feature-gated
 * through RBAC and, where applicable, the feature flags system.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';
import { randomBytes } from 'crypto';
import * as twofa from './twofa';
import { createMcpServer, toolNames } from './mcp/server';
import { encryptSecret, decryptSecret } from './crypto';
import { config } from './config';
import {
  db,
  createAgentWorkflow,
  getAgentWorkflow,
  listAgentWorkflows,
  updateAgentWorkflow,
  deleteAgentWorkflow,
  createNarrativeReport,
  getNarrativeReport,
  listNarrativeReports,
  markNarrativeReportSent,
  getWebhook,
  listWebhooks,
  updateSocialInboxItem,
  setAppSetting,
  getAppSetting,
  getSocialInboxItemById,
  getSocialInboxItems,
  countSocialInboxItems,
  listSocialInboxReplies,
  getSavedReplies,
  setSgChatAutoReply,
  getAllSgChatAutoReplySettings,
  acquireDraftEditLock,
  releaseDraftEditLock,
  refreshDraftEditLock,
  getDraftEditLock,
  getDraftById,
  acquireLock,
  releaseLock,
  refreshLock,
  isLocked,
  getDraftsByCampaign,
  getCampaignById,
} from './db';
import { sendManualInboxReply, getInboxAccountName } from './inbox';
import { listAllAccounts } from './social-intel/accounts';
import * as views from './views';
import { runFullCampaignWorkflow, advanceWorkflow, rejectWorkflow, Orchestrator } from './agents/workflows';

import { generateReplySuggestion } from './social-intel/sentiment';
import { generateNarrativeReport, sendNarrativeReportByEmail } from './reports/narrative';
import { createWebhook, updateWebhook, deleteWebhook, triggerWebhook, testWebhook, SUPPORTED_WEBHOOK_EVENTS } from './webhooks';
import {
  createWebhookIntegration,
  updateWebhookIntegration,
  deleteWebhookIntegration,
  listWebhookIntegrations,
  listWebhookLogs,
  testAutomationWebhook,
  receiveInboundWebhook,
  AUTOMATION_OUTBOUND_EVENTS,
  AUTOMATION_PROVIDERS,
  type AutomationProvider,
} from './automation-webhooks';
import { updatePublicationSchedule, getCalendarItemById } from './social-intel/calendar';
import { parseFormBody } from './security';
import { logger } from './logger';
import { requireFeature } from './features';

/**
 * jsonBody - Safely read and parse JSON from the request body.
 *
 * @param c - Hono request context.
 * @returns Parsed JSON object or an empty object on failure.
 */
function jsonBody(c: Context): Promise<unknown> {
  return c.req.json().catch(() => ({}));
}

/**
 * formString - Coerce a form value to a string, defaulting to an empty string.
 *
 * @param value - Raw form value.
 * @returns String value or empty string.
 */
function formString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * formBoolean - Coerce a form value to a boolean.
 *
 * @param value - Raw form value.
 * @returns True when the value is 'on', 'true', or boolean true.
 */
function formBoolean(value: unknown): boolean {
  return value === 'on' || value === 'true' || value === true;
}

/**
 * normalizeEvents - Convert an event value into a string array.
 *
 * @param value - Comma-separated string, string array, or other value.
 * @returns Array of non-empty event names.
 */
function normalizeEvents(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  if (typeof value === 'string') return value.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

const createWorkflowSchema = z.object({
  campaignId: z.union([z.number(), z.string()]).transform((v) => Number(v)),
});

const calendarMoveSchema = z.object({
  scheduled_at: z.string(),
});

/**
 * registerFeatureRoutes - Register advanced feature routes.
 *
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and RBAC permissions.
 * @param renderHtml - Helper that renders an HTML string into a Response.
 */
export function registerFeatureRoutes(
  app: Hono,
  requireAuth: any,
  renderHtml: (c: any, html: string, status?: number) => Response,
  tenantScope: (c: any) => string | undefined,
) {
  // Gate SgChat / MCP settings behind the sgchat_integration feature flag.
  app.use('/admin/settings/mcp/*', requireFeature('sgchat_integration'));

  // === Agent workflows ===
  app.get('/admin/agents/workflows', requireAuth(async (c: Context, user: any) => {
    const workflows = listAgentWorkflows(user.id, 100);
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, views.agentWorkflowsPage(user, workflows, message, isError));
  }, 'workflows.view'));

  app.get('/admin/agents/workflows/:id', requireAuth(async (c: Context, user: any) => {
    const id = parseInt(c.req.param('id') || '');
    const workflow = getAgentWorkflow(id);
    if (!workflow) return c.notFound();
    const campaign = workflow.campaign_id ? getCampaignById(workflow.campaign_id) : undefined;
    const drafts = workflow.campaign_id ? getDraftsByCampaign(workflow.campaign_id) : [];
    const publications = workflow.campaign_id
      ? (db.prepare(`
          SELECT p.*, d.title as draft_title, d.hero_image as draft_hero_image
          FROM publications p
          LEFT JOIN drafts d ON d.id = p.draft_id
          WHERE d.campaign_id = ?
          ORDER BY p.scheduled_at ASC
        `).all(workflow.campaign_id) as any[])
      // No campaign means no publications can be associated.
      : [];
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, views.agentWorkflowDetailPage(user, workflow, campaign, drafts, publications, message, isError));
  }, 'workflows.view'));

  app.post('/admin/api/agents/workflows', requireAuth(async (c: Context, user: any) => {
    const body = await jsonBody(c);
    const parsed = createWorkflowSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Datos inválidos', issues: parsed.error.issues }, 400);
    }
    const workflowId = runFullCampaignWorkflow(parsed.data.campaignId, user.id);
    return c.json({ id: workflowId });
  }, 'workflows.manage'));

  app.post('/admin/api/agents/workflows/:id/approve', requireAuth(async (c: Context, user: any) => {
    const id = parseInt(c.req.param('id') || '');
    const body = await jsonBody(c);
    const comment = typeof (body as any).comment === 'string' ? (body as any).comment : '';
    const workflow = getAgentWorkflow(id);
    const result = advanceWorkflow(id, user.username, { comment, approved_at: new Date().toISOString() });
    return c.json(result);
  }, 'workflows.manage'));

  app.post('/admin/api/agents/workflows/:id/reject', requireAuth(async (c: Context, user: any) => {
    const id = parseInt(c.req.param('id') || '');
    const body = await jsonBody(c);
    const comment = typeof (body as any).comment === 'string' ? (body as any).comment : '';
    const result = rejectWorkflow(id, user.username, { comment, rejected_at: new Date().toISOString() });
    return c.json(result);
  }, 'workflows.manage'));

  app.post('/admin/api/agents/workflows/:id/run', requireAuth(async (c: Context, user: any) => {
    const id = parseInt(c.req.param('id') || '');
    const workflow = getAgentWorkflow(id);
    if (!workflow) return c.json({ error: 'Workflow no encontrado' }, 404);
    if (!workflow.campaign_id) return c.json({ error: 'El workflow no tiene campaña asociada' }, 400);
    const orchestrator = new Orchestrator(user.id, workflow.campaign_id);
    const result = await orchestrator.runStep(id);
    return c.json({ ok: result.success, result: result.result, error: result.error });
  }, 'workflows.manage'));

  // === Repurpose ===
  app.get('/admin/repurpose', requireAuth(async (c: Context, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, views.repurposePage(user, message, isError));
  }, 'repurpose.view'));

  // === Social inbox ===
  app.post('/admin/api/social/inbox/:id/suggest-reply', requireAuth(async (c: Context) => {
    const id = parseInt(c.req.param('id') || '');
    const result = await generateReplySuggestion(id);
    return c.json(result);
  }, 'social.edit'));

  app.post('/admin/api/social/inbox/:id/approve-reply', requireAuth(async (c: Context) => {
    const id = parseInt(c.req.param('id') || '');
    updateSocialInboxItem(id, { status: 'replied' });
    return c.json({ ok: true });
  }, 'social.edit'));

  // === Narrative reports ===
  app.get('/admin/reports/narrative', requireAuth(async (c: Context, user: any) => {
    const reports = listNarrativeReports(undefined, 50);
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, views.narrativeReportsPage(user, reports, message, isError));
  }, 'reports.view'));

  app.get('/admin/reports/narrative/:id', requireAuth(async (c: Context, user: any) => {
    const id = parseInt(c.req.param('id') || '');
    const report = getNarrativeReport(id);
    if (!report) return c.notFound();
    return renderHtml(c, views.narrativeReportDetailPage(user, report));
  }, 'reports.view'));

  app.post('/admin/api/reports/narrative/generate', requireAuth(async (c: Context) => {
    const report = await generateNarrativeReport('weekly');
    return c.json({ id: report.id });
  }, 'reports.manage'));

  app.post('/admin/api/reports/narrative/:id/send', requireAuth(async (c: Context) => {
    const id = parseInt(c.req.param('id') || '');
    try {
      const result = await sendNarrativeReportByEmail(id);
      return c.json({ sent: result.sent, errors: result.errors });
    } catch (err: any) {
      // Log the full error server-side but only expose the message to the caller.
      logger.error('[narrative send]', err.message);
      return c.json({ sent: 0, errors: [err.message] }, 500);
    }
  }, 'reports.manage'));

  // === Webhooks ===
  app.get('/admin/webhooks', requireAuth(async (c: Context, user: any) => {
    const webhooks = listWebhooks();
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, views.webhooksPage(user, webhooks, SUPPORTED_WEBHOOK_EVENTS, message, isError));
  }, 'webhooks.view'));

  app.post('/admin/webhooks', requireAuth(async (c: Context) => {
    const body = await c.req.parseBody();
    createWebhook(
      formString(body.name),
      formString(body.url),
      normalizeEvents(body.events),
      formString(body.secret) || undefined,
      formBoolean(body.is_active),
    );
    return c.redirect('/admin/webhooks?message=' + encodeURIComponent('Webhook creado') + '&error=0');
  }, 'webhooks.manage'));

  app.post('/admin/webhooks/:id', requireAuth(async (c: Context) => {
    const id = parseInt(c.req.param('id') || '');
    const body = await c.req.parseBody();
    updateWebhook(id, {
      name: formString(body.name) || undefined,
      url: formString(body.url) || undefined,
      events: normalizeEvents(body.events),
      secret: formString(body.secret) || undefined,
      isActive: formBoolean(body.is_active),
    });
    return c.redirect('/admin/webhooks?message=' + encodeURIComponent('Webhook actualizado') + '&error=0');
  }, 'webhooks.manage'));

  app.post('/admin/webhooks/:id/delete', requireAuth(async (c: Context) => {
    const id = parseInt(c.req.param('id') || '');
    deleteWebhook(id);
    return c.redirect('/admin/webhooks?message=' + encodeURIComponent('Webhook eliminado') + '&error=0');
  }, 'webhooks.manage'));

  app.post('/admin/api/webhooks/:id/test', requireAuth(async (c: Context) => {
    const id = parseInt(c.req.param('id') || '');
    const body = await jsonBody(c);
    const event = typeof (body as any).event === 'string' ? (body as any).event : 'post.published';
    const result = await testWebhook(id, event);
    return c.json(result);
  }, 'webhooks.manage'));

  // === Automation webhooks ===
  app.get('/admin/integrations/automation', requireAuth(async (c: Context, user: any) => {
    const integrations = listWebhookIntegrations();
    const logs = listWebhookLogs(50);
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, views.automationWebhooksPage(user, integrations, logs, AUTOMATION_OUTBOUND_EVENTS, message, isError));
  }, 'webhooks.view'));

  app.post('/admin/integrations/automation', requireAuth(async (c: Context) => {
    const body = await c.req.parseBody();
    const provider = formString(body.provider);
    if (!AUTOMATION_PROVIDERS.includes(provider as AutomationProvider)) {
      return c.redirect('/admin/integrations/automation?message=' + encodeURIComponent('Proveedor inválido') + '&error=1');
    }
    createWebhookIntegration({
      name: formString(body.name),
      provider: provider as AutomationProvider,
      direction: (formString(body.direction) as any) || 'outbound',
      webhookUrl: formString(body.webhook_url) || null,
      secret: formString(body.secret) || null,
      signingSecret: formString(body.signing_secret) || null,
      events: normalizeEvents(body.events),
      payloadTemplate: formString(body.payload_template) || null,
      isActive: formBoolean(body.is_active),
    });
    return c.redirect('/admin/integrations/automation?message=' + encodeURIComponent('Integración creada') + '&error=0');
  }, 'webhooks.manage'));

  app.post('/admin/integrations/automation/:id', requireAuth(async (c: Context) => {
    const id = parseInt(c.req.param('id') || '');
    const body = await c.req.parseBody();
    const provider = formString(body.provider);
    const direction = formString(body.direction);
    updateWebhookIntegration(id, {
      name: formString(body.name) || undefined,
      provider: provider ? (provider as AutomationProvider) : undefined,
      direction: direction ? (direction as any) : undefined,
      webhook_url: formString(body.webhook_url) || null,
      secret: formString(body.secret) || undefined,
      signing_secret: formString(body.signing_secret) || undefined,
      events: normalizeEvents(body.events),
      payload_template: formString(body.payload_template) || null,
      is_active: formBoolean(body.is_active) ? 1 : 0,
    });
    return c.redirect('/admin/integrations/automation?message=' + encodeURIComponent('Integración actualizada') + '&error=0');
  }, 'webhooks.manage'));

  app.post('/admin/integrations/automation/:id/delete', requireAuth(async (c: Context) => {
    const id = parseInt(c.req.param('id') || '');
    deleteWebhookIntegration(id);
    return c.redirect('/admin/integrations/automation?message=' + encodeURIComponent('Integración eliminada') + '&error=0');
  }, 'webhooks.manage'));

  app.post('/admin/api/integrations/automation/:id/test', requireAuth(async (c: Context) => {
    const id = parseInt(c.req.param('id') || '');
    const body = await jsonBody(c);
    const event = typeof (body as any).event === 'string' ? (body as any).event : 'post.published';
    const result = await testAutomationWebhook(id, event);
    return c.json(result);
  }, 'webhooks.manage'));

  // Public inbound endpoint for automation providers (no auth; verified by HMAC).
  app.post('/api/webhooks/:provider', async (c: Context) => {
    const provider = c.req.param('provider') || '';
    const rawBody = await c.req.text();
    const headers = c.req.header();
    const result = receiveInboundWebhook(provider, rawBody, headers);
    if (!result.ok) {
      return c.json({ ok: false, error: result.error }, 400);
    }
    return c.json({ ok: true, verified: result.verified, duplicated: result.duplicated, integration_id: result.integrationId });
  });

  // === Calendar move ===
  app.post('/admin/api/social/calendar/:id/move', requireAuth(async (c: Context) => {
    const id = parseInt(c.req.param('id') || '');
    const body = await jsonBody(c);
    const parsed = calendarMoveSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'scheduled_at inválido', issues: parsed.error.issues }, 400);
    }
    const result = updatePublicationSchedule(id, parsed.data.scheduled_at);
    if (result.success) {
      // Enrich the success response with the updated calendar item for UI refresh.
      return c.json({ ...result, item: getCalendarItemById(id) });
    }
    return c.json(result);
  }, 'social.edit'));

  // === Draft edit locks ===
  app.get('/admin/api/drafts/:id/lock', requireAuth(async (c: Context, user: any) => {
    const draftId = parseInt(c.req.param('id') || '');
    if (!getDraftById(draftId, tenantScope(c))) return c.json({ locked: false, lock: null }, 404);
    const lock = getDraftEditLock(draftId);
    return c.json({ locked: !!lock, lock: lock || null });
  }, 'posts.view'));

  app.post('/admin/api/drafts/:id/lock', requireAuth(async (c: Context, user: any) => {
    const draftId = parseInt(c.req.param('id') || '');
    if (!getDraftById(draftId, tenantScope(c))) return c.json({ success: false, error: 'Borrador no encontrado' }, 404);
    const result = acquireDraftEditLock(draftId, user.id, user.username);
    return c.json(result);
  }, 'posts.edit'));

  app.delete('/admin/api/drafts/:id/lock', requireAuth(async (c: Context, user: any) => {
    const draftId = parseInt(c.req.param('id') || '');
    if (!getDraftById(draftId, tenantScope(c))) return c.json({ success: false, error: 'Borrador no encontrado' }, 404);
    const result = releaseDraftEditLock(draftId, user.id);
    return c.json(result);
  }, 'posts.edit'));

  app.post('/admin/api/drafts/:id/lock/refresh', requireAuth(async (c: Context, user: any) => {
    const draftId = parseInt(c.req.param('id') || '');
    if (!getDraftById(draftId, tenantScope(c))) return c.json({ success: false, error: 'Borrador no encontrado' }, 404);
    const result = refreshDraftEditLock(draftId, user.id);
    return c.json(result);
  }, 'posts.edit'));

  // === MCP settings ===
  // Default tool allow-list used when no explicit configuration has been saved.
  const DEFAULT_MCP_TOOLS = ['get_publication_status', 'get_recent_analytics', 'get_deploy_status', 'get_content_inventory'];

  app.get('/admin/settings/mcp', requireAuth(async (c: Context, user: any) => {
    const enabled = getAppSetting('mcp_server_enabled') === 'true';
    // Decrypt the stored key so it can be masked before being rendered in the UI.
    const apiKeyRaw = getAppSetting('mcp_api_key');
    const apiKey = apiKeyRaw ? (decryptSecret(apiKeyRaw) || '') : '';
    const apiKeyMasked = apiKey.length > 8 ? `${apiKey.slice(0, 6)}••••••••${apiKey.slice(-2)}` : '';
    const allowedToolsRaw = getAppSetting('mcp_allowed_tools');
    let allowedTools: string[] = DEFAULT_MCP_TOOLS;
    if (allowedToolsRaw) {
      try {
        const parsed = JSON.parse(allowedToolsRaw);
        if (Array.isArray(parsed)) {
          allowedTools = parsed.filter((t: unknown): t is string => typeof t === 'string');
        }
      } catch {}
    }
    // Fall back to the default allow-list if parsing fails or the list is empty.
    if (allowedTools.length === 0) allowedTools = DEFAULT_MCP_TOOLS;
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const allTools = (toolNames as unknown as string[]);
    const socialBridgeEnabled = getAppSetting('social_bridge_enabled') === 'true';
    const reteiaSecretRaw = getAppSetting('reteia_webhook_secret');
    const reteiaSecret = reteiaSecretRaw ? (decryptSecret(reteiaSecretRaw) || '') : '';
    const reteiaSecretMasked = reteiaSecret.length > 8 ? `${reteiaSecret.slice(0, 4)}••••••${reteiaSecret.slice(-4)}` : '';
    // Display the timestamp of the most recent social inbox item as a bridge health indicator.
    const lastReceivedRow = db.prepare('SELECT fetched_at FROM social_inbox_items ORDER BY fetched_at DESC LIMIT 1').get() as { fetched_at: string } | undefined;
    return renderHtml(c, views.mcpSettingsPage(user, {
      enabled, apiKeyMasked, allowedTools, allTools, message, isError,
      socialBridgeEnabled, reteiaSecretMasked, lastReceivedAt: lastReceivedRow?.fetched_at,
      autoReplySettings: getAllSgChatAutoReplySettings(),
      apiKeyCreatedAt: getAppSetting('mcp_api_key_created_at'),
      reteiaSecretCreatedAt: getAppSetting('reteia_webhook_secret_created_at'),
    }));
  }, 'mcp.view'));

  app.post('/admin/settings/mcp', requireAuth(async (c: Context, user: any) => {
    // S9: cambiar la configuración MCP (incluida la regeneración de claves)
    // exige step-up 2FA con la policy aplicada (contrato 2fa_all_levels_v1.md).
    if (twofa.requiresStepUp(user.id, 'mcp_keys_change', getCookie(c, 'session') || '')) {
      const refPath = (c.req.header('referer') || '').replace(/^https?:\/\/[^/]+/, '');
      return renderHtml(c, views.stepUpChallengePage(user, 'mcp_keys_change', refPath.startsWith('/admin') ? refPath : '/admin/settings/mcp'));
    }
    const body = await c.req.parseBody();
    const enabled = formString(body.enabled) === 'true' ? 'true' : 'false';
    setAppSetting('mcp_server_enabled', enabled);

    const selectedTools = normalizeEvents(body.allowed_tools);
    const allowedTools = selectedTools.length > 0 ? selectedTools : DEFAULT_MCP_TOOLS;
    setAppSetting('mcp_allowed_tools', JSON.stringify(allowedTools));

    const socialBridgeEnabled = formString(body.social_bridge_enabled) === 'true' ? 'true' : 'false';
    setAppSetting('social_bridge_enabled', socialBridgeEnabled);

    const submittedWebhookSecret = formString(body.reteia_webhook_secret);
    // Encrypt and store a new webhook secret only when the user changed the masked value.
    if (submittedWebhookSecret && !submittedWebhookSecret.includes('•')) {
      setAppSetting('reteia_webhook_secret', encryptSecret(submittedWebhookSecret) || '');
      setAppSetting('reteia_webhook_secret_created_at', new Date().toISOString());
    }

    for (const setting of getAllSgChatAutoReplySettings()) {
      const key = `sgchat_auto_reply_${setting.channel}`;
      const enabled = formString(body[key]) === 'true';
      setSgChatAutoReply(setting.channel, enabled);
    }

    let message = 'Configuración guardada';
    // Regenerate the MCP API key; the new value is shown exactly once in the redirect message.
    if (formString(body.regenerate) === '1') {
      const newKey = randomBytes(32).toString('hex');
      setAppSetting('mcp_api_key', encryptSecret(newKey) || '');
      setAppSetting('mcp_api_key_created_at', new Date().toISOString());
      message = `API key regenerada: ${newKey}. Copiala ahora porque no se volverá a mostrar.`;
    } else if (formString(body.regenerate_webhook) === '1') {
      // Regenerate the Reteia webhook secret; the new value is shown exactly once.
      const newSecret = randomBytes(32).toString('hex');
      setAppSetting('reteia_webhook_secret', encryptSecret(newSecret) || '');
      setAppSetting('reteia_webhook_secret_created_at', new Date().toISOString());
      message = `Webhook secret regenerado: ${newSecret}. Copialo ahora porque no se volverá a mostrar.`;
    } else {
      // Save a manually entered key only when it differs from the masked placeholder.
      const submittedKey = formString(body.apiKey);
      if (submittedKey && !submittedKey.includes('•')) {
        setAppSetting('mcp_api_key', encryptSecret(submittedKey) || '');
        setAppSetting('mcp_api_key_created_at', new Date().toISOString());
      }
    }

    return c.redirect('/admin/settings/mcp?message=' + encodeURIComponent(message) + '&error=0');
  }, 'mcp.edit'));

  app.post('/admin/settings/mcp/test', requireAuth(async (c: Context) => {
    try {
      // Validate the configured MCP server by listing tools through its own router.
      const apiKeyRaw = getAppSetting('mcp_api_key');
      const apiKey = apiKeyRaw ? (decryptSecret(apiKeyRaw) || '') : '';
      const allowedToolsRaw = getAppSetting('mcp_allowed_tools');
      let allowedTools: string[] | undefined;
      if (allowedToolsRaw) {
        try {
          const parsed = JSON.parse(allowedToolsRaw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            allowedTools = parsed.filter((t: unknown): t is string => typeof t === 'string');
          }
        } catch {}
      }
      const testApp = createMcpServer({ apiKey, allowedTools });
      const headers: Record<string, string> = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await testApp.request('/v1/tools/list', { headers });
      if (!res.ok) {
        const text = await res.text();
        return c.json({ ok: false, error: `HTTP ${res.status}: ${text}` }, 200);
      }
      const data = await res.json();
      const tools = data.result?.tools ?? data.tools ?? [];
      return c.json({ ok: true, tools });
    } catch (err: any) {
      logger.error('[mcp test]', err.message);
      // Return 200 with ok:false so the settings UI can display the error gracefully.
      return c.json({ ok: false, error: err.message }, 200);
    }
  }, 'mcp.view'));

  // === Unified Inbox ===

  app.get('/admin/inbox', requireAuth(async (c: Context, user: any) => {
    // Build the filter set from query params, ignoring invalid account IDs.
    const status = c.req.query('status') || undefined;
    const channel = c.req.query('channel') || undefined;
    const accountIdParam = parseInt(c.req.query('account_id') || '', 10);
    const accountId = !isNaN(accountIdParam) && accountIdParam > 0 ? accountIdParam : undefined;
    const type = c.req.query('type') || undefined;
    const since = c.req.query('since') || undefined;
    const until = c.req.query('until') || undefined;
    const search = c.req.query('search') || undefined;

    const filters = { status, channel, accountId, itemType: type, since, until, search };
    const items = getSocialInboxItems({ ...filters, limit: 200 });
    const total = countSocialInboxItems(filters);
    const accounts = listAllAccounts().map(a => ({ account_id: a.account_id, channel: a.channel, name: a.name }));
    const savedReplies = getSavedReplies(channel ? { network: channel } : undefined);

    return renderHtml(c, views.unifiedInboxPage(user, items, filters, accounts, savedReplies, total));
  }, 'social.view'));

  app.get('/admin/inbox/:id', requireAuth(async (c: Context, user: any) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const item = getSocialInboxItemById(id);
    if (!item) return c.notFound();
    const replies = listSocialInboxReplies({ inbox_item_id: id });
    const accountName = getInboxAccountName(item);
    const savedReplies = getSavedReplies(item.channel ? { network: item.channel } : undefined);
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, views.unifiedInboxDetailPage(user, item, replies, accountName, savedReplies, message, isError));
  }, 'social.view'));

  app.post('/admin/inbox/:id/reply', requireAuth(async (c: Context, user: any) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const body = await c.req.parseBody();
    const content = formString(body.content).trim();
    const savedReplyId = body.saved_reply_id ? Number(body.saved_reply_id) : undefined;
    if (!content) {
      return c.redirect(`/admin/inbox/${id}?message=${encodeURIComponent('La respuesta no puede estar vacía')}&error=1`);
    }

    const result = await sendManualInboxReply(id, content, user.id);
    // Release any active edit lock held by this user now that a reply has been attempted.
    releaseLock('inbox_item', String(id), user.id);
    if (!result.success) {
      return c.redirect(`/admin/inbox/${id}?message=${encodeURIComponent('No se pudo enviar la respuesta. Probá de nuevo en unos minutos.')}&error=1`);
    }
    const message = result.pendingManual
      ? 'Respuesta guardada como pendiente manual.'
      : 'Respuesta enviada correctamente.';
    return c.redirect(`/admin/inbox/${id}?message=${encodeURIComponent(message)}&error=0`);
  }, 'social.edit'));

  app.post('/admin/inbox/:id/status', requireAuth(async (c: Context, user: any) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const body = await jsonBody(c);
    const status = String((body as any).status || '');
    // Whitelist allowed inbox statuses to avoid invalid state transitions.
    const validStatuses = ['unread', 'read', 'replied', 'archived', 'pending_approval', 'pending', 'auto'];
    if (!validStatuses.includes(status)) {
      return c.json({ error: 'Estado inválido' }, 400);
    }
    updateSocialInboxItem(id, { status: status as any });
    return c.json({ ok: true });
  }, 'social.edit'));
}
