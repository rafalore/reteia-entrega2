/**
 * twitch-views.ts - Twitch connector HTML views
 *
 * Provides Spanish-language page renderers for the Twitch account list,
 * OAuth connection flow, account detail, and stream status card. Views are
 * kept in a dedicated file so the Lead can wire them without touching the
 * shared views.ts hot file.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { layout, escapeHtml, backButton, wizardButton } from './views';

/**
 * Render the Twitch account list page.
 * @param user - Authenticated user context.
 * @param accounts - List of TwitchAccount rows.
 * @param message - Optional flash message.
 * @param isError - Whether the message is an error.
 */
export function twitchAccountsPage(
  user: { username: string; role: string },
  accounts: any[],
  message?: string,
  isError = false
): string {
  const rows = accounts.map(a => `
    <tr>
      <td>${escapeHtml(a.name)}</td>
      <td>${escapeHtml(a.login || '-')}</td>
      <td><code>${escapeHtml(a.broadcaster_id || '-')}</code></td>
      <td><span class="badge ${a.status}">${a.status}</span></td>
      <td class="actions">
        <a href="/admin/twitch/${a.id}"><button class="secondary">Ver</button></a>
        <form method="POST" action="/admin/twitch/${a.id}/test" style="display:inline"><button type="submit" class="secondary">Test</button></form>
        <form method="POST" action="/admin/twitch/${a.id}/delete" style="display:inline" data-confirm="¿Eliminar cuenta de Twitch?"><button type="submit" class="danger">Eliminar</button></form>
      </td>
    </tr>
  `).join('');

  return layout('Cuentas Twitch', `
    <section class="hero">${backButton('/admin/community', 'Volver a Community')}<h1>Cuentas Twitch</h1><p>Conectá canales de Twitch para publicar en chat, crear clips y leer estado del stream.</p></section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card"><h2>Conectar cuenta</h2>
      <div class="actions" style="margin-bottom:12px;">${wizardButton('twitch')}</div>
      <form method="GET" action="/admin/twitch/auth-url" class="form-row" style="gap:12px;align-items:flex-end;">
        <div class="form-group" style="flex:1;">
          <label>Nombre descriptivo</label>
          <input type="text" name="name" placeholder="Canal principal" required>
        </div>
        <button type="submit">Conectar Twitch</button>
      </form>
      <p style="color:var(--muted);margin-top:14px;font-size:0.9rem;">Se abre el flujo OAuth de Twitch. Requiere <code>TWITCH_CLIENT_ID</code> y <code>TWITCH_CLIENT_SECRET</code> configurados.</p>
    </div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th>Nombre</th><th>Login</th><th>Broadcaster ID</th><th>Estado</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="5">No hay cuentas conectadas.</td></tr>'}</tbody></table></div></div>
  `, user);
}

/**
 * Render the Twitch OAuth redirect page.
 * @param user - Authenticated user context.
 * @param authUrl - Twitch authorization URL.
 * @param name - Account name entered by the user.
 */
export function twitchAuthPage(
  user: { username: string; role: string },
  authUrl: string,
  name: string
): string {
  return layout('Autorizar Twitch', `
    <section class="hero">${backButton('/admin/twitch', 'Volver a cuentas Twitch')}<h1>Autorizar Twitch</h1><p>Continuá el flujo OAuth para conectar <strong>${escapeHtml(name)}</strong>.</p></section>
    <div class="card">
      <p>Hacé clic en el botón para ir a Twitch, iniciar sesión y autorizar la app.</p>
      <div class="actions">
        <a href="${escapeHtml(authUrl)}"><button>Ir a Twitch OAuth</button></a>
      </div>
      <p style="color:var(--muted);font-size:0.85rem;margin-top:14px;">Al finalizar, Twitch redirigirá de vuelta al panel para guardar los tokens.</p>
    </div>
  `, user);
}

/**
 * Render the Twitch account detail page.
 * @param user - Authenticated user context.
 * @param account - TwitchAccount row.
 * @param message - Optional flash message.
 * @param isError - Whether the message is an error.
 */
export function twitchAccountDetailPage(
  user: { username: string; role: string },
  account: any,
  message?: string,
  isError = false
): string {
  const mask = (s: string) => s ? s.slice(0, 6) + '…' + s.slice(-4) : '-';
  return layout('Detalle Twitch', `
    <section class="hero">${backButton('/admin/twitch', 'Volver a cuentas Twitch')}<h1>${escapeHtml(account.name)}</h1><p>Cuenta de Twitch ${account.login ? `@${escapeHtml(account.login)}` : ''}</p></section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card"><div class="actions" style="margin-bottom:18px;">
      <a href="/admin/twitch/${account.id}/vods"><button class="secondary">Clips VOD</button></a>
      <a href="/admin/twitch/${account.id}/stream"><button class="secondary">Ver stream</button></a>
      <form method="POST" action="/admin/twitch/${account.id}/test" style="display:inline"><button type="submit" class="secondary">Test conexión</button></form>
      <form method="POST" action="/admin/twitch/${account.id}/delete" style="display:inline" data-confirm="¿Eliminar cuenta de Twitch?"><button type="submit" class="danger">Eliminar</button></form>
    </div><dl class="detail-list">
      <div><dt>ID interno</dt><dd>${account.id}</dd></div>
      <div><dt>Nombre</dt><dd>${escapeHtml(account.name)}</dd></div>
      <div><dt>Login</dt><dd>${escapeHtml(account.login || '-')}</dd></div>
      <div><dt>Broadcaster ID</dt><dd><code>${escapeHtml(account.broadcaster_id || '-')}</code></dd></div>
      <div><dt>Estado</dt><dd><span class="badge ${account.status}">${account.status}</span></dd></div>
      <div><dt>Scopes</dt><dd>${escapeHtml(account.scopes || '-')}</dd></div>
      <div><dt>Client ID</dt><dd>${mask(account.client_id)}</dd></div>
      <div><dt>Access token</dt><dd>${mask(account.access_token)}</dd></div>
      <div><dt>Refresh token</dt><dd>${account.refresh_token ? 'Configurado' : 'No disponible'}</dd></div>
      <div><dt>Creada</dt><dd>${account.created_at ? escapeHtml(new Date(account.created_at).toLocaleString('es-AR')) : '-'}</dd></div>
      <div><dt>Actualizada</dt><dd>${account.updated_at ? escapeHtml(new Date(account.updated_at).toLocaleString('es-AR')) : '-'}</dd></div>
    </dl></div>
  `, user);
}

/**
 * Render a stream status card for a Twitch broadcaster.
 * @param user - Authenticated user context.
 * @param account - TwitchAccount row.
 * @param stream - Stream status result.
 * @param channel - Channel info result.
 */
export function twitchStreamStatusPage(
  user: { username: string; role: string },
  account: any,
  stream: { success: boolean; data?: any; error?: string },
  channel: { success: boolean; data?: any; error?: string }
): string {
  const isLive = stream.success && stream.data;
  const streamCard = isLive
    ? `
      <div class="card" style="border-left:4px solid var(--success);">
        <h2>🔴 En vivo</h2>
        <dl class="detail-list">
          <div><dt>Título</dt><dd>${escapeHtml(stream.data.title || '-')}</dd></div>
          <div><dt>Juego</dt><dd>${escapeHtml(stream.data.game_name || '-')}</dd></div>
          <div><dt>Espectadores</dt><dd>${Number(stream.data.viewer_count || 0).toLocaleString('es-AR')}</dd></div>
          <div><dt>Inicio</dt><dd>${stream.data.started_at ? escapeHtml(new Date(stream.data.started_at).toLocaleString('es-AR')) : '-'}</dd></div>
          <div><dt>Idioma</dt><dd>${escapeHtml(stream.data.language || '-')}</dd></div>
        </dl>
      </div>
    `
    : `
      <div class="card" style="border-left:4px solid var(--muted);">
        <h2>⚪ Offline</h2>
        <p>El canal no está transmitiendo en este momento.</p>
      </div>
    `;

  const channelCard = channel.success
    ? `
      <div class="card">
        <h2>Información del canal</h2>
        <dl class="detail-list">
          <div><dt>Broadcaster</dt><dd>${escapeHtml(channel.data.broadcaster_name || '-')} <code>${escapeHtml(channel.data.broadcaster_id || '-')}</code></dd></div>
          <div><dt>Título</dt><dd>${escapeHtml(channel.data.title || '-')}</dd></div>
          <div><dt>Juego</dt><dd>${escapeHtml(channel.data.game_name || '-')}</dd></div>
          <div><dt>Idioma</dt><dd>${escapeHtml(channel.data.language || '-')}</dd></div>
        </dl>
      </div>
    `
    : `
      <div class="card"><div class="alert error">No se pudo leer el canal: ${escapeHtml(channel.error || 'error desconocido')}</div></div>
    `;

  return layout('Estado del stream', `
    <section class="hero">${backButton(`/admin/twitch/${account.id}`, 'Volver al detalle')}<h1>${escapeHtml(account.name)}</h1><p>Estado del stream de Twitch</p></section>
    ${stream.success ? '' : `<div class="alert error">No se pudo leer el stream: ${escapeHtml(stream.error || 'error desconocido')}</div>`}
    ${streamCard}
    ${channelCard}
    <div class="card">
      <form method="POST" action="/admin/api/twitch/${account.id}/publish" style="display:inline">
        <label>Mensaje de prueba</label>
        <input type="text" name="message" value="Hola desde Reteia Panel" maxlength="500" required>
        <button type="submit">Enviar mensaje de chat</button>
      </form>
    </div>
  `, user);
}

/**
 * Render the VOD clip factory page (CW-116).
 * @param user - Authenticated user context.
 * @param account - TwitchAccount row.
 * @param vods - VODs with their clip proposals.
 * @param pending - Pending clip review items awaiting approval.
 * @param message - Optional flash message.
 * @param isError - Whether the message is an error.
 */
export function twitchVodsPage(
  user: { username: string; role: string },
  account: any,
  vods: { vod: any; proposals: any[] }[],
  pending: any[],
  message?: string,
  isError = false
): string {
  const fmt = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}m${String(s).padStart(2, '0')}s` : `${s}s`;
  };
  const vodCards = vods.map(({ vod, proposals }) => `
    <div class="card">
      <h2>${escapeHtml(vod.title || vod.id)}</h2>
      <p style="color:var(--muted);font-size:0.9rem;">
        Duración ${fmt(vod.durationSec || 0)}${vod.view_count != null ? ` · ${Number(vod.view_count).toLocaleString('es-AR')} vistas` : ''}
        ${vod.url ? ` · <a href="${escapeHtml(vod.url)}" target="_blank" rel="noopener">Abrir VOD</a>` : ''}
      </p>
      ${proposals.length === 0
        ? '<p style="color:var(--muted);">Sin propuestas (VOD muy corto).</p>'
        : `<div class="table-wrap"><table><thead><tr><th>Propuesta</th><th>Inicio</th><th>Fin</th><th></th></tr></thead><tbody>${proposals.map((p, i) => `
          <tr>
            <td>${escapeHtml(p.title)}</td>
            <td>${fmt(p.startSec)}</td>
            <td>${fmt(p.endSec)}</td>
            <td class="actions">
              <form method="POST" action="/admin/api/twitch/${account.id}/clips/request" style="display:inline">
                <input type="hidden" name="vod_id" value="${escapeHtml(vod.id)}">
                <input type="hidden" name="vod_title" value="${escapeHtml(vod.title || '')}">
                <input type="hidden" name="vod_url" value="${escapeHtml(vod.url || '')}">
                <input type="hidden" name="vod_duration" value="${vod.durationSec || 0}">
                <input type="hidden" name="index" value="${i}">
                <button type="submit" class="secondary">Enviar a aprobación</button>
              </form>
            </td>
          </tr>`).join('')}</tbody></table></div>`}
    </div>
  `).join('');
  const pendingRows = pending.map(item => `
    <tr>
      <td>${escapeHtml(item.content || `Solicitud #${item.id}`)}</td>
      <td><span class="badge ${item.status}">${item.status}</span></td>
      <td class="actions">
        ${item.status === 'pending' ? `
        <form method="POST" action="/admin/api/twitch/${account.id}/clips/approve" style="display:inline">
          <input type="hidden" name="review_item_id" value="${item.id}">
          <button type="submit">Aprobar y crear clip</button>
        </form>` : '<span style="color:var(--muted);">Procesada</span>'}
      </td>
    </tr>
  `).join('');
  return layout('Clip factory Twitch', `
    <section class="hero">${backButton(`/admin/twitch/${account.id}`, 'Volver al detalle')}<h1>Clip factory — ${escapeHtml(account.name)}</h1><p>Propuestas de clips desde los VODs del canal. El clip solo se crea cuando una persona aprueba la solicitud (CW-116).</p></section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card"><h2>Solicitudes pendientes</h2>
      <div class="table-wrap"><table><thead><tr><th>Solicitud</th><th>Estado</th><th></th></tr></thead><tbody>${pendingRows || '<tr><td colspan="3">No hay solicitudes de clip.</td></tr>'}</tbody></table></div>
    </div>
    ${vodCards || '<div class="card"><p style="color:var(--muted);">No se encontraron VODs archivados para este canal.</p></div>'}
  `, user);
}
