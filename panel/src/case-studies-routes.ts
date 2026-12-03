/**
 * case-studies-routes.ts - HTTP routes for managing marketing case studies.
 *
 * Provides a Hono sub-router mounted under /admin/marketing/case-studies. It
 * wires list, create, edit, and delete operations to the case-studies module
 * and renders server-side HTML via the views module. All routes are protected
 * by permission-aware authentication.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Hono } from 'hono';
import {
  createCaseStudy,
  getCaseStudyById,
  listCaseStudies,
  updateCaseStudy,
  deleteCaseStudy,
  type CaseStudyInput,
} from './case-studies';
import * as views from './views';

/**
 * createCaseStudiesRoutes - Build and return the case-studies admin router.
 *
 * @param requireAuth - Permission-aware middleware factory.
 * @param renderHtml - Helper that renders HTML into a Response.
 * @returns A Hono instance with the case-studies routes mounted.
 */
export function createCaseStudiesRoutes(
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => (c: any) => Promise<Response>,
  renderHtml: (c: any, html: string, status?: number) => Response
) {
  const app = new Hono();

  app.get('/', requireAuth(async (c, user) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const search = String(c.req.query('search') || '').trim();
    const { caseStudies, total } = listCaseStudies({ search });
    return renderHtml(c, views.caseStudiesListPage(user, caseStudies, total, search, message, isError));
  }, 'case_studies.view'));

  app.get('/new', requireAuth(async (c, user) => {
    return renderHtml(c, views.caseStudyFormPage(user, { error: undefined }));
  }, 'case_studies.manage'));

  app.post('/', requireAuth(async (c, user) => {
    const body = await c.req.parseBody();
    const input = parseCaseStudyBody(body);
    if (!input.title || !input.client_name) {
      return renderHtml(c, views.caseStudyFormPage(user, {
        error: 'El título y el nombre del cliente son obligatorios.',
        caseStudy: input as any,
      }), 400);
    }
    try {
      const caseStudy = createCaseStudy(input);
      return c.redirect(`/admin/marketing/case-studies/${caseStudy.id}/edit?message=${encodeURIComponent('Caso de éxito creado')}&error=0`);
    } catch (err: any) {
      return renderHtml(c, views.caseStudyFormPage(user, {
        error: err.message || 'Error creando el caso de éxito.',
        caseStudy: input as any,
      }), 400);
    }
  }, 'case_studies.manage'));

  app.get('/:id/edit', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const caseStudy = getCaseStudyById(id);
    if (!caseStudy) return c.notFound();
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, views.caseStudyFormPage(user, { caseStudy, error: undefined, message, isError }));
  }, 'case_studies.view'));

  app.post('/:id/edit', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const existing = getCaseStudyById(id);
    if (!existing) return c.notFound();
    const body = await c.req.parseBody();
    const input = parseCaseStudyBody(body);
    if (!input.title || !input.client_name) {
      return renderHtml(c, views.caseStudyFormPage(user, {
        caseStudy: { ...existing, ...input } as any,
        error: 'El título y el nombre del cliente son obligatorios.',
      }), 400);
    }
    try {
      updateCaseStudy(id, input);
      return c.redirect(`/admin/marketing/case-studies/${id}/edit?message=${encodeURIComponent('Caso de éxito actualizado')}&error=0`);
    } catch (err: any) {
      return renderHtml(c, views.caseStudyFormPage(user, {
        caseStudy: { ...existing, ...input } as any,
        error: err.message || 'Error actualizando el caso de éxito.',
      }), 400);
    }
  }, 'case_studies.manage'));

  app.post('/:id/delete', requireAuth(async (c, _user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    const existing = getCaseStudyById(id);
    if (!existing) return c.notFound();
    deleteCaseStudy(id);
    return c.redirect('/admin/marketing/case-studies?message=' + encodeURIComponent('Caso de éxito eliminado') + '&error=0');
  }, 'case_studies.manage'));

  return app;
}

/**
 * parseCaseStudyBody - Normalize a raw form body into a CaseStudyInput object.
 *
 * Splits newline-separated result lines, coerces checkbox values for the
 * featured flag, and falls back to 'both' when no country is supplied.
 *
 * @param body - Raw key/value pairs from the request body.
 * @returns A validated CaseStudyInput ready for persistence.
 */
function parseCaseStudyBody(body: Record<string, unknown>): CaseStudyInput {
  const resultsRaw = String(body.results || '').trim();
  const results = resultsRaw
    ? resultsRaw.split('\n').map((line) => line.trim()).filter(Boolean)
    : [];

  return {
    title: String(body.title || '').trim(),
    client_name: String(body.client_name || '').trim(),
    industry: String(body.industry || '').trim() || null,
    challenge: String(body.challenge || '').trim(),
    solution: String(body.solution || '').trim(),
    results,
    quote: String(body.quote || '').trim() || null,
    author: String(body.author || '').trim() || null,
    role: String(body.role || '').trim() || null,
    logo_url: String(body.logo_url || '').trim() || null,
    featured: body.featured === 'on' || body.featured === 'true' || body.featured === true,
    country: (String(body.country || 'both').trim() as 'ar' | 'py' | 'both') || 'both',
  };
}
