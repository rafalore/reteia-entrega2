// Pantallas de la capa CRM genérica vía MCP (español, tuteo, sin jerga).
import { layout, escapeHtml, backButton } from '../views';
import { infoBox, stepList, placeholderScreenshot, renderWizardProgress } from '../wizard-framework';
import { CANONICAL_ENTITY_BY_ID, LEAD_AREAS, leadAreaLabel, type CanonicalEntityId } from './canonical';
import { type LeadResponsible, leadResponsibleAreas } from '../db';
import type { CrmMcpConnector, CrmSyncQueueItem, CrmClientLinkage } from './store';
import type { ConfirmedMapping, MappingProposal } from './matching';

const BASE = '/admin/integrations/crm';

type User = { username: string; role: string };

function badgeForConfidence(c: 'alta' | 'media' | 'baja' | null): string {
  if (c === 'alta') return '<span class="badge approved">confianza alta</span>';
  if (c === 'media') return '<span class="badge pending">confianza media</span>';
  if (c === 'baja') return '<span class="badge rejected">confianza baja</span>';
  return '<span class="badge">sin candidato</span>';
}

function statusBadge(status: string): string {
  const cls = status === 'connected' || status === 'done' ? 'approved' : status === 'error' ? 'rejected' : 'pending';
  const labels: Record<string, string> = {
    pending: 'pendiente',
    connected: 'conectado',
    error: 'error',
    done: 'ok',
  };
  return `<span class="badge ${cls}">${labels[status] ?? escapeHtml(status)}</span>`;
}

// ---------------------------------------------------------------------------
// Página apagada (feature flag OFF)
// ---------------------------------------------------------------------------

export function crmGenericDisabledPage(user: User, message?: string, isError = false): string {
  return layout('CRM (MCP) - Integraciones', `
    <section class="hero">
      ${backButton('/admin/integrations', 'Integraciones')}
      <h1>CRM genérico vía MCP</h1>
      <p>Esta función está apagada. Activala para conectar cualquier CRM que hable el protocolo MCP por HTTP, mapear sus datos con las entidades del panel y sincronizar leads calificados.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <h2>Activar función</h2>
      <p>El cambio aplica a tu espacio de trabajo (tenant). Si no ves el efecto, pedile a quien administra el panel que la active de forma global.</p>
      <form method="POST" action="${BASE}/feature/enable">
        <button type="submit">Activar CRM (MCP)</button>
      </form>
    </div>
  `, user);
}

// ---------------------------------------------------------------------------
// Listado de conectores
// ---------------------------------------------------------------------------

export function crmGenericListPage(
  user: User,
  connectors: CrmMcpConnector[],
  queueByConnector: Map<number, CrmSyncQueueItem[]>,
  message?: string,
  isError = false
): string {
  const rows = connectors
    .map((conn) => {
      const queue = queueByConnector.get(conn.id) ?? [];
      const withError = queue.find((q) => q.status === 'error');
      const mappingBadge =
        conn.mapping_status === 'confirmed'
          ? '<span class="badge approved">mapeo confirmado</span>'
          : conn.mapping_status === 'proposed'
          ? '<span class="badge pending">mapeo propuesto</span>'
          : '<span class="badge">sin mapeo</span>';
      return `
      <tr>
        <td>${escapeHtml(conn.name)}</td>
        <td>${escapeHtml(conn.transport)}${conn.transport !== 'http' ? ' <span class="badge rejected">no soportado aún</span>' : ''}</td>
        <td>${statusBadge(conn.status)}${conn.last_error && conn.status === 'error' ? `<br><small>${escapeHtml(conn.last_error)}</small>` : ''}</td>
        <td>${mappingBadge}</td>
        <td>
          ${conn.push_enabled ? '<span class="badge approved">push</span>' : '<span class="badge">push off</span>'}
          ${conn.pull_enabled ? '<span class="badge approved">pull</span>' : '<span class="badge">pull off</span>'}
          ${withError ? `<br><small class="text-danger">último error: ${escapeHtml(withError.last_error ?? '')}</small>` : ''}
        </td>
        <td>${conn.last_tested_at ? new Date(conn.last_tested_at).toLocaleString('es-AR') : '-'}</td>
        <td class="actions">
          <a href="${BASE}/${conn.id}/edit"><button class="secondary">Editar</button></a>
          <a href="/admin/crm-mapping/${conn.id}"><button class="secondary">Mapeo y sync</button></a>
          <form method="POST" action="${BASE}/${conn.id}/test" style="display:inline">
            <button type="submit" class="secondary">Probar conexión</button>
          </form>
          <form method="POST" action="${BASE}/${conn.id}/delete" style="display:inline" data-confirm="¿Eliminar este conector y toda su cola de sync?">
            <button type="submit" class="danger">Eliminar</button>
          </form>
        </td>
      </tr>`;
    })
    .join('');

  return layout('CRM (MCP) - Integraciones', `
    <section class="hero">
      ${backButton('/admin/integrations', 'Integraciones')}
      <h1>CRM genérico vía MCP</h1>
      <p>Conectá cualquier CRM que publique un servidor MCP por HTTP. El panel propone un mapeo sobre entidades canónicas (Lead, Contacto, Oportunidad, Cliente, Soporte); vos lo revisás y confirmás. Nada se sincroniza sin tu confirmación.</p>
      <p><a href="${BASE}/linkage">Vinculación de clientes →</a> · <a href="${BASE}/wizard?step=1">Asistente de primer uso (4 pasos) →</a> · <a href="/admin/help/guides/CRM_GENERICO_MCP.md" target="_blank">Ver guía →</a></p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="actions" style="margin-bottom: 16px;">
      <a href="${BASE}/new"><button>Agregar conector</button></a>
      <a href="${BASE}/wizard?step=1"><button class="secondary">Asistente de primer uso</button></a>
    </div>
    <div class="card">
      <h2>Conectores</h2>
      <div class="table-wrap"><table>
        <thead>
          <tr><th>Nombre</th><th>Transporte</th><th>Conexión</th><th>Mapeo</th><th>Sync</th><th>Último test</th><th></th></tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="7">Todavía no hay conectores. Agregá uno o usá el asistente.</td></tr>'}
        </tbody>
      </table></div>
    </div>
  `, user);
}

// ---------------------------------------------------------------------------
// Formulario new/edit
// ---------------------------------------------------------------------------

export function crmGenericFormPage(user: User, editing?: CrmMcpConnector, message?: string, isError = false): string {
  const sel = (name: string, options: [string, string][], current: string) =>
    `<select id="${name}" name="${name}">${options
      .map(([v, l]) => `<option value="${v}" ${v === current ? 'selected' : ''}>${l}</option>`)
      .join('')}</select>`;

  return layout(editing ? 'Editar conector CRM' : 'Nuevo conector CRM', `
    <section class="hero">
      ${backButton(BASE, 'CRM (MCP)')}
      <h1>${editing ? 'Editar' : 'Nuevo'} conector CRM</h1>
      <p>El token de autenticación se cifra antes de guardarse. El panel solo habla el transporte HTTP del protocolo MCP; stdio y SSE quedan anotados pero todavía no se ejecutan.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="POST" action="${editing ? `${BASE}/${editing.id}` : BASE}">
        <label for="name">Nombre</label>
        <input type="text" id="name" name="name" required value="${escapeHtml(editing?.name ?? '')}" placeholder="Mi CRM">

        <label for="transport">Transporte</label>
        ${sel(
          'transport',
          [
            ['http', 'HTTP (JSON-RPC) - soportado'],
            ['stdio', 'stdio - aún no soportado'],
            ['sse', 'SSE - aún no soportado'],
          ],
          editing?.transport ?? 'http'
        )}

        <label for="base_url">URL base del servidor MCP</label>
        <input type="url" id="base_url" name="base_url" value="${escapeHtml(editing?.base_url ?? '')}" placeholder="https://crm.ejemplo.com/mcp">

        <label for="auth_type">Autenticación</label>
        ${sel(
          'auth_type',
          [
            ['none', 'Sin autenticación'],
            ['bearer', 'Bearer token (Authorization: Bearer ...)'],
            ['x-api-key', 'API key (header X-Api-Key)'],
          ],
          editing?.auth_type ?? 'none'
        )}

        <label for="auth_token">Token</label>
        <input type="password" id="auth_token" name="auth_token" value="" placeholder="${editing?.auth_token_encrypted ? '(guardado - dejalo vacío para mantenerlo)' : ''}" autocomplete="new-password">
        <small>Solo se usa para hablar con tu CRM; nadie lo ve en pantalla.</small>

        <label for="tool_call_path">Ruta de llamada a tools (opcional)</label>
        <input type="text" id="tool_call_path" name="tool_call_path" value="${escapeHtml(editing?.tool_call_path ?? '')}" placeholder="tools/call o v1/tools/call">

        <label for="tool_call_body">Formato del cuerpo de la llamada</label>
        ${sel(
          'tool_call_body',
          [
            ['jsonrpc', 'JSON-RPC completo (estándar MCP)'],
            ['args-only', '{ args: {...} }'],
            ['arguments-only', '{ arguments: {...} }'],
          ],
          editing?.tool_call_body ?? 'jsonrpc'
        )}

        <button type="submit">${editing ? 'Guardar cambios' : 'Crear conector'}</button>
      </form>
    </div>
  `, user);
}

// ---------------------------------------------------------------------------
// Página de mapeo + sync
// ---------------------------------------------------------------------------

interface MappingViewData {
  connector: CrmMcpConnector;
  mapping: MappingProposal | ConfirmedMapping | null;
  queue: CrmSyncQueueItem[];
  sample: { ok: boolean; tool?: string; sample?: unknown; error?: string } | null;
  sampleVisible: boolean;
}

export function crmGenericMappingPage(user: User, data: MappingViewData, message?: string, isError = false): string {
  const { connector, mapping, queue, sample, sampleVisible } = data;
  const confirmed = mapping && 'confirmedAt' in mapping;

  const entitySections = mapping
    ? mapping.entities
        .map((em) => {
          const canonical = CANONICAL_ENTITY_BY_ID[em.entity as CanonicalEntityId];
          if (!canonical) return '';
          const remoteOptions = em.remoteFields;
          const toolOptions = (tool: string | null) =>
            `<option value="">— sin tool —</option>` +
            mapping.allTools
              .map((t) => `<option value="${escapeHtml(t)}" ${t === tool ? 'selected' : ''}>${escapeHtml(t)}</option>`)
              .join('');
          const fieldRows = em.fields
            .map((fp) => {
              const cf = canonical.fields.find((f) => f.key === fp.canonical);
              const options =
                `<option value="">— ignorar —</option>` +
                remoteOptions
                  .map((r) => `<option value="${escapeHtml(r)}" ${r === fp.candidate ? 'selected' : ''}>${escapeHtml(r)}</option>`)
                  .join('');
              return `
              <tr>
                <td>${escapeHtml(cf?.label ?? fp.canonical)} <small>(${escapeHtml(fp.canonical)})</small></td>
                <td><select name="map_${em.entity}_${escapeHtml(fp.canonical)}">${options}</select></td>
                <td>${badgeForConfidence(fp.confidence)} <small>${fp.score > 0 ? fp.score.toFixed(2) : ''}</small></td>
              </tr>`;
            })
            .join('');
          return `
          <div class="card" style="margin-top: 16px;">
            <h3>${escapeHtml(canonical.label)}</h3>
            <div class="grid-2">
              <div>
                <label>Tool de lectura</label>
                <select name="tool_read_${em.entity}">${toolOptions(em.readTool)}</select>
              </div>
              <div>
                <label>Tool de escritura</label>
                <select name="tool_write_${em.entity}">${toolOptions(em.writeTool)}</select>
              </div>
            </div>
            <div class="table-wrap"><table>
              <thead><tr><th>Campo canónico</th><th>Campo en tu CRM</th><th>Propuesta</th></tr></thead>
              <tbody>${fieldRows}</tbody>
            </table></div>
          </div>`;
        })
        .join('')
    : '';

  const queueRows = queue
    .map(
      (q) => `
    <tr>
      <td>${escapeHtml(q.direction)}</td>
      <td>${escapeHtml(q.entity)}</td>
      <td>${statusBadge(q.status)}</td>
      <td>${q.attempts}</td>
      <td>${q.last_error ? escapeHtml(q.last_error) : '-'}</td>
      <td>${new Date(q.created_at).toLocaleString('es-AR')}</td>
    </tr>`
    )
    .join('');

  const syncControls =
    connector.mapping_status === 'confirmed'
      ? `
      <div class="card" style="margin-top: 16px;">
        <h3>Sincronización</h3>
        <form method="POST" action="/admin/crm-mapping/${connector.id}/sync-flags">
          <label style="display:flex;align-items:center;gap:8px;">
            <input type="checkbox" name="push_enabled" ${connector.push_enabled ? 'checked' : ''}> Push de leads calificados
          </label>
          <label style="display:flex;align-items:center;gap:8px;">
            <input type="checkbox" name="pull_enabled" ${connector.pull_enabled ? 'checked' : ''}> Pull de estados (opcional, recomendado apagado)
          </label>
          <label for="pull_interval_min">Intervalo de pull (minutos)</label>
          <input type="number" id="pull_interval_min" name="pull_interval_min" min="5" value="${connector.pull_interval_min}">
          <button type="submit">Guardar</button>
        </form>
        <div class="actions" style="margin-top: 12px;">
          <form method="POST" action="/admin/crm-mapping/${connector.id}/sync-now" style="display:inline">
            <button type="submit" class="secondary">Sincronizar ahora</button>
          </form>
          <form method="POST" action="/admin/crm-mapping/${connector.id}/pull-now" style="display:inline">
            <button type="submit" class="secondary">Pull ahora</button>
          </form>
        </div>
      </div>`
      : '';

  const sampleBlock = sampleVisible
    ? `
      <div class="card" style="margin-top: 16px;">
        <h3>Lectura de prueba</h3>
        ${
          sample?.ok
            ? `<p>Tool usada: <code>${escapeHtml(sample.tool ?? '')}</code></p>
               <pre style="white-space:pre-wrap;max-height:300px;overflow:auto;">${escapeHtml(JSON.stringify(sample.sample, null, 2)?.slice(0, 4000) ?? '')}</pre>`
            : `<div class="alert error">${escapeHtml(sample?.error ?? 'Sin resultado.')}</div>`
        }
      </div>`
    : '';

  return layout(`Mapeo - ${connector.name}`, `
    <section class="hero">
      ${backButton(BASE, 'CRM (MCP)')}
      <h1>Mapeo: ${escapeHtml(connector.name)}</h1>
      <p>El panel propone, vos decidís. Revisá cada campo y tool; nada se sincroniza hasta que confirmes el mapeo.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="actions">
      <form method="POST" action="/admin/crm-mapping/${connector.id}/regenerate" style="display:inline">
        <button type="submit" class="secondary">Regenerar propuesta (tools/list en vivo)</button>
      </form>
      <form method="POST" action="/admin/crm-mapping/${connector.id}/accept-high" style="display:inline">
        <button type="submit" class="secondary">Aceptar todo lo de confianza alta</button>
      </form>
      <form method="POST" action="/admin/crm-mapping/${connector.id}/sample" style="display:inline">
        <button type="submit" class="secondary">Probar lectura (limit 1)</button>
      </form>
    </div>
    ${
      mapping
        ? `<form method="POST" action="/admin/crm-mapping/${connector.id}/save">
            ${entitySections}
            <div style="margin-top: 16px;">
              <button type="submit">${confirmed ? 'Guardar cambios (queda confirmado)' : 'Guardar y confirmar mapeo'}</button>
            </div>
          </form>`
        : `<div class="card"><p>Todavía no hay propuesta. Usá "Regenerar propuesta" para que el panel lea las tools del servidor y arme una.</p></div>`
    }
    ${sampleBlock}
    ${syncControls}
    <div class="card" style="margin-top: 16px;">
      <h3>Cola de sincronización</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Dirección</th><th>Entidad</th><th>Estado</th><th>Intentos</th><th>Último error</th><th>Creado</th></tr></thead>
        <tbody>${queueRows || '<tr><td colspan="6">La cola está vacía.</td></tr>'}</tbody>
      </table></div>
    </div>
  `, user);
}

// ---------------------------------------------------------------------------
// Wizard de primer uso (4 pasos, tutorial embebido)
// ---------------------------------------------------------------------------

export const CRM_WIZARD_STEPS = [
  { id: 'conectar', title: 'Conectar tu CRM' },
  { id: 'mapeo', title: 'Revisar el mapeo propuesto' },
  { id: 'prueba', title: 'Probar de punta a punta' },
  { id: 'activar', title: 'Activar la sincronización' },
];

export interface WizardState {
  connectorId: number | null;
  step: number;
  testOk: boolean;
  proposalReady: boolean;
  confirmed: boolean;
  connectorName?: string;
  testError?: string;
  sampleOk?: boolean;
  sampleTool?: string;
}

export function crmWizardPage(user: User, state: WizardState, message?: string, isError = false): string {
  const step = Math.min(4, Math.max(1, state.step));
  const progress = renderWizardProgress(
    CRM_WIZARD_STEPS.map((s) => ({ id: s.id, title: s.title })),
    step - 1
  );

  let body = '';
  if (step === 1) {
    body = `
      ${infoBox('info', 'Qué es MCP', 'MCP (Model Context Protocol) es un protocolo estándar: tu CRM publica un servidor con "tools" (acciones) y el panel las descubre solo. No hace falta código a medida por cada CRM.')}
      ${placeholderScreenshot('Paso 1: datos de conexión a tu servidor MCP')}
      ${stepList([
        'Conseguí la URL de tu servidor MCP (la documentación de tu CRM te dice dónde).',
        'Si pide token, pegalo abajo. Se guarda cifrado.',
        'Guardá y probá la conexión: el panel ejecuta "initialize" y pide la lista de tools.',
      ])}
      <div class="card">
        <form method="POST" action="${BASE}/wizard?step=1">
          <label for="w_name">Nombre del conector</label>
          <input type="text" id="w_name" name="name" required value="${escapeHtml(state.connectorName ?? '')}" placeholder="Mi CRM">
          <label for="w_base_url">URL base del servidor MCP</label>
          <input type="url" id="w_base_url" name="base_url" required placeholder="https://crm.ejemplo.com/mcp">
          <label for="w_auth_type">Autenticación</label>
          <select id="w_auth_type" name="auth_type">
            <option value="none">Sin autenticación</option>
            <option value="bearer">Bearer token</option>
            <option value="x-api-key">API key (header X-Api-Key)</option>
          </select>
          <label for="w_auth_token">Token (opcional)</label>
          <input type="password" id="w_auth_token" name="auth_token" autocomplete="new-password">
          <button type="submit">Guardar y probar conexión</button>
        </form>
        ${
          state.testOk
            ? infoBox('success', 'Conexión OK', `El servidor respondió. Seguí al paso 2.`)
            : state.testError
            ? infoBox('warning', 'La conexión falló', escapeHtml(state.testError))
            : ''
        }
      </div>`;
  } else if (step === 2) {
    body = `
      ${infoBox('tip', 'El panel propone, vos decidís', 'A partir de las tools publicadas, el panel propone qué tool usa para leer y escribir cada entidad y qué campo remoto corresponde a cada campo canónico. Todo queda "propuesto" hasta que lo confirmes.')}
      ${placeholderScreenshot('Paso 2: tabla de mapeo propuesto con confianza')}
      <div class="card">
        ${
          state.proposalReady
            ? `<p>Propuesta generada para <strong>${escapeHtml(state.connectorName ?? '')}</strong>.</p>
               <p>Revisá campo por campo en la pantalla de mapeo. Podés aceptar todo lo de confianza alta con un clic.</p>
               <div class="actions">
                 <a href="/admin/crm-mapping/${state.connectorId}"><button>Abrir pantalla de mapeo</button></a>
                 <form method="POST" action="${BASE}/wizard?step=2&regenerate=1" style="display:inline"><button type="submit" class="secondary">Regenerar propuesta</button></form>
               </div>
               <form method="POST" action="${BASE}/wizard?step=2&advance=1" style="margin-top:12px;">
                 <button type="submit" class="secondary">Ya revisé y confirmé el mapeo → paso 3</button>
               </form>`
            : `<p>Todavía no hay propuesta.</p>
               <form method="POST" action="${BASE}/wizard?step=2&regenerate=1"><button type="submit">Generar propuesta ahora</button></form>`
        }
      </div>`;
  } else if (step === 3) {
    body = `
      ${infoBox('info', 'Prueba real', 'El panel ejecuta una lectura de muestra (limit 1) con la tool de lectura elegida, usando tu conexión y tu mapeo. Es la misma ruta que después usa la sincronización.')}
      ${placeholderScreenshot('Paso 3: resultado de la lectura de prueba')}
      <div class="card">
        <form method="POST" action="${BASE}/wizard?step=3&sample=1${state.connectorId ? `&connector_id=${state.connectorId}` : ''}"><button type="submit">Ejecutar lectura de prueba</button></form>
        ${
          state.sampleOk
            ? infoBox('success', 'Lectura OK', `El servidor respondió con la tool <code>${escapeHtml(state.sampleTool ?? '')}</code>. La conexión y el mapeo funcionan de punta a punta.`)
            : state.testError
            ? infoBox('warning', 'La prueba falló', escapeHtml(state.testError))
            : ''
        }
        ${
          state.confirmed
            ? `<form method="POST" action="${BASE}/wizard?step=3&advance=1" style="margin-top:12px;"><button type="submit">La prueba salió bien → paso 4</button></form>`
            : infoBox('warning', 'Falta confirmar el mapeo', 'Antes de activar la sync, confirmá el mapeo en la pantalla de mapeo.')
        }
      </div>`;
  } else {
    body = `
      ${infoBox('tip', 'Último paso', 'Activá el push de leads calificados. El pull queda apagado salvo que lo necesites: cada lead se encola con una clave de idempotencia, así nunca se duplica ni se pierde.')}
      ${placeholderScreenshot('Paso 4: activación de push/pull')}
      <div class="card">
        ${
          state.confirmed
            ? `<form method="POST" action="${BASE}/wizard?step=4&activate=1">
                <label style="display:flex;align-items:center;gap:8px;">
                  <input type="checkbox" name="push_enabled" checked> Push de leads calificados
                </label>
                <label style="display:flex;align-items:center;gap:8px;">
                  <input type="checkbox" name="pull_enabled"> Pull de estados (opcional)
                </label>
                <button type="submit">Activar sincronización</button>
              </form>`
            : infoBox('warning', 'Falta confirmar el mapeo', 'Volvé al paso 2 y confirmá el mapeo antes de activar la sync.')
        }
        ${state.testOk ? infoBox('success', 'Listo', 'La sincronización quedó activada. Podés seguirla desde la pantalla de mapeo y su cola.') : ''}
      </div>`;
  }

  const nav = `
    <div class="actions" style="margin-top:16px;">
      ${step > 1 ? `<a href="${BASE}/wizard?step=${step - 1}"><button class="secondary">← Paso anterior</button></a>` : `<a href="${BASE}"><button class="secondary">Salir del asistente</button></a>`}
      ${step < 4 ? `<a href="${BASE}/wizard?step=${step + 1}"><button class="secondary">Paso siguiente →</button></a>` : `<a href="${BASE}"><button class="secondary">Ir a CRM (MCP)</button></a>`}
    </div>`;

  return layout(`Asistente CRM (MCP) - paso ${step} de 4`, `
    <section class="hero">
      ${backButton(BASE, 'CRM (MCP)')}
      <h1>Asistente de primer uso</h1>
      <p>Cuatro pasos para conectar tu CRM por MCP sin tocar código.</p>
    </section>
    ${progress}
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    ${body}
    ${nav}
  `, user);
}

// ---------------------------------------------------------------------------
// Vinculación de clientes (linkage triple)
// ---------------------------------------------------------------------------

export function crmClientLinkagePage(
  user: User,
  items: CrmClientLinkage[],
  editing?: CrmClientLinkage,
  message?: string,
  isError = false,
  ingest?: { hasActiveKey: boolean; createdAt: string | null; lastUsedAt: string | null; plaintext?: string },
  capture?: { enabled: boolean }
): string {
  const rows = items
    .map(
      (l) => `
      <tr>
        <td>${escapeHtml(l.display_label ?? '—')}</td>
        <td>${escapeHtml(l.sgchat_conversation_id ?? '—')}</td>
        <td>${l.ispcube_id ?? '—'}</td>
        <td>${new Date(l.updated_at).toLocaleString('es-AR')}</td>
        <td class="actions">
          <a href="${BASE}/linkage?edit=${l.id}"><button class="secondary">Editar</button></a>
          <form method="POST" action="${BASE}/linkage/${l.id}/delete" style="display:inline" data-confirm="¿Eliminar esta vinculación?">
            <button type="submit" class="danger">Eliminar</button>
          </form>
        </td>
      </tr>`
    )
    .join('');

  const curlExample = ingest?.plaintext
    ? `curl -X POST https://&lt;tu-panel&gt;/api/v1/crm/leads/ingest \\
  -H "X-Reteia-Api-Key: ${escapeHtml(ingest.plaintext)}" \\
  -H "Content-Type: application/json" \\
  -d '{"title": "Consulta por fibra 600Mb", "contact_name": "Ana Pérez", "email": "ana@ejemplo.com", "source": "sgchat", "score": 80, "kind": "lead", "external_id": "sgchat:<uuid>", "sgchat_conversation_id": "conv-123"}'`
    : `curl -X POST https://&lt;tu-panel&gt;/api/v1/crm/leads/ingest \\
  -H "X-Reteia-Api-Key: <tu-api-key>" \\
  -H "Content-Type: application/json" \\
  -d '{"title": "Consulta por fibra 600Mb", "contact_name": "Ana Pérez", "source": "sgchat", "score": 80, "external_id": "sgchat:<uuid>"}'`;

  const ingestCard = `
    <div class="card" style="margin-top: 16px;">
      <h2>Ingest M2M de leads (contrato canonical v1)</h2>
      <p>SgChat (u otro sistema) puede empujar leads directo a la cola de sync con <code>POST /api/v1/crm/leads/ingest</code>, autenticándose con una API key de este espacio de trabajo. El lead se encola idempotente por <code>external_id</code> con formato <code>&lt;source&gt;:&lt;uuid&gt;</code>. <a href="/admin/help/guides/CRM_GENERICO_MCP.md" target="_blank">Ver la guía del contrato →</a></p>
      ${
        ingest?.plaintext
          ? `<div class="alert success"><strong>API key generada. Copiala ahora: no se vuelve a mostrar.</strong></div>
             <pre style="white-space:pre-wrap;word-break:break-all;background:var(--bg-secondary,#f4f4f4);padding:12px;border-radius:8px;"><code>${escapeHtml(ingest.plaintext)}</code></pre>
             <h3>Ejemplo de llamada</h3>
             <pre style="white-space:pre-wrap;word-break:break-all;background:var(--bg-secondary,#f4f4f4);padding:12px;border-radius:8px;"><code>${curlExample}</code></pre>`
          : ingest?.hasActiveKey
          ? `<p><span class="badge approved">key activa</span> Generada el ${ingest.createdAt ? new Date(ingest.createdAt).toLocaleString('es-AR') : '—'} · último uso: ${ingest.lastUsedAt ? new Date(ingest.lastUsedAt).toLocaleString('es-AR') : 'nunca'}. Por seguridad, el valor solo se muestra una vez al generarla.</p>`
          : `<p><span class="badge">sin key</span> Todavía no hay una API key para el ingest. Generá una y compartila con el sistema que va a empujar leads.</p>`
      }
      <div class="actions">
        <form method="POST" action="${BASE}/linkage/ingest-key/regenerate" style="display:inline" data-confirm="${ingest?.hasActiveKey ? '¿Regenerar? La key anterior deja de funcionar de inmediato.' : '¿Generar la API key de ingest?'}">
          <button type="submit" class="secondary">${ingest?.hasActiveKey ? 'Regenerar key' : 'Generar API key'}</button>
        </form>
        ${
          ingest?.hasActiveKey
            ? `<form method="POST" action="${BASE}/linkage/ingest-key/revoke" style="display:inline" data-confirm="¿Revocar la key? El sistema externo va a dejar de poder empujar leads.">
                 <button type="submit" class="danger">Revocar key</button>
               </form>`
            : ''
        }
      </div>
      <p><small>Si el payload trae <code>ispcube_id</code> o <code>sgchat_conversation_id</code>, la vinculación se crea o actualiza sola (upsert por conversación de SgChat).</small></p>
    </div>`;

  const captureTutorial = `
    <details class="form-section" style="margin-bottom: 18px;">
      <summary style="color: var(--cyan); cursor: pointer; font-size: 0.9rem;">¿Cómo conecto mi formulario web? (tutorial)</summary>
      <div style="margin-top: 12px;">
        <p>Tu landing (o cualquier formulario público) manda los datos como JSON a este endpoint, sin API key:</p>
        <pre style="white-space:pre-wrap;word-break:break-all;background:var(--bg-secondary,#f4f4f4);padding:12px;border-radius:8px;"><code>POST https://&lt;tu-panel&gt;/api/v1/leads/capture
Content-Type: application/json

{
  "name": "Ana Pérez",       /* obligatorio */
  "email": "ana@ejemplo.com", /* opcional, se valida el formato */
  "phone": "+54 9 11 5555 5555",
  "company": "Comway SRL",
  "message": "Quiero fibra 600Mb en CABA",
  "website": ""               /* honeypot anti-bots: dejalo vacío y oculto */
}</code></pre>
        <h3>Ejemplo con fetch() para un formulario HTML genérico</h3>
        <pre style="white-space:pre-wrap;word-break:break-all;background:var(--bg-secondary,#f4f4f4);padding:12px;border-radius:8px;"><code>&lt;form id="mi-formulario"&gt;
  &lt;input name="name" required&gt;
  &lt;input type="email" name="email"&gt;
  &lt;input name="phone"&gt;
  &lt;input name="company"&gt;
  &lt;textarea name="message"&gt;&lt;/textarea&gt;
  &lt;!-- Honeypot: invisible para personas, los bots lo llenan --&gt;
  &lt;input name="website" type="text" tabindex="-1" autocomplete="off" style="display:none"&gt;
  &lt;button type="submit"&gt;Enviar&lt;/button&gt;
&lt;/form&gt;
&lt;script&gt;
document.getElementById('mi-formulario').addEventListener('submit', async (e) =&gt; {
  e.preventDefault();
  const d = new FormData(e.target);
  await fetch('https://&lt;tu-panel&gt;/api/v1/leads/capture', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: d.get('name') || '',
      email: d.get('email') || '',
      phone: d.get('phone') || '',
      company: d.get('company') || '',
      message: d.get('message') || '',
      website: '' /* honeypot vacío */
    })
  });
  e.target.reset(); /* o mostrá tu mensaje de "enviado" */
});
&lt;/script&gt;</code></pre>
        <ul>
          <li><strong>Requisitos:</strong> esta captura anda solo si CRM (MCP) está activo y hay un conector con mapeo confirmado (el mismo que usa el sync).</li>
          <li>Cada lead entra con fuente <code>web</code> y <strong>clave de dedup generada por el servidor</strong> (<code>reteia:&lt;uuid&gt;</code>): no hace falta ni se puede tocar desde el formulario.</li>
          <li>Respuestas: <code>202</code> encolado, <code>422</code> datos inválidos, <code>403</code> captura apagada, <code>404</code> sin conector confirmado.</li>
          <li>El campo <code>website</code> (o <code>url</code>) es un <strong>honeypot anti-bots</strong>: si viene con contenido, el envío se rechaza sin avisar por qué.</li>
        </ul>
        <p><small><a href="/admin/help/guides/CRM_GENERICO_MCP.md" target="_blank">Ver la guía completa →</a></small></p>
      </div>
    </details>`;

  const captureCard = `
    <div class="card" style="margin-top: 16px;">
      <h2>Captura web de leads (formularios públicos)</h2>
      <p>Tu landing puede mandar leads directo a la cola de sync con <code>POST /api/v1/leads/capture</code>: es un endpoint <strong>público y anónimo</strong> (sin API key) con honeypot anti-bots. Cada lead entra con fuente <code>web</code> y dedup server-side (<code>reteia:&lt;uuid&gt;</code>). Por default solo encola; si activás el módulo <strong>Aviso de leads entrantes</strong> (Módulos), el aviso va primero por el chat integrado de tu sitio (SgChat) y, si no está integrado, por email a los <a href="/admin/responsibles">responsables del área</a> (o a la dirección de notificaciones si no hay). <a href="/admin/help/guides/CRM_GENERICO_MCP.md" target="_blank">Ver la guía →</a></p>
      <p>${
        capture?.enabled
          ? '<span class="badge approved">captura activa</span> El endpoint acepta envíos y los encola para sync.'
          : '<span class="badge">captura apagada</span> El endpoint rechaza los envíos con 403 hasta que la actives.'
      }</p>
      <form method="POST" action="${BASE}/lead-capture/toggle" style="display:inline" data-confirm="${capture?.enabled ? '¿Apagar la captura web? El formulario público va a dejar de encolar leads.' : '¿Activar la captura web de leads?'}">
        <button type="submit" class="${capture?.enabled ? 'danger' : ''}">${capture?.enabled ? 'Apagar captura web' : 'Activar captura web'}</button>
      </form>
      <p><small>Requiere CRM (MCP) activo y un conector con mapeo confirmado; si falta alguno, la captura queda apagada aunque el interruptor esté activo.</small></p>
      ${captureTutorial}
    </div>`;

  return layout('Vinculación de clientes', `
    <section class="hero">
      ${backButton(BASE, 'CRM (MCP)')}
      <h1>Vinculación de clientes</h1>
      <p>Cada cliente se identifica entre sistemas por un <strong>linkage triple</strong>: <code>reteia_tenant_id</code> (tu espacio de trabajo), <code>sgchat_conversation_id</code> (la conversación en SgChat) e <code>ispcube_id</code> (el ID del cliente en ISPCube/Odoo).</p>
      <p><strong>La identidad del cliente la escriben Odoo/ISPCube, que son la fuente de verdad.</strong> Acá solo referenciamos los IDs que ya existen allá: el panel nunca crea ni modifica clientes en Odoo (espejo de solo lectura).</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <h2>${editing ? 'Editar vinculación' : 'Nueva vinculación'}</h2>
      <form method="POST" action="${editing ? `${BASE}/linkage/${editing.id}` : `${BASE}/linkage`}">
        <label for="display_label">Nombre del cliente (etiqueta legible)</label>
        <input type="text" id="display_label" name="display_label" value="${escapeHtml(editing?.display_label ?? '')}" placeholder="Ej.: Comway SRL">

        <label for="sgchat_conversation_id">ID de conversación en SgChat</label>
        <input type="text" id="sgchat_conversation_id" name="sgchat_conversation_id" value="${escapeHtml(editing?.sgchat_conversation_id ?? '')}" placeholder="Ej.: conv-9f3a2b">
        <small>Tiene que ser único dentro de tu espacio de trabajo.</small>

        <label for="ispcube_id">ID de ISPCube (Odoo)</label>
        <input type="number" id="ispcube_id" name="ispcube_id" min="1" step="1" value="${editing?.ispcube_id ?? ''}" placeholder="Ej.: 10234">
        <small>Entero positivo. Este ID lo asigna Odoo/ISPCube; no lo inventes: tomalo de allá.</small>

        <p><small>Al menos uno de los dos IDs tiene que estar cargado.</small></p>
        <button type="submit">${editing ? 'Guardar cambios' : 'Agregar vinculación'}</button>
        ${editing ? `<a href="${BASE}/linkage" style="margin-left:8px;"><button type="button" class="secondary">Cancelar</button></a>` : ''}
      </form>
    </div>
    <div class="card" style="margin-top: 16px;">
      <h2>Clientes vinculados</h2>
      <div class="table-wrap"><table>
        <thead>
          <tr><th>Cliente</th><th>Conversación SgChat</th><th>ISPCube ID</th><th>Actualizado</th><th></th></tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="5">Todavía no hay clientes vinculados.</td></tr>'}
        </tbody>
      </table></div>
    </div>
    ${captureCard}
    ${ingestCard}
  `, user);
}

// ---------------------------------------------------------------------------
// Responsables de área de leads (CW-144)
// ---------------------------------------------------------------------------

const RESPONSIBLES_BASE = '/admin/responsibles';

function areaCheckboxes(selected: string[]): string {
  return LEAD_AREAS.map(a => `
    <label class="checkbox-label">
      <input type="checkbox" name="areas" value="${a.id}" ${selected.includes(a.id) ? 'checked' : ''}>
      ${escapeHtml(a.label)}
    </label>
  `).join('');
}

export function leadResponsiblesListPage(
  user: User,
  items: LeadResponsible[],
  message?: string,
  isError = false
): string {
  const rows = items.map(r => {
    const areas = leadResponsibleAreas(r).map(id => `<span class="badge">${escapeHtml(leadAreaLabel(id))}</span>`).join(' ');
    return `<tr>
      <td>${escapeHtml(r.name)}</td>
      <td>${escapeHtml(r.email)}</td>
      <td>${areas || '<span class="badge">sin área</span>'}</td>
      <td>${r.active ? '<span class="badge approved">activo</span>' : '<span class="badge">inactivo</span>'}</td>
      <td>
        <a href="${RESPONSIBLES_BASE}/${r.id}/edit"><button type="button" class="secondary">Editar</button></a>
        <form method="POST" action="${RESPONSIBLES_BASE}/${r.id}/toggle" style="display:inline">
          <button type="submit" class="secondary">${r.active ? 'Desactivar' : 'Activar'}</button>
        </form>
        <form method="POST" action="${RESPONSIBLES_BASE}/${r.id}/delete" style="display:inline" data-confirm="¿Eliminar a ${escapeHtml(r.name)}? Deja de recibir avisos de leads de su área.">
          <button type="submit" class="danger">Eliminar</button>
        </form>
      </td>
    </tr>`;
  }).join('');

  return layout('Responsables de área de leads', `
    <section class="hero">
      ${backButton('/admin/integrations/crm/linkage', 'Vinculación de clientes')}
      <h1>Responsables de área de leads</h1>
      <p>Cuando entra un lead (o un mensaje inbound) y el chat integrado de tu sitio <strong>no está conectado</strong>, el panel manda el aviso por email a los responsables activos del área del lead. Si el área no tiene responsables activos, el aviso va a la dirección de notificaciones global. Con SgChat integrado el aviso va por el chat y <strong>nunca</strong> duplica por email.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <h2>Responsables</h2>
      <div class="table-wrap"><table>
        <thead>
          <tr><th>Nombre</th><th>Email</th><th>Áreas</th><th>Estado</th><th></th></tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="5">Todavía no hay responsables cargados. Agregá al menos uno por área para que los avisos lleguen a la persona indicada.</td></tr>'}
        </tbody>
      </table></div>
      <p style="margin-top: 12px;"><a href="${RESPONSIBLES_BASE}/new"><button type="button">Agregar responsable</button></a></p>
    </div>
  `, user);
}

export function leadResponsibleFormPage(
  user: User,
  editing?: LeadResponsible,
  message?: string,
  isError = false
): string {
  const selectedAreas = editing ? leadResponsibleAreas(editing) : [];
  return layout(editing ? 'Editar responsable' : 'Nuevo responsable', `
    <section class="hero">
      ${backButton(RESPONSIBLES_BASE, 'Responsables de área')}
      <h1>${editing ? 'Editar responsable' : 'Nuevo responsable'}</h1>
      <p>La persona recibe por email los avisos de leads e inbound de las áreas que marques, solo cuando el chat integrado no está conectado.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <form method="POST" action="${editing ? `${RESPONSIBLES_BASE}/${editing.id}` : RESPONSIBLES_BASE}">
        <label for="name">Nombre</label>
        <input type="text" id="name" name="name" value="${escapeHtml(editing?.name ?? '')}" required placeholder="Ej.: Ana Pérez">

        <label for="email">Email</label>
        <input type="email" id="email" name="email" value="${escapeHtml(editing?.email ?? '')}" required placeholder="ana@comway.com.ar">

        <label>Áreas</label>
        <div style="display:flex; flex-wrap:wrap; gap:12px;">${areaCheckboxes(selectedAreas)}</div>
        <small>Podés marcar más de una: el responsable recibe los avisos de cada área marcada.</small>

        <div class="actions">
          <button type="submit">${editing ? 'Guardar cambios' : 'Agregar responsable'}</button>
          <a href="${RESPONSIBLES_BASE}" style="margin-left:8px;"><button type="button" class="secondary">Cancelar</button></a>
        </div>
      </form>
    </div>
  `, user);
}
