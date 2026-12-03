/**
 * knowledge/routes.ts - Admin API for the brand knowledge base + prompt factory.
 *
 * Hono sub-router mounted under /admin/api/knowledge. Implements the REST
 * contract of WORKFLOW_KB_PROMPT_FACTORY.md: KB read/write, source CRUD,
 * extraction trigger, consolidation, prompt generation, validation and
 * version management. All routes are admin-auth protected with the same
 * permission the prompts module uses.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Hono } from 'hono';
import { createHash } from 'crypto';
import {
  getBrandKnowledgeBase,
  upsertBrandKnowledgeBase,
  getKnowledgeSource,
  deleteKnowledgeSource,
} from '../db';
import {
  addWebsiteSource,
  addDocumentSource,
  addQASource,
  addSocialSources,
  listSources,
  reextractSource,
} from './ingest';
import { buildKnowledgeBase } from './extract';
import { SCOPES, generatePrompts } from './prompt-factory';
import { testPrompt } from './validate';
import { validateUpload } from '../uploads';
import {
  saveVersion,
  activateVersion,
  rollback,
  listVersions,
  getVersion,
  diffVersions,
} from './versions';

/** Parse a JSON body tolerantly; returns null on invalid JSON. */
async function parseJsonBody(c: any): Promise<Record<string, unknown> | null> {
  try {
    return (await c.req.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Parse a JSON-array KB column into a string array (plain-text fallback). */
function stringArrayColumn(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    if (Array.isArray(value)) return value.map((v) => String(v)).filter(Boolean);
  } catch {
    // Plain text fallback: one entry per line.
  }
  return raw
    .split('\n')
    .map((line) => line.replace(/^[-*\d.)\s]+/, '').trim())
    .filter(Boolean);
}

/**
 * Serializable KB shape for the API. forbidden_phrases is exposed as an
 * array (the admin UI joins it with newlines for the textarea and submits
 * it back as an array); all other fields stay as stored strings.
 */
function kbPayload(kb: NonNullable<ReturnType<typeof getBrandKnowledgeBase>>) {
  return {
    id: kb.id,
    company_id: kb.company_id,
    identity: kb.identity,
    audience: kb.audience,
    tone: kb.tone,
    differentiators: kb.differentiators,
    glossary: kb.glossary,
    forbidden_phrases: stringArrayColumn(kb.forbidden_phrases),
    claims: kb.claims,
    visual_style: kb.visual_style,
    sources_summary: kb.sources_summary,
    status: kb.status,
    created_at: kb.created_at,
    updated_at: kb.updated_at,
  };
}

/**
 * Resolve the effective company_id for the current request (multi-tenant
 * hardening). The knowledge schema has no tenant mapping, so tenant-scoped
 * users get a deterministic, non-colliding company_id derived from their
 * tenant and cannot touch the shared company 1 data (fail-closed). No tenant
 * context (test seams / legacy callers) keeps the requested value; the owner
 * keeps free choice.
 */
function resolveCompanyId(c: any, requested: unknown): number {
  const ctx = c.get('tenantContext') as { tenantId?: string | null; isOwner?: boolean } | undefined;
  if (!ctx || ctx.isOwner) {
    return Number(requested || 1);
  }
  const digest = createHash('sha256').update(String(ctx.tenantId)).digest();
  return 1_000_000_000 + (digest.readUInt32BE(0) % 2_000_000_000);
}

/** True when the request belongs to a tenant-scoped (non-owner) user. */
function isNonOwnerTenant(c: any): boolean {
  const ctx = c.get('tenantContext') as { isOwner?: boolean } | undefined;
  return !!ctx && ctx.isOwner === false;
}

/**
 * createKnowledgeRoutes - Build the knowledge admin API router.
 * @param requireAuth - Permission-aware middleware factory from index.ts.
 * @returns A Hono instance with the knowledge routes mounted.
 */
export function createKnowledgeRoutes(
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => (c: any) => Promise<Response>
) {
  const app = new Hono();

  // === Knowledge base ===

  app.get('/base', requireAuth(async (c) => {
    const companyId = resolveCompanyId(c, c.req.query('company_id'));
    const kb = getBrandKnowledgeBase(companyId);
    return c.json({ success: true, base: kb ? kbPayload(kb) : null });
  }, 'prompts.view'));

  app.post('/base', requireAuth(async (c, user) => {
    const body = await parseJsonBody(c);
    if (!body) return c.json({ success: false, error: 'Cuerpo inválido' }, 400);
    const companyId = resolveCompanyId(c, body.company_id);
    const fields: Parameters<typeof upsertBrandKnowledgeBase>[1] = {};
    for (const key of ['identity', 'audience', 'tone', 'differentiators', 'glossary', 'forbidden_phrases', 'claims', 'visual_style', 'sources_summary'] as const) {
      if (body[key] !== undefined) {
        fields[key] = Array.isArray(body[key]) ? JSON.stringify(body[key]) : String(body[key]);
      }
    }
    if (body.status !== undefined) {
      const status = String(body.status);
      if (status !== 'draft' && status !== 'active') {
        return c.json({ success: false, error: 'status debe ser draft o active' }, 400);
      }
      fields.status = status;
    }
    const kb = upsertBrandKnowledgeBase(companyId, fields);
    return c.json({ success: true, base: kbPayload(kb) });
  }, 'prompts.edit'));

  app.put('/base', requireAuth(async (c, user) => {
    const body = await parseJsonBody(c);
    if (!body) return c.json({ success: false, error: 'Cuerpo inválido' }, 400);
    const companyId = resolveCompanyId(c, body.company_id);
    const fields: Parameters<typeof upsertBrandKnowledgeBase>[1] = {};
    for (const key of ['identity', 'audience', 'tone', 'differentiators', 'glossary', 'forbidden_phrases', 'claims', 'visual_style', 'sources_summary'] as const) {
      if (body[key] !== undefined) {
        fields[key] = Array.isArray(body[key]) ? JSON.stringify(body[key]) : String(body[key]);
      }
    }
    if (body.status !== undefined) {
      const status = String(body.status);
      if (status !== 'draft' && status !== 'active') {
        return c.json({ success: false, error: 'status debe ser draft o active' }, 400);
      }
      fields.status = status;
    }
    const kb = upsertBrandKnowledgeBase(companyId, fields);
    return c.json({ success: true, base: kbPayload(kb) });
  }, 'prompts.edit'));

  // === Sources ===

  app.get('/sources', requireAuth(async (c) => {
    const companyId = resolveCompanyId(c, c.req.query('company_id'));
    return c.json({ success: true, sources: listSources(companyId) });
  }, 'prompts.view'));

  app.post('/sources', requireAuth(async (c) => {
    const contentType = c.req.header('content-type') || '';
    // Multipart upload from the wizard: FormData with `file` + `type`.
    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.parseBody();
      const companyId = resolveCompanyId(c, form.company_id);
      const file = form.file;
      if (!file || typeof file === 'string') {
        return c.json({ success: false, error: 'file requerido' }, 400);
      }
      const filename = (file as File).name || 'documento';
      const uploaded = file as File;
      const check = validateUpload({ size: uploaded.size, mime: uploaded.type, name: filename }, 'knowledge');
      if (!check.ok) {
        return c.json({ success: false, error: check.error }, 400);
      }
      try {
        const buffer = Buffer.from(await (file as File).arrayBuffer());
        const source = await addDocumentSource(filename, buffer, companyId);
        return c.json({ success: true, source });
      } catch (err: any) {
        return c.json({ success: false, error: err.message || 'Error al subir el archivo' }, 400);
      }
    }
    const body = await parseJsonBody(c);
    if (!body) return c.json({ success: false, error: 'Cuerpo inválido' }, 400);
    const companyId = resolveCompanyId(c, body.company_id);
    const kind = String(body.type || 'website');
    try {
      if (kind === 'website') {
        const url = String(body.url || body.uri || '').trim();
        if (!url) return c.json({ success: false, error: 'url requerida' }, 400);
        const sources = await addWebsiteSource(url, companyId);
        return c.json({ success: true, sources });
      }
      if (kind === 'document' || kind === 'pdf' || kind === 'docx') {
        const filename = String(body.filename || body.uri || '').trim();
        const base64 = String(body.content_base64 || '');
        if (!filename || !base64) {
          return c.json({ success: false, error: 'filename y content_base64 requeridos' }, 400);
        }
        const check = validateUpload({ size: Math.ceil(base64.length * 3 / 4), mime: '', name: filename }, 'knowledge');
        if (!check.ok) {
          return c.json({ success: false, error: check.error }, 400);
        }
        const source = await addDocumentSource(filename, Buffer.from(base64, 'base64'), companyId);
        return c.json({ success: true, source });
      }
      if (kind === 'qa') {
        const source = addQASource(
          String(body.question || body.uri || ''),
          String(body.answer || body.extracted_text || ''),
          companyId
        );
        return c.json({ success: true, source });
      }
      if (kind === 'social') {
        const sources = addSocialSources(companyId);
        return c.json({ success: true, sources });
      }
      return c.json({ success: false, error: `type inválido: ${kind}` }, 400);
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Error al cargar la fuente' }, 400);
    }
  }, 'prompts.edit'));

  app.delete('/sources/:id', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id'));
    if (!getKnowledgeSource(id)) return c.json({ success: false, error: 'Fuente no encontrada' }, 404);
    deleteKnowledgeSource(id);
    return c.json({ success: true });
  }, 'prompts.edit'));

  app.post('/sources/:id/extract', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id'));
    const source = await reextractSource(id);
    if (!source) return c.json({ success: false, error: 'Fuente no encontrada' }, 404);
    return c.json({ success: true, source });
  }, 'prompts.edit'));

  // === Consolidation ===

  app.post('/build', requireAuth(async (c) => {
    const body = await parseJsonBody(c);
    const companyId = resolveCompanyId(c, body?.company_id);
    const result = await buildKnowledgeBase(companyId);
    if (!result.success) {
      return c.json({ success: false, error: result.error, raw: result.raw }, 422);
    }
    return c.json({ success: true, kb: kbPayload(result.kb) });
  }, 'prompts.edit'));

  // === Prompt factory ===

  app.get('/factory/scopes', requireAuth(async (c) => {
    return c.json({ success: true, scopes: SCOPES });
  }, 'prompts.view'));

  app.post('/factory/generate', requireAuth(async (c) => {
    // Owner-only: the factory writes to the global prompts table shared by
    // every tenant, so tenant-scoped users must not run it.
    if (isNonOwnerTenant(c)) {
      return c.json({ success: false, error: 'Solo el dueño de la instalación puede generar prompts de fábrica' }, 403);
    }
    const body = await parseJsonBody(c);
    if (!body) return c.json({ success: false, error: 'Cuerpo inválido' }, 400);
    const companyId = resolveCompanyId(c, body.company_id);
    const scopes = Array.isArray(body.scopes) ? body.scopes.map(String) : [];
    if (scopes.length === 0) return c.json({ success: false, error: 'scopes[] requerido' }, 400);
    try {
      const prompts = generatePrompts(companyId, scopes, { allowDraft: body.allowDraft === true });
      const createdBy = String(body.created_by || 'factory');
      const withVersions = prompts.map((p) => {
        const version = saveVersion(companyId, p.scope, p.content, createdBy);
        return { scope: p.scope, content: p.content, version_id: version.id, version: version.version };
      });
      return c.json({ success: true, prompts: withVersions });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Error al generar prompts' }, 400);
    }
  }, 'prompts.edit'));

  // === Validation ===

  app.post('/validate', requireAuth(async (c) => {
    const body = await parseJsonBody(c);
    if (!body) return c.json({ success: false, error: 'Cuerpo inválido' }, 400);
    const companyId = resolveCompanyId(c, body.company_id);
    const scope = String(body.scope || '');
    const content = String(body.content || '');
    if (!scope || !content) return c.json({ success: false, error: 'scope y content requeridos' }, 400);
    const result = await testPrompt(companyId, scope, content);
    if (!result.success) {
      return c.json({ success: false, error: result.error }, 422);
    }
    // The wizard reads `passed` on each checklist item; keep `pass` too.
    const checklist = result.checklist.map((item) => ({
      label: item.label,
      pass: item.pass,
      passed: item.pass,
      detail: item.detail,
    }));
    return c.json({ success: true, score: result.score, checklist, samples: result.samples });
  }, 'prompts.edit'));

  // === Versions ===

  app.post('/versions', requireAuth(async (c, user) => {
    const body = await parseJsonBody(c);
    if (!body) return c.json({ success: false, error: 'Cuerpo inválido' }, 400);
    const companyId = resolveCompanyId(c, body.company_id);
    const scope = String(body.scope || '').trim();
    const content = String(body.content || '');
    if (!scope || !content.trim()) {
      return c.json({ success: false, error: 'scope y content requeridos' }, 400);
    }
    const testScore = body.test_score !== undefined && body.test_score !== null
      ? Number(body.test_score)
      : undefined;
    const testReport = body.test_report !== undefined && body.test_report !== null
      ? String(body.test_report)
      : undefined;
    const createdBy = user?.username || 'admin';
    const version = saveVersion(companyId, scope, content, createdBy, testScore, testReport);
    return c.json({ success: true, version, id: version.id });
  }, 'prompts.edit'));

  app.get('/versions', requireAuth(async (c) => {
    const companyId = resolveCompanyId(c, c.req.query('company_id'));
    const scope = c.req.query('scope') || undefined;
    return c.json({ success: true, versions: listVersions(companyId, scope) });
  }, 'prompts.view'));

  app.get('/versions/diff', requireAuth(async (c) => {
    const aId = parseInt(c.req.query('a') || '');
    const bId = parseInt(c.req.query('b') || '');
    if (isNaN(aId) || isNaN(bId)) return c.json({ success: false, error: 'a y b requeridos' }, 400);
    const result = diffVersions(aId, bId);
    if (!result) return c.json({ success: false, error: 'Versión no encontrada' }, 404);
    // The wizard renders `diff` as a preformatted string when it is a string.
    const diff = result.lines
      .map((l) => (l.type === 'same' ? `  ${l.line}` : l.type === 'add' ? `+ ${l.line}` : `- ${l.line}`))
      .join('\n');
    return c.json({ success: true, diff, a: result.a, b: result.b, lines: result.lines });
  }, 'prompts.view'));

  app.post('/versions/:id/activate', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id'));
    try {
      const version = activateVersion(id);
      if (!version) return c.json({ success: false, error: 'Versión no encontrada' }, 404);
      return c.json({ success: true, version });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Error al activar' }, 400);
    }
  }, 'prompts.edit'));

  app.post('/versions/:id/rollback', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id'));
    const version = getVersion(id);
    if (!version) return c.json({ success: false, error: 'Versión no encontrada' }, 404);
    const draft = rollback(version.scope, version.company_id, String(userSafeName(c)));
    if (!draft) return c.json({ success: false, error: 'No hay versiones archivadas para este ámbito' }, 404);
    return c.json({ success: true, version: draft });
  }, 'prompts.edit'));

  return app;
}

/** Best-effort username extraction for rollback attribution. */
function userSafeName(c: any): string {
  try {
    const user = c.get('user');
    return user?.username || 'admin';
  } catch {
    return 'admin';
  }
}
