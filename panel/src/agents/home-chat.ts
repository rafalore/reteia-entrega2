/**
 * home-chat.ts - Runner del chat del home agéntico (CW-138, H2).
 *
 * Una corrida del home es un grafo inline de 3 nodos sobre el runtime v2
 * (orchestrator-v2, sin tocar su contrato):
 *
 *   prepare (llm)  -> planea qué tools invocar (JSON: {tool_calls:[{tool,args}]})
 *   tools   (tool) -> ejecuta solo las tools del catálogo dinámico del tenant
 *                     (home-tools.ts), con tope por corrida, eventos AG-UI
 *                     TOOL_CALL_START/ARGS/END y audit por invocación.
 *                     approval 'always': con agentic_runtime ON frena nativo
 *                     en el gate HITL; con solo home_agentico ON el runner
 *                     pausa la corrida al final si quedó una propuesta write.
 *   reply   (llm)  -> responde al usuario con los resultados de las tools.
 *
 * Presupuesto/anti-DoW (configurable por UI vía app_settings, sin UI nueva en
 * este paquete): tope de tools por corrida y de corridas por hora (ventana
 * móvil, patrón CW-131). Rate limit evaluado ANTES de crear la corrida.
 *
 * Audit: cada invocación de tool se loguea en agent_audit_log (única vía de
 * escritura, odoo-tools.ts) con scope 'home'; la corrida completa también
 * (quién habló, resultado).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  appendWorkflowEvent,
  createAgentRun,
  defaultRunBudget,
  getAgentRun,
  getAppSetting,
  getBlackboardEntry,
  updateAgentRunStatus,
  type AgentRunBudget,
} from '../db';
import { generateContent } from '../llm';
import { recordAgentAudit } from './odoo-tools';
import { recentRunsCount, RUN_RATE_WINDOW_MS } from './run-rate-limit';
import {
  startAgentRunV2,
  type V2ExecutorContext,
  type V2Graph,
  type V2NodeExecutor,
  type V2NodeResult,
  type V2NodeType,
} from './orchestrator-v2';
import {
  homeToolCatalog,
  runHomeTool,
  HOME_PROPOSAL_KIND,
  type HomeProposal,
} from './home-tools';

// ---------------------------------------------------------------------------
// Límites configurables (app_settings; valores inválidos caen al default)
// ---------------------------------------------------------------------------

export const HOME_MAX_TOOLS_SETTING = 'home_agentic_max_tools_per_run';
export const HOME_MAX_RUNS_SETTING = 'home_agentic_max_runs_per_hour';
export const DEFAULT_HOME_MAX_TOOLS_PER_RUN = 8;
export const DEFAULT_HOME_MAX_RUNS_PER_HOUR = 20;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.floor(n);
}

/**
 * @summary Tope de invocaciones de tools por corrida (default 8).
 */
export function maxToolsPerRun(): number {
  try {
    return parsePositiveInt(getAppSetting(HOME_MAX_TOOLS_SETTING), DEFAULT_HOME_MAX_TOOLS_PER_RUN);
  } catch {
    return DEFAULT_HOME_MAX_TOOLS_PER_RUN;
  }
}

/**
 * @summary Tope de corridas del home por hora y tenant (default 20).
 */
export function maxRunsPerHour(): number {
  try {
    return parsePositiveInt(getAppSetting(HOME_MAX_RUNS_SETTING), DEFAULT_HOME_MAX_RUNS_PER_HOUR);
  } catch {
    return DEFAULT_HOME_MAX_RUNS_PER_HOUR;
  }
}

/**
 * @summary Error de rate limit (la ruta responde 429).
 */
export class HomeRateLimitError extends Error {
  readonly limit: number;
  readonly count: number;
  constructor(limit: number, count: number) {
    super(`Límite de corridas del home alcanzado (${count}/${limit} en la última hora). Probá de nuevo más tarde.`);
    this.name = 'HomeRateLimitError';
    this.limit = limit;
    this.count = count;
  }
}

/**
 * @summary Evalúa la ventana móvil de 1 h sobre agent_runs del tenant.
 * @throws HomeRateLimitError cuando la ventana está llena.
 */
export function assertHomeRunAllowed(tenantId: string, now: Date = new Date()): { limit: number; count: number } {
  const limit = maxRunsPerHour();
  const since = new Date(now.getTime() - RUN_RATE_WINDOW_MS).toISOString();
  const count = recentRunsCount(tenantId, since);
  if (count >= limit) throw new HomeRateLimitError(limit, count);
  return { limit, count };
}

// ---------------------------------------------------------------------------
// System prompt (sin sesgo de marca; catálogo dinámico; contrato JSON)
// ---------------------------------------------------------------------------

/**
 * @summary System prompt del home: identidad genérica, catálogo dinámico del
 * tenant y contrato de salida del nodo prepare (JSON con tool_calls).
 * @description La temperatura/config efectiva NO se fija acá: la resuelve el
 * router según el proveedor/modelo configurado (config en UI llega al LLM);
 * el bloque de contexto temporal lo agrega generateContent en cada llamada.
 */
export function buildHomeSystemPrompt(tenantId?: string): string {
  const scope = tenantId && tenantId !== 'default' ? tenantId : undefined;
  const catalog = homeToolCatalog(scope);
  const lines = catalog.map((t) => {
    const mark = t.write ? ' [WRITE: solo propone, una persona aprueba en la bandeja]' : '';
    return `- ${t.name}: ${t.description}${mark}`;
  });
  return [
    'Sos el asistente del home de un panel de gestión de redes sociales y comunicación de una empresa.',
    'Respondés en el idioma del usuario, con respuestas breves y accionables.',
    '',
    'Reglas:',
    '- Solo podés usar las tools listadas abajo: son todo lo que existe para vos.',
    '- NUNCA publiques ni apliques cambios directos: la tool crear_borrador solo crea una PROPUESTA que una persona aprueba o rechaza en la bandeja de aprobaciones.',
    '- No inventes métricas ni datos: si necesitás un dato, invocá la tool correspondiente.',
    '- No pidas ni menciones credenciales, tokens ni contraseñas.',
    '- La temperatura y la configuración efectiva del modelo las resuelve el sistema de routing según el proveedor configurado; vos no la controlás.',
    '',
    'Tools disponibles para este workspace:',
    ...lines,
    '',
    'Formato de salida (obligatorio para el paso de planificación): un JSON único',
    '{"tool_calls":[{"tool":"<nombre>","args":{...}}]}',
    'con solo las tools necesarias (o {"tool_calls":[]} si alcanza con responder).',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Grafo inline
// ---------------------------------------------------------------------------

export const HOME_TOOLS_NODE_ID = 'tools';

/**
 * @summary Grafo de una corrida del home: prepare -> tools -> reply.
 */
export function buildHomeGraph(message: string): V2Graph {
  return {
    nodes: [
      {
        id: 'prepare',
        type: 'llm',
        title: 'Planificar',
        config: { message },
      },
      {
        id: HOME_TOOLS_NODE_ID,
        type: 'tool',
        title: 'Invocar tools',
        depends_on: ['prepare'],
        // Gate HITL: con agentic_runtime ON el orchestrator frena acá nativo.
        // Con solo home_agentico ON frena el runner al final de la corrida
        // (pauseIfProposalPending): el write nunca aplica sin aprobación humana.
        approval: 'always',
      },
      {
        id: 'reply',
        type: 'llm',
        title: 'Responder',
        depends_on: [HOME_TOOLS_NODE_ID],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Executors (producción; inyectables en tests vía HomeChatDeps)
// ---------------------------------------------------------------------------

interface PreparePlan {
  tool_calls: Array<{ tool: string; args?: unknown }>;
}

/**
 * @summary Extrae el plan JSON del texto del LLM (tolerante: busca el primer
 * objeto JSON con tool_calls; si no hay, plan vacío).
 */
export function parsePreparePlan(text: string): PreparePlan {
  const fallback: PreparePlan = { tool_calls: [] };
  const trimmed = (text || '').trim();
  if (!trimmed) return fallback;
  try {
    const parsed = JSON.parse(trimmed) as Partial<PreparePlan>;
    if (Array.isArray(parsed.tool_calls)) {
      return {
        tool_calls: parsed.tool_calls
          .filter((c) => c && typeof c.tool === 'string')
          .map((c) => ({ tool: c.tool, args: c.args ?? {} })),
      };
    }
    return fallback;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(trimmed.slice(start, end + 1)) as Partial<PreparePlan>;
        if (Array.isArray(parsed.tool_calls)) {
          return {
            tool_calls: parsed.tool_calls
              .filter((c) => c && typeof c.tool === 'string')
              .map((c) => ({ tool: c.tool, args: c.args ?? {} })),
          };
        }
      } catch {
        /* no JSON usable: plan vacío */
      }
    }
    return fallback;
  }
}

/**
 * @summary Executor LLM del paso prepare: pide el plan de tools en JSON.
 */
export function createPrepareExecutor(tenantId: string): V2NodeExecutor {
  return async (ctx: V2ExecutorContext): Promise<V2NodeResult> => {
    const message = String(ctx.config.message ?? '');
    const result = await generateContent({
      prompt: [
        `Mensaje del usuario: "${message}"`,
        '',
        'Planificá los pasos: respondé SOLO con el JSON del contrato (tool_calls).',
        'Si el pedido implica crear contenido, incluí crear_borrador con title y content.',
      ].join('\n'),
      system: buildHomeSystemPrompt(tenantId),
    });
    if (!result.success) {
      return { ok: false, error: result.error || 'No se pudo planificar la respuesta.' };
    }
    return {
      ok: true,
      value: { plan: parsePreparePlan(result.text), raw: result.text },
      usage: { provider: result.provider, model: result.model, tokens_in: 0, tokens_out: 0 },
    };
  };
}

/**
 * @summary Executor del paso tools: ejecuta solo tools del catálogo del
 * tenant, con tope por corrida, eventos AG-UI y audit por invocación.
 */
export function createHomeToolExecutor(tenantId: string, maxTools: number): V2NodeExecutor {
  return async (ctx: V2ExecutorContext): Promise<V2NodeResult> => {
    const entry = getBlackboardEntry(ctx.runId, 'prepare', ctx.tenantId);
    let plan: PreparePlan = { tool_calls: [] };
    if (entry) {
      try {
        const artifact = JSON.parse(entry.value_json) as { plan?: PreparePlan };
        if (artifact.plan && Array.isArray(artifact.plan.tool_calls)) plan = artifact.plan;
      } catch {
        /* artefacto ilegible: sin tools */
      }
    }

    const catalog = homeToolCatalog(ctx.tenantId === 'default' ? undefined : ctx.tenantId);
    const allowed = new Set<string>(catalog.map((t) => t.name));
    const results: Array<Record<string, unknown>> = [];
    let capped = false;
    const calls = plan.tool_calls.slice(0, maxTools);
    if (plan.tool_calls.length > maxTools) capped = true;

    for (let i = 0; i < calls.length; i++) {
      const call = calls[i];
      const callId = `${ctx.runId}:${ctx.nodeId}:${i}`;
      if (!allowed.has(call.tool)) {
        const msg = `Tool no disponible para este tenant: "${call.tool}".`;
        appendWorkflowEvent(ctx.runId, ctx.tenantId, 'TOOL_CALL_START', { toolCallId: callId, toolCallName: call.tool }, `${callId}:start`);
        appendWorkflowEvent(ctx.runId, ctx.tenantId, 'TOOL_CALL_END', { toolCallId: callId, toolCallName: call.tool, error: msg }, `${callId}:end`);
        recordAgentAudit({
          tenantId: ctx.tenantId,
          runId: ctx.runId,
          tool: call.tool,
          scope: 'home',
          kind: 'read',
          args: call.args ?? {},
          result: 'error',
          actor: 'agent',
        });
        results.push({ tool: call.tool, ok: false, error: msg });
        continue;
      }
      appendWorkflowEvent(ctx.runId, ctx.tenantId, 'TOOL_CALL_START', { toolCallId: callId, toolCallName: call.tool }, `${callId}:start`);
      appendWorkflowEvent(ctx.runId, ctx.tenantId, 'TOOL_CALL_ARGS', { toolCallId: callId, args: call.args ?? {} }, `${callId}:args`);
      const out = runHomeTool(call.tool as never, call.args ?? {}, { tenantId: ctx.tenantId });
      const isWrite = call.tool === 'crear_borrador';
      recordAgentAudit({
        tenantId: ctx.tenantId,
        runId: ctx.runId,
        tool: call.tool,
        scope: 'home',
        kind: isWrite ? 'write' : 'read',
        args: call.args ?? {},
        resultValue: out.ok ? out.value : { error: out.error },
        result: !out.ok ? 'error' : isWrite ? 'pending_approval' : 'success',
        actor: 'agent',
      });
      appendWorkflowEvent(
        ctx.runId,
        ctx.tenantId,
        'TOOL_CALL_END',
        { toolCallId: callId, toolCallName: call.tool, ...(out.ok ? { result: out.value } : { error: out.error }) },
        `${callId}:end`
      );
      results.push({ tool: call.tool, ...out });
    }

    return { ok: true, value: { tool_results: results, capped } };
  };
}

/**
 * @summary Executor LLM del paso reply: resume los resultados para el usuario.
 */
export function createReplyExecutor(tenantId: string): V2NodeExecutor {
  return async (ctx: V2ExecutorContext): Promise<V2NodeResult> => {
    const message = String(ctx.config.message ?? '');
    const entry = getBlackboardEntry(ctx.runId, HOME_TOOLS_NODE_ID, ctx.tenantId);
    let toolsSummary = 'sin invocaciones';
    if (entry) {
      try {
        const artifact = JSON.parse(entry.value_json) as { tool_results?: unknown };
        toolsSummary = JSON.stringify(artifact.tool_results ?? null);
      } catch {
        toolsSummary = entry.value_json;
      }
    }
    const result = await generateContent({
      prompt: [
        `Mensaje del usuario: "${message}"`,
        `Resultados de las tools: ${toolsSummary}`,
        '',
        'Respondé al usuario en lenguaje simple: qué encontraste y qué propusiste.',
        'Si hay una propuesta pendiente, avisá que una persona debe aprobarla en la bandeja.',
      ].join('\n'),
      system: buildHomeSystemPrompt(tenantId),
    });
    if (!result.success) {
      return { ok: false, error: result.error || 'No se pudo generar la respuesta.' };
    }
    return {
      ok: true,
      value: { text: result.text },
      usage: { provider: result.provider, model: result.model, tokens_in: 0, tokens_out: 0 },
    };
  };
}

/**
 * @summary Si el artefacto del nodo tools trae una propuesta write sin aplicar,
 * pausa la corrida en awaiting_human y emite el abstain approval_required
 * (mismo shape que el gate nativo del orchestrator): la bandeja
 * /admin/agentic/approvals la lista y applyHomeProposal aplica el efecto.
 */
export function pauseIfProposalPending(runId: string, tenantId: string): boolean {
  const run = getAgentRun(runId);
  if (!run || run.status !== 'completed') return false;
  const entry = getBlackboardEntry(runId, HOME_TOOLS_NODE_ID, tenantId);
  if (!entry) return false;
  try {
    const artifact = JSON.parse(entry.value_json) as { tool_results?: Array<{ value?: { proposal?: Partial<HomeProposal> } }> };
    const hasProposal = (artifact.tool_results ?? []).some(
      (r) => r?.value?.proposal?.__kind === HOME_PROPOSAL_KIND && r.value.proposal.applied === false
    );
    if (!hasProposal) return false;
  } catch {
    return false;
  }
  updateAgentRunStatus(runId, 'awaiting_human');
  appendWorkflowEvent(
    runId,
    tenantId,
    'agentic.abstain',
    {
      run_id: runId,
      node_id: HOME_TOOLS_NODE_ID,
      confidence: 0,
      threshold: 1,
      escalate_to: 'HUMAN',
      reason: 'approval_required',
      approval: 'always',
      guardrail: 'home_write_requires_human_approval',
    },
    `${runId}:abstain:approval:${HOME_TOOLS_NODE_ID}`
  );
  return true;
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

export interface HomeChatDeps {
  /** Override de executors (tests); los defaults son los de producción. */
  executors?: Partial<Record<V2NodeType, V2NodeExecutor>>;
}

export interface HomeChatResult {
  runId: string;
  status: string;
}

/**
 * @summary Corre un mensaje del home: rate limit -> corrida v2 (grafo inline,
 * presupuesto con tope de tools) -> pausa por propuesta write pendiente ->
 * audit de la corrida.
 * @param opts.tenantId - Tenant dueño ('default' = owner).
 * @param opts.message - Mensaje del usuario (ya validado por la ruta).
 * @param opts.userId - Id del usuario humano (audit).
 * @param opts.idempotencyKey - Clave de dedup opcional (por tenant).
 * @throws HomeRateLimitError cuando la ventana de corridas/hora está llena.
 */
export async function runHomeChat(opts: {
  tenantId: string;
  message: string;
  userId: number;
  username?: string;
  idempotencyKey?: string;
  deps?: HomeChatDeps;
}): Promise<HomeChatResult> {
  const tenantId = opts.tenantId || 'default';
  assertHomeRunAllowed(tenantId);

  const maxTools = maxToolsPerRun();
  const budget: AgentRunBudget = defaultRunBudget();
  budget.caps.tool_calls = maxTools;

  // La corrida se crea acá (y no dentro de startAgentRunV2) para fijar el
  // presupuesto con el tope de tools configurable.
  const run = createAgentRun(tenantId, {
    goalId: null,
    preset: 'equilibrado',
    budget,
    idempotencyKey: opts.idempotencyKey,
  });

  const executors: Partial<Record<V2NodeType, V2NodeExecutor>> = opts.deps?.executors ?? {
    llm: undefined as never, // se asigna por nodo abajo
  };
  if (!opts.deps?.executors) {
    executors.llm = async (ctx) => {
      if (ctx.nodeId === 'prepare') return createPrepareExecutor(tenantId)(ctx);
      return createReplyExecutor(tenantId)(ctx);
    };
    executors.tool = createHomeToolExecutor(tenantId, maxTools);
  }

  let outcome: { runId: string; status: string };
  try {
    outcome = await startAgentRunV2({
      tenantId,
      runId: run.id,
      graph: buildHomeGraph(opts.message),
      executors,
    });
  } catch (err) {
    recordAgentAudit({
      tenantId,
      runId: run.id,
      tool: 'home_chat',
      scope: 'home',
      kind: 'write',
      args: { message: opts.message },
      resultValue: { error: (err as Error).message },
      result: 'error',
      actor: 'agent',
      actorId: String(opts.userId),
    });
    throw err;
  }

  pauseIfProposalPending(run.id, tenantId);

  const finalRun = getAgentRun(run.id);
  recordAgentAudit({
    tenantId,
    runId: run.id,
    tool: 'home_chat',
    scope: 'home',
    kind: 'write',
    args: { message: opts.message },
    resultValue: { status: finalRun?.status ?? outcome.status },
    result: finalRun?.status === 'failed' ? 'error' : 'success',
    actor: 'agent',
    actorId: String(opts.userId),
  });

  return { runId: run.id, status: finalRun?.status ?? outcome.status };
}
