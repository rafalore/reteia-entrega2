/**
 * ai-writers-views.ts - AI writer connector UI rendering (CW-22)
 *
 * Builds the settings page for the AI writer connectors: one card per
 * provider with its feature flag, encrypted API key form, connection test,
 * and draft generation form. Manual connectors get a packaged prompt with a
 * paste-back textarea instead of a live API call.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { layout, escapeHtml, backButton } from './views';
import {
  AI_WRITERS,
  AI_WRITER_IDS,
  type AiWriterDef,
  type AiWriterId,
  type AiWriterSettings,
  type ManualPromptPackage,
} from './ai-writers';

/**
 * statusBadge - Enabled/disabled badge for a connector card.
 */
function statusBadge(enabled: boolean): string {
  return `<span class="badge ${enabled ? 'success' : 'default'}">${enabled ? 'Activo' : 'Inactivo'}</span>`;
}

/**
 * modeBadge - Distinguishes real API integrations from manual connectors.
 */
function modeBadge(def: AiWriterDef): string {
  return def.mode === 'api'
    ? '<span class="badge success">API</span>'
    : '<span class="badge warning">Manual</span>';
}

/**
 * connectorExtraFields - Provider-specific configuration inputs.
 *
 * Writesonic needs its content type path segment, Copy.ai its workflow id,
 * and Simplified its ai_writer template; other connectors have no extras.
 */
function connectorExtraFields(def: AiWriterDef, settings: AiWriterSettings): string {
  switch (def.id) {
    case 'writesonic':
      return `
        <label>Content Type</label>
        <input type="text" name="content_type" value="${escapeHtml(settings.contentType)}" placeholder="paragraph-writer">
        <p style="color:var(--muted);font-size:0.85rem;">Segmento del endpoint <code>/v2/business/content/{contentType}</code> (ej. paragraph-writer, article-writer).</p>
      `;
    case 'copyai':
      return `
        <label>Workflow ID</label>
        <input type="text" name="workflow_id" value="${escapeHtml(settings.workflowId)}" placeholder="WFCG-...">
        <p style="color:var(--muted);font-size:0.85rem;">ID del workflow publicado como API en Copy.ai (pestaña API del workflow).</p>
      `;
    case 'simplified':
      return `
        <label>Plantilla AI Writer</label>
        <select name="template">
          <option value="article-writer" ${settings.template === 'article-writer' ? 'selected' : ''}>article-writer</option>
          <option value="blog-generator" ${settings.template === 'blog-generator' ? 'selected' : ''}>blog-generator</option>
          <option value="freestyle" ${settings.template === 'freestyle' ? 'selected' : ''}>freestyle</option>
        </select>
      `;
    default:
      return '';
  }
}

/**
 * connectorCard - Render the full card for one connector.
 *
 * Every card carries: status/mode badges, blurb, a config form (flag + key +
 * extras), a connection test button, and — when enabled — a draft generation
 * form. Manual connectors label the button "Preparar prompt" since no remote
 * call happens.
 */
export function connectorCard(def: AiWriterDef, settings: AiWriterSettings): string {
  const hasKey = Boolean(settings.apiKey);
  const generateForm = settings.enabled
    ? `
      <hr style="border:none;border-top:1px solid var(--border);margin:16px 0;">
      <form method="POST" action="/admin/settings/content-providers/ai-writers/generate">
        <input type="hidden" name="writer" value="${def.id}">
        <label>Tema</label>
        <input type="text" name="topic" required placeholder="Fibra óptica para empresas">
        <label>Descripción / contexto</label>
        <textarea name="description" rows="3" placeholder="De qué trata el borrador, público objetivo, puntos clave."></textarea>
        <label>Tono (opcional)</label>
        <input type="text" name="tone" placeholder="profesional, cercano, persuasivo...">
        <label>Palabras clave (opcional, separadas por comas)</label>
        <input type="text" name="keywords" placeholder="fibra óptica, empresas, conectividad">
        <div class="actions">
          <button type="submit">${def.mode === 'api' ? 'Generar borrador' : 'Preparar prompt'}</button>
        </div>
        <p style="color:var(--muted);font-size:0.85rem;">El resultado entra como borrador <strong>pendiente de revisión</strong>: nada se publica sin aprobación humana.</p>
      </form>
    `
    : '';

  const manualNote = def.mode === 'manual'
    ? `<p style="color:var(--muted);font-size:0.85rem;">⚠️ ${escapeHtml(def.manualReason || '')}</p>`
    : '';

  return `
    <div class="card" id="writer-${def.id}">
      <h2>${escapeHtml(def.name)} ${statusBadge(settings.enabled)} ${modeBadge(def)}</h2>
      <p style="color:var(--muted)">${escapeHtml(def.blurb)}</p>
      ${manualNote}
      <form method="POST" action="/admin/settings/content-providers/ai-writers/save">
        <input type="hidden" name="writer" value="${def.id}">
        <label>Estado</label>
        <select name="enabled">
          <option value="true" ${settings.enabled ? 'selected' : ''}>Activado</option>
          <option value="false" ${!settings.enabled ? 'selected' : ''}>Desactivado</option>
        </select>
        ${def.mode === 'api' ? `
          <label>API key (se cifra en la base de datos)</label>
          <input type="password" name="api_key" value="${escapeHtml(hasKey ? '••••••••' : '')}" placeholder="Dejar en blanco para mantener la actual" autocomplete="new-password">
        ` : ''}
        ${connectorExtraFields(def, settings)}
        <div class="actions">
          <button type="submit">Guardar</button>
        </div>
      </form>
      ${def.mode === 'api' ? `
      <form method="POST" action="/admin/settings/content-providers/ai-writers/test" style="margin-top:10px;">
        <input type="hidden" name="writer" value="${def.id}">
        <button type="submit" class="secondary">Probar conexión</button>
      </form>
      ` : ''}
      ${generateForm}
    </div>
  `;
}

/**
 * manualPackageCard - Render the packaged prompt for a manual connector.
 *
 * Shown after the user submits the generation form on a manual connector:
 * instructions, the ready-to-paste prompt, and a textarea to paste the
 * provider's output back into the draft flow.
 */
export function manualPackageCard(def: AiWriterDef, pkg: ManualPromptPackage): string {
  return `
    <div class="card" style="border-left:4px solid var(--warning);">
      <h2>${escapeHtml(def.name)} · Prompt empaquetado</h2>
      <p style="color:var(--muted);font-size:0.85rem;">${escapeHtml(def.manualReason || '')}</p>
      <h3>Instrucciones</h3>
      <ol style="padding-left:20px;color:var(--muted);">
        ${pkg.instructions.map(i => `<li style="margin-bottom:6px;">${escapeHtml(i)}</li>`).join('')}
      </ol>
      <h3>Prompt para copiar</h3>
      <pre style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:14px;white-space:pre-wrap;">${escapeHtml(pkg.prompt)}</pre>
      <form method="POST" action="/admin/settings/content-providers/ai-writers/manual-draft">
        <input type="hidden" name="writer" value="${def.id}">
        <label>Título del borrador</label>
        <input type="text" name="title" value="${escapeHtml(pkg.title)}" required>
        <label>Texto generado (pegado desde ${escapeHtml(def.name)})</label>
        <textarea name="content" rows="10" required placeholder="Pegá acá el texto que generaste..."></textarea>
        <div class="actions">
          <button type="submit">Guardar como borrador pendiente</button>
        </div>
      </form>
    </div>
  `;
}

/**
 * AiWritersPageOptions - Inputs for the settings page render.
 */
export interface AiWritersPageOptions {
  message?: string;
  isError?: boolean;
  /** Set when a manual connector just produced its prompt package. */
  manual?: { id: AiWriterId; pkg: ManualPromptPackage };
}

/**
 * aiWritersSettingsPage - Render the AI writers settings page.
 * @param user - Current user (username and role).
 * @param opts - Flash message and optional manual prompt package.
 * @returns HTML string for the settings page.
 */
export function aiWritersSettingsPage(
  user: { username: string; role: string },
  getSettings: (id: AiWriterId) => AiWriterSettings,
  opts: AiWritersPageOptions = {},
): string {
  const cards = AI_WRITER_IDS.map(id => connectorCard(AI_WRITERS[id], getSettings(id))).join('\n');
  const manualCard = opts.manual
    ? manualPackageCard(AI_WRITERS[opts.manual.id], opts.manual.pkg)
    : '';

  return layout('Escritores IA', `
    <section class="hero">
      ${backButton('/admin/settings/content-providers', 'Volver a proveedores')}
      <h1>Escritores IA</h1>
      <p>Conectores de terceros para redactar borradores. Cada conector tiene su flag ON/OFF (todo desactivado por defecto) y cada borrador generado entra a la cola de revisión humana.</p>
    </section>
    ${opts.message ? `<div class="alert ${opts.isError ? 'error' : 'success'}">${escapeHtml(opts.message)}</div>` : ''}
    ${manualCard}
    <div class="grid" style="grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px;">
      ${cards}
    </div>
    <div class="card">
      <h2>Documentación</h2>
      <p style="color:var(--muted);font-size:0.85rem;">Guías por conector:</p>
      <ul style="padding-left:18px;">
        ${AI_WRITER_IDS.map(id => `<li><a href="/admin/help/${AI_WRITERS[id].id}" target="_blank">${escapeHtml(AI_WRITERS[id].name)} →</a></li>`).join('')}
      </ul>
    </div>
  `, user);
}
