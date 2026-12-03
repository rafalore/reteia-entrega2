/**
 * evals.ts - AI evaluations: golden set + LLM judge with rubric + pass^k.
 *
 * Phase 2.2 of the SOTA course workflow (docs/workflows/sota-course-workflow.md,
 * CW-198). A golden set case is a generation brief for a channel plus
 * free-text expectations. runGoldenSet generates k outputs per case with an
 * injectable channel-generation seam (default: a plain LLM call with the
 * brief), judges each one with an injectable LLM-judge seam (default:
 * chatWithSchema from src/llm.ts with the rubric schema below), persists one
 * evals_runs row per attempt and reports pass^k with a strict criterion: a
 * case passes only when ALL k runs PASS (one failure sinks the case).
 *
 * Every persisted row carries the tenant_id of its case (absolute isolation).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Database } from 'bun:sqlite';
import { db as defaultDb } from './db';
import { insertEvalsRun, type EvalsCaseRow } from './evals-store';
import { generateContent, chatWithSchema } from './llm';

/**
 * Closed set of channels a golden set case can target. Kept in sync with the
 * channels used across the repo (GOAL_CHANNELS in views.ts, the connect
 * wizards and the omnichannel composer). Routes render a <select> from this
 * list so free text never reaches the table.
 */
export const EVAL_CHANNELS = [
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'x', label: 'X (Twitter)' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'bluesky', label: 'Bluesky' },
  { id: 'threads', label: 'Threads' },
  { id: 'mastodon', label: 'Mastodon' },
  { id: 'blog', label: 'Blog del sitio' },
  { id: 'email', label: 'Email' },
  { id: 'whatsapp', label: 'WhatsApp' },
] as const;

export type EvalChannelId = (typeof EVAL_CHANNELS)[number]['id'];

/** True when the id belongs to the closed channel set. */
export function isEvalChannel(id: string): boolean {
  return EVAL_CHANNELS.some((c) => c.id === id);
}

/** Human label for a channel id (falls back to the raw id). */
export function evalChannelLabel(id: string): string {
  return EVAL_CHANNELS.find((c) => c.id === id)?.label ?? id;
}

/** Normalized judge output. */
export interface EvalJudgeVerdict {
  /** Rubric score in [0, 1]. */
  score: number;
  /** Strict fold: anything other than 'PASS' becomes 'FAIL'. */
  verdict: 'PASS' | 'FAIL';
  reasons: string[];
}

/** A golden set case as accepted by runGoldenSet (store rows qualify). */
export interface EvalsCaseLike {
  id: number;
  channel: string;
  brief: string;
  /** Free-text expectations (one per line is the UI convention). */
  expectations?: string | null;
  /** Owning tenant; falls back to runGoldenSet's tenantId when absent. */
  tenant_id?: string | null;
}

/**
 * Generation seam: produce one output for a case. `attempt` is 0-based.
 * Default: a plain LLM call with the brief. Injected by tests and by routes.
 */
export type EvalGenerateFn = (input: {
  channel: string;
  brief: string;
  expectations: string;
  attempt: number;
}) => Promise<{ text: string; model?: string }>;

/**
 * Judge seam: score one generated output against the case expectations.
 * Default: chatWithSchema with the rubric schema. Injected by tests/routes.
 */
export type EvalJudgeFn = (input: {
  channel: string;
  brief: string;
  expectations: string;
  output: string;
}) => Promise<EvalJudgeVerdict>;

/** Strict schema for the judge call (score 0-1 + PASS|FAIL + reasons). */
export const JUDGE_SCHEMA = {
  type: 'object',
  required: ['score', 'verdict', 'reasons'],
  properties: {
    score: { type: 'number' },
    verdict: { type: 'string', enum: ['PASS', 'FAIL'] },
    reasons: { type: 'array', items: { type: 'string' } },
  },
} as const;

/** Clamp/fold raw judge data into a clean EvalJudgeVerdict. */
export function normalizeJudgeVerdict(raw: unknown): EvalJudgeVerdict {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const scoreNum = typeof obj.score === 'number' && Number.isFinite(obj.score) ? obj.score : 0;
  const score = Math.min(1, Math.max(0, scoreNum));
  const reasons = Array.isArray(obj.reasons)
    ? obj.reasons.filter((r): r is string => typeof r === 'string').slice(0, 10)
    : [];
  return { score, verdict: obj.verdict === 'PASS' ? 'PASS' : 'FAIL', reasons };
}

/** Per-attempt detail kept in memory (every attempt is also persisted). */
export interface EvalRunDetail {
  attempt: number;
  output: string;
  model: string;
  score: number;
  verdict: 'PASS' | 'FAIL';
  reasons: string[];
  /** Present when the generation or the judge threw. */
  error?: string;
}

/** Per-case summary: pass^k (strict), score stats and the run details. */
export interface EvalCaseSummary {
  caseId: number;
  channel: string;
  runs: number;
  passCount: number;
  /** Strict pass^k: true only when every one of the k runs passed. */
  passK: boolean;
  passRate: number;
  avgScore: number;
  minScore: number;
  maxScore: number;
  details: EvalRunDetail[];
}

/** Whole-run summary returned by runGoldenSet. */
export interface GoldenSetSummary {
  tenantId: string;
  k: number;
  ranAt: string;
  cases: EvalCaseSummary[];
  totals: {
    cases: number;
    runs: number;
    passedCases: number;
    passRate: number;
    avgScore: number;
  };
}

export interface RunGoldenSetOptions {
  /** Database override (tests); defaults to the module connection. */
  db?: Database;
  /** Owning tenant for cases that do not carry their own tenant_id. */
  tenantId: string;
  cases: EvalsCaseLike[];
  /** Attempts per case (clamped 1..10, default 5). */
  k?: number;
  generate?: EvalGenerateFn;
  judge?: EvalJudgeFn;
}

const MAX_OUTPUT_IN_JUDGE_JSON = 2000;

function buildGenerationPrompt(channel: string, brief: string): string {
  return [
    `Escribí una publicación para ${evalChannelLabel(channel)} según este pedido:`,
    '',
    brief,
    '',
    'Respondé únicamente con el texto de la publicación, sin explicaciones.',
  ].join('\n');
}

/** Default generation seam: one plain LLM call with the case brief. */
async function defaultGenerate(input: { channel: string; brief: string }): Promise<{ text: string; model?: string }> {
  const result = await generateContent({
    prompt: buildGenerationPrompt(input.channel, input.brief),
    maxTokens: 800,
    temperature: 0.7,
  });
  if (!result.success) {
    throw new Error(result.error || 'la generación falló');
  }
  return { text: result.text, model: result.model };
}

function buildJudgePrompt(input: { channel: string; brief: string; expectations: string; output: string }): string {
  const expectations = input.expectations.trim()
    || '(sin expectativas explícitas: evaluá que el texto sirva para el pedido y para el canal)';
  return [
    'Sos el juez de calidad de los textos que genera la IA del panel de redes.',
    '',
    `Pedido del caso (canal: ${evalChannelLabel(input.channel)}):`,
    '"""',
    input.brief,
    '"""',
    '',
    'Expectativas (lo que la respuesta debería cumplir):',
    '"""',
    expectations,
    '"""',
    '',
    'Respuesta generada:',
    '"""',
    input.output,
    '"""',
    '',
    'Puntuá la respuesta contra las expectativas con esta rúbrica:',
    '- score: número entre 0 y 1 (1 = cumple todo; 0 = no sirve).',
    '- verdict: "PASS" solo si el texto cumple todas las expectativas principales y está listo para usarse; si no, "FAIL".',
    '- reasons: lista corta (de 1 a 5 ítems) que justifique el puntaje, en español simple.',
  ].join('\n');
}

/** Default judge seam: chatWithSchema with the rubric schema (deterministic). */
async function defaultJudge(input: { channel: string; brief: string; expectations: string; output: string }): Promise<EvalJudgeVerdict> {
  const { data } = await chatWithSchema({
    prompt: buildJudgePrompt(input),
    schema: JUDGE_SCHEMA as unknown as Record<string, unknown>,
    temperature: 0,
    maxTokens: 800,
  });
  return normalizeJudgeVerdict(data);
}

/**
 * runGoldenSet - Execute the golden set for a tenant.
 *
 * For each case: generate k outputs, judge each one, persist one evals_runs
 * row per attempt (tenant_id from the case, absolute isolation) and aggregate
 * pass^k with the strict criterion (all k runs must PASS). Generation or
 * judge failures degrade to a persisted FAIL run so the count per case is
 * always exactly k.
 *
 * @param opts - db/tenantId/cases/k plus injectable generate/judge seams.
 * @returns The full summary (also persisted per-attempt in evals_runs).
 */
export async function runGoldenSet(opts: RunGoldenSetOptions): Promise<GoldenSetSummary> {
  const database = opts.db ?? defaultDb;
  const k = Math.min(10, Math.max(1, Math.floor(opts.k ?? 5)));
  const generate = opts.generate ?? defaultGenerate;
  const judge = opts.judge ?? defaultJudge;
  const summaries: EvalCaseSummary[] = [];

  for (const evalCase of opts.cases) {
    const expectations = (evalCase.expectations ?? '').trim();
    const details: EvalRunDetail[] = [];

    for (let attempt = 0; attempt < k; attempt++) {
      let output = '';
      let model = 'unknown';
      let verdict: EvalJudgeVerdict;
      let error: string | undefined;

      try {
        const generated = await generate({
          channel: evalCase.channel,
          brief: evalCase.brief,
          expectations,
          attempt,
        });
        output = generated.text;
        if (generated.model) model = generated.model;
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }

      if (error) {
        verdict = { score: 0, verdict: 'FAIL', reasons: [`la generación falló: ${error}`] };
      } else {
        try {
          verdict = normalizeJudgeVerdict(
            await judge({ channel: evalCase.channel, brief: evalCase.brief, expectations, output }),
          );
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
          verdict = { score: 0, verdict: 'FAIL', reasons: [`el juez falló: ${error}`] };
        }
      }

      details.push({ attempt, output, model, score: verdict.score, verdict: verdict.verdict, reasons: verdict.reasons, error });

      // Persist every attempt, scoped by the case tenant (never cross-tenant).
      insertEvalsRun(
        database,
        evalCase.tenant_id ?? opts.tenantId,
        evalCase.id,
        model,
        verdict.score,
        verdict.verdict,
        JSON.stringify({
          reasons: verdict.reasons,
          output: output.slice(0, MAX_OUTPUT_IN_JUDGE_JSON),
          ...(error ? { error } : {}),
        }),
      );
    }

    const passCount = details.filter((d) => d.verdict === 'PASS').length;
    const scores = details.map((d) => d.score);
    summaries.push({
      caseId: evalCase.id,
      channel: evalCase.channel,
      runs: details.length,
      passCount,
      // pass^k estricto: una sola corrida en FAIL hunde el caso.
      passK: details.length > 0 && passCount === details.length,
      passRate: details.length ? passCount / details.length : 0,
      avgScore: scores.reduce((a, b) => a + b, 0) / (scores.length || 1),
      minScore: scores.length ? Math.min(...scores) : 0,
      maxScore: scores.length ? Math.max(...scores) : 0,
      details,
    });
  }

  const totalRuns = summaries.reduce((a, s) => a + s.runs, 0);
  const passedCases = summaries.filter((s) => s.passK).length;
  const avgScore = summaries.length
    ? summaries.reduce((a, s) => a + s.avgScore, 0) / summaries.length
    : 0;

  return {
    tenantId: opts.tenantId,
    k,
    ranAt: new Date().toISOString(),
    cases: summaries,
    totals: {
      cases: summaries.length,
      runs: totalRuns,
      passedCases,
      passRate: summaries.length ? passedCases / summaries.length : 0,
      avgScore,
    },
  };
}

/** Per-case movement between two runs of the same golden set. */
export interface EvalCaseMovement {
  caseId: number;
  channel: string;
  before: { passK: boolean; avgScore: number };
  after: { passK: boolean; avgScore: number };
}

/** Result of comparing two golden set runs (regression analysis). */
export interface EvalsRunComparison {
  scoreDelta: number;
  passKDelta: number;
  improved: EvalCaseMovement[];
  regressed: EvalCaseMovement[];
  gainedPassK: number[];
  lostPassK: number[];
}

/**
 * compareRuns - Simple regression analysis between two runGoldenSet summaries.
 *
 * Matches cases by id. A case "improved" when its avgScore went up and
 * "regressed" when it went down; gainedPassK / lostPassK track strict pass^k
 * flips in each direction.
 */
export function compareRuns(before: GoldenSetSummary, after: GoldenSetSummary): EvalsRunComparison {
  const beforeByCase = new Map(before.cases.map((c) => [c.caseId, c]));
  const improved: EvalCaseMovement[] = [];
  const regressed: EvalCaseMovement[] = [];
  const gainedPassK: number[] = [];
  const lostPassK: number[] = [];

  for (const afterCase of after.cases) {
    const beforeCase = beforeByCase.get(afterCase.caseId);
    if (!beforeCase) continue;
    const movement: EvalCaseMovement = {
      caseId: afterCase.caseId,
      channel: afterCase.channel,
      before: { passK: beforeCase.passK, avgScore: beforeCase.avgScore },
      after: { passK: afterCase.passK, avgScore: afterCase.avgScore },
    };
    if (afterCase.avgScore > beforeCase.avgScore) improved.push(movement);
    if (afterCase.avgScore < beforeCase.avgScore) regressed.push(movement);
    if (afterCase.passK && !beforeCase.passK) gainedPassK.push(afterCase.caseId);
    if (!afterCase.passK && beforeCase.passK) lostPassK.push(afterCase.caseId);
  }

  return {
    scoreDelta: after.totals.avgScore - before.totals.avgScore,
    passKDelta: after.totals.passedCases - before.totals.passedCases,
    improved,
    regressed,
    gainedPassK,
    lostPassK,
  };
}

// Re-exported so routes/tests import everything evals-related from one place.
export type { EvalsCaseRow };
