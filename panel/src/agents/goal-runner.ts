/**
 * goal-runner.ts - Ejecuta un goal contra el orchestrator v2 (CW-92, slice 4).
 *
 * Punto de integracion entre el goal model (goals.ts) y el runtime declarativo
 * (orchestrator-v2.ts): toma el plan validado del goal, lo mapea a grafo v2,
 * crea la definicion versionada del workflow y dispara la corrida con
 * ejecutores default determinísticos.
 *
 * Reglas duras (BRAINSTORM §9 + decisiones CW-92):
 * - Nunca se ejecuta un plan invalido: se re-valida con goalPlanSchema antes
 *   de crear cualquier corrida (defensa en profundidad: el wizard ya valida).
 * - El publish gate es siempre humano: el executor de publish es un stub
 *   determinístico que NO publica nada real; el nodo queda en
 *   awaiting_human por su approval 'always' (solo con flag agentic_runtime).
 * - Los nodos critic del plan SIEMPRE reciben un critic executor: el default
 *   (CW-94) evalua contra el checklist con el mismo LLM del paso; si el LLM
 *   no devuelve un veredicto parseable, el fail-safe devuelve FAIL y escala
 *   a humano en vez de dejar pasar el artefacto sin evaluar.
 * - Cada ejecucion crea una corrida nueva (createAgentRun sin clave de
 *   idempotencia: re-ejecutar un goal hecho es una corrida nueva, no un
 *   resume del run viejo).
 * - Al completar la corrida (outcome 'completed') se cierra el goal y se
 *   drena la cola FIFO (drainGoalQueue): el goal promovido corre aca mismo,
 *   con los mismos executores de la corrida que libero el cupo. Si la corrida
 *   queda awaiting_human (gate HITL) o pausada (presupuesto), el goal sigue
 *   'active', el drain se detiene y el humano decide (resumeGoal).
 * - Rate-limit por tenant (CW-131.4): tope de corridas creadas por hora
 *   (ventana deslizante sobre agent_runs, default 20, override
 *   AGENTIC_MAX_RUNS_PER_HOUR). Se chequea en el preflight (transiciones
 *   frescas, sin romper la idempotencia del re-disparo) y de nuevo justo
 *   antes de crear la corrida (race). Al llenarse la ventana el disparo
 *   humano recibe error y el goal promovido en un drain vuelve a 'queued'.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { db, createWorkflowDefinition, createAgentRun, getPromptByName, getAgentRun } from '../db';
import {
  startAgentRunV2,
  resumeAgentRun,
  type V2CriticExecutor,
  type V2CriticVerdict,
  type V2ExecutorContext,
  type V2NodeExecutor,
  type V2NodeResult,
  type V2NodeType,
} from './orchestrator-v2';
import {
  getAgentGoal,
  goalPlanSchema,
  planToGraph,
  requestGoalExecution,
  onGoalRunFinished,
  promoteNextQueuedGoal,
  updateAgentGoal,
  makeHandoffExecutor,
  type GoalLlmFn,
} from './goals';
import { isServiceTool, runServiceTool, SERVICE_TOOL_NAMES } from './service-tools';
import { isTenantTool, runTenantTool, TENANT_TOOL_NAMES } from './tenant-tools';
import { isOdooMcpName, runOdooTool, ODOO_TOOL_NAMES } from './odoo-tools';
import { checkRunRateLimit } from './run-rate-limit';
import { isReflexionEnabled, lessonsForTenant, maybeLearnFromCycle } from '../reflexion';
import { startSpan, endSpan, withOtelTenantContext, isOtelEnabled } from '../otel';
import { runWithTenantScope } from '../tenant';

/**
 * @summary Allowlist de tools ejecutables desde un goal (red-team B4).
 * @description Fail-closed: el planner produce nombres libres en config.tool, y
 * sin allowlist CUALQUIER nombre ejecutaba sin chequeo. Solo pasan las familias
 * reales del runtime (servicios, tenants, Odoo) mas 'search' (busqueda interna
 * de contenido). Todo lo demas se rechaza con tool_not_allowlisted.
 */
const GOAL_TOOL_ALLOWLIST: string[] = [...SERVICE_TOOL_NAMES, ...TENANT_TOOL_NAMES, ...ODOO_TOOL_NAMES, 'search'];

/**
 * @summary Resultado de intentar ejecutar un goal.
 * @description 'started' = la corrida arranco (runId presente); 'queued' =
 * entro a la cola FIFO por falta de cupo (no se crea corrida hasta que se
 * promueva); 'error' = no se ejecuto nada (goal inexistente, sin plan o con
 * plan invalido).
 */
export interface ExecuteGoalResult {
  status: 'started' | 'queued' | 'error';
  runId?: string;
  error?: string;
}

export interface ExecuteGoalOptions {
  /** Executors inyectables por tipo (tests); los ausentes usan los default. */
  executors?: Partial<Record<V2NodeType, V2NodeExecutor>>;
  /** LLM inyectable para el executor default de nodos llm (tests). */
  llm?: GoalLlmFn;
  /**
   * Critic inyectable del evaluator-optimizer (tests); ausente usa el default
   * basado en opts.llm (CW-94, fix gap: los nodos critic del plan corrian sin
   * critic y el loop del orchestrator nunca se disparaba).
   */
  critic?: V2CriticExecutor;
  /**
   * Nivel de autonomia del disparo (CW-93): 2 = auto-aprueba acciones
   * internas del plan via planToGraph(autoApproveInternal). 0/1 = comportamiento
   * base (publish y approval_gate siempre humanos de todas formas).
   */
  autonomy?: 0 | 1 | 2;
  /** Contexto extra para las tools (ej: rss_items de un trigger RSS, CW-93). */
  toolContext?: Record<string, unknown>;
}

/**
 * @summary System prompt default de los nodos llm cuando el paso no tiene
 * role con prompt propio en la libreria (resolucion de deuda H4).
 */
const DEFAULT_LLM_SYSTEM = [
  'Sos una agente de marketing de la plataforma.',
  'Cumplís el paso que se te indica y respondés solo con el artefacto pedido (copy, reporte o evaluacion).',
  'Sin prosa meta: solo el artefacto.',
].join('\n');

/**
 * @summary Schema del veredicto del critic (CW-195): sale estructurada
 * garantizada via `chatWithSchema` — el provider recibe la traducción propia
 * (Ollama `format` / OpenAI-compatible `response_format`) y la respuesta se
 * valida (required + tipos + enum) antes de aceptar el veredicto.
 */
const CRITIC_VERDICT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['verdict'],
  properties: {
    verdict: { type: 'string', enum: ['PASS', 'REVISE', 'FAIL'] },
    reasons: { type: 'array', items: { type: 'string' } },
  },
};

/**
 * @summary Prompt de un nodo llm: tipo de paso + inputs de negocio.
 * @description Los inputs viajan serializados con un tope de caracteres: son
 * datos del usuario y pueden ser arbitrariamente grandes (DoS de prompt /
 * exfiltracion por context stuffing, red-team).
 */
const MAX_INPUTS_PROMPT_CHARS = 8000;

function buildLlmPrompt(ctx: V2ExecutorContext): string {
  const lines: string[] = [`Paso: ${ctx.nodeId}`];
  if (typeof ctx.config.goal_type === 'string') lines.push(`Tipo de paso: ${ctx.config.goal_type}`);
  if (ctx.config.inputs !== undefined) {
    let serialized: string;
    try {
      serialized = JSON.stringify(ctx.config.inputs);
    } catch {
      serialized = String(ctx.config.inputs);
    }
    if (serialized.length > MAX_INPUTS_PROMPT_CHARS) {
      serialized = `${serialized.slice(0, MAX_INPUTS_PROMPT_CHARS)}… [truncado]`;
    }
    lines.push(`Inputs: ${serialized}`);
  }
  return lines.join('\n');
}

/**
 * @summary Resuelve el system prompt de un nodo llm (deuda H4).
 * @description Si el paso lleva `role` (slug tipo 'writer'), se reusan los
 * prompts de agentes v1 de la libreria (`agent_<role>`); si no existe, se
 * cae al system default. Nunca se rompe por un role desconocido.
 */
function resolveLlmSystem(ctx: V2ExecutorContext): string {
  const role = ctx.config.role;
  if (typeof role === 'string' && role.trim().length > 0) {
    const named = getPromptByName(`agent_${role.trim()}`);
    if (named) return named.content;
  }
  return DEFAULT_LLM_SYSTEM;
}

async function defaultLlmCall(prompt: string, system: string): Promise<string> {
  const { generateContent } = await import('../llm');
  const result = await generateContent({ prompt, system, temperature: 0.7, maxTokens: 1500 });
  if (!result.success) throw new Error(result.error || 'Fallo la generacion del paso');
  return result.text;
}

/**
 * @summary Executor default de nodos llm: genera el artefacto del paso.
 * @description El tool_hint del plan (generate_text/report/critic) viaja en
 * config.goal_type (planToGraph); los inputs de negocio en config.inputs.
 */
export function makeLlmExecutor(llm?: GoalLlmFn): V2NodeExecutor {
  const call: GoalLlmFn = llm ?? defaultLlmCall;
  return async (ctx): Promise<V2NodeResult> => {
    try {
      const text = await call(buildLlmPrompt(ctx), resolveLlmSystem(ctx));
      return { ok: true, value: text };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };
}

/**
 * @summary Executor default del critic: evalua el artefacto contra el checklist
 * del nodo usando el mismo LLM del paso (CW-94, fix gap critic).
 * @description Punto de integración de la salida estructurada garantizada
 * (CW-195): pide el veredicto con `chatWithSchema`, que traduce el schema por
 * provider (Ollama `format`, OpenAI-compatible `response_format`), valida la
 * respuesta parseada y reintenta una vez con corrección ante JSON roto. Ante
 * `LlmSchemaError` o error de LLM devuelve FAIL con razon 'evaluator_error':
 * el fail-safe escala a humano en vez de dejar pasar un artefacto no evaluado.
 * Con `llm` inyectado (tests) el schema se valida igual pero el transporte
 * pasa por esa funcion, sin tocar el router real de providers.
 *
 * Reflexion (SOTA fase 3): con el flag `reflexion` ON, el prompt del critic
 * recibe las lecciones aprendidas del tenant (buffer episodico de
 * src/reflexion.ts) y, tras emitir un veredicto parseable, el ciclo deja una
 * leccion nueva cuando hubo correcciones (PASS tras revisiones) o un FAIL
 * motivado. OFF (o sin flag) = prompt y ciclo identicos al comportamiento
 * previo, sin lecturas ni aprendizaje.
 */
export function makeCriticExecutor(llm?: GoalLlmFn): V2CriticExecutor {
  const call: GoalLlmFn = llm ?? defaultLlmCall;
  return async (ctx) => {
    const reflexion = isReflexionEnabled();
    const lessons = reflexion ? lessonsForTenant(ctx.tenantId) : [];
    const prompt = [
      `Artefacto a evaluar (nodo ${ctx.nodeId}, evaluacion ${ctx.iteration}):`,
      JSON.stringify(ctx.artifact ?? null),
      '',
      'Checklist:',
      ...ctx.checklist.map((item) => `- ${item}`),
      ...(lessons.length > 0
        ? [
            '',
            'Lecciones aprendidas en ciclos anteriores (consideralas al evaluar):',
            ...lessons.map((l) => `- ${l.lesson}`),
          ]
        : []),
      '',
      'Responde SOLO con JSON: {"verdict":"PASS"|"REVISE"|"FAIL","reasons":["..."]}',
    ].join('\n');
    try {
      const { chatWithSchema } = await import('../llm');
      const result = await chatWithSchema({
        prompt,
        system: DEFAULT_LLM_SYSTEM,
        temperature: 0.2,
        maxTokens: 500,
        schema: CRITIC_VERDICT_SCHEMA,
        ...(llm
          ? {
              generate: async (genOpts: { prompt: string; system?: string }) => ({
                success: true,
                text: await call(genOpts.prompt, genOpts.system || DEFAULT_LLM_SYSTEM),
                provider: 'injected',
                model: 'injected',
              }),
            }
          : {}),
      });
      const value = result.data as { verdict?: unknown; reasons?: unknown };
      if (value.verdict === 'PASS' || value.verdict === 'REVISE' || value.verdict === 'FAIL') {
        const verdict: V2CriticVerdict = {
          verdict: value.verdict,
          ...(Array.isArray(value.reasons) ? { reasons: value.reasons.map(String) } : {}),
        };
        // Reflexion (fase 3): el ciclo cerro con veredicto real del modelo; si
        // el flag esta ON el critic aprende entre corridas del mismo tenant.
        // El aprendizaje es oportunistico: un fallo suyo jamas tumba la
        // evaluacion (maybeLearnFromCycle ya es fail-silent; el catch es
        // defensa en profundidad ante errores inesperados de storage).
        if (reflexion) {
          await maybeLearnFromCycle(
            ctx.tenantId,
            { verdict: verdict.verdict, reasons: verdict.reasons, revisionCount: ctx.iteration - 1 },
            { llm }
          ).catch(() => {});
        }
        return verdict;
      }
      return { verdict: 'FAIL', reasons: ['evaluator_error'] };
    } catch {
      return { verdict: 'FAIL', reasons: ['evaluator_error'] };
    }
  };
}

/**
 * @summary Executor default de nodos tool: stubs deterministicos por tipo.
 * @description Ninguno toca efectos reales de produccion:
 * - publish: NUNCA publica; devuelve awaiting_approval (el gate humano del
 *   contrato §9 lo frena antes de cualquier efecto real).
 * - fetch_rss: devuelve toolContext.rss_items cuando el disparo lo trajo
 *   (trigger RSS, CW-93); si no, lista vacia.
 * - wait_until: devuelve el until pedido sin dormir.
 * - tool_mcp: resultado null con el nombre de la tool, EXCEPTO las 4 tools de
 *   gestion de servicios (CW-106, service-tools.ts: list_services,
 *   service_status, enable_service, disable_service), las 6 tools de gestion
 *   de tenants (CW-108, tenant-tools.ts: list_tenants, tenant_get,
 *   create_tenant, update_tenant, suspend_tenant, reactivate_tenant) y las
 *   tools Odoo allowlistadas (CW-83, odoo-tools.ts: crm.lead.*, sale.*,
 *   subscription.*): esas si operan sobre el mecanismo real (feature_overrides
 *   / ABM de tenants / Odoo MCP via HTTP), con guardrails por riesgo
 *   (core/default = deny-list dura, protegido = solo propone y frena en el
 *   gate HITL, standard = cambio directo logueado; Odoo = allowlist
 *   deny-by-default + audit append-only, escritura solo con aprobacion).
 *   El dispatch es por config.tool; las de tenants reciben el tenant de la
 *   corrida para el aislamiento fail-closed y las de Odoo reciben tenant,
 *   runId y goalId para el audit log. Los nombres estilo Odoo MCP fuera de la
 *   allowlist tambien se rutean a odoo-tools y quedan auditados como
 *   abstencion (scope 'out_of_scope').
 */
export function makeToolExecutor(toolContext?: Record<string, unknown>): V2NodeExecutor {
  const run: V2NodeExecutor = async (ctx) => {
    switch (ctx.config.goal_type) {
      case 'publish':
        return {
          ok: true,
          value: {
            published: false,
            status: 'awaiting_approval',
            channels: Array.isArray(ctx.config.channels) ? ctx.config.channels : [],
          },
        };
      case 'fetch_rss':
        return {
          ok: true,
          value: { items: Array.isArray(toolContext?.rss_items) ? toolContext.rss_items : [] },
        };
      case 'wait_until':
        return { ok: true, value: { waited_until: ctx.config.until ?? null } };
      case 'tool_mcp': {
        const tool = ctx.config.tool;
        if (typeof tool === 'string' && isServiceTool(tool)) {
          try {
            const result = runServiceTool(tool, ctx.config.arguments ?? ctx.config.inputs, { tenantId: ctx.tenantId });
            return result.ok
              ? { ok: true, value: result.value, ...(result.guardrail ? { guardrail: result.guardrail } : {}) }
              : { ok: false, value: { tool, error: result.error }, error: result.error };
          } catch (err) {
            // Una tool de servicios no deberia tumbar la corrida: error acotado.
            return { ok: false, value: { tool, error: (err as Error).message }, error: (err as Error).message };
          }
        }
        if (typeof tool === 'string' && isTenantTool(tool)) {
          try {
            const result = runTenantTool(tool, ctx.config.arguments ?? ctx.config.inputs, { tenantId: ctx.tenantId });
            return result.ok
              ? { ok: true, value: result.value, ...(result.guardrail ? { guardrail: result.guardrail } : {}) }
              : { ok: false, value: { tool, error: result.error }, error: result.error };
          } catch (err) {
            // Una tool de tenants no deberia tumbar la corrida: error acotado.
            return { ok: false, value: { tool, error: (err as Error).message }, error: (err as Error).message };
          }
        }
        if (typeof tool === 'string' && isOdooMcpName(tool)) {
          try {
            const goalId = getAgentRun(ctx.runId)?.goal_id ?? null;
            const result = await runOdooTool(tool, ctx.config.arguments ?? ctx.config.inputs, {
              tenantId: ctx.tenantId,
              runId: ctx.runId,
              goalId,
            });
            return result.ok
              ? { ok: true, value: result.value, ...(result.guardrail ? { guardrail: result.guardrail } : {}) }
              : { ok: false, value: { tool, error: result.error }, error: result.error };
          } catch (err) {
            // Una tool de Odoo no deberia tumbar la corrida: error acotado.
            return { ok: false, value: { tool, error: (err as Error).message }, error: (err as Error).message };
          }
        }
        return { ok: true, value: { tool: ctx.config.tool ?? null, result: null } };
      }
      default:
        return { ok: true, value: null };
    }
  };
  // Observabilidad (SOTA fase 4): un span execute_tool por invocacion, con el
  // nombre de la tool. Flag OFF = atajo directo, zero overhead.
  return async (ctx) => {
    if (!isOtelEnabled()) return run(ctx);
    const toolName =
      typeof ctx.config.tool === 'string' && ctx.config.tool
        ? ctx.config.tool
        : typeof ctx.config.goal_type === 'string'
          ? ctx.config.goal_type
          : 'tool';
    const span = startSpan('execute_tool', {
      'gen_ai.operation.name': 'execute_tool',
      'tool.name': toolName,
      tenant_id: ctx.tenantId,
    });
    try {
      const result = (await run(ctx)) as V2NodeResult;
      endSpan(span, { 'tool.ok': result.ok });
      return result;
    } catch (err) {
      endSpan(span, {}, err);
      throw err;
    }
  };
}

/**
 * @summary Crea (o versiona) la definicion declarativa del workflow del goal.
 * @description Una fila por ejecucion, versionada: `goal-<id>` v1, v2, ...
 * getWorkflowDefinitionByName devuelve siempre la ultima version. La
 * definicion es la huella de auditoria de que grafo corrio cada vez.
 */
function persistGoalDefinition(tenantId: string, goalId: string, graph: ReturnType<typeof planToGraph>): void {
  const baseName = `goal-${goalId}`;
  createWorkflowDefinition({
    name: baseName,
    tenantId,
    graph: graph as unknown as Record<string, unknown>,
    version: nextDefinitionVersion(baseName, tenantId),
  });
}

/**
 * @summary Proxima version para un nombre de definicion (max + 1, default 1).
 */
function nextDefinitionVersion(name: string, tenantId: string): number {
  const row = db
    .prepare(`SELECT MAX(version) AS v FROM workflow_definitions WHERE name = ? AND tenant_id = ?`)
    .get(name, tenantId) as { v: number | null };
  return (row.v ?? 0) + 1;
}

/**
 * @summary Resultado del preflight sincronico de una ejecucion.
 * @description 'ready' = plan valido y cupo conseguido (el goal quedo
 * 'active'); 'queued' = sin cupo, entro a la cola FIFO (no se crea corrida);
 * 'rate_limited' = la ventana de corridas/hora del tenant esta llena
 * (CW-131.4, no se crea corrida ni se pide cupo);
 * 'error' = goal inexistente, sin plan o con plan invalido.
 */
export type GoalPreflight =
  | { status: 'ready' }
  | { status: 'queued' }
  | { status: 'rate_limited' }
  | { status: 'error'; error: string };

/**
 * @summary Valida el plan y pide cupo de ejecucion, todo sincronico.
 * @description Es la mitad sincronica de executeGoal: la ruta HTTP lo usa para
 * informar queued/error en el redirect y disparar la corrida en background.
 * Idempotente: un goal ya 'active'/'queued' devuelve 'ready'/'queued' sin
 * tocar nada (requestGoalExecution lo garantiza).
 */
export function preflightGoalExecution(tenantId: string, goalId: string): GoalPreflight {
  const goal = getAgentGoal(tenantId, goalId);
  if (!goal) return { status: 'error', error: 'Goal no encontrado.' };
  if (!goal.plan) return { status: 'error', error: 'El goal no tiene plan: generalo o pegalo a mano antes de ejecutar.' };

  // Defensa en profundidad: el wizard valida al guardar, pero el plan_json
  // es editable a mano y nunca se ejecuta un plan invalido (contrato §9).
  const validated = goalPlanSchema.safeParse(goal.plan);
  if (!validated.success) {
    const issues = validated.error.issues
      .map((issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`)
      .join(' | ');
    return { status: 'error', error: `Plan invalido: ${issues}` };
  }
  if (validated.data.goal_id !== goalId) {
    return { status: 'error', error: `El goal_id del plan (${validated.data.goal_id}) no coincide con este goal (${goalId}).` };
  }

  // CW-131.4: rate-limit solo en transiciones frescas. Un goal ya
  // 'active'/'queued' es un re-disparo idempotente (ej. refresh del POST):
  // re-evaluar la ventana lo convertiria en no-idempotente.
  const alreadyRunning = goal.status === 'active' || goal.status === 'queued';
  if (!alreadyRunning) {
    const rate = checkRunRateLimit(tenantId);
    if (!rate.allowed) return { status: 'rate_limited' };
  }

  const slot = requestGoalExecution(tenantId, goalId);
  if (slot === null) return { status: 'error', error: 'Goal no encontrado.' };
  if (slot === 'queued') return { status: 'queued' };
  return { status: 'ready' };
}

/**
 * @summary Corre el grafo del goal ya validado y con cupo: crea la corrida y
 * await completo del orchestrator. Extraida de executeGoal para poder
 * reutilizarla en el drain de la cola (CW-94) sin re-pedir cupo.
 * @description CW-131.4: re-chequea el rate-limit justo antes de crear la
 * corrida (la corrida es lo que cuenta para la ventana; entre el preflight
 * y aca pudo haber corrido otra). Si la ventana se lleno, no crea nada y
 * devuelve outcome 'rate_limited' con runId null.
 * @returns Identificador y status final de la corrida.
 */
async function runGoalExecution(
  tenantId: string,
  goalId: string,
  opts?: ExecuteGoalOptions
): Promise<{ runId: string | null; outcome: string }> {
  // CW-131.4: defense-in-depth del preflight (race entre cupo y creacion).
  const rate = checkRunRateLimit(tenantId);
  if (!rate.allowed) return { runId: null, outcome: 'rate_limited' };

  const goal = getAgentGoal(tenantId, goalId)!;

  // Observabilidad (SOTA fase 4): span invoke_agent por corrida de goal. El
  // tenant queda en contexto (ALS) para que los spans hijos (execute_tool,
  // chat) lo hereden sin conocerlo. Flag OFF = helpers no-op.
  const otelSpan = startSpan('invoke_agent', {
    'gen_ai.operation.name': 'invoke_agent',
    'agent.name': `goal:${goalId}`,
    tenant_id: tenantId,
  });
  try {
    const graph = planToGraph(goal.plan!, { autoApproveInternal: opts?.autonomy === 2 });
    persistGoalDefinition(tenantId, goalId, graph);
    const run = createAgentRun(tenantId, { goalId, preset: goal.preset });

    const executors: ExecuteGoalOptions['executors'] = {
      llm: makeLlmExecutor(opts?.llm),
      tool: makeToolExecutor(opts?.toolContext),
      branch: makeHandoffExecutor(),
      ...(opts?.executors ?? {}),
    };

    // El tenant tambien entra al scope ALS de tenant.ts (mismo store que leen
    // el resolver BYOK y la resolucion de adapters LoRA en src/llm.ts): las
    // corridas de goal no nacen de una request HTTP con runWithTenantScope, asi
    // que sin este wrap el LLM del runtime no veria el tenant (fail-open: sin
    // tenant en contexto no hay adapter ni override BYOK).
    const outcome = await runWithTenantScope(tenantId, () =>
      withOtelTenantContext(tenantId, () =>
        startAgentRunV2({
          tenantId,
          runId: run.id,
          definitionName: `goal-${goalId}`,
          graph,
          goalId,
          preset: goal.preset,
          executors,
          criticExecutor: opts?.critic ?? makeCriticExecutor(opts?.llm),
          // Red-team B4: las tool calls del planner pasan por allowlist fail-closed.
          toolSafety: { taskType: 'goal', toolAllowlistByTask: { goal: GOAL_TOOL_ALLOWLIST } },
        })
      )
    );

    endSpan(otelSpan, { 'run.id': run.id, 'run.outcome': outcome.status });
    return { runId: run.id, outcome: outcome.status };
  } catch (err) {
    endSpan(otelSpan, {}, err);
    throw err;
  }
}

/**
 * @summary Cierra el goal terminado y drena la cola FIFO (CW-94, fix gap cola).
 * @description La promocion ya le dio cupo al siguiente encolado, pero nadie
 * lo ejecutaba: quedaba 'active' para siempre (la ruta HTTP prometia "se
 * ejecuta automaticamente cuando se libere cupo"). Este loop corre cada goal
 * promovido con los mismos executores de la corrida que libero el cupo.
 * Si una corrida promovida frena en un gate HITL o en presupuesto, el drain
 * se detiene: el resto de la cola espera a la proxima resolucion humana.
 * Un plan que se rompio mientras esperaba cupo saca el goal de la cola (a
 * 'draft') y el drain sigue con el siguiente.
 */
async function drainGoalQueue(
  tenantId: string,
  finishedGoalId: string,
  opts?: ExecuteGoalOptions
): Promise<void> {
  let promoted = onGoalRunFinished(tenantId, finishedGoalId);
  while (promoted) {
    const validated = goalPlanSchema.safeParse(promoted.plan);
    if (!validated.success || validated.data.goal_id !== promoted.id) {
      updateAgentGoal(tenantId, promoted.id, { status: 'draft' });
      promoted = promoteNextQueuedGoal(tenantId);
      continue;
    }
    const { outcome } = await runGoalExecution(tenantId, promoted.id, opts);
    // CW-131.4: la ventana de corridas/hora se lleno mid-drain: el goal
    // promovido vuelve a la cola (se reintenta cuando otra corrida cierre y
    // la ventana se haya movido) y el drain frena, como con un gate HITL.
    if (outcome === 'rate_limited') {
      updateAgentGoal(tenantId, promoted.id, { status: 'queued' });
      return;
    }
    if (outcome !== 'completed') return;
    promoted = onGoalRunFinished(tenantId, promoted.id);
  }
}

/**
 * @summary Ejecuta un goal: valida, pide cupo, crea corrida y corre el grafo.
 * @description Await completo de la corrida (y de la cola que drena tras
 * cerrar): el caller decide si dispara esto en background (la ruta HTTP) o lo
 * await (tests, workers). Si el goal entro a la cola no se crea ninguna
 * corrida: el drain de la corrida que se libera lo corre.
 */
export async function executeGoal(
  tenantId: string,
  goalId: string,
  opts?: ExecuteGoalOptions
): Promise<ExecuteGoalResult> {
  const preflight = preflightGoalExecution(tenantId, goalId);
  if (preflight.status === 'error') return { status: 'error', error: preflight.error };
  if (preflight.status === 'queued') return { status: 'queued' };
  if (preflight.status === 'rate_limited') {
    return {
      status: 'error',
      error: 'Limite de corridas por hora alcanzado para este workspace. Espera a que se libere la ventana de 1 hora.',
    };
  }

  const { runId, outcome } = await runGoalExecution(tenantId, goalId, opts);

  // Race CW-131.4: entre el preflight y la creacion otra corrida lleno la
  // ventana. El goal quedo 'active' con cupo: se devuelve a la cola y se
  // reporta como error, sin crear corrida.
  if (outcome === 'rate_limited') {
    updateAgentGoal(tenantId, goalId, { status: 'queued' });
    return {
      status: 'error',
      error: 'Limite de corridas por hora alcanzado para este workspace. Espera a que se libere la ventana de 1 hora.',
    };
  }

  // Solo el cierre real de la corrida cierra el goal y promueve la cola. Un
  // goal pausado por presupuesto o esperando aprobacion humana sigue 'active'.
  if (outcome === 'completed') await drainGoalQueue(tenantId, goalId, opts);

  return { status: 'started', runId: runId! };
}

/**
 * @summary Resultado de intentar reanudar el goal tras un gate HITL o pausa.
 * @description 'resumed' = la corrida pendiente se reanudo (runId presente);
 * 'error' = goal inexistente o sin corrida pendiente de reanudar.
 */
export interface ResumeGoalResult {
  status: 'resumed' | 'error';
  runId?: string;
  error?: string;
}

/**
 * @summary Reanuda la corrida pendiente de un goal (cierre HITL / presupuesto).
 * @description Complemento de executeGoal para el camino humano: tras aprobar
 * un gate (resolveNodeApproval) o recargar el presupuesto, esta funcion
 * reanuda la ultima corrida 'awaiting_human'/'paused' del goal con los mismos
 * executores default que executeGoal (LLM/tool/branch/critic inyectables por
 * opts, misma firma). Si la corrida cierra, se cierra el goal y se promueve
 * la cola (gap CW-94: antes el resume directo del orchestrator completaba la
 * corrida pero dejaba el goal 'active' para siempre).
 */
export async function resumeGoal(
  tenantId: string,
  goalId: string,
  opts?: ExecuteGoalOptions
): Promise<ResumeGoalResult> {
  const goal = getAgentGoal(tenantId, goalId);
  if (!goal) return { status: 'error', error: 'Goal no encontrado.' };
  const run = (
    db
      .prepare(
        `SELECT id FROM agent_runs
         WHERE goal_id = ? AND status IN ('awaiting_human', 'paused')
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(goalId) as { id: string } | undefined
  );
  if (!run) return { status: 'error', error: 'El goal no tiene una corrida pendiente de reanudar.' };

  const executors: ExecuteGoalOptions['executors'] = {
    llm: makeLlmExecutor(opts?.llm),
    tool: makeToolExecutor(opts?.toolContext),
    branch: makeHandoffExecutor(),
    ...(opts?.executors ?? {}),
  };

  // Observabilidad (SOTA fase 4): span invoke_agent tambien en el resume de
  // una corrida pendiente (mismo contrato que executeGoal).
  const otelSpan = startSpan('invoke_agent', {
    'gen_ai.operation.name': 'invoke_agent',
    'agent.name': `goal:${goalId}`,
    tenant_id: tenantId,
  });
  let outcome: Awaited<ReturnType<typeof resumeAgentRun>>;
  try {
    outcome = await runWithTenantScope(tenantId, () =>
      withOtelTenantContext(tenantId, () =>
        resumeAgentRun(run.id, {
          tenantId,
          definitionName: `goal-${goalId}`,
          executors,
          criticExecutor: opts?.critic ?? makeCriticExecutor(opts?.llm),
          toolSafety: { taskType: 'goal', toolAllowlistByTask: { goal: GOAL_TOOL_ALLOWLIST } },
        })
      )
    );
  } catch (err) {
    endSpan(otelSpan, {}, err);
    throw err;
  }
  endSpan(otelSpan, { 'run.id': run.id, 'run.outcome': outcome.status });

  if (outcome.status === 'completed') await drainGoalQueue(tenantId, goalId, opts);

  return { status: 'resumed', runId: run.id };
}
