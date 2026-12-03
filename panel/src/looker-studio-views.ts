/**
 * looker-studio-views.ts - Admin UI for Looker Studio integration
 *
 * Spanish-language server-rendered pages for listing, creating, editing and
 * testing Looker Studio connections. Keeps all user-facing text in Spanish
 * and relies on the shared layout and icon helpers.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { LookerStudioConnection } from './looker-studio';
import { layout, escapeHtml } from './views';
import { icon, statusIcon } from './icons';
import { LOOKER_STUDIO_SCOPES } from './looker-studio';
import { config } from './config';

/**
 * Page context passed to the Looker Studio admin views.
 */
export interface LookerStudioPageContext {
  connections: LookerStudioConnection[];
  connection?: LookerStudioConnection;
  formData?: Partial<Record<keyof LookerStudioConnection, any>> & { client_id?: string; client_secret?: string };
  errors?: string[];
  message?: string;
  isError?: boolean;
}

/**
 * renderLookerStudioListPage - Connection list with create / edit / test actions.
 */
export function renderLookerStudioListPage(
  user: { username: string; role: string },
  ctx: LookerStudioPageContext,
): string {
  const rows = ctx.connections
    .map(c => {
      const statusClass = c.status === 'connected' ? 'success' : c.status === 'error' ? 'error' : 'muted';
      const statusIconName = c.status === 'connected' ? 'ok' : c.status === 'error' ? 'error' : 'pending';
      const enabledBadge = c.enabled
        ? '<span class="badge badge-success">Activo</span>'
        : '<span class="badge badge-muted">Pausado</span>';
      const canConnect = (c.status === 'draft' || c.status === 'error') && c.client_id_encrypted;
      const embed = c.status === 'connected' ? renderLookerStudioEmbed(c) : '';
      const errorDetail = c.status === 'error' && c.last_error
        ? `<div class="error-detail" style="margin-top:6px;font-size:0.85em;color:var(--color-error)">${icon('warning', 14)} ${escapeHtml(c.last_error)}</div>`
        : '';
      return `
        <tr>
          <td><strong>${escapeHtml(c.name)}</strong></td>
          <td>${escapeHtml(c.project_id)}</td>
          <td>${escapeHtml(c.report_id || '-')}</td>
          <td>
            <span class="status-pill ${statusClass}">${icon(statusIconName)} ${escapeHtml(c.status)}</span>
            ${errorDetail}
          </td>
          <td>${enabledBadge}</td>
          <td class="actions">
            <a href="/admin/integrations/looker-studio/${c.id}/edit" class="button secondary small">${icon('edit', 14)} Editar</a>
            ${canConnect ? `<a href="/admin/integrations/looker-studio/${c.id}/connect" class="button small">${icon('check', 14)} Conectar con Google</a>` : ''}
            <form method="POST" action="/admin/integrations/looker-studio/${c.id}/test" class="inline-form">
              <button type="submit" class="secondary small">${icon('refresh-cw', 14)} Test</button>
            </form>
            <form method="POST" action="/admin/integrations/looker-studio/${c.id}/delete" class="inline-form" data-confirm="¿Eliminar esta conexión?">
              <button type="submit" class="danger small">${icon('trash-2', 14)} Eliminar</button>
            </form>
          </td>
        </tr>
        ${embed ? `<tr><td colspan="6" class="embed-cell">${embed}</td></tr>` : ''}
      `;
    })
    .join('');

  const table = ctx.connections.length
    ? `
      <table class="data-table">
        <thead>
          <tr><th>Nombre</th><th>Project ID</th><th>Report ID</th><th>Estado</th><th>Habilitado</th><th>Acciones</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `
    : `<p class="empty-state">No hay conexiones de Looker Studio configuradas todavía.</p>`;

  const content = `
    <section class="hero">
      <h1>${icon('bar-chart-2', 24)} Looker Studio</h1>
      <p>Conectá dashboards de Google Looker Studio para enriquecer los reportes de analytics.</p>
      <a href="/admin/integrations/looker-studio/new" class="button">${icon('plus', 16)} Nueva conexión</a>
    </section>
    ${flashMessage(ctx.message, ctx.isError)}
    ${table}
  `;

  return layout('Looker Studio', content, user);
}

/**
 * renderLookerStudioFormPage - Create / edit form for a connection.
 */
export function renderLookerStudioFormPage(
  user: { username: string; role: string },
  ctx: LookerStudioPageContext,
): string {
  const isEdit = !!ctx.connection;
  const c = ctx.connection;
  const data: any = ctx.formData || c || {};
  const title = isEdit ? 'Editar conexión Looker Studio' : 'Nueva conexión Looker Studio';
  const action = isEdit
    ? `/admin/integrations/looker-studio/${c!.id}/edit`
    : '/admin/integrations/looker-studio/new';

  const scopesDefault = Array.isArray(data.scopes)
    ? data.scopes.join(' ')
    : (data.scopes as string) || LOOKER_STUDIO_SCOPES.join(' ');

  const hasClientId = !!(data.client_id || data.client_id_encrypted);
  const redirectUri = data.redirect_uri || defaultRedirectUri();

  const content = `
    <section class="hero">
      <h1>${icon('bar-chart-2', 24)} ${escapeHtml(title)}</h1>
      <p>Completá los datos del proyecto de Google Cloud y del reporte de Looker Studio.</p>
    </section>
    ${flashMessage(ctx.message, ctx.isError)}
    ${errorList(ctx.errors)}
    <form method="POST" action="${action}" class="form-card">
      <div class="form-group">
        <label for="name">Nombre identificatorio <span class="required">*</span></label>
        <input type="text" id="name" name="name" value="${escapeHtml(data.name || '')}" required>
      </div>
      <div class="form-group">
        <label for="project_id">Google Cloud Project ID <span class="required">*</span></label>
        <input type="text" id="project_id" name="project_id" value="${escapeHtml(data.project_id || '')}" placeholder="mi-proyecto-123456" required>
      </div>
      <div class="form-group">
        <label for="report_id">Looker Studio Report ID o URL</label>
        <input type="text" id="report_id" name="report_id" value="${escapeHtml(data.report_id || '')}" placeholder="https://lookerstudio.google.com/reporting/...">
      </div>
      <div class="form-group">
        <label for="data_source_id">Data Source ID (opcional)</label>
        <input type="text" id="data_source_id" name="data_source_id" value="${escapeHtml(data.data_source_id || '')}">
      </div>
      <div class="form-group">
        <label for="embed_url">URL de embed (opcional)</label>
        <input type="url" id="embed_url" name="embed_url" value="${escapeHtml(data.embed_url || '')}" placeholder="https://lookerstudio.google.com/embed/reporting/...">
      </div>
      ${redirectUriHelpBox(hasClientId, redirectUri)}
      <div class="form-group">
        <label for="client_id">OAuth Client ID</label>
        <input type="text" id="client_id" name="client_id" value="${escapeHtml(data.client_id || '')}" placeholder="123456789-...apps.googleusercontent.com">
        <p class="field-help">Se cifra antes de guardarse. Necesario para el flujo OAuth con Google.</p>
      </div>
      <div class="form-group">
        <label for="client_secret">OAuth Client Secret</label>
        <input type="password" id="client_secret" name="client_secret" value="${escapeHtml(data.client_secret || '')}" placeholder="Dejar en blanco para mantener el actual">
        <p class="field-help">Se cifra antes de guardarse.</p>
      </div>
      <div class="form-group">
        <label for="redirect_uri">Redirect URI autorizada</label>
        <input type="url" id="redirect_uri" name="redirect_uri" value="${escapeHtml(data.redirect_uri || '')}" placeholder="${escapeHtml(defaultRedirectUri())}">
      </div>
      <div class="form-group">
        <label for="scopes">Scopes OAuth</label>
        <textarea id="scopes" name="scopes" rows="2">${escapeHtml(scopesDefault)}</textarea>
      </div>
      <div class="form-group checkbox-group">
        <label class="checkbox-label">
          <input type="checkbox" name="enabled" value="1" ${data.enabled !== false && data.enabled !== 0 ? 'checked' : ''}>
          Habilitar conexión
        </label>
      </div>
      <div class="form-actions">
        <a href="/admin/integrations/looker-studio" class="button secondary">Cancelar</a>
        <button type="submit" class="button">${isEdit ? 'Guardar cambios' : 'Crear conexión'}</button>
      </div>
    </form>
  `;

  return layout(title, content, user);
}

/**
 * renderLookerStudioTestPage - Shows the result of a connection test.
 */
export function renderLookerStudioTestPage(
  user: { username: string; role: string },
  ctx: { connection: LookerStudioConnection; result: { ok: boolean; message: string; error?: string } },
): string {
  const type = ctx.result.ok ? 'success' : 'error';
  const embed = ctx.result.ok ? renderLookerStudioEmbed(ctx.connection) : '';
  const content = `
    <section class="hero">
      <h1>${icon('refresh-cw', 24)} Test de conexión</h1>
      <p>Resultado para <strong>${escapeHtml(ctx.connection.name)}</strong></p>
    </section>
    <div class="info-box info-box-${type}">
      <strong>${ctx.result.ok ? '✅ Test exitoso' : '❌ Error'}</strong>
      <p>${escapeHtml(ctx.connection.status)}: ${escapeHtml(ctx.result.message)}</p>
      ${ctx.result.error ? `<pre class="code-block">${escapeHtml(ctx.result.error)}</pre>` : ''}
    </div>
    ${embed ? `<div class="embed-preview" style="margin-top:24px">${embed}</div>` : ''}
    <div class="form-actions">
      <a href="/admin/integrations/looker-studio" class="button secondary">Volver al listado</a>
      <a href="/admin/integrations/looker-studio/${ctx.connection.id}/edit" class="button">Editar conexión</a>
    </div>
  `;
  return layout('Test Looker Studio', content, user);
}

/**
 * renderLookerStudioEmbed - Builds an iframe preview for a connected report.
 */
function renderLookerStudioEmbed(connection: LookerStudioConnection): string {
  const embedUrl = buildLookerStudioEmbedUrl(connection);
  if (!embedUrl) return '';
  return `
    <div class="looker-embed" style="margin-top:12px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <strong>${icon('eye', 14)} Vista previa del reporte</strong>
        <a href="${escapeHtml(embedUrl)}" target="_blank" rel="noopener noreferrer" class="button secondary small">${icon('eye', 14)} Abrir en Looker Studio</a>
      </div>
      <iframe
        src="${escapeHtml(embedUrl)}"
        width="100%"
        height="480"
        frameborder="0"
        allowfullscreen
        style="border:1px solid var(--color-border);border-radius:8px;background:#fff">
      </iframe>
    </div>
  `;
}

/**
 * buildLookerStudioEmbedUrl - Resolve the embed URL from connection fields.
 */
function buildLookerStudioEmbedUrl(connection: LookerStudioConnection): string | null {
  if (connection.embed_url) return connection.embed_url;
  if (!connection.report_id) return null;
  return `https://lookerstudio.google.com/embed/reporting/${connection.report_id}`;
}

/**
 * redirectUriHelpBox - Displays the exact redirect URI to register in Google Cloud.
 */
function redirectUriHelpBox(visible: boolean, redirectUri: string): string {
  if (!visible) return '';
  return `
    <div class="info-box info-box-info" style="margin-bottom:16px">
      <strong>${icon('info', 14)} Redirect URI autorizada</strong>
      <p>Copiá esta URI exacta en <em>Google Cloud Console → APIs &amp; Services → Credenciales → OAuth 2.0 Client ID</em>:</p>
      <code class="code-block" style="user-select:all">${escapeHtml(redirectUri)}</code>
    </div>
  `;
}

function defaultRedirectUri(): string {
  return `${config.panelUrl}/admin/integrations/looker-studio/callback`;
}

function flashMessage(message?: string, isError?: boolean): string {
  if (!message) return '';
  const type = isError ? 'error' : 'success';
  return `<div class="flash flash-${type}">${escapeHtml(message)}</div>`;
}

function errorList(errors?: string[]): string {
  if (!errors || errors.length === 0) return '';
  return `
    <div class="error-box">
      <strong>Corrige los siguientes errores:</strong>
      <ul>${errors.map(e => `<li>${escapeHtml(e)}</li>`).join('')}</ul>
    </div>
  `;
}
