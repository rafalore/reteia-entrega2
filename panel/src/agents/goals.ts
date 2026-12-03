/**
 * goals.ts - Modelo de goals + planner con validacion Zod + dialogo del
 * supervisor (CW-92, slice 1).
 *
 * Un goal es la intencion de alto nivel que el usuario define en el wizard
 * guiado (canal, cantidad, fechas, tono). El supervisor (LLM del tenant)
 * puede hacer preguntas antes de planificar; el planner devuelve un plan JSON
 * validado por Zod que se mapea a un grafo declarativo del orchestrator v2.
 *
 * Reglas duras del contrato (BRAINSTORM §9):
 * - Nunca se ejecuta un plan invalido: tras 1 reintento con feedback del
 *   error, el wizard cae a edicion manual del plan.
 * - El publish gate es siempre humano: los nodos publish y approval_gate se
 *   mapean con approval 'always' sin excepcion.
 * - El humano manda: el plan queda persistido en plan_json y es editable en
 *   cualquier momento antes de ejecutar.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { db, getFeatureOverride } from '../db';
import { appendWorkflowEvent } from '../db';
import type { AgentPreset } from '../db';
import type { V2Graph, V2Node, V2NodeExecutor } from './orchestrator-v2';
import { planAlternatives } from '../tot-planner';

// ============================================================================
// Tipos del dominio
// ============================================================================

/**
 * @summary Estados del lifecycle de un goal.
 * @description 'draft' recien creado por el wizard; 'active' con plan listo o
 * corriendo; 'queued' esperando cupo de concurrencia (CW-92 slice 2);
 * 'paused' lo pauso el humano o el presupuesto; 'done' termino.
 */
export type AgentGoalStatus = 'draft' | 'active' | 'paused' | 'done' | 'queued';

/**
 * @summary Un turno del dialogo entre el supervisor y el usuario.
 */
export interface DialogueTurn {
  role: 'supervisor' | 'user';
  content: string;
  at: string;
}

/**
 * @summary Goal como lo consume la UI y el planner.
 */
export interface AgentGoal {
  id: string;
  tenant_id: string;
  title: string;
  description: string;
  objective: string;
  channels: string[];
  constraints: Record<string, unknown>;
  tone: string | null;
  brand_context_ref: string | null;
  preset: AgentPreset;
  status: AgentGoalStatus;
  plan: GoalPlan | null;
  dialogue: DialogueTurn[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Maximo de rondas de preguntas del supervisor antes de planificar.
 * Congelado en BRAINSTORM §9: pasado este limite el wizard sigue con lo que
 * tenga, sin seguir interrogando.
 */
export const MAX_DIALOGUE_ROUNDS = 3;

/**
 * @summary Pregunta de respaldo cuando el supervisor devuelve algo que no se
 * puede parsear (fail-safe: pedimos mas contexto en vez de frenar el wizard).
 */
export const DEFAULT_SUPERVISOR_QUESTION =
  '¿Podés contarme un poco más sobre qué resultado concreto esperás de este objetivo?';

// ============================================================================
// Plan: schema Zod co-congelado con el catalogo de §9.3 + handoff (CW-92)
// ============================================================================

/**
 * @summary Catalogo de tipos de nodo del plan. Es §9.3 mas 'handoff' (CW-92):
 * la tool tipada que transfiere control a otro agente/goal con payload.
 */
export const GOAL_NODE_TYPES = [
  'generate_text',
  'generate_image',
  'generate_video',
  'critic',
  'approval_gate',
  'publish',
  'tool_mcp',
  'fetch_rss',
  'wait_until',
  'report',
  'handoff',
] as const;

export type GoalNodeType = (typeof GOAL_NODE_TYPES)[number];

/**
 * @summary Nodo del plan. Es deliberadamente mas simple que V2Node: el
 * planner (y el humano que edita el JSON) piensan en pasos de negocio, no en
 * primitivas del runtime.
 */
export const goalPlanNodeSchema = z.object({
  /** Slug unico dentro del plan (se usa como id de nodo del grafo). */
  id: z
    .string()
    .min(1)
    .regex(/^[a-z0-9][a-z0-9_-]*$/i, 'El id debe ser un slug (letras, numeros, - y _)'),
  type: z.enum(GOAL_NODE_TYPES),
  /** Rol v1 opcional para reusar prompts de agentes existentes (deuda H4). */
  role: z.string().min(1).optional(),
  depends_on: z.array(z.string()).default([]),
  /** Para hijos de un nodo handoff: rama que habilita este paso (routing condicional). */
  when: z.string().min(1).optional(),
  /** Inputs de negocio que consume el paso (tema, hashtags, referencias...). */
  inputs: z.record(z.string(), z.unknown()).optional(),
  approval: z.enum(['always', 'never', 'on_guardrail_fail']).optional(),
  escalation_after: z.number().int().positive().optional(),
  budget_tokens: z.number().int().positive().optional(),
  timeout_s: z.number().int().positive().optional(),
  max_retries: z.number().int().min(0).max(5).optional(),
  /** Checklist del critic (obligatorio no-vacio si type === 'critic'). */
  checklist: z.array(z.string().min(1)).optional(),
  /** Config libre del paso (prompt extra, tool MCP, etc.). */
  config: z.record(z.string(), z.unknown()).optional(),
});

export type GoalPlanNode = z.infer<typeof goalPlanNodeSchema>;

/**
 * @summary Plan completo: la salida del planner y el artefacto editable por
 * el humano en el wizard.
 */
export const goalPlanSchema = z
  .object({
    goal_id: z.string().min(1),
    nodes: z.array(goalPlanNodeSchema).min(1, 'El plan necesita al menos un nodo'),
  })
  .superRefine((plan, ctx) => {
    const ids = new Set<string>();
    for (const node of plan.nodes) {
      if (ids.has(node.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `id duplicado: "${node.id}"` });
      }
      ids.add(node.id);
    }
    for (const node of plan.nodes) {
      for (const dep of node.depends_on) {
        if (dep === node.id) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `"${node.id}" no puede depender de sí mismo` });
        } else if (!ids.has(dep)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `"${node.id}" depende de "${dep}", que no existe en el plan` });
        }
      }
      if (node.type === 'critic' && (!node.checklist || node.checklist.length === 0)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `El critic "${node.id}" necesita un checklist no vacío` });
      }
      if ((node.type === 'publish' || node.type === 'approval_gate') && node.approval === 'never') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `El nodo ${node.type} "${node.id}" no puede tener approval 'never': el gate humano es obligatorio`,
        });
      }
      if (node.type === 'handoff') {
        const handoffTo = node.config?.handoff_to;
        if (typeof handoffTo !== 'string' || handoffTo.trim().length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `El handoff "${node.id}" necesita config.handoff_to (string no vacío)`,
          });
        }
        const payload = node.config?.payload;
        if (payload !== undefined && (typeof payload !== 'object' || payload === null || Array.isArray(payload))) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `El handoff "${node.id}" tiene config.payload inválido (debe ser un objeto)`,
          });
        }
      }
    }
    // Aciclico: DFS por depends_on.
    const byId = new Map(plan.nodes.map((n) => [n.id, n]));
    const visiting = new Set<string>();
    const done = new Set<string>();
    const visit = (id: string): boolean => {
      if (done.has(id)) return true;
      if (visiting.has(id)) return false;
      visiting.add(id);
      const node = byId.get(id);
      if (node) {
        for (const dep of node.depends_on) {
          if (!visit(dep)) return false;
        }
      }
      visiting.delete(id);
      done.add(id);
      return true;
    };
    for (const node of plan.nodes) {
      if (!visit(node.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `El plan tiene un ciclo en "${node.id}"` });
        break;
      }
    }
  });

export type GoalPlan = z.infer<typeof goalPlanSchema>;

// ============================================================================
// planToGraph: del plan de negocio al grafo declarativo v2
// ============================================================================

/**
 * @summary Mapea un plan validado a un grafo del orchestrator v2.
 * @description Reglas de mapping (CW-92):
 * - generate_text/image/video y report -> nodo 'llm' (tool_hint = tipo).
 * - critic -> 'llm' con critic.checklist (evaluator-optimizer de CW-91).
 * - approval_gate -> 'barrier' con approval 'always'.
 * - publish -> 'tool' con approval 'always' (publish gate siempre humano).
 * - tool_mcp / fetch_rss / wait_until -> 'tool' con su tool_hint.
 * - handoff -> 'branch': el executor devuelve { branch: handoff_to } y el
 *   orchestrator lo persiste como branch del node_completed, asi los hijos
 *   con `when` rutean condicionalmente (CW-92 slice 2).
 * - Todos los nodos llevan config.goal_type con su tipo de negocio: los
 *   executores del goal-runner (slice 4) despachan por el, porque tool_hint
 *   del V2Node no llega al V2ExecutorContext (solo node.config).
 * @param opts.autoApproveInternal - Solo nivel de autonomia 2 de triggers
 *   (CW-93): demote approval 'always' a 'on_guardrail_fail' en las tools
 *   INTERNAS (tool_mcp / fetch_rss / wait_until). publish y approval_gate
 *   quedan siempre humanos, sin excepcion.
 */
export function planToGraph(plan: GoalPlan, opts?: { autoApproveInternal?: boolean }): V2Graph {
  const nodes: V2Node[] = plan.nodes.map((node) => {
    const base: Omit<V2Node, 'type'> = {
      id: node.id,
      title: node.type,
      depends_on: node.depends_on.length > 0 ? [...node.depends_on] : undefined,
      when: node.when,
      retries: node.max_retries,
      timeout_ms: node.timeout_s !== undefined ? node.timeout_s * 1000 : undefined,
      escalation_after: node.escalation_after,
    };
    const config: Record<string, unknown> = { ...(node.config ?? {}) };
    // Tipo de negocio del paso: los executores del goal-runner despachan por
    // esto (tool_hint no llega al V2ExecutorContext, solo node.config).
    config.goal_type = node.type;
    if (node.inputs) {
      config.inputs = node.inputs;
      // Taint tracking (red-team B4): los inputs del plan vienen del usuario/
      // planner — cualquier tool que los consuma debe heredar el origen tainted
      // para que el gate de tool-safety exija confirmacion humana.
      config.taint_origins = ['user'];
    }
    if (node.role) config.role = node.role;
    if (node.budget_tokens !== undefined) config.budget_tokens = node.budget_tokens;
    base.config = config;

    switch (node.type) {
      case 'generate_text':
      case 'generate_image':
      case 'generate_video':
      case 'report':
        return { ...base, type: 'llm', tool_hint: node.type };
      case 'critic':
        return { ...base, type: 'llm', tool_hint: 'critic', critic: { checklist: [...(node.checklist ?? [])] } };
      case 'approval_gate':
        // Gate HITL: siempre humano, sin importar lo que diga el plan.
        return { ...base, type: 'barrier', approval: 'always' };
      case 'publish':
        // Publish gate: siempre humano (contrato §9).
        return { ...base, type: 'tool', tool_hint: 'publish', approval: 'always' };
      case 'tool_mcp':
      case 'fetch_rss':
      case 'wait_until': {
        // Auto-aprobar (nivel 2, opt-in explicito): solo tools internas, y
        // nunca a 'never' sino a 'on_guardrail_fail' — si el executor reporta
        // una violacion de guardrail el nodo frena igual.
        const approval =
          opts?.autoApproveInternal && node.approval === 'always' ? 'on_guardrail_fail' : node.approval;
        return { ...base, type: 'tool', tool_hint: node.type, approval };
      }
      case 'handoff':
        // Branch: el value que devuelve el executor decide que hijos corren.
        return { ...base, type: 'branch', tool_hint: node.type, approval: node.approval };
      default: {
        const exhaustive: never = node.type;
        throw new Error(`Tipo de nodo sin mapping: ${exhaustive}`);
      }
    }
  });
  return { nodes };
}

// ============================================================================
// Planner LLM: genera el plan JSON, valida con Zod, 1 reintento con feedback
// ============================================================================

/**
 * @summary Firma minima del LLM para poder testear sin providers reales.
 */
export type GoalLlmFn = (prompt: string, system: string) => Promise<string>;

/**
 * @summary Datos del goal que ve el planner (coinciden con AgentGoal pero sin
 * el estado del lifecycle, para no acoplar prompt a persistencia).
 */
export interface GoalDraft {
  id: string;
  title: string;
  description: string;
  objective: string;
  channels: string[];
  constraints: Record<string, unknown>;
  tone?: string | null;
}

const PLANNER_SYSTEM = [
  'Sos el planner del runtime agentico de un panel de marketing.',
  'Tu unica tarea es devolver UN objeto JSON valido con el plan de pasos para cumplir el objetivo que te pasa el usuario.',
  'Respondes SOLO con el JSON: sin prosa, sin bloques de codigo, sin markdown.',
  'El JSON debe respetar exactamente esta forma:',
  '{"goal_id":"<id del goal>","nodes":[{"id":"<slug unico>","type":"<tipo>","depends_on":["<ids>"],"config":{...}}]}',
  `Catalogo de tipos: ${GOAL_NODE_TYPES.join(' | ')}.`,
  'Reglas duras:',
  '- Todo plan que publica contenido termina en un nodo "publish" (gate humano obligatorio).',
  '- Usa "approval_gate" antes de pasos sensibles o irreversibles.',
  '- Usa "critic" con checklist (3 a 6 items concretos) despues de generar copy o piezas visuales.',
  '- Usa "handoff" con config.handoff_to (nombre del destino) y config.payload opcional cuando un paso debe transferir el control a otro agente o sub-goal; los pasos hijos que solo corren en una rama llevan "when" igual al handoff_to.',
  '- generate_text/image/video llevan "inputs" de negocio (tema, tono, cantidad).',
  '- maximo 8 nodos. depends_on solo referencia ids del mismo plan y no forma ciclos.',
].join('\n');

function buildPlannerPrompt(goal: GoalDraft, issues: string[]): string {
  const lines = [
    `Goal id: ${goal.id}`,
    `Titulo: ${goal.title}`,
    `Descripcion: ${goal.description}`,
    `Objetivo: ${goal.objective}`,
    `Canales: ${goal.channels.join(', ') || '(sin definir)'}`,
    `Tono: ${goal.tone || '(sin definir)'}`,
    `Restricciones: ${JSON.stringify(goal.constraints)}`,
  ];
  if (issues.length > 0) {
    lines.push('', 'Tu respuesta anterior fue invalida. Corregi estos errores:');
    for (const issue of issues) lines.push(`- ${issue}`);
  }
  return lines.join('\n');
}

/**
 * @summary Extrae el primer JSON de un texto (tolera fences y prosa alrededor).
 */
export function extractJson(raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = raw.trim();
  const candidates = [trimmed];
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) candidates.push(fenceMatch[1].trim());
  const braceStart = trimmed.indexOf('{');
  const braceEnd = trimmed.lastIndexOf('}');
  if (braceStart !== -1 && braceEnd > braceStart) {
    candidates.push(trimmed.slice(braceStart, braceEnd + 1));
  }
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      return { ok: true, value: JSON.parse(candidate) };
    } catch {
      // Probamos el siguiente candidato.
    }
  }
  return { ok: false, error: 'La respuesta no contiene un JSON parseable' };
}

function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`);
}

export type PlanGoalResult = { ok: true; plan: GoalPlan } | { ok: false; error: string; issues: string[] };

export interface PlanGoalOptions {
  goal: GoalDraft;
  llm?: GoalLlmFn;
  /** Intentos totales (default 2: intento inicial + 1 reintento con feedback). */
  maxAttempts?: number;
}

/**
 * @summary Genera y valida el plan de un goal.
 * @description Nunca devuelve un plan invalido: si el LLM no produce JSON que
 * pase el schema (incluido el match de goal_id), reintenta una vez con el
 * feedback de los errores y despues devuelve ok:false para que el wizard caiga
 * a edicion manual del plan. Ademas aplica la regla determinista de CW-103:
 * un goal con canales exige un nodo "publish" (gate humano).
 */
export async function planGoal(opts: PlanGoalOptions): Promise<PlanGoalResult> {
  // ToT con poda heuristica (fase 3, SOTA course workflow): solo cuando el
  // flag `tot_planner` esta ON. Ante cualquier error del LLM o del schema,
  // planAlternatives lanza y se cae al planner actual (retry-with-issues),
  // que con el flag OFF o inexistente queda como unico camino, sin cambios.
  if (getFeatureOverride('tot_planner') === true) {
    const injectedLlm = opts.llm;
    try {
      const tot = await planAlternatives(opts.goal, {}, {
        llm: injectedLlm
          ? async (prompt: string, system: string): Promise<unknown> => {
              const parsed = extractJson(await injectedLlm(prompt, system));
              if (!parsed.ok) throw new Error(parsed.error);
              return parsed.value;
            }
          : undefined,
      });
      // TODO(AG-UI monitor): tot.trace / tot.pruned tienen la traza de podas
      // para mostrar como paso informativo. El monitor (src/agents/
      // agui-monitor*) solo re-streama eventos del upstream SgChat por SSE y
      // no expone un API local para emitir pasos del planner; queda para
      // cuando el runtime propio emita eventos agentic.* hacia el monitor.
      return { ok: true, plan: tot.winner };
    } catch {
      // Fallback: continua con el planner actual de abajo.
    }
  }
  const llm: GoalLlmFn =
    opts.llm ??
    (async (prompt, system) => {
      const { generateContent } = await import('../llm');
      const result = await generateContent({ prompt, system, temperature: 0.2, maxTokens: 2000 });
      if (!result.success) throw new Error(result.error || 'Fallo la generacion del plan');
      return result.text;
    });
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 2);
  let lastIssues: string[] = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const raw = await llm(buildPlannerPrompt(opts.goal, lastIssues), PLANNER_SYSTEM);
    const parsed = extractJson(raw);
    if (!parsed.ok) {
      lastIssues = [parsed.error];
      continue;
    }
    const validated = goalPlanSchema.safeParse(parsed.value);
    if (!validated.success) {
      lastIssues = formatIssues(validated.error);
      continue;
    }
    if (validated.data.goal_id !== opts.goal.id) {
      lastIssues = [`goal_id es "${validated.data.goal_id}" pero debe ser "${opts.goal.id}"`];
      continue;
    }
    // Regla determinista (CW-103 HIGH-1): goal con canales exige nodo publish.
    if (opts.goal.channels.length > 0 && !validated.data.nodes.some((n) => n.type === 'publish')) {
      lastIssues = [
        `El goal declara canales (${opts.goal.channels.join(', ')}) pero el plan no incluye un nodo "publish" (gate humano obligatorio)`,
      ];
      continue;
    }
    return { ok: true, plan: validated.data };
  }

  return {
    ok: false,
    error: `No se pudo generar un plan valido para el goal "${opts.goal.title}" en ${maxAttempts} intentos.`,
    issues: lastIssues,
  };
}

// ============================================================================
// Dialogo del supervisor: puede hacer preguntas antes de planificar
// ============================================================================

/**
 * @summary Respuesta del supervisor en una ronda de dialogo.
 */
export interface SupervisorReply {
  /** true = ya tiene contexto suficiente y el wizard puede planificar. */
  sufficient: boolean;
  /** Preguntas concretas para el usuario (1-3). Vacio si sufficient. */
  questions: string[];
}

const SUPERVISOR_SYSTEM = [
  'Sos el supervisor del runtime agentico de un panel de marketing.',
  'Decidis si tienes contexto suficiente para planificar el objetivo del usuario o si necesitas hacerle preguntas.',
  'Respondes SOLO con un objeto JSON: {"sufficient":true|false,"questions":["..."]}.',
  'Reglas:',
  '- Si faltan canales, cantidad, fechas o tono para un plan razonable, sufficient=false y preguntas lo que falta (maximo 3).',
  '- Si el objetivo es ambiguo o riesgoso (promesas medicas/legal/financiero, datos personales), sufficient=false y pregunta antes de avanzar.',
  '- Si tenes todo lo necesario, sufficient=true y questions=[].',
].join('\n');

function buildSupervisorPrompt(goal: GoalDraft, dialogue: DialogueTurn[]): string {
  const history = dialogue
    .map((turn) => `${turn.role === 'supervisor' ? 'Supervisor' : 'Usuario'}: ${turn.content}`)
    .join('\n');
  return [
    `Titulo: ${goal.title}`,
    `Descripcion: ${goal.description}`,
    `Objetivo: ${goal.objective}`,
    `Canales: ${goal.channels.join(', ') || '(sin definir)'}`,
    `Tono: ${goal.tone || '(sin definir)'}`,
    `Restricciones: ${JSON.stringify(goal.constraints)}`,
    '',
    history ? `Dialogo hasta ahora:\n${history}` : 'Todavia no hubo dialogo.',
  ].join('\n');
}

/**
 * @summary Cantidad de rondas de pregunta ya usadas (turnos del supervisor).
 */
export function dialogueRoundsUsed(dialogue: DialogueTurn[]): number {
  return dialogue.filter((turn) => turn.role === 'supervisor').length;
}

/**
 * @summary true si el supervisor todavia puede hacer otra ronda de preguntas.
 */
export function canAskMore(dialogue: DialogueTurn[]): boolean {
  return dialogueRoundsUsed(dialogue) < MAX_DIALOGUE_ROUNDS;
}

/**
 * @summary Una ronda del dialogo supervisor-usuario.
 * @description Fail-safe: si el LLM devuelve algo no parseable, se asume que
 * falta contexto y se hace la pregunta de respaldo (nunca se bloquea el
 * wizard por un error de formato).
 */
export async function supervisorConverse(opts: {
  goal: GoalDraft;
  dialogue: DialogueTurn[];
  llm?: GoalLlmFn;
}): Promise<SupervisorReply> {
  const llm: GoalLlmFn =
    opts.llm ??
    (async (prompt, system) => {
      const { generateContent } = await import('../llm');
      const result = await generateContent({ prompt, system, temperature: 0.2, maxTokens: 500 });
      if (!result.success) throw new Error(result.error || 'Fallo el dialogo del supervisor');
      return result.text;
    });
  const raw = await llm(buildSupervisorPrompt(opts.goal, opts.dialogue), SUPERVISOR_SYSTEM);
  const parsed = extractJson(raw);
  if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null) {
    return { sufficient: false, questions: [DEFAULT_SUPERVISOR_QUESTION] };
  }
  const reply = z
    .object({
      sufficient: z.boolean(),
      questions: z.array(z.string().min(1)).max(3).default([]),
    })
    .safeParse(parsed.value);
  if (!reply.success) {
    return { sufficient: false, questions: [DEFAULT_SUPERVISOR_QUESTION] };
  }
  const questions = reply.data.sufficient ? [] : reply.data.questions;
  return { sufficient: reply.data.sufficient, questions };
}

// ============================================================================
// CRUD (tabla agent_goals, creada en el bloque db.exec de db.ts)
// ============================================================================

export interface CreateGoalInput {
  title: string;
  description?: string;
  objective?: string;
  channels?: string[];
  constraints?: Record<string, unknown>;
  tone?: string | null;
  brand_context_ref?: string | null;
  preset?: AgentPreset;
  created_by?: string | null;
}

export type UpdateGoalPatch = Partial<{
  title: string;
  description: string;
  objective: string;
  channels: string[];
  constraints: Record<string, unknown>;
  tone: string | null;
  brand_context_ref: string | null;
  preset: AgentPreset;
  status: AgentGoalStatus;
  plan: GoalPlan | null;
  dialogue: DialogueTurn[];
}>;

interface GoalRow {
  id: string;
  tenant_id: string;
  title: string;
  description: string;
  objective: string;
  channels_json: string;
  constraints_json: string;
  tone: string | null;
  brand_context_ref: string | null;
  preset: string;
  status: string;
  plan_json: string | null;
  dialogue_json: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToGoal(row: GoalRow): AgentGoal {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    title: row.title,
    description: row.description,
    objective: row.objective,
    channels: parseJson<string[]>(row.channels_json, []),
    constraints: parseJson<Record<string, unknown>>(row.constraints_json, {}),
    tone: row.tone,
    brand_context_ref: row.brand_context_ref,
    preset: (row.preset as AgentPreset) || 'equilibrado',
    status: (row.status as AgentGoalStatus) || 'draft',
    plan: row.plan_json ? (parseJson<GoalPlan | null>(row.plan_json, null) ?? null) : null,
    dialogue: parseJson<DialogueTurn[]>(row.dialogue_json, []),
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * @summary Crea un goal en estado 'draft'.
 */
export function createAgentGoal(tenantId: string, input: CreateGoalInput): AgentGoal {
  const id = randomUUID();
  db.prepare(
    `INSERT INTO agent_goals
       (id, tenant_id, title, description, objective, channels_json, constraints_json,
        tone, brand_context_ref, preset, status, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`
  ).run(
    id,
    tenantId,
    input.title,
    input.description ?? '',
    input.objective ?? '',
    JSON.stringify(input.channels ?? []),
    JSON.stringify(input.constraints ?? {}),
    input.tone ?? null,
    input.brand_context_ref ?? null,
    input.preset ?? 'equilibrado',
    input.created_by ?? null
  );
  return getAgentGoal(tenantId, id)!;
}

/**
 * @summary Trae un goal del tenant (null si no existe o es de otro tenant).
 */
export function getAgentGoal(tenantId: string, id: string): AgentGoal | null {
  const row = db.prepare(`SELECT * FROM agent_goals WHERE id = ? AND tenant_id = ?`).get(id, tenantId) as
    | GoalRow
    | undefined;
  return row ? rowToGoal(row) : null;
}

const PATCH_COLUMNS: Record<keyof UpdateGoalPatch, string> = {
  title: 'title',
  description: 'description',
  objective: 'objective',
  channels: 'channels_json',
  constraints: 'constraints_json',
  tone: 'tone',
  brand_context_ref: 'brand_context_ref',
  preset: 'preset',
  status: 'status',
  plan: 'plan_json',
  dialogue: 'dialogue_json',
};

/**
 * @summary Actualiza campos del goal. Los JSON se serializan aca; updated_at
 * lo pisa SQLite. Devuelve el goal actualizado o null si no existe.
 */
export function updateAgentGoal(tenantId: string, id: string, patch: UpdateGoalPatch): AgentGoal | null {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, column] of Object.entries(PATCH_COLUMNS) as [keyof UpdateGoalPatch, string][]) {
    const value = patch[key];
    if (value === undefined) continue;
    sets.push(`${column} = ?`);
    values.push(
      key === 'channels' || key === 'constraints' || key === 'plan' || key === 'dialogue'
        ? JSON.stringify(value)
        : value
    );
  }
  if (sets.length === 0) return getAgentGoal(tenantId, id);
  values.push(id, tenantId);
  const result = db
    .prepare(`UPDATE agent_goals SET ${sets.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND tenant_id = ?`)
    .run(...(values as never[]));
  if (result.changes === 0) return null;
  return getAgentGoal(tenantId, id);
}

/**
 * @summary Lista goals del tenant, opcionalmente filtrados por status.
 */
export function listAgentGoals(tenantId: string, status?: AgentGoalStatus): AgentGoal[] {
  const rows = (
    status
      ? db
          .prepare(`SELECT * FROM agent_goals WHERE tenant_id = ? AND status = ? ORDER BY created_at DESC`)
          .all(tenantId, status)
      : db.prepare(`SELECT * FROM agent_goals WHERE tenant_id = ? ORDER BY created_at DESC`).all(tenantId)
  ) as unknown as GoalRow[];
  return rows.map(rowToGoal);
}

/**
 * @summary Agrega un turno al dialogo del goal (append-only).
 */
export function appendGoalDialogue(tenantId: string, id: string, turn: Omit<DialogueTurn, 'at'>): AgentGoal | null {
  const goal = getAgentGoal(tenantId, id);
  if (!goal) return null;
  const dialogue: DialogueTurn[] = [
    ...goal.dialogue,
    { ...turn, at: new Date().toISOString() },
  ];
  return updateAgentGoal(tenantId, id, { dialogue });
}

// ============================================================================
// Handoff: tool tipada que transfiere control con routing condicional (CW-92)
// ============================================================================

/**
 * @summary Schema de la request del handoff: la tool tipada del contrato.
 * @description handoff_to identifica el destino (rol, agente o sub-goal) y es
 * el valor de rama que habilita a los hijos con `when` igual. payload es un
 * objeto libre con el contexto que se le pasa al destino.
 */
export const handoffRequestSchema = z.object({
  handoff_to: z.string().min(1),
  payload: z.record(z.string(), z.unknown()).optional(),
});

export type HandoffRequest = z.infer<typeof handoffRequestSchema>;

/**
 * @summary Factory del executor de handoff para el orchestrator v2.
 * @description Valida la request contra handoffRequestSchema (un handoff mal
 * formado nunca se ejecuta: falla el nodo con error descriptivo), emite el
 * evento agentic.handoff del contrato y completa el nodo con
 * value = { branch: handoff_to } para que el routing condicional de los hijos
 * con `when` funcione sobre el log de eventos.
 */
export function makeHandoffExecutor(): V2NodeExecutor {
  return async (ctx) => {
    const parsed = handoffRequestSchema.safeParse({
      handoff_to: ctx.config.handoff_to,
      payload: ctx.config.payload,
    });
    if (!parsed.success) {
      return {
        ok: false,
        error: `Handoff inválido: ${formatIssues(parsed.error).join('; ')}`,
      };
    }
    appendWorkflowEvent(
      ctx.runId,
      ctx.tenantId,
      'agentic.handoff',
      {
        run_id: ctx.runId,
        node_id: ctx.nodeId,
        handoff_to: parsed.data.handoff_to,
        payload: parsed.data.payload ?? {},
      },
      `${ctx.runId}:${ctx.nodeId}:${ctx.attempt}:handoff`
    );
    return { ok: true, value: { branch: parsed.data.handoff_to } };
  };
}

// ============================================================================
// Concurrencia de goals: limite configurable + cola FIFO (CW-92, slice 2)
// ============================================================================

/**
 * @summary Tope de goals en estado 'active' por tenant.
 * @description Configurable por env AGENT_GOALS_MAX_CONCURRENT (default 2).
 * El env invalido o ausente cae al default: nunca se prende solo.
 */
export function goalsMaxConcurrent(): number {
  const raw = Number(process.env.AGENT_GOALS_MAX_CONCURRENT || 0);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 2;
}

/**
 * @summary Cantidad de goals del tenant corriendo (status 'active').
 */
export function countActiveGoals(tenantId: string): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM agent_goals WHERE tenant_id = ? AND status = 'active'`)
    .get(tenantId) as { n: number };
  return row.n;
}

/**
 * @summary Pide cupo de ejecucion para un goal.
 * @returns 'active' si arranca ahora; 'queued' si entro a la cola FIFO;
 * null si el goal no existe. Idempotente: un goal ya activo o encolado
 * devuelve su estado actual sin tocar nada.
 */
export function requestGoalExecution(tenantId: string, goalId: string): 'active' | 'queued' | null {
  const goal = getAgentGoal(tenantId, goalId);
  if (!goal) return null;
  if (goal.status === 'active' || goal.status === 'queued') return goal.status;
  if (countActiveGoals(tenantId) < goalsMaxConcurrent()) {
    updateAgentGoal(tenantId, goalId, { status: 'active' });
    return 'active';
  }
  updateAgentGoal(tenantId, goalId, { status: 'queued' });
  return 'queued';
}

/**
 * @summary Promueve el goal encolado mas viejo del tenant si hay cupo.
 * @returns El goal promovido o null si no habia cola o no hay cupo.
 */
export function promoteNextQueuedGoal(tenantId: string): AgentGoal | null {
  if (countActiveGoals(tenantId) >= goalsMaxConcurrent()) return null;
  const row = db
    .prepare(
      `SELECT id FROM agent_goals WHERE tenant_id = ? AND status = 'queued' ORDER BY created_at ASC LIMIT 1`
    )
    .get(tenantId) as { id: string } | undefined;
  if (!row) return null;
  return updateAgentGoal(tenantId, row.id, { status: 'active' });
}

/**
 * @summary Hook de cierre de corrida: marca el goal como done y promueve al
 * siguiente de la cola (si hay cupo).
 * @returns El goal promovido o null.
 * @description Si el goal ya fue pausado por el humano o por presupuesto, no
 * lo pisa: solo 'active'/'queued' pasan a 'done'.
 */
export function onGoalRunFinished(tenantId: string, goalId: string): AgentGoal | null {
  const goal = getAgentGoal(tenantId, goalId);
  if (!goal) return null;
  if (goal.status === 'active' || goal.status === 'queued') {
    updateAgentGoal(tenantId, goalId, { status: 'done' });
  }
  return promoteNextQueuedGoal(tenantId);
}
