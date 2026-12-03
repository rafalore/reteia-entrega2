/**
 * otel.ts - Trazas estilo OpenTelemetry GenAI sin dependencias externas (SOTA fase 4).
 *
 * Span helpers mínimos con anidamiento (pila por contexto async via
 * AsyncLocalStorage) y atributos gen_ai de facto:
 *   - gen_ai.operation.name (chat / execute_tool / invoke_agent)
 *   - gen_ai.request.model / gen_ai.response.model
 *   - gen_ai.usage.input_tokens / gen_ai.usage.output_tokens
 *   - tenant_id
 *
 * Export: JSON Lines append a logs/otel-traces.jsonl con rotación simple por
 * tamaño (> 20MB -> rename a .1, sin comprimir ni encadenar).
 *
 * Flag `observabilidad` OFF por defecto (DEFAULT_OFF, misma semántica que
 * `evals`/`reflexion`): sin override local enabled=1 los helpers son no-op
 * (span congelado compartido, sin alloc relevante, sin I/O) = zero overhead.
 *
 * Concurrencia: la pila de spans activos vive en el store del ALS, no en un
 * global: withOtelTenantContext entra con un snapshot de los spans abiertos y
 * desde ahí los push/pop son locales al contexto. Dos corridas concurrentes
 * (cada una envuelta en su contexto) tienen pilas separadas: trazas distintas
 * y parentesco correcto, sin cruce de parentSpanId. La pila global `rootSpans`
 * es solo fallback para ejecuciones sincrónicas sin contexto (tests, scripts).
 *
 * La observabilidad nunca tumba al caller: el append es fail-silent, igual que
 * el ciclo de aprendizaje de reflexion.ts.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'fs';
import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { getFeatureOverride } from './db';

/** Flag de feature: OFF por defecto, opt-in explicito (fail-closed). */
export const OTEL_FEATURE = 'observabilidad';

/** Tope de tamaño del JSONL antes de rotar a .1 (20MB). */
export const OTEL_MAX_BYTES = 20 * 1024 * 1024;

/** Path default del export, relativo a este archivo: <panel>/logs/otel-traces.jsonl. */
const DEFAULT_LOG_PATH = fileURLToPath(new URL('../logs/otel-traces.jsonl', import.meta.url));

let logPath = DEFAULT_LOG_PATH;
let maxBytes = OTEL_MAX_BYTES;

/**
 * @summary Opt-in estricto del flag observabilidad.
 * @description Solo un override local explicito `enabled = 1` lo prende; sin
 * fila o con enabled=0 queda apagado (fail-closed).
 */
export function isOtelEnabled(): boolean {
  return getFeatureOverride(OTEL_FEATURE) === true;
}

/**
 * @summary Span en curso.
 * @description `active` es false solo para el span no-op compartido que se
 * devuelve cuando el flag esta OFF (endSpan lo descarta de entrada).
 */
export interface OtelSpan {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  /** 0 = raiz del arbol; hijo directo = 1, etc. */
  depth: number;
  /** Nombre del span: el valor de gen_ai.operation.name (chat/execute_tool/invoke_agent). */
  name: string;
  startedAt: number;
  endedAt: number | null;
  attrs: Record<string, unknown>;
  active: boolean;
}

/** Span no-op compartido: flag OFF = zero overhead (sin alloc ni I/O por span). */
const NOOP_SPAN: OtelSpan = Object.freeze({
  traceId: '',
  spanId: '',
  parentSpanId: null,
  depth: 0,
  name: '',
  startedAt: 0,
  endedAt: 0,
  attrs: {},
  active: false,
});

/**
 * @summary Store del contexto de observabilidad.
 * @description Un store por ejecucion async (ALS): lleva el tenant visible y
 * la pila de spans abiertos de ESA ejecucion. El snapshot al entrar (spread
 * de la pila padre) hace que los push/pop sean locales: corridas concurrentes
 * no comparten pila y no se cruzan los parentSpanId.
 */
interface OtelScope {
  tenantId?: string;
  spans: OtelSpan[];
}

const scopeAls = new AsyncLocalStorage<OtelScope>();

/**
 * @summary Pila fallback para ejecuciones sin contexto ALS (sync, scripts).
 * @description Sin withOtelTenantContext no hay store: los spans se apilan
 * aca. Uso sincronico secuencial = parentesco correcto; para concurrencia
 * real cada corrida debe envolverse en withOtelTenantContext (asi lo hace
 * goal-runner), que es donde el aislamiento por contexto aplica.
 */
const rootSpans: OtelSpan[] = [];

/** Pila del contexto actual: la del store ALS, o la fallback global. */
function currentStack(): OtelSpan[] {
  return scopeAls.getStore()?.spans ?? rootSpans;
}

/**
 * @summary Corre fn con un tenant y pila propios en el contexto de observabilidad.
 * @description Envuelve la ejecucion del runtime (await completo incluido):
 * los spans hijos que se abran dentro heredan el tenant y ven como padre al
 * tope de la pila snapshotteada al entrar. Contexto previo preservado.
 */
export function withOtelTenantContext<T>(tenantId: string | undefined, fn: () => Promise<T>): Promise<T> {
  const parent = scopeAls.getStore();
  return scopeAls.run(
    {
      tenantId: tenantId ?? parent?.tenantId,
      spans: [...(parent?.spans ?? rootSpans)],
    },
    fn,
  );
}

function newId(): string {
  return randomBytes(8).toString('hex');
}

/**
 * @summary Abre un span.
 * @description Flag OFF = devuelve el span no-op compartido (sin escribir nada,
 * sin apilar). Con el flag ON el span se apila en la pila del contexto actual
 * y toma como padre a su tope; si el caller no paso tenant_id explicito,
 * hereda el del contexto.
 */
export function startSpan(name: string, attrs: Record<string, unknown> = {}): OtelSpan {
  if (!isOtelEnabled()) return NOOP_SPAN;
  const stack = currentStack();
  const parent = stack[stack.length - 1];
  const scopeTenant = scopeAls.getStore()?.tenantId;
  const span: OtelSpan = {
    traceId: parent ? parent.traceId : newId(),
    spanId: newId(),
    parentSpanId: parent ? parent.spanId : null,
    depth: parent ? parent.depth + 1 : 0,
    name,
    startedAt: Date.now(),
    endedAt: null,
    attrs: { ...attrs },
    active: true,
  };
  if (scopeTenant !== undefined && span.attrs.tenant_id === undefined) {
    span.attrs.tenant_id = scopeTenant;
  }
  stack.push(span);
  return span;
}

/**
 * @summary Cierra un span y lo exporta al JSONL.
 * @description No-op para el span no-op (flag OFF). Mergea attrs finales
 * (tokens de uso, modelo de respuesta, outcome), registra error si hubo y
 * escribe la linea con rotacion simple. Fallo de I/O = fail-silent.
 */
export function endSpan(span: OtelSpan, attrs: Record<string, unknown> = {}, error?: unknown): void {
  if (!span.active) return;
  span.endedAt = Date.now();
  Object.assign(span.attrs, attrs);
  const stack = currentStack();
  const idx = stack.indexOf(span);
  if (idx >= 0) stack.splice(idx, 1);
  try {
    const line = {
      traceId: span.traceId,
      spanId: span.spanId,
      parentSpanId: span.parentSpanId,
      name: span.name,
      depth: span.depth,
      startTimeMs: span.startedAt,
      durationMs: Math.max(0, span.endedAt - span.startedAt),
      attributes: span.attrs,
      status: error ? 'error' : 'ok',
      ...(error !== undefined ? { error: error instanceof Error ? error.message : String(error) } : {}),
    };
    appendLine(JSON.stringify(line));
  } catch {
    // La traza nunca tumba al caller.
  }
}

/** Append con rotacion: si el archivo supera el tope, pasa a .1 (overwrite). */
function appendLine(line: string): void {
  try {
    if (existsSync(logPath) && statSync(logPath).size > maxBytes) {
      renameSync(logPath, `${logPath}.1`);
    }
  } catch {
    // Rotacion best-effort: si falla, se appendea igual.
  }
  mkdirSync(dirname(logPath), { recursive: true });
  appendFileSync(logPath, `${line}\n`);
}

/** Registro parseado de una linea del JSONL. */
export interface OtelSpanRecord {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  depth: number;
  startTimeMs: number;
  durationMs: number;
  attributes: Record<string, unknown>;
  status: string;
  error?: string;
}

/**
 * @summary Lee los spans mas recientes del JSONL.
 * @description Parsea el archivo de atras hacia adelante (las lineas nuevas
 * estan al final) y corta en `limit` registros validos. Archivo inexistente o
 * lineas corruptas se toleran (se saltan).
 */
export function readRecentSpans(limit = 200): OtelSpanRecord[] {
  let raw: string;
  try {
    raw = readFileSync(logPath, 'utf8');
  } catch {
    return [];
  }
  const lines = raw.split('\n');
  const spans: OtelSpanRecord[] = [];
  for (let i = lines.length - 1; i >= 0 && spans.length < limit; i--) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as OtelSpanRecord;
      if (parsed && typeof parsed === 'object' && typeof parsed.spanId === 'string') {
        spans.push(parsed);
      }
    } catch {
      // Linea corrupta: se salta y se sigue hacia atras.
    }
  }
  return spans;
}

/**
 * @summary Configura path/tope de bytes del export (tests).
 * @description Sin argumentos restaura los defaults de produccion.
 */
export function __configureOtelForTest(opts: { path?: string; maxBytes?: number } = {}): void {
  logPath = opts.path ?? DEFAULT_LOG_PATH;
  maxBytes = opts.maxBytes ?? OTEL_MAX_BYTES;
}

/** Limpia la pila fallback global (tests: aislar casos sincronicos). */
export function __resetOtelForTest(): void {
  rootSpans.length = 0;
}
