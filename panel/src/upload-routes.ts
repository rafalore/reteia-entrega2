/**
 * upload-routes.ts - Endpoint AJAX de subida de imágenes (CW-167).
 *
 * Expone POST /admin/upload/image (multipart: kind + file) para subir imágenes
 * desde el browser con límite de tamaño — usado por el Editor SEO (imagen OG)
 * y disponible para cualquier UI que maneje imágenes. Responde JSON con la
 * ruta pública (/static/uploads/...) lista para pegar en el campo de texto.
 *
 * Regla del owner: donde haya imágenes deben poder subirse desde el browser,
 * con un tamaño máximo que NO sature el servidor (ver uploads.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { saveUploadedFile, maxUploadBytes, UPLOAD_KINDS, UploadError, type UploadKind } from './uploads';

/**
 * registerUploadRoutes - Wire the image upload endpoint into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication.
 */
export function registerUploadRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
) {
  app.post('/admin/upload/image', requireAuth(async (c: any) => {
    let form: Record<string, any>;
    try {
      form = await c.req.parseBody();
    } catch {
      return c.json({ ok: false, error: 'Request inválido (se espera multipart/form-data).' }, 400);
    }
    const file = form.file;
    if (!file || typeof file === 'string') {
      return c.json({ ok: false, error: 'Archivo requerido (campo "file").' }, 400);
    }
    const kind = String(form.kind || 'image') as UploadKind;
    if (!UPLOAD_KINDS.includes(kind)) {
      return c.json({ ok: false, error: `Tipo de subida inválido. Válidos: ${UPLOAD_KINDS.join(', ')}.` }, 400);
    }
    try {
      const path = await saveUploadedFile(file as File, kind);
      return c.json({ ok: true, path, maxMb: Math.round(maxUploadBytes() / 1024 / 1024) });
    } catch (err) {
      const msg = err instanceof UploadError ? err.message : 'Error al guardar el archivo.';
      return c.json({ ok: false, error: msg }, 400);
    }
  }, 'content.seo.analyze', 'posts.edit', 'assets.manage'));
}
