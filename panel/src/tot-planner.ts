/**
 * tot-planner.ts - Tree-of-Thoughts con poda heurística para la planificación
 * del supervisor (fase 3 del SOTA course workflow,
 * docs/workflows/sota-course-workflow.md, pieza #6 "ToT con poda").
 *
 * En vez de pedirle al LLM UN plan y validarlo (planner actual de goals.ts),
 * se le piden k alternativas por nivel (branching), cada rama se puntúa con
 * una heurística determinista (costo estimado por tipo de paso, cantidad de
 * pasos, riesgo por tipo de herramienta) y se podan las que quedan bajo el
 * umbral tau. Si todas se podan, gana la de mayor score (nunca se devuelve
 * vacío). Solo la mejor rama se profundiza un nivel más (maxDepth).
 *
 * El resultado incluye la traza completa de podas para explicabilidad
 * (destino previsto: paso informativo del AG-UI monitor; ver TODO en
 * src/agents/goals.ts).
 *
 * Hard rules heredados del contrato §9 / CW-103: ninguna alternativa que no
 * valide contra goalPlanSchema, con goal_id del goal o con nodo publish cuando
 * el goal declara canales llega a competir; si el LLM rompe el schema o tira,
 * planAlternatives lanza y el caller (goals.ts) hace fallback al planner
 * actual.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { chatWithSchema } from './llm';
import { goalPlanSchema, type GoalPlan } from './agents/goals';

// NOTE: circular import goals.ts <-> tot-planner.ts on purpose (mirrors the
// feature-flag wiring): both modules only touch each other's bindings inside
// function bodies, never at module-evaluation time, so ESM live bindings are
// safe in either load order.

// ============================================================================
// Heurística determinista de scoring
// ============================================================================

/**
 * @summary Estimated token/cost weight per business step type. Video and image
 * generation dominate; gates and waits are nearly free.
 */
export const STEP_COST: Record<string, number> = {
  generate_text: 1.0,
  generate_image: 2.0,
  generate_video: 3.5,
  critic: 0.8,
  approval_gate: 0.2,
  publish: 0.3,
  tool_mcp: 1.2,
  fetch_rss: 0.5,
  wait_until: 0.1,
  report: 0.7,
  handoff: 0.4,
};

/**
 * @summary Risk weight per step type: external tools, handoffs and fetches can
 * fail or act outside the panel; generation steps are comparatively safe.
 */
export const STEP_RISK: Record<string, number> = {
  generate_text: 0.1,
  generate_image: 0.15,
  generate_video: 0.25,
  critic: 0.05,
  approval_gate: 0.05,
  publish: 0.2,
  tool_mcp: 0.6,
  fetch_rss: 0.3,
  wait_until: 0.0,
  report: 0.05,
  handoff: 0.5,
};

const DEFAULT_COST = 1.0;
const DEFAULT_RISK = 0.3;

/**
 * @summary Deterministic plan score in (0, 1].
 * @description score = 1 / (1 + 0.06 * costoTotal + 0.12 * riesgoPromedio +
 * 0.04 * (pasos - 1)). More steps, pricier steps or riskier steps all lower
 * the score monotonically. Unknown step types fall back to conservative
 * defaults. An empty plan scores 0 (and is rejected upstream by the schema).
 */
export function scorePlan(steps: ReadonlyArray<{ type: string }>): number {
  if (steps.length === 0) return 0;
  let cost = 0;
  let risk = 0;
  for (const step of steps) {
    cost += STEP_COST[step.type] ?? DEFAULT_COST;
    risk += STEP_RISK[step.type] ?? DEFAULT_RISK;
  }
  const n = steps.length;
  const burden = 0.06 * cost + 0.12 * (risk / n) + 0.04 * (n - 1);
  const score = 1 / (1 + burden);
  return Math.round(Math.max(0, Math.min(1, score)) * 1000) / 1000;
}

// ============================================================================
// Poda por umbral
// ============================================================================

/**
 * @summary A scored plan branch.
 */
export interface ScoredPlan {
  plan: GoalPlan;
  score: number;
}

/**
 * @summary A branch removed by pruning, with its score and the reason (for
 * the explainability trace).
 */
export interface PrunedBranch {
  plan: GoalPlan;
  score: number;
  reason: string;
}

/**
 * @summary Splits scored branches by threshold: score >= threshold is kept,
 * score < threshold is pruned. Pure; never returns an empty `kept` decision
 * by itself — the caller rescues the best branch when kept is empty.
 */
export function pruneBranches(
  scored: ReadonlyArray<ScoredPlan>,
  threshold: number
): { kept: ScoredPlan[]; pruned: PrunedBranch[] } {
  const kept: ScoredPlan[] = [];
  const pruned: PrunedBranch[] = [];
  for (const branch of scored) {
    if (branch.score >= threshold) {
      kept.push(branch);
    } else {
      pruned.push({
        plan: branch.plan,
        score: branch.score,
        reason: `score ${branch.score} < umbral ${threshold}`,
      });
    }
  }
  return { kept, pruned };
}

// ============================================================================
// Tree-of-Thoughts con poda
// ============================================================================

/**
 * @summary Goal shape the ToT planner needs (structurally compatible with
 * GoalDraft in agents/goals.ts, without lifecycle state).
 */
export interface TotGoalDraft {
  id: string;
  title: string;
  description: string;
  objective: string;
  channels: string[];
  constraints: Record<string, unknown>;
  tone?: string | null;
}

/**
 * @summary Extra planning context (dialogue turns, lessons, etc.). Free-form
 * and optional; serialized into the prompt when present.
 */
export type TotPlanContext = Record<string, unknown>;

/**
 * @summary Injectable LLM seam: prompt + system in, parsed payload out.
 * @description The default wraps chatWithSchema (CW-195, guaranteed structured
 * output) and returns the validated `data`. Tests inject a deterministic
 * double returning `{ plans: [...] }` directly, or a throwing function to
 * exercise the fallback.
 */
export type TotLlmFn = (prompt: string, system: string) => Promise<unknown>;

/**
 * @summary One explainability entry: what the ToT did at each level.
 */
export interface TotTraceEntry {
  depth: number;
  event: 'generate' | 'invalid' | 'score' | 'prune' | 'keep' | 'select' | 'refine';
  /** Short plan fingerprint (step count + types). */
  planSummary: string;
  score?: number;
  detail: string;
}

/**
 * @summary Full ToT result: winning plan + pruned branches + trace.
 */
export interface TotPlanResult {
  winner: GoalPlan;
  pruned: PrunedBranch[];
  trace: TotTraceEntry[];
}

export interface PlanAlternativesOptions {
  /** Alternatives requested per level (default 3). */
  branching?: number;
  /** Expansion levels: 1 = only the initial fan-out (default 2). */
  maxDepth?: number;
  /** Pruning threshold in [0, 1] (default 0.6). */
  threshold?: number;
  /** Injectable LLM (default: chatWithSchema wrapper). */
  llm?: TotLlmFn;
}

/**
 * @summary JSON schema for the alternatives call: a list of full plans. The
 * heavy validation (dupe ids, cycles, critic checklist, publish gate) is done
 * afterwards with goalPlanSchema; this schema only guarantees the envelope.
 */
const ALTERNATIVES_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['plans'],
  properties: {
    plans: {
      type: 'array',
      items: {
        type: 'object',
        required: ['goal_id', 'nodes'],
        properties: {
          goal_id: { type: 'string' },
          nodes: { type: 'array', items: { type: 'object' } },
        },
      },
    },
  },
};

const TOT_SYSTEM = [
  'Sos el planner del runtime agentico de un panel de marketing.',
  'Tu unica tarea es devolver UN objeto JSON valido con VARIAS alternativas de plan (un arbol de opciones) para cumplir el objetivo que te pasa el usuario.',
  'Respondes SOLO con el JSON: sin prosa, sin bloques de codigo, sin markdown.',
  'El JSON debe respetar exactamente esta forma:',
  '{"plans":[{"goal_id":"<id del goal>","nodes":[{"id":"<slug unico>","type":"<tipo>","depends_on":["<ids>"],"config":{...}}]}, ...]}',
  'Catalogo de tipos: generate_text | generate_image | generate_video | critic | approval_gate | publish | tool_mcp | fetch_rss | wait_until | report | handoff.',
  'Reglas duras (igual que el planner estandar):',
  '- Todo plan que publica contenido termina en un nodo "publish" (gate humano obligatorio).',
  '- Usa "approval_gate" antes de pasos sensibles o irreversibles.',
  '- Usa "critic" con checklist (3 a 6 items concretos) despues de generar copy o piezas visuales.',
  '- generate_text/image/video llevan "inputs" de negocio (tema, tono, cantidad).',
  '- maximo 8 nodos por plan. depends_on solo referencia ids del mismo plan y no forma ciclos.',
  '- Cada alternativa debe ser un plan COMPLETO y distinto (varia cantidad de pasos, herramientas y riesgo: una conservadora, una intermedia, una agresiva).',
].join('\n');

function buildAlternativesPrompt(
  goal: TotGoalDraft,
  context: TotPlanContext,
  branching: number,
  parent?: GoalPlan
): string {
  const lines = [
    `Goal id: ${goal.id}`,
    `Titulo: ${goal.title}`,
    `Descripcion: ${goal.description}`,
    `Objetivo: ${goal.objective}`,
    `Canales: ${goal.channels.join(', ') || '(sin definir)'}`,
    `Tono: ${goal.tone || '(sin definir)'}`,
    `Restricciones: ${JSON.stringify(goal.constraints)}`,
  ];
  const ctxEntries = Object.entries(context).filter(([, v]) => v !== undefined && v !== null);
  if (ctxEntries.length > 0) {
    lines.push(`Contexto extra: ${JSON.stringify(Object.fromEntries(ctxEntries))}`);
  }
  if (parent) {
    lines.push(
      '',
      'Ya tenes esta alternativa ganadora del nivel anterior. Devolve variantes MEJORADAS de la misma rama (mismo goal_id y mismo proposito general), no un plan de otro objetivo:',
      JSON.stringify(parent)
    );
  }
  lines.push('', `Devolve exactamente ${branching} alternativas en "plans".`);
  return lines.join('\n');
}

const defaultTotLlm: TotLlmFn = async (prompt, system) => {
  const { data } = await chatWithSchema({
    prompt,
    system,
    schema: ALTERNATIVES_SCHEMA,
    temperature: 0.3,
    maxTokens: 4000,
  });
  return data;
};

function planSummary(plan: GoalPlan): string {
  return `${plan.nodes.length} pasos [${plan.nodes.map((n) => n.type).join(', ')}]`;
}

/**
 * @summary Validates one raw candidate against the shared plan schema plus the
 * deterministic CW-103 rules (goal_id match, publish node when channels are
 * declared).
 * @returns The parsed plan (parsed.data: Zod defaults MATERIALIZED, e.g.
 * depends_on=[]) or the failure reason. Never returns the raw payload: using
 * it would leak unmaterialized defaults into planToGraph (crash at runtime).
 */
function validateCandidate(
  raw: unknown,
  goal: TotGoalDraft
): { ok: true; plan: GoalPlan } | { ok: false; reason: string } {
  const parsed = goalPlanSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`)
      .join('; ');
    return { ok: false, reason: `schema invalido (${issues})` };
  }
  if (parsed.data.goal_id !== goal.id) {
    return { ok: false, reason: `goal_id es "${parsed.data.goal_id}" pero debe ser "${goal.id}"` };
  }
  if (goal.channels.length > 0 && !parsed.data.nodes.some((n) => n.type === 'publish')) {
    return { ok: false, reason: 'falta nodo "publish" y el goal declara canales (gate humano obligatorio)' };
  }
  return { ok: true, plan: parsed.data };
}

/**
 * @summary Validates + scores a raw candidate list, recording invalid ones in
 * the trace. Returns only the valid, scored branches (always parsed.data).
 */
function scoreCandidates(
  raws: unknown[],
  goal: TotGoalDraft,
  depth: number,
  trace: TotTraceEntry[]
): ScoredPlan[] {
  const scored: ScoredPlan[] = [];
  raws.forEach((raw, i) => {
    const candidate = validateCandidate(raw, goal);
    if (!candidate.ok) {
      trace.push({
        depth,
        event: 'invalid',
        planSummary: `candidato #${i + 1}`,
        detail: candidate.reason,
      });
      return;
    }
    const score = scorePlan(candidate.plan.nodes);
    scored.push({ plan: candidate.plan, score });
    trace.push({ depth, event: 'score', planSummary: planSummary(candidate.plan), score, detail: 'válida' });
  });
  return scored;
}

/**
 * @summary Extracts the `plans` array from a raw LLM payload.
 * @throws When the envelope is broken (schema roto del LLM).
 */
function extractPlans(raw: unknown): unknown[] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('ToT: la respuesta del LLM no es un objeto');
  }
  const plans = (raw as { plans?: unknown }).plans;
  if (!Array.isArray(plans) || plans.length === 0) {
    throw new Error('ToT: la respuesta del LLM no trajo un array "plans" no vacío');
  }
  return plans;
}

/**
 * @summary Tree-of-Thoughts planning with heuristic pruning.
 * @description Level 0: asks the LLM for `branching` complete plan
 * alternatives; validates and deterministically scores each; prunes branches
 * under `threshold` (if all are pruned, the highest-score branch is rescued —
 * a plan is never empty). Levels 1..maxDepth-1: only the current best branch
 * is refined (a new fan-out of improved variants); the winner only changes if
 * a refined branch scores strictly better, so depth can never downgrade the
 * plan.
 * @throws When the LLM fails or no alternative validates (caller falls back
 * to the classic planner).
 */
export async function planAlternatives(
  goal: TotGoalDraft,
  context: TotPlanContext = {},
  opts: PlanAlternativesOptions = {}
): Promise<TotPlanResult> {
  const branching = Math.max(1, Math.floor(opts.branching ?? 3));
  const maxDepth = Math.max(1, Math.floor(opts.maxDepth ?? 2));
  const threshold = opts.threshold ?? 0.6;
  const llm = opts.llm ?? defaultTotLlm;
  const trace: TotTraceEntry[] = [];
  const pruned: PrunedBranch[] = [];

  // Nivel 0: fan-out de alternativas.
  const raw0 = await llm(buildAlternativesPrompt(goal, context, branching), TOT_SYSTEM);
  trace.push({ depth: 0, event: 'generate', planSummary: `${branching} alternativas`, detail: 'fan-out inicial' });
  const scored0 = scoreCandidates(extractPlans(raw0), goal, 0, trace);
  if (scored0.length === 0) {
    throw new Error('ToT: ninguna alternativa del LLM pasó la validación del plan');
  }
  const level0 = pruneBranches(scored0, threshold);
  pruned.push(...level0.pruned);
  let kept = level0.kept;
  for (const branch of level0.pruned) {
    trace.push({ depth: 0, event: 'prune', planSummary: planSummary(branch.plan), score: branch.score, detail: branch.reason });
  }
  for (const branch of kept) {
    trace.push({ depth: 0, event: 'keep', planSummary: planSummary(branch.plan), score: branch.score, detail: `>= umbral ${threshold}` });
  }
  if (kept.length === 0) {
    // Todas podadas: rescata la de mayor score (nunca devolver vacío).
    const best = maxBy(scored0, (b) => b.score)!;
    kept = [best];
    trace.push({
      depth: 0,
      event: 'select',
      planSummary: planSummary(best.plan),
      score: best.score,
      detail: 'todas las ramas bajo el umbral: gana la de mayor score',
    });
  }
  let winner = maxBy(kept, (b) => b.score)!;

  // Profundización: solo la mejor rama, un nivel por iteración.
  for (let depth = 1; depth < maxDepth; depth++) {
    const rawRefined = await llm(
      buildAlternativesPrompt(goal, context, branching, winner.plan),
      TOT_SYSTEM
    );
    trace.push({ depth, event: 'refine', planSummary: planSummary(winner.plan), score: winner.score, detail: `profundización de la mejor rama` });
    let refined: ScoredPlan[];
    try {
      refined = scoreCandidates(extractPlans(rawRefined), goal, depth, trace);
    } catch (err) {
      trace.push({ depth, event: 'invalid', planSummary: '(refinación)', detail: `refinación descartada: ${(err as Error).message}` });
      continue;
    }
    if (refined.length === 0) continue;
    const prunedRefined = pruneBranches(refined, threshold);
    pruned.push(...prunedRefined.pruned);
    for (const branch of prunedRefined.pruned) {
      trace.push({ depth, event: 'prune', planSummary: planSummary(branch.plan), score: branch.score, detail: branch.reason });
    }
    for (const branch of prunedRefined.kept) {
      trace.push({ depth, event: 'keep', planSummary: planSummary(branch.plan), score: branch.score, detail: `>= umbral ${threshold}` });
    }
    let bestRefined = prunedRefined.kept.length > 0
      ? maxBy(prunedRefined.kept, (b) => b.score)!
      : maxBy(refined, (b) => b.score)!;
    if (prunedRefined.kept.length === 0) {
      trace.push({ depth, event: 'select', planSummary: planSummary(bestRefined.plan), score: bestRefined.score, detail: 'refinaciones todas bajo el umbral: gana la de mayor score' });
    }
    // La profundización nunca degrada el plan ganador.
    if (bestRefined.score > winner.score) {
      winner = bestRefined;
      trace.push({ depth, event: 'select', planSummary: planSummary(winner.plan), score: winner.score, detail: 'la refinación mejora el score: nuevo ganador' });
    }
  }

  return { winner: winner.plan, pruned, trace };
}

function maxBy<T>(items: ReadonlyArray<T>, key: (item: T) => number): T | null {
  let best: T | null = null;
  for (const item of items) {
    if (best === null || key(item) > key(best)) best = item;
  }
  return best;
}
