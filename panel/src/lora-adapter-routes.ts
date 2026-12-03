/**
 * lora-adapter-routes.ts - Admin UI de ajuste fino por tenant (SOTA fase 5).
 *
 * GET /admin/settings/llm-adapters: estado por tenant (drafts aprobados/
 * rechazados, pares de entrenamiento disponibles y adapter registrado),
 * descarga del dataset JSONL de aprobaciones, script de entrenamiento
 * Unsloth/QLoRA en un <details> para copiar, y formulario para registrar el
 * adapter GGUF entrenado (se guarda en app_settings, sin migraciones).
 *
 * El panel NO entrena en el servidor: solo exporta datos + genera el script;
 * el entrenamiento corre en Colab/GPU local y el .gguf resultante se registra
 * acá. Fase 6 (hecha): el adapter registrado se usa solo en las llamadas
 * locales de su tenant cuando el flag está ON (badge "En uso" en la tabla;
 * resolución en src/llm.ts).
 *
 * Feature flag `lora_adapters` OFF por defecto: cuando OFF las rutas
 * devuelven un aviso amable con link a Configuracion → Modulos, nunca un 403
 * (status 200). Los POSTs pasan por csrfMiddleware (/admin/*) y el token se
 * inyecta solo en los formularios (views.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Hono } from 'hono';
import { existsSync, statSync } from 'fs';
import { layout, escapeHtml } from './views';
import { getFeatureOverride, db } from './db';
import { getTenantContext } from './tenant';
import { audit } from './rbac';
import {
  countDraftDecisions,
  countTrainingPairs,
  exportApprovalDataset,
  getRegisteredAdapter,
  listRegisteredAdapters,
  registerAdapter,
  resolveAdapterModelForTenant,
  trainingScript,
  validateAdapterFile,
  DEFAULT_BASE_MODEL,
  type LoraAdapterRecord,
} from './lora-pipeline';

const BASE = '/admin/settings/llm-adapters';
const LAYERS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:8px"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>';

type RequireAuth = (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => (c: any) => Promise<Response>;

type PageUser = { username: string; role: string };

/** Flag gate: DEFAULT_OFF, cualquier cosa que no sea un true explicito es OFF. */
function loraAdaptersEnabled(): boolean {
  return getFeatureOverride('lora_adapters') === true;
}

interface TenantStatusRow {
  tenantId: string;
  approved: number;
  rejected: number;
  pairs: number;
  adapter: LoraAdapterRecord | null;
}

/** Tenants visibles para el request: el dueño ve todos; un tenant, solo el suyo. */
function visibleTenants(c: any): string[] {
  const ctx = getTenantContext(c);
  if (!ctx.isOwner) return [ctx.tenantId ?? 'default'];
  const rows = db
    .prepare(
      `SELECT DISTINCT tenant_id FROM drafts
       WHERE status IN ('approved', 'rejected') AND tenant_id IS NOT NULL`,
    )
    .all() as { tenant_id: string }[];
  return [...new Set([...rows.map((r) => r.tenant_id), ...listRegisteredAdapters().map((a) => a.tenantId)])].sort();
}

function statusRowsFor(c: any): TenantStatusRow[] {
  return visibleTenants(c).map((tenantId) => {
    const counts = countDraftDecisions(tenantId);
    return {
      tenantId,
      approved: counts.approved,
      rejected: counts.rejected,
      pairs: countTrainingPairs(tenantId),
      adapter: getRegisteredAdapter(tenantId),
    };
  });
}

/** Resuelve el tenant objetivo de un request, fail-closed fuera del scope. */
function resolveTargetTenant(c: any, requested: string | undefined): string | null {
  const ctx = getTenantContext(c);
  if (!ctx.isOwner) return ctx.tenantId ?? 'default';
  if (requested && /^[\w.-]+$/.test(requested)) return requested;
  return null;
}

function statusTable(rows: TenantStatusRow[]): string {
  if (rows.length === 0) {
    return `
      <div class="card">
        <h2>Estado por espacio de trabajo</h2>
        <p style="color:var(--muted)">Todavía no hay borradores aprobados ni rechazados en ningún
          espacio de trabajo. Los pares de entrenamiento salen de esas decisiones humanas.</p>
      </div>`;
  }
  // Fase 6: con el flag ON y adapter resolviendo para el tenant, las llamadas
  // locales de ese espacio ya usan el modelo del adapter (src/llm.ts).
  const flagOn = loraAdaptersEnabled();
  const body = rows
    .map((row) => {
      const inUse =
        flagOn && row.adapter && resolveAdapterModelForTenant(row.tenantId)
          ? ` <span class="badge active" title="Con el módulo activado, las llamadas locales de este espacio usan este modelo">En uso</span>`
          : '';
      const adapter = row.adapter
        ? `<strong>${escapeHtml(row.adapter.name)}</strong>${inUse}<br>
           <span style="color:var(--muted)">${escapeHtml(row.adapter.model)} ·
           ${escapeHtml(new Date(row.adapter.created_at).toLocaleString('es-AR', { hour12: false }))}</span>`
        : '<span style="color:var(--muted)">—</span>';
      const exportCell =
        row.pairs > 0
          ? `<a class="btn" href="${BASE}/dataset?tenant=${encodeURIComponent(row.tenantId)}">Exportar dataset</a>`
          : '<span style="color:var(--muted)">sin pares</span>';
      return `
        <tr>
          <td><strong>${escapeHtml(row.tenantId)}</strong></td>
          <td>${row.approved}</td>
          <td>${row.rejected}</td>
          <td>${row.pairs}</td>
          <td>${adapter}</td>
          <td>${exportCell}</td>
        </tr>`;
    })
    .join('');
  return `
    <div class="card">
      <h2>Estado por espacio de trabajo</h2>
      <p class="hint">Los pares de entrenamiento se arman desde los borradores aprobados y
        rechazados de cada espacio de trabajo (mismo brief, dos desenlaces).</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Espacio de trabajo</th><th>Aprobados</th><th>Rechazados</th><th>Pares DPO</th><th>Adapter registrado</th><th>Dataset</th></tr></thead>
        <tbody>${body}</tbody>
      </table></div>
    </div>`;
}

function scriptBlock(tenantHint: string): string {
  const datasetName = `lora-dataset-${tenantHint || 'tenant'}.jsonl`;
  const script = trainingScript({ datasetPath: datasetName });
  return `
    <div class="card">
      <h2>Script de entrenamiento</h2>
      <p class="hint">El entrenamiento corre en Google Colab o en una GPU local: el panel no
        entrena en el servidor. Descargá el dataset del espacio de trabajo, subilo al entorno
        de Colab y pegá este script. Devuelve un <code>adapter.gguf</code> para registrar abajo.</p>
      <details>
        <summary style="cursor:pointer"><strong>Ver script Unsloth/QLoRA (copiar)</strong></summary>
        <pre style="white-space:pre-wrap;max-height:480px;overflow:auto;background:var(--bg-alt,#f6f8fa);padding:12px;border-radius:8px;margin-top:12px">${escapeHtml(script)}</pre>
      </details>
    </div>`;
}

function registerForm(c: any, rows: TenantStatusRow[]): string {
  const ctx = getTenantContext(c);
  const tenantField = ctx.isOwner
    ? rows.length > 0
      ? `<label>Espacio de trabajo
           <select name="tenant" required>
             ${rows.map((r) => `<option value="${escapeHtml(r.tenantId)}">${escapeHtml(r.tenantId)}</option>`).join('')}
           </select>
         </label>`
      : `<label>Espacio de trabajo
           <input type="text" name="tenant" required placeholder="mi-espacio">
         </label>`
    : `<input type="hidden" name="tenant" value="${escapeHtml(ctx.tenantId ?? 'default')}">`;
  return `
    <div class="card">
      <h2>Registrar adapter</h2>
      <p class="hint">Cuando el entrenamiento terminó, copiá el <code>.gguf</code> al servidor
        (por ejemplo <code>/var/lib/reteia/adapters/</code>) y registralo acá para que quede
        asociado al espacio de trabajo.</p>
      <form method="POST" action="${BASE}/adapter">
        ${tenantField}
        <label>Nombre del adapter
          <input type="text" name="name" required placeholder="reteia-mi-tenant-q4_k_m.gguf">
        </label>
        <label>Path del archivo en el servidor
          <input type="text" name="path" required placeholder="/var/lib/reteia/adapters/adapter.gguf">
        </label>
        <label>Modelo base
          <input type="text" name="model" value="${escapeHtml(DEFAULT_BASE_MODEL)}">
        </label>
        <label style="display:flex;align-items:center;gap:8px">
          <input type="checkbox" name="check_file" value="1">
          <span>Validar que el archivo exista en el servidor y tenga un tamaño razonable (10 MB – 2 GB)</span>
        </label>
        <button type="submit" class="btn btn-primary">Registrar adapter</button>
      </form>
    </div>`;
}

function flash(message: string | undefined, isError: boolean): string {
  if (!message) return '';
  const cls = isError ? 'error' : 'success';
  return `<div class="card"><p><span class="badge ${cls}">${escapeHtml(message)}</span></p></div>`;
}

/** Pagina principal del modulo. */
function adaptersPage(
  user: PageUser,
  c: any,
  rows: TenantStatusRow[],
  message?: string,
  isError = false,
): string {
  const scopeLabel = getTenantContext(c).isOwner
    ? 'Todos los espacios de trabajo (vista del dueño)'
    : `Espacio de trabajo <strong>${escapeHtml(getTenantContext(c).tenantId ?? 'default')}</strong>`;
  return layout(
    'Adapters LoRA',
    `
    <section class="hero">
      <h1>${LAYERS_SVG} Adapters LoRA</h1>
      <p>Ajuste fino por espacio de trabajo desde las aprobaciones humanas de borradores:
        exportás el dataset, entrenás con QLoRA en una GPU externa y registrás el adapter para Ollama.</p>
    </section>
    ${flash(message, isError)}
    <div class="card">
      <h2>Resumen</h2>
      <p>${scopeLabel}</p>
    </div>
    ${statusTable(rows)}
    ${scriptBlock(getTenantContext(c).isOwner ? '' : (getTenantContext(c).tenantId ?? 'default'))}
    ${registerForm(c, rows)}
    `,
    user,
  );
}

/** Aviso amable cuando el modulo esta OFF (no 403, status 200). */
function adaptersDisabledPage(user: PageUser): string {
  // CW-202: the sidebar group is "Configurar", not "Configuración" — menu copy fix.
  return layout(
    'Adapters LoRA',
    `
    <section class="hero">
      <h1>${LAYERS_SVG} Adapters LoRA</h1>
      <p>Ajuste fino por espacio de trabajo desde las aprobaciones humanas de borradores.</p>
    </section>
    <div class="card">
      <h2>Módulo no activado</h2>
      <p>El ajuste fino por espacio de trabajo viene apagado por defecto. Podés activarlo desde
        <a href="/admin/modules">Configurar → Módulos</a>: con el módulo encendido se habilita
        la exportación del dataset, el script de entrenamiento y el registro de adapters.</p>
    </div>
    `,
    user,
  );
}

/**
 * createLoraAdapterRoutes - Build the /admin/settings/llm-adapters router.
 *
 * @param requireAuth - Permission-aware middleware factory from index.ts.
 */
export function createLoraAdapterRoutes(requireAuth: RequireAuth) {
  const app = new Hono();

  app.get('/', requireAuth(async (c: any, user: any) => {
    if (!loraAdaptersEnabled()) {
      return c.html(adaptersDisabledPage(user));
    }
    return c.html(
      adaptersPage(user, c, statusRowsFor(c), c.req.query('message'), c.req.query('error') === '1'),
    );
  }, 'settings.view'));

  // Descarga del dataset JSONL de un tenant (adjunto, no inline).
  app.get('/dataset', requireAuth(async (c: any, _user: any) => {
    if (!loraAdaptersEnabled()) {
      return c.html(adaptersDisabledPage(_user));
    }
    const tenantId = resolveTargetTenant(c, c.req.query('tenant'));
    if (!tenantId) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('Indicá un espacio de trabajo válido.')}`);
    }
    const jsonl = exportApprovalDataset(tenantId);
    if (!jsonl) {
      return c.redirect(
        `${BASE}?error=1&message=${encodeURIComponent(`El espacio de trabajo "${tenantId}" no tiene pares suficientes (mínimo 20) todavía.`)}`,
      );
    }
    audit(c, 'export', 'lora_dataset', tenantId, `pares DPO exportados`);
    c.header('Content-Type', 'application/jsonl');
    c.header('Content-Disposition', `attachment; filename="lora-dataset-${tenantId}.jsonl"`);
    return c.body(jsonl);
  }, 'settings.view'));

  // Registro del adapter GGUF entrenado (persiste en app_settings).
  app.post('/adapter', requireAuth(async (c: any, user: any) => {
    if (!loraAdaptersEnabled()) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('El módulo de adapters LoRA no está activado.')}`);
    }
    const body = await c.req.parseBody();
    const tenantId = resolveTargetTenant(c, String(body.tenant || ''));
    const name = String(body.name || '').trim();
    const path = String(body.path || '').trim();
    const model = String(body.model || '').trim() || DEFAULT_BASE_MODEL;
    if (!tenantId) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('Indicá un espacio de trabajo válido.')}`);
    }
    if (!name || !path) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('El nombre y el path del archivo son obligatorios.')}`);
    }
    if (!name.toLowerCase().endsWith('.gguf')) {
      return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('El archivo debe tener extensión .gguf.')}`);
    }
    if (String(body.check_file || '') === '1') {
      if (!existsSync(path)) {
        return c.redirect(`${BASE}?error=1&message=${encodeURIComponent('No se encontró el archivo en ese path del servidor.')}`);
      }
      const check = validateAdapterFile(name, statSync(path).size);
      if (!check.ok) {
        return c.redirect(`${BASE}?error=1&message=${encodeURIComponent(check.error || 'Archivo inválido.')}`);
      }
    }
    registerAdapter(tenantId, { name, path, model });
    audit(c, 'create', 'lora_adapter', tenantId, `adapter=${name} model=${model}`);
    return c.redirect(`${BASE}?message=${encodeURIComponent(`Adapter "${name}" registrado para el espacio de trabajo "${tenantId}".`)}`);
  }, 'settings.edit'));

  return app;
}
