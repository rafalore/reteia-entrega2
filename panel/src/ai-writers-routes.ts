/**
 * ai-writers-routes.ts - HTTP routes for AI writer connectors (CW-22)
 *
 * Registers the settings page plus save/test/generate/manual-draft endpoints
 * for the AI writer connectors. Configuration requires settings.view /
 * settings.edit; generating drafts requires content.research.use. Generated
 * text always lands as a pending draft in the human review queue (HITL).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import {
  AI_WRITERS,
  type AiWriterId,
  getAiWriterSettings,
  setAiWriterSettings,
  generateWithAiWriter,
  createDraftFromAiWriter,
  buildManualPromptPackage,
  testAiWriterConnection,
  type AiWriterInput,
} from './ai-writers';
import { aiWritersSettingsPage } from './ai-writers-views';
import { audit } from './rbac';

const BASE = '/admin/settings/content-providers/ai-writers';

function isAiWriterId(value: unknown): value is AiWriterId {
  return typeof value === 'string' && value in AI_WRITERS;
}

/**
 * Owner-only guard for global settings writes. The save endpoint stores
 * provider API keys in global app_settings shared by every tenant, so a
 * tenant-scoped user must not be able to overwrite them. Production requireAuth
 * always sets tenantContext on the Hono context; test seams that skip it keep
 * legacy behavior (allowed).
 */
function isForbiddenForTenant(c: any): boolean {
  const ctx = c.get('tenantContext') as { isOwner?: boolean } | undefined;
  return !!ctx && ctx.isOwner === false;
}

function readInput(body: Record<string, any>): AiWriterInput {
  return {
    topic: String(body.topic || '').trim(),
    description: String(body.description || '').trim(),
    tone: String(body.tone || '').trim(),
    keywords: String(body.keywords || '').trim(),
  };
}

/**
 * registerAiWriterRoutes - Register AI writer settings and generation routes.
 *
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and RBAC permissions.
 * @param renderHtml - Helper that renders an HTML string into a Response.
 */
export function registerAiWriterRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  // Settings page. `manual=<id>` + brief query params re-render a manual
  // connector's packaged prompt after the user submitted the generate form.
  app.get(BASE, requireAuth(async (c: any, user: any) => {
    const manualParam = c.req.query('manual');
    let manual: { id: AiWriterId; pkg: ReturnType<typeof buildManualPromptPackage> } | undefined;
    if (isAiWriterId(manualParam)) {
      const def = AI_WRITERS[manualParam];
      manual = {
        id: manualParam,
        pkg: buildManualPromptPackage(def, {
          topic: c.req.query('topic') || '',
          description: c.req.query('description') || '',
          tone: c.req.query('tone') || '',
          keywords: c.req.query('keywords') || '',
        }),
      };
    }
    return renderHtml(c, aiWritersSettingsPage(user, getAiWriterSettings, {
      message: c.req.query('message'),
      isError: c.req.query('error') === '1',
      manual,
    }));
  }, 'settings.view'));

  // Save one connector's settings (flag, encrypted API key, extras). Owner-only.
  app.post(`${BASE}/save`, requireAuth(async (c: any, user: any) => {
    if (isForbiddenForTenant(c)) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('Solo el dueño de la instalación puede modificar esta configuración')}`);
    }
    const body = await c.req.parseBody();
    const writer = body.writer;
    if (!isAiWriterId(writer)) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('Conector no válido')}`);
    }
    const def = AI_WRITERS[writer];
    setAiWriterSettings(writer, {
      enabled: String(body.enabled) === 'true',
      apiKey: def.mode === 'api' ? String(body.api_key || '') : undefined,
      contentType: body.content_type !== undefined ? String(body.content_type) : undefined,
      workflowId: body.workflow_id !== undefined ? String(body.workflow_id) : undefined,
      template: body.template !== undefined ? String(body.template) : undefined,
    });
    audit(c, 'update', 'ai_writer_settings', writer, `enabled=${String(body.enabled) === 'true'}`);
    return c.redirect(`${BASE}?message=${encodeURIComponent(`Configuración de ${def.name} guardada`)}`);
  }, 'settings.edit'));

  // Connection test (API connectors only; manual ones always succeed).
  app.post(`${BASE}/test`, requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const writer = body.writer;
    if (!isAiWriterId(writer)) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('Conector no válido')}`);
    }
    const def = AI_WRITERS[writer];
    const result = await testAiWriterConnection(writer);
    audit(c, 'update', 'ai_writer_test', writer, result.success ? 'ok' : 'failed');
    if (!result.success) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent(`${def.name}: ${result.error || 'falló la prueba'}`)}`);
    }
    return c.redirect(`${BASE}?message=${encodeURIComponent(`${def.name}: ${result.detail || 'conexión OK'}`)}`);
  }, 'settings.edit'));

  // Generate a draft. API connectors call the provider and store the text as
  // a pending draft; manual connectors redirect back with the packaged prompt.
  app.post(`${BASE}/generate`, requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const writer = body.writer;
    if (!isAiWriterId(writer)) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('Conector no válido')}`);
    }
    const def = AI_WRITERS[writer];
    const input = readInput(body);
    if (!input.topic) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('El tema es obligatorio')}`);
    }
    const result = await generateWithAiWriter(writer, input);
    if (!result.ok) {
      audit(c, 'update', 'ai_writer_generate', writer, 'failed');
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent(result.error || 'Error al generar')}`);
    }
    if (result.manual) {
      const q = new URLSearchParams({ manual: writer, topic: input.topic, description: input.description, tone: input.tone || '', keywords: input.keywords || '' });
      return c.redirect(`${BASE}?${q.toString()}`);
    }
    const draft = createDraftFromAiWriter(result.title || input.topic, result.content || '');
    audit(c, 'create', 'draft', draft.id, `ai_writer=${writer}`);
    return c.redirect(`/admin/review/${draft.id}?message=${encodeURIComponent(`Borrador #${draft.id} creado desde ${def.name} — pendiente de revisión`)}`);
  }, 'content.research.use'));

  // Store pasted manual-connector output as a pending draft (HITL).
  app.post(`${BASE}/manual-draft`, requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const writer = body.writer;
    if (!isAiWriterId(writer)) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('Conector no válido')}`);
    }
    const title = String(body.title || '').trim();
    const content = String(body.content || '').trim();
    if (!content) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('Pegá el texto generado antes de guardar')}`);
    }
    const draft = createDraftFromAiWriter(title || `Borrador de ${AI_WRITERS[writer].name}`, content);
    audit(c, 'create', 'draft', draft.id, `ai_writer=${writer} manual`);
    return c.redirect(`/admin/review/${draft.id}?message=${encodeURIComponent(`Borrador #${draft.id} creado — pendiente de revisión`)}`);
  }, 'content.research.use'));
}
