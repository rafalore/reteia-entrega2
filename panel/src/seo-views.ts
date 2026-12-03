/**
 * seo-views.ts - SEO assistant UI rendering
 *
 * Builds the SEO assistant page, settings form and inline SEO panel for the
 * Reteia admin. Contains both server-rendered HTML and the client-side script
 * that fetches analysis results from /admin/api/seo/analyze.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { layout, escapeHtml, serviceLogo } from './views';
import { decryptSecret, isEncrypted } from './crypto';
import type { SeoAnalysisResult } from './seo-assistant';

/**
 * SeoSettingsPageData - Form data payload for the SEO settings page.
 */
export interface SeoSettingsPageData {
  gscServiceAccountJson?: string;
  gscSiteUrl?: string;
  dataforseoLogin?: string;
  dataforseoPassword?: string;
  googleTrendsApiKey?: string;
  message?: string;
  isError?: boolean;
}

/**
 * SeoAssistantPageData - Form data payload for the SEO assistant page.
 */
export interface SeoAssistantPageData {
  drafts: { id: number; title: string }[];
  message?: string;
  isError?: boolean;
}

/**
 * renderCredentialInput - Render a labeled credential input (text/password/textarea).
 * @param label - Human-readable label.
 * @param name - Form field name and id.
 * @param value - Current value; masked for secrets.
 * @param type - Input type, defaults to text.
 * @param placeholder - Optional placeholder text.
 * @returns HTML string for the labeled field.
 */
function renderCredentialInput(
  label: string,
  name: string,
  value: string,
  type: 'text' | 'password' | 'textarea' = 'text',
  placeholder?: string
): string {
  const commonAttrs = `id="${name}" name="${name}" placeholder="${placeholder ? escapeHtml(placeholder) : ''}"`;
  const input = type === 'textarea'
    ? `<textarea ${commonAttrs} rows="6" style="font-family: ui-monospace, monospace;">${escapeHtml(value)}</textarea>`
    : `<input type="${type}" ${commonAttrs} value="${escapeHtml(value)}">`;
  return `
    <div style="margin-bottom: 16px;">
      <label for="${name}">${escapeHtml(label)}</label>
      ${input}
    </div>
  `;
}

/**
 * scoreBadge - Render a colored badge for an SEO score.
 * @param score - SEO score between 0 and 100.
 * @returns HTML span element string with appropriate CSS class.
 */
function scoreBadge(score: number): string {
  // Color thresholds: good >= 80, needs work >= 50, poor < 50.
  const cls = score >= 80 ? 'success' : score >= 50 ? 'warning' : 'error';
  return `<span class="badge ${cls}" style="font-size: 1.1rem;">${score}/100</span>`;
}

/**
 * seoAssistantPage - Render the SEO assistant page.
 * @param user - Current user (username and role).
 * @param data - Draft list and optional flash message.
 * @returns HTML string for the SEO assistant page.
 */
export function seoAssistantPage(
  user: { username: string; role: string },
  data: SeoAssistantPageData
): string {
  const draftOptions = data.drafts.map(d => `<option value="${d.id}">${escapeHtml(d.title || `Borrador #${d.id}`)}</option>`).join('');

  return layout('Asistente SEO', `
    <section class="hero">
      <a href="/admin" class="back-link">← Volver al panel</a>
      <h1>Asistente SEO</h1>
      <p>Analizá títulos, meta descriptions, estructura de headings, densidad de keywords y legibilidad.</p>
    </section>
    ${data.message ? `<div class="alert ${data.isError ? 'error' : 'success'}">${escapeHtml(data.message)}</div>` : ''}

    <div class="card">
      <h2>Analizar borrador</h2>
      <form id="seo-analyze-form" method="GET" action="/admin/api/seo/analyze">
        <label>Borrador</label>
        <select name="draft_id" id="seo-draft-id" required>
          <option value="">Seleccionar...</option>
          ${draftOptions}
        </select>

        <label>Keyword principal</label>
        <input type="text" name="keyword" id="seo-keyword" placeholder="ej: tu producto o servicio principal">

        <label>Canal (opcional)</label>
        <select name="channel" id="seo-channel">
          <option value="">General / blog</option>
          <option value="blog">Blog</option>
          <option value="linkedin">LinkedIn</option>
          <option value="twitter">X / Twitter</option>
          <option value="facebook">Facebook</option>
          <option value="instagram">Instagram</option>
          <option value="bluesky">Bluesky</option>
          <option value="tiktok">TikTok</option>
          <option value="pinterest">Pinterest</option>
          <option value="email">Email</option>
        </select>

        <div class="actions">
          <button type="submit">Analizar</button>
          <button type="button" class="secondary" id="seo-save-btn" disabled>Guardar análisis</button>
        </div>
      </form>
    </div>

    <div class="card" id="seo-results" style="display:none;">
      <h2>Resultados <span id="seo-score-badge"></span></h2>
      <div class="grid" style="grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 16px;">
        <div class="seo-card"><strong>Score SEO</strong><span id="res-score">-</span></div>
        <div class="seo-card"><strong>Legibilidad</strong><span id="res-readability">-</span></div>
        <div class="seo-card"><strong>Título</strong><span id="res-title">-</span></div>
        <div class="seo-card"><strong>Meta</strong><span id="res-meta">-</span></div>
        <div class="seo-card"><strong>H1 / H2 / H3</strong><span id="res-headings">-</span></div>
        <div class="seo-card"><strong>Densidad keyword</strong><span id="res-density">-</span></div>
        <div class="seo-card"><strong>Enlaces int / ext</strong><span id="res-links">-</span></div>
        <div class="seo-card"><strong>Palabras</strong><span id="res-words">-</span></div>
      </div>

      <h3>Recomendaciones</h3>
      <ul id="res-recommendations" style="list-style:none; padding:0;"></ul>

      <h3>Sugerencias de keywords</h3>
      <div id="res-keywords"><p style="color:var(--muted)">Sin sugerencias. Configurá GSC o DataForSEO en <a href="/admin/seo-settings">SEO settings</a>.</p></div>
    </div>

    <script>
      (function(){
        function escapeHtml(str) {
          return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
        }

        const form = document.getElementById('seo-analyze-form');
        const saveBtn = document.getElementById('seo-save-btn');
        const results = document.getElementById('seo-results');
        let lastResult = null;

        form.addEventListener('submit', async function(e) {
          e.preventDefault();
          const params = new URLSearchParams(new FormData(form));
          const draftId = document.getElementById('seo-draft-id').value;
          if (!draftId) return;
          saveBtn.disabled = true;
          results.style.display = 'block';
          document.getElementById('seo-score-badge').innerHTML = '<span class="badge pending">Analizando...</span>';
          try {
            const res = await fetch('/admin/api/seo/analyze?' + params.toString());
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Error al analizar');
            lastResult = data.analysis;
            render(data.analysis);
            saveBtn.disabled = false;
          } catch (err) {
            document.getElementById('seo-score-badge').innerHTML = '<span class="badge error">Error</span>';
            document.getElementById('res-recommendations').innerHTML = '<li class="alert error">' + escapeHtml(err.message) + '</li>';
          }
        });

        function render(a) {
          // Build the score badge by replacing the placeholder 0 with the real score.
          var badge = document.createElement('span');
          badge.className = 'badge ' + (a.score >= 80 ? 'success' : a.score >= 50 ? 'warning' : 'error');
          badge.style.fontSize = '1.1rem';
          badge.textContent = a.score + '/100';
          document.getElementById('seo-score-badge').replaceChildren(badge);
          document.getElementById('res-score').textContent = a.score;
          document.getElementById('res-score').parentElement.className = 'seo-card ' + (a.score >= 80 ? 'ok' : a.score >= 50 ? 'warn' : 'bad');
          document.getElementById('res-readability').textContent = a.readabilityScore + '/100';
          document.getElementById('res-title').textContent = a.titleLength + ' chars';
          document.getElementById('res-title').parentElement.className = 'seo-card ' + (a.titleLength >= 50 && a.titleLength <= 60 ? 'ok' : 'warn');
          document.getElementById('res-meta').textContent = a.metaLength + ' chars';
          document.getElementById('res-meta').parentElement.className = 'seo-card ' + (a.metaLength >= 150 && a.metaLength <= 160 ? 'ok' : a.metaLength === 0 ? 'bad' : 'warn');
          document.getElementById('res-headings').textContent = a.h1Count + ' / ' + a.h2Count + ' / ' + a.h3Count;
          document.getElementById('res-headings').parentElement.className = 'seo-card ' + (a.h1Count === 1 ? 'ok' : 'warn');
          document.getElementById('res-density').textContent = a.keywordDensity + '%';
          document.getElementById('res-density').parentElement.className = 'seo-card ' + (a.keywordDensity >= 1 && a.keywordDensity <= 3 ? 'ok' : 'warn');
          document.getElementById('res-links').textContent = a.internalLinks + ' / ' + a.externalLinks;
          document.getElementById('res-words').textContent = a.wordCount;

          document.getElementById('res-recommendations').innerHTML = a.recommendations.length
            ? a.recommendations.map(r => '<li style="padding:6px 0; border-bottom:1px solid var(--border);"><label style="display:flex; gap:8px; align-items:flex-start; cursor:pointer;"><input type="checkbox"> <span>' + escapeHtml(r) + '</span></label></li>').join('')
            : '<li style="color:var(--muted)">No hay recomendaciones. ¡Excelente!</li>';

          if (a.keywordSuggestions && a.keywordSuggestions.length) {
            document.getElementById('res-keywords').innerHTML = '<ul style="list-style:none; padding:0;">' +
              a.keywordSuggestions.map(k => '<li style="padding:6px 0; border-bottom:1px solid var(--border);"><strong>' + escapeHtml(k.keyword) + '</strong> <span style="color:var(--muted); font-size:0.85rem;">' + (k.volume ? 'vol ' + k.volume : '') + (k.score ? ' · score ' + k.score : '') + ' · ' + escapeHtml(k.source) + '</span></li>').join('') +
              '</ul>';
          } else {
            document.getElementById('res-keywords').innerHTML = '<p style="color:var(--muted)">Sin sugerencias. Configurá GSC o DataForSEO en <a href="/admin/seo-settings">SEO settings</a>.</p>';
          }
        }

        saveBtn.addEventListener('click', async function() {
          if (!lastResult) return;
          const draftId = document.getElementById('seo-draft-id').value;
          const keyword = document.getElementById('seo-keyword').value;
          saveBtn.disabled = true;
          try {
            const res = await fetch('/admin/seo-assistant/save', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ draft_id: draftId, keyword, analysis: lastResult })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Error al guardar');
            alert('Análisis guardado.');
          } catch (err) {
            alert('Error al guardar: ' + err.message);
          } finally {
            saveBtn.disabled = false;
          }
        });
      })();
    </script>
  `, user);
}

/**
 * seoSettingsPage - Render the SEO settings/credentials form.
 * @param user - Current user (username and role).
 * @param data - Current SEO credentials and optional flash message.
 * @returns HTML string for the SEO settings page.
 */
export function seoSettingsPage(
  user: { username: string; role: string },
  data: SeoSettingsPageData
): string {
  const gscValue = data.gscServiceAccountJson || '';
  const gscSiteUrl = data.gscSiteUrl || '';
  const dataforseoLogin = data.dataforseoLogin || '';
  const dataforseoPassword = data.dataforseoPassword || '';
  const trendsKey = data.googleTrendsApiKey || '';

  // Show a masked placeholder if a secret is already stored.
  const passwordDisplay = dataforseoPassword ? '•'.repeat(24) : '';
  const gscDisplay = gscValue ? '•'.repeat(24) : '';
  const trendsDisplay = trendsKey ? '•'.repeat(24) : '';

  return layout('Configuración SEO', `
    <section class="hero">
      <a href="/admin/seo-assistant" class="back-link">← Asistente SEO</a>
      <h1>${serviceLogo('google-search-console', 26)}Configuración SEO</h1>
      <p>Conectá Google Search Console, DataForSEO y Google Trends para enriquecer el análisis.</p>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px;">
        <span style="color:var(--muted);font-size:0.85rem;">Integraciones:</span>
        ${serviceLogo('google-search-console', 18)}${serviceLogo('dataforseo', 18)}${serviceLogo('google-trends', 18)}
      </div>
    </section>
    ${data.message ? `<div class="alert ${data.isError ? 'error' : 'success'}">${escapeHtml(data.message)}</div>` : ''}

    <div class="card">
      <form method="POST" action="/admin/seo-settings/save">
        <h2>Google Search Console</h2>
        <p style="color:var(--muted); font-size:0.9rem;">Pegá el JSON completo de la cuenta de servicio. Se cifra antes de guardarse.</p>
        ${renderCredentialInput('Service account JSON', 'gsc_service_account_json', gscDisplay, 'textarea', '{ "type": "service_' + 'account", ... }')}
        ${renderCredentialInput('Site URL', 'gsc_site_url', gscSiteUrl, 'text', 'sc-domain:example.com o https://example.com/')}

        <h2>DataForSEO</h2>
        ${renderCredentialInput('Login', 'dataforseo_login', dataforseoLogin, 'text', 'usuario')}
        ${renderCredentialInput('Password', 'dataforseo_password', passwordDisplay, 'password', '••••••••')}

        <h2>Google Trends</h2>
        ${renderCredentialInput('API key', 'google_trends_api_key', trendsDisplay, 'password', 'opcional')}

        <div class="actions">
          <button type="submit">Guardar credenciales</button>
          <a href="/admin/seo-assistant"><button type="button" class="secondary">Volver</button></a>
        </div>
      </form>
    </div>
  `, user);
}

/**
 * renderSeoPanelInline - Render the inline SEO panel for the composer.
 * @param draftId - ID of the draft being edited.
 * @returns HTML string for the inline panel placeholder.
 */
export function renderSeoPanelInline(draftId: number): string {
  return `
    <div class="card" style="border-left: 4px solid var(--cyan);">
      <h2>SEO inteligente</h2>
      <div id="inline-seo-panel">
        <div style="display:flex; align-items:center; gap:12px; margin-bottom:12px; flex-wrap:wrap;">
          <label style="margin:0;">Keyword:</label>
          <input type="text" id="inline-seo-keyword" placeholder="keyword principal" style="max-width:260px;">
          <button type="button" id="inline-seo-analyze-btn" class="secondary">Analizar SEO</button>
        </div>
        <div id="inline-seo-result" style="min-height: 40px;"></div>
      </div>
    </div>
  `;
}

/**
 * SeoEditorPageData - Payload for the blog SEO editor page.
 */
export interface SeoEditorPageData {
  posts: { slug: string; title: string; draft: boolean; description: string }[];
  current?: {
    slug: string;
    title: string;
    description: string;
    seoTitle: string | null;
    canonicalUrl: string | null;
    ogImage: string | null;
    ogImageAlt: string | null;
    noIndex: boolean;
    heroImage: string | null;
    heroAlt: string | null;
  } | null;
  siteUrl: string;
  score?: import('./seo-assistant').BlogSeoScore | null;
  message?: string;
  isError?: boolean;
}

/**
 * seoEditorPage - Render the blog SEO editor with SERP preview and scoring.
 * @param user - Current user (username and role).
 * @param data - Post list, optional current post, site URL and score.
 * @returns HTML string for the SEO editor page.
 */
export function seoEditorPage(
  user: { username: string; role: string },
  data: SeoEditorPageData
): string {
  const siteUrl = (data.siteUrl || '').replace(/\/$/, '');

  if (!data.current) {
    const rows = data.posts.length
      ? data.posts.map(p => `
        <tr>
          <td><a href="/admin/seo-editor?slug=${encodeURIComponent(p.slug)}">${escapeHtml(p.title || p.slug)}</a></td>
          <td><code>${escapeHtml(p.slug)}</code></td>
          <td>${p.draft ? '<span class="badge pending">Borrador</span>' : '<span class="badge success">Publicado</span>'}</td>
          <td>${p.description ? `${p.description.length} chars` : '<span class="badge error">Sin meta</span>'}</td>
        </tr>`).join('')
      : '<tr><td colspan="4" style="color:var(--muted)">No hay posts en el blog todavía.</td></tr>';

    return layout('Editor SEO', `
      <section class="hero">
        <a href="/admin/blog" class="back-link">← Blog</a>
        <h1>Editor SEO</h1>
        <p>Optimizá título SERP, meta description, canonical, Open Graph y noIndex de cada post del blog.</p>
      </section>
      ${data.message ? `<div class="alert ${data.isError ? 'error' : 'success'}">${escapeHtml(data.message)}</div>` : ''}
      <div class="card">
        <table style="width:100%; border-collapse:collapse;">
          <thead>
            <tr style="text-align:left; border-bottom:2px solid var(--border);">
              <th style="padding:8px;">Título</th>
              <th style="padding:8px;">Slug</th>
              <th style="padding:8px;">Estado</th>
              <th style="padding:8px;">Meta description</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `, user);
  }

  const p = data.current;
  const esc = escapeHtml;
  const serpTitle = p.seoTitle || p.title;
  const canonical = p.canonicalUrl || (siteUrl ? `${siteUrl}/blog/${p.slug}` : '');
  const ogImage = p.ogImage || p.heroImage || '';
  const ogImageAlt = p.ogImageAlt || p.heroAlt || '';
  const score = data.score;

  const checkRows = score ? score.checks.map(c => `
    <tr>
      <td style="padding:6px 8px;">${esc(c.label)}</td>
      <td style="padding:6px 8px;">${c.ok ? '<span class="badge success">OK</span>' : '<span class="badge error">Mejorar</span>'}</td>
      <td style="padding:6px 8px; color:var(--muted);">${esc(c.detail)}</td>
    </tr>`).join('') : '';

  return layout('Editor SEO', `
    <section class="hero">
      <a href="/admin/seo-editor" class="back-link">← Todos los posts</a>
      <h1>Editor SEO</h1>
      <p><strong>${esc(p.title)}</strong> <code style="margin-left:8px;">${esc(p.slug)}</code></p>
    </section>
    ${data.message ? `<div class="alert ${data.isError ? 'error' : 'success'}">${escapeHtml(data.message)}</div>` : ''}

    <div style="display:grid; grid-template-columns: 1fr 1fr; gap:16px; align-items:start;">
      <div class="card">
        <h2>Metadatos SEO</h2>
        <form method="POST" action="/admin/seo-editor/save">
          <input type="hidden" name="slug" value="${esc(p.slug)}">

          <label for="seoTitle">Título SERP (Google)</label>
          <input type="text" id="seoTitle" name="seoTitle" value="${esc(p.seoTitle || '')}" maxlength="70" placeholder="Se muestra en los resultados de búsqueda">
          <small style="color:var(--muted);"><span id="cnt-title">0</span>/60 caracteres (ideal 50-60). Vacío = usa el título del post.</small>

          <label for="description" style="margin-top:12px;">Meta description</label>
          <textarea id="description" name="description" rows="3" maxlength="180">${esc(p.description)}</textarea>
          <small style="color:var(--muted);"><span id="cnt-meta">0</span>/160 caracteres (ideal 150-160, máx. 180 del sitio).</small>

          <label for="canonicalUrl" style="margin-top:12px;">URL canónica</label>
          <input type="url" id="canonicalUrl" name="canonicalUrl" value="${esc(p.canonicalUrl || '')}" placeholder="${esc(canonical)}">
          <small style="color:var(--muted);">Vacía = la URL propia del post.</small>

          <label for="ogImage" style="margin-top:12px;">Imagen Open Graph</label>
          <input type="text" id="ogImage" name="ogImage" value="${esc(p.ogImage || '')}" placeholder="${esc(ogImage)}">
          <small style="color:var(--muted);">Vacía = usa la imagen principal (hero) del post.</small>
          <div style="margin-top:8px;">
            <input type="file" id="ogImageFile" accept=".png,.jpg,.jpeg,.webp,.svg">
            <small id="ogUploadMsg" style="color:var(--muted); display:block; margin-top:4px;">O subí una imagen (PNG, JPG, WebP o SVG, máx. 2&nbsp;MB). Se guarda al subir, no al guardar el formulario.</small>
          </div>

          <label for="ogImageAlt" style="margin-top:12px;">Texto alternativo OG</label>
          <input type="text" id="ogImageAlt" name="ogImageAlt" value="${esc(p.ogImageAlt || '')}" placeholder="${esc(ogImageAlt)}">

          <label style="display:flex; align-items:center; gap:8px; margin-top:16px;">
            <input type="checkbox" id="noIndex" name="noIndex" value="1" ${p.noIndex ? 'checked' : ''}>
            <span><strong>noIndex</strong> — pedir a Google que NO indexe este post</span>
          </label>

          <div class="actions" style="margin-top:16px;">
            <button type="submit">Guardar SEO</button>
            <a href="/admin/blog/${esc(p.slug)}"><button type="button" class="secondary">Editar contenido →</button></a>
          </div>
        </form>
      </div>

      <div>
        <div class="card" style="background:#fff; border:1px solid var(--border);">
          <h2>Vista previa SERP</h2>
          <div style="font-family:arial,sans-serif; max-width:600px;">
            <div style="color:#202124; font-size:20px; line-height:1.3;" id="pv-title">${esc(serpTitle)}</div>
            <div style="color:#4d5156; font-size:12px; margin-top:2px;" id="pv-url">${esc(canonical || (siteUrl ? siteUrl + '/blog/' + p.slug : ''))}</div>
            <div style="color:#4d5156; font-size:14px; line-height:1.5; margin-top:4px;" id="pv-desc">${esc(p.description)}</div>
          </div>
          <hr style="border:none; border-top:1px solid var(--border); margin:16px 0;">
          <h3>Compartir en redes (OG)</h3>
          <div style="border:1px solid var(--border); border-radius:8px; overflow:hidden; max-width:400px;">
            <div style="background:var(--muted); color:#fff; aspect-ratio:1.91/1; display:flex; align-items:center; justify-content:center; font-size:0.8rem;" id="pv-og-placeholder">Sin imagen OG</div>
            <div style="padding:10px;">
              <div style="font-weight:600; font-size:0.95rem;" id="pv-og-title">${esc(serpTitle)}</div>
              <div style="color:var(--muted); font-size:0.8rem; text-transform:uppercase; margin-top:2px;" id="pv-og-site">${esc(siteUrl.replace(/^https?:\/\//, ''))}</div>
            </div>
          </div>
        </div>

        <div class="card" style="margin-top:16px;">
          <h2>Puntuación <span id="score-badge">${score ? scoreBadge(score.score) : '<span class="badge pending">Sin evaluar</span>'}</span></h2>
          <form id="score-form" style="display:flex; gap:8px; align-items:center; margin-bottom:12px; flex-wrap:wrap;">
            <input type="text" id="score-keyword" placeholder="keyword principal (opcional)" style="max-width:240px;">
            <button type="submit" class="secondary">Evaluar</button>
          </form>
          <div id="score-body">
            ${score ? `
              <table style="width:100%; border-collapse:collapse;">
                <tbody>${checkRows}</tbody>
              </table>
              ${score.recommendations.length ? `<h3 style="margin-top:12px;">Recomendaciones</h3><ul style="margin:0; padding-left:18px;">${score.recommendations.map(r => `<li style="padding:3px 0;">${esc(r)}</li>`).join('')}</ul>` : '<p style="color:var(--muted); margin-top:8px;">Sin recomendaciones. ¡Excelente!</p>'}
            ` : '<p style="color:var(--muted);">Presioná "Evaluar" para ver el estado SEO del post.</p>'}
          </div>
        </div>
      </div>
    </div>

    <script>
      (function(){
        function esc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;'); }

        var slug = ${JSON.stringify(p.slug).replace(/</g, '\\u003c')};
        var siteUrl = ${JSON.stringify(siteUrl).replace(/</g, '\\u003c')};
        var baseTitle = ${JSON.stringify(p.title).replace(/</g, '\\u003c')};
        var heroImage = ${JSON.stringify(ogImage).replace(/</g, '\\u003c')};

        function updCounters(){
          var t = document.getElementById('seoTitle').value || baseTitle;
          var m = document.getElementById('description').value;
          document.getElementById('cnt-title').textContent = t.length;
          document.getElementById('cnt-title').style.color = (t.length >= 50 && t.length <= 60) ? 'green' : (t.length > 60 ? 'red' : 'orange');
          document.getElementById('cnt-meta').textContent = m.length;
          document.getElementById('cnt-meta').style.color = (m.length >= 150 && m.length <= 160) ? 'green' : (m.length > 180 || m.length === 0 ? 'red' : 'orange');
          // SERP preview
          document.getElementById('pv-title').textContent = t;
          var canon = document.getElementById('canonicalUrl').value.trim() || (siteUrl ? siteUrl + '/blog/' + slug : '');
          document.getElementById('pv-url').textContent = canon;
          document.getElementById('pv-desc').textContent = m;
          document.getElementById('pv-og-title').textContent = t;
          document.getElementById('pv-og-site').textContent = siteUrl.replace(/^https?:\\/\\//, '');
        }

        ['seoTitle','description','canonicalUrl'].forEach(function(id){
          document.getElementById(id).addEventListener('input', updCounters);
        });
        updCounters();

        // CW-167: subida de imagen OG (kind 'og', 2 MB máx.). Al subir ok,
        // completa el campo ogImage con la ruta pública devuelta.
        document.getElementById('ogImageFile').addEventListener('change', async function(){
          var msg = document.getElementById('ogUploadMsg');
          var file = this.files && this.files[0];
          if (!file) return;
          msg.textContent = 'Subiendo...';
          msg.style.color = 'var(--muted)';
          try {
            var fd = new FormData();
            fd.append('kind', 'og');
            fd.append('file', file);
            var res = await fetch('/admin/upload/image', { method: 'POST', body: fd });
            var j = await res.json();
            if (!res.ok || !j.ok) throw new Error(j.error || 'Error al subir la imagen');
            document.getElementById('ogImage').value = j.path;
            msg.textContent = 'Imagen subida: ' + j.path + ' — guardá el formulario para aplicarla.';
            msg.style.color = 'green';
            updCounters();
          } catch (err) {
            msg.textContent = err.message;
            msg.style.color = 'red';
          }
          this.value = '';
        });

        document.getElementById('score-form').addEventListener('submit', async function(e){
          e.preventDefault();
          var body = {
            slug: slug,
            seoTitle: document.getElementById('seoTitle').value,
            description: document.getElementById('description').value,
            canonicalUrl: document.getElementById('canonicalUrl').value,
            ogImage: document.getElementById('ogImage').value,
            noIndex: document.getElementById('noIndex').checked,
            keyword: document.getElementById('score-keyword').value,
          };
          var badge = document.getElementById('score-badge');
          badge.innerHTML = '<span class="badge pending">Evaluando...</span>';
          try {
            var res = await fetch('/admin/api/seo-editor/score', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body)
            });
            var data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Error al evaluar');
            var s = data.score;
            var cls = s.score >= 80 ? 'success' : s.score >= 50 ? 'warning' : 'error';
            badge.innerHTML = '<span class="badge ' + cls + '" style="font-size:1.1rem;">' + s.score + '/100</span>';
            var rows = s.checks.map(function(c){
              return '<tr><td style="padding:6px 8px;">' + esc(c.label) + '</td><td style="padding:6px 8px;">' +
                (c.ok ? '<span class="badge success">OK</span>' : '<span class="badge error">Mejorar</span>') +
                '</td><td style="padding:6px 8px; color:var(--muted);">' + esc(c.detail) + '</td></tr>';
            }).join('');
            var recs = s.recommendations.length
              ? '<h3 style="margin-top:12px;">Recomendaciones</h3><ul style="margin:0; padding-left:18px;">' + s.recommendations.map(function(r){ return '<li style="padding:3px 0;">' + esc(r) + '</li>'; }).join('') + '</ul>'
              : '<p style="color:var(--muted); margin-top:8px;">Sin recomendaciones. ¡Excelente!</p>';
            document.getElementById('score-body').innerHTML = '<table style="width:100%; border-collapse:collapse;"><tbody>' + rows + '</tbody></table>' + recs;
          } catch (err) {
            badge.innerHTML = '<span class="badge error">Error</span>';
            document.getElementById('score-body').innerHTML = '<div class="alert error">' + esc(err.message) + '</div>';
          }
        });
      })();
    </script>
  `, user);
}
