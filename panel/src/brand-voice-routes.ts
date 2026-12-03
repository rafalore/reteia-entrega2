/**
 * brand-voice-routes.ts - HTTP routes for brand voice profile management.
 *
 * Provides the /admin/brand-voice UI for creating, editing, activating, and
 * analyzing brand voice profiles. Active profiles are injected into master
 * prompts so generated content follows the configured tone and constraints.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { layout, escapeHtml, helpLink } from './views';
import { icon } from './icons';
import {
  createBrandVoiceProfile,
  getBrandVoiceProfile,
  listBrandVoiceProfiles,
  updateBrandVoiceProfile,
  deleteBrandVoiceProfile,
  setActiveBrandVoiceProfile,
  deactivateBrandVoiceProfile,
  analyzeDraftsForVoice,
  buildBrandVoicePrompt,
  listApprovedExampleDrafts,
  storeBrandVoiceExample,
  type BrandVoiceProfileInput,
  type BrandVoiceProfile,
} from './brand-voice';
import { audit } from './rbac';
import { getTenantContext, tenantIdForInsert } from './tenant';

/**
 * tenantScope - Resuelve el filtro de tenant para el request actual.
 *
 * El dueno (sin tenant) recibe undefined (ve todo); un usuario de tenant
 * recibe su tenantId, de modo que las filas de otros tenants son invisibles
 * (IDOR cross-tenant bloqueado a nivel de data layer).
 */
function tenantScope(c: any): string | undefined {
  const ctx = getTenantContext(c);
  return ctx.isOwner ? undefined : ctx.tenantId ?? undefined;
}

/**
 * redirectWithMessage - Redirect back to /admin/brand-voice with a flash message.
 *
 * @param c - Hono request context.
 * @param message - Message to display.
 * @param isError - Whether the message represents an error.
 * @returns A 302 redirect Response.
 */
function redirectWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`/admin/brand-voice?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * parseStringArray - Normalize a form value into a list of non-empty strings.
 *
 * Handles multi-line text areas and multi-select controls. Lines or entries
 * are trimmed and empty values are discarded.
 *
 * @param value - Raw form value.
 * @returns Array of trimmed, non-empty strings.
 */
function parseStringArray(value: string | string[] | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  return value.split('\n').map(s => s.trim()).filter(Boolean);
}

/**
 * parseNumberArray - Normalize a form value into a list of positive integers.
 *
 * @param value - Raw form value.
 * @returns Array of finite positive numbers.
 */
function parseNumberArray(value: string | string[] | undefined): number[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(Number).filter(id => Number.isFinite(id) && id > 0);
  return value.split(',').map(Number).filter(id => Number.isFinite(id) && id > 0);
}

/**
 * profileForm - Render the create/edit form for a brand voice profile.
 *
 * @param user - Current user.
 * @param drafts - Approved drafts available as examples.
 * @param profile - Existing profile when editing.
 * @param message - Optional flash message.
 * @param isError - Whether the flash message represents an error.
 * @returns HTML page string.
 */
function profileForm(
  user: { username: string; role: string },
  drafts: { id: number; title: string; status: string; network: string | null }[],
  profile?: BrandVoiceProfile,
  message?: string,
  isError = false,
): string {
  const isNew = !profile;
  const title = isNew ? 'Nuevo perfil de voz de marca' : `Editar perfil: ${profile.name}`;
  const action = isNew ? '/admin/brand-voice' : `/admin/brand-voice/${profile.id}`;
  const backHref = '/admin/brand-voice';

  const toneWords = parseJsonArray(profile?.tone_words).join('\n');
  const forbiddenWords = parseJsonArray(profile?.forbidden_words).join('\n');
  const slopTerms = parseJsonArray(profile?.slop_terms).join('\n');
  const examplePhrases = parseJsonArray(profile?.example_phrases).join('\n');
  const selectedDraftIds = new Set(parseNumberArray(parseJsonArray(profile?.example_drafts)));

  const draftOptions = drafts
    .map(d => {
      const selected = selectedDraftIds.has(d.id) ? 'selected' : '';
      const networkLabel = d.network ? ` [${d.network}]` : '';
      return `<option value="${d.id}" ${selected}>#${d.id} ${escapeHtml(d.title)}${escapeHtml(networkLabel)} (${d.status})</option>`;
    })
    .join('');

  const preview = profile ? buildBrandVoicePrompt(profile) : '';

  return layout(
    title,
    `
    <section class="hero">
      <a href="${backHref}"><button type="button" class="secondary">← Volver</button></a>
      <h1>${icon('brand', 28)}${escapeHtml(title)}</h1>
      <p>Definí el tono, palabras prohibidas, términos slop propios, frases de ejemplo y borradores representativos. El perfil activo se inyecta automáticamente en los prompts maestros y en el linter de captions.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="POST" action="${action}">
        <label>Nombre del perfil *</label>
        <input type="text" name="name" value="${escapeHtml(profile?.name ?? '')}" required>

        <label>Descripción</label>
        <textarea name="description" rows="2" placeholder="Para qué sirve este perfil...">${escapeHtml(profile?.description ?? '')}</textarea>

        <label>Palabras de tono (una por línea)</label>
        <textarea name="tone_words" rows="4" placeholder="profesional&#10;directo&#10;cercano">${escapeHtml(toneWords)}</textarea>

        <label>Palabras o expresiones prohibidas (una por línea)</label>
        <textarea name="forbidden_words" rows="4" placeholder="jerga&#10;lunfardo&#10;metatexto">${escapeHtml(forbiddenWords)}</textarea>

        <label>Términos slop adicionales (uno por línea) ${helpLink('guides/BRAND_VOICE.md', 'Ayuda')}</label>
        <textarea name="slop_terms" rows="3" placeholder="Frases hechas de IA que querés detectar en los captions">${escapeHtml(slopTerms)}</textarea>
        <p class="hint">Se suman a la lista base del linter de captions y se inyectan en el prompt de voz de marca.</p>

        <label>Frases de ejemplo (una por línea)</label>
        <textarea name="example_phrases" rows="4" placeholder="Frases que representan la voz de marca">${escapeHtml(examplePhrases)}</textarea>

        <label>Borradores de ejemplo (mantené presionado Ctrl para seleccionar varios)</label>
        <select name="example_drafts" multiple size="8">
          ${draftOptions || '<option disabled>No hay borradores aprobados/publicados</option>'}
        </select>
        <p class="hint">Solo se listan borradores aprobados o publicados.</p>

        <div class="actions" style="margin-top:18px">
          <button type="submit">${isNew ? 'Crear perfil' : 'Guardar cambios'}</button>
          ${!isNew ? `<button type="submit" formaction="/admin/brand-voice/${profile.id}/analyze" formmethod="POST" class="secondary">${icon('sparkles', 18)} Analizar ejemplos</button>` : ''}
        </div>
      </form>
    </div>
    ${!isNew ? `
    <div class="card">
      <h2>${icon('eye', 20)} Vista previa del prompt inyectado</h2>
      <pre style="white-space:pre-wrap;background:var(--muted);padding:12px;border-radius:8px;color:var(--text)">${escapeHtml(preview)}</pre>
    </div>
    ` : ''}
    `,
    user,
  );
}

/**
 * profileListPage - Render the brand voice profile listing page.
 *
 * @param user - Current user.
 * @param profiles - List of brand voice profiles.
 * @param message - Optional flash message.
 * @param isError - Whether the flash message represents an error.
 * @returns HTML page string.
 */
function profileListPage(
  user: { username: string; role: string },
  profiles: {
    id: number;
    name: string;
    description: string | null;
    is_active: number;
    updated_at: string;
  }[],
  message?: string,
  isError = false,
): string {
  const rows = profiles.length
    ? profiles.map(p => `
      <tr>
        <td><strong>${escapeHtml(p.name)}</strong>${p.description ? `<br><span style="color:var(--muted)">${escapeHtml(p.description)}</span>` : ''}</td>
        <td>${p.is_active ? `<span style="color:var(--success)">${icon('check', 16)} Activo</span>` : `<span style="color:var(--muted)">Inactivo</span>`}</td>
        <td>${escapeHtml(p.updated_at)}</td>
        <td class="actions">
          <a href="/admin/brand-voice/${p.id}/edit"><button class="secondary">Editar</button></a>
          <form method="POST" action="/admin/brand-voice/${p.id}/toggle" style="display:inline">
            <button type="submit" class="secondary">${p.is_active ? 'Desactivar' : 'Activar'}</button>
          </form>
          <form method="POST" action="/admin/brand-voice/${p.id}/delete" style="display:inline" data-confirm="¿Eliminar este perfil?">
            <button type="submit" class="danger">Eliminar</button>
          </form>
        </td>
      </tr>
    `).join('')
    : '<tr><td colspan="4" style="color:var(--muted)">No hay perfiles de voz de marca.</td></tr>';

  return layout(
    'Voz de marca',
    `
    <section class="hero">
      <a href="/admin/settings-panel"><button type="button" class="secondary">← Volver</button></a>
      <h1>${icon('brand', 28)} Voz de marca</h1>
      <p>Crear y gestionar perfiles de tono que se inyectan en los prompts maestros para mantener la identidad de marca.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="actions" style="margin-bottom:18px">
      <a href="/admin/brand-voice/new"><button>${icon('plus', 18)} Nuevo perfil</button></a>
    </div>
    <div class="card">
      <div class="table-wrap"><table>
        <thead>
          <tr><th>Perfil</th><th>Estado</th><th>Actualizado</th><th>Acciones</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>
    `,
    user,
  );
}

/**
 * parseProfileInput - Convert a submitted form body into a BrandVoiceProfileInput.
 *
 * @param body - Raw form body.
 * @returns Normalized profile input.
 */
function parseProfileInput(body: Record<string, string | string[]>): BrandVoiceProfileInput {
  return {
    name: String(body.name || '').trim(),
    description: String(body.description || '').trim() || null,
    tone_words: parseStringArray(body.tone_words),
    forbidden_words: parseStringArray(body.forbidden_words),
    slop_terms: parseStringArray(body.slop_terms),
    example_phrases: parseStringArray(body.example_phrases),
    example_drafts: parseNumberArray(body.example_drafts),
  };
}

/**
 * registerBrandVoiceRoutes - Register the /admin/brand-voice UI and API routes.
 *
 * @param app - Parent Hono application.
 * @param requireAuth - Permission-aware middleware factory.
 * @param renderHtml - Helper that renders HTML into a Response.
 */
export function registerBrandVoiceRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  app.get('/admin/brand-voice', requireAuth(async (c: any, user: any) => {
    const profiles = listBrandVoiceProfiles(undefined, tenantScope(c));
    return renderHtml(
      c,
      profileListPage(user, profiles, c.req.query('message'), c.req.query('error') === '1'),
    );
  }, 'content.brandvoice.manage'));

  app.get('/admin/brand-voice/new', requireAuth(async (c: any, user: any) => {
    const drafts = listApprovedExampleDrafts(200);
    return renderHtml(c, profileForm(user, drafts));
  }, 'content.brandvoice.manage'));

  app.post('/admin/brand-voice', requireAuth(async (c: any, user: any) => {
    const body = (await c.req.parseBody()) as Record<string, string | string[]>;
    const input = parseProfileInput(body);
    if (!input.name) {
      return renderHtml(c, profileForm(user, listApprovedExampleDrafts(200), undefined, 'El nombre es obligatorio.', true), 400);
    }
    const profile = createBrandVoiceProfile({ ...input, tenant_id: tenantIdForInsert(getTenantContext(c)) });
    audit(c, 'create', 'brand_voice_profile', profile.id);
    return redirectWithMessage(c, `Perfil "${profile.name}" creado.`);
  }, 'content.brandvoice.manage'));

  app.get('/admin/brand-voice/:id/edit', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const profile = getBrandVoiceProfile(id, tenantScope(c));
    if (!profile) return c.redirect('/admin/brand-voice?message=Perfil+no+encontrado&error=1');
    const drafts = listApprovedExampleDrafts(200);
    return renderHtml(c, profileForm(user, drafts, profile));
  }, 'content.brandvoice.manage'));

  app.post('/admin/brand-voice/:id', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const scope = tenantScope(c);
    const existing = getBrandVoiceProfile(id, scope);
    if (!existing) return c.redirect('/admin/brand-voice?message=Perfil+no+encontrado&error=1');
    const body = (await c.req.parseBody()) as Record<string, string | string[]>;
    const input = parseProfileInput(body);
    if (!input.name) {
      const drafts = listApprovedExampleDrafts(200);
      return renderHtml(c, profileForm(user, drafts, existing, 'El nombre es obligatorio.', true), 400);
    }
    const profile = updateBrandVoiceProfile(id, input, scope);
    audit(c, 'update', 'brand_voice_profile', id);
    return redirectWithMessage(c, `Perfil "${profile!.name}" actualizado.`);
  }, 'content.brandvoice.manage'));

  app.post('/admin/brand-voice/:id/toggle', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const profile = getBrandVoiceProfile(id, tenantScope(c));
    if (!profile) return redirectWithMessage(c, 'Perfil no encontrado.', true);
    if (profile.is_active) {
      deactivateBrandVoiceProfile(id);
      audit(c, 'deactivate', 'brand_voice_profile', id);
      return redirectWithMessage(c, `Perfil "${profile.name}" desactivado.`);
    }
    setActiveBrandVoiceProfile(id);
    audit(c, 'activate', 'brand_voice_profile', id);
    return redirectWithMessage(c, `Perfil "${profile.name}" activado.`);
  }, 'content.brandvoice.manage'));

  app.post('/admin/brand-voice/:id/delete', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const scope = tenantScope(c);
    const profile = getBrandVoiceProfile(id, scope);
    if (!profile) return redirectWithMessage(c, 'Perfil no encontrado.', true);
    deleteBrandVoiceProfile(id, scope);
    audit(c, 'delete', 'brand_voice_profile', id);
    return redirectWithMessage(c, `Perfil "${profile.name}" eliminado.`);
  }, 'content.brandvoice.manage'));

  app.post('/admin/brand-voice/:id/analyze', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const profile = getBrandVoiceProfile(id, tenantScope(c));
    if (!profile) return redirectWithMessage(c, 'Perfil no encontrado.', true);

    const draftIds = parseNumberArray(parseJsonArray(profile.example_drafts));
    if (!draftIds.length) return redirectWithMessage(c, 'El perfil no tiene borradores de ejemplo.', true);

    const result = await analyzeDraftsForVoice(id, draftIds);
    audit(c, 'analyze', 'brand_voice_profile', id, result.success ? 'OK' : result.error);

    if (result.success) {
      // Optionally store each example draft content in vector memory for future RAG retrieval.
      for (const draftId of draftIds) {
        // Best-effort; do not block on errors.
        try {
          // Content is already loaded inside analyzeDraftsForVoice; re-fetching is cheap enough.
          const { getDraftById } = await import('./db');
          const draft = getDraftById(draftId, tenantScope(c));
          if (draft?.content) {
            await storeBrandVoiceExample(draftId, draft.content, { profile_id: id });
          }
        } catch {
          // ignore
        }
      }
      return redirectWithMessage(c, 'Análisis completado. Revisá las reglas generadas.');
    }
    return redirectWithMessage(c, `Error al analizar: ${result.error}`, true);
  }, 'content.brandvoice.manage'));

  app.get('/admin/api/brand-voice/:id/preview', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const profile = getBrandVoiceProfile(id, tenantScope(c));
    if (!profile) return c.json({ error: 'Perfil no encontrado.' }, 404);
    return c.json({ prompt: buildBrandVoicePrompt(profile) });
  }, 'content.brandvoice.manage'));
}

/**
 * parseJsonArray - Safely parse a JSON-encoded array of strings.
 *
 * Returns an empty array when the input is missing or malformed, which is the
 * expected fallback for legacy string columns stored as JSON.
 *
 * @param value - JSON array string.
 * @returns Array of strings.
 */
function parseJsonArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
