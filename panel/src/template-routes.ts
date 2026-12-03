/**
 * template-routes.ts - HTTP routes for managing content templates.
 *
 * This file registers the admin UI and API endpoints that create, edit, clone,
 * test, and generate content from prompt templates. Templates are categorized by
 * social network, industry, objective, and tone, and are persisted through the
 * templates module.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { layout, escapeHtml } from './views';
import {
  listTemplates,
  countTemplates,
  getTemplateById,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  cloneTemplate,
  incrementTemplateUsage,
  renderTemplatePrompt,
  parseTemplateVariables,
  seedDefaultTemplates,
  getTemplateNetworks,
  getTemplateIndustries,
  getTemplateObjectives,
  type ContentTemplate,
} from './templates';
import { routeAndGenerate, buildSystemPromptWithQuality } from './llm';
import { checkPrompt } from './guardrails';
import { getDefaultPrompt } from './db';
import { audit } from './rbac';

/**
 * Guard + system prompt compartidos por las rutas de generación con plantillas.
 * Reemplaza el llamado crudo a routeAndGenerate: aplica el scan de entrada de
 * guardrails y arma el system con master + brand voice + frases prohibidas +
 * quality_options del prompt por defecto (todo lo que generateContent ya hace).
 */
async function guardedTemplateGeneration(rendered: string, maxTokens: number) {
  const guard = await checkPrompt(rendered);
  if (!guard.allowed) {
    return { error: guard.blockedBy?.message || 'Prompt bloqueado por política de seguridad.' };
  }
  const defaultPrompt = getDefaultPrompt();
  const system = buildSystemPromptWithQuality(defaultPrompt?.name || 'system_master', defaultPrompt?.content);
  return routeAndGenerate({ prompt: rendered, system, max_tokens: maxTokens, temperature: 0.7 });
}

const NETWORKS = ['LinkedIn', 'X', 'Facebook', 'Instagram', 'blog', 'email'];
const INDUSTRIES = ['Tecnología', 'Servicios', 'Retail', 'Salud', 'Educación', 'Industrial', 'General'];
const OBJECTIVES = ['engagement', 'lead gen', 'awareness', 'recruitment'];
const TONES = ['profesional', 'amigable', 'persuasivo', 'técnico', 'inspirador'];

/**
 * selectOptions - Build an HTML <option> list from a set of values.
 *
 * @param values - Allowed option values.
 * @param selected - Currently selected value, if any.
 * @param withAll - Whether to prepend an "all" option (defaults to true).
 * @returns Concatenated <option> HTML string.
 */
function selectOptions(values: string[], selected?: string, withAll = true): string {
  const options = withAll ? [`<option value="all">Todos</option>`] : [];
  for (const v of values) {
    options.push(`<option value="${escapeHtml(v)}" ${selected === v ? 'selected' : ''}>${escapeHtml(v)}</option>`);
  }
  return options.join('');
}

/**
 * templateFormPage - Render the create/edit template HTML form.
 *
 * @param user - Authenticated user rendering the page.
 * @param template - Existing template data when editing; omitted for new templates.
 * @param message - Optional status message to display.
 * @param isError - Whether the message represents an error.
 * @returns Complete HTML page string.
 */
function templateFormPage(
  user: { username: string; role: string },
  template?: Partial<ContentTemplate>,
  message?: string,
  isError = false,
): string {
  const isNew = !template?.id;
  const action = isNew ? '/admin/content-templates/create' : `/admin/content-templates/${template!.id}/save`;
  return layout(
    isNew ? 'Nueva plantilla' : 'Editar plantilla',
    `
    <section class="hero">
      <a href="/admin/content-templates"><button type="button" class="secondary">← Volver</button></a>
      <h1>${isNew ? 'Nueva plantilla de contenido' : 'Editar plantilla'}</h1>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="POST" action="${action}">
        <label>Nombre</label>
        <input type="text" name="name" value="${escapeHtml(template?.name || '')}" required>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:12px;">
          <div>
            <label>Red</label>
            <select name="network">${selectOptions(NETWORKS, template?.network, false)}</select>
          </div>
          <div>
            <label>Industria</label>
            <select name="industry">${selectOptions(INDUSTRIES, template?.industry, false)}</select>
          </div>
          <div>
            <label>Objetivo</label>
            <select name="objective">${selectOptions(OBJECTIVES, template?.objective, false)}</select>
          </div>
          <div>
            <label>Tono</label>
            <select name="tone">${selectOptions(TONES, template?.tone, false)}</select>
          </div>
        </div>

        <label>Prompt template</label>
        <textarea name="prompt_template" rows="8" required placeholder="Usá {variable} para los campos editables.">${escapeHtml(template?.prompt_template || '')}</textarea>
        <p style="color:var(--muted);font-size:0.85rem;margin-top:-8px;margin-bottom:12px;">
          Usá <code>{nombre_variable}</code> para marcar los campos que el usuario completará antes de generar.
        </p>

        <label>Variables JSON</label>
        <textarea name="variables_json" rows="4" placeholder='{"variable":"valor por defecto"}'>${escapeHtml(template?.variables_json || '{}')}</textarea>

        <label class="checkbox-label" style="margin-top:12px;">
          <input type="checkbox" name="is_default" value="1" ${template?.is_default ? 'checked' : ''}>
          Plantilla predeterminada
        </label>

        <div class="actions" style="margin-top:18px;">
          <button type="submit">${isNew ? 'Crear' : 'Guardar'}</button>
        </div>
      </form>
    </div>
    `,
    user,
  );
}

/**
 * templateListPage - Render the template library listing page.
 *
 * @param user - Authenticated user rendering the page.
 * @param templates - Array of templates to display.
 * @param total - Total matching templates for the current filters.
 * @param filters - Active network, industry, objective, and text filters.
 * @param message - Optional status message.
 * @param isError - Whether the message is an error.
 * @returns Complete HTML page string.
 */
function templateListPage(
  user: { username: string; role: string },
  templates: ContentTemplate[],
  total: number,
  filters: { network?: string; industry?: string; objective?: string; q?: string },
  message?: string,
  isError = false,
): string {
  const rows = templates
    .map(
      (t) => `
      <tr>
        <td><strong>${escapeHtml(t.name)}</strong></td>
        <td>${escapeHtml(t.network)}</td>
        <td>${escapeHtml(t.industry)}</td>
        <td>${escapeHtml(t.objective)}</td>
        <td>${escapeHtml(t.tone)}</td>
        <td>${t.usage_count}</td>
        <td class="actions">
          <a href="/admin/content-templates/${t.id}/test"><button type="button" class="secondary">Test</button></a>
          <a href="/admin/content-templates/${t.id}/edit"><button type="button" class="secondary">Editar</button></a>
          <form method="POST" action="/admin/content-templates/${t.id}/clone" style="display:inline">
            <button type="submit" class="secondary">Clonar</button>
          </form>
          <form method="POST" action="/admin/content-templates/${t.id}/delete" style="display:inline" data-confirm="¿Eliminar esta plantilla?">
            <button type="submit" class="secondary" style="background:rgba(239,68,68,0.12);border-color:rgba(239,68,68,0.35);">Eliminar</button>
          </form>
        </td>
      </tr>
    `,
    )
    .join('');

  return layout(
    'Plantillas de contenido',
    `
    <section class="hero">
      <a href="/admin"><button type="button" class="secondary">← Volver</button></a>
      <h1>Biblioteca de plantillas de contenido</h1>
      <p>${total} plantillas disponibles.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="GET" action="/admin/content-templates" style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-bottom:14px;">
        <div>
          <label>Red</label>
          <select name="network">${selectOptions(NETWORKS, filters.network)}</select>
        </div>
        <div>
          <label>Industria</label>
          <select name="industry">${selectOptions(INDUSTRIES, filters.industry)}</select>
        </div>
        <div>
          <label>Objetivo</label>
          <select name="objective">${selectOptions(OBJECTIVES, filters.objective)}</select>
        </div>
        <div>
          <label>Buscar</label>
          <input type="text" name="q" value="${escapeHtml(filters.q || '')}" placeholder="Nombre o prompt">
        </div>
        <button type="submit">Filtrar</button>
        <a href="/admin/content-templates/new"><button type="button">Nueva plantilla</button></a>
      </form>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Nombre</th><th>Red</th><th>Industria</th><th>Objetivo</th><th>Tono</th><th>Usos</th><th>Acciones</th></tr>
          </thead>
          <tbody>${rows || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">No se encontraron plantillas</td></tr>'}</tbody>
        </table>
      </div>
    </div>
    `,
    user,
  );
}

/**
 * templateTestPage - Render the template test/preview page.
 *
 * @param user - Authenticated user rendering the page.
 * @param template - Template being tested.
 * @param rendered - Prompt after variable substitution.
 * @param generated - Optional LLM-generated preview text.
 * @param error - Optional generation error message.
 * @returns Complete HTML page string.
 */
function templateTestPage(
  user: { username: string; role: string },
  template: ContentTemplate,
  rendered: string,
  generated?: string,
  error?: string,
): string {
  const vars = parseTemplateVariables(template);
  const varInputs = Object.entries(vars)
    .map(
      ([key, val]) => `
      <label>${escapeHtml(key)}</label>
      <input type="text" name="var_${escapeHtml(key)}" value="${escapeHtml(String(val))}">
    `,
    )
    .join('');

  return layout(
    `Test: ${template.name}`,
    `
    <section class="hero">
      <a href="/admin/content-templates"><button type="button" class="secondary">← Volver</button></a>
      <h1>Test de plantilla</h1>
      <p>${escapeHtml(template.name)} · ${escapeHtml(template.network)} · ${escapeHtml(template.objective)}</p>
    </section>
    ${error ? `<div class="alert error">${escapeHtml(error)}</div>` : ''}
    <div class="card">
      <h2>Variables</h2>
      <form method="POST" action="/admin/content-templates/${template.id}/test">
        ${varInputs || '<p style="color:var(--muted)">Esta plantilla no declara variables.</p>'}
        <div class="actions" style="margin-top:14px">
          <button type="submit">Generar preview</button>
        </div>
      </form>
    </div>
    <div class="card">
      <h2>Prompt renderizado</h2>
      <pre style="white-space:pre-wrap;background:rgba(0,0,0,0.2);padding:12px;border-radius:8px;">${escapeHtml(rendered)}</pre>
    </div>
    ${generated !== undefined ? `
    <div class="card">
      <h2>Resultado generado</h2>
      <pre style="white-space:pre-wrap;background:rgba(0,0,0,0.2);padding:12px;border-radius:8px;">${escapeHtml(generated)}</pre>
    </div>
    ` : ''}
    `,
    user,
  );
}

/**
 * bodyToTemplateInput - Normalize a parsed form body into a template database input.
 *
 * @param body - Raw form values from the request.
 * @param userId - ID of the user creating or updating the template.
 * @returns Normalized template input object.
 */
function bodyToTemplateInput(body: Record<string, string>, userId?: number) {
  // Coerce form values to database-compatible shape; apply conservative defaults
  // when optional fields are missing and normalize the checkbox to 0/1.
  return {
    name: String(body.name || '').trim(),
    network: String(body.network || 'LinkedIn'),
    industry: String(body.industry || 'General'),
    objective: String(body.objective || 'awareness'),
    tone: String(body.tone || 'profesional'),
    prompt_template: String(body.prompt_template || ''),
    variables_json: String(body.variables_json || '{}'),
    is_default: body.is_default === '1' ? 1 : 0,
    created_by: userId,
  };
}

/**
 * redirectWithMessage - Redirect back to the template list with a flash message.
 *
 * @param c - Hono request context.
 * @param message - User-visible flash message.
 * @param isError - Whether the message represents an error.
 * @returns 302 redirect response.
 */
function redirectWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`/admin/content-templates?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * registerTemplateRoutes - Register content-template admin UI and API routes.
 *
 * @param app - Hono application instance.
 * @param requireAuth - Middleware factory that enforces authentication and RBAC permissions.
 * @param renderHtml - Helper that renders an HTML string into a Response.
 */
export function registerTemplateRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  // All routes below enforce RBAC through requireAuth; mutations are logged via audit().

  app.get('/admin/content-templates', requireAuth(async (c: any, user: any) => {
    const filters = {
      network: c.req.query('network'),
      industry: c.req.query('industry'),
      objective: c.req.query('objective'),
      q: c.req.query('q'),
    };
    const templates = listTemplates(filters, 200);
    const total = countTemplates(filters);
    return renderHtml(
      c,
      templateListPage(user, templates, total, filters, c.req.query('message'), c.req.query('error') === '1'),
    );
  }, 'templates.view'));

  app.get('/admin/content-templates/new', requireAuth(async (c: any, user: any) => {
    return renderHtml(c, templateFormPage(user));
  }, 'templates.manage'));

  app.post('/admin/content-templates/create', requireAuth(async (c: any, user: any) => {
    const body = (await c.req.parseBody()) as Record<string, string>;
    const input = bodyToTemplateInput(body, user.id);
    // Reject the form early if required fields are missing; keep entered data for resubmission.
    if (!input.name || !input.prompt_template) {
      return renderHtml(c, templateFormPage(user, input, 'Nombre y prompt son obligatorios.', true), 400);
    }
    const template = createTemplate(input);
    audit(c, 'create', 'content_template', template.id);
    return redirectWithMessage(c, `Plantilla "${template.name}" creada.`);
  }, 'templates.manage'));

  app.get('/admin/content-templates/:id/edit', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const template = getTemplateById(id);
    if (!template) return redirectWithMessage(c, 'Plantilla no encontrada.', true);
    return renderHtml(c, templateFormPage(user, template));
  }, 'templates.manage'));

  app.post('/admin/content-templates/:id/save', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const body = (await c.req.parseBody()) as Record<string, string>;
    const input = bodyToTemplateInput(body, user.id);
    if (!input.name || !input.prompt_template) {
      return renderHtml(c, templateFormPage(user, { ...input, id }, 'Nombre y prompt son obligatorios.', true), 400);
    }
    const template = updateTemplate(id, input);
    if (!template) return redirectWithMessage(c, 'Plantilla no encontrada.', true);
    audit(c, 'update', 'content_template', template.id);
    return redirectWithMessage(c, `Plantilla "${template.name}" actualizada.`);
  }, 'templates.manage'));

  app.post('/admin/content-templates/:id/delete', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const ok = deleteTemplate(id);
    if (!ok) return redirectWithMessage(c, 'Plantilla no encontrada.', true);
    audit(c, 'delete', 'content_template', id);
    return redirectWithMessage(c, 'Plantilla eliminada.');
  }, 'templates.manage'));

  app.post('/admin/content-templates/:id/clone', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const cloned = cloneTemplate(id, user.id);
    if (!cloned) return redirectWithMessage(c, 'Plantilla no encontrada.', true);
    audit(c, 'clone', 'content_template', cloned.id, `Original: ${id}`);
    return redirectWithMessage(c, `Plantilla clonada como "${cloned.name}".`);
  }, 'templates.manage'));

  app.get('/admin/content-templates/:id/test', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const template = getTemplateById(id);
    if (!template) return redirectWithMessage(c, 'Plantilla no encontrada.', true);
    const rendered = renderTemplatePrompt(template, parseTemplateVariables(template));
    return renderHtml(c, templateTestPage(user, template, rendered));
  }, 'templates.view'));

  app.post('/admin/content-templates/:id/test', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const template = getTemplateById(id);
    if (!template) return redirectWithMessage(c, 'Plantilla no encontrada.', true);
    const body = (await c.req.parseBody()) as Record<string, string>;
    // Extract only the form keys prefixed with var_; these override template defaults.
    const variables: Record<string, string> = {};
    for (const [key, value] of Object.entries(body)) {
      if (key.startsWith('var_')) variables[key.slice(4)] = value;
    }
    const merged = { ...parseTemplateVariables(template), ...variables };
    const rendered = renderTemplatePrompt(template, merged);
    let generated = '';
    let error = '';
    try {
      // Call the LLM router with a small token budget for a quick preview.
      const result = await guardedTemplateGeneration(rendered, 800);
      if ('error' in result) error = result.error || 'Prompt bloqueado por política de seguridad.';
      else generated = result.text;
    } catch (err: any) {
      error = err.message || 'Error generando preview';
    }
    return renderHtml(
      c,
      templateTestPage(user, template, rendered, generated || undefined, error || undefined),
    );
  }, 'templates.use'));

  app.get('/admin/api/content-templates', requireAuth(async (c: any, user: any) => {
    const filters = {
      network: c.req.query('network'),
      industry: c.req.query('industry'),
      objective: c.req.query('objective'),
      q: c.req.query('q'),
    };
    const templates = listTemplates(filters, 200);
    return c.json({ templates });
  }, 'templates.view'));

  app.post('/admin/api/content-templates/:id/use', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const ok = incrementTemplateUsage(id);
    if (!ok) return c.json({ error: 'Plantilla no encontrada.' }, 404);
    audit(c, 'use', 'content_template', id);
    return c.json({ success: true });
  }, 'templates.use'));

  app.post('/admin/api/content-templates/:id/generate', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    const template = getTemplateById(id);
    if (!template) return c.json({ error: 'Plantilla no encontrada.' }, 404);
    const body = (await c.req.json()) as { variables?: Record<string, string> };
    const variables = body?.variables || {};
    const rendered = renderTemplatePrompt(template, variables);
    // Track template usage before generation so analytics are recorded even if the LLM fails.
    incrementTemplateUsage(id);
    try {
      // Use a larger token budget for production content generation.
      const result = await guardedTemplateGeneration(rendered, 1500);
      if ('error' in result) return c.json({ error: result.error }, 502);
      return c.json({ prompt: rendered, generated: result.text, provider: result.provider, model: result.model });
    } catch (err: any) {
      return c.json({ error: err.message || 'Error generando contenido' }, 502);
    }
  }, 'templates.use'));

  app.post('/admin/api/content-templates/seed', requireAuth(async (c: any, user: any) => {
    const inserted = seedDefaultTemplates(user.id);
    audit(c, 'seed', 'content_template', undefined, `${inserted} plantillas`);
    return c.json({ inserted });
  }, 'templates.manage'));
}
