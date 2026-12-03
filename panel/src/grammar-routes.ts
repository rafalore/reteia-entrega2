/**
 * grammar-routes.ts - Grammar checker configuration and API routes
 *
 * Provides the /admin/grammar-config UI for managing the LanguageTool,
 * Ollama, and cloud fallback grammar checker stack, plus an internal API used
 * by the WYSIWYG editor to check text on demand. Settings are persisted
 * through the grammar-checker module and audited via RBAC.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { layout, escapeHtml, serviceLogo } from './views';
import {
  checkGrammar,
  getGrammarSettings,
  setGrammarSettings,
  type GrammarSettings,
  type GrammarIssue,
} from './grammar-checker';
import { audit } from './rbac';
import { getDraftById } from './db';
import { getTenantContext } from './tenant';

/** Explicit tenant for by-id draft lookups (does not rely on the ambient scope alone; 1013 LOW). */
function draftTenant(c: any): string | undefined {
  const ctx = getTenantContext(c);
  return ctx.isOwner ? undefined : ctx.tenantId ?? undefined;
}

/**
 * grammarConfigPage - Render the grammar checker configuration page.
 * @param user - Currently authenticated admin user.
 * @param settings - Current grammar checker settings.
 * @param message - Optional status or error message.
 * @param isError - Whether the message represents an error.
 * @returns Complete HTML page as a string.
 */
export function grammarConfigPage(
  user: { username: string; role: string },
  settings: GrammarSettings,
  message?: string,
  isError = false,
): string {
  return layout(
    'Configuración de gramática',
    `
    <section class="hero">
      <a href="/admin/settings"><button type="button" class="secondary">← Volver</button></a>
      <h1>${serviceLogo('languagetool', 28)}Configuración del corrector gramatical</h1>
      <p>LanguageTool self-hosted primario, con fallback a Ollama local y LanguageTool cloud.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="POST" action="/admin/grammar-config">
        <h2>LanguageTool (primario)</h2>
        <label>Endpoint</label>
        <input type="url" name="languagetool_url" value="${escapeHtml(settings.languagetoolUrl)}" placeholder="http://localhost:8081/v2/check">
        <label>API key (opcional, se cifra)</label>
        <input type="password" name="languagetool_api_key" value="${escapeHtml(settings.languagetoolApiKey)}" placeholder="Dejar en blanco si no requiere auth">

        <h2 style="margin-top:18px">Ollama fallback</h2>
        <label>URL de Ollama</label>
        <input type="url" name="ollama_url" value="${escapeHtml(settings.ollamaUrl)}" placeholder="http://localhost:11434">
        <label>Modelo</label>
        <input type="text" name="ollama_model" value="${escapeHtml(settings.ollamaModel)}" placeholder="comway-default">
        <label class="checkbox-label">
          <input type="checkbox" name="ollama_fallback" value="1" ${settings.ollamaFallback ? 'checked' : ''}>
          Usar Ollama como fallback
        </label>

        <h2 style="margin-top:18px">LanguageTool cloud fallback</h2>
        <label>Endpoint cloud</label>
        <input type="url" name="cloud_url" value="${escapeHtml(settings.cloudUrl)}" placeholder="https://api.languagetool.org/api/v2/check">
        <label>API key cloud (opcional, se cifra)</label>
        <input type="password" name="cloud_api_key" value="${escapeHtml(settings.cloudApiKey)}" placeholder="">
        <label class="checkbox-label">
          <input type="checkbox" name="cloud_fallback" value="1" ${settings.cloudFallback ? 'checked' : ''}>
          Usar cloud como fallback
        </label>

        <h2 style="margin-top:18px">Comportamiento</h2>
        <label>Idioma por defecto</label>
        <select name="language">
          <option value="es" ${settings.language === 'es' ? 'selected' : ''}>Español</option>
          <option value="en" ${settings.language === 'en' ? 'selected' : ''}>English</option>
          <option value="pt" ${settings.language === 'pt' ? 'selected' : ''}>Português</option>
          <option value="fr" ${settings.language === 'fr' ? 'selected' : ''}>Français</option>
          <option value="de" ${settings.language === 'de' ? 'selected' : ''}>Deutsch</option>
          <option value="it" ${settings.language === 'it' ? 'selected' : ''}>Italiano</option>
          <option value="ca" ${settings.language === 'ca' ? 'selected' : ''}>Català</option>
        </select>
        <label class="checkbox-label">
          <input type="checkbox" name="auto_check" value="1" ${settings.autoCheck ? 'checked' : ''}>
          Revisión automática en el editor WYSIWYG
        </label>

        <div class="actions" style="margin-top:18px">
          <button type="submit">Guardar configuración</button>
          <button type="submit" formaction="/admin/grammar-config/test" formmethod="POST" class="secondary">Probar conexión</button>
        </div>
      </form>
    </div>
    <div class="card">
      <h2>Probador rápido</h2>
      <form method="POST" action="/admin/grammar-config/test">
        <textarea name="sample" rows="3" placeholder="Escribí una frase con errores para probar...">Este texto tienen errores gramaticales.</textarea>
        <button type="submit" style="margin-top:10px">Probar</button>
      </form>
    </div>
    `,
    user,
  );
}

/**
 * redirectWithMessage - Redirect back to the grammar config page with a flash message.
 * @param c - Hono request context.
 * @param message - Human-readable message to display.
 * @param isError - Whether the message represents an error state.
 * @returns A 302 redirect response.
 */
function redirectWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`/admin/grammar-config?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * parseSettingsFromBody - Convert the submitted HTML form values into a GrammarSettings object.
 * @param body - Parsed form body from the request.
 * @returns Typed grammar checker settings.
 */
function parseSettingsFromBody(body: Record<string, string>): GrammarSettings {
  return {
    languagetoolUrl: String(body.languagetool_url || '').trim(),
    languagetoolApiKey: String(body.languagetool_api_key || ''),
    cloudUrl: String(body.cloud_url || '').trim(),
    cloudApiKey: String(body.cloud_api_key || ''),
    ollamaUrl: String(body.ollama_url || '').trim(),
    ollamaModel: String(body.ollama_model || '').trim(),
    // Checkbox inputs are sent as '1' when checked and omitted otherwise.
    ollamaFallback: body.ollama_fallback === '1',
    cloudFallback: body.cloud_fallback === '1',
    autoCheck: body.auto_check === '1',
    language: String(body.language || 'es').trim(),
  };
}

/**
 * registerGrammarRoutes - Wire grammar configuration and check API routes into the Hono app.
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and permissions.
 * @param renderHtml - Helper that renders an HTML response from a view string.
 */
export function registerGrammarRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  app.get('/admin/grammar-config', requireAuth(async (c: any, user: any) => {
    const settings = getGrammarSettings();
    return renderHtml(
      c,
      grammarConfigPage(
        user,
        settings,
        c.req.query('message'),
        c.req.query('error') === '1',
      ),
    );
  }, 'settings.edit'));

  app.post('/admin/grammar-config', requireAuth(async (c: any, user: any) => {
    const body = (await c.req.parseBody()) as Record<string, string>;
    const settings = parseSettingsFromBody(body);
    setGrammarSettings(settings);
    audit(c, 'update', 'grammar_settings');
    return redirectWithMessage(c, 'Configuración guardada.');
  }, 'settings.edit'));

  app.post('/admin/grammar-config/test', requireAuth(async (c: any, user: any) => {
    const body = (await c.req.parseBody()) as Record<string, string>;
    // Save settings first if they came from the config form.
    if (body.languagetool_url !== undefined) {
      const settings = parseSettingsFromBody(body);
      setGrammarSettings(settings);
    }
    const sample = String(body.sample || 'Este texto tienen errores gramaticales.').trim();
    try {
      // Run the check with fallback providers enabled so the test reflects real behavior.
      const result = await checkGrammar(sample, { fallback: true });
      const summary = result.issues.length
        ? `Se encontraron ${result.issues.length} problemas (${result.provider}).`
        : `No se encontraron problemas (${result.provider}).`;
      audit(c, 'test', 'grammar_settings', undefined, summary);
      return redirectWithMessage(c, summary);
    } catch (err: any) {
      audit(c, 'test', 'grammar_settings', undefined, `Error: ${err.message}`);
      return redirectWithMessage(c, `Error de conexión: ${err.message}`, true);
    }
  }, 'settings.edit'));

  app.post('/admin/api/grammar/check', requireAuth(async (c: any, user: any) => {
    let body: any;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'JSON inválido' }, 400);
    }
    const text = String(body?.text || '');
    const draftId = body?.draft_id ? Number(body.draft_id) : undefined;
    if (!text.trim()) return c.json({ error: 'El texto es obligatorio.' }, 400);
    // Tenant-scoped lookup: results are only persisted against a draft of the caller's tenant.
    if (draftId !== undefined && !getDraftById(draftId, draftTenant(c))) return c.json({ error: 'Borrador no encontrado.' }, 404);
    try {
      // Persist the result only when a draft_id is provided, so ad-hoc checks stay stateless.
      const result = await checkGrammar(text, { draftId, save: !!draftId, fallback: true });
      return c.json(result);
    } catch (err: any) {
      return c.json({ error: err.message || 'Error desconocido' }, 502);
    }
  }, 'content.grammar.check'));
}

/**
 * grammarIssueToHtml - Render a single grammar issue as an HTML alert block.
 * @param issue - Grammar issue returned by the checker.
 * @returns HTML snippet with severity class, message, and suggestions.
 */
export function grammarIssueToHtml(issue: GrammarIssue): string {
  return `<div class="grammar-issue-item severity-${issue.severity}">
    <strong>${escapeHtml(issue.message)}</strong>
    ${issue.suggestions.length ? `<br><em>Sugerencias:</em> ${issue.suggestions.map((s) => escapeHtml(s)).join(', ')}` : ''}
  </div>`;
}
