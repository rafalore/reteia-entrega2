/**
 * plagiarism-views.ts - Plagiarism / originality UI rendering
 *
 * Builds HTML badges, composer panels, modal dialogs, detail pages and
 * provider settings for the originality checker. Keeps the UI layer separate
 * from the scoring and provider logic in ./plagiarism.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { layout, escapeHtml, backButton, serviceLogo } from './views';
import type { PlagiarismResult, PlagiarismCheckRow, PlagiarismSettings } from './plagiarism';

/**
 * plagiarismBadge - Render a colored badge from a similarity score.
 * @param score - Similarity percentage (0-100).
 * @returns HTML span element string with appropriate CSS class.
 */
export function plagiarismBadge(score: number): string {
  // Thresholds chosen to match UI semantics: high risk, needs review, or original.
  const cls = score >= 70 ? 'error' : score >= 40 ? 'warning' : 'success';
  const label = score >= 70 ? 'Alta similitud' : score >= 40 ? 'Revisar' : 'Original';
  return `<span class="badge ${cls}">${label} · ${score}%</span>`;
}

/**
 * plagiarismComposerPanel - Render the composer-side originality panel.
 * @param draftId - ID of the draft being edited.
 * @param latest - Most recent plagiarism check row, or null if none.
 * @param canCheck - Whether the current user may trigger a check.
 * @returns HTML string for the originality panel card.
 */
export function plagiarismComposerPanel(
  draftId: number,
  latest: PlagiarismCheckRow | null,
  canCheck: boolean,
): string {
  const score = latest?.score ?? null;
  return `
    <div class="card composer-panel" id="plagiarism-panel" data-draft-id="${draftId}" style="border-left:4px solid var(--purple);">
      <h2>${serviceLogo('copyleaks', 22)}Originalidad</h2>
      <p style="color:var(--muted);font-size:0.85rem;margin-top:-8px;margin-bottom:12px;">Verificá la originalidad antes de publicar. Se comparan embeddings locales, contexto del sitio y fuentes web.</p>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div>
          ${score !== null ? plagiarismBadge(score) : '<span class="badge default">Sin verificar</span>'}
          <p style="color:var(--muted);font-size:0.85rem;margin:6px 0 0;">
            ${latest ? `Última verificación: ${new Date(latest.created_at).toLocaleString('es-AR')}` : 'Verificá la originalidad antes de publicar.'}
          </p>
        </div>
        ${canCheck ? `
          <form method="POST" action="/admin/plagiarism/check" style="display:inline;">
            <input type="hidden" name="draft_id" value="${draftId}">
            <button type="submit">Verificar originalidad</button>
          </form>
        ` : '<span style="color:var(--muted);font-size:0.85rem;">Sin permiso</span>'}
      </div>
      ${latest ? `
        <div style="margin-top:12px;">
          <a href="/admin/plagiarism/${draftId}">Ver detalle y fuentes →</a>
        </div>
      ` : ''}
    </div>
  `;
}

/**
 * plagiarismModal - Render a modal dialog with plagiarism details.
 * @param draftId - ID of the draft being reviewed.
 * @param result - Full plagiarism result including matches and sources.
 * @returns HTML string for the modal overlay.
 */
export function plagiarismModal(draftId: number, result: PlagiarismResult): string {
  const sourcesList = result.sources.length
    ? `<ul style="padding-left:18px;">${result.sources.map(s => `
        <li style="margin-bottom:8px;">
          <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.title || s.url)}</a>
          ${s.snippet ? `<br><small style="color:var(--muted)">${escapeHtml(s.snippet)}</small>` : ''}
        </li>
      `).join('')}</ul>`
    : '<p style="color:var(--muted)">No se encontraron fuentes externas.</p>';

  const matchesList = result.matches.length
    ? `<div style="max-height:260px;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:12px;">
        ${result.matches.map((m, i) => `
          <div style="padding:8px 0;border-bottom:1px solid var(--border);${i === result.matches.length - 1 ? 'border-bottom:none;' : ''}">
            <span class="badge ${m.similarity >= 0.8 ? 'error' : 'warning'}">${Math.round(m.similarity * 100)}%</span>
            <span style="color:var(--muted);font-size:0.8rem;">${escapeHtml(m.source || 'desconocido')}</span>
            <p style="margin:4px 0 0;font-size:0.9rem;">${escapeHtml(m.text)}</p>
          </div>
        `).join('')}
      </div>`
    : '<p style="color:var(--muted)">No se detectaron coincidencias significativas.</p>';

  return `
    <div class="modal-overlay" id="plagiarism-modal" style="display:flex;position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:1000;align-items:center;justify-content:center;padding:16px;" data-action="modal-dismiss" data-target="#plagiarism-modal">
      <div class="modal" style="background:var(--card);border-radius:12px;max-width:720px;width:100%;max-height:90vh;overflow:auto;padding:24px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
          <h2 style="margin:0;">Resultado de originalidad · Borrador #${draftId}</h2>
          <button type="button" class="secondary" data-action="modal-remove" data-target="#plagiarism-modal">Cerrar</button>
        </div>
        <p style="font-size:1.1rem;">Score: ${plagiarismBadge(result.score)} · Provider: <code>${escapeHtml(result.provider)}</code></p>
        <h3>Coincidencias</h3>
        ${matchesList}
        <h3 style="margin-top:18px;">Fuentes</h3>
        ${sourcesList}
        <div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap;">
          <form method="POST" action="/admin/plagiarism/check">
            <input type="hidden" name="draft_id" value="${draftId}">
            <button type="submit">Reverificar</button>
          </form>
          <button type="button" class="secondary" data-action="modal-remove" data-target="#plagiarism-modal">Volver al editor</button>
        </div>
      </div>
    </div>
  `;
}

/**
 * plagiarismDetailPage - Render the full originality detail page.
 * @param user - Current user (username and role).
 * @param draftId - ID of the draft being reviewed.
 * @param result - Most recent plagiarism result.
 * @param checks - Historical plagiarism checks for this draft.
 * @param message - Optional flash message to display.
 * @param isError - Whether the flash message is an error.
 * @returns HTML string for the detail page.
 */
export function plagiarismDetailPage(
  user: { username: string; role: string },
  draftId: number,
  result: PlagiarismResult,
  checks: PlagiarismCheckRow[],
  message?: string,
  isError = false,
): string {
  const historyRows = checks.map(c => `
    <tr>
      <td>${new Date(c.created_at).toLocaleString('es-AR')}</td>
      <td>${plagiarismBadge(c.score)}</td>
      <td><code>${escapeHtml(c.provider)}</code></td>
      <td>${c.matches.length}</td>
      <td>${c.sources.length}</td>
    </tr>
  `).join('');

  return layout(`Originalidad · Borrador #${draftId}`, `
    <section class="hero">
      ${backButton(`/admin/review/${draftId}`, 'Volver al borrador')}
      <h1>Verificación de originalidad</h1>
      <p>Borrador #${draftId} · Score actual: ${plagiarismBadge(result.score)}</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <h2>Resultado más reciente</h2>
      <p>Provider: <code>${escapeHtml(result.provider)}</code></p>
      ${plagiarismModal(draftId, result)}
    </div>
    <div class="card">
      <h2>Historial</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Fecha</th><th>Score</th><th>Provider</th><th>Matches</th><th>Fuentes</th></tr></thead>
          <tbody>${historyRows || '<tr><td colspan="5">Sin historial.</td></tr>'}</tbody>
        </table>
      </div>
    </div>
  `, user);
}

/**
 * plagiarismSettingsPage - Render the plagiarism provider settings form.
 * @param user - Current user (username and role).
 * @param settings - Current plagiarism settings.
 * @param message - Optional flash message to display.
 * @param isError - Whether the flash message is an error.
 * @returns HTML string for the plagiarism settings page.
 */
export function plagiarismSettingsPage(
  user: { username: string; role: string },
  settings: PlagiarismSettings,
  message?: string,
  isError = false,
): string {
  const providers = [
    { value: 'local', label: 'Local (embeddings)' },
    { value: 'duckduckgo', label: 'DuckDuckGo Lite' },
    { value: 'searxng', label: 'SearxNG self-hosted' },
    { value: 'copyleaks', label: 'Copyleaks API' },
  ];
  const providerOptions = providers.map(p => `
    <option value="${p.value}" ${settings.default_provider === p.value ? 'selected' : ''}>${escapeHtml(p.label)}</option>
  `).join('');

  return layout('Configuración de originalidad', `
    <section class="hero">
      ${backButton('/admin/settings', 'Volver a configuración')}
      <h1>${serviceLogo('copyleaks', 28)}Verificación de originalidad</h1>
      <p>Configurá los proveedores de búsqueda web y el fallback pago Copyleaks.</p>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px;">
        <span style="color:var(--muted);font-size:0.85rem;">Soportado:</span>
        ${serviceLogo('searxng', 18)}${serviceLogo('duckduckgo', 18)}${serviceLogo('copyleaks', 18)}
      </div>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="POST" action="/admin/settings/content-providers/plagiarism/save">
        <label>Activar verificación</label>
        <select name="enabled">
          <option value="true" ${settings.enabled ? 'selected' : ''}>Sí</option>
          <option value="false" ${!settings.enabled ? 'selected' : ''}>No</option>
        </select>

        <label>Provider por defecto</label>
        <select name="default_provider">${providerOptions}</select>

        <label>URL SearxNG (self-hosted)</label>
        <input type="url" name="searxng_url" value="${escapeHtml(settings.searxng_url)}" placeholder="https://searx.example.com">

        <label>Endpoint Copyleaks</label>
        <input type="url" name="copyleaks_endpoint" value="${escapeHtml(settings.copyleaks_endpoint)}" placeholder="https://api.copyleaks.com/v2">

        <label>API key Copyleaks (se cifra en la base de datos)</label>
        <!-- Mask the stored key to avoid leaking it back to the browser. -->
        <input type="password" name="copyleaks_api_key" value="${escapeHtml(settings.copyleaks_api_key ? '••••••••' : '')}" placeholder="Dejar en blanco para mantener el actual">

        <div class="actions">
          <button type="submit">Guardar</button>
        </div>
      </form>
    </div>
    <div class="card">
      <h2>Documentación</h2>
      <p><a href="/admin/help/plagiarism" target="_blank">Guía de verificación de originalidad →</a></p>
    </div>
  `, user);
}
