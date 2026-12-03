/**
 * orchestrator-v2.ts - Nucleo del runtime agentico v2 (CW-90, slice 2).
 *
 * Runner orientado a eventos que ejecuta el grafo declarativo de
 * `workflow_definitions` (nodos llm|tool|barrier|branch con dependencias).
 * Cada paso se persiste como evento append-only en `workflow_events`
 * (fuente de verdad para replay/resume, ver contrato congelado en
 * /mnt/mail/shared/contracts/workflow_events_v1.sql). La pipeline vieja
 * (orchestrator.ts) queda intacta como camino por defecto/compat.
 *
 * Politicas implementadas (decisiones de owner, brainstorm §9.7):
 * - Fan-out paralelo por conjunto listo (topologico), tope de concurrencia por corrida.
 * - Timeout por nodo (default 45s = hard cap de latencia del contrato).
 * - Reintentos con backoff exponencial + jitter; al agotarse: la corrida NO aborta
 *   en silencio -> `paused` + evento `agentic.replan` si quedan replans del preset,
 *   si no `awaiting_human` + `agentic.abstain`.
 * - Presupuesto: antes de cada paso LLM se chequea el presupuesto del tenant
 *   (tenant_budgets, solo si hay fila para el periodo) y los contadores de la
 *   corrida (caps co-congelados: 12 llm_calls, 20 tool_calls, 60k tokens, 16 steps).
 *   Agotado -> `paused` + `agentic.abstain` {reason:'budget_exhausted', escalate_to:'HUMAN'}
 *   (nunca abortar, nunca publicar parcial). resumeAgentRun re-chequea presupuesto.
 * - Wallet gate de cuota (CW-131.2): antes de cada intento de un nodo llm se
 *   consume una unidad de la cuota mensual 'llm_calls' del tenant con la
 *   variante fail-closed (checkAndConsumeQuotaStrict). Sin cupo -> `paused` +
 *   `agentic.abstain` {reason:'quota_exhausted', detail:'quota_llm_calls'}.
 * - Degradacion a Ollama local: opt-in por tenant via `agent_roles` rol `supervisor`,
 *   config_json.ollama_fallback_enabled = true (OFF por default). Si un nodo LLM
 *   falla con error de provider, se reintenta una vez contra Ollama local
 *   (generateWithOllama, src/llm.ts) antes de contar la falla.
 * - HITL por nodo (CW-91, slice 1): `approval` always|never|on_guardrail_fail pausa
 *   la corrida en awaiting_human tras un resultado ok hasta que un humano resuelva
 *   el gate via `resolveNodeApproval` (reusa `agentic.abstain` reason
 *   'approval_required'; la aprobacion se persiste como `agentic.node_completed`
 *   con approved_by:'human'). `escalation_after` N escala a humano directo tras
 *   la falla N del nodo, sin consumir replans. Ambos gates solo aplican con el
 *   flag `agentic_runtime` activo (opt-in estricto, ver runtime-feature.ts).
 * - Edit-and-resume (CW-91, slice 2): `editNodeArtifact` deja que un humano
 *   corrija a mano el artefacto de un paso fallado o cuestionado: persiste el
 *   valor en el blackboard y emite `agentic.node_completed` con edited_by:'human',
 *   asi el replay no re-ejecuta el paso y los dependientes avanzan al reanudar.
 * - Critic acotado (CW-91, slice 3): un nodo con `critic.checklist` pasa por un
 *   evaluator-optimizer: el executor escribe, el critic (inyectado via
 *   opts.criticExecutor) evalua contra el checklist y emite `agentic.reflect`
 *   (veredicto PASS|REVISE|FAIL del contrato). REVISE re-ejecuta el writer una
 *   vez; tras 2 evaluaciones sin PASS (o un FAIL) la corrida escala a humano
 *   con `agentic.abstain` reason 'critic_exhausted'. Solo con flag activo.
 * - Memoria episodica (CW-91, slice 4): cada aprobacion/rechazo/edicion humana
 *   se persiste en `approval_memory` (tenant, nodo, decision, motivo) y las 5
 *   decisiones mas recientes se inyectan al writer como few-shot en
 *   `V2ExecutorContext.approvalMemory` (solo con flag activo).
 * - Guarda de allowlist por intencion (SOTA fase 4.4, AgentDojo): con el flag
 *   `tool_intent_guard` ON, cada corrida declara su intencion (opts.intent,
 *   persistida en agent_runs.intent; sin declarar = 'generar') y los nodos
 *   tool con config.tool fuera de la allowlist de esa intencion se deniegan
 *   fail-closed (audit en agent_audit_log + agentic.node_failed error
 *   tool_intent_denied:<tool>, salta retry igual que tool_call_refused). El
 *   resume usa la intencion persistida, nunca la re-deriva de opts.intent, asi
 *   la allowlist no cambia a mitad de corrida. OFF = dispatch intacto.
 *
 * Todo OFF-by-default: este modulo solo es accesible via sus funciones exportadas;
 * no hay wiring en rutas ni en la pipeline existente (CW-92+).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  db,
  createAgentRun,
  getAgentRun,
  updateAgentRunStatus,
  getRunBudget,
  updateAgentRunBudget,
  appendWorkflowEvent,
  listWorkflowEvents,
  recordLlmCall,
  checkTenantBudget,
  consumeTenantBudget,
  getTenantBudget,
  currentBudgetPeriod,
  getWorkflowDefinitionByName,
  getAgentRole,
  setBlackboardEntry,
  recordApprovalMemory,
  listApprovalMemory,
  type AgentRun,
  type AgentRunBudget,
  type AgentPreset,
  type WorkflowEvent,
  type AgentRoleName,
} from '../db';
import { checkAndConsumeQuotaStrict } from '../quotas';
import { config } from '../config';
import { generateWithOllama } from '../llm';
import { logger } from '../logger';
import { notifyAgenticRunEvent } from './notifications';
import { emitOpsDegraded, emitOpsLlmDown, opsDomainIdForRun } from './ops-emitter';
import { isAgenticRuntimeEnabled } from './runtime-feature';
import { evaluateToolCallSafety, isProposalGatedTool, type ToolSafetyCode } from '../agentic/tool-safety';
import { containsHoneyToken } from '../agentic/honey-token';
import { isSemanticGuardEnabled, scanSemantic } from '../agentic/semantic-guard';
import { getJudgeConfig, judgeRiskScore } from '../agentic/judge-gate';
import {
  DEFAULT_TOOL_INTENT,
  auditIntentToolDenial,
  guardToolsForIntent,
  isToolIntentGuardEnabled,
  resolveRunIntent,
} from '../tool-intent-guard';

// ============================================================================
// Tipos publicos
// ============================================================================

/**
 * @summary Tipos de nodo soportados por el grafo v2.
 */
export type V2NodeType = 'llm' | 'tool' | 'barrier' | 'branch';

/**
 * @summary Politica de aprobacion humana (HITL) de un nodo (CW-91, slice 1).
 * @description 'always' pausa siempre tras un resultado ok; 'on_guardrail_fail'
 * solo cuando el executor reporta una violacion (V2NodeResult.guardrail);
 * 'never' (default) no frena. Solo aplica con el flag agentic_runtime activo.
 */
export type V2NodeApproval = 'always' | 'never' | 'on_guardrail_fail';

/**
 * @summary Config del critic acotado de un nodo (CW-91, slice 3).
 */
export interface V2CriticConfig {
  /** Items que el critic debe verificar del artefacto antes de dar por bueno el paso. */
  checklist: string[];
}

/**
 * @summary Nodo del grafo declarativo.
 */
export interface V2Node {
  id: string;
  type: V2NodeType;
  title?: string;
  /** Dependencias: el nodo solo se ejecuta cuando todas completaron (o se skipearon). */
  depends_on?: string[];
  /** Para hijos de un nodo `branch`: rama que habilita este nodo. */
  when?: string;
  /** Reintentos por nodo antes de agotar (default 1 -> 2 intentos en total). */
  retries?: number;
  /** Timeout del nodo en ms (default: hard cap de latencia del preset, 45s). */
  timeout_ms?: number;
  tool_hint?: string;
  /** Config libre que se le pasa al executor (prompt, model, provider, args, ...). */
  config?: Record<string, unknown>;
  /** Gate HITL: exige aprobacion humana del artefacto (default 'never'). CW-91 slice 1. */
  approval?: V2NodeApproval;
  /** Tras N fallas acumuladas del nodo en la corrida, escala a humano directo
   * (sin replan). Sin definir = comportamiento actual del preset. CW-91 slice 1. */
  escalation_after?: number;
  /** Critic acotado: evaluator-optimizer con checklist (max 2 iteraciones,
   * luego escala a humano). Solo aplica con flag activo y criticExecutor
   * inyectado. CW-91 slice 3. */
  critic?: V2CriticConfig;
}

/**
 * @summary Grafo declarativo (se persiste en workflow_definitions.graph_json).
 */
export interface V2Graph {
  nodes: V2Node[];
}

/**
 * @summary Resultado que debe devolver un executor de nodo.
 */
export interface V2NodeResult {
  ok: boolean;
  value?: unknown;
  error?: string;
  /** Violacion de guardrail reportada por el executor (dispara el gate
   * `approval: 'on_guardrail_fail'`). CW-91 slice 1. */
  guardrail?: string;
  /** Para nodos llm: uso real para recordLlmCall y tenant_budgets. */
  usage?: {
    provider?: string;
    model?: string;
    tokens_in?: number;
    tokens_out?: number;
    latency_ms?: number;
    cost_usd?: number;
  };
}

/**
 * @summary Contexto que recibe un executor de nodo.
 */
export interface V2ExecutorContext {
  runId: string;
  tenantId: string;
  nodeId: string;
  attempt: number;
  config: Record<string, unknown>;
  signal: AbortSignal;
  /** Few-shot de decisiones humanas recientes del tenant (approval_memory,
   * CW-91 slice 4). Solo se popula con el flag agentic_runtime activo. */
  approvalMemory?: string[];
}

/**
 * @summary Executor de nodo inyectable (permite tests sin providers reales).
 */
export type V2NodeExecutor = (ctx: V2ExecutorContext) => Promise<V2NodeResult | unknown>;

/**
 * @summary Veredicto del critic acotado (CW-91, slice 3).
 * @description PASS deja avanzar el paso; REVISE pide reescribir el artefacto
 * (una vez por iteracion); FAIL escala a humano de inmediato. Los veredictos
 * coinciden con el contrato `agentic.reflect` (agentic_events_v1.json).
 */
export interface V2CriticVerdict {
  verdict: 'PASS' | 'REVISE' | 'FAIL';
  /** Razones del veredicto (se persisten en agentic.reflect). */
  reasons?: string[];
  /** Concordancia inter-evaluador (campo del contrato, opcional). */
  cohens_kappa?: number;
  /** Uso real si el critic es una llamada LLM (contabiliza en el presupuesto). */
  usage?: V2NodeResult['usage'];
}

/**
 * @summary Contexto que recibe el critic: el artefacto a evaluar y el checklist.
 */
export interface V2CriticContext {
  runId: string;
  tenantId: string;
  nodeId: string;
  attempt: number;
  /** Evaluacion actual (1..CRITIC_MAX_ITERATIONS). */
  iteration: number;
  checklist: string[];
  artifact: unknown;
  signal: AbortSignal;
}

/**
 * @summary Executor del critic inyectable (permite tests sin providers reales).
 */
export type V2CriticExecutor = (ctx: V2CriticContext) => Promise<V2CriticVerdict>;

/**
 * @summary Options de arranque/reanudacion de una corrida v2.
 */
export interface V2RunOptions {
  tenantId: string;
  /** Nombre de la definicion en workflow_definitions (fallback: graph inline). */
  definitionName?: string;
  /** Grafo inline (tiene prioridad sobre definitionName). */
  graph?: V2Graph;
  /** Executors por tipo; llm/tool son obligatorios si hay nodos de ese tipo. */
  executors?: Partial<Record<V2NodeType, V2NodeExecutor>>;
  /** Executor de degradacion Ollama (default: generateWithOllama). */
  ollamaExecutor?: V2NodeExecutor;
  /** Critic del evaluator-optimizer (default: sin critic -> el loop no aplica). */
  criticExecutor?: V2CriticExecutor;
  /** Reanuda esta corrida en vez de crear una nueva. */
  runId?: string;
  goalId?: string;
  preset?: AgentPreset;
  idempotencyKey?: string;
  difficultyTier?: 'TRIVIAL' | 'NORMAL' | 'HARD';
  /** Tope de concurrencia por corrida (default: env AGENT_V2_CONCURRENCY o 4). */
  concurrency?: number;
  /** Timeout default por nodo en ms (default: caps.latency_s del preset). */
  defaultTimeoutMs?: number;
  /** Base del backoff exponencial en ms (default 500). */
  backoffBaseMs?: number;
  /**
   * CW-156: tool-call safety (confused-deputy defense). Cuando se provee, los
   * nodos tool con config.tool pasan por evaluateToolCallSafety antes de
   * ejecutar: allowlist por taskType (fail-closed), validacion de argumentos,
   * taint origins, honey token y (con agentic_runtime activo) gate de
   * aprobacion forzado para llamadas mutativas/exfil.
   */
  toolSafety?: V2ToolSafetyOptions;
  /**
   * SOTA fase 4.4 (AgentDojo): intencion declarada de la corrida
   * (generar|publicar|analizar|moderar o una definida por el admin en
   * app_settings `tool_intent_map`). Se persiste en agent_runs.intent al crear
   * la corrida y el resume usa la persistida (nunca la re-deriva de aca), asi
   * la allowlist no voltea a mitad de corrida. Solo aplica con el flag
   * `tool_intent_guard` ON: las tools de nodos `tool` fuera de la allowlist
   * de la intencion se deniegan fail-closed (audit + evento). Ausente/invalida
   * = 'generar' (ver resolveRunIntent en tool-intent-guard.ts). OFF = sin
   * efecto, dispatch byte a byte igual al previo.
   */
  intent?: string;
}

/**
 * @summary Opciones del filtro de tool-call safety (CW-156).
 */
export interface V2ToolSafetyOptions {
  /** Tipo de tarea de la corrida; selecciona la allowlist en toolAllowlistByTask. */
  taskType?: string;
  /** Allowlist de tools permitidos por tipo de tarea (fail-closed cuando aplica). */
  toolAllowlistByTask?: Record<string, string[]>;
  /** Fetch inyectable para el judge gate (tests; default fetch global). */
  judgeFetch?: typeof fetch;
}

/**
 * @summary Resultado de startAgentRunV2/resumeAgentRun.
 */
export interface V2RunOutcome {
  runId: string;
  status: string;
}

// ============================================================================
// Constantes co-congeladas (agentic_events_v1.json) y registries en memoria
// ============================================================================

/** Reintentos de replan permitidos por preset (replan_max del contrato). */
const REPLAN_MAX: Record<AgentPreset, number> = { conservador: 0, equilibrado: 1, maxima: 2 };

/** Concurrency default por corrida. */
const DEFAULT_CONCURRENCY =
  Number(process.env.AGENT_V2_CONCURRENCY) > 0 ? Number(process.env.AGENT_V2_CONCURRENCY) : 4;

/** Backoff base default (ms): 500 * 2^attempt + jitter. */
const DEFAULT_BACKOFF_BASE_MS = 500;

/** Evaluaciones del critic permitidas por paso (CW-91, slice 3). */
const CRITIC_MAX_ITERATIONS = 2;

/** Maximo de decisiones humanas recientes inyectadas como few-shot (CW-91, slice 4). */
const APPROVAL_MEMORY_FEWSHOT_MAX = 5;

/**
 * @summary Arma el few-shot de decisiones humanas recientes del tenant.
 * @description Toma las N mas recientes entradas de `approval_memory` (en orden
 * cronologico) y las formatea como lineas legibles para el prompt del writer:
 * `APROBADO|RECHAZADO|EDITADO (nodo X: motivo)`. Solo se invoca con el flag
 * `agentic_runtime` activo; devuelve [] si no hay historial.
 */
function buildApprovalFewShot(tenantId: string): string[] {
  return listApprovalMemory(tenantId, APPROVAL_MEMORY_FEWSHOT_MAX).map((m) => {
    const label = m.decision === 'approved' ? 'APROBADO' : m.decision === 'rejected' ? 'RECHAZADO' : 'EDITADO';
    return `${label} (nodo ${m.node_id}${m.reason ? `: ${m.reason}` : ''})`;
  });
}

/** Registro de AbortController por corrida (cancelacion). */
const abortRegistry = new Map<string, AbortController>();

/** Corridas ejecutandose en este proceso (resume seguro = no-op). */
const inflightRuns = new Set<string>();

/** Contexto runtime por corrida (executors/config) para resume en el mismo proceso. */
interface V2RuntimeCtx {
  executors: Partial<Record<V2NodeType, V2NodeExecutor>>;
  ollamaExecutor?: V2NodeExecutor;
  criticExecutor?: V2CriticExecutor;
  concurrency: number;
  defaultTimeoutMs?: number;
  backoffBaseMs: number;
  toolSafety?: V2ToolSafetyOptions;
  /** Intencion resuelta de la corrida (SOTA fase 4.4); solo se consulta con
   * el flag tool_intent_guard ON. */
  intent?: string;
}

// ============================================================================
// Helpers internos
// ============================================================================

/**
 * @summary Normaliza lo que devuelve un executor a V2NodeResult.
 * @description Si el executor devuelve un valor sin forma {ok:...}, se trata como exito.
 */
function normalizeResult(raw: V2NodeResult | unknown): V2NodeResult {
  if (raw && typeof raw === 'object' && 'ok' in (raw as V2NodeResult)) return raw as V2NodeResult;
  return { ok: true, value: raw };
}

/**
 * @summary Sleep que respeta la senal de abort (para backoff y tests rapidos).
 */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    const onAbort = () => done();
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      resolve();
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * @summary Ejecuta fn con timeout; el perdedor del race queda con catch silencioso.
 */
async function runWithTimeout(fn: () => Promise<V2NodeResult>, ms: number): Promise<V2NodeResult> {
  let timer: ReturnType<typeof setTimeout>;
  const task = Promise.resolve()
    .then(fn)
    .then((r) => ({ kind: 'ok' as const, result: normalizeResult(r) }))
    .catch((e) => ({ kind: 'err' as const, error: String(e?.message ?? e) }));
  const timeout = new Promise<{ kind: 'timeout' }>((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'timeout' }), ms);
  });
  const winner = await Promise.race([task, timeout]);
  clearTimeout(timer!);
  if (winner.kind === 'timeout') {
    task.catch(() => {});
    return { ok: false, error: `timeout ${ms}ms` };
  }
  if (winner.kind === 'err') return { ok: false, error: winner.error };
  return winner.result;
}

/**
 * @summary Backoff exponencial con jitter: base * 2^(attempt-1) + rand(base).
 */
function backoffMs(attempt: number, base: number): number {
  return Math.min(base * 2 ** (attempt - 1) + Math.floor(Math.random() * base), 30_000);
}

/** Estado replay de un nodo reconstruido desde workflow_events. */
interface NodeReplay {
  starts: number;
  oks: number;
  errs: number;
  skipped: boolean;
  lastAttempt: number;
  branchValue?: string;
}

function emptyReplay(): NodeReplay {
  return { starts: 0, oks: 0, errs: 0, skipped: false, lastAttempt: 0 };
}

/**
 * @summary Reconstruye el estado de cada nodo desde el log de eventos (replay invariant).
 */
function replayNodeStates(events: WorkflowEvent[]): Map<string, NodeReplay> {
  const map = new Map<string, NodeReplay>();
  for (const event of events) {
    const payload = JSON.parse(event.payload_json || '{}');
    const nodeId = payload.node_id as string | undefined;
    if (!nodeId) continue;
    const st: NodeReplay = map.get(nodeId) ?? emptyReplay();
    st.lastAttempt = Math.max(st.lastAttempt, Number(payload.attempt ?? 0));
    switch (event.type) {
      case 'agentic.node_started':
        st.starts += 1;
        break;
      case 'agentic.node_completed':
        st.oks += 1;
        if (payload.branch !== undefined) st.branchValue = String(payload.branch);
        break;
      case 'agentic.node_failed':
        st.errs += 1;
        break;
      case 'agentic.node_skipped':
        st.skipped = true;
        break;
    }
    map.set(nodeId, st);
  }
  return map;
}

function isDone(st: NodeReplay | undefined): boolean {
  return !!st && (st.oks > 0 || st.skipped);
}

/**
 * @summary Estado del "drive" actual de un nodo (serie de intentos desde el ultimo replan).
 * @description Un agentic.replan reencola el nodo con una serie de intentos nueva
 * (los intentos consumidos antes del replan no cuentan). Si el ultimo evento es
 * un :start sin resultado, el intento se re-drive (mismo attempt, sin consumir uno nuevo).
 */
function computeDrive(events: WorkflowEvent[], nodeId: string, maxAttempts: number): { attempt: number; retriesLeft: boolean } {
  let replanSeq = 0;
  for (const e of events) {
    const p = JSON.parse(e.payload_json || '{}');
    if (e.type === 'agentic.replan' && p.node_id === nodeId) replanSeq = Math.max(replanSeq, e.seq);
  }
  let lastAttempt = 0;
  let startedAfter = 0;
  let failedAfter = 0;
  let inFlightAttempt = 0;
  for (const e of events) {
    const p = JSON.parse(e.payload_json || '{}');
    if (p.node_id !== nodeId) continue;
    const att = Number(p.attempt ?? 0);
    // La numeracion de attempts sigue global (claves de idempotencia no colisionan),
    // pero la serie de reintentos del drive solo cuenta intentos post-replan.
    lastAttempt = Math.max(lastAttempt, att);
    if (e.seq <= replanSeq) continue;
    if (e.type === 'agentic.node_started') {
      startedAfter += 1;
      inFlightAttempt = att;
    }
    if (e.type === 'agentic.node_failed') failedAfter += 1;
  }
  const retriesLeft = startedAfter < maxAttempts;
  if (startedAfter > failedAfter) return { attempt: inFlightAttempt, retriesLeft };
  return { attempt: lastAttempt + 1, retriesLeft };
}

/**
 * @summary Lee el flag opt-in de degradacion a Ollama del tenant.
 * @description Vive en agent_roles (rol supervisor) config_json.ollama_fallback_enabled.
 */
function ollamaFallbackEnabled(tenantId: string): boolean {
  const role = getAgentRole(tenantId, 'supervisor' as AgentRoleName);
  if (!role) return false;
  try {
    const cfg = JSON.parse(role.config_json || '{}');
    return cfg.ollama_fallback_enabled === true;
  } catch {
    return false;
  }
}

/**
 * @summary System prompt minimo del fallback Ollama (CW-103 HIGH-2).
 * @description Espejo de DEFAULT_LLM_SYSTEM del goal-runner, que no se puede
 * importar aca (goal-runner importa de orchestrator-v2: ciclo).
 */
const OLLAMA_FALLBACK_SYSTEM = [
  'Sos una agente de marketing de la plataforma.',
  'Cumplis el paso que se te indica y respondes solo con el artefacto pedido (copy, reporte o evaluacion).',
  'Sin prosa meta y sin datos inventados: si falta informacion, dilo en una linea.',
].join('\n');

/**
 * @summary Executor default de degradacion: Ollama local via generateWithOllama.
 * @description CW-103 HIGH-2: antes corria `config.prompt` crudo (en el camino
 * principal ese campo casi nunca se setea, asi que el prompt llegaba vacio).
 * Prioridad: `config.prompt` no vacio; si no, se reconstruye el minimo que
 * arma buildLlmPrompt del goal-runner (paso + goal_type + inputs), y siempre
 * con system de piso (OLLAMA_FALLBACK_SYSTEM).
 */
const defaultOllamaExecutor: V2NodeExecutor = async (ctx) => {
  const custom = typeof ctx.config.prompt === 'string' ? ctx.config.prompt.trim() : '';
  const lines: string[] = [];
  if (custom.length > 0) {
    lines.push(custom);
  } else {
    lines.push(`Paso: ${ctx.nodeId}`);
    if (typeof ctx.config.goal_type === 'string') lines.push(`Tipo de paso: ${ctx.config.goal_type}`);
    if (ctx.config.inputs !== undefined) lines.push(`Inputs: ${JSON.stringify(ctx.config.inputs)}`);
  }
  const prompt = lines.join('\n');
  const model = String(ctx.config.ollama_model ?? config.ollama.model);
  const started = Date.now();
  const result = await generateWithOllama(prompt, model, OLLAMA_FALLBACK_SYSTEM, 0.7, 2000, undefined, undefined, ctx.signal);
  if (!result.success) return { ok: false, error: result.error || 'ollama error' };
  return {
    ok: true,
    value: result.text,
    usage: { provider: 'ollama', model, latency_ms: Date.now() - started },
  };
};

/** Executor default por tipo cuando el caller no inyecta uno. */
function defaultExecutorFor(type: V2NodeType): V2NodeExecutor | undefined {
  if (type === 'barrier') return async () => ({ ok: true, value: null });
  if (type === 'branch') return async (ctx) => ({ ok: true, value: { branch: String(ctx.config.branch ?? 'default') } });
  return undefined;
}

/**
 * @summary Chequea presupuesto de la corrida y del tenant antes de ejecutar un nodo.
 * @returns Razon de bloqueo o null si puede ejecutar.
 */
function budgetBlockReason(
  run: AgentRun,
  budget: AgentRunBudget,
  node: V2Node,
  tenantBudgetConfigured: boolean
): string | null {
  if (budget.steps >= budget.caps.steps) return 'steps';
  if (node.type === 'llm') {
    if (budget.llm_calls >= budget.caps.llm_calls) return 'llm_calls';
    if (budget.tokens >= budget.caps.tokens) return 'tokens';
    if (tenantBudgetConfigured && !checkTenantBudget(run.tenant_id, { tokens: 1 }, currentBudgetPeriod()).allowed) {
      return 'tenant_budget';
    }
  }
  if (node.type === 'tool' && budget.tool_calls >= effectiveToolCallCap(budget)) return 'tool_calls';
  return null;
}

// ============================================================================
// Limites duros de corrida (defensa SOTA, CW-134)
// ============================================================================
// Tres limites nuevos, todos override-able por env (leidos lazy en cada uso,
// asi los tests pueden pisarlos sin reimportar el modulo):
//  - RETEIA_AGENT_MAX_TOOL_CALLS: tope efectivo de tool calls por corrida
//    (default = cap congelado de 20). Agotado -> status 'limit_exceeded' (no
//    resumible: reanudar re-chequea y vuelve a topar).
//  - RETEIA_AGENT_MAX_DEPTH: profundidad maxima de la cadena de depends_on
//    del grafo (default 5). Grafos mas profundos no arrancan.
//  - RETEIA_AGENT_RUN_TIMEOUT_MS: timeout global de la corrida entera
//    (default 10 min). Al vencer, la corrida se aborta con 'limit_exceeded'.

function envInt(name: string, def: number, min: number): number {
  const raw = process.env[name];
  if (!raw) return def;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= min ? n : def;
}

/** @summary Tope efectivo de tool calls: el menor entre el cap del preset y el env. */
function effectiveToolCallCap(budget: AgentRunBudget): number {
  return Math.min(budget.caps.tool_calls, envInt('RETEIA_AGENT_MAX_TOOL_CALLS', 20, 1));
}

function envMaxDepth(): number {
  return envInt('RETEIA_AGENT_MAX_DEPTH', 5, 1);
}

function envRunTimeoutMs(): number {
  return envInt('RETEIA_AGENT_RUN_TIMEOUT_MS', 600_000, 1);
}

/**
 * @summary Profundidad de la cadena de dependencias mas larga del grafo.
 * @description Longest-chain sobre depends_on (DAG). Ante un ciclo devuelve
 * Number.MAX_SAFE_INTEGER para fallar cerrado: un grafo ciclico nunca
 * completaria y no deberia arrancar.
 */
export function computeGraphDepth(graph: V2Graph): number {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (id: string): number => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return Number.MAX_SAFE_INTEGER;
    visiting.add(id);
    const deps = byId.get(id)?.depends_on ?? [];
    let d = 1;
    for (const dep of deps) {
      const child = depthOf(dep);
      d = Math.max(d, child >= Number.MAX_SAFE_INTEGER ? Number.MAX_SAFE_INTEGER : child + 1);
    }
    visiting.delete(id);
    memo.set(id, d);
    return d;
  };
  let max = 0;
  for (const n of graph.nodes) max = Math.max(max, depthOf(n.id));
  return max;
}

/**
 * @summary Marca una corrida como limit_exceeded y deja ruta de auditoria.
 * @description Status terminal (distinto de 'paused', que es resumible): el
 * unico camino de salida es que un humano revise y dispare una corrida nueva
 * o edite el grafo. Emite agentic.abstain deduplicado por clave.
 */
function markRunLimitExceeded(run: AgentRun, detail: string, dedupeKey: string, nodeId?: string): void {
  updateAgentRunStatus(run.id, 'limit_exceeded');
  appendWorkflowEvent(
    run.id,
    run.tenant_id,
    'agentic.abstain',
    {
      run_id: run.id,
      ...(nodeId ? { node_id: nodeId } : {}),
      confidence: 0,
      threshold: 1,
      escalate_to: 'HUMAN',
      reason: 'limit_exceeded',
      detail,
    },
    dedupeKey
  );
  notifyAgenticRunEvent(run, 'limit_exceeded', detail);
  logger.error(`[orchestrator-v2] corrida ${run.id} limit_exceeded: ${detail}`);
}

/**
 * @summary Incrementa un contador del presupuesto de la corrida de forma atomica.
 */
const incrementRunCounter = db.transaction((runId: string, counter: 'steps' | 'tool_calls') => {
  const run = getAgentRun(runId);
  if (!run) return;
  const budget = getRunBudget(run);
  budget[counter] += 1;
  updateAgentRunBudget(runId, budget);
});

/**
 * @summary Cuenta eventos de un tipo en el log (para replan attempts).
 */
function countEvents(events: WorkflowEvent[], type: string): number {
  return events.filter((e) => e.type === type).length;
}

/**
 * @summary Dice si el gate de aprobacion exige pausar el nodo (CW-91, slice 1).
 * @description Solo aplica con el flag agentic_runtime activo; sin flag los
 * campos HITL del nodo se ignoran (OFF-by-default).
 */
function gateRequiresApproval(
  node: V2Node,
  result: V2NodeResult,
  hitlEnabled: boolean
): boolean {
  if (!hitlEnabled) return false;
  const approval = node.approval ?? 'never';
  if (approval === 'always') return true;
  if (approval === 'on_guardrail_fail') return !!result.guardrail;
  return false;
}

/**
 * @summary Dice si un nodo ya fue aprobado por un humano en esta corrida.
 * @description Dos formas de aprobacion humana persisten en el log:
 * - Gates POST-ejecucion: `agentic.node_completed` con `approved_by: 'human'`
 *   (emitido por resolveNodeApproval), que ademas satisface el replay: el nodo
 *   queda hecho y no re-dispara el gate al reanudar.
 * - Gates PRE-ejecucion (red-team B1): `agentic.approval_granted`, que SOLO
 *   registra el consentimiento — el nodo NO queda hecho: al reanudar la
 *   corrida la tool corre exactamente una vez.
 */
function hasHumanApproval(events: WorkflowEvent[], nodeId: string): boolean {
  return events.some((e) => {
    const payload = JSON.parse(e.payload_json || '{}');
    if (payload.node_id !== nodeId) return false;
    if (e.type === 'agentic.node_completed') return payload.approved_by === 'human';
    if (e.type === 'agentic.approval_granted') return true;
    return false;
  });
}

// ============================================================================
// Critic acotado (evaluator-optimizer, CW-91 slice 3)
// ============================================================================

type CriticLoopOutcome =
  | { kind: 'result'; result: V2NodeResult }
  | { kind: 'escalated'; detail: string }
  | { kind: 'paused' };

/**
 * @summary Evalua el artefacto de un nodo con el critic hasta 2 iteraciones.
 * @description Cada evaluacion emite `agentic.reflect` (tipo del contrato) con
 * el veredicto. PASS devuelve el artefacto (posiblemente reescrito); REVISE
 * re-ejecuta el writer una vez mas antes de la evaluacion siguiente; FAIL o
 * agotar CRITIC_MAX_ITERATIONS sin PASS escala a humano. El presupuesto de la
 * corrida se re-chequea antes de cada evaluacion (el critic suele ser LLM):
 * agotado -> paused + abstain budget_exhausted (dedup por idempotency_key).
 * Las re-ejecuciones del writer no emiten node_started nuevo (mismo attempt,
 * clave deduplicada): el log las muestra solo via los reflect intermedios.
 */
async function runCriticLoop(
  run: AgentRun,
  node: V2Node,
  ctx: V2RuntimeCtx,
  executor: V2NodeExecutor,
  execCtx: V2ExecutorContext,
  runExec: (exec: V2NodeExecutor) => Promise<V2NodeResult>,
  initial: V2NodeResult
): Promise<CriticLoopOutcome> {
  const critic = ctx.criticExecutor!;
  let result = initial;

  for (let iteration = 1; iteration <= CRITIC_MAX_ITERATIONS; iteration++) {
    if (node.type === 'llm') {
      const runRow = getAgentRun(run.id)!;
      const budget = getRunBudget(runRow);
      const tenantConfigured = getTenantBudget(run.tenant_id, currentBudgetPeriod()) !== undefined;
      const blockReason = budgetBlockReason(runRow, budget, node, tenantConfigured);
      if (blockReason) {
        updateAgentRunStatus(run.id, 'paused');
        appendWorkflowEvent(
          run.id,
          run.tenant_id,
          'agentic.abstain',
          {
            run_id: run.id,
            node_id: node.id,
            confidence: 0,
            threshold: 1,
            escalate_to: 'HUMAN',
            reason: 'budget_exhausted',
            detail: blockReason,
          },
          `${run.id}:abstain:budget`
        );
        notifyAgenticRunEvent(runRow, 'budget_exhausted', blockReason);
        return { kind: 'paused' };
      }
    }

    const verdict = await critic({
      runId: run.id,
      tenantId: run.tenant_id,
      nodeId: node.id,
      attempt: execCtx.attempt,
      iteration,
      checklist: node.critic!.checklist,
      artifact: result.value ?? null,
      signal: execCtx.signal,
    });

    appendWorkflowEvent(
      run.id,
      run.tenant_id,
      'agentic.reflect',
      {
        run_id: run.id,
        node_id: node.id,
        attempt: execCtx.attempt,
        iteration,
        verdict: verdict.verdict,
        ...(verdict.cohens_kappa !== undefined ? { cohens_kappa: verdict.cohens_kappa } : {}),
        ...(verdict.reasons ? { reasons: verdict.reasons } : {}),
      },
      `${run.id}:${node.id}:${execCtx.attempt}:reflect:${iteration}`
    );

    if (verdict.usage) {
      recordLlmCall({
        runId: run.id,
        tenantId: run.tenant_id,
        agentRole: 'critic',
        provider: verdict.usage.provider ?? 'critic',
        model: verdict.usage.model ?? 'unknown',
        tokensIn: verdict.usage.tokens_in ?? 0,
        tokensOut: verdict.usage.tokens_out ?? 0,
        latencyMs: verdict.usage.latency_ms ?? 0,
        costUsd: verdict.usage.cost_usd ?? 0,
        idempotencyKey: `${run.id}:${node.id}:${execCtx.attempt}:critic:${iteration}`,
      });
    }

    if (verdict.verdict === 'PASS') return { kind: 'result', result };

    const why = (verdict.reasons ?? []).join('; ') || 'sin razon';
    if (verdict.verdict === 'FAIL') {
      return { kind: 'escalated', detail: `veredicto FAIL del critic: ${why}` };
    }

    // REVISE: re-ejecutar el writer si queda iteracion; si la re-escritura
    // falla, devolver el control a la politica normal de falla del nodo.
    if (iteration === CRITIC_MAX_ITERATIONS) break;
    const revised = await runExec(executor);
    if (execCtx.signal.aborted) return { kind: 'result', result: revised };
    if (!revised.ok) return { kind: 'result', result: revised };
    setBlackboardEntry(run.id, run.tenant_id, node.id, revised.value ?? null);
    result = revised;
  }

  return {
    kind: 'escalated',
    detail: `critic agoto ${CRITIC_MAX_ITERATIONS} evaluaciones sin PASS (checklist: ${node.critic!.checklist.join(', ')})`,
  };
}

// ============================================================================
// Ejecucion de nodos
// ============================================================================

type NodeOutcome = 'ok' | 'aborted' | 'paused' | 'escalated';

/**
 * @summary Ejecuta un nodo con reintentos, timeout, fallback Ollama y politica de agotamiento.
 * @description Emite los eventos del ciclo de vida del nodo (keys
 * `${run_id}:${node_id}:${attempt}` con sufijo :start/:ok/:err); en agotamiento
 * emite agentic.replan (si quedan replans del preset) y pausa, o agentic.abstain
 * y awaiting_human. Nunca aborta en silencio.
 */
async function executeNode(run: AgentRun, node: V2Node, ctx: V2RuntimeCtx): Promise<NodeOutcome> {
  const signal = abortRegistry.get(run.id)!.signal;
  const tenantConfigured = getTenantBudget(run.tenant_id, currentBudgetPeriod()) !== undefined;
  const maxAttempts = 1 + (node.retries ?? 1);
  const nodeTimeout = node.timeout_ms ?? ctx.defaultTimeoutMs ?? getRunBudget(run).caps.latency_s * 1000;
  const executor = ctx.executors[node.type] ?? defaultExecutorFor(node.type);
  const fallbackEnabled = node.type === 'llm' && ollamaFallbackEnabled(run.tenant_id);
  const ollamaExecutor = ctx.ollamaExecutor ?? defaultOllamaExecutor;
  const hitlEnabled = isAgenticRuntimeEnabled(run.tenant_id);

  while (true) {
    if (signal.aborted) return 'aborted';

    // Drive actual desde el log: re-drive de intento interrumpido, intento del
    // replan vigente, o intento siguiente. Se relee por iteracion porque el
    // replan se emite dentro del propio loop.
    const { attempt } = computeDrive(listWorkflowEvents(run.id), node.id, maxAttempts);

    // Chequeo de presupuesto antes del paso.
    const runRow = getAgentRun(run.id)!;
    const budget = getRunBudget(runRow);
    const blockReason = budgetBlockReason(runRow, budget, node, tenantConfigured);
    if (blockReason) {
      if (blockReason === 'tool_calls') {
        // Agotar el tope de tool calls es un limite DURO (no resumible):
        // reanudar re-chequea el mismo contador y volveria a topar en bucle.
        markRunLimitExceeded(run, 'tool_calls', `${run.id}:abstain:limit:tool_calls`, node.id);
        return 'paused';
      }
      updateAgentRunStatus(run.id, 'paused');
      appendWorkflowEvent(
        run.id,
        run.tenant_id,
        'agentic.abstain',
        {
          run_id: run.id,
          node_id: node.id,
          confidence: 0,
          threshold: 1,
          escalate_to: 'HUMAN',
          reason: 'budget_exhausted',
          detail: blockReason,
        },
        `${run.id}:abstain:budget`
      );
      notifyAgenticRunEvent(runRow, 'budget_exhausted', blockReason);
      return 'paused';
    }

    // CW-131.2: wallet gate de cuota mensual de llamadas LLM (fail-closed).
    // Cada intento de un nodo llm consume una unidad de la cuota 'llm_calls'
    // del tenant; sin cupo la corrida pausa y escala a humano, igual que el
    // presupuesto. Sin esto el agente podria gastar llamadas aunque el plan
    // ya no tenga tope comercial disponible.
    if (node.type === 'llm') {
      const quota = await checkAndConsumeQuotaStrict(db, run.tenant_id, 'llm_calls');
      if (!quota.allowed) {
        updateAgentRunStatus(run.id, 'paused');
        appendWorkflowEvent(
          run.id,
          run.tenant_id,
          'agentic.abstain',
          {
            run_id: run.id,
            node_id: node.id,
            confidence: 0,
            threshold: 1,
            escalate_to: 'HUMAN',
            reason: 'quota_exhausted',
            detail: 'quota_llm_calls',
          },
          `${run.id}:abstain:quota`
        );
        notifyAgenticRunEvent(runRow, 'quota_exhausted', 'quota_llm_calls');
        return 'paused';
      }
    }

    appendWorkflowEvent(
      run.id,
      run.tenant_id,
      'agentic.node_started',
      { run_id: run.id, node_id: node.id, attempt, type: node.type },
      `${run.id}:${node.id}:${attempt}:start`
    );

    incrementRunCounter(run.id, 'steps');

    const execCtx: V2ExecutorContext = {
      runId: run.id,
      tenantId: run.tenant_id,
      nodeId: node.id,
      attempt,
      config: node.config ?? {},
      signal,
      approvalMemory: hitlEnabled ? buildApprovalFewShot(run.tenant_id) : undefined,
    };

    const runExec = (exec: V2NodeExecutor) =>
      runWithTimeout(() => Promise.resolve(exec(execCtx)) as Promise<V2NodeResult>, nodeTimeout);

    // CW-156: tool-call safety filter (confused-deputy defense). Applies only
    // a nodos tool con config.tool explicito; nodos sin config.tool conservan
    // el comportamiento legacy (tests y pipelines existentes).
    let result: V2NodeResult;
    if (node.type === 'tool' && typeof node.config?.tool === 'string') {
      const toolName = node.config.tool;
      // SOTA fase 4.4 (AgentDojo): guarda de allowlist por intencion. Solo con
      // el flag tool_intent_guard ON (y mismos nodos que CW-156: tool con
      // config.tool explicito): una tool fuera de la allowlist de la intencion
      // de la corrida se deniega fail-closed, se audita en agent_audit_log y
      // queda como agentic.node_failed con error tool_intent_denied:<tool>.
      // OFF = intentGuardDenied es false siempre y el dispatch es el de siempre.
      const intentGuardDenied =
        isToolIntentGuardEnabled() &&
        guardToolsForIntent(ctx.intent ?? DEFAULT_TOOL_INTENT, [toolName]).denied.length > 0;
      const taintRaw = node.config.taint_origins;
      const taintOrigins = Array.isArray(taintRaw)
        ? taintRaw.filter((o): o is string => typeof o === 'string')
        : undefined;
      const allowlist =
        ctx.toolSafety?.toolAllowlistByTask && ctx.toolSafety.taskType
          ? ctx.toolSafety.toolAllowlistByTask[ctx.toolSafety.taskType]
          : undefined;
      const verdict = evaluateToolCallSafety({
        tool: toolName,
        arguments: node.config.arguments ?? {},
        allowlist,
        taintOrigins,
        humanApproved: hasHumanApproval(listWorkflowEvents(run.id), node.id),
      });
      if (intentGuardDenied || (!verdict.allowed && verdict.action === 'refuse')) {
        // Hard block: zero side effects; el error mapea a la clase de reintento
        // determinista (tool_intent_denied / tool_call_refused) y salta el retry
        // (abajo) hacia replan/escalacion.
        if (intentGuardDenied) {
          const intent = ctx.intent ?? DEFAULT_TOOL_INTENT;
          logger.error(
            `[agentic] tool_intent_denied run=${run.id} node=${node.id} tool=${toolName} intent=${intent}`
          );
          auditIntentToolDenial({
            tenantId: run.tenant_id,
            runId: run.id,
            goalId: run.goal_id,
            nodeId: node.id,
            tool: toolName,
            intent,
          });
          result = { ok: false as const, error: `tool_intent_denied:${toolName}` };
        } else {
          logger.error(
            `[agentic] tool_call_refused:${verdict.code} run=${run.id} node=${node.id} tool=${toolName} reasons=${verdict.reasons.join(' | ')}`
          );
          result = { ok: false, error: `tool_call_refused:${verdict.code}` };
        }
      } else {
        // Gate de confirmacion PRE-ejecucion (red-team B1): una call de clase
        // confirm (tool mutativa/exfil o args tainted) pausa ANTES de correr,
        // con o sin flag agentic_runtime — el modo audit-only era un bypass
        // confirmado. Solo un approval humano registrado (resume) la deja pasar.
        // Excepcion: las tools proposal-gated nunca auto-aplican efectos — su
        // executor solo escribe un artefacto de propuesta en el blackboard y el
        // efecto real lo aplica un humano via la ruta admin. Pausar antes de
        // ejecutarlas dejaria el run sin artefacto que revisar; el gate POST-
        // ejecucion (approval 'always') pausa con la propuesta lista.
        if (!verdict.allowed && verdict.action === 'confirm') {
          if (isProposalGatedTool(toolName)) {
            logger.warn(
              `[agentic] tool_call_gate:${verdict.code} run=${run.id} node=${node.id} tool=${toolName} — proposal-gated, deferring to post-execution approval gate`
            );
          } else {
            logger.warn(
              `[agentic] tool_call_gate:${verdict.code} run=${run.id} node=${node.id} tool=${toolName} — pausing pre-execution`
          );
          updateAgentRunStatus(run.id, 'awaiting_human');
          appendWorkflowEvent(
            run.id,
            run.tenant_id,
            'agentic.abstain',
            {
              run_id: run.id,
              node_id: node.id,
              escalate_to: 'HUMAN',
              reason: 'approval_required',
              tool_name: toolName,
              safety: verdict.code,
              pre_exec: true,
            },
            `${run.id}:abstain:approval:${node.id}`
          );
          notifyAgenticRunEvent(runRow, 'awaiting_human', `aprobacion requerida en nodo ${node.title ?? node.id} antes de ejecutar (safety: ${verdict.code})`);
          return 'paused';
          }
        }
        // Judge gate (opt-in via env, OFF por default): segunda opinion PRE-ejecucion
        // que solo puede SUBIR la exigencia. Fail-closed (red-team B7): score null
        // (judge caido o respuesta inparseable) pausa para revision humana en vez
        // de dejar pasar la call.
        if (hitlEnabled && getJudgeConfig() && !hasHumanApproval(listWorkflowEvents(run.id), node.id)) {
          const cfg = getJudgeConfig()!;
          let toolCtx: string;
          try {
            toolCtx = JSON.stringify({ node_id: node.id, arguments: node.config.arguments ?? {}, taint_origins: taintOrigins ?? [] });
          } catch {
            toolCtx = node.id;
          }
          const score = await judgeRiskScore(
            { action: 'tool_call', tool: toolName, context: toolCtx },
            ctx.toolSafety?.judgeFetch ?? fetch
          );
          if (score === null || score > cfg.threshold) {
            const safety = score === null ? 'judge_unavailable' : 'judge_high_risk';
            logger.error(`[agentic] judge_gate ${safety}: run=${run.id} node=${node.id} tool=${toolName} score=${score ?? 'unavailable'} threshold=${cfg.threshold}`);
            updateAgentRunStatus(run.id, 'awaiting_human');
            appendWorkflowEvent(
              run.id,
              run.tenant_id,
              'agentic.abstain',
              {
                run_id: run.id,
                node_id: node.id,
                escalate_to: 'HUMAN',
                reason: 'approval_required',
                tool_name: toolName,
                safety,
                pre_exec: true,
              },
              `${run.id}:abstain:judge:${node.id}`
            );
            notifyAgenticRunEvent(runRow, 'awaiting_human', `revision humana requerida en nodo ${node.title ?? node.id} (juez: ${score ?? 'no disponible'})`);
            return 'paused';
          }
        }
        result = executor
          ? await runExec(executor)
          : { ok: false as const, error: `executor no configurado para nodo tipo ${node.type}` };
      }
    } else {
      result = executor
        ? await runExec(executor)
        : { ok: false as const, error: `executor no configurado para nodo tipo ${node.type}` };
    }

    // Degradacion a Ollama: un reintento local ante falla de provider (opt-in por tenant).
    let usedFallback = false;
    if (!result.ok && fallbackEnabled && executor && executor !== ollamaExecutor) {
      const fallback = await runExec(ollamaExecutor);
      if (fallback.ok) {
        result = fallback;
        usedFallback = true;
        // NotifierEvent@1.0.0: la degradacion se salvo con fallback local.
        // Fire-and-forget y gateado OFF-by-default (ops-emitter); no ralentiza.
        emitOpsDegraded(opsDomainIdForRun(run), 'fallback:ollama', {
          tenantId: run.tenant_id,
          payload: { run_id: run.id, node_id: node.id, attempt },
        });
      }
    }

    // CW-156: tool output que lleva el honey token = la tool eco contexto con
    // canary hacia afuera. Se taggea guardrail (dispara gates
    // on_guardrail_fail) y se audita; el valor ya quedo en el blackboard.
    if (result.ok && node.type === 'tool') {
      let outText: string | undefined;
      try {
        outText = JSON.stringify(result.value ?? null);
      } catch {
        outText = undefined;
      }
      if (outText && containsHoneyToken(outText)) {
        result = { ...result, guardrail: 'honey_token_exfil' };
        logger.error(
          `[agentic] honey_token_exfil in tool output: run=${run.id} node=${node.id} tool=${String(node.config?.tool ?? '?')}`
        );
      }
      // CW-161: segundo veredicto semantico (PromptGuard local / Llama Guard)
      // sobre el output de la tool. Solo corre con al menos una capa enabled
      // (default: todo off = cero cambio). Un enforce-layer unsafe taggea
      // guardrail -> los gates on_guardrail_fail frenan la corrida.
      if (!result.guardrail && outText && isSemanticGuardEnabled()) {
        const sem = await scanSemantic(outText);
        if (sem.block) {
          result = { ...result, guardrail: 'semantic_injection' };
          logger.error(
            `[agentic] semantic_injection in tool output: run=${run.id} node=${node.id} tool=${String(node.config?.tool ?? '?')} verdict=${sem.verdict} layers=${sem.layers.map((l) => `${l.layer}:${l.verdict}`).join(',')}`
          );
        }
      }
    }

    // Cancelacion: el nodo termino pero la corrida fue abortada -> no emitir mas.
    if (signal.aborted) return 'aborted';

    // Contabilidad de la llamada del writer ANTES del critic loop (CW-91 slice 3):
    // el presupuesto que el critic re-chequea por iteracion tiene que ver el
    // consumo real de la escritura inicial.
    if (result.ok && node.type === 'llm' && result.usage) {
      const usage = result.usage;
      recordLlmCall({
        runId: run.id,
        tenantId: run.tenant_id,
        agentRole: (node.config?.agent_role as AgentRoleName) ?? 'executor',
        provider: usage.provider ?? String(node.config?.provider ?? 'unknown'),
        model: usage.model ?? String(node.config?.model ?? 'unknown'),
        tokensIn: usage.tokens_in ?? 0,
        tokensOut: usage.tokens_out ?? 0,
        latencyMs: usage.latency_ms ?? 0,
        costUsd: usage.cost_usd ?? 0,
        idempotencyKey: `${run.id}:${node.id}:${attempt}:llm`,
      });
      const tokens = (usage.tokens_in ?? 0) + (usage.tokens_out ?? 0);
      if (tenantConfigured && (tokens > 0 || (usage.cost_usd ?? 0) > 0)) {
        const consumed = consumeTenantBudget(
          run.tenant_id,
          { tokens, usd: usage.cost_usd ?? 0 },
          currentBudgetPeriod()
        );
        if (!consumed.allowed) {
          // Llamada ya hecha: se pausa y escala; se reintenta al reanudar.
          updateAgentRunStatus(run.id, 'paused');
          appendWorkflowEvent(
            run.id,
            run.tenant_id,
            'agentic.abstain',
            {
              run_id: run.id,
              node_id: node.id,
              confidence: 0,
              threshold: 1,
              escalate_to: 'HUMAN',
              reason: 'budget_exhausted',
              detail: 'tenant_budget',
            },
            `${run.id}:abstain:budget`
          );
          notifyAgenticRunEvent(runRow, 'budget_exhausted', 'tenant_budget');
          return 'paused';
        }
      }
    }

    // Critic acotado (CW-91, slice 3): evaluator-optimizer con checklist antes
    // de dar el paso por bueno. Solo con flag activo, nodo critic y executor
    // del critic inyectado.
    if (result.ok && hitlEnabled && node.critic && ctx.criticExecutor && executor) {
      const critic = await runCriticLoop(run, node, ctx, executor, execCtx, runExec, result);
      if (critic.kind === 'paused') return 'paused';
      if (critic.kind === 'escalated') {
        if (signal.aborted) return 'aborted';
        updateAgentRunStatus(run.id, 'awaiting_human');
        appendWorkflowEvent(
          run.id,
          run.tenant_id,
          'agentic.abstain',
          {
            run_id: run.id,
            node_id: node.id,
            confidence: 0,
            threshold: 1,
            escalate_to: 'HUMAN',
            reason: 'critic_exhausted',
            detail: critic.detail,
          },
          `${run.id}:abstain:critic:${node.id}`
        );
        notifyAgenticRunEvent(runRow, 'awaiting_human', critic.detail);
        return 'paused';
      }
      result = critic.result;
    }

    if (result.ok) {
      if (node.type === 'tool') incrementRunCounter(run.id, 'tool_calls');

      // El artefacto del nodo queda en el blackboard (lo referencia result_ref
      // y es lo que un humano revisa/edita en los gates HITL, CW-91).
      setBlackboardEntry(run.id, run.tenant_id, node.id, result.value ?? null);

      // Gate HITL (CW-91, slice 1): resultado ok pero pendiente de aprobacion
      // humana -> se persiste el artefacto, se escala y NO se emite
      // node_completed (asi el replay no marca el nodo como hecho).
      const eventsNow = listWorkflowEvents(run.id);
      if (gateRequiresApproval(node, result, hitlEnabled) && !hasHumanApproval(eventsNow, node.id)) {
        updateAgentRunStatus(run.id, 'awaiting_human');
        appendWorkflowEvent(
          run.id,
          run.tenant_id,
          'agentic.abstain',
          {
            run_id: run.id,
            node_id: node.id,
            confidence: 0,
            threshold: 1,
            escalate_to: 'HUMAN',
            reason: 'approval_required',
            approval: node.approval ?? 'never',
            ...(result.guardrail ? { guardrail: result.guardrail } : {}),
          },
          `${run.id}:abstain:approval:${node.id}`
        );
        notifyAgenticRunEvent(
          runRow,
          'awaiting_human',
          `aprobacion requerida en nodo ${node.title ?? node.id}${result.guardrail ? ` (guardrail: ${result.guardrail})` : ''}`
        );
        return 'paused';
      }

      const payload: Record<string, unknown> = {
        run_id: run.id,
        node_id: node.id,
        attempt,
        result_ref: `blackboard://${run.id}/${node.id}`,
      };
      if (hasHumanApproval(eventsNow, node.id)) payload.approved_by = 'human';
      if (node.type === 'branch') payload.branch = String((result.value as { branch?: unknown })?.branch ?? result.value ?? '');
      if (usedFallback) payload.fallback = 'ollama';
      appendWorkflowEvent(
        run.id,
        run.tenant_id,
        'agentic.node_completed',
        payload,
        `${run.id}:${node.id}:${attempt}:ok`
      );
      return 'ok';
    }

    // Falla: emitir evento y aplicar politica de reintento.
    appendWorkflowEvent(
      run.id,
      run.tenant_id,
      'agentic.node_failed',
      { run_id: run.id, node_id: node.id, attempt, error: result.error ?? 'unknown' },
      `${run.id}:${node.id}:${attempt}:err`
    );

    // NotifierEvent@1.0.0: nodo llm caido -> ops.llm_down (dedupe_key
    // coalesces el burst por sector del lado de SgChat). Fire-and-forget,
    // OFF-by-default, nunca tira ni bloquea la corrida.
    if (node.type === 'llm') {
      emitOpsLlmDown(opsDomainIdForRun(run), result.error ?? 'unknown', {
        tenantId: run.tenant_id,
        payload: { run_id: run.id, node_id: node.id, attempt },
      });
    }

    // Escalacion directa por configuracion del nodo (CW-91, slice 1): tras N
    // fallas acumuladas en la corrida se escala a humano sin replan ni mas
    // reintentos. Solo aplica con el flag agentic_runtime activo.
    if (hitlEnabled && node.escalation_after !== undefined) {
      const errs = replayNodeStates(listWorkflowEvents(run.id)).get(node.id)?.errs ?? 0;
      if (errs >= node.escalation_after) {
        updateAgentRunStatus(run.id, 'awaiting_human');
        appendWorkflowEvent(
          run.id,
          run.tenant_id,
          'agentic.abstain',
          {
            run_id: run.id,
            node_id: node.id,
            confidence: 0,
            threshold: 1,
            escalate_to: 'HUMAN',
            reason: 'node_failed',
            detail: `escalado tras ${errs} falla(s) (escalation_after=${node.escalation_after}): ${result.error ?? 'unknown'}`,
          },
          `${run.id}:abstain:${node.id}`
        );
        notifyAgenticRunEvent(runRow, 'awaiting_human', `escalacion por fallas en nodo ${node.title ?? node.id}`);
        return 'escalated';
      }
    }

    // Decision de reintento sobre el log ya actualizado (cuenta el intento que fallo).
    // CW-156/SOTA fase 4.4: una denegacion determinista (tool_call_refused o
    // tool_intent_denied) no cambia al reintentar, asi que salta el retry y va
    // directo a replan/escalacion.
    const refusedCall =
      (result.error ?? '').startsWith('tool_call_refused:') ||
      (result.error ?? '').startsWith('tool_intent_denied:');
    if (!refusedCall && computeDrive(listWorkflowEvents(run.id), node.id, maxAttempts).retriesLeft) {
      await sleep(backoffMs(attempt, ctx.backoffBaseMs), signal);
      continue;
    }

    // Agotado: replan si quedan intentos a nivel corrida, si no escalacion humana.
    const replansUsed = countEvents(listWorkflowEvents(run.id), 'agentic.replan');
    const replanMax = REPLAN_MAX[runRow.preset] ?? 0;
    if (replansUsed < replanMax) {
      updateAgentRunStatus(run.id, 'paused');
      appendWorkflowEvent(
        run.id,
        run.tenant_id,
        'agentic.replan',
        {
          run_id: run.id,
          node_id: node.id,
          attempt: replansUsed + 1,
          delta: `nodo ${node.id} agoto ${maxAttempts} intentos; se reencola`,
        },
        `${run.id}:replan:${replansUsed + 1}`
      );
      notifyAgenticRunEvent(runRow, 'replan');
      return 'paused';
    }

    updateAgentRunStatus(run.id, 'awaiting_human');
    appendWorkflowEvent(
      run.id,
      run.tenant_id,
      'agentic.abstain',
      {
        run_id: run.id,
        node_id: node.id,
        confidence: 0,
        threshold: 1,
        escalate_to: 'HUMAN',
        reason: 'node_failed',
        detail: result.error ?? 'unknown',
      },
      `${run.id}:abstain:${node.id}`
    );
    notifyAgenticRunEvent(runRow, 'awaiting_human', result.error ?? 'unknown');
    return 'escalated';
  }
}

// ============================================================================
// Loop principal del grafo
// ============================================================================

/**
 * @summary Evalua skips por condicion de rama (hijos de nodos branch).
 * @description Emite agentic.node_skipped para nodos pending cuyo `when` no
 * coincide con ninguna rama completada de sus dependencias branch.
 */
function evaluateBranchSkips(run: AgentRun, graph: V2Graph, replay: Map<string, NodeReplay>): void {
  for (const node of graph.nodes) {
    const st = replay.get(node.id);
    if (isDone(st) || !node.when) continue;
    const branchDeps = (node.depends_on ?? []).filter((depId) => {
      const dep = graph.nodes.find((n) => n.id === depId);
      return dep?.type === 'branch' && isDone(replay.get(depId));
    });
    if (branchDeps.length === 0) continue;
    const allDepsDone = (node.depends_on ?? []).every((depId) => isDone(replay.get(depId)));
    if (!allDepsDone) continue;
    const matches = branchDeps.some((depId) => replay.get(depId)?.branchValue === node.when);
    if (!matches) {
      appendWorkflowEvent(
        run.id,
        run.tenant_id,
        'agentic.node_skipped',
        { run_id: run.id, node_id: node.id, reason: 'branch_condition', when: node.when },
        `${run.id}:${node.id}:skipped`
      );
      const cur = replay.get(node.id) ?? emptyReplay();
      cur.skipped = true;
      replay.set(node.id, cur);
    }
  }
}

/**
 * @summary Ejecuta el grafo de una corrida hasta completarla o pausarla/escalarla.
 */
async function executeRun(run: AgentRun, graph: V2Graph, ctx: V2RuntimeCtx, opts: V2RunOptions): Promise<void> {
  const signal = abortRegistry.get(run.id)!.signal;

  // Plan inicial (una sola vez, idempotente por clave).
  const planEvents = listWorkflowEvents(run.id);
  if (countEvents(planEvents, 'agentic.plan') === 0) {
    appendWorkflowEvent(
      run.id,
      run.tenant_id,
      'agentic.plan',
      {
        plan_id: crypto.randomUUID(),
        steps: graph.nodes.map((n) => ({
          step_id: n.id,
          title: n.title ?? n.id,
          depends_on: n.depends_on ?? [],
          ...(n.tool_hint ? { tool_hint: n.tool_hint } : {}),
        })),
        difficulty_tier: opts.difficultyTier ?? 'NORMAL',
      },
      `${run.id}:plan`
    );
  }

  let replay = replayNodeStates(listWorkflowEvents(run.id));

  while (true) {
    if (signal.aborted) return; // cancelAgentRun ya puso status aborted.

    evaluateBranchSkips(run, graph, replay);

    const pending = graph.nodes.filter((n) => !isDone(replay.get(n.id)));
    if (pending.length === 0) {
      updateAgentRunStatus(run.id, 'completed');
      return;
    }

    const ready = pending.filter((n) => (n.depends_on ?? []).every((depId) => isDone(replay.get(depId))));
    if (ready.length === 0) {
      // Nodos pending con dependencias que nunca van a completar (fallaron).
      updateAgentRunStatus(run.id, 'awaiting_human');
      notifyAgenticRunEvent(run, 'awaiting_human', 'pasos bloqueados por dependencias fallidas');
      for (const node of pending) {
        appendWorkflowEvent(
          run.id,
          run.tenant_id,
          'agentic.abstain',
          {
            run_id: run.id,
            node_id: node.id,
            confidence: 0,
            threshold: 1,
            escalate_to: 'HUMAN',
            reason: 'blocked_deps',
          },
          `${run.id}:abstain:blocked:${node.id}`
        );
      }
      return;
    }

    updateAgentRunStatus(run.id, 'running');

    // Fan-out por chunks segun tope de concurrencia.
    for (let i = 0; i < ready.length; i += ctx.concurrency) {
      if (signal.aborted) return;
      const chunk = ready.slice(i, i + ctx.concurrency);
      const outcomes = await Promise.all(chunk.map((node) => executeNode(run, node, ctx)));
      replay = replayNodeStates(listWorkflowEvents(run.id));
      if (outcomes.some((o) => o !== 'ok')) return; // pausa/escalacion/abort: no lanzar mas.
    }
  }
}

// ============================================================================
// API publica
// ============================================================================

/**
 * @summary Ejecuta una corrida con deadline global (RETEIA_AGENT_RUN_TIMEOUT_MS).
 * @description Al vencer el deadline, aborta la corrida (los nodos en vuelo ven
 * la senal del abortRegistry) y la marca 'limit_exceeded' si no termino por si
 * sola. Sin deadline de corrida, un grafo con nodos lentos/hung podria vivir
 * para siempre dentro del tope por-nodo.
 */
async function executeRunWithDeadline(run: AgentRun, graph: V2Graph, ctx: V2RuntimeCtx, opts: V2RunOptions): Promise<void> {
  const timeoutMs = envRunTimeoutMs();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
  });
  const runPromise = executeRun(run, graph, ctx, opts);
  let result: 'done' | 'timeout';
  try {
    result = await Promise.race([runPromise.then(() => 'done' as const), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (result !== 'timeout') return;
  abortRegistry.get(run.id)?.abort();
  // Evita unhandled rejection si executeRun sigue viva y falla post-timeout.
  runPromise.catch((err) => logger.error(`[orchestrator-v2] corrida ${run.id}: error post-timeout:`, err?.message ?? err));
  const status = getAgentRun(run.id)?.status;
  if (status !== 'completed' && status !== 'aborted' && status !== 'limit_exceeded') {
    markRunLimitExceeded(run, `timeout_ms ${timeoutMs}`, `${run.id}:limit:timeout`);
  }
}

/**
 * @summary Intencion efectiva de la corrida para la guarda por intencion
 * (SOTA fase 4.4).
 * @description Gana la persistida en agent_runs: asi el resume no la re-deriva
 * de opts.intent (que ningun caller productivo pasa) y no voltea la allowlist
 * a mitad de corrida. Solo si la corrida no tiene intencion persistida (fila
 * vieja previa a la columna, o alta sin declarar) se resuelve desde opts.intent
 * con default 'generar' (resolveRunIntent).
 */
function effectiveRunIntent(run: AgentRun, opts: V2RunOptions): string {
  return run.intent && run.intent.trim().length > 0 ? run.intent.trim() : resolveRunIntent(opts.intent);
}

/**
 * @summary Resuelve el grafo: inline > definitionName.
 */
function resolveGraph(run: AgentRun, opts: V2RunOptions): V2Graph {
  if (opts.graph) return opts.graph;
  if (opts.definitionName) {
    const def = getWorkflowDefinitionByName(opts.definitionName, run.tenant_id);
    if (!def) throw new Error(`Definicion de workflow no encontrada: ${opts.definitionName}`);
    return JSON.parse(def.graph_json) as V2Graph;
  }
  throw new Error('Se requiere graph inline o definitionName para ejecutar la corrida.');
}

/**
 * @summary Arranca (o reanuda, si opts.runId esta definido) una corrida v2.
 * @param opts - Opciones de corrida (tenant, grafo, executors inyectables, etc).
 * @returns Identificador y status final de la corrida.
 */
export async function startAgentRunV2(opts: V2RunOptions): Promise<V2RunOutcome> {
  const run = opts.runId
    ? getAgentRun(opts.runId)
    : createAgentRun(opts.tenantId, {
        goalId: opts.goalId ?? null,
        preset: opts.preset ?? 'equilibrado',
        idempotencyKey: opts.idempotencyKey,
        // SOTA fase 4.4: la intencion se persiste con la corrida para que el
        // resume no la re-derive de opts.intent (que ningun caller productivo
        // pasa) y voltee la allowlist a mitad de corrida.
        intent: opts.intent ?? null,
      });
  if (!run) throw new Error(`Corrida no encontrada: ${opts.runId}`);
  // CW-131.3 + CW-133: defense-in-depth. Las rutas ya validan pertenencia de tenant,
  // pero un caller interno (u otro tenant en un host compartido) no deberia
  // poder re-disparar una corrida ajena — ni por runId conocido ni por
  // idempotency_key ajena (createAgentRun devuelve la fila existente en ese caso).
  if (run.tenant_id !== opts.tenantId) {
    throw new Error(`Cross-tenant access denied: corrida ${run.id} pertenece al tenant '${run.tenant_id}', no a '${opts.tenantId}'.`);
  }

  const ctx: V2RuntimeCtx = {
    executors: opts.executors ?? {},
    ollamaExecutor: opts.ollamaExecutor,
    criticExecutor: opts.criticExecutor,
    concurrency: opts.concurrency ?? DEFAULT_CONCURRENCY,
    defaultTimeoutMs: opts.defaultTimeoutMs,
    backoffBaseMs: opts.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS,
    toolSafety: opts.toolSafety,
    intent: effectiveRunIntent(run, opts),
  };

  abortRegistry.set(run.id, new AbortController());
  inflightRuns.add(run.id);
  try {
    const graph = resolveGraph(run, opts);
    const depth = computeGraphDepth(graph);
    if (depth > envMaxDepth()) {
      // Grafo demasiado profundo: no arranca (fail closed). Idempotente por
      // clave de dedup; re-disparar no lo ejecuta.
      markRunLimitExceeded(run, `graph_depth ${depth} > max ${envMaxDepth()}`, `${run.id}:limit:depth`);
      return { runId: run.id, status: 'limit_exceeded' };
    }
    await executeRunWithDeadline(run, graph, ctx, opts);
  } finally {
    inflightRuns.delete(run.id);
    abortRegistry.delete(run.id);
  }
  return { runId: run.id, status: getAgentRun(run.id)?.status ?? 'unknown' };
}

/**
 * @summary Reanuda una corrida pausada o interrumpida por crash (re-drive idempotente).
 * @description Reconstruye el estado de los nodos desde workflow_events ordenados por
 * seq: los nodos con evento de completado se saltan; los pendientes se ejecutan.
 * Seguro de llamar sobre una corrida en curso (no-op) o sobre una abortada/completada.
 * Re-chequea presupuesto: si sigue agotado, la corrida queda pausada otra vez
 * (el evento agentic.abstain se deduplica por idempotency_key).
 */
export async function resumeAgentRun(runId: string, opts: V2RunOptions): Promise<V2RunOutcome> {
  const run = getAgentRun(runId);
  if (!run) throw new Error(`Corrida no encontrada: ${runId}`);
  // CW-131.3: idem startAgentRunV2 — reanudar una corrida ajena es un
  // cross-tenant access aunque la corrida este completada o en curso.
  if (run.tenant_id !== opts.tenantId) {
    throw new Error(`Cross-tenant access denied: corrida ${run.id} pertenece al tenant '${run.tenant_id}', no a '${opts.tenantId}'.`);
  }
  if (run.status === 'aborted' || run.status === 'completed') return { runId, status: run.status };
  if (inflightRuns.has(runId)) return { runId, status: run.status };

  const ctx: V2RuntimeCtx = {
    executors: opts.executors ?? {},
    ollamaExecutor: opts.ollamaExecutor,
    criticExecutor: opts.criticExecutor,
    concurrency: opts.concurrency ?? DEFAULT_CONCURRENCY,
    defaultTimeoutMs: opts.defaultTimeoutMs,
    backoffBaseMs: opts.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS,
    toolSafety: opts.toolSafety,
    intent: effectiveRunIntent(run, opts),
  };

  abortRegistry.set(runId, new AbortController());
  inflightRuns.add(runId);
  try {
    const graph = resolveGraph(run, opts);
    const depth = computeGraphDepth(graph);
    if (depth > envMaxDepth()) {
      markRunLimitExceeded(run, `graph_depth ${depth} > max ${envMaxDepth()}`, `${runId}:limit:depth`);
      return { runId, status: 'limit_exceeded' };
    }
    await executeRunWithDeadline(run, graph, ctx, opts);
  } finally {
    inflightRuns.delete(runId);
    abortRegistry.delete(runId);
  }
  return { runId, status: getAgentRun(runId)?.status ?? 'unknown' };
}

/**
 * @summary Cancela una corrida: status aborted y senal de abort a nodos en vuelo.
 * @description Los nodos en vuelo dejan de emitir eventos; los pendientes no arrancan.
 */
export function cancelAgentRun(runId: string): void {
  updateAgentRunStatus(runId, 'aborted');
  abortRegistry.get(runId)?.abort();
}

// ============================================================================
// Resolucion de gates HITL (CW-91, slice 1)
// ============================================================================

/**
 * @summary Decision humana sobre un gate de aprobacion pendiente.
 */
export interface V2ApprovalDecision {
  /** true = aprobar y dejar avanzar; false = rechazar (escala a humano). */
  approve: boolean;
  /** Motivo de la decision (se persiste en el log y en la memoria episodica). */
  reason?: string;
}

/**
 * @summary Assert cross-tenant de defense-in-depth (CW-131.3).
 * @description Las rutas HTTP ya validan la pertenencia del run al tenant
 * (fail-closed, 404), pero las funciones run-scoped son publicas para
 * callers internos (goal-runner, gauntlet, scripts): si un caller declara
 * de que tenant es, la corrida tiene que coincidir. Sin tenantId no se
 * exige nada (back-compat con callers viejos).
 */
function assertRunTenantAccess(run: { id: string; tenant_id: string }, tenantId?: string): void {
  if (tenantId && run.tenant_id !== tenantId) {
    throw new Error(`Cross-tenant access denied: corrida ${run.id} pertenece al tenant '${run.tenant_id}', no a '${tenantId}'.`);
  }
}

/**
 * @summary Resuelve el gate de aprobacion de un nodo pausado en awaiting_human.
 * @description Aprobar emite `agentic.node_completed` con `approved_by: 'human'`
 * (mismo attempt del gate): el nodo queda hecho para el replay y `resumeAgentRun`
 * avanza a los dependientes con el artefacto ya aprobado. Rechazar emite
 * `agentic.abstain` con `reason: 'approval_rejected'` y la corrida queda
 * escalada a humano (no re-dispara el gate al reanudar: el nodo sigue sin
 * completado y el abstain de aprobacion se deduplica por idempotency_key).
 * No hay efecto si no hay gate pendiente para el nodo.
 * @param runId - Corrida pausada en awaiting_human.
 * @param nodeId - Nodo cuyo gate se resuelve.
 * @param decision - Aprobar o rechazar, con motivo opcional.
 * @param opts - tenantId opcional: si se pasa y no coincide con el de la
 *   corrida, lanza cross-tenant access denied (CW-131.3).
 * @returns Status actual de la corrida.
 */
export function resolveNodeApproval(runId: string, nodeId: string, decision: V2ApprovalDecision, opts?: { tenantId?: string }): string {
  const run = getAgentRun(runId);
  if (!run) throw new Error(`Corrida no encontrada: ${runId}`);
  assertRunTenantAccess(run, opts?.tenantId);

  const events = listWorkflowEvents(runId);
  const gate = [...events]
    .reverse()
    .find((e) => e.type === 'agentic.abstain' && JSON.parse(e.payload_json || '{}').reason === 'approval_required' && JSON.parse(e.payload_json || '{}').node_id === nodeId);
  if (!gate) return run.status;
  logger.info(`[orchestrator-v2] gate HITL resuelto: run=${runId} node=${nodeId} decision=${decision.approve ? 'approved' : 'rejected'}`);
  const gatePayload = JSON.parse(gate.payload_json || '{}') as { attempt?: number; pre_exec?: boolean };
  const attempt = Number(gatePayload.attempt ?? 0);

  if (decision.approve) {
    recordApprovalMemory({
      tenantId: run.tenant_id,
      runId,
      nodeId,
      decision: 'approved',
      reason: decision.reason,
    });
    if (gatePayload.pre_exec === true) {
      // Gate PRE-ejecucion (red-team B1): la tool todavia no corrio. La
      // aprobacion se registra como `agentic.approval_granted` — el nodo NO
      // queda hecho para el replay: al reanudar, la tool ejecuta exactamente
      // una vez (el tool-safety filter la deja pasar por humanApproved).
      appendWorkflowEvent(
        runId,
        run.tenant_id,
        'agentic.approval_granted',
        {
          run_id: runId,
          node_id: nodeId,
          attempt,
          approved_by: 'human',
          ...(decision.reason ? { approval_reason: decision.reason } : {}),
        },
        `${runId}:${nodeId}:${attempt}:approved:preexec`
      );
    } else {
      appendWorkflowEvent(
        runId,
        run.tenant_id,
        'agentic.node_completed',
        {
          run_id: runId,
          node_id: nodeId,
          attempt,
          result_ref: `blackboard://${runId}/${nodeId}`,
          approved_by: 'human',
          ...(decision.reason ? { approval_reason: decision.reason } : {}),
        },
        `${runId}:${nodeId}:${attempt}:ok:approved`
      );
    }
  } else {
    recordApprovalMemory({
      tenantId: run.tenant_id,
      runId,
      nodeId,
      decision: 'rejected',
      reason: decision.reason,
    });
    updateAgentRunStatus(runId, 'awaiting_human');
    appendWorkflowEvent(
      runId,
      run.tenant_id,
      'agentic.abstain',
      {
        run_id: runId,
        node_id: nodeId,
        confidence: 0,
        threshold: 1,
        escalate_to: 'HUMAN',
        reason: 'approval_rejected',
        detail: decision.reason ?? 'sin motivo',
      },
      `${runId}:${nodeId}:approval_rejected`
    );
    notifyAgenticRunEvent(run, 'awaiting_human', `aprobacion rechazada en nodo ${nodeId}${decision.reason ? `: ${decision.reason}` : ''}`);
  }
  return getAgentRun(runId)?.status ?? 'unknown';
}

/**
 * @summary Edita el artefacto de un nodo y lo marca como completado por humano.
 * @description Caso HITL de "editar y reanudar": un paso fallo o quedo
 * cuestionable, el humano corrige a mano el valor del paso y la corrida sigue
 * desde ahi. Persiste el valor en el blackboard y emite `agentic.node_completed`
 * con `edited_by: 'human'` (mismo attempt del ultimo intento del nodo): el nodo
 * queda hecho para el replay, asi que `resumeAgentRun` no lo re-ejecuta y avanza
 * a los dependientes con el artefacto editado. Si el nodo tenia un gate de
 * aprobacion pendiente, la edicion tambien lo resuelve (el nodo queda completado).
 * Idempotente en el sentido de que editar dos veces pisa el valor y emite un
 * evento por edicion (claves de dedup distintas por timestamp de seq).
 * @param runId - Corrida del nodo.
 * @param nodeId - Nodo cuyo artefacto se edita.
 * @param value - Nuevo valor del artefacto (se serializa a JSON).
 * @param opts - Motivo opcional de la edicion y tenantId opcional: si se
 *   pasa tenantId y no coincide con el de la corrida, lanza cross-tenant
 *   access denied (CW-131.3).
 * @returns Status actual de la corrida.
 */
export function editNodeArtifact(runId: string, nodeId: string, value: unknown, opts: { reason?: string; tenantId?: string } = {}): string {
  const run = getAgentRun(runId);
  if (!run) throw new Error(`Corrida no encontrada: ${runId}`);
  assertRunTenantAccess(run, opts.tenantId);

  const nodeEvents = listWorkflowEvents(runId).filter((e) => {
    const payload = JSON.parse(e.payload_json || '{}') as { node_id?: string };
    return payload.node_id === nodeId;
  });
  if (nodeEvents.length === 0) {
    throw new Error(`El nodo ${nodeId} no tiene eventos en la corrida ${runId}; no hay artefacto que editar.`);
  }
  const attempt = nodeEvents.reduce((max, e) => {
    const payload = JSON.parse(e.payload_json || '{}') as { attempt?: number };
    return Math.max(max, Number(payload.attempt ?? 0));
  }, 0);

  setBlackboardEntry(runId, run.tenant_id, nodeId, value);
  recordApprovalMemory({
    tenantId: run.tenant_id,
    runId,
    nodeId,
    decision: 'edited',
    reason: opts.reason,
  });
  appendWorkflowEvent(
    runId,
    run.tenant_id,
    'agentic.node_completed',
    {
      run_id: runId,
      node_id: nodeId,
      attempt,
      result_ref: `blackboard://${runId}/${nodeId}`,
      edited_by: 'human',
      ...(opts.reason ? { edit_reason: opts.reason } : {}),
    },
    `${runId}:${nodeId}:${attempt}:ok:edited:${crypto.randomUUID()}`
  );
  return getAgentRun(runId)?.status ?? 'unknown';
}
