/**
 * @file sgchat-mcp-routes.ts
 * @brief Admin UI and API routes for the SgChat MCP consumer.
 *
 * Allows administrators to enable/disable and configure Reteia's consumption
 * of SgChat backend MCP tools (llm.route, guard.check, rag.query, chat.send).
 * Secrets are encrypted at rest. A test button verifies JWT login + discovery.
 *
 * @module sgchat-mcp-routes
 */

import type { Hono } from 'hono';
import { layout } from './views';
import {
  clearSgChatJwtCache,
  getSgChatMcpConfig,
  saveSgChatMcpConfig,
  testSgChatMcpConnection,
} from './mcp/sgchat';

/**
 * Register SgChat MCP configuration routes.
 * @param app - Hono application.
 * @param requireAuth - Authentication/authorization middleware factory.
 */
export function registerSgChatMcpRoutes(app: Hono, requireAuth: any): void {
  app.get('/admin/settings/sgchat-mcp', requireAuth(async (c: any, user: any) => {
    const cfg = getSgChatMcpConfig();
    const qs = new URL(c.req.url).searchParams;
    const message = qs.get('message') || '';
    const isError = qs.get('error') === '1';

    const html = layout(
      'Conexión SgChat MCP',
      `
<div class="card">
  <h1>Conexión SgChat MCP</h1>
  <p class="text-muted">
    Configurá el consumo de herramientas backend de SgChat por MCP:
    <code>llm.route</code>, <code>guard.check</code>, <code>rag.query</code> y <code>chat.send</code>.
    Todo OFF-by-default.
  </p>
  ${message ? `<div class="alert ${isError ? 'alert-danger' : 'alert-success'}">${escapeHtml(message)}</div>` : ''}
  <form method="post" action="/admin/settings/sgchat-mcp/save">
    <div class="form-group">
      <label class="checkbox">
        <input type="checkbox" name="enabled" value="on" ${cfg.enabled ? 'checked' : ''}>
        Habilitar integración SgChat MCP
      </label>
    </div>
    <div class="form-group">
      <label>Base URL del servidor SgChat</label>
      <input type="url" name="baseUrl" class="form-control" value="${escapeHtml(cfg.baseUrl)}" placeholder="https://chat.comway.com.ar">
      <small class="form-help">Ej: <code>https://chat.comway.com.ar</code> o <code>http://localhost:8080</code></small>
    </div>
    <div class="form-group">
      <label>ID del tenant (slug)</label>
      <input type="text" name="tenantId" class="form-control" value="${escapeHtml(cfg.tenantId)}" placeholder="mi-empresa">
    </div>
    <div class="form-group">
      <label>Email del administrador del tenant</label>
      <input type="email" name="email" class="form-control" value="${escapeHtml(cfg.email)}" placeholder="admin@empresa.com">
      <small class="form-help">Rol requerido: <code>admin_tenant</code>, <code>partner_admin</code> o <code>super_admin</code>.</small>
    </div>
    <div class="form-group">
      <label>Password del administrador</label>
      <input type="password" name="password" class="form-control" value="${cfg.password ? '••••••••' : ''}" placeholder="Dejar en blanco para mantener la actual">
    </div>
    <div class="form-group">
      <label>Client ID (opcional, para auditoría)</label>
      <input type="text" name="clientId" class="form-control" value="${escapeHtml(cfg.clientId || '')}">
    </div>
    <div class="form-group">
      <label>Timeout (ms)</label>
      <input type="number" name="timeoutMs" class="form-control" value="${cfg.timeoutMs || 30000}" min="1000" max="120000">
    </div>
    <div class="form-group">
      <label class="checkbox">
        <input type="checkbox" name="guardFailClosed" value="on" ${cfg.guardFailClosed ? 'checked' : ''}>
        Fail-closed: bloquear si <code>guard.check</code> no responde
      </label>
    </div>
    <div class="form-actions">
      <button type="submit" class="btn btn-primary">Guardar configuración</button>
      <button type="submit" formaction="/admin/settings/sgchat-mcp/test" class="btn btn-secondary">Probar conexión</button>
    </div>
  </form>
  <hr>
  <h3>Estado actual</h3>
  <ul>
    <li>Integración: <strong>${cfg.enabled ? 'Habilitada' : 'Deshabilitada'}</strong></li>
    <li>Base URL: <code>${escapeHtml(cfg.baseUrl || '—')}</code></li>
    <li>Tenant: <code>${escapeHtml(cfg.tenantId || '—')}</code></li>
    <li>Email: <code>${escapeHtml(cfg.email || '—')}</code></li>
    <li>Client ID: <code>${escapeHtml(cfg.clientId || '—')}</code></li>
  </ul>
  <p class="text-muted">
    El puente SgChat tiene 3 gates OFF-by-default:
    <code>MCP_RETEIA_BRIDGE_ENABLED=1</code> (deploy), flags por tenant y add-on comercial <code>reteia_bridge</code>.
    Pedile a SgChat que prenda las 3 capas antes de probar.
  </p>
</div>
`,
      user,
      c.get('nonce')
    );
    return c.html(html);
  }, 'settings.edit'));

  app.post('/admin/settings/sgchat-mcp/save', requireAuth(async (c: any, user: any) => {
    const body = await parseForm(await c.req.formData());
    const update: any = {
      enabled: body.enabled === 'on',
      baseUrl: (body.baseUrl || '').trim().replace(/\/$/, ''),
      tenantId: (body.tenantId || '').trim(),
      email: (body.email || '').trim(),
      clientId: (body.clientId || '').trim(),
      timeoutMs: Number(body.timeoutMs) || 30000,
      guardFailClosed: body.guardFailClosed === 'on',
    };
    const password = (body.password || '').trim();
    if (password && password !== '••••••••') {
      update.password = password;
    }
    saveSgChatMcpConfig(update);
    clearSgChatJwtCache();
    return c.redirect('/admin/settings/sgchat-mcp?message=Configuración+guardada');
  }, 'settings.edit'));

  app.post('/admin/settings/sgchat-mcp/test', requireAuth(async (c: any, user: any) => {
    // Persist first so the test uses the latest credentials.
    const body = await parseForm(await c.req.formData());
    const update: any = {
      enabled: body.enabled === 'on',
      baseUrl: (body.baseUrl || '').trim().replace(/\/$/, ''),
      tenantId: (body.tenantId || '').trim(),
      email: (body.email || '').trim(),
      clientId: (body.clientId || '').trim(),
      timeoutMs: Number(body.timeoutMs) || 30000,
      guardFailClosed: body.guardFailClosed === 'on',
    };
    const password = (body.password || '').trim();
    if (password && password !== '••••••••') {
      update.password = password;
    }
    saveSgChatMcpConfig(update);
    clearSgChatJwtCache();

    const result = await testSgChatMcpConnection();
    const msg = result.ok
      ? `Conexión OK. Tools disponibles: ${result.tools?.join(', ') || 'ninguna'}`
      : `Error: ${result.error}`;
    return c.redirect(`/admin/settings/sgchat-mcp?message=${encodeURIComponent(msg)}&error=${result.ok ? '0' : '1'}`);
  }, 'settings.edit'));
}

/**
 * Escape HTML special characters.
 */
function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Convert a FormData instance to a plain object.
 */
function parseForm(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  formData.forEach((value, key) => {
    out[key] = String(value);
  });
  return out;
}
