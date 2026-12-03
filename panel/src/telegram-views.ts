/**
 * telegram-views.ts - Server-side HTML views for Telegram account management.
 *
 * Renders the list, form, and detail pages for Telegram bot accounts following
 * the same layout conventions as Bluesky/Mastodon views in src/views.ts.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { layout, escapeHtml, backButton, wizardButton } from './views';
import type { TelegramAccount } from './db';

/**
 * Mask a secret for display, showing only the first and last few characters.
 */
function maskSecret(s: string | null | undefined): string {
  if (!s) return '-';
  if (s.length <= 12) return '•'.repeat(s.length);
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

/**
 * Render the Telegram accounts list page.
 */
export function telegramAccountsPage(
  user: { username: string; role: string },
  accounts: TelegramAccount[],
  message?: string,
  isError = false
): string {
  const rows = accounts.map(a => `
    <tr>
      <td>${escapeHtml(a.name)}</td>
      <td>${a.username ? `@${escapeHtml(a.username)}` : '-'}</td>
      <td><code>${escapeHtml(a.chat_id)}</code></td>
      <td><span class="badge ${a.status === 'active' ? 'success' : a.status === 'expired' ? 'danger' : 'warning'}">${escapeHtml(a.status)}</span></td>
      <td class="actions">
        <a href="/admin/telegram/${a.id}"><button class="secondary">Ver</button></a>
        <form method="POST" action="/admin/telegram/${a.id}/test" style="display:inline"><button type="submit" class="secondary">Test</button></form>
        <form method="POST" action="/admin/telegram/${a.id}/delete" style="display:inline" data-confirm="¿Eliminar cuenta de Telegram?"><button type="submit" class="danger">Eliminar</button></form>
      </td>
    </tr>
  `).join('');

  return layout('Cuentas Telegram', `
    <section class="hero">${backButton('/admin/community', 'Volver a Community')}<h1>Cuentas Telegram</h1><p>Conectá bots de Telegram para publicar mensajes y fotos en canales o grupos.</p></section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card"><h2>Conectar bot</h2><div class="actions">${wizardButton('telegram')}<a href="/admin/telegram/new"><button>Agregar cuenta Telegram</button></a></div></div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th>Nombre</th><th>Bot / Canal</th><th>Chat ID</th><th>Estado</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="5">No hay cuentas de Telegram conectadas.</td></tr>'}</tbody></table></div></div>
  `, user);
}

/**
 * Render the Telegram account creation/editing form.
 */
export function telegramAccountFormPage(
  user: { username: string; role: string },
  editing?: TelegramAccount,
  message?: string,
  isError = false
): string {
  const statusOptions: [string, string][] = [
    ['active', 'Activa'],
    ['inactive', 'Inactiva'],
    ['expired', 'Expirada'],
  ];
  const statusSelect = statusOptions
    .map(([value, label]) => `<option value="${value}" ${editing?.status === value ? 'selected' : ''}>${label}</option>`)
    .join('');

  return layout(editing ? 'Editar cuenta Telegram' : 'Nueva cuenta Telegram', `
    <section class="hero">
      ${backButton('/admin/telegram', 'Volver a cuentas Telegram')}
      <h1>${editing ? 'Editar' : 'Nueva'} cuenta Telegram</h1>
      <p>El bot token se cifra antes de guardarse. <a href="https://core.telegram.org/bots/tutorial" target="_blank" rel="noopener noreferrer">¿Cómo crear un bot con @BotFather?</a></p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="POST" action="${editing ? `/admin/telegram/${editing.id}` : '/admin/telegram'}">
        <label for="tg-name">Nombre identificatorio</label>
        <input type="text" id="tg-name" name="name" value="${escapeHtml(editing?.name || '')}" placeholder="Ej: Canal de novedades" required>

        <label for="tg-bot-token">Bot token</label>
        <input type="password" id="tg-bot-token" name="bot_token" value="${escapeHtml(editing?.bot_token || '')}" placeholder="${editing ? 'Dejar en blanco para no cambiar' : '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11'}" ${editing ? '' : 'required'}>

        <label for="tg-chat-id">Chat ID</label>
        <input type="text" id="tg-chat-id" name="chat_id" value="${escapeHtml(editing?.chat_id || '')}" placeholder="Ej: -1001234567890 o @canalusuario" required>
        <p class="field-help">Usá el ID numérico del canal/grupo o el username precedido por @. El bot debe ser administrador del canal.</p>

        <label for="tg-username">Username del canal (opcional)</label>
        <input type="text" id="tg-username" name="username" value="${escapeHtml(editing?.username || '')}" placeholder="@canalusuario">
        <p class="field-help">Permite generar el enlace público a la publicación (t.me/canal/mensaje).</p>

        <label for="tg-status">Estado</label>
        <select id="tg-status" name="status">${statusSelect}</select>

        <div class="actions">
          <button type="submit">${editing ? 'Guardar cambios' : 'Crear cuenta'}</button>
          <a href="/admin/telegram"><button type="button" class="secondary">Cancelar</button></a>
        </div>
      </form>
    </div>
  `, user);
}

/**
 * Render the Telegram account detail page.
 */
export function telegramAccountDetailPage(
  user: { username: string; role: string },
  account: TelegramAccount,
  message?: string,
  isError = false
): string {
  return layout('Detalle Telegram', `
    <section class="hero">${backButton('/admin/telegram', 'Volver a cuentas Telegram')}<h1>${escapeHtml(account.name)}</h1><p>Cuenta de Telegram bot</p></section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card"><div class="actions" style="margin-bottom:18px;">
      <a href="/admin/telegram/${account.id}/edit"><button class="secondary">Editar</button></a>
      <form method="POST" action="/admin/telegram/${account.id}/test" style="display:inline"><button type="submit" class="secondary">Test conexión</button></form>
      <form method="POST" action="/admin/telegram/${account.id}/delete" style="display:inline" data-confirm="¿Eliminar cuenta de Telegram?"><button type="submit" class="danger">Eliminar</button></form>
    </div><dl class="detail-list">
      <div><dt>ID interno</dt><dd>${account.id}</dd></div>
      <div><dt>Nombre</dt><dd>${escapeHtml(account.name)}</dd></div>
      <div><dt>Chat ID</dt><dd><code>${escapeHtml(account.chat_id)}</code></dd></div>
      <div><dt>Username</dt><dd>${account.username ? `<a href="https://t.me/${escapeHtml(account.username.replace(/^@/, ''))}" target="_blank" rel="noopener noreferrer">@${escapeHtml(account.username)}</a>` : '-'}</dd></div>
      <div><dt>Estado</dt><dd><span class="badge ${account.status === 'active' ? 'success' : account.status === 'expired' ? 'danger' : 'warning'}">${escapeHtml(account.status)}</span></dd></div>
      <div><dt>Bot token</dt><dd><code>${maskSecret(account.bot_token)}</code></dd></div>
      <div><dt>Creada</dt><dd>${account.created_at ? escapeHtml(new Date(account.created_at).toLocaleString('es-AR')) : '-'}</dd></div>
      <div><dt>Actualizada</dt><dd>${account.updated_at ? escapeHtml(new Date(account.updated_at).toLocaleString('es-AR')) : '-'}</dd></div>
    </dl></div>
  `, user);
}
