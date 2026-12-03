/**
 * seo-routes.ts - SEO assistant UI and API routes
 *
 * Registers the /admin/seo-assistant and /admin/seo-settings pages plus the
 * internal SEO analysis API. The module orchestrates on-page SEO scoring,
 * keyword enrichment, persistence of analyses, and encrypted storage of
 * third-party credentials such as Google Search Console and DataForSEO.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { getAppSetting, setAppSetting, db, getDraftById } from './db';
import { encryptSecret, decryptSecret } from './crypto';
import { analyzeSEO, enrichKeywordSuggestions, saveSeoAnalysis, getLatestSeoAnalysis, scoreBlogSeo } from './seo-assistant';
import { seoAssistantPage, seoSettingsPage, seoEditorPage } from './seo-views';
import { listBlogPosts, getBlogPost, updateBlogPost } from './blog';
import { getBrand } from './brand';
import { audit } from './rbac';
import { getTenantContext } from './tenant';

/** Explicit tenant for by-id draft lookups (does not rely on the ambient scope alone; 1013 LOW). */
function draftTenant(c: any): string | undefined {
  const ctx = getTenantContext(c);
  return ctx.isOwner ? undefined : ctx.tenantId ?? undefined;
}

/**
 * redirectWithMessage - Redirect to an arbitrary admin path with a flash message.
 * @param c - Hono request context.
 * @param path - Target path for the redirect.
 * @param message - Human-readable message to display.
 * @param isError - Whether the message represents an error state.
 * @returns A 302 redirect response.
 */
export function redirectWithMessage(c: any, path: string, message: string, isError = false) {
  return c.redirect(`${path}${path.includes('?') ? '&' : '?'}message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * registerSeoRoutes - Wire SEO assistant and settings routes into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and permissions.
 * @param renderHtml - Helper that renders an HTML response from a view string.
 */
export function registerSeoRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  // UI pages
  app.get('/admin/seo-assistant', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    // List the most recently updated drafts so the user can pick one to analyze.
    const drafts = db.prepare(`
      SELECT id, title FROM drafts ORDER BY updated_at DESC LIMIT 200
    `).all() as Array<{ id: number; title: string }>;
    return renderHtml(c, seoAssistantPage(user, { drafts, message, isError }));
  }, 'content.seo.analyze'));

  app.get('/admin/seo-settings', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    // Decrypt sensitive credentials before rendering them in the settings form.
    return renderHtml(c, seoSettingsPage(user, {
      gscServiceAccountJson: decryptSecret(getAppSetting('gsc_service_account_json')) ?? '',
      gscSiteUrl: getAppSetting('gsc_site_url') ?? '',
      dataforseoLogin: getAppSetting('dataforseo_login') ?? '',
      dataforseoPassword: decryptSecret(getAppSetting('dataforseo_password')) ?? '',
      googleTrendsApiKey: decryptSecret(getAppSetting('google_trends_api_key')) ?? '',
      message,
      isError,
    }));
  }, 'settings.edit'));

  // API: analyze
  app.get('/admin/api/seo/analyze', requireAuth(async (c: any, _user: any) => {
    const draftId = parseInt(c.req.query('draft_id') || '');
    const keyword = c.req.query('keyword') || '';
    const channel = c.req.query('channel') || '';
    if (!draftId) return c.json({ error: 'draft_id es requerido.' }, 400);

    const draft = getDraftById(draftId, draftTenant(c));
    if (!draft) return c.json({ error: 'Borrador no encontrado.' }, 404);

    const analysis = analyzeSEO(draft, { keyword, channel });
    await enrichKeywordSuggestions(analysis, { keyword, channel });
    return c.json({ analysis });
  }, 'content.seo.analyze'));

  app.post('/admin/api/seo/analyze', requireAuth(async (c: any, _user: any) => {
    const body = await c.req.json();
    const draftId = parseInt(body.draft_id);
    const keyword = String(body.keyword || '');
    const channel = String(body.channel || '');
    if (!draftId) return c.json({ error: 'draft_id es requerido.' }, 400);

    const draft = getDraftById(draftId, draftTenant(c));
    if (!draft) return c.json({ error: 'Borrador no encontrado.' }, 404);

    const analysis = analyzeSEO(draft, { keyword, channel });
    await enrichKeywordSuggestions(analysis, { keyword, channel });
    return c.json({ analysis });
  }, 'content.seo.analyze'));

  // Save analysis
  app.post('/admin/seo-assistant/save', requireAuth(async (c: any, user: any) => {
    const body = await c.req.json();
    const draftId = parseInt(body.draft_id);
    const keyword = String(body.keyword || '');
    const analysis = body.analysis;
    if (!draftId || !analysis || typeof analysis.score !== 'number') {
      return c.json({ error: 'draft_id y analysis válido son requeridos.' }, 400);
    }
    // Tenant-scoped lookup: never attach an analysis to another tenant's draft.
    if (!getDraftById(draftId, draftTenant(c))) return c.json({ error: 'Borrador no encontrado.' }, 404);
    const saved = saveSeoAnalysis(draftId, keyword, analysis);
    audit(c, 'create', 'seo_analysis', String(saved.id), `Análisis SEO guardado para borrador ${draftId}`);
    return c.json({ success: true, id: saved.id });
  }, 'content.seo.analyze'));

  // Settings save
  app.post('/admin/seo-settings/save', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();

    const gscJson = String(body.gsc_service_account_json || '').trim();
    if (gscJson) {
      try {
        JSON.parse(gscJson);
      } catch {
        return redirectWithMessage(c, '/admin/seo-settings', 'El JSON de cuenta de servicio no es válido.', true);
      }
    }

    // Store empty values as empty strings and secrets encrypted through the crypto module.
    setAppSetting('gsc_service_account_json', gscJson ? (encryptSecret(gscJson) ?? '') : '');
    setAppSetting('gsc_site_url', String(body.gsc_site_url || '').trim());
    setAppSetting('dataforseo_login', String(body.dataforseo_login || '').trim());

    const dataforseoPassword = String(body.dataforseo_password || '').trim();
    if (dataforseoPassword) {
      setAppSetting('dataforseo_password', encryptSecret(dataforseoPassword) ?? '');
    }

    const trendsKey = String(body.google_trends_api_key || '').trim();
    if (trendsKey) {
      setAppSetting('google_trends_api_key', encryptSecret(trendsKey) ?? '');
    }

    audit(c, 'update', 'seo_settings', undefined, 'Configuración SEO actualizada');
    return redirectWithMessage(c, '/admin/seo-settings', 'Configuración SEO guardada.');
  }, 'settings.edit'));

  // Blog SEO editor: list posts, edit metadata, live scoring.
  app.get('/admin/seo-editor', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const slug = c.req.query('slug') || '';
    const siteUrl = getBrand().website_url || '';
    const posts = listBlogPosts();

    if (!slug) {
      return renderHtml(c, seoEditorPage(user, {
        posts: posts.map(p => ({ slug: p.slug, title: p.title, draft: p.draft, description: p.description })),
        current: null,
        siteUrl,
        message,
        isError,
      }));
    }

    const post = getBlogPost(slug);
    if (!post) {
      return renderHtml(c, seoEditorPage(user, {
        posts: posts.map(p => ({ slug: p.slug, title: p.title, draft: p.draft, description: p.description })),
        current: null,
        siteUrl,
        message: `Post "${slug}" no encontrado.`,
        isError: true,
      }), 404);
    }

    const score = scoreBlogSeo(post);
    return renderHtml(c, seoEditorPage(user, {
      posts: [],
      current: {
        slug: post.slug,
        title: post.title,
        description: post.description,
        seoTitle: post.seoTitle,
        canonicalUrl: post.canonicalUrl,
        ogImage: post.ogImage,
        ogImageAlt: post.ogImageAlt,
        noIndex: post.noIndex,
        heroImage: post.heroImage,
        heroAlt: post.heroAlt,
      },
      siteUrl,
      score,
      message,
      isError,
    }));
  }, 'content.seo.analyze'));

  // API: score edited values without persisting (live check from the editor).
  app.post('/admin/api/seo-editor/score', requireAuth(async (c: any, _user: any) => {
    const body = await c.req.json();
    const slug = String(body.slug || '');
    if (!slug) return c.json({ error: 'slug es requerido.' }, 400);

    const post = getBlogPost(slug);
    if (!post) return c.json({ error: 'Post no encontrado.' }, 404);

    const score = scoreBlogSeo({
      title: post.title,
      seoTitle: body.seoTitle !== undefined ? String(body.seoTitle || '') : post.seoTitle,
      description: body.description !== undefined ? String(body.description || '') : post.description,
      content: post.content,
      canonicalUrl: body.canonicalUrl !== undefined ? String(body.canonicalUrl || '') : post.canonicalUrl,
      ogImage: body.ogImage !== undefined ? String(body.ogImage || '') : (post.ogImage || post.heroImage),
      noIndex: body.noIndex !== undefined ? !!body.noIndex : post.noIndex,
    }, { keyword: String(body.keyword || '') });

    return c.json({ score });
  }, 'content.seo.analyze'));

  // Persist SEO metadata back into the post frontmatter.
  app.post('/admin/seo-editor/save', requireAuth(async (c: any, _user: any) => {
    const body = await c.req.parseBody();
    const slug = String(body.slug || '');
    if (!slug) return redirectWithMessage(c, '/admin/seo-editor', 'Slug es requerido.', true);

    const post = getBlogPost(slug);
    if (!post) return redirectWithMessage(c, '/admin/seo-editor', `Post "${slug}" no encontrado.`, true);

    const result = updateBlogPost(slug, {
      title: post.title,
      content: post.content,
      description: String(body.description || ''),
      keywords: post.tags.join(', '),
      author: post.author,
      category: post.category,
      country: (post.country as 'ar' | 'py' | 'both') || 'both',
      heroImage: post.heroImage,
      heroAlt: post.heroAlt,
      draft: post.draft,
      seoTitle: String(body.seoTitle || '').trim() || null,
      canonicalUrl: String(body.canonicalUrl || '').trim() || null,
      ogImage: String(body.ogImage || '').trim() || null,
      ogImageAlt: String(body.ogImageAlt || '').trim() || null,
      noIndex: body.noIndex === '1' || body.noIndex === 'on' || body.noIndex === true,
    });

    if (!result.success) {
      return redirectWithMessage(c, `/admin/seo-editor?slug=${encodeURIComponent(slug)}`, `Error al guardar: ${result.error || 'desconocido'}`, true);
    }

    audit(c, 'update', 'blog_post_seo', slug, `Metadatos SEO actualizados para "${post.title}"`);
    return redirectWithMessage(c, `/admin/seo-editor?slug=${encodeURIComponent(slug)}`, 'Metadatos SEO guardados.');
  }, 'content.seo.analyze'));
}
