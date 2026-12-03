/**
 * observability-routes.ts - Admin UI de observabilidad OTel (SOTA fase 4).
 *
 * GET /admin/observability: tablero de trazas estilo OpenTelemetry GenAI
 * generadas por src/otel.ts (spans chat / execute_tool / invoke_agent exportados
 * a logs/otel-traces.jsonl). Muestra los ultimos N spans (parseando el JSONL
 * de atras hacia adelante), un resumen de costo estimado por tenant (tokens
 * in/out de los spans chat) y la latencia p50/p95 de los spans chat.
 *
 * Feature flag `observabilidad` OFF por defecto (DEFAULT_OFF): cuando OFF la
 * GET devuelve un aviso amable con link a Configuracion → Modulos, nunca un
 * 403 (status 200). Solo lectura: sin formularios, sin JS inline.
 *
 * Alcance: el dueño ve las trazas de todos los tenants; un usuario de tenant
 * ve solo las de su espacio de trabajo (aislamiento por tenant_id del span).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Hono } from 'hono';
import { layout, escapeHtml } from './views';
import { getFeatureOverride } from './db';
import { readRecentSpans, type OtelSpanRecord } from './otel';
import { getTenantContext } from './tenant';

const PAGE_PATH = '/admin/observability';
const RECENT_LIMIT = 200;
const ACTIVITY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:8px"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>';

/**
 * Tarifa plana documentada, solo para el estimado en pantalla (USD por 1M de
 * tokens). Los providers reales tienen precios distintos; aca se busca una
 * referencia de magnitud comparable entre tenants, no la factura exacta.
 */
const COST_INPUT_USD_PER_M = 0.5;
const COST_OUTPUT_USD_PER_M = 1.5;

type RequireAuth = (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => (c: any) => Promise<Response>;

/** Flag gate: DEFAULT_OFF, cualquier cosa que no sea un true explicito es OFF. */
function observabilityEnabled(): boolean {
  return getFeatureOverride('observabilidad') === true;
}

/** Percentil nearest-rank sobre valores ya ordenados de menor a mayor. */
function percentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1));
  return sortedAsc[idx];
}

function numAttr(span: OtelSpanRecord, key: string): number {
  const value = span.attributes?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function tenantOf(span: OtelSpanRecord): string {
  const value = span.attributes?.tenant_id;
  return typeof value === 'string' && value ? value : '(sin tenant)';
}

/** Detalle humano del span: modelo, tool o agente segun la operacion. */
function spanDetail(span: OtelSpanRecord): string {
  const a = span.attributes ?? {};
  return String(
    a['gen_ai.response.model'] || a['gen_ai.request.model'] || a['tool.name'] || a['agent.name'] || '—',
  );
}

interface TenantCostRow {
  tenant: string;
  chatSpans: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** Agregado por tenant sobre los spans chat: tokens in/out y costo estimado. */
function costByTenant(chatSpans: OtelSpanRecord[]): TenantCostRow[] {
  const byTenant = new Map<string, TenantCostRow>();
  for (const span of chatSpans) {
    const tenant = tenantOf(span);
    let row = byTenant.get(tenant);
    if (!row) {
      row = { tenant, chatSpans: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
      byTenant.set(tenant, row);
    }
    row.chatSpans += 1;
    row.inputTokens += numAttr(span, 'gen_ai.usage.input_tokens');
    row.outputTokens += numAttr(span, 'gen_ai.usage.output_tokens');
    row.costUsd =
      (row.inputTokens * COST_INPUT_USD_PER_M + row.outputTokens * COST_OUTPUT_USD_PER_M) / 1_000_000;
  }
  return [...byTenant.values()].sort((a, b) => b.costUsd - a.costUsd);
}

function costTable(rows: TenantCostRow[]): string {
  if (rows.length === 0) {
    return `
      <div class="card">
        <h2>Costo por espacio de trabajo</h2>
        <p style="color:var(--muted)">Todavía no hay spans de chat con uso de tokens registrado.</p>
      </div>`;
  }
  const body = rows
    .map(
      (row) => `
        <tr>
          <td><strong>${escapeHtml(row.tenant)}</strong></td>
          <td>${row.chatSpans}</td>
          <td>${row.inputTokens.toLocaleString('es-AR')}</td>
          <td>${row.outputTokens.toLocaleString('es-AR')}</td>
          <td>US$ ${row.costUsd.toFixed(4)}</td>
        </tr>`,
    )
    .join('');
  return `
    <div class="card">
      <h2>Costo por espacio de trabajo</h2>
      <p class="hint">Tokens de entrada/salida de los spans <code>chat</code> y costo estimado
        (tarifa plana de referencia: US$ ${COST_INPUT_USD_PER_M}/1M entrada, US$ ${COST_OUTPUT_USD_PER_M}/1M salida).</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Espacio de trabajo</th><th>Spans chat</th><th>Tokens entrada</th><th>Tokens salida</th><th>Costo estimado</th></tr></thead>
        <tbody>${body}</tbody>
      </table></div>
    </div>`;
}

function spansTable(spans: OtelSpanRecord[]): string {
  if (spans.length === 0) {
    return `
      <div class="card">
        <h2>Spans recientes</h2>
        <p style="color:var(--muted)">Todavía no se registraron trazas. Se van a ir cargando acá a medida que
          la IA genere contenido o los objetivos ejecuten herramientas.</p>
      </div>`;
  }
  const body = spans
    .map((span) => {
      const status = span.status === 'error'
        ? '<span class="badge error">error</span>'
        : '<span class="badge success">ok</span>';
      const indent = Math.min(6, span.depth ?? 0) * 16;
      return `
        <tr>
          <td style="color:var(--muted);white-space:nowrap">${escapeHtml(new Date(span.startTimeMs).toLocaleString('es-AR', { hour12: false }))}</td>
          <td><span style="margin-left:${indent}px"><strong>${escapeHtml(span.name)}</strong></span></td>
          <td>${escapeHtml(spanDetail(span))}</td>
          <td>${escapeHtml(tenantOf(span))}</td>
          <td>${Number(span.durationMs) || 0} ms</td>
          <td>${numAttr(span, 'gen_ai.usage.input_tokens') || '—'}</td>
          <td>${numAttr(span, 'gen_ai.usage.output_tokens') || '—'}</td>
          <td>${status}</td>
        </tr>`;
    })
    .join('');
  return `
    <div class="card">
      <h2>Spans recientes (${spans.length})</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Hora</th><th>Operación</th><th>Detalle</th><th>Tenant</th><th>Duración</th><th>Tokens in</th><th>Tokens out</th><th>Estado</th></tr></thead>
        <tbody>${body}</tbody>
      </table></div>
    </div>`;
}

/** Pagina principal del tablero de observabilidad. */
function observabilityPage(
  user: { username: string; role: string },
  spans: OtelSpanRecord[],
  scopeLabel: string,
): string {
  const chatSpans = spans.filter(
    (s) => s.name === 'chat' || s.attributes?.['gen_ai.operation.name'] === 'chat',
  );
  const durations = chatSpans.map((s) => s.durationMs).sort((a, b) => a - b);
  const p50 = percentile(durations, 50);
  const p95 = percentile(durations, 95);
  const totalIn = chatSpans.reduce((acc, s) => acc + numAttr(s, 'gen_ai.usage.input_tokens'), 0);
  const totalOut = chatSpans.reduce((acc, s) => acc + numAttr(s, 'gen_ai.usage.output_tokens'), 0);
  const errors = spans.filter((s) => s.status === 'error').length;

  return layout(
    'Observabilidad',
    `
    <section class="hero">
      <h1>${ACTIVITY_SVG} Observabilidad</h1>
      <p>Trazas estilo OpenTelemetry de la IA: llamadas al modelo, herramientas que ejecutaron
        los objetivos y corridas de agentes, con tokens y latencia.</p>
    </section>
    <div class="card">
      <h2>Resumen</h2>
      <p>${scopeLabel}</p>
      <p><strong>${spans.length}</strong> span${spans.length === 1 ? '' : 's'} ·
        <strong>${chatSpans.length}</strong> llamada${chatSpans.length === 1 ? '' : 's'} al modelo ·
        <strong>${errors}</strong> con error ·
        tokens: <strong>${totalIn.toLocaleString('es-AR')}</strong> entrada /
        <strong>${totalOut.toLocaleString('es-AR')}</strong> salida</p>
      <p>Latencia de llamadas al modelo: <strong>p50 = ${p50} ms</strong> · <strong>p95 = ${p95} ms</strong>
        (${durations.length} muestra${durations.length === 1 ? '' : 's'})</p>
    </div>
    ${costTable(costByTenant(chatSpans))}
    ${spansTable(spans)}
    `,
    user,
  );
}

/** Aviso amable cuando el modulo esta OFF (no 403, status 200). */
function observabilityDisabledPage(user: { username: string; role: string }): string {
  // CW-202: the sidebar group is "Configurar", not "Configuración" — menu copy fix.
  return layout(
    'Observabilidad',
    `
    <section class="hero">
      <h1>${ACTIVITY_SVG} Observabilidad</h1>
      <p>Trazas estilo OpenTelemetry de la IA: llamadas al modelo, herramientas y corridas de agentes.</p>
    </section>
    <div class="card">
      <h2>Módulo no activado</h2>
      <p>La observabilidad viene apagada por defecto para no agregar overhead. Podés activarla desde
        <a href="/admin/modules">Configurar → Módulos</a>: con el módulo encendido la IA empieza a
        registrar spans y este tablero se completa solo.</p>
    </div>
    `,
    user,
  );
}

/**
 * createObservabilityRoutes - Build the /admin/observability router.
 *
 * @param requireAuth - Permission-aware middleware factory from index.ts.
 */
export function createObservabilityRoutes(requireAuth: RequireAuth) {
  const app = new Hono();

  app.get('/', requireAuth(async (c: any, user: any) => {
    if (!observabilityEnabled()) {
      return c.html(observabilityDisabledPage(user));
    }
    const ctx = getTenantContext(c);
    const allSpans = readRecentSpans(RECENT_LIMIT);
    // Aislamiento: el dueño ve todo; un tenant solo sus propias trazas.
    const spans = ctx.isOwner
      ? allSpans
      : allSpans.filter((s) => tenantOf(s) === (ctx.tenantId ?? '(sin tenant)'));
    const scopeLabel = ctx.isOwner
      ? 'Todos los espacios de trabajo (vista del dueño)'
      : `Espacio de trabajo <strong>${escapeHtml(ctx.tenantId ?? '')}</strong>`;
    return c.html(observabilityPage(user, spans, scopeLabel));
  }, 'prompts.view'));

  return app;
}
