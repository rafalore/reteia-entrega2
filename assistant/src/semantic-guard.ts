/**
 * @file semantic-guard.ts
 * @brief CW-160: composite semantic guard — runs the configured layers
 * (D9 PromptGuard local, D10 Llama-Guard LLM, plus the legacy HTTP second
 * verdict) in parallel and reduces their verdicts to one block/allow call.
 *
 * @description
 * Blocking rule: at least one 'enforce' layer voting 'unsafe', OR fail-closed
 * mode with at least one layer in 'error'. 'audit' layers never block — they
 * only emit `guard_semantic_audit` security-log events (one per layer report
 * that is audit-mode or non-safe). Errors console.warn and honor
 * GUARD_FAIL_CLOSED (default false = fail-open).
 *
 * The 'http' layer (legacy ASSISTANT_GUARD_SECOND_VERDICT_URL) is resolved
 * through a classifier injected by guard.ts at module load, avoiding a
 * circular import.
 *
 * Related files:
 *   - `promptguard.ts`, `llm-guard.ts`: the two semantic engines.
 *   - `guard.ts`: default composite classifier + runGuardTest().
 *   - `security-log.ts`: audit trail.
 */

import { resolveGuardSemanticConfig, type GuardMode } from './config';
import { logSecurityEvent } from './security-log';
import { promptGuardInfer } from './promptguard';
import { llmGuardVerdict } from './llm-guard';

export type SemanticVerdict = 'safe' | 'unsafe' | 'error';

export interface SemanticLayer {
  /** Layer id: 'promptguard' | 'llm-guard' | 'http'. */
  name: string;
  mode: GuardMode;
}

export interface LayerReport {
  layer: string;
  mode: GuardMode;
  verdict: SemanticVerdict;
  latencyMs: number;
}

export interface SemanticDecision {
  block: boolean;
  reports: LayerReport[];
}

/** Injected by guard.ts: classifies via the legacy HTTP second-verdict endpoint. */
let httpLayerClassify: ((text: string) => Promise<string>) | null = null;

export function __setHttpLayerClassifier(fn: ((text: string) => Promise<string>) | null): void {
  httpLayerClassify = fn;
}

async function runLayer(text: string, layer: SemanticLayer): Promise<SemanticVerdict> {
  try {
    if (layer.name === 'promptguard') {
      const r = await promptGuardInfer(text);
      return r.verdict === 'malicious' ? 'unsafe' : 'safe';
    }
    if (layer.name === 'llm-guard') {
      return await llmGuardVerdict(text, resolveGuardSemanticConfig());
    }
    if (layer.name === 'http') {
      if (!httpLayerClassify) return 'error';
      const v = await httpLayerClassify(text);
      return v === 'block' ? 'unsafe' : 'safe';
    }
    return 'error';
  } catch (err) {
    console.warn(`[semantic-guard] layer ${layer.name} error: ${(err as Error).message}`);
    return 'error';
  }
}

/**
 * Evaluate every active layer in parallel. `layers` with mode 'off' are
 * skipped. Never throws.
 */
export async function evaluateSemanticLayers(
  text: string,
  layers: SemanticLayer[],
  sessionId?: string,
): Promise<SemanticDecision> {
  const active = layers.filter((l) => l.mode !== 'off');
  if (active.length === 0) return { block: false, reports: [] };

  const failClosed = resolveGuardSemanticConfig().failClosed;
  const reports: LayerReport[] = await Promise.all(
    active.map(async (layer) => {
      const start = Date.now();
      const verdict = await runLayer(text, layer);
      return { layer: layer.name, mode: layer.mode, verdict, latencyMs: Date.now() - start };
    }),
  );

  for (const r of reports) {
    // Audit trail: every audit-mode verdict, plus any non-safe verdict from
    // enforce layers (the block itself is logged by the caller as
    // prompt_injection; this records the layer-level evidence).
    if (r.mode === 'audit' || r.verdict !== 'safe') {
      void logSecurityEvent({
        type: 'guard_semantic_audit',
        sessionId,
        snippet: `layer=${r.layer} mode=${r.mode} verdict=${r.verdict} latencyMs=${r.latencyMs}`,
      });
    }
  }

  const block =
    reports.some((r) => r.mode === 'enforce' && r.verdict === 'unsafe') ||
    (failClosed && reports.some((r) => r.verdict === 'error'));
  return { block, reports };
}

/** Layers configured via GUARD_* env vars (http layer is appended by guard.ts). */
export function defaultSemanticLayers(): SemanticLayer[] {
  const cfg = resolveGuardSemanticConfig();
  const layers: SemanticLayer[] = [];
  if (cfg.promptGuardMode !== 'off') layers.push({ name: 'promptguard', mode: cfg.promptGuardMode });
  if (cfg.llmMode !== 'off') layers.push({ name: 'llm-guard', mode: cfg.llmMode });
  return layers;
}

/**
 * Ingestion/query-time semantic check for RAG chunks. Returns true when the
 * composite decision BLOCKS the chunk. Fast no-op (false) when no layer is
 * configured.
 */
export async function scanRagChunkSemantic(content: string): Promise<boolean> {
  const layers = defaultSemanticLayers();
  if (layers.length === 0) return false;
  const decision = await evaluateSemanticLayers(content.slice(0, 2000), layers);
  return decision.block;
}
