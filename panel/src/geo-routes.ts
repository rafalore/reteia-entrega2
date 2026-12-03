/**
 * geo-routes.ts - GEO optimizer routes for the Reteia panel.
 *
 * Registers the /admin/geo UI page and /admin/api/geo/* REST endpoints that
 * wrap the E-GEO CLI adapter (geo.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { getEgeoStatus, optimizeContent } from './geo';
import { geoOptimizerPage } from './geo-views';
import { audit } from './rbac';

/**
 * registerGeoRoutes - Wire GEO optimizer UI and API into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and permissions.
 * @param renderHtml - Helper that renders an HTML response from a view string.
 */
export function registerGeoRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  // UI page
  app.get('/admin/geo', requireAuth(async (c: any, user: any) => {
    const status = getEgeoStatus();
    return renderHtml(c, geoOptimizerPage(user, undefined, status));
  }, 'content.geo.optimize'));

  // Form submission (UI)
  app.post('/admin/geo/optimize', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const content = String(body.content || '');
    const query = String(body.query || '');
    const schemaType = String(body.schemaType || 'Article') as any;
    const mock = body.mock === '1';

    if (!content.trim()) {
      return renderHtml(c, geoOptimizerPage(user, { success: false, error: 'El contenido es requerido.' }, getEgeoStatus()));
    }

    const result = optimizeContent(content, { query, schemaType, mock });
    audit(c, 'create', 'geo_optimization', String(Date.now()), `GEO optimization ejecutado por ${user.id}`);
    return renderHtml(c, geoOptimizerPage(user, result, getEgeoStatus()));
  }, 'content.geo.optimize'));

  // API: optimize JSON
  app.post('/admin/api/geo/optimize', requireAuth(async (c: any, user: any) => {
    const body = await c.req.json();
    const content = String(body.content || '');
    if (!content.trim()) return c.json({ error: 'content es requerido.' }, 400);

    const result = optimizeContent(content, {
      query: body.query,
      schemaType: body.schemaType,
      rankerModel: body.rankerModel,
      rewriterModel: body.rewriterModel,
      mock: body.mock,
    });
    audit(c, 'create', 'geo_optimization', String(Date.now()), `GEO optimization API por ${user.id}`);
    return c.json(result);
  }, 'content.geo.optimize'));

  // API: status
  app.get('/admin/api/geo/status', requireAuth(async (_c: any, _user: any) => {
    return _c.json(getEgeoStatus());
  }, 'content.geo.optimize'));
}
