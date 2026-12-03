/**
 * research-routes.ts - HTTP routes for research, citations, and research settings.
 *
 * This file wires composer-embedded research panels and admin settings to the
 * research module. It exposes endpoints for running web queries, saving manual
 * citations, deleting citations, generating cited drafts, and configuring search
 * providers and API keys.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import {
  researchTopic,
  generateCitedDraft,
  saveCitation,
  getCitationsByDraft,
  deleteCitation,
  getResearchSettings,
  setResearchSettings,
  getResearchQueriesByDraft,
  type ResearchSettings,
  type ResearchSource,
} from './research';
import { db, getDraftById } from './db';
import { researchComposerPanel, researchResultsPage, researchSettingsPage, contentProvidersIndexPage } from './research-views';
import { agentReachPage } from './agent-reach-views';
import { getAgentReachStatus, readWebPage, readYouTube, readRss, readGitHubRepo, webSearch } from './agent-reach';
import { audit } from './rbac';

/**
 * registerResearchRoutes - Register research, citation, and settings routes.
 *
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and RBAC permissions.
 * @param renderHtml - Helper that renders an HTML string into a Response.
 */
export function registerResearchRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  // Embedded panel inside the composer.
  app.get('/admin/research/panel/:draftId', requireAuth(async (c: any, user: any) => {
    const draftId = Number(c.req.param('draftId'));
    const queries = getResearchQueriesByDraft(draftId);
    // Use the latest query results as the source list for the panel.
    const sources: ResearchSource[] = queries[0]?.results || [];
    const citations = getCitationsByDraft(draftId);
    const html = researchComposerPanel(draftId, sources, citations, true);
    return c.html(html);
  }, 'content.research.use'));

  // Run a research query against the configured provider.
  app.post('/admin/research', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const draftId = Number(body.draft_id || 0);
    const query = String(body.query || '').trim();
    if (!draftId || !query) {
      return c.redirect(`/admin/review/${draftId}?error=${encodeURIComponent('Consulta requerida')}`);
    }
    const sources = await researchTopic(query, { draftId, limit: 8 });
    audit(c, 'research', 'draft', draftId, `query="${query}" sources=${sources.length}`);
    return renderHtml(c, researchResultsPage(user, draftId, query, sources, undefined, false));
  }, 'content.research.use'));

  // Save a manual citation for the draft.
  app.post('/admin/research/cite', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const draftId = Number(body.draft_id || 0);
    const source: ResearchSource = {
      title: String(body.title || ''),
      url: String(body.url || ''),
      snippet: String(body.snippet || ''),
      provider: 'manual',
    };
    if (!draftId || !source.url) {
      return c.redirect(`/admin/review/${draftId}?error=${encodeURIComponent('Datos de cita incompletos')}`);
    }
    const format = String(body.format || 'APA') as 'APA' | 'MLA';
    saveCitation(draftId, source, format);
    audit(c, 'cite', 'draft', draftId, source.url);
    return c.redirect(`/admin/review/${draftId}?message=${encodeURIComponent('Cita guardada')}`);
  }, 'content.research.use'));

  // Delete a saved citation.
  app.post('/admin/research/citations/:id/delete', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    deleteCitation(id);
    audit(c, 'delete_citation', 'citation', id);
    return c.redirect('/admin/review?message=' + encodeURIComponent('Cita eliminada'));
  }, 'content.research.use'));

  // Generate a cited draft from the selected sources and overwrite the draft content.
  app.post('/admin/research/generate-draft', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const draftId = Number(body.draft_id || 0);
    const query = String(body.query || '');
    const sources: ResearchSource[] = safeJsonParse(String(body.sources || ''), []);
    if (!draftId || !sources.length) {
      return c.redirect(`/admin/review/${draftId}?error=${encodeURIComponent('Faltan fuentes')}`);
    }
    const cited = await generateCitedDraft(query, sources, { format: 'article' });
    const draft = getDraftById(draftId);
    if (draft) {
      // Overwrite the draft content with the cited generation and clear the cached HTML.
      db.prepare('UPDATE drafts SET content = ?, content_html = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(cited.text, null, draftId);
    }
    audit(c, 'generate_cited_draft', 'draft', draftId, `sources=${sources.length}`);
    return c.redirect(`/admin/review/${draftId}?message=${encodeURIComponent('Borrador actualizado con citas')}`);
  }, 'content.research.use'));

  // Settings pages
  app.get('/admin/settings/content-providers', requireAuth(async (c: any, user: any) => {
    return renderHtml(c, contentProvidersIndexPage(user));
  }, 'settings.view'));

  app.get('/admin/settings/content-providers/research', requireAuth(async (c: any, user: any) => {
    const settings = getResearchSettings();
    return renderHtml(c, researchSettingsPage(user, settings, c.req.query('message'), c.req.query('error') === '1'));
  }, 'settings.view'));

  app.post('/admin/settings/content-providers/research/save', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const update: Partial<ResearchSettings> = {
      default_provider: String(body.default_provider || 'duckduckgo') as any,
      searxng_url: String(body.searxng_url || ''),
      firecrawl_endpoint: String(body.firecrawl_endpoint || ''),
    };
    // Only update stored API keys when a new value is provided; ignore mask placeholder.
    for (const key of ['tavily_api_key', 'serpapi_api_key', 'firecrawl_api_key'] as const) {
      const value = String(body[key] || '');
      if (value && value !== '••••••••') {
        (update as any)[key] = value;
      }
    }
    setResearchSettings(update);
    audit(c, 'update', 'research_settings');
    return c.redirect('/admin/settings/content-providers/research?message=' + encodeURIComponent('Configuración guardada'));
  }, 'settings.edit'));

  // Agent-Reach optional backend UI page.
  app.get('/admin/research/agent-reach', requireAuth(async (c: any, user: any) => {
    const status = getAgentReachStatus();
    return renderHtml(c, agentReachPage(user, status));
  }, 'content.research.use'));

  // Agent-Reach optional backend endpoints (no-login channels only by default).
  app.get('/admin/api/research/agent-reach/status', requireAuth(async (_c: any, _user: any) => {
    return _c.json(getAgentReachStatus());
  }, 'content.research.use'));

  app.post('/admin/api/research/agent-reach/web', requireAuth(async (c: any, _user: any) => {
    const body = await c.req.json();
    const url = String(body.url || '').trim();
    if (!url) return c.json({ error: 'url es requerida.' }, 400);
    const result = readWebPage(url);
    audit(c, 'research', 'agent_reach_web', url);
    return c.json(result);
  }, 'content.research.use'));

  app.post('/admin/api/research/agent-reach/youtube', requireAuth(async (c: any, _user: any) => {
    const body = await c.req.json();
    const url = String(body.url || '').trim();
    if (!url) return c.json({ error: 'url es requerida.' }, 400);
    const result = readYouTube(url);
    audit(c, 'research', 'agent_reach_youtube', url);
    return c.json(result);
  }, 'content.research.use'));

  app.post('/admin/api/research/agent-reach/rss', requireAuth(async (c: any, _user: any) => {
    const body = await c.req.json();
    const url = String(body.url || '').trim();
    if (!url) return c.json({ error: 'url es requerida.' }, 400);
    const result = readRss(url);
    audit(c, 'research', 'agent_reach_rss', url);
    return c.json(result);
  }, 'content.research.use'));

  app.post('/admin/api/research/agent-reach/github', requireAuth(async (c: any, _user: any) => {
    const body = await c.req.json();
    const repo = String(body.repo || '').trim();
    if (!repo) return c.json({ error: 'repo es requerido (owner/repo).' }, 400);
    const result = readGitHubRepo(repo);
    audit(c, 'research', 'agent_reach_github', repo);
    return c.json(result);
  }, 'content.research.use'));

  app.post('/admin/api/research/agent-reach/search', requireAuth(async (c: any, _user: any) => {
    const body = await c.req.json();
    const query = String(body.query || '').trim();
    if (!query) return c.json({ error: 'query es requerida.' }, 400);
    const result = webSearch(query);
    audit(c, 'research', 'agent_reach_search', query);
    return c.json(result);
  }, 'content.research.use'));
}

/**
 * safeJsonParse - Safely parse a JSON string with a fallback value.
 *
 * @param value - JSON string to parse.
 * @param fallback - Value returned when parsing fails.
 * @returns Parsed value or fallback.
 */
function safeJsonParse<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
