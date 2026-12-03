/**
 * plagiarism-routes.ts - HTTP routes for plagiarism checks and settings.
 *
 * This file registers the composer-embedded originality panel, admin detail
 * pages, JSON API, and settings endpoints. Checks combine the draft title and
 * content and are persisted so the latest result can be reviewed later.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import {
  checkPlagiarism,
  getPlagiarismChecksByDraft,
  savePlagiarismCheck,
  getPlagiarismSettings,
  setPlagiarismSettings,
  type PlagiarismSettings,
} from './plagiarism';
import { getDraftById } from './db';
import { plagiarismComposerPanel, plagiarismDetailPage, plagiarismSettingsPage } from './plagiarism-views';
import { audit } from './rbac';

/**
 * registerPlagiarismRoutes - Register plagiarism check and settings routes.
 *
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and RBAC permissions.
 * @param renderHtml - Helper that renders an HTML string into a Response.
 */
export function registerPlagiarismRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
  tenantScope: (c: any) => string | undefined,
) {
  // Embedded panel inside the composer (used by views.ts).
  app.get('/admin/plagiarism/panel/:draftId', requireAuth(async (c: any, user: any) => {
    const draftId = Number(c.req.param('draftId'));
    if (!getDraftById(draftId, tenantScope(c))) return c.notFound();
    const checks = getPlagiarismChecksByDraft(draftId);
    // Show the most recent check result in the composer panel.
    const latest = checks[0] || null;
    const html = plagiarismComposerPanel(draftId, latest, true);
    return c.html(html);
  }, 'content.plagiarism.check'));

  // Check the draft for plagiarism/originality.
  app.post('/admin/plagiarism/check', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const draftId = Number(body.draft_id || 0);
    if (!draftId) return c.redirect('/admin/review?error=' + encodeURIComponent('Borrador no válido'));

    const draft = getDraftById(draftId, tenantScope(c));
    if (!draft) return c.redirect('/admin/review?error=' + encodeURIComponent('Borrador no encontrado'));

    // Include the title in the checked text so headers are also evaluated for originality.
    const text = `${draft.title}\n\n${draft.content}`;
    const result = await checkPlagiarism(text, { draftId });
    savePlagiarismCheck(draftId, result);
    audit(c, 'plagiarism_check', 'draft', draftId, `score=${result.score} provider=${result.provider}`);

    // Serve JSON directly when requested by an API client; otherwise redirect to the detail page.
    const accept = c.req.header('accept') || '';
    if (accept.includes('application/json')) {
      return c.json(result);
    }
    return c.redirect(`/admin/plagiarism/${draftId}?message=${encodeURIComponent('Verificación completada')}`);
  }, 'content.plagiarism.check'));

  // Show the originality detail page for a draft.
  app.get('/admin/plagiarism/:draftId', requireAuth(async (c: any, user: any) => {
    const draftId = Number(c.req.param('draftId'));
    if (!getDraftById(draftId, tenantScope(c))) return c.notFound();
    const checks = getPlagiarismChecksByDraft(draftId);
    if (!checks.length) {
      return c.redirect(`/admin/review/${draftId}?error=${encodeURIComponent('Todavía no hay verificaciones')}`);
    }
    const latest = checks[0];
    const result = { score: latest.score, matches: latest.matches, sources: latest.sources, provider: latest.provider };
    return renderHtml(c, plagiarismDetailPage(user, draftId, result, checks, c.req.query('message'), c.req.query('error') === '1'));
  }, 'content.plagiarism.check'));

  // API JSON
  app.get('/admin/api/plagiarism/:draftId', requireAuth(async (c: any, user: any) => {
    const draftId = Number(c.req.param('draftId'));
    if (!getDraftById(draftId, tenantScope(c))) return c.json({ error: 'No hay verificaciones' }, 404);
    const checks = getPlagiarismChecksByDraft(draftId);
    if (!checks.length) return c.json({ error: 'No hay verificaciones' }, 404);
    // Results are returned newest-first; expose the latest check only.
    const latest = checks[0];
    return c.json({
      draft_id: draftId,
      score: latest.score,
      matches: latest.matches,
      sources: latest.sources,
      provider: latest.provider,
      created_at: latest.created_at,
    });
  }, 'content.plagiarism.check'));

  // Settings pages
  app.get('/admin/settings/content-providers/plagiarism', requireAuth(async (c: any, user: any) => {
    const settings = getPlagiarismSettings();
    return renderHtml(c, plagiarismSettingsPage(user, settings, c.req.query('message'), c.req.query('error') === '1'));
  }, 'settings.view'));

  app.post('/admin/settings/content-providers/plagiarism/save', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const update: Partial<PlagiarismSettings> = {
      enabled: String(body.enabled) === 'true',
      default_provider: String(body.default_provider || 'local') as any,
      searxng_url: String(body.searxng_url || ''),
      copyleaks_endpoint: String(body.copyleaks_endpoint || ''),
    };
    // Only persist a new Copyleaks key when the form value is non-empty and not the mask placeholder.
    const apiKey = String(body.copyleaks_api_key || '');
    if (apiKey && apiKey !== '••••••••') {
      update.copyleaks_api_key = apiKey;
    }
    setPlagiarismSettings(update);
    audit(c, 'update', 'plagiarism_settings');
    return c.redirect('/admin/settings/content-providers/plagiarism?message=' + encodeURIComponent('Configuración guardada'));
  }, 'settings.edit'));
}
