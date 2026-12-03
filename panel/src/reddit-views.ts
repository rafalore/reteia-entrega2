/**
 * reddit-views.ts - Server-rendered Spanish UI for the Reddit connector.
 *
 * Provides list, connect, detail and test pages for Reddit accounts. All
 * user-facing copy is in Spanish; the module only builds HTML strings.
 *
 * Related files:
 *   - panel/src/views.ts        layout / escapeHtml helpers.
 *   - panel/src/icons.ts        icon helper.
 *   - panel/src/reddit-routes.ts route handlers that call these views.
 */

import type { RedditAccount } from './db';
import { layout, escapeHtml } from './views';
import { icon } from './icons';
import { config } from './config';

/**
 * Inline Reddit "Snoo" icon used in page headings.
 */
const REDDIT_ICON = `<svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24" class="icon"><path d="M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zm5.01 4.744c.688 0 1.25.561 1.25 1.249a1.25 1.25 0 0 1-2.498.056l-2.597-.547-.8 3.747c1.824.07 3.48.632 4.674 1.488.308-.309.73-.491 1.207-.491.968 0 1.754.786 1.754 1.754 0 .716-.435 1.333-1.01 1.614a3.111 3.111 0 0 1 .042.52c0 2.694-3.13 4.87-7.004 4.87-3.874 0-7.004-2.176-7.004-4.87 0-.183.015-.366.043-.534A1.748 1.748 0 0 1 4.028 12c0-.967.786-1.753 1.753-1.753.474 0 .896.181 1.205.49 1.207-.883 2.878-1.43 4.744-1.487l.885-4.182a.342.342 0 0 1 .14-.197.35.35 0 0 1 .238-.042l2.906.617a1.214 1.214 0 0 1 1.108-.701zM9.25 12C8.561 12 8 12.562 8 13.25c0 .687.561 1.248 1.25 1.248.687 0 1.248-.561 1.248-1.249 0-.688-.561-1.249-1.249-1.249zm5.5 0c-.687 0-1.248.561-1.248 1.25 0 .687.561 1.248 1.249 1.248.688 0 1.249-.561 1.249-1.249 0-.687-.562-1.249-1.25-1.249zm-5.466 3.99a.327.327 0 0 0-.231.094.332.332 0 0 0 0 .468c.842.842 2.484.913 2.961.913.477 0 2.105-.056 2.961-.913a.331.331 0 0 0-.469-.468c-.547.548-1.871.667-2.492.667-.62 0-1.945-.119-2.492-.667a.326.326 0 0 0-.238-.094z"/></svg>`;

/**
 * Context object used by the Reddit account list page.
 */
export interface RedditListContext {
  accounts: RedditAccount[];
  message?: string;
  isError?: boolean;
}

/**
 * Context object used by the Reddit account detail page.
 */
export interface RedditDetailContext {
  account: RedditAccount;
  message?: string;
  isError?: boolean;
}

/**
 * Context object used by the Reddit test result page.
 */
export interface RedditTestContext {
  account: RedditAccount;
  result: { success: boolean; message: string; error?: string };
}

/**
 * Render the Reddit accounts list page.
 */
export function renderRedditAccountsPage(
  user: { username: string; role: string },
  ctx: RedditListContext,
): string {
  const rows = ctx.accounts
    .map((a) => {
      const statusClass = a.status === 'active' ? 'success' : a.status === 'expired' ? 'error' : 'muted';
      return `
        <tr>
          <td><strong>${escapeHtml(a.name)}</strong></td>
          <td>${escapeHtml(a.username || '-')}</td>
          <td><span class="badge ${statusClass}">${escapeHtml(a.status)}</span></td>
          <td>${escapeHtml(a.scopes || '-')}</td>
          <td class="actions">
            <a href="/admin/reddit/${a.id}" class="button secondary small">${icon('eye', 14)} Ver</a>
            <form method="POST" action="/admin/reddit/${a.id}/test" class="inline-form">
              <button type="submit" class="secondary small">${icon('refresh', 14)} Test</button>
            </form>
            <form method="POST" action="/admin/reddit/${a.id}/delete" class="inline-form" data-confirm="¿Eliminar esta cuenta de Reddit?">
              <button type="submit" class="danger small">${icon('delete', 14)} Eliminar</button>
            </form>
          </td>
        </tr>
      `;
    })
    .join('');

  const table = ctx.accounts.length
    ? `
      <table class="data-table">
        <thead>
          <tr><th>Nombre</th><th>Usuario</th><th>Estado</th><th>Scopes</th><th>Acciones</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `
    : `<p class="empty-state">No hay cuentas de Reddit conectadas todavía.</p>`;

  const content = `
    <section class="hero">
      ${REDDIT_ICON}
      <h1>Cuentas de Reddit</h1>
      <p>Conectá una cuenta de Reddit mediante OAuth para publicar posts y leer el inbox.</p>
      <a href="/admin/reddit/connect" class="button">${icon('plus', 16)} Conectar Reddit</a>
    </section>
    ${flashMessage(ctx.message, ctx.isError)}
    ${table}
  `;

  return layout('Cuentas de Reddit', content, user);
}

/**
 * Render the Reddit OAuth start/connect page.
 */
export function renderRedditConnectPage(
  user: { username: string; role: string },
  message?: string,
  isError = false,
): string {
  const hasClientId = Boolean(config.reddit.clientId);
  const content = `
    <section class="hero">
      ${REDDIT_ICON}
      <h1>Conectar Reddit</h1>
      <p>Reddit usa el flujo OAuth para apps instaladas: solo necesitás el Client ID y esta Redirect URI.</p>
    </section>
    ${flashMessage(message, isError)}
    <div class="info-box info-box-info">
      <strong>${icon('info', 14)} Pasos previos</strong>
      <ol>
        <li>Creá una app en <a href="https://www.reddit.com/prefs/apps" target="_blank" rel="noopener noreferrer">Reddit → Apps</a> como <em>installed app</em>.</li>
        <li>Copiá la Redirect URI de abajo exactamente en el campo correspondiente.</li>
        <li>Pegá el Client ID en la variable de entorno <code>REDDIT_CLIENT_ID</code> y reiniciá el panel.</li>
      </ol>
    </div>
    <div class="form-card">
      <div class="form-group">
        <label>Redirect URI autorizada</label>
        <code class="code-block" style="user-select:all">${escapeHtml(config.reddit.redirectUri)}</code>
      </div>
      <div class="form-group">
        <label>Client ID configurado</label>
        <input type="text" value="${escapeHtml(config.reddit.clientId || 'No configurado')}" readonly>
        <p class="field-help">Se carga desde la variable de entorno REDDIT_CLIENT_ID.</p>
      </div>
      <div class="form-actions">
        <a href="/admin/reddit" class="button secondary">Cancelar</a>
        <form method="POST" action="/admin/reddit/auth-url" class="inline-form">
          <button type="submit" class="button" ${hasClientId ? '' : 'disabled'}>${icon('check', 16)} Iniciar OAuth</button>
        </form>
      </div>
      ${!hasClientId ? `<p class="field-help" style="color:var(--color-error)">Falta configurar REDDIT_CLIENT_ID para iniciar el flujo.</p>` : ''}
    </div>
  `;

  return layout('Conectar Reddit', content, user);
}

/**
 * Render the Reddit account detail page.
 */
export function renderRedditAccountDetailPage(
  user: { username: string; role: string },
  ctx: RedditDetailContext,
): string {
  const a = ctx.account;
  const mask = (s: string | null) => (s ? `${s.slice(0, 6)}…${s.slice(-4)}` : '-');

  const content = `
    <section class="hero">
      ${REDDIT_ICON}
      <h1>${escapeHtml(a.name)}</h1>
      <p>Cuenta de Reddit /u/${escapeHtml(a.username || 'desconocido')}</p>
    </section>
    ${flashMessage(ctx.message, ctx.isError)}
    <div class="card">
      <div class="actions" style="margin-bottom:18px">
        <form method="POST" action="/admin/reddit/${a.id}/test" class="inline-form">
          <button type="submit" class="secondary">${icon('refresh', 16)} Test conexión</button>
        </form>
        <form method="POST" action="/admin/reddit/${a.id}/delete" class="inline-form" data-confirm="¿Eliminar esta cuenta de Reddit?">
          <button type="submit" class="danger">${icon('delete', 16)} Eliminar</button>
        </form>
      </div>
      <dl class="detail-list">
        <div><dt>ID interno</dt><dd>${a.id}</dd></div>
        <div><dt>Usuario</dt><dd>/u/${escapeHtml(a.username || '-')}</dd></div>
        <div><dt>Client ID</dt><dd><code>${escapeHtml(a.client_id)}</code></dd></div>
        <div><dt>Access token</dt><dd><code>${mask(a.access_token)}</code></dd></div>
        <div><dt>Refresh token</dt><dd><code>${mask(a.refresh_token)}</code></dd></div>
        <div><dt>Expiración</dt><dd>${a.expires_at ? escapeHtml(new Date(a.expires_at).toLocaleString('es-AR')) : '-'}</dd></div>
        <div><dt>Scopes</dt><dd>${escapeHtml(a.scopes || '-')}</dd></div>
        <div><dt>Estado</dt><dd><span class="badge ${a.status === 'active' ? 'success' : a.status === 'expired' ? 'error' : 'muted'}">${escapeHtml(a.status)}</span></dd></div>
        <div><dt>Perfil</dt><dd>${a.profile_url ? `<a href="${escapeHtml(a.profile_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(a.profile_url)}</a>` : '-'}</dd></div>
      </dl>
    </div>
    <div class="form-actions">
      <a href="/admin/reddit" class="button secondary">Volver al listado</a>
    </div>
  `;

  return layout('Detalle Reddit', content, user);
}

/**
 * Render the Reddit connection test result page.
 */
export function renderRedditTestPage(
  user: { username: string; role: string },
  ctx: RedditTestContext,
): string {
  const type = ctx.result.success ? 'success' : 'error';
  const content = `
    <section class="hero">
      ${REDDIT_ICON}
      <h1>Test de conexión</h1>
      <p>Resultado para <strong>${escapeHtml(ctx.account.name)}</strong></p>
    </section>
    <div class="info-box info-box-${type}">
      <strong>${ctx.result.success ? '✅ Test exitoso' : '❌ Error'}</strong>
      <p>${escapeHtml(ctx.result.message)}</p>
      ${ctx.result.error ? `<pre class="code-block">${escapeHtml(ctx.result.error)}</pre>` : ''}
    </div>
    <div class="form-actions">
      <a href="/admin/reddit" class="button secondary">Volver al listado</a>
      <a href="/admin/reddit/${ctx.account.id}" class="button">Ver cuenta</a>
    </div>
  `;

  return layout('Test Reddit', content, user);
}

/**
 * Helper that renders a flash message banner.
 */
function flashMessage(message?: string, isError?: boolean): string {
  if (!message) return '';
  const type = isError ? 'error' : 'success';
  return `<div class="flash flash-${type}">${escapeHtml(message)}</div>`;
}
