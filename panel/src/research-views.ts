/**
 * research-views.ts - Research and citation UI rendering
 *
 * Builds the HTML panels and pages for the research assistant: composer-side
 * source/citation widgets, full-page search results, provider configuration,
 * and the content-providers index. These views are pure string templates
 * consumed by the Reteia admin routes.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { layout, escapeHtml, backButton, serviceLogo } from './views';
import type { ResearchSource, ResearchSettings, Citation } from './research';

/**
 * researchComposerPanel - Render the composer-side research widget.
 * @param draftId - ID of the draft being edited.
 * @param sources - Web sources returned by the research provider.
 * @param citations - Citations already saved for this draft.
 * @param canUse - Whether the current user is allowed to run research.
 * @returns HTML string for the research panel card.
 */
export function researchComposerPanel(
  draftId: number,
  sources: ResearchSource[],
  citations: Citation[],
  canUse: boolean,
): string {
  const sourceList = sources.length
    ? `<ul style="padding-left:18px;max-height:220px;overflow:auto;">${sources.map((s, i) => `
        <li style="margin-bottom:10px;">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <div>
              <strong>${escapeHtml(s.title)}</strong>
              <small style="color:var(--muted);display:block;">${escapeHtml(s.url)}</small>
              <small style="color:var(--muted)">${escapeHtml(s.snippet.slice(0, 160))}</small>
            </div>
            ${canUse ? `
              <form method="POST" action="/admin/research/cite" style="display:inline;">
                <input type="hidden" name="draft_id" value="${draftId}">
                <input type="hidden" name="url" value="${escapeHtml(s.url)}">
                <input type="hidden" name="title" value="${escapeHtml(s.title)}">
                <input type="hidden" name="snippet" value="${escapeHtml(s.snippet)}">
                <button type="submit" class="secondary" style="padding:4px 8px;font-size:0.75rem;">Citar</button>
              </form>
            ` : ''}
          </div>
        </li>
      `).join('')}</ul>`
    : '<p style="color:var(--muted)">Todavía no se investigaron fuentes para este borrador.</p>';

  const citationList = citations.length
    ? `<ul style="padding-left:18px;">${citations.map(c => `
        <li style="margin-bottom:6px;font-size:0.85rem;">
          [${escapeHtml(c.format)}] <a href="${escapeHtml(c.source_url)}" target="_blank" rel="noopener">${escapeHtml(c.title)}</a>
          <form method="POST" action="/admin/research/citations/${c.id}/delete" style="display:inline;margin-left:6px;">
            <button type="submit" class="danger" style="padding:2px 6px;font-size:0.7rem;">×</button>
          </form>
        </li>
      `).join('')}</ul>`
    : '<p style="color:var(--muted);font-size:0.85rem;">Sin citas guardadas.</p>';

  return `
    <div class="card composer-panel" id="research-panel" data-draft-id="${draftId}" style="border-left:4px solid var(--cyan);">
      <h2>${serviceLogo('tavily', 22)}Investigación y citas</h2>
      <p style="color:var(--muted);font-size:0.85rem;margin-top:-8px;margin-bottom:12px;">Buscá fuentes web y generá borradores con citas en formato APA o MLA.</p>
      ${canUse ? `
        <form method="POST" action="/admin/research" style="margin-bottom:14px;">
          <input type="hidden" name="draft_id" value="${draftId}">
          <label>Consulta</label>
          <div style="display:flex;gap:8px;">
            <input type="text" name="query" placeholder="Ej: tendencias de tu industria en 2026" required style="flex:1;">
            <button type="submit">Investigar</button>
          </div>
        </form>
      ` : '<p style="color:var(--muted)">Sin permiso para investigar.</p>'}
      <h3 style="font-size:0.95rem;margin-top:0;">Fuentes encontradas</h3>
      ${sourceList}
      <h3 style="font-size:0.95rem;margin-top:16px;">Citas guardadas</h3>
      ${citationList}
    </div>
  `;
}

/**
 * researchResultsPage - Render the full-page research results.
 * @param user - Current user (username and role).
 * @param draftId - ID of the draft associated with the query.
 * @param query - Search query entered by the user.
 * @param sources - Sources returned by the research provider.
 * @param message - Optional flash message to display.
 * @param isError - Whether the flash message is an error.
 * @returns HTML string for the research results page.
 */
export function researchResultsPage(
  user: { username: string; role: string },
  draftId: number,
  query: string,
  sources: ResearchSource[],
  message?: string,
  isError = false,
): string {
  const rows = sources.map((s, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.title)}</a></td>
      <td><code>${escapeHtml(s.provider)}</code></td>
      <td>${escapeHtml(s.snippet.slice(0, 200))}</td>
      <td>
        <form method="POST" action="/admin/research/cite">
          <input type="hidden" name="draft_id" value="${draftId}">
          <input type="hidden" name="url" value="${escapeHtml(s.url)}">
          <input type="hidden" name="title" value="${escapeHtml(s.title)}">
          <input type="hidden" name="snippet" value="${escapeHtml(s.snippet)}">
          <select name="format" style="width:auto;display:inline-block;">
            <option value="APA">APA</option>
            <option value="MLA">MLA</option>
          </select>
          <button type="submit" class="secondary" style="margin-left:6px;">Citar</button>
        </form>
      </td>
    </tr>
  `).join('');

  return layout(`Investigación · Borrador #${draftId}`, `
    <section class="hero">
      ${backButton(`/admin/review/${draftId}`, 'Volver al borrador')}
      <h1>Resultados de investigación</h1>
      <p>Consulta: <em>${escapeHtml(query)}</em> · ${sources.length} fuentes encontradas</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="POST" action="/admin/research/generate-draft">
        <input type="hidden" name="draft_id" value="${draftId}">
        <input type="hidden" name="query" value="${escapeHtml(query)}">
        <!-- Serialize the full source list so the route can regenerate a cited draft. -->
        <input type="hidden" name="sources" value="${escapeHtml(JSON.stringify(sources))}">
        <button type="submit">Generar borrador con citas</button>
      </form>
    </div>
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>#</th><th>Título</th><th>Provider</th><th>Resumen</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="5">Sin resultados.</td></tr>'}</tbody>
        </table>
      </div>
    </div>
  `, user);
}

/**
 * researchSettingsPage - Render the research provider settings form.
 * @param user - Current user (username and role).
 * @param settings - Current research settings.
 * @param message - Optional flash message to display.
 * @param isError - Whether the flash message is an error.
 * @returns HTML string for the research settings page.
 */
export function researchSettingsPage(
  user: { username: string; role: string },
  settings: ResearchSettings,
  message?: string,
  isError = false,
): string {
  const providers = [
    { value: 'searxng', label: 'SearxNG (self-hosted)' },
    { value: 'duckduckgo', label: 'DuckDuckGo Lite' },
    { value: 'tavily', label: 'Tavily' },
    { value: 'serpapi', label: 'SerpAPI' },
    { value: 'firecrawl', label: 'Firecrawl' },
  ];
  const providerOptions = providers.map(p => `
    <option value="${p.value}" ${settings.default_provider === p.value ? 'selected' : ''}>${escapeHtml(p.label)}</option>
  `).join('');

  return layout('Configuración de investigación y citas', `
    <section class="hero">
      ${backButton('/admin/settings', 'Volver a configuración')}
      <h1>Investigación y citas</h1>
      <p>Configurá los proveedores de búsqueda web y scrapeo. Cada cliente paga su propio token.</p>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px;">
        <span style="color:var(--muted);font-size:0.85rem;">Soportado:</span>
        ${serviceLogo('searxng', 18)}${serviceLogo('duckduckgo', 18)}${serviceLogo('tavily', 18)}${serviceLogo('serpapi', 18)}${serviceLogo('firecrawl', 18)}
      </div>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="POST" action="/admin/settings/content-providers/research/save">
        <label>Provider por defecto</label>
        <select name="default_provider">${providerOptions}</select>

        <label>URL SearxNG (self-hosted)</label>
        <input type="url" name="searxng_url" value="${escapeHtml(settings.searxng_url)}" placeholder="https://searx.example.com">

        <label>Tavily API key</label>
        <!-- Mask stored keys so they are not echoed back in the HTML. -->
        <input type="password" name="tavily_api_key" value="${escapeHtml(settings.tavily_api_key ? '••••••••' : '')}" placeholder="tvly-...">

        <label>SerpAPI key</label>
        <input type="password" name="serpapi_api_key" value="${escapeHtml(settings.serpapi_api_key ? '••••••••' : '')}" placeholder="...">

        <label>Firecrawl endpoint</label>
        <input type="url" name="firecrawl_endpoint" value="${escapeHtml(settings.firecrawl_endpoint)}" placeholder="https://api.firecrawl.dev/v1">

        <label>Firecrawl API key</label>
        <input type="password" name="firecrawl_api_key" value="${escapeHtml(settings.firecrawl_api_key ? '••••••••' : '')}" placeholder="fc-...">

        <div class="actions">
          <button type="submit">Guardar</button>
        </div>
      </form>
    </div>
    <div class="card">
      <h2>Documentación</h2>
      <p><a href="/admin/help/research-citations" target="_blank">Guía de investigación y citas →</a></p>
    </div>
  `, user);
}

/**
 * contentProvidersIndexPage - Render the content providers landing page.
 * @param user - Current user (username and role).
 * @returns HTML string for the providers index page.
 */
export function contentProvidersIndexPage(
  user: { username: string; role: string },
): string {
  return layout('Proveedores de contenido', `
    <section class="hero">
      ${backButton('/admin/settings', 'Volver a configuración')}
      <h1>Proveedores de contenido</h1>
      <p>Configurá los servicios externos que usa el asistente de investigación, el verificador de originalidad y los escritores IA.</p>
    </section>
    <div class="grid" style="grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px;">
      <div class="card">
        <h2>Investigación y citas</h2>
        <p style="color:var(--muted)">SearxNG, DuckDuckGo, Tavily, SerpAPI y Firecrawl.</p>
        <a href="/admin/settings/content-providers/research"><button>Configurar</button></a>
      </div>
      <div class="card">
        <h2>Originalidad</h2>
        <p style="color:var(--muted)">Similitud local, búsqueda web y Copyleaks.</p>
        <a href="/admin/settings/content-providers/plagiarism"><button>Configurar</button></a>
      </div>
      <div class="card">
        <h2>Escritores IA</h2>
        <p style="color:var(--muted)">Writesonic, Copy.ai, Rytr, GrowthBar, Simplified, ParagraphAI y Anyword (borradores con revisión humana).</p>
        <a href="/admin/settings/content-providers/ai-writers"><button>Configurar</button></a>
      </div>
    </div>
  `, user);
}
