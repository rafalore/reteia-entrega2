/**
 * tutorials-routes.ts - HTTP routes for the video tutorial system.
 *
 * Exposes both the public/admin HTML pages (library, player, CRUD form) and the
 * JSON API consumed by the player and external clients.
 */

import { Hono } from 'hono';
import {
  createTutorial,
  getTutorial,
  listTutorials,
  updateTutorial,
  deleteTutorial,
  trackProgress,
  markCompleted,
  getUserProgressMap,
  type TutorialInput,
} from './tutorials';
import {
  tutorialLibraryPage,
  tutorialPlayerPage,
  tutorialAdminFormPage,
} from './tutorials-views';

type RequireAuth = (
  handler: (c: any, user: any) => Promise<Response> | Response,
  ...permissions: string[]
) => (c: any) => Promise<Response>;

/**
 * Build the tutorial router.
 *
 * @param requireAuth - Permission-aware authentication middleware.
 * @param renderHtml - Helper that wraps an HTML string in a Response.
 * @returns A Hono instance with all tutorial routes.
 */
export function createTutorialRoutes(requireAuth: RequireAuth, renderHtml: (c: any, html: string, status?: number) => Response) {
  const app = new Hono();

  // HTML pages
  app.get('/admin/tutorials', requireAuth(async (c, user) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const { tutorials } = listTutorials({ activeOnly: true });
    const progressMap = getUserProgressMap(user.id);
    return renderHtml(c, tutorialLibraryPage(user, tutorials, progressMap, message, isError));
  }, 'tutorials.view'));

  app.get('/admin/tutorials/new', requireAuth(async (c, user) => {
    return renderHtml(c, tutorialAdminFormPage(user, { error: undefined }));
  }, 'tutorials.manage'));

  app.get('/admin/tutorials/:id', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const tutorial = getTutorial(id);
    if (!tutorial || !tutorial.is_active) return c.notFound();
    const progressMap = getUserProgressMap(user.id);
    const progress = progressMap.get(id) ?? 0;
    const message = c.req.query('message') || undefined;
    return renderHtml(c, tutorialPlayerPage(user, tutorial, progress, message));
  }, 'tutorials.view'));

  app.get('/admin/tutorials/:id/edit', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const tutorial = getTutorial(id);
    if (!tutorial) return c.notFound();
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, tutorialAdminFormPage(user, { tutorial, message, isError }));
  }, 'tutorials.manage'));

  app.post('/admin/tutorials', requireAuth(async (c, user) => {
    const input = await parseTutorialBody(c);
    if (!input.title || !input.video_url) {
      return renderHtml(c, tutorialAdminFormPage(user, {
        error: 'El título y la URL del video son obligatorios.',
        tutorial: input as any,
      }), 400);
    }
    try {
      const tutorial = createTutorial(input);
      return c.redirect(`/admin/tutorials/${tutorial.id}/edit?message=${encodeURIComponent('Tutorial creado')}&error=0`);
    } catch (err: any) {
      return renderHtml(c, tutorialAdminFormPage(user, {
        error: err.message || 'Error creando el tutorial.',
        tutorial: input as any,
      }), 400);
    }
  }, 'tutorials.manage'));

  app.post('/admin/tutorials/:id/edit', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const existing = getTutorial(id);
    if (!existing) return c.notFound();
    const input = await parseTutorialBody(c);
    if (!input.title || !input.video_url) {
      return renderHtml(c, tutorialAdminFormPage(user, {
        tutorial: { ...existing, ...input } as any,
        error: 'El título y la URL del video son obligatorios.',
      }), 400);
    }
    try {
      updateTutorial(id, input);
      return c.redirect(`/admin/tutorials/${id}/edit?message=${encodeURIComponent('Tutorial actualizado')}&error=0`);
    } catch (err: any) {
      return renderHtml(c, tutorialAdminFormPage(user, {
        tutorial: { ...existing, ...input } as any,
        error: err.message || 'Error actualizando el tutorial.',
      }), 400);
    }
  }, 'tutorials.manage'));

  app.post('/admin/tutorials/:id/delete', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const existing = getTutorial(id);
    if (!existing) return c.notFound();
    deleteTutorial(id);
    return c.redirect('/admin/tutorials?message=' + encodeURIComponent('Tutorial eliminado') + '&error=0');
  }, 'tutorials.manage'));

  // JSON API
  app.get('/admin/api/tutorials', requireAuth(async (c) => {
    const category = c.req.query('category') || undefined;
    const search = c.req.query('search') || undefined;
    const activeOnly = c.req.query('active') !== 'false';
    const { tutorials, total } = listTutorials({ category, search, activeOnly });
    return c.json({ tutorials, total });
  }, 'tutorials.view'));

  app.get('/admin/api/tutorials/:id', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const tutorial = getTutorial(id);
    if (!tutorial) return c.json({ error: 'Tutorial no encontrado.' }, 404);
    return c.json({ tutorial });
  }, 'tutorials.view'));

  app.post('/admin/api/tutorials/:id/progress', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const tutorial = getTutorial(id);
    if (!tutorial) return c.json({ error: 'Tutorial no encontrado.' }, 404);
    let body: Record<string, unknown> = {};
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Cuerpo JSON inválido.' }, 400);
    }
    const rawPct = body.progress_pct;
    const progressPct = typeof rawPct === 'number' ? rawPct : Number(rawPct);
    if (!Number.isFinite(progressPct)) {
      return c.json({ error: 'progress_pct debe ser un número.' }, 400);
    }
    if (progressPct >= 100) {
      markCompleted(user.id, id);
    } else {
      trackProgress(user.id, id, progressPct);
    }
    return c.json({ ok: true });
  }, 'tutorials.view'));

  app.post('/admin/api/tutorials', requireAuth(async (c) => {
    let body: Record<string, unknown> = {};
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Cuerpo JSON inválido.' }, 400);
    }
    const input = parseTutorialJson(body);
    if (!input.title || !input.video_url) {
      return c.json({ error: 'El título y la URL del video son obligatorios.' }, 400);
    }
    const tutorial = createTutorial(input);
    return c.json({ tutorial }, 201);
  }, 'tutorials.manage'));

  app.put('/admin/api/tutorials/:id', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const existing = getTutorial(id);
    if (!existing) return c.json({ error: 'Tutorial no encontrado.' }, 404);
    let body: Record<string, unknown> = {};
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Cuerpo JSON inválido.' }, 400);
    }
    const input = parseTutorialJson(body);
    const updated = updateTutorial(id, input);
    return c.json({ tutorial: updated });
  }, 'tutorials.manage'));

  app.delete('/admin/api/tutorials/:id', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const existing = getTutorial(id);
    if (!existing) return c.json({ error: 'Tutorial no encontrado.' }, 404);
    deleteTutorial(id);
    return c.json({ ok: true });
  }, 'tutorials.manage'));

  return app;
}

/**
 * Parse a tutorial payload from an HTML form or JSON request.
 */
async function parseTutorialBody(c: any): Promise<TutorialInput> {
  const contentType = c.req.header('content-type') || '';
  const body: Record<string, unknown> = contentType.includes('application/json')
    ? await c.req.json().catch(() => ({}))
    : await c.req.parseBody();
  return parseTutorialJson(body);
}

/**
 * Normalize a raw record into a TutorialInput object.
 */
function parseTutorialJson(body: Record<string, unknown>): TutorialInput {
  const isActiveRaw = body.is_active;
  const isActive = isActiveRaw === 'on' || isActiveRaw === 'true' || isActiveRaw === true || isActiveRaw === 1;
  return {
    title: String(body.title || '').trim(),
    description: String(body.description || '').trim() || null,
    duration_seconds: parseOptionalInt(body.duration_seconds),
    video_url: String(body.video_url || '').trim(),
    thumbnail_url: String(body.thumbnail_url || '').trim() || null,
    category: String(body.category || 'general').trim(),
    sort_order: parseOptionalInt(body.sort_order) ?? 0,
    is_active: isActive,
  };
}

function parseOptionalInt(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}
