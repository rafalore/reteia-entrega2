/**
 * connectors-views.ts - Knowledge connectors admin UI (ABM page).
 *
 * Renders the connectors page: an educational empty state, a table of existing
 * connectors with friendly status badges and per-row Sync/Test/Delete actions,
 * and a creation form whose config fields switch with the selected connector
 * type. Talks to the REST API under /admin/api/knowledge/connectors.
 *
 * All user-facing copy is Spanish; code and comments are English. Server-rendered
 * HTML with a vanilla JS inline script, following the same conventions as
 * knowledge/views.ts (layout/escapeHtml from views.ts, icons from icons.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { layout, escapeHtml, backButton } from '../views';
import { icon } from '../icons';
import { infoBox } from '../wizard-framework';
import type { KnowledgeConnector } from '../db';

/** Friendly Spanish labels for connector types. */
const CONNECTOR_TYPE_LABELS: Record<KnowledgeConnector['type'], string> = {
  database: 'Base de datos',
  gdrive: 'Google Drive',
  mcp: 'Servidor MCP',
};

/** Short, plain-words description of what each connector type does. */
const CONNECTOR_TYPE_DESCRIPTIONS: Record<KnowledgeConnector['type'], string> = {
  database: 'Lee una base de datos SQLite que tengas en este servidor y aprende lo que hay en sus tablas.',
  gdrive: 'Lee archivos de una carpeta de Google Drive: textos, planillas CSV, PDF, Word y Google Docs.',
  mcp: 'Se conecta a un servidor MCP (una fuente de datos para IAs) y lee los recursos que publica.',
};

/**
 * connectorStatusBadge - Render a status badge plus the visible error message
 * when the last sync failed.
 */
function connectorStatusBadge(connector: KnowledgeConnector): string {
  if (connector.status === 'ready') {
    return `<span class="badge approved">Listo</span>`;
  }
  if (connector.status === 'error') {
    return `
      <span class="badge rejected">Con error</span>
      <div style="color:var(--danger);font-size:0.8rem;margin-top:4px;">${escapeHtml(connector.last_error || 'La última sincronización falló.')}</div>
    `;
  }
  return `<span class="badge pending">Sin sincronizar</span>`;
}

/**
 * connectorRow - Render one connector table row.
 */
function connectorRow(connector: KnowledgeConnector): string {
  const lastSync = connector.last_sync_at
    ? escapeHtml(new Date(connector.last_sync_at).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }))
    : '<span style="color:var(--muted);">Todavía no</span>';
  return `
    <tr data-connector-row="${connector.id}">
      <td><strong>${escapeHtml(connector.name)}</strong></td>
      <td><span class="badge default">${escapeHtml(CONNECTOR_TYPE_LABELS[connector.type])}</span></td>
      <td data-status-cell>${connectorStatusBadge(connector)}</td>
      <td data-sync-cell>${lastSync}</td>
      <td style="white-space:nowrap;">
        <button type="button" class="secondary" data-action="sync" data-id="${connector.id}" title="Traer la información ahora">Sincronizar</button>
        <button type="button" class="secondary" data-action="test" data-id="${connector.id}" title="Comprobar la conexión sin guardar nada">Test</button>
        <button type="button" class="danger" data-action="delete" data-id="${connector.id}" data-name="${escapeHtml(connector.name)}" title="Borrar el conector y sus fuentes">Borrar</button>
      </td>
    </tr>
  `;
}

/**
 * emptyState - Educational first-run panel shown when there are no connectors.
 */
function emptyState(): string {
  return `
    <section class="card" style="margin-top:24px;" aria-labelledby="kc-h-empty">
      <h2 id="kc-h-empty">Conectá tu primera fuente externa en 2 minutos</h2>
      <p style="color:var(--muted);">
        Los conectores traen información que ya existe en otros lugares para que la IA de tu marca la use
        al escribir contenido. Elegí una opción de abajo, completá sus datos y tocá <strong>Crear conector</strong>.
        Después podés tocar <strong>Sincronizar</strong> cuando quieras actualizarla.
      </p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-top:14px;">
        ${(Object.keys(CONNECTOR_TYPE_LABELS) as KnowledgeConnector['type'][]).map((type) => `
          <div style="border:1px solid var(--border);border-radius:10px;padding:14px;background:var(--bg2);">
            <strong>${escapeHtml(CONNECTOR_TYPE_LABELS[type])}</strong>
            <p style="color:var(--muted);font-size:0.85rem;margin:6px 0 0;">${escapeHtml(CONNECTOR_TYPE_DESCRIPTIONS[type])}</p>
          </div>
        `).join('')}
      </div>
    </section>
  `;
}

/**
 * connectorsTable - Render the connectors table.
 */
function connectorsTable(connectors: KnowledgeConnector[]): string {
  return `
    <section class="card" style="margin-top:24px;" aria-labelledby="kc-h-list">
      <h2 id="kc-h-list">Tus conectores <span class="badge default">${connectors.length}</span></h2>
      <p style="color:var(--muted);">Cada sincronización reemplaza las fuentes anteriores del conector: tu base de conocimiento queda siempre actualizada, sin duplicados.</p>
      <div class="table-wrap"><table>
        <thead>
          <tr><th>Nombre</th><th>Tipo</th><th>Estado</th><th>Última sincronización</th><th>Acciones</th></tr>
        </thead>
        <tbody>
          ${connectors.map(connectorRow).join('')}
        </tbody>
      </table></div>
    </section>
  `;
}

/**
 * createForm - Render the creation form with per-type config field groups.
 */
function createForm(): string {
  return `
    <section class="card" style="margin-top:24px;" aria-labelledby="kc-h-create">
      <h2 id="kc-h-create">Crear conector</h2>
      <p style="color:var(--muted);">Contanos de dónde salen los datos. Los datos de conexión (claves, rutas) quedan guardados en este servidor y no se muestran nunca.</p>

      <form id="kc-create-form">
        <div class="kb-field">
          <label for="kc-type">¿De dónde querés traer la información?</label>
          <select id="kc-type" style="width:100%;">
            ${(Object.keys(CONNECTOR_TYPE_LABELS) as KnowledgeConnector['type'][]).map((type) => `
              <option value="${type}">${escapeHtml(CONNECTOR_TYPE_LABELS[type])}</option>
            `).join('')}
          </select>
          <p id="kc-type-help" style="color:var(--muted);font-size:0.85rem;margin:8px 0 0;"></p>
        </div>

        <div class="kb-field" style="margin-top:14px;">
          <label for="kc-name">Nombre del conector</label>
          <input type="text" id="kc-name" placeholder="Ej: Base de clientes, Drive de marketing…" style="width:100%;">
          <p style="color:var(--muted);font-size:0.85rem;margin:8px 0 0;">Un nombre que te diga qué es, para reconocerlo en la lista.</p>
        </div>

        <div class="kc-config-group" data-config-for="database" style="margin-top:14px;">
          <div class="kb-field">
            <label for="kc-db-path">Ruta del archivo .db</label>
            <input type="text" id="kc-db-path" placeholder="/home/usuario/datos/mibase.db" style="width:100%;">
            <p style="color:var(--muted);font-size:0.85rem;margin:8px 0 0;">La ubicación completa del archivo SQLite en este servidor. Hoy solo se soportan bases SQLite; Postgres y MySQL vienen después.</p>
          </div>
        </div>

        <div class="kc-config-group" data-config-for="gdrive" style="margin-top:14px;display:none;">
          <div class="kb-field">
            <label for="kc-gd-key">API key de Google</label>
            <input type="password" id="kc-gd-key" placeholder="AIza…" style="width:100%;" autocomplete="off">
            <p style="color:var(--muted);font-size:0.85rem;margin:8px 0 0;">La clave que identifica a este panel ante Google. Si no tenés una, la guía (abajo a la derecha) te muestra cómo crearla en 5 minutos.</p>
          </div>
          <div class="kb-field" style="margin-top:12px;">
            <label for="kc-gd-folder">ID de la carpeta de Drive <span style="font-weight:normal;color:var(--muted);">(opcional)</span></label>
            <input type="text" id="kc-gd-folder" placeholder="1a2B3c…" style="width:100%;">
            <p style="color:var(--muted);font-size:0.85rem;margin:8px 0 0;">Si la dejás vacía, lee los archivos que la API key puede ver. Si querés una carpeta puntual, pegá su ID (lo que va después de <em>folders/</em> en la URL).</p>
          </div>
        </div>

        <div class="kc-config-group" data-config-for="mcp" style="margin-top:14px;display:none;">
          <div class="kb-field">
            <label for="kc-mcp-url">URL del servidor MCP</label>
            <input type="url" id="kc-mcp-url" placeholder="https://mis-datos.example.com/mcp" style="width:100%;">
            <p style="color:var(--muted);font-size:0.85rem;margin:8px 0 0;">La dirección donde escucha el servidor MCP. Ejemplo: <em>https://datos.miempresa.com/mcp</em>.</p>
          </div>
          <div class="kb-field" style="margin-top:12px;">
            <label for="kc-mcp-key">API key del servidor <span style="font-weight:normal;color:var(--muted);">(opcional)</span></label>
            <input type="password" id="kc-mcp-key" placeholder="Solo si el servidor la pide" style="width:100%;" autocomplete="off">
            <p style="color:var(--muted);font-size:0.85rem;margin:8px 0 0;">Algunos servidores MCP piden una clave; otros no. Si no estás seguro, dejalo vacío y usá el botón Test.</p>
          </div>
        </div>

        <div class="actions" style="margin-top:18px;">
          <button type="submit">Crear conector</button>
        </div>
      </form>
    </section>
  `;
}

/**
 * connectorsPageScript - Vanilla JS wiring the page to the connectors API.
 */
function connectorsPageScript(): string {
  const typeDescriptions = JSON.stringify(CONNECTOR_TYPE_DESCRIPTIONS);
  return `
    <script>
      (function() {
        var API = '/admin/api/knowledge/connectors';
        var TYPE_DESCRIPTIONS = ${typeDescriptions};
        var toastEl = document.getElementById('kc-toast');
        var typeSelect = document.getElementById('kc-type');
        var typeHelp = document.getElementById('kc-type-help');

        function esc(s) {
          return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        }

        function toast(kind, message) {
          toastEl.className = 'alert ' + kind;
          toastEl.style.display = 'block';
          toastEl.textContent = message;
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }

        function syncCellHtml(dateStr) {
          if (!dateStr) return '<span style="color:var(--muted);">Todavía no</span>';
          var d = new Date(dateStr);
          return esc(d.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }));
        }

        function statusCellHtml(status, lastError) {
          if (status === 'ready') return '<span class="badge approved">Listo</span>';
          if (status === 'error') {
            return '<span class="badge rejected">Con error</span>' +
              '<div style="color:var(--danger);font-size:0.8rem;margin-top:4px;">' + esc(lastError || 'La última sincronización falló.') + '</div>';
          }
          return '<span class="badge pending">Sin sincronizar</span>';
        }

        function setRowStatus(id, status, lastError, lastSyncAt) {
          var row = document.querySelector('[data-connector-row="' + id + '"]');
          if (!row) return;
          var statusCell = row.querySelector('[data-status-cell]');
          var syncCell = row.querySelector('[data-sync-cell]');
          if (statusCell && status) statusCell.innerHTML = statusCellHtml(status, lastError);
          if (syncCell && lastSyncAt) syncCell.innerHTML = syncCellHtml(lastSyncAt);
        }

        function setBusy(id, busy) {
          document.querySelectorAll('button[data-id="' + id + '"]').forEach(function(btn) {
            btn.disabled = busy;
          });
        }

        async function apiCall(url, options) {
          var res = await fetch(url, options || {});
          var data = {};
          try { data = await res.json(); } catch (e) { /* non-JSON response */ }
          return { status: res.status, data: data };
        }

        // --- type-dependent config fields ---
        function updateTypeFields() {
          var type = typeSelect.value;
          typeHelp.textContent = TYPE_DESCRIPTIONS[type] || '';
          document.querySelectorAll('.kc-config-group').forEach(function(group) {
            group.style.display = group.getAttribute('data-config-for') === type ? '' : 'none';
          });
        }
        typeSelect.addEventListener('change', updateTypeFields);
        updateTypeFields();

        function configForType(type) {
          if (type === 'database') return { path: document.getElementById('kc-db-path').value.trim() };
          if (type === 'gdrive') return {
            api_key: document.getElementById('kc-gd-key').value.trim(),
            folder_id: document.getElementById('kc-gd-folder').value.trim()
          };
          return {
            url: document.getElementById('kc-mcp-url').value.trim(),
            api_key: document.getElementById('kc-mcp-key').value.trim()
          };
        }

        // --- create ---
        document.getElementById('kc-create-form').addEventListener('submit', async function(ev) {
          ev.preventDefault();
          var type = typeSelect.value;
          var name = document.getElementById('kc-name').value.trim();
          if (!name) { toast('error', 'Ponle un nombre al conector para reconocerlo después.'); return; }
          var config = configForType(type);
          if (type === 'database' && !config.path) { toast('error', 'Falta la ruta del archivo .db.'); return; }
          if (type === 'gdrive' && !config.api_key) { toast('error', 'Falta la API key de Google.'); return; }
          if (type === 'mcp' && !config.url) { toast('error', 'Falta la URL del servidor MCP.'); return; }
          var result = await apiCall(API, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ type: type, name: name, config: config })
          });
          if (result.data && result.data.success) {
            toast('success', result.data.message || 'Conector creado.');
            window.location.reload();
          } else {
            toast('error', (result.data && result.data.error) || 'No pudimos crear el conector. Probá de nuevo.');
          }
        });

        // --- row actions (delegated) ---
        document.addEventListener('click', async function(ev) {
          var btn = ev.target.closest ? ev.target.closest('button[data-action]') : null;
          if (!btn) return;
          var id = btn.getAttribute('data-id');
          var action = btn.getAttribute('data-action');

          if (action === 'delete') {
            var name = btn.getAttribute('data-name') || 'este conector';
            if (!(await confirmDialog({ message: '¿Borrar "' + name + '"? Se borran también las fuentes de conocimiento que trajo. Esta acción no se puede deshacer.', danger: true }))) return;
            var del = await apiCall(API + '/' + id, { method: 'DELETE' });
            if (del.data && del.data.success) {
              toast('success', del.data.message || 'Conector borrado.');
              window.location.reload();
            } else {
              toast('error', (del.data && del.data.error) || 'No pudimos borrar el conector.');
            }
            return;
          }

          setBusy(id, true);
          try {
            var result = await apiCall(API + '/' + id + '/' + action, { method: 'POST' });
            var data = result.data || {};
            if (data.success) {
              toast('success', data.message || 'Listo.');
              setRowStatus(id, action === 'sync' ? 'ready' : undefined, undefined, action === 'sync' ? new Date().toISOString() : undefined);
              if (action === 'test') window.location.reload();
            } else {
              toast('error', data.message || data.error || 'Algo falló. Revisá los datos del conector.');
              if (action === 'sync') setRowStatus(id, 'error', data.message || 'La sincronización falló.', undefined);
            }
          } catch (e) {
            toast('error', 'No pudimos comunicarnos con el servidor. Probá de nuevo.');
          } finally {
            setBusy(id, false);
          }
        });
      })();
    </script>
  `;
}

/**
 * connectorsNav - Menu descriptor so the backend agent can wire the sidebar
 * entry without guessing labels or icons.
 */
export const connectorsNav = {
  id: 'knowledge-connectors',
  href: '/admin/knowledge/connectors',
  label: 'Conectores de conocimiento',
  description: 'Traé información de bases de datos, Google Drive o servidores MCP a la base de conocimiento',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
};

/**
 * renderConnectorsPage - Render the full knowledge connectors page.
 * @param user - Authenticated user context for the shared layout.
 * @param connectors - Connectors of the current company.
 * @param message - Optional one-line message to highlight (e.g. after an action).
 * @returns Complete HTML document string.
 */
export function renderConnectorsPage(
  user: { username: string; role: string },
  connectors: KnowledgeConnector[],
  message?: string
): string {
  const messageHtml = message
    ? `<div class="alert success" role="status">${escapeHtml(message)}</div>`
    : '';

  return layout('Conectores de conocimiento', `
    <section class="hero">
      ${backButton('/admin/knowledge', 'Volver a conocimiento')}
      <h1>Conectores de conocimiento</h1>
      <p>Traé información de bases de datos, Google Drive o servidores MCP a tu base de conocimiento, para que la IA de tu marca sepa todo lo que ya tenés escrito en otros lugares.</p>
    </section>

    <div id="kc-toast" class="alert" role="status" aria-live="polite" style="display:none;"></div>
    ${messageHtml}

    ${connectors.length === 0 ? emptyState() : connectorsTable(connectors)}

    ${createForm()}

    ${infoBox('info', '¿Cómo funciona?', `
      <ol class="wizard-step-instructions">
        <li>Creás el conector contando de dónde salen los datos (archivo, carpeta o servidor).</li>
        <li>Lo <strong>sincronizás</strong> y el sistema trae el texto y lo guarda como fuentes de conocimiento.</li>
        <li>Esa información se usa al consolidar tu marca en la <a href="/admin/knowledge">base de conocimiento</a>.</li>
      </ol>
      <p style="margin-bottom:0;">¿Dudas con Google Drive o MCP? Mirá la guía <strong>Conectores de conocimiento</strong> en la documentación del panel.</p>
    `)}

    ${connectorsPageScript()}
  `, user);
}
