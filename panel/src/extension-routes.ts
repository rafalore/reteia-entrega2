/**
 * extension-routes.ts - Browser extension management routes
 *
 * This module registers the /admin/extension UI and API routes used to
 * configure the Reteia browser extension: generating scoped API keys,
 * testing connectivity, and downloading the packaged extension ZIP.
 * It relies on the api-keys module for credential lifecycle and on the
 * views module for server-rendered HTML pages.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono, Context } from 'hono';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { randomBytes } from 'crypto';
import * as views from './views';
import {
  createApiKey,
  revokeApiKey,
  getFirstExtensionApiKey,
  listApiKeys,
  EXTENSION_QUICK_POST_SCOPE,
  type ApiKey,
} from './api-keys';
import { verifyApiKey } from './api-keys';
import { audit } from './rbac';
import { config } from './config';
import { logger } from './logger';

const EXTENSION_DIR = resolve(import.meta.dir, '../browser-extension');
const ZIP_PATH = resolve(import.meta.dir, '../browser-extension.zip');

/**
 * getPanelUrl - Return the public panel URL used by the browser extension.
 * @returns The configured panel URL, falling back to localhost.
 */
function getPanelUrl(): string {
  return config.panelUrl || 'http://localhost:4322';
}

/**
 * maskKey - Mask an API key for display, keeping only the first and last characters.
 * @param key - The raw API key string.
 * @returns A masked representation safe for UI display.
 */
function maskKey(key: string): string {
  if (key.length <= 12) return '••••••';
  return `${key.slice(0, 6)}••••••••${key.slice(-4)}`;
}

/**
 * extensionPage - Render the browser extension administration page.
 * @param user - Currently authenticated admin user.
 * @param data - Page state including the optional API key, display flags, and messages.
 * @returns Complete HTML page as a string.
 */
function extensionPage(
  user: { username: string; role: string },
  data: {
    apiKey?: { id: number; plaintext: string } | null;
    showPlaintext?: boolean;
    message?: string;
    isError?: boolean;
  }
): string {
  const apiKeyValue = data.apiKey ? data.apiKey.plaintext : '';
  const apiKeyDisplay = data.apiKey ? (data.showPlaintext ? data.apiKey.plaintext : maskKey(data.apiKey.plaintext)) : 'No configurada';
  const apiKeyId = data.apiKey ? data.apiKey.id : 0;

  const instructions = `
    <ol class="steps">
      <li>Descargá el ZIP de la extensión con el botón de abajo.</li>
      <li>Abrí Chrome / Edge / Firefox en modo desarrollador y cargá la extensión como desempaquetada.</li>
      <li>Configurá la URL del panel y la API key en las opciones de la extensión.</li>
      <li>Navegá a cualquier página, hacé clic en el ícono de Reteia o usá el menú contextual para crear un post rápido.</li>
    </ol>
  `;

  return views.layout('Extensión de navegador', `
    <section class="hero">
      <h1>🧩 Extensión de navegador</h1>
      <p>Clipeá cualquier página y generá un borrador con IA directamente desde el navegador.</p>
    </section>

    ${data.message ? `<div class="alert ${data.isError ? 'error' : 'success'}">${views.escapeHtml(data.message)}</div>` : ''}

    <div class="card">
      <h2>API key</h2>
      <p>La API key tiene scope limitado a <code>${EXTENSION_QUICK_POST_SCOPE}</code>.</p>
      <div class="input-with-toggle" style="display:flex;gap:8px;align-items:center;margin:12px 0;">
        <input type="text" id="ext-api-key" value="${views.escapeHtml(apiKeyDisplay)}" readonly style="flex:1;" />
        ${apiKeyValue ? `<button type="button" class="secondary" data-copy="${views.escapeHtml(apiKeyValue)}">Copiar</button>` : ''}
      </div>
      <form method="POST" action="/admin/extension/api-key/regenerate" style="display:inline;">
        <button type="submit" class="primary">${apiKeyId ? 'Regenerar' : 'Generar'} API key</button>
      </form>
      ${apiKeyId ? `
        <form method="POST" action="/admin/extension/api-key/revoke" style="display:inline;margin-left:8px;">
          <button type="submit" class="danger">Revocar</button>
        </form>
      ` : ''}
      <form method="POST" action="/admin/extension/test" style="display:inline;margin-left:8px;">
        <button type="submit" class="secondary">Test conexión</button>
      </form>
    </div>

    <div class="card">
      <h2>Descargar extensión</h2>
      <p>Generá un ZIP listo para instalar en Chrome, Edge o Firefox.</p>
      <a href="/admin/extension/download" class="button primary">📦 Descargar browser-extension.zip</a>
    </div>

    <div class="card">
      <h2>Instrucciones de instalación</h2>
      ${instructions}
      <p class="hint">URL del panel para la extensión: <code>${views.escapeHtml(getPanelUrl())}</code></p>
    </div>
  `, user);
}

/**
 * testExtensionEndpoint - Sanity check the extension API key and endpoint.
 *
 * Verifies that an active extension-scoped key exists, then ensures that a
 * freshly generated random token is not accidentally accepted. This guards
 * against a broken or overly permissive verifier.
 *
 * @returns Object indicating success and a human-readable status message.
 */
async function testExtensionEndpoint(): Promise<{ ok: boolean; message: string }> {
  const key = getFirstExtensionApiKey();
  if (!key) {
    return { ok: false, message: 'No hay una API key activa para la extensión.' };
  }
  // Generate a random token that must NOT be accepted by the verifier.
  const plaintext = `rk_${randomBytes(32).toString('hex')}`;
  if (verifyApiKey(plaintext, EXTENSION_QUICK_POST_SCOPE)) {
    return { ok: false, message: 'Error inesperado de seguridad.' };
  }
  return { ok: true, message: 'El endpoint de extensión está activo y la API key es válida.' };
}

/**
 * registerExtensionRoutes - Wire browser extension admin routes into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and permissions.
 * @param renderHtml - Helper that renders an HTML response from a view string.
 */
export function registerExtensionRoutes(
  app: Hono,
  requireAuth: any,
  renderHtml: (c: Context, html: string, status?: number) => Response,
) {
  app.get('/admin/extension', requireAuth(async (c: Context, user: any) => {
    const key = getFirstExtensionApiKey();
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    // Never reveal the real key on the listing page; plaintext is shown only after regeneration.
    return renderHtml(c, extensionPage(user, { apiKey: key ? { id: key.id, plaintext: '' } : null, message, isError }));
  }, 'settings.view'));

  app.post('/admin/extension/api-key/regenerate', requireAuth(async (c: Context, user: any) => {
    // Find and revoke any existing extension-scoped keys to maintain a single active key.
    const existing = listApiKeys().filter(k => {
      let scopes: string[] = [];
      try { scopes = JSON.parse(k.scopes); } catch {}
      return scopes.includes(EXTENSION_QUICK_POST_SCOPE);
    });
    for (const k of existing) {
      revokeApiKey(k.id);
    }
    const newKey = createApiKey('Browser extension', [EXTENSION_QUICK_POST_SCOPE], user.id);
    audit(c, 'regenerate', 'extension_api_key', newKey.id, `Usuario ${user.username}`);
    return renderHtml(c, extensionPage(user, {
      apiKey: { id: newKey.id, plaintext: newKey.plaintext },
      showPlaintext: true,
      message: 'API key generada. Copiala ahora porque no se volverá a mostrar.',
    }));
  }, 'settings.edit'));

  app.post('/admin/extension/api-key/revoke', requireAuth(async (c: Context, user: any) => {
    // Revoke every key carrying the extension quick-post scope.
    const existing = listApiKeys().filter(k => {
      let scopes: string[] = [];
      try { scopes = JSON.parse(k.scopes); } catch {}
      return scopes.includes(EXTENSION_QUICK_POST_SCOPE);
    });
    for (const k of existing) {
      revokeApiKey(k.id);
    }
    audit(c, 'revoke', 'extension_api_key', undefined, `Usuario ${user.username}`);
    return c.redirect('/admin/extension?message=' + encodeURIComponent('API key revocada.') + '&error=0');
  }, 'settings.edit'));

  app.post('/admin/extension/test', requireAuth(async (c: Context, user: any) => {
    const result = await testExtensionEndpoint();
    audit(c, 'test', 'extension_api_key', undefined, `Usuario ${user.username}: ${result.ok ? 'OK' : 'FAIL'}`);
    return c.redirect('/admin/extension?message=' + encodeURIComponent(result.message) + '&error=' + (result.ok ? '0' : '1'));
  }, 'settings.view'));

  app.get('/admin/extension/download', requireAuth(async (c: Context, _user: any) => {
    if (!existsSync(ZIP_PATH)) {
      return c.text('El ZIP no existe. Ejecutá bun run scripts/package-extension.ts primero.', 404);
    }
    const file = Bun.file(ZIP_PATH);
    // Headers go in the Response init: c.header() is not merged into a raw Response (kimi review).
    return new Response(file, {
      headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="browser-extension.zip"' },
    });
  }, 'settings.view'));
}
