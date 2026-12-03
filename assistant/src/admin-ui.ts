/**
 * @file admin-ui.ts
 * @brief Server-rendered admin UI for the assistant: /admin/ai + first-run wizard (F2).
 *
 * @description
 * Browser administration for the whole env-based config contract (config.ts):
 *   - `/admin/ai?tab=providers|rag|guardrails|leads|quickanswers|landing` — tabs of
 *     plain HTML forms; env-backed tabs save through `setEnvAndPersist()`
 *     (envfile.ts) and answer POST-redirect-GET with a flash message
 *     ("Guardado. Reinicio pendiente."). The quickanswers tab instead edits
 *     `data/quick-answers.md` directly and applies instantly (no restart).
 *     A red **Guardar y reiniciar** button additionally self-restarts the
 *     service (detached SIGTERM after a 1s grace so the redirect flushes
 *     first; the unit's Restart=always brings it back — no root needed under
 *     NoNewPrivileges).
 *   - Provider cards: catalog order, live status from `buildLlmChain()` /
 *     `process.env` (saved values are visible immediately), masked keys
 *     (last 4 only), per-provider [Probar] direct ping (provider-test.ts),
 *     [Deshabilitar]/[Habilitar] via `<P>_DISABLED`, and a "Test full chain"
 *     button that runs the real cascade (llm.ts routeChat).
 *   - `/admin/wizard?step=1..5` — first-run wizard (master switch + site URL →
 *     provider keys → RAG → leads → summary). Every step saves via envfile
 *     before advancing; steps 2-4 have a "skip" link.
 *
 * Security: every route guards with `requireAdminPage()` and every POST
 * verifies the CSRF nonce (admin-auth.ts). Every env/user-controlled string
 * is escaped through esc() and secrets are masked. Flash messages live in an
 * in-memory one-shot Map referenced by an opaque query param.
 *
 * Related files:
 *   - `admin-auth.ts`: login + session + nonce.
 *   - `envfile.ts`: persistence.
 *   - `provider-test.ts`: direct provider ping.
 */

import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { config, buildLlmChain, LLM_PROVIDER_CATALOG, resolveGuardSemanticConfig } from './config';
import { setEnvAndPersist, resolveEnvPath } from './envfile';
import { issueCsrfNonce, requireAdminPage, verifyCsrfNonce, isSecureRequest } from './admin-auth';
import { esc, maskSecret, pageLayout } from './admin-html';
import { resolveProvider, pingProvider } from './provider-test';
import { routeChat } from './llm';
import { indexStats, indexStatus, runIndexing } from './indexer';
import { indexUpload, indexWebPage, listDocuments, removeDocument } from './documents';
import { createSource, deleteSource, formatRunDays, listSources, reindexSourceById, toggleSource, updateSource, validateSourceInput } from './sources';
import { getMasterPrompt } from './master-prompt';
import { sendEmailSmtp } from './smtp';
import { listQuickAnswers, readQuickAnswersMd, saveQuickAnswers } from './quickanswers';
import { promptGuardPresent, downloadPromptGuard } from './promptguard';
import { ollamaGuardModelStatus, pullOllamaGuardModel, type OllamaModelStatus } from './llm-guard';

// ---------------------------------------------------------------------------
// Flash messages (in-memory, one-shot)
// ---------------------------------------------------------------------------

interface Flash {
  kind: 'ok' | 'error' | 'info';
  text: string;
}

const flashes = new Map<string, Flash>();

/** Store a flash message; returns the opaque id to append to the redirect. */
export function setFlash(kind: Flash['kind'], text: string): string {
  const id = randomUUID();
  flashes.set(id, { kind, text: text.slice(0, 500) });
  return id;
}

/** Read (and consume) a flash by id. */
export function takeFlash(id: unknown): Flash | null {
  if (typeof id !== 'string' || id === '') return null;
  const flash = flashes.get(id) || null;
  flashes.delete(id);
  return flash;
}

function flashHtml(flash: Flash | null): string {
  if (!flash) return '';
  return `<div class="flash ${esc(flash.kind)}">${esc(flash.text)}</div>`;
}

// ---------------------------------------------------------------------------
// Self restart (Guardar y reiniciar)
// ---------------------------------------------------------------------------

/**
 * Default restart: detached shell that waits 1s (so the HTTP redirect is
 * already flushed by the time the process dies) and then kills THIS process
 * with SIGTERM. The unit has Restart=always (RestartSec=5), so systemd
 * brings the service back without needing root — this deliberately avoids
 * `systemctl restart` because NoNewPrivileges=true blocks sudo/setuid.
 */
function defaultRestart(): void {
  Bun.spawn(['sh', '-c', `sleep 1; kill -TERM ${process.pid}`], {
    stdout: 'ignore',
    stderr: 'ignore',
    stdin: 'ignore',
  });
}

let restartImpl: () => void = defaultRestart;

/** Test seam: swap the restart side effect. */
export function __setRestartForTest(fn?: () => void): void {
  restartImpl = fn || defaultRestart;
}

// ---------------------------------------------------------------------------
// Small HTML field helpers (all values escaped)
// ---------------------------------------------------------------------------

function hidden(name: string, value: string): string {
  return `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`;
}

function textField(label: string, name: string, value: string, placeholder = ''): string {
  return `<div><label>${esc(label)}</label><input type="text" name="${esc(name)}" value="${esc(value)}" placeholder="${esc(placeholder)}"></div>`;
}

function numField(label: string, name: string, value: string | number, placeholder = ''): string {
  return `<div><label>${esc(label)}</label><input type="number" name="${esc(name)}" value="${esc(String(value))}" placeholder="${esc(placeholder)}"></div>`;
}

const DAY_LABELS = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
/** Weekday checkboxes (day_0..day_6) + run-hour select + priority, one block. */
function scheduleField(runDays: string, runHour: number, priority: number): string {
  const selected =
    (runDays || '').trim() === ''
      ? [0, 1, 2, 3, 4, 5, 6]
      : runDays
          .split(',')
          .map((d) => parseInt(d.trim(), 10))
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const boxes = DAY_LABELS.map(
    (label, i) =>
      `<label style="display:inline-flex;align-items:center;gap:.2rem;margin-right:.4rem;white-space:nowrap"><input type="checkbox" name="day_${i}" value="1" ${selected.includes(i) ? 'checked' : ''}> ${label}</label>`,
  ).join('');
  const hours = Array.from(
    { length: 24 },
    (_, h) => `<option value="${h}" ${h === runHour ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`,
  ).join('');
  return (
    `<div><label>Programación — días (D=dom … S=sáb, todos = diario), hora desde la que corre y prioridad (mayor primero)</label>` +
    `<div>${boxes}</div>` +
    `<div style="display:flex;gap:.5rem;margin-top:.3rem"><select name="run_hour">${hours}</select>` +
    `<input type="number" name="priority" value="${esc(String(priority))}" placeholder="Prioridad" style="width:8rem"></div></div>`
  );
}

function passField(label: string, name: string, currentMasked: string): string {
  const hint = currentMasked
    ? `Actual: <code>${esc(currentMasked)}</code> (dejá vacío para no cambiarla)`
    : 'Sin clave guardada';
  return `<div><label>${esc(label)}</label><input type="password" name="${esc(name)}" placeholder="••••••" autocomplete="new-password"><span class="muted">${hint}</span></div>`;
}

function checkbox(label: string, name: string, checked: boolean): string {
  return `<div><label><input type="checkbox" name="${esc(name)}" value="true" ${checked ? 'checked' : ''}> ${esc(label)}</label></div>`;
}

function csrfField(nonce: string): string {
  return hidden('csrf', nonce);
}

/** Select dropdown (all values escaped). */
function selectField(label: string, name: string, options: { value: string; label: string; selected?: boolean }[]): string {
  const opts = options
    .map((o) => `<option value="${esc(o.value)}"${o.selected ? ' selected' : ''}>${esc(o.label)}</option>`)
    .join('');
  return `<div><label>${esc(label)}</label><select name="${esc(name)}">${opts}</select></div>`;
}

const GUARD_MODE_OPTIONS = (current: string) =>
  [
    { value: 'off', label: 'Apagado', selected: current === 'off' },
    { value: 'audit', label: 'Audit (solo registra)', selected: current === 'audit' },
    { value: 'enforce', label: 'Enforce (bloquea)', selected: current === 'enforce' },
  ];

/** Ollama guard-model badge status, cached 60s (the /api/tags call is remote). */
let ollamaStatusCache: { at: number; status: OllamaModelStatus } | null = null;
async function cachedOllamaGuardModelStatus(): Promise<OllamaModelStatus> {
  if (ollamaStatusCache && Date.now() - ollamaStatusCache.at < 60_000) return ollamaStatusCache.status;
  const status = await ollamaGuardModelStatus();
  ollamaStatusCache = { at: Date.now(), status };
  return status;
}

/** Save bar present in every tab form: normal save + red save-and-restart. */
function saveBar(): string {
  return (
    `<div class="actions"><button type="submit" name="restart" value="">Guardar</button>` +
    `<button type="submit" name="restart" value="1" class="danger">Guardar y reiniciar</button>` +
    `<span class="muted">Los cambios se aplican al reiniciar el servicio.</span></div>`
  );
}

// ---------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------

async function parseForm(c: { req: { parseBody: () => Promise<Record<string, unknown>> } }): Promise<Record<string, string>> {
  const raw = await c.req.parseBody();
  // Stash the raw body (incl. File entries) so multipart handlers (upload) can
  // reach the file after the CSRF check consumed the form.
  (c as any).__rawFormBody = raw;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

/** Sanitize a numeric form field: '' = unset (default), junk = unset. */
function numValue(raw: string | undefined): string {
  if (raw === undefined || raw.trim() === '') return '';
  const n = parseFloat(raw);
  return Number.isFinite(n) ? String(n) : '';
}

function strValue(raw: string | undefined): string {
  return raw === undefined ? '' : raw.trim();
}

/** Open-redirect guard for internal redirect targets. */
function safeNext(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string' || !raw.startsWith('/admin/') || raw.startsWith('//')) return fallback;
  return raw;
}

function boolEnv(name: string): boolean {
  return ['1', 'true', 'yes', 'on'].includes((process.env[name] || '').toLowerCase());
}

function publicUrl(c: { req: { url: string; header: (n: string) => string | undefined } }): string {
  const proto = (c.req.header('x-forwarded-proto') || new URL(c.req.url).protocol.replace(':', '')).split(',')[0].trim();
  return `${proto}://${new URL(c.req.url).host}`;
}

/** Guard wrapper for page routes: redirect to login or 403 for bad CSRF. */
function guardPage(c: any): Response | null {
  return requireAdminPage(c);
}

async function guardPost(c: any): Promise<Response | null> {
  const denied = requireAdminPage(c);
  if (denied) return denied;
  const body = await parseForm(c);
  if (!verifyCsrfNonce(body.csrf)) {
    return c.html(pageLayout('CSRF', `<h1>Administración</h1><div class="flash error">Token CSRF inválido o expirado. Volvé a la página anterior e intentá de nuevo.</div>`), 403);
  }
  (c as any).__formBody = body;
  return null;
}

// ---------------------------------------------------------------------------
// Shared chrome (nav tabs)
// ---------------------------------------------------------------------------

const TABS = [
  { id: 'providers', label: 'Providers' },
  { id: 'rag', label: 'RAG' },
  { id: 'guardrails', label: 'Guardrails' },
  { id: 'leads', label: 'Leads' },
  { id: 'quickanswers', label: 'Respuestas' },
  { id: 'landing', label: 'Landing' },
] as const;

type TabId = (typeof TABS)[number]['id'];

function nav(active: TabId): string {
  const links = TABS.map(
    (t) => `<a href="/admin/ai?tab=${t.id}" ${t.id === active ? 'class="active"' : ''}>${esc(t.label)}</a>`
  ).join('');
  return `<nav class="tabs">${links}<a href="/admin/wizard">Asistente de configuración</a></nav>`;
}

function header(c: any, active: TabId, flash: Flash | null, body: string): Response {
  const enabledBadge = config.enabled
    ? '<span class="badge ok">asistente ACTIVO</span>'
    : '<span class="badge err">asistente OFF</span>';
  const html = pageLayout(
    'Admin AI',
    `<h1>Asistente IA — Comway ${enabledBadge}</h1>` +
      `<p class="muted">Servicio: <code>${esc(publicUrl(c))}</code> · <a href="/health">/health</a> · <a href="https://www.comway.com.ar">sitio clásico</a></p>` +
      nav(active) +
      flashHtml(flash) +
      body
  );
  return c.html(html, 200, { 'Cache-Control': 'no-store' });
}

// ---------------------------------------------------------------------------
// Tab: providers
// ---------------------------------------------------------------------------

interface ProviderView {
  name: string;
  envPrefix: string | null; // null = ollama family
  defaultEndpoint: string;
  defaultModel: string;
  hasKey: boolean;
  disabled: boolean;
  active: boolean;
  maskedKey: string;
  model: string;
  endpoint: string;
  timeout: string;
}

function providerViews(): ProviderView[] {
  const chainNames = new Set(buildLlmChain().map((p) => p.name));
  const views: ProviderView[] = LLM_PROVIDER_CATALOG.map((entry) => {
    const apiKey = process.env[`${entry.envPrefix}_API_KEY`] || '';
    const disabled = boolEnv(`${entry.envPrefix}_DISABLED`);
    return {
      name: entry.name,
      envPrefix: entry.envPrefix,
      defaultEndpoint: entry.endpoint,
      defaultModel: entry.defaultModel,
      hasKey: apiKey.length > 0,
      disabled,
      active: chainNames.has(entry.name),
      maskedKey: maskSecret(apiKey),
      model: process.env[`${entry.envPrefix}_MODEL`] || '',
      endpoint: process.env[`${entry.envPrefix}_ENDPOINT`] || '',
      timeout: process.env[`${entry.envPrefix}_TIMEOUT_MS`] || '',
    };
  });
  const ollamaKey = process.env.ASSISTANT_LLM_OLLAMA_API_KEY || '';
  views.push({
    name: 'ollama',
    envPrefix: null,
    defaultEndpoint: process.env.OLLAMA_BASE_URL || 'http://192.168.200.2:11435',
    defaultModel: 'qwen3:8b',
    hasKey: true, // local, no key needed
    disabled: !boolEnv('ASSISTANT_LLM_OLLAMA_ENABLED'),
    active: chainNames.has('ollama'),
    maskedKey: maskSecret(ollamaKey),
    model: process.env.ASSISTANT_LLM_OLLAMA_MODEL || '',
    endpoint: process.env.ASSISTANT_LLM_OLLAMA_ENDPOINT || '',
    timeout: process.env.ASSISTANT_LLM_OLLAMA_TIMEOUT_MS || '',
  });
  return views;
}

function providerStatusBadge(view: ProviderView): string {
  if (!view.hasKey) return '<span class="badge err">✖ sin clave</span>';
  if (view.disabled) return '<span class="badge off">⏸ deshabilitado</span>';
  if (view.active) return '<span class="badge ok">✔ en la cadena</span>';
  return '<span class="badge off">⏸ deshabilitado</span>';
}

function providerCard(view: ProviderView, index: number, nonce: string): string {
  const p = view.envPrefix;
  const keyInput = p
    ? passField('Clave API', 'api_key', view.maskedKey)
    : passField('Clave API (opcional, ej. con Ollama en nube)', 'api_key', view.maskedKey);
  const toggleForm = view.disabled
    ? `<form method="post" action="/admin/api/toggle-provider" class="inline">${csrfField(nonce)}${hidden('provider', view.name)}${hidden('disabled', '0')}<button type="submit" class="secondary">Habilitar</button></form>`
    : `<form method="post" action="/admin/api/toggle-provider" class="inline">${csrfField(nonce)}${hidden('provider', view.name)}${hidden('disabled', '1')}<button type="submit" class="secondary">Deshabilitar</button></form>`;
  return (
    `<div class="card"><h3><span class="badge">${index}</span> ${esc(view.name)} ${providerStatusBadge(view)}</h3>` +
    (!view.hasKey && p ? `<p class="muted">Este provider no entra en la cadena hasta que guardes una clave.</p>` : '') +
    `<form method="post" action="/admin/ai/save">${csrfField(nonce)}${hidden('tab', 'providers')}${hidden('provider', view.name)}` +
    `<div class="row">` +
    textField('Modelo', 'model', view.model, view.defaultModel || 'requerido (sin default)') +
    textField('Endpoint (vacío = default)', 'endpoint', view.endpoint, view.defaultEndpoint) +
    numField('Timeout (ms)', 'timeout_ms', view.timeout, p ? process.env.ASSISTANT_LLM_TIMEOUT_MS || '30000' : '60000') +
    `</div>` +
    keyInput +
    saveBar() +
    `</form>` +
    `<div class="actions">` +
    `<form method="post" action="/admin/api/test-provider" class="inline">${csrfField(nonce)}${hidden('provider', view.name)}<button type="submit" class="secondary">Probar</button></form>` +
    toggleForm +
    `</div></div>`
  );
}

function providersTab(c: any, nonce: string): string {
  const views = providerViews();
  const chain = buildLlmChain();
  const chainSummary = chain.length
    ? chain.map((p, i) => `${i + 1}. ${p.name} (${p.model})`).join(' → ')
    : 'Cadena vacía — guardá al menos una clave de provider.';
  return (
    `<p class="muted">Cadena actual (orden de fallback): ${esc(chainSummary)}</p>` +
    `<form method="post" action="/admin/api/test-chain">${csrfField(nonce)}<button type="submit">Test full chain (ping a través de la cadena)</button></form>` +
    views.map((view, i) => providerCard(view, i + 1, nonce)).join('')
  );
}

// ---------------------------------------------------------------------------
// Tab: rag
// ---------------------------------------------------------------------------

function ragTab(nonce: string): string {
  const docs = indexStatus();
  const rows = docs.length
    ? docs
        .map(
          (d) =>
            `<tr><td>${esc(d.title || d.source)}</td><td><code>${esc(d.source)}</code></td><td>${d.chunks}</td><td class="muted">${esc(d.updated_at)}</td></tr>`
        )
        .join('')
    : `<tr><td colspan="4" class="muted">Todavía no hay páginas indexadas.</td></tr>`;
  return (
    `<form method="post" action="/admin/ai/save">${csrfField(nonce)}${hidden('tab', 'rag')}` +
    `<div class="card"><h3>Sitio a indexar</h3><div class="row">` +
    textField('URL base del sitio', 'site_base', config.siteBaseUrl, 'https://www.comway.com.ar') +
    textField('Paths extra (coma)', 'site_paths', config.sitePaths.join(', ')) +
    textField('Prefijos permitidos (coma)', 'crawl_prefixes', config.crawlAllowPrefixes.join(', ')) +
    `</div><div class="row">` +
    numField('Máx páginas', 'crawl_max_pages', config.crawlMaxPages) +
    numField('Timeout de fetch (ms)', 'crawl_timeout_ms', config.crawlTimeoutMs) +
    `</div></div>` +
    `<div class="card"><h3>Umbral anti-alucinación (RAG)</h3><div class="row">` +
    numField('Umbral de similitud (0-1)', 'rag_threshold', config.ragThreshold) +
    numField('Top-k chunks', 'rag_top_k', config.ragTopK) +
    numField('Máx caracteres de contexto', 'rag_max_context_chars', config.ragMaxContextChars) +
    numField('Umbral léxico (modo degradado)', 'rag_lexical_threshold', config.ragLexicalThreshold) +
    `</div></div>` +
    `<div class="card"><h3>Embeddings</h3><div class="row">` +
    `<div><label>Provider</label><select name="embed_provider"><option value="ollama" ${config.embedProvider === 'ollama' ? 'selected' : ''}>ollama</option><option value="openai_compatible" ${config.embedProvider === 'openai_compatible' ? 'selected' : ''}>openai_compatible</option></select></div>` +
    textField('Endpoint', 'embed_endpoint', config.embedEndpoint) +
    textField('Modelo', 'embed_model', config.embedModel) +
    `</div>` +
    passField('API key (vacío = no cambiar)', 'embed_api_key', maskSecret(config.embedApiKey)) +
    `</div>` +
    saveBar() +
    `</form>` +
    `<div class="card" id="docs"><h3>Documentos indexados (${docs.length})</h3>` +
    `<table><tr><th>Título</th><th>Fuente</th><th>Chunks</th><th>Indexado</th></tr>${rows}</table>` +
    `<div class="actions"><form method="post" action="/admin/api/reindex" class="inline">${csrfField(nonce)}<button type="submit" class="secondary">Re-indexar ahora</button></form>` +
    `<span class="muted">Re-crawlea el sitio y reconstruye el índice (tarda unos segundos; el request espera). Las fuentes adicionales de abajo NO se borran.</span></div></div>` +
    sourcesCard(nonce) +
    sourcesCronCard(nonce)
  );
}

// ---------------------------------------------------------------------------
// Tab: rag — scheduled external sources (cron-like incremental reindex)
// ---------------------------------------------------------------------------

function sourcesCronCard(nonce: string): string {
  const sources = listSources();
  const rows = sources.length
    ? sources
        .map((s) => {
          const statusBadge =
            s.last_status === 'ok'
              ? '<span class="muted">OK</span>'
              : s.last_status === 'error'
                ? `<span style="color:#b3261e" title="${esc(s.last_error)}">ERROR</span>`
                : s.last_status === 'running'
                  ? '<span class="muted">corriendo…</span>'
                  : '<span class="muted">sin correr</span>';
          const toggleForm =
            `<form method="post" action="/admin/api/sources/toggle" class="inline">${csrfField(nonce)}${hidden('id', String(s.id))}` +
            `<button type="submit" class="secondary">${s.enabled ? 'Deshabilitar' : 'Habilitar'}</button></form>`;
          return (
            `<tr><td><strong>${esc(s.label)}</strong></td><td><code>${esc(s.entry_url)}</code></td>` +
            `<td>${formatRunDays(s.run_days)} · ${String(s.run_hour).padStart(2, '0')}:00${s.priority ? ` · prio ${s.priority}` : ''}</td><td>${s.enabled ? 'sí' : '<span class="muted">no</span>'}</td>` +
            `<td>${statusBadge}</td><td class="muted">${esc(s.last_run_at || '—')}<br>${s.last_pages} págs / ${s.last_chunks} chunks</td>` +
            `<td style="white-space:nowrap">` +
            `<form method="post" action="/admin/api/sources/reindex" class="inline">${csrfField(nonce)}${hidden('id', String(s.id))}<button type="submit" class="secondary">Re-indexar ahora</button></form> ` +
            `${toggleForm} ` +
            `<form method="post" action="/admin/api/sources/delete" class="inline" onsubmit="return confirm('¿Eliminar la fuente y TODO su contenido indexado?')">${csrfField(nonce)}${hidden('id', String(s.id))}<button type="submit" class="secondary">Eliminar</button></form>` +
            `</td></tr>` +
            `<tr><td colspan="7"><details><summary class="muted" style="cursor:pointer">Editar</summary>` +
            `<form method="post" action="/admin/api/sources/update" class="card" style="margin-top:.5rem">${csrfField(nonce)}${hidden('id', String(s.id))}<div class="row">` +
            textField('Etiqueta', 'label', s.label) +
            textField('URL de entrada', 'entry_url', s.entry_url, 'https://blog.ejemplo.com.ar/') +
            `</div><div class="row">` +
            textField('Prefijos permitidos (coma, vacío = solo bajo la URL)', 'allow_prefixes', s.allow_prefixes) +
            scheduleField(s.run_days, s.run_hour, s.priority) +
            `</div><div class="actions"><button type="submit">Guardar fuente</button></div></form></details></td></tr>`
          );
        })
        .join('')
    : `<tr><td colspan="7" class="muted">Todavía no hay fuentes programadas. Agregá el blog de la empresa, una sección pública de LinkedIn, etc.</td></tr>`;
  return (
    `<div class="card"><h3>Fuentes programadas — re-index automático (${sources.length})</h3>` +
    `<p class="muted">Cada fuente se re-crawlea sola en los días y hora que elijas (scheduler interno que revisa cada minuto si alguna fuente está vencida — la carga real solo ocurre en tu horario). La actualización es <strong>incremental</strong>: las páginas que no cambiaron no se vuelven a embeddear, las que cambiaron se actualizan y las que desaparecieron de ESA fuente se dan de baja. ` +
    `El re-index <strong>nunca borra</strong> el sitio base ni las fuentes manuales de arriba. Si un sitio externo bloquea el crawl (p. ej. LinkedIn con pared de login), la corrida se aborta y el índice queda intacto.</p>` +
    `<form method="post" action="/admin/api/sources/create" class="card" style="background:transparent;border-style:dashed">${csrfField(nonce)}<div class="row">` +
    textField('Etiqueta', 'label', '', 'Blog Comway') +
    textField('URL de entrada', 'entry_url', '', 'https://blog.comway.com.ar/') +
    `</div><div class="row">` +
    textField('Prefijos permitidos (coma)', 'allow_prefixes', '', '/posts/, /blog/') +
    scheduleField('', 3, 0) +
    `</div><div class="actions"><button type="submit">Agregar fuente</button></div></form>` +
    `<table><tr><th>Etiqueta</th><th>URL</th><th>Programación</th><th>Activa</th><th>Estado</th><th>Última corrida</th><th>Acciones</th></tr>${rows}</table></div>`
  );
}

// ---------------------------------------------------------------------------
// Tab: rag — admin-fed sources (uploads + arbitrary web pages)
// ---------------------------------------------------------------------------

function sourcesCard(nonce: string): string {
  const docs = listDocuments();
  const rows = docs.length
    ? docs
        .map(
          (d) =>
            `<tr><td>${esc(d.title || d.source)}</td><td><code>${esc(d.source)}</code></td><td>${d.chunks}</td><td class="muted">${esc(d.updated_at)}</td>` +
            `<td><form method="post" action="/admin/api/documents/delete" class="inline">${csrfField(nonce)}${hidden('source', d.source)}<button type="submit" class="secondary">Eliminar</button></form></td></tr>`
        )
        .join('')
    : `<tr><td colspan="5" class="muted">Todavía no hay fuentes adicionales. Subí un archivo o indexá una URL.</td></tr>`;
  return (
    `<div class="card"><h3>Fuentes adicionales del RAG (${docs.length})</h3>` +
    `<p class="muted">Alimentá el asistente sin tocar código: PDF, Word (.docx), Excel (.xlsx), texto/markdown, imágenes (se describen con el modelo de visión) o cualquier página web. ` +
    `Estas fuentes <strong>sobreviven</strong> el re-index del sitio. El re-index nunca las toca.</p>` +
    `<div class="actions"><form method="post" action="/admin/api/documents/upload" enctype="multipart/form-data" class="inline">${csrfField(nonce)}` +
    `<input type="file" name="file" required accept=".pdf,.docx,.xlsx,.xls,.txt,.md,.markdown,.csv,.log,.png,.jpg,.jpeg,.webp,.gif">` +
    `<button type="submit">Subir e indexar</button></form></div>` +
    `<div class="actions"><form method="post" action="/admin/api/documents/add-url" class="inline">${csrfField(nonce)}` +
    `<input type="text" name="url" placeholder="https://…" required style="min-width:22rem">` +
    `<button type="submit" class="secondary">Indexar página web</button></form></div>` +
    `<table><tr><th>Título</th><th>Fuente</th><th>Chunks</th><th>Indexado</th><th></th></tr>${rows}</table></div>`
  );
}

// ---------------------------------------------------------------------------
// Tab: guardrails
// ---------------------------------------------------------------------------

async function guardrailsTab(nonce: string): Promise<string> {
  const g = resolveGuardSemanticConfig();
  const pgPresent = promptGuardPresent();
  const ollamaStatus = g.llmProvider === 'ollama' ? await cachedOllamaGuardModelStatus() : null;

  const pgBadge = pgPresent
    ? `<span class="flash ok" style="display:inline-block">✔ PromptGuard-2 (86M, local) descargado</span>`
    : `<span class="flash error" style="display:inline-block">✘ PromptGuard-2 no descargado — la capa D9 no puede correr</span>` +
      `<form method="post" action="/admin/api/guard/download-promptguard" class="inline">${csrfField(nonce)}` +
      `<button type="submit" class="secondary">Descargar PromptGuard-2 (~1.1 GB)</button></form>`;

  const ollamaBadge =
    ollamaStatus === null
      ? ''
      : ollamaStatus === 'present'
        ? ` <span class="flash ok" style="display:inline-block">✔ Modelo Llama-Guard presente en Ollama</span>`
        : ollamaStatus === 'absent'
          ? ` <span class="flash error" style="display:inline-block">✘ Modelo Llama-Guard ausente en Ollama</span>` +
            `<form method="post" action="/admin/api/guard/pull-ollama-model" class="inline">${csrfField(nonce)}` +
            `<button type="submit" class="secondary">Descargar en Ollama (~1.6 GB)</button></form>`
          : ` <span class="flash info" style="display:inline-block">? No se pudo consultar Ollama (¿clave ASSISTANT_LLM_OLLAMA_API_KEY?)</span>`;

  return (
    `<form method="post" action="/admin/ai/save">${csrfField(nonce)}${hidden('tab', 'guardrails')}` +
    `<div class="card"><h3>Master prompt (v${esc('1.1')})</h3>` +
    `<p class="muted">El prompt del sistema que obliga al modelo a responder SOLO desde el contexto del sitio. Vacío = prompt incorporado por defecto.</p>` +
    `<textarea name="master_prompt" rows="18">${esc(getMasterPrompt())}</textarea></div>` +
    `<div class="card"><h3>Límites por sesión e IP</h3><div class="row">` +
    numField('Máx mensajes por sesión', 'session_max_messages', config.sessionMaxMessages) +
    numField('Intervalo mínimo (ms)', 'session_min_interval_ms', config.sessionMinIntervalMs) +
    numField('Rate: mensajes', 'session_rate_count', config.sessionRateLimitCount) +
    numField('Rate: ventana (ms)', 'session_rate_window_ms', config.sessionRateLimitWindowMs) +
    `</div><div class="row">` +
    numField('IP rate: mensajes', 'ip_rate_count', config.ipRateLimitCount) +
    numField('IP rate: ventana (ms)', 'ip_rate_window_ms', config.ipRateLimitWindowMs) +
    `</div></div>` +
    `<div class="card"><h3>Mensajes y modelo</h3><div class="row">` +
    numField('Máx caracteres por mensaje', 'max_message_chars', config.maxMessageChars) +
    numField('Profundidad de historial (msgs)', 'history_max_messages', config.historyMaxMessages) +
    numField('Timeout global LLM (ms)', 'llm_global_timeout_ms', config.llmGlobalTimeoutMs) +
    `</div><div class="row">` +
    numField('Temperature', 'llm_temperature', config.llmProviders[0]?.temperature ?? 0.4) +
    numField('Máx tokens de salida', 'llm_max_tokens', config.llmProviders[0]?.maxTokens ?? 800) +
    `</div></div>` +
    saveBar() +
    `</form>` +
    /* ---- CW-160 semantic guard (D9 PromptGuard + D10 Llama-Guard) ---- */
    `<div class="card"><h3>Seguridad semántica (CW-160)</h3>` +
    `<p class="muted">Capas sobre el filtro regex: D9 PromptGuard-2 (clasificador ONNX local, multilingüe) y D10 Llama-Guard (LLM de seguridad). Todo apagado por defecto — sin configurar nada, el comportamiento es el de siempre. <code>audit</code> solo registra en el log de seguridad; <code>enforce</code> bloquea. Los errores de una capa no bloquean (fail-open) salvo que actives fail-closed.</p>` +
    `<form method="post" action="/admin/ai/save">${csrfField(nonce)}${hidden('tab', 'guardrails')}` +
    `<div class="row">` +
    selectField('PromptGuard-2 (D9, local)', 'guard_pg_mode', GUARD_MODE_OPTIONS(g.promptGuardMode)) +
    selectField('Llama-Guard LLM (D10)', 'guard_llm_mode', GUARD_MODE_OPTIONS(g.llmMode)) +
    selectField('Proveedor D10', 'guard_llm_provider', [
      { value: 'ollama', label: 'Ollama (local)', selected: g.llmProvider === 'ollama' },
      { value: 'groq', label: 'Groq', selected: g.llmProvider === 'groq' },
      { value: 'openrouter', label: 'OpenRouter', selected: g.llmProvider === 'openrouter' },
      { value: 'siliconflow', label: 'SiliconFlow', selected: g.llmProvider === 'siliconflow' },
      { value: 'custom', label: 'Custom (OpenAI-compatible)', selected: g.llmProvider === 'custom' },
    ]) +
    `</div><div class="row">` +
    textField('Modelo (vacío = default del proveedor)', 'guard_llm_model', g.llmModel, 'llama-guard3:1b') +
    textField('Endpoint (vacío = default del proveedor)', 'guard_llm_endpoint', g.llmEndpoint, 'http://192.168.200.2:11435') +
    numField('Timeout (ms)', 'guard_llm_timeout_ms', g.llmTimeoutMs, '3000') +
    `</div>` +
    passField('API key D10 (vacío = no cambiar)', 'guard_llm_api_key', maskSecret(g.llmApiKey)) +
    checkbox('Fail-closed (bloquear si una capa da error)', 'guard_fail_closed', g.failClosed) +
    saveBar() +
    `</form>` +
    `<div class="actions">${pgBadge}${ollamaBadge}</div>` +
    `<form id="guard-test-form" onsubmit="return false">${csrfField(nonce)}` +
    `<div class="row"><input type="text" id="guard-test-msg" placeholder="Escribí un mensaje de prueba para correr todas las capas…" style="flex:1">` +
    `<button type="button" id="guard-test-btn" class="secondary">Probar</button></div>` +
    `<pre id="guard-test-result" class="muted" style="white-space:pre-wrap"></pre>` +
    `<span class="muted">El nonce CSRF es de un solo uso: recargá la página para probar de nuevo.</span>` +
    `</form>` +
    `<script>document.getElementById('guard-test-btn').addEventListener('click',async()=>{` +
    `const msg=document.getElementById('guard-test-msg').value;` +
    `const csrf=document.querySelector('#guard-test-form input[name=csrf]').value;` +
    `const out=document.getElementById('guard-test-result');` +
    `out.textContent='Probando…';` +
    `try{const r=await fetch('/api/admin/guard/test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:msg,csrf})});` +
    `out.textContent=JSON.stringify(await r.json(),null,2);}catch(e){out.textContent='Error: '+e;}});</script>` +
    `</div>`
  );
}

// ---------------------------------------------------------------------------
// Tab: leads
// ---------------------------------------------------------------------------

function leadsTab(nonce: string): string {
  return (
    `<form method="post" action="/admin/ai/save">${csrfField(nonce)}${hidden('tab', 'leads')}` +
    `<div class="card"><h3>SMTP (alertas de leads)</h3><div class="row">` +
    textField('Host', 'smtp_host', config.smtp.host) +
    numField('Puerto', 'smtp_port', config.smtp.port, '465') +
    textField('Usuario', 'smtp_user', config.smtp.user) +
    `</div>` +
    passField('Contraseña (vacío = no cambiar)', 'smtp_pass', maskSecret(config.smtp.pass)) +
    checkbox('TLS implícito (puerto 465)', 'smtp_secure', config.smtp.secure) +
    `<div class="row">` +
    textField('From (dirección)', 'smtp_from', config.smtp.fromAddress) +
    textField('From (nombre)', 'smtp_from_name', config.smtp.fromName) +
    `</div></div>` +
    `<div class="card"><h3>Destinatarios</h3>` +
    textField('Emails de lead alerts (coma)', 'lead_recipients', config.leadRecipients.join(', ')) +
    saveBar() +
    `</form>` +
    `<div class="actions"><form method="post" action="/admin/api/test-email" class="inline">${csrfField(nonce)}<button type="submit" class="secondary">Enviar email de prueba</button></form>` +
    `<span class="muted">Envía un email de prueba al primer destinatario configurado.</span></div></div>`
  );
}

// ---------------------------------------------------------------------------
// Tab: quickanswers (editable canned answers for the widget chips)
// ---------------------------------------------------------------------------

function quickAnswersTab(nonce: string): string {
  const md = readQuickAnswersMd();
  const entries = listQuickAnswers();
  const preview = entries.length
    ? `<ul>${entries
        .map((e) => `<li><code>${esc(e.component_key)}</code> ${esc(e.trigger)}</li>`)
        .join('')}</ul>`
    : '<p class="muted">Sin respuestas configuradas (o el archivo no se pudo parsear).</p>';
  return (
    `<form method="post" action="/admin/ai/save">${csrfField(nonce)}${hidden('tab', 'quickanswers')}` +
    `<div class="card"><h3>Respuestas rápidas de los chips del widget</h3>` +
    `<p class="muted">Estas preguntas se responden al instante (sin LLM, directo del archivo markdown) con texto, tarjetas con imágenes y CTA tomados del RAG. Todo lo que no esté listado acá va al pipeline normal del LLM. El formato está documentado en el propio archivo.</p>` +
    `<textarea name="quick_md" rows="22" style="width:100%;font-family:monospace">${esc(md)}</textarea>` +
    `<div class="actions"><button type="submit">Guardar respuestas</button>` +
    `<span class="muted">Se aplican al instante, sin reinicio del servicio.</span></div></div>` +
    `<div class="card"><h3>Preguntas detectadas (${entries.length})</h3>${preview}</div>` +
    `</form>`
  );
}

// ---------------------------------------------------------------------------
// Tab: landing
// ---------------------------------------------------------------------------

function landingTab(c: any): string {
  const stats = indexStats();
  const chain = buildLlmChain();
  const enabled = config.enabled;
  return (
    `<div class="card"><h3>Cómo se activa la landing AI-First (honestamente)</h3>` +
    `<p>El sitio estático (Astro) lee <code>PUBLIC_ASSISTANT_ENABLED</code> y <code>PUBLIC_ASSISTANT_API_URL</code> <strong>en build-time</strong>. Esta pantalla controla únicamente el servicio del asistente; el switch de la landing vive en el build del sitio.</p>` +
    `<p>Estado actual del servicio: ${enabled ? '<span class="badge ok">ASSISTANT_ENABLED=true</span>' : '<span class="badge err">ASSISTANT_ENABLED=false</span>'} · ` +
    `providers en cadena: <strong>${chain.length}</strong> · páginas indexadas: <strong>${stats.pages}</strong> · chunks: <strong>${stats.chunks}</strong></p>` +
    `<p>URL pública del asistente: <code>${esc(publicUrl(c))}</code> · estado en vivo: <a href="/health">/health</a></p></div>` +
    `<div class="card"><h3>Deploy para encender la landing</h3>` +
    `<pre>cd /home/claude/comway-FINAL &amp;&amp; \\
PUBLIC_ASSISTANT_ENABLED=true \\
PUBLIC_ASSISTANT_API_URL=https://assistant.comway.com.ar \\
bun run build &amp;&amp; ./scripts/deploy.sh</pre>` +
    `<p class="muted">Para apagarla: mismo comando con <code>PUBLIC_ASSISTANT_ENABLED=false</code>.</p>` +
    `<p>Sitio clásico: <a href="https://www.comway.com.ar">https://www.comway.com.ar</a></p></div>`
  );
}

// ---------------------------------------------------------------------------
// Wizard
// ---------------------------------------------------------------------------

const WIZARD_STEPS = 5;

function wizardChrome(step: number, flash: Flash | null, body: string, nonce: string): string {
  const dots = Array.from({ length: WIZARD_STEPS }, (_, i) => `<span class="badge ${i + 1 === step ? 'ok' : ''}">${i + 1}</span>`).join(' ');
  return pageLayout(
    'Configuración inicial',
    `<h1>Configuración inicial del asistente IA ${dots}</h1>` +
      (step > 1 ? `<p><a href="/admin/ai">← Salir del asistente de configuración</a></p>` : '') +
      flashHtml(flash) +
      body
  );
}

function wizardStep(c: any, step: number, nonce: string): string {
  if (step === 1) {
    return (
      `<form method="post" action="/admin/wizard">${csrfField(nonce)}${hidden('step', '1')}${hidden('action', 'next')}` +
      `<div class="card"><h3>Paso 1 — Interruptor maestro + sitio</h3>` +
      checkbox('Asistente habilitado (ASSISTANT_ENABLED)', 'enabled', config.enabled) +
      textField('URL base del sitio a indexar', 'site_base', config.siteBaseUrl, 'https://www.comway.com.ar') +
      `<p class="muted">Con el interruptor OFF el servicio responde 503 y el widget del sitio no se muestra.</p>` +
      `</div><div class="actions"><button type="submit">Siguiente</button></div></form>`
    );
  }
  if (step === 2) {
    const views = providerViews();
    const cards = views
      .map((view) => {
        const p = view.envPrefix;
        return (
          `<div class="card"><h3>${esc(view.name)} ${providerStatusBadge(view)}</h3>` +
          `<form method="post" action="/admin/wizard">${csrfField(nonce)}${hidden('step', '2')}${hidden('action', 'next')}${hidden('provider', view.name)}` +
          passField(p ? 'Clave API' : 'Clave API (opcional)', 'api_key', view.maskedKey) +
          textField('Modelo', 'model', view.model, view.defaultModel || 'requerido') +
          `<div class="actions"><button type="submit">Guardar y continuar</button></div></form>` +
          `<form method="post" action="/admin/api/test-provider" class="inline">${csrfField(nonce)}${hidden('provider', view.name)}${hidden('next', '/admin/wizard?step=2')}<button type="submit" class="secondary">Probar</button></form>` +
          `</div>`
        );
      })
      .join('');
    return (
      `<p class="muted">Paso 2 — Claves de providers LLM. Guardá las que tengas; la cadena de fallback las usa en orden. Podés probar cada provider y seguir después.</p>` +
      `<p><a href="/admin/wizard?step=3">Omitir este paso →</a></p>` +
      cards +
      `<form method="post" action="/admin/wizard">${csrfField(nonce)}${hidden('step', '2')}${hidden('action', 'next')}<div class="actions"><button type="submit">Siguiente sin guardar</button></div></form>`
    );
  }
  if (step === 3) {
    const stats = indexStats();
    return (
      `<form method="post" action="/admin/wizard">${csrfField(nonce)}${hidden('step', '3')}${hidden('action', 'next')}` +
      `<div class="card"><h3>Paso 3 — RAG (contexto del sitio)</h3>` +
      `<p>Indexado actual: <strong>${stats.pages}</strong> páginas / <strong>${stats.chunks}</strong> chunks. Umbral: <code>${config.ragThreshold}</code>, top-k: <code>${config.ragTopK}</code>.</p>` +
      `<div class="actions"><form></form><button type="submit" form="reindex-wizard" class="secondary">Re-indexar ahora</button></div>` +
      `<div class="row">` +
      numField('Umbral de similitud (0-1)', 'rag_threshold', config.ragThreshold) +
      numField('Top-k chunks', 'rag_top_k', config.ragTopK) +
      numField('Máx caracteres de contexto', 'rag_max_context_chars', config.ragMaxContextChars) +
      `</div></div>` +
      `<div class="actions"><button type="submit">Siguiente</button></div></form>` +
      `<form id="reindex-wizard" method="post" action="/admin/api/reindex">${csrfField(nonce)}${hidden('next', '/admin/wizard?step=3')}</form>` +
      `<p><a href="/admin/wizard?step=4">Omitir este paso →</a></p>`
    );
  }
  if (step === 4) {
    return (
      `<form method="post" action="/admin/wizard">${csrfField(nonce)}${hidden('step', '4')}${hidden('action', 'next')}` +
      `<div class="card"><h3>Paso 4 — Alertas de leads (SMTP)</h3><div class="row">` +
      textField('Host SMTP', 'smtp_host', config.smtp.host) +
      numField('Puerto', 'smtp_port', config.smtp.port, '465') +
      textField('Usuario', 'smtp_user', config.smtp.user) +
      `</div>` +
      passField('Contraseña (vacío = no cambiar)', 'smtp_pass', maskSecret(config.smtp.pass)) +
      textField('Destinatarios (coma)', 'lead_recipients', config.leadRecipients.join(', ')) +
      `<p class="muted">Vacío = alertas por email OFF (los leads igual se guardan en la base).</p>` +
      `</div>` +
      `<div class="actions"><button type="submit">Siguiente</button></div></form>` +
      `<div class="actions"><form method="post" action="/admin/api/test-email" class="inline">${csrfField(nonce)}${hidden('next', '/admin/wizard?step=4')}<button type="submit" class="secondary">Enviar email de prueba</button></form></div>` +
      `<p><a href="/admin/wizard?step=5">Omitir este paso →</a></p>`
    );
  }
  // Step 5 — summary.
  const chain = buildLlmChain();
  const stats = indexStats();
  const chainList = chain.length
    ? `<ol>${chain.map((p) => `<li><strong>${esc(p.name)}</strong> — ${esc(p.model)}</li>`).join('')}</ol>`
    : '<p class="muted">Sin providers configurados todavía — el asistente responderá en modo degradado.</p>';
  return (
    `<div class="card"><h3>Paso 5 — Resumen</h3>` +
    `<p>Asistente: ${config.enabled ? '<span class="badge ok">ACTIVO</span>' : '<span class="badge err">OFF</span>'} · URL pública: <code>${esc(publicUrl(c))}</code></p>` +
    `<h3>Cadena de fallback (${chain.length})</h3>${chainList}` +
    `<p>Indexado: <strong>${stats.pages}</strong> páginas / <strong>${stats.chunks}</strong> chunks · Umbral RAG: <code>${config.ragThreshold}</code></p>` +
    `<h3>Para encender la landing AI-First</h3>` +
    `<pre>cd /home/claude/comway-FINAL &amp;&amp; \\
PUBLIC_ASSISTANT_ENABLED=true \\
PUBLIC_ASSISTANT_API_URL=https://assistant.comway.com.ar \\
bun run build &amp;&amp; ./scripts/deploy.sh</pre>` +
    `</div>` +
    `<div class="actions"><a class="btn" href="/admin/ai">Ir al panel de administración</a></div>`
  );
}

// ---------------------------------------------------------------------------
// Save logic per tab
// ---------------------------------------------------------------------------

function saveProvidersTab(body: Record<string, string>): Record<string, string> {
  const updates: Record<string, string> = {};
  const name = (body.provider || '').trim().toLowerCase();
  if (name === 'ollama') {
    updates.ASSISTANT_LLM_OLLAMA_ENABLED = body.enabled === 'true' ? 'true' : '';
    updates.ASSISTANT_LLM_OLLAMA_MODEL = strValue(body.model);
    updates.ASSISTANT_LLM_OLLAMA_ENDPOINT = strValue(body.endpoint);
    updates.ASSISTANT_LLM_OLLAMA_TIMEOUT_MS = numValue(body.timeout_ms);
    if (body.api_key) updates.ASSISTANT_LLM_OLLAMA_API_KEY = body.api_key.trim();
    return updates;
  }
  const entry = LLM_PROVIDER_CATALOG.find((e) => e.name === name);
  if (!entry) return updates;
  const p = entry.envPrefix;
  updates[`${p}_MODEL`] = strValue(body.model);
  updates[`${p}_ENDPOINT`] = strValue(body.endpoint);
  updates[`${p}_TIMEOUT_MS`] = numValue(body.timeout_ms);
  if (body.api_key && body.api_key.trim()) updates[`${p}_API_KEY`] = body.api_key.trim();
  return updates;
}

function saveRagTab(body: Record<string, string>): Record<string, string> {
  return {
    ASSISTANT_SITE_BASE: strValue(body.site_base),
    ASSISTANT_SITE_PATHS: strValue(body.site_paths),
    ASSISTANT_CRAWL_ALLOW_PREFIXES: strValue(body.crawl_prefixes),
    ASSISTANT_CRAWL_MAX_PAGES: numValue(body.crawl_max_pages),
    ASSISTANT_CRAWL_TIMEOUT_MS: numValue(body.crawl_timeout_ms),
    ASSISTANT_RAG_THRESHOLD: numValue(body.rag_threshold),
    ASSISTANT_RAG_TOP_K: numValue(body.rag_top_k),
    ASSISTANT_RAG_MAX_CONTEXT_CHARS: numValue(body.rag_max_context_chars),
    ASSISTANT_RAG_LEXICAL_THRESHOLD: numValue(body.rag_lexical_threshold),
    ASSISTANT_EMBED_PROVIDER: body.embed_provider === 'openai_compatible' ? 'openai_compatible' : 'ollama',
    ASSISTANT_EMBED_ENDPOINT: strValue(body.embed_endpoint),
    ASSISTANT_EMBED_MODEL: strValue(body.embed_model),
    ...(body.embed_api_key && body.embed_api_key.trim() ? { ASSISTANT_EMBED_API_KEY: body.embed_api_key.trim() } : {}),
  };
}

function saveGuardrailsTab(body: Record<string, string>): Record<string, string> {
  return {
    ASSISTANT_MASTER_PROMPT: body.master_prompt ?? '',
    ASSISTANT_SESSION_MAX_MESSAGES: numValue(body.session_max_messages),
    ASSISTANT_SESSION_MIN_INTERVAL_MS: numValue(body.session_min_interval_ms),
    ASSISTANT_SESSION_RATE_LIMIT_COUNT: numValue(body.session_rate_count),
    ASSISTANT_SESSION_RATE_LIMIT_WINDOW_MS: numValue(body.session_rate_window_ms),
    ASSISTANT_IP_RATE_LIMIT_COUNT: numValue(body.ip_rate_count),
    ASSISTANT_IP_RATE_LIMIT_WINDOW_MS: numValue(body.ip_rate_window_ms),
    ASSISTANT_MAX_MESSAGE_CHARS: numValue(body.max_message_chars),
    ASSISTANT_HISTORY_MAX_MESSAGES: numValue(body.history_max_messages),
    ASSISTANT_LLM_GLOBAL_TIMEOUT_MS: numValue(body.llm_global_timeout_ms),
    ASSISTANT_LLM_TEMPERATURE: numValue(body.llm_temperature),
    ASSISTANT_LLM_MAX_TOKENS: numValue(body.llm_max_tokens),
    /* CW-160 semantic guard (D9+D10) */
    GUARD_PROMPTGUARD_MODE: ['off', 'audit', 'enforce'].includes(body.guard_pg_mode ?? '') ? body.guard_pg_mode : 'off',
    GUARD_LLM_MODE: ['off', 'audit', 'enforce'].includes(body.guard_llm_mode ?? '') ? body.guard_llm_mode : 'off',
    GUARD_LLM_PROVIDER: ['ollama', 'groq', 'openrouter', 'siliconflow', 'custom'].includes(body.guard_llm_provider ?? '')
      ? body.guard_llm_provider
      : 'ollama',
    GUARD_LLM_MODEL: strValue(body.guard_llm_model),
    GUARD_LLM_ENDPOINT: strValue(body.guard_llm_endpoint),
    GUARD_LLM_TIMEOUT_MS: numValue(body.guard_llm_timeout_ms),
    GUARD_FAIL_CLOSED: body.guard_fail_closed === 'true' ? 'true' : '',
    ...(body.guard_llm_api_key && body.guard_llm_api_key.trim() ? { GUARD_LLM_API_KEY: body.guard_llm_api_key.trim() } : {}),
  };
}

function saveLeadsTab(body: Record<string, string>): Record<string, string> {
  const updates: Record<string, string> = {
    ASSISTANT_SMTP_HOST: strValue(body.smtp_host),
    ASSISTANT_SMTP_PORT: numValue(body.smtp_port),
    ASSISTANT_SMTP_USER: strValue(body.smtp_user),
    ASSISTANT_SMTP_SECURE: body.smtp_secure === 'true' ? 'true' : '',
    ASSISTANT_SMTP_FROM: strValue(body.smtp_from),
    ASSISTANT_SMTP_FROM_NAME: strValue(body.smtp_from_name),
    ASSISTANT_LEAD_RECIPIENTS: strValue(body.lead_recipients),
  };
  if (body.smtp_pass && body.smtp_pass.trim()) updates.ASSISTANT_SMTP_PASS = body.smtp_pass.trim();
  return updates;
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/** Register every /admin route of the UI (login routes live in admin-auth.ts). */
export function registerAdminUiRoutes(app: Hono): void {
  // ---- /admin/ai tabs ----
  app.get('/admin/ai', async (c) => {
    const denied = guardPage(c);
    if (denied) return denied;
    const url = new URL(c.req.url);
    const tabParam = url.searchParams.get('tab') || 'providers';
    const tab = (TABS.some((t) => t.id === tabParam) ? tabParam : 'providers') as TabId;
    const nonce = issueCsrfNonce();
    const flash = takeFlash(url.searchParams.get('flash'));
    const body = await (
      tab === 'providers'
        ? providersTab(c, nonce)
        : tab === 'rag'
          ? ragTab(nonce)
          : tab === 'guardrails'
            ? guardrailsTab(nonce)
            : tab === 'leads'
              ? leadsTab(nonce)
              : tab === 'quickanswers'
                ? quickAnswersTab(nonce)
                : landingTab(c)
    );
    return header(c, tab, flash, body);
  });

  // ---- Save endpoint (every tab form) ----
  app.post('/admin/ai/save', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const tab = (body.tab || 'providers') as TabId;
    if (tab === 'quickanswers') {
      // Markdown-backed content: persisted to data/quick-answers.md, applied
      // instantly (no env round-trip, no service restart).
      try {
        saveQuickAnswers(body.quick_md ?? '');
        const flashId = setFlash('ok', 'Respuestas rápidas guardadas. Se aplican al instante.');
        return c.redirect(`/admin/ai?tab=quickanswers&flash=${flashId}`, 302);
      } catch (err: any) {
        const flashId = setFlash('error', `No se pudo guardar: ${String(err?.message || err).slice(0, 200)}`);
        return c.redirect(`/admin/ai?tab=quickanswers&flash=${flashId}`, 302);
      }
    }
    let updates: Record<string, string>;
    if (tab === 'providers') updates = saveProvidersTab(body);
    else if (tab === 'rag') updates = saveRagTab(body);
    else if (tab === 'guardrails') updates = saveGuardrailsTab(body);
    else if (tab === 'leads') updates = saveLeadsTab(body);
    else updates = {};
    if (Object.keys(updates).length) setEnvAndPersist(updates, resolveEnvPath());
    const restart = body.restart === '1';
    const flashId = setFlash('ok', restart ? 'Guardado. Reiniciando el servicio…' : 'Guardado. Reinicio pendiente.');
    if (restart) restartImpl();
    return c.redirect(`/admin/ai?tab=${tab}&flash=${flashId}`, 302);
  });

  // ---- CW-160: download the local PromptGuard-2 model (admin action) ----
  app.post('/admin/api/guard/download-promptguard', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const result = await downloadPromptGuard();
    const flashId = setFlash(
      result.ok ? 'ok' : 'error',
      result.ok
        ? 'PromptGuard-2 descargado y verificado (self-check BENIGN).'
        : `No se pudo descargar PromptGuard-2: ${result.error ?? 'error desconocido'}`,
    );
    return c.redirect(`/admin/ai?tab=guardrails&flash=${flashId}`, 302);
  });

  // ---- CW-160: pull the Llama-Guard model into the local Ollama box ----
  app.post('/admin/api/guard/pull-ollama-model', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const result = await pullOllamaGuardModel();
    const flashId = setFlash(
      result.ok ? 'ok' : 'error',
      result.ok
        ? 'Modelo Llama-Guard descargado en Ollama.'
        : `No se pudo descargar el modelo en Ollama: ${result.error ?? 'error desconocido'}`,
    );
    return c.redirect(`/admin/ai?tab=guardrails&flash=${flashId}`, 302);
  });

  // ---- Provider toggle (DISABLED flag, key stays on file) ----
  app.post('/admin/api/toggle-provider', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const name = (body.provider || '').trim().toLowerCase();
    const entry = LLM_PROVIDER_CATALOG.find((e) => e.name === name);
    if (!entry) return c.redirect('/admin/ai?tab=providers', 302);
    setEnvAndPersist({ [`${entry.envPrefix}_DISABLED`]: body.disabled === '1' ? 'true' : '' }, resolveEnvPath());
    const flashId = setFlash('ok', body.disabled === '1' ? `${entry.name} deshabilitado. Reinicio pendiente.` : `${entry.name} habilitado. Reinicio pendiente.`);
    return c.redirect(`/admin/ai?tab=providers&flash=${flashId}`, 302);
  });

  // ---- Direct provider ping ----
  app.post('/admin/api/test-provider', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const name = (body.provider || '').trim().toLowerCase();
    const next = safeNext(body.next, '/admin/ai?tab=providers');
    const provider = resolveProvider(name);
    let flash: Flash;
    if (!provider) {
      flash = { kind: 'error', text: `${name}: sin clave o modelo configurado — no se puede probar.` };
    } else {
      const result = await pingProvider(provider);
      flash = result.ok
        ? { kind: 'ok', text: `${name}: OK en ${result.latencyMs}ms (${provider.model}).` }
        : { kind: 'error', text: `${name}: ERROR — ${result.error ?? 'sin respuesta'}`.slice(0, 300) };
    }
    const sep = next.includes('?') ? '&' : '?';
    const flashId = setFlash(flash.kind, flash.text);
    return c.redirect(`${next}${sep}flash=${flashId}`, 302);
  });

  // ---- Full chain test (real cascade, same as /api/chat) ----
  app.post('/admin/api/test-chain', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const chain = config.llmProviders;
    let flash: Flash;
    if (!chain.length) {
      flash = { kind: 'error', text: 'Cadena vacía: no hay providers configurados.' };
    } else {
      const result = await routeChat('Reply with a JSON object: {"ok": true}', [], 'ping');
      flash = result.success
        ? { kind: 'ok', text: `Chain OK: respondió ${result.provider} (${result.model}) en ${result.latencyMs}ms, ${result.fallbackCount} fallback(s).` }
        : { kind: 'error', text: `Chain ERROR: ${result.error ?? 'sin respuesta'}`.slice(0, 300) };
    }
    const flashId = setFlash(flash.kind, flash.text);
    return c.redirect(`/admin/ai?tab=providers&flash=${flashId}`, 302);
  });

  // ---- Reindex (synchronous; a full run of ~26 pages takes seconds) ----
  app.post('/admin/api/reindex', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const next = safeNext(body.next, '/admin/ai?tab=rag');
    try {
      const result = await runIndexing();
      const flashId = setFlash('ok', `Indexación completada: ${result.pages} páginas, ${result.chunks} chunks${result.errors.length ? ` (${result.errors.length} errores)` : ''}.`);
      return c.redirect(`${next}${next.includes('?') ? '&' : '?'}flash=${flashId}`, 302);
    } catch (err: any) {
      const flashId = setFlash('error', `Indexación falló: ${String(err?.message || err).slice(0, 200)}`);
      return c.redirect(`${next}${next.includes('?') ? '&' : '?'}flash=${flashId}`, 302);
    }
  });

  // ---- Admin-fed RAG sources: upload / add-url / delete (documents.ts) ----
  app.post('/admin/api/documents/upload', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const raw = ((c as any).__rawFormBody || {}) as Record<string, unknown>;
    const file = raw.file;
    const isFile = typeof file === 'object' && file !== null && typeof (file as any).arrayBuffer === 'function';
    if (!isFile) {
      const flashId = setFlash('error', 'Falta el archivo (campo "file").');
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    }
    try {
      const name = String((file as any).name || 'upload');
      const data = new Uint8Array(await (file as File).arrayBuffer());
      const result = await indexUpload(name, data);
      const flashId = setFlash('ok', `Indexado "${result.title}": ${result.chunks} chunks. Ya lo puede responder el asistente.`);
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    } catch (err: any) {
      const flashId = setFlash('error', `No se pudo indexar: ${String(err?.message || err).slice(0, 250)}`);
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    }
  });

  app.post('/admin/api/documents/add-url', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const url = (body.url || '').trim();
    if (!url) {
      const flashId = setFlash('error', 'URL vacía.');
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    }
    try {
      const result = await indexWebPage(url);
      const flashId = setFlash('ok', `Indexada "${result.title}": ${result.chunks} chunks.`);
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    } catch (err: any) {
      const flashId = setFlash('error', `No se pudo indexar la URL: ${String(err?.message || err).slice(0, 250)}`);
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    }
  });

  app.post('/admin/api/documents/delete', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const ok = removeDocument((body.source || '').trim());
    const flashId = setFlash(ok ? 'ok' : 'error', ok ? 'Fuente eliminada del índice.' : 'Fuente no encontrada (solo se pueden eliminar fuentes doc:).');
    return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
  });

  // ---- Scheduled RAG sources (CW-160): CRUD + manual incremental reindex ----
  app.post('/admin/api/sources/create', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    try {
      const input = validateSourceInput(body);
      const id = createSource(input);
      const flashId = setFlash('ok', `Fuente "${input.label}" creada (id ${id}). Corre ${input.run_days ? `los días ${input.run_days}` : 'diariamente'} desde las ${String(input.run_hour).padStart(2, '0')}:00.`);
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    } catch (err: any) {
      const flashId = setFlash('error', String(err?.message || err).slice(0, 250));
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    }
  });

  app.post('/admin/api/sources/update', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const id = parseInt(body.id || '', 10) || 0;
    try {
      const input = validateSourceInput(body);
      const ok = updateSource(id, input);
      const flashId = setFlash(ok ? 'ok' : 'error', ok ? `Fuente "${input.label}" actualizada.` : `Fuente ${id} no encontrada.`);
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    } catch (err: any) {
      const flashId = setFlash('error', String(err?.message || err).slice(0, 250));
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    }
  });

  app.post('/admin/api/sources/toggle', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const id = parseInt(body.id || '', 10) || 0;
    const toggled = toggleSource(id);
    if (!toggled) {
      const flashId = setFlash('error', `Fuente ${id} no encontrada.`);
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    }
    const flashId = setFlash('ok', `Fuente "${toggled.label}" ${toggled.enabled ? 'habilitada' : 'deshabilitada'}.`);
    return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
  });

  app.post('/admin/api/sources/delete', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const id = parseInt(body.id || '', 10) || 0;
    const ok = await deleteSource(id);
    const flashId = setFlash(ok ? 'ok' : 'error', ok ? 'Fuente y su contenido indexado eliminados.' : `Fuente ${id} no encontrada.`);
    return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
  });

  app.post('/admin/api/sources/reindex', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const id = parseInt(body.id || '', 10) || 0;
    try {
      const result = await reindexSourceById(id);
      const flashId = setFlash(
        'ok',
        `Re-index de fuente ${id}: ${result.pages} páginas (${result.skipped} sin cambios, ${result.removed} dadas de baja), ${result.chunks} chunks.` +
          (result.errors.length ? ` ${result.errors.length} URL(s) con error.` : ''),
      );
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    } catch (err: any) {
      const flashId = setFlash('error', String(err?.message || err).slice(0, 300));
      return c.redirect(`/admin/ai?tab=rag&flash=${flashId}`, 302);
    }
  });

  // ---- Test email (first lead recipient) ----
  app.post('/admin/api/test-email', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const next = safeNext(body.next, '/admin/ai?tab=leads');
    let flash: Flash;
    if (!config.leadRecipients.length) {
      flash = { kind: 'error', text: 'No hay destinatarios configurados (ASSISTANT_LEAD_RECIPIENTS).' };
    } else {
      try {
        await sendEmailSmtp(
          config.smtp,
          config.leadRecipients[0],
          '[Comway AI] Email de prueba',
          'Este es un email de prueba del panel de administración del asistente AI-First de Comway.\n\nSi lo recibiste, el SMTP está bien configurado.'
        );
        flash = { kind: 'ok', text: `Email de prueba enviado a ${config.leadRecipients[0]}.` };
      } catch (err: any) {
        const msg = String(err?.message || err).replace(new RegExp(config.smtp.pass.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '••••');
        flash = { kind: 'error', text: `Falló el envío: ${msg.slice(0, 200)}` };
      }
    }
    const flashId = setFlash(flash.kind, flash.text);
    return c.redirect(`${next}${next.includes('?') ? '&' : '?'}flash=${flashId}`, 302);
  });

  // ---- Wizard ----
  app.get('/admin/wizard', (c) => {
    const denied = guardPage(c);
    if (denied) return denied;
    const url = new URL(c.req.url);
    const step = Math.min(WIZARD_STEPS, Math.max(1, parseInt(url.searchParams.get('step') || '1', 10) || 1));
    const nonce = issueCsrfNonce();
    const flash = takeFlash(url.searchParams.get('flash'));
    return c.html(wizardChrome(step, flash, wizardStep(c, step, nonce), nonce), 200, { 'Cache-Control': 'no-store' });
  });

  app.post('/admin/wizard', async (c) => {
    const denied = await guardPost(c);
    if (denied) return denied;
    const body = (c as any).__formBody as Record<string, string>;
    const step = Math.min(WIZARD_STEPS, Math.max(1, parseInt(body.step || '1', 10) || 1));
    const action = body.action === 'back' ? 'back' : 'next';
    let target = step;

    if (action === 'back') {
      target = Math.max(1, step - 1);
    } else if (step < WIZARD_STEPS) {
      // Save the step's known fields via envfile, then advance.
      let updates: Record<string, string> = {};
      if (step === 1) {
        updates = {
          ASSISTANT_ENABLED: body.enabled === 'true' ? 'true' : '',
          ASSISTANT_SITE_BASE: strValue(body.site_base),
        };
      } else if (step === 2) {
        updates = saveProvidersTab({ ...body, tab: 'providers' });
      } else if (step === 3) {
        updates = {
          ASSISTANT_RAG_THRESHOLD: numValue(body.rag_threshold),
          ASSISTANT_RAG_TOP_K: numValue(body.rag_top_k),
          ASSISTANT_RAG_MAX_CONTEXT_CHARS: numValue(body.rag_max_context_chars),
        };
      } else if (step === 4) {
        updates = saveLeadsTab({ ...body, tab: 'leads' });
      }
      if (Object.keys(updates).length) setEnvAndPersist(updates, resolveEnvPath());
      target = step + 1;
    }

    const flashId = setFlash('ok', step < WIZARD_STEPS ? 'Guardado. Reinicio pendiente.' : 'Configuración guardada.');
    return c.redirect(`/admin/wizard?step=${target}&flash=${flashId}`, 302);
  });
}
