/**
 * evals-routes.ts - Admin UI for AI evaluations (golden set + LLM judge).
 *
 * Routes under /admin/evals: case list with last-run summary, run form
 * (k and channel selects), new-case form and delete. Feature flag `evals` is
 * OFF by default (DEFAULT_OFF pattern): when OFF the GET shows a friendly
 * notice with a link to Configuración → Módulos instead of the tools (never a
 * 403). Forms are plain POSTs: the layout injects _csrf and csrfMiddleware
 * covers /admin/*.
 *
 * Runs execute in the background (the repo's job queue needs a separate
 * worker process, which small installs do not run): the POST answers right
 * away with a progress message and the page shows the results once the runs
 * land in evals_runs. Progress is tracked in an in-memory registry keyed by
 * the read scope, exported for tests.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Hono } from 'hono';
import { layout, escapeHtml, helpLink } from './views';
import { getFeatureOverride, db } from './db';
import {
  listEvalsCases,
  insertEvalsCase,
  deleteEvalsCase,
  latestEvalsRunPerCase,
  countEvalsRunsPerCase,
  evalsCounts,
  type EvalsCaseRow,
  type EvalsRunRow,
} from './evals-store';
import {
  EVAL_CHANNELS,
  isEvalChannel,
  evalChannelLabel,
  runGoldenSet,
  type EvalGenerateFn,
  type EvalJudgeFn,
  type EvalsCaseLike,
  type GoldenSetSummary,
} from './evals';
import { getTenantContext, tenantIdForInsert } from './tenant';

const PAGE_PATH = '/admin/evals';
const CHART_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:8px"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>';
const OWNER_SCOPE_KEY = '__all__';

type RequireAuth = (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => (c: any) => Promise<Response>;

/** Background run progress, keyed by read scope (tenant id or __all__). */
export interface EvalsRunState {
  status: 'running' | 'done' | 'error';
  startedAt: number;
  finishedAt?: number;
  error?: string;
  summary?: GoldenSetSummary;
}

const runRegistry = new Map<string, EvalsRunState>();

/** Current background-run state for a scope (undefined = no run yet). */
export function getEvalsRunState(scope: string): EvalsRunState | undefined {
  return runRegistry.get(scope);
}

/** Clear the registry (tests). */
export function __resetEvalsRunStates(): void {
  runRegistry.clear();
}

/** Flag gate: DEFAULT_OFF, so anything other than an explicit true is OFF. */
function evalsEnabled(): boolean {
  return getFeatureOverride('evals') === true;
}

/** Read scope: the owner sees every tenant; tenant users only their own. */
function tenantReadScope(c: any): string | undefined {
  const ctx = getTenantContext(c);
  return ctx.isOwner ? undefined : ctx.tenantId ?? undefined;
}

/** Write scope: owner writes into the default tenant. */
function tenantWriteId(c: any): string {
  return tenantIdForInsert(getTenantContext(c));
}

function redirectWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`${PAGE_PATH}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/** Friendly notice shown when the module is OFF (no 403, status 200). */
function evalsDisabledPage(user: { username: string; role: string }): string {
  // CW-202: the sidebar group is "Configurar", not "Configuración" — menu copy fix.
  return layout(
    'Evaluaciones',
    `
    <section class="hero">
      <h1>${CHART_SVG} Evaluaciones</h1>
      <p>Medí con un juez automático la calidad de los textos que genera la IA.</p>
    </section>
    <div class="card">
      <h2>Módulo no activado</h2>
      <p>Las evaluaciones vienen apagadas por defecto. Podés activarlas desde
        <a href="/admin/modules">Configurar → Módulos</a>, en la sección <strong>Inteligencia artificial</strong>.</p>
    </div>
    `,
    user,
  );
}

/** Parse the stored expectations (JSON array of lines) back into plain text. */
function parseExpectations(expectationsJson: string | null): string {
  if (!expectationsJson) return '';
  try {
    const parsed = JSON.parse(expectationsJson);
    return Array.isArray(parsed) ? parsed.filter((l) => typeof l === 'string').join('\n') : '';
  } catch {
    return '';
  }
}

/** Normalize a store row into the shape runGoldenSet accepts. */
function toCaseLike(row: EvalsCaseRow): EvalsCaseLike {
  return {
    id: row.id,
    channel: row.channel,
    brief: row.brief,
    tenant_id: row.tenant_id,
    expectations: parseExpectations(row.expectations_json),
  };
}

/**
 * startEvalsRun - Kick off a golden set run in the background.
 *
 * Fire-and-forget on purpose: a run is cases × k × (generate + judge) LLM
 * calls, way beyond a comfortable request time. Errors land in the registry
 * (status 'error'); every attempt is persisted to evals_runs as it finishes.
 */
function startEvalsRun(
  scopeKey: string,
  tenantLabel: string,
  cases: EvalsCaseLike[],
  k: number,
  generate?: EvalGenerateFn,
  judge?: EvalJudgeFn,
): void {
  const startedAt = Date.now();
  runRegistry.set(scopeKey, { status: 'running', startedAt });
  void (async () => {
    try {
      const summary = await runGoldenSet({ db, tenantId: tenantLabel, cases, k, generate, judge });
      runRegistry.set(scopeKey, { status: 'done', startedAt, finishedAt: Date.now(), summary });
    } catch (err) {
      runRegistry.set(scopeKey, {
        status: 'error',
        startedAt,
        finishedAt: Date.now(),
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
}

function verdictBadge(verdict: string): string {
  return verdict === 'PASS'
    ? '<span class="badge success">PASS</span>'
    : '<span class="badge error">FAIL</span>';
}

function casesTable(
  rows: EvalsCaseRow[],
  writeId: string,
  latest: Map<number, EvalsRunRow>,
  runCounts: Map<number, number>,
): string {
  if (rows.length === 0) {
    return `
      <div class="card">
        <h2>Casos de prueba</h2>
        <p style="color:var(--muted)">Todavía no hay casos. Creá el primero con el formulario de abajo: un pedido
        típico de contenido y lo que esperás de la respuesta.</p>
      </div>`;
  }
  const body = rows
    .map((row) => {
      const last = latest.get(row.id);
      const runs = runCounts.get(row.id) ?? 0;
      const lastInfo = last
        ? `${verdictBadge(last.verdict)} · puntaje <strong>${(last.score * 100).toFixed(0)}%</strong> · ${escapeHtml(last.created_at)}`
        : '<span style="color:var(--muted)">sin corridas todavía</span>';
      const deleteForm = row.tenant_id === writeId
        ? `
        <form method="POST" action="${PAGE_PATH}/case/${row.id}/delete" style="display:inline">
          <button type="submit" class="danger">Eliminar</button>
        </form>`
        : '';
      return `
        <tr>
          <td><strong>${escapeHtml(evalChannelLabel(row.channel))}</strong></td>
          <td>${escapeHtml(row.brief.slice(0, 140))}${row.brief.length > 140 ? '…' : ''}</td>
          <td style="color:var(--muted)">${escapeHtml(parseExpectations(row.expectations_json).slice(0, 100)) || '—'}</td>
          <td>${lastInfo}<br><span style="color:var(--muted)">${runs} corrida${runs === 1 ? '' : 's'}</span></td>
          <td>${deleteForm}</td>
        </tr>`;
    })
    .join('');
  return `
    <div class="card">
      <h2>Casos de prueba (${rows.length})</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Canal</th><th>Pedido</th><th>Expectativas</th><th>Última corrida</th><th></th></tr></thead>
        <tbody>${body}</tbody>
      </table></div>
    </div>`;
}

function runStateBanner(state: EvalsRunState | undefined): string {
  if (!state) return '';
  if (state.status === 'running') {
    return `<div class="alert info">La evaluación está en curso: la IA está generando y puntuando las respuestas.
      Los resultados aparecen en la tabla al terminar: actualizá la página en unos segundos.</div>`;
  }
  if (state.status === 'error') {
    return `<div class="alert error">La última evaluación no pudo completarse: ${escapeHtml(state.error ?? 'error desconocido')}</div>`;
  }
  const totals = state.summary?.totals;
  if (!totals) return '';
  return `<div class="alert success">Última evaluación terminada: <strong>${totals.passedCases}/${totals.cases}</strong>
    casos aprobaron todas las corridas (pass^k) · puntaje promedio <strong>${(totals.avgScore * 100).toFixed(0)}%</strong>.</div>`;
}

/** Main evals page: status, run form, cases table and new-case form. */
function evalsPage(
  user: { username: string; role: string },
  scope: string | undefined,
  writeId: string,
  runState: EvalsRunState | undefined,
  message?: string,
  isError = false,
): string {
  const scopeKey = scope ?? OWNER_SCOPE_KEY;
  const counts = evalsCounts(db, scope ?? null);
  const scopeLabel = scope
    ? `Espacio de trabajo <strong>${escapeHtml(scope)}</strong>`
    : 'Todos los espacios de trabajo (vista del dueño)';
  const channelOptions = [
    `<option value="all">Todos los canales</option>`,
    ...EVAL_CHANNELS.map((ch) => `<option value="${ch.id}">${escapeHtml(ch.label)}</option>`),
  ].join('');
  const caseChannelOptions = EVAL_CHANNELS.map((ch) => `<option value="${ch.id}">${escapeHtml(ch.label)}</option>`).join('');
  return layout(
    'Evaluaciones',
    `
    <section class="hero">
      <h1>${CHART_SVG} Evaluaciones ${helpLink('guides/EVALUACIONES.md', 'Ayuda')}</h1>
      <p>Un "juez" de IA puntúa las respuestas que genera el panel contra casos de prueba con expectativas:
      un caso aprueba solo si sale bien en todas las corridas (pass^k).</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    ${runStateBanner(runState)}
    <div class="card">
      <h2>Estado</h2>
      <p>${scopeLabel}</p>
      <p><strong>${counts.cases}</strong> caso${counts.cases === 1 ? '' : 's'} de prueba · <strong>${counts.runs}</strong> corrida${counts.runs === 1 ? '' : 's'} registrada${counts.runs === 1 ? '' : 's'}</p>
    </div>
    <div class="card">
      <h2>Ejecutar evaluación</h2>
      <p class="hint">Por cada caso la IA genera varias respuestas y el juez las puntúa de 0 a 1 con veredicto PASS/FAIL.
      Cada corrida queda guardada. La ejecución corre en segundo plano: podés seguir usando el panel.</p>
      <form method="POST" action="${PAGE_PATH}/run">
        <label>Cantidad de corridas por caso (k)</label>
        <select name="k">
          <option value="1">1 — rápida, para probar</option>
          <option value="3">3 — equilibrada</option>
          <option value="5" selected>5 — estándar (recomendada)</option>
        </select>
        <label>Canal</label>
        <select name="channel">${channelOptions}</select>
        <div class="actions" style="margin-top:12px">
          <button type="submit">Ejecutar evaluación</button>
        </div>
      </form>
    </div>
    ${casesTable(listEvalsCases(db, scope ?? null), writeId, latestEvalsRunPerCase(db, scope ?? null), countEvalsRunsPerCase(db, scope ?? null))}
    <div class="card">
      <h2>Crear caso de prueba</h2>
      <p class="hint">Un caso es un pedido típico de contenido (como lo harías en "Generar") más lo que esperás de la
      respuesta. El juez puntúa contra esas expectativas.</p>
      <form method="POST" action="${PAGE_PATH}/case">
        <label>Canal</label>
        <select name="channel">${caseChannelOptions}</select>
        <label>Pedido</label>
        <textarea name="brief" rows="4" maxlength="4000" placeholder="Ej: Post de Instagram para anunciar que llegamos a 1000 clientes de fibra óptica en CABA"></textarea>
        <label>Expectativas (una por línea, opcional)</label>
        <textarea name="expectations" rows="3" maxlength="2000" placeholder="Menciona el servicio de fibra óptica&#10;Tono cordial y rioplatense&#10;Cierra con una pregunta a la audiencia"></textarea>
        <div class="actions" style="margin-top:12px">
          <button type="submit">Crear caso</button>
        </div>
      </form>
    </div>
    `,
    user,
  );
}

export interface CreateEvalsRoutesOptions {
  /** Injectable seams (tests); production uses the LLM defaults. */
  generate?: EvalGenerateFn;
  judge?: EvalJudgeFn;
}

/**
 * createEvalsRoutes - Build the /admin/evals router.
 *
 * @param requireAuth - Permission-aware middleware factory from index.ts.
 * @param opts - Optional generate/judge seams for tests.
 */
export function createEvalsRoutes(requireAuth: RequireAuth, opts: CreateEvalsRoutesOptions = {}) {
  const app = new Hono();

  app.get('/', requireAuth(async (c: any, user: any) => {
    if (!evalsEnabled()) {
      return c.html(evalsDisabledPage(user));
    }
    const scope = tenantReadScope(c);
    return c.html(evalsPage(user, scope, tenantWriteId(c), getEvalsRunState(scope ?? OWNER_SCOPE_KEY), c.req.query('message'), c.req.query('error') === '1'));
  }, 'prompts.view'));

  app.post('/run', requireAuth(async (c: any, _user: any) => {
    if (!evalsEnabled()) {
      return redirectWithMessage(c, 'Las evaluaciones no están activadas. Activá el módulo desde Configurar → Módulos.', true);
    }
    const body = await c.req.parseBody();
    const kRaw = parseInt(String(body.k || '5'), 10);
    const k = kRaw === 1 || kRaw === 3 || kRaw === 5 ? kRaw : 5;
    const channelRaw = String(body.channel || 'all');
    const channel = channelRaw !== 'all' && isEvalChannel(channelRaw) ? channelRaw : undefined;
    const scope = tenantReadScope(c);
    const scopeKey = scope ?? OWNER_SCOPE_KEY;
    const cases = listEvalsCases(db, scope ?? null, channel);
    if (cases.length === 0) {
      return redirectWithMessage(c, 'No hay casos de prueba para evaluar en ese canal. Creá uno primero.', true);
    }
    const current = runRegistry.get(scopeKey);
    if (current?.status === 'running') {
      return redirectWithMessage(c, 'Ya hay una evaluación en curso. Esperá a que termine antes de lanzar otra.', true);
    }
    startEvalsRun(scopeKey, scope ?? 'default', cases.map(toCaseLike), k, opts.generate, opts.judge);
    return redirectWithMessage(c, `Evaluación en curso: ${cases.length} caso${cases.length === 1 ? '' : 's'} × ${k} corrida${k === 1 ? '' : 's'}. Actualizá la página en unos segundos para ver los resultados.`);
  }, 'prompts.edit'));

  app.post('/case', requireAuth(async (c: any, _user: any) => {
    if (!evalsEnabled()) {
      return redirectWithMessage(c, 'Las evaluaciones no están activadas. Activá el módulo desde Configurar → Módulos.', true);
    }
    const body = await c.req.parseBody();
    const channel = String(body.channel || '');
    const brief = String(body.brief || '').trim();
    const expectations = String(body.expectations || '').trim();
    if (!isEvalChannel(channel)) {
      return redirectWithMessage(c, 'Elegí un canal de la lista desplegable.', true);
    }
    if (!brief || brief.length > 4000) {
      return redirectWithMessage(c, 'El pedido no puede estar vacío (máximo 4000 caracteres).', true);
    }
    if (expectations.length > 2000) {
      return redirectWithMessage(c, 'Las expectativas no pueden superar los 2000 caracteres.', true);
    }
    const lines = expectations.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 20);
    insertEvalsCase(db, tenantWriteId(c), channel, brief, lines.length > 0 ? JSON.stringify(lines) : null);
    return redirectWithMessage(c, 'Caso de prueba creado. Ya podés ejecutar la evaluación.');
  }, 'prompts.edit'));

  app.post('/case/:id/delete', requireAuth(async (c: any, _user: any) => {
    if (!evalsEnabled()) {
      return redirectWithMessage(c, 'Las evaluaciones no están activadas. Activá el módulo desde Configurar → Módulos.', true);
    }
    const id = parseInt(c.req.param('id'), 10);
    if (!Number.isFinite(id)) {
      return redirectWithMessage(c, 'Caso inválido.', true);
    }
    const removed = deleteEvalsCase(db, tenantWriteId(c), id);
    return redirectWithMessage(c, removed ? 'Caso eliminado.' : 'No encontramos ese caso en tu espacio de trabajo.', !removed);
  }, 'prompts.edit'));

  return app;
}
