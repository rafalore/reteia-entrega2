/**
 * agui-events.ts - Parser + run-state reducer for the agentic_events_v1 contract.
 *
 * Pure module (no DOM, no DB, no network): shared by the browser client
 * (bundled into public/agui-monitor.js) and by the server-side monitor tests.
 *
 * Contract: /mnt/mail/shared/contracts/agentic_events_v1.json (semver 1.0.0,
 * FROZEN, additive-only over the AG-UI baseline). Hard render rule:
 * "render OR ignore, never crash. Unknown event types must be skipped
 * silently." Every function here honours that: parsing failures and unknown
 * types never throw; they return null / leave the state untouched.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/**
 * agentic.* additive extension types from agentic_events_v1.json.
 */
export const AGENTIC_CONTRACT_TYPES = [
  'agentic.plan',
  'agentic.reflect',
  'agentic.replan',
  'agentic.abstain',
  'agentic.team',
  'agentic.handoff',
  'agentic.synthesis',
] as const;

/**
 * Baseline AG-UI event types the monitor renders. Everything else
 * (STATE_*, MESSAGES_SNAPSHOT, agentic.node_*, ...) is optional per the
 * contract and is skipped silently by applyAguiEvent().
 */
export const AGUI_BASELINE_TYPES = [
  'RUN_STARTED',
  'RUN_FINISHED',
  'RUN_ERROR',
  'TOOL_CALL_START',
  'TOOL_CALL_ARGS',
  'TOOL_CALL_END',
  'TEXT_MESSAGE_START',
  'TEXT_MESSAGE_CONTENT',
  'TEXT_MESSAGE_END',
  'REASONING_START',
  'REASONING_CONTENT',
  'REASONING_END',
] as const;

const KNOWN_TYPES = new Set<string>([...AGENTIC_CONTRACT_TYPES, ...AGUI_BASELINE_TYPES]);

/**
 * @summary A single parsed event: any JSON object with a non-empty string `type`.
 */
export interface AguiEvent {
  type: string;
  [key: string]: unknown;
}

/**
 * @summary Parses one wire line into an AguiEvent, or null when unusable.
 * @description Tolerates SSE `data:` framing. Broken JSON, non-object payloads
 * and missing `type` return null (caller skips the line, never crashes).
 * Unknown-but-valid event types ARE returned: the reducer decides to skip
 * them, per the contract's shell_render_rule.
 */
export function parseAguiEventLine(line: string): AguiEvent | null {
  if (typeof line !== 'string') return null;
  let body = line.trim();
  if (!body) return null;
  if (body.startsWith('data:')) body = body.slice(5).trimStart();
  if (!body || body.startsWith(':')) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const evt = parsed as Record<string, unknown>;
  if (typeof evt.type !== 'string' || evt.type.length === 0 || evt.type.length > 200) return null;
  return evt as AguiEvent;
}

/**
 * @summary True when the type is part of the contract (baseline or agentic.*).
 */
export function isKnownAguiEventType(type: string): boolean {
  return KNOWN_TYPES.has(type);
}

export type RunStatus = 'idle' | 'running' | 'finished' | 'error' | 'interrupted';

export interface PlanStep {
  stepId: string;
  title: string;
  dependsOn: string[];
  toolHint?: string;
}

export interface ToolCallEntry {
  id: string;
  name: string;
  args: string;
  status: 'running' | 'done' | 'error';
  result: string;
}

export interface ReflectEntry {
  verdict: string;
  cohensKappa: number | null;
  reasons: string[];
}

export interface ReplanEntry {
  attempt: number;
  delta: string;
}

export interface AbstainEntry {
  confidence: number | null;
  threshold: number | null;
  escalateTo: string;
}

export interface HandoffEntry {
  from: string;
  to: string;
  reason: string;
}

export interface TeamEntry {
  teamId: string;
  members: string[];
  maxMembers: number | null;
  maxHops: number | null;
  maxFanout: number | null;
}

export interface SynthesisEntry {
  runId: string;
  sources: string[];
  artifactRefs: string[];
  selfConsistencyN: number | null;
}

/**
 * @summary Renderable state of one agentic run, accumulated event by event.
 */
export interface AguiRunState {
  runId: string | null;
  status: RunStatus;
  startedAt: number | null;
  finishedAt: number | null;
  error: string | null;
  text: string;
  reasoning: string;
  plan: { planId: string; difficultyTier: string; steps: PlanStep[] } | null;
  toolCalls: ToolCallEntry[];
  reflects: ReflectEntry[];
  replans: ReplanEntry[];
  abstains: AbstainEntry[];
  team: TeamEntry | null;
  handoffs: HandoffEntry[];
  synthesis: SynthesisEntry | null;
  /** Total events applied (known types only); useful for debugging. */
  eventCount: number;
}

/**
 * @summary Stale-run timeout. Slightly above the contract hard cap
 * (latency_s = 45) so a healthy run is never flagged interrupted.
 */
export const DEFAULT_RUN_TIMEOUT_MS = 60_000;

export function createRunState(): AguiRunState {
  return {
    runId: null,
    status: 'idle',
    startedAt: null,
    finishedAt: null,
    error: null,
    text: '',
    reasoning: '',
    plan: null,
    toolCalls: [],
    reflects: [],
    replans: [],
    abstains: [],
    team: null,
    handoffs: [],
    synthesis: null,
    eventCount: 0,
  };
}

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return fallback;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function sanitizeSteps(v: unknown): PlanStep[] {
  if (!Array.isArray(v)) return [];
  const steps: PlanStep[] = [];
  for (const raw of v) {
    if (typeof raw !== 'object' || raw === null) continue;
    const s = raw as Record<string, unknown>;
    steps.push({
      stepId: str(s.step_id, `step-${steps.length + 1}`),
      title: str(s.title, '(sin título)'),
      dependsOn: strArray(s.depends_on),
      toolHint: typeof s.tool_hint === 'string' ? s.tool_hint : undefined,
    });
    if (steps.length >= 100) break; // defensive cap, contract max is 16
  }
  return steps;
}

function findToolCall(state: AguiRunState, id: string): ToolCallEntry | undefined {
  return state.toolCalls.find((tc) => tc.id === id);
}

/**
 * @summary Applies one event to the run state. NEVER throws.
 * @description Unknown event types are skipped silently (contract
 * shell_render_rule). Malformed payloads degrade to empty values instead of
 * crashing the render. The state object is mutated and returned for chaining.
 */
export function applyAguiEvent(state: AguiRunState, event: AguiEvent): AguiRunState {
  if (!event || typeof event.type !== 'string') return state;
  if (!isKnownAguiEventType(event.type)) return state; // skip silently

  switch (event.type) {
    case 'RUN_STARTED': {
      const runId = str(event.run_id) || str(event.runId) || state.runId;
      // A new run id resets the render surface of the previous one.
      if (state.runId && runId && state.runId !== runId) {
        const keepRunId = runId;
        Object.assign(state, createRunState(), { runId: keepRunId });
      }
      state.runId = runId || state.runId;
      state.status = 'running';
      if (state.startedAt === null) state.startedAt = Date.now();
      state.error = null;
      state.eventCount += 1;
      return state;
    }
    case 'RUN_FINISHED':
      state.status = 'finished';
      state.finishedAt = Date.now();
      state.eventCount += 1;
      return state;
    case 'RUN_ERROR':
      state.status = 'error';
      state.finishedAt = Date.now();
      state.error = str(event.message) || str(event.error) || 'Error desconocido';
      state.eventCount += 1;
      return state;
    case 'TOOL_CALL_START': {
      const id = str(event.toolCallId) || `tc-${state.toolCalls.length + 1}`;
      if (!findToolCall(state, id)) {
        state.toolCalls.push({
          id,
          name: str(event.toolCallName) || 'tool',
          args: '',
          status: 'running',
          result: '',
        });
      }
      state.eventCount += 1;
      return state;
    }
    case 'TOOL_CALL_ARGS': {
      const tc = findToolCall(state, str(event.toolCallId));
      if (tc) tc.args += str(event.delta) || str(event.args);
      state.eventCount += 1;
      return state;
    }
    case 'TOOL_CALL_END': {
      const tc = findToolCall(state, str(event.toolCallId));
      if (tc) {
        tc.status = event.error ? 'error' : 'done';
        tc.result = str(event.result) || str(event.error);
      }
      state.eventCount += 1;
      return state;
    }
    case 'TEXT_MESSAGE_CONTENT':
      state.text += str(event.delta) || str(event.text);
      state.eventCount += 1;
      return state;
    case 'REASONING_CONTENT':
      state.reasoning += str(event.delta) || str(event.text);
      state.eventCount += 1;
      return state;
    case 'TEXT_MESSAGE_START':
    case 'TEXT_MESSAGE_END':
    case 'REASONING_START':
    case 'REASONING_END':
      // Framing events with no renderable content of their own.
      state.eventCount += 1;
      return state;
    case 'agentic.plan':
      state.plan = {
        planId: str(event.plan_id, 'plan'),
        difficultyTier: str(event.difficulty_tier, ''),
        steps: sanitizeSteps(event.steps),
      };
      state.eventCount += 1;
      return state;
    case 'agentic.reflect':
      state.reflects.push({
        verdict: str(event.verdict, 'REVISE'),
        cohensKappa: numOrNull(event.cohens_kappa),
        reasons: strArray(event.reasons),
      });
      state.eventCount += 1;
      return state;
    case 'agentic.replan':
      state.replans.push({
        attempt: numOrNull(event.attempt) ?? 1,
        delta: str(event.delta),
      });
      state.eventCount += 1;
      return state;
    case 'agentic.abstain':
      state.abstains.push({
        confidence: numOrNull(event.confidence),
        threshold: numOrNull(event.threshold),
        escalateTo: str(event.escalate_to, 'HUMAN'),
      });
      state.eventCount += 1;
      return state;
    case 'agentic.team':
      state.team = {
        teamId: str(event.team_id, 'team'),
        members: strArray(event.members),
        maxMembers: numOrNull(event.max_members),
        maxHops: numOrNull(event.max_hops),
        maxFanout: numOrNull(event.max_fanout),
      };
      state.eventCount += 1;
      return state;
    case 'agentic.handoff':
      state.handoffs.push({
        from: str(event.from_agent),
        to: str(event.to_agent),
        reason: str(event.reason),
      });
      state.eventCount += 1;
      return state;
    case 'agentic.synthesis':
      state.synthesis = {
        runId: str(event.run_id),
        sources: strArray(event.sources),
        artifactRefs: strArray(event.artifact_refs),
        selfConsistencyN: numOrNull(event.self_consistency_n),
      };
      state.eventCount += 1;
      return state;
    default:
      return state; // unreachable (guarded above), kept for exhaustiveness
  }
}

/**
 * @summary Flags a run as 'interrupted' when RUN_STARTED never saw a terminal
 * event within timeoutMs. Truncated sequence (peer died mid-run) -> the UI
 * shows "interrumpido" instead of hanging on "en curso".
 * @returns True when the state transitioned to interrupted.
 */
export function markRunInterruptedIfStale(
  state: AguiRunState,
  now: number = Date.now(),
  timeoutMs: number = DEFAULT_RUN_TIMEOUT_MS
): boolean {
  if (state.status !== 'running' || state.startedAt === null) return false;
  if (now - state.startedAt < timeoutMs) return false;
  state.status = 'interrupted';
  state.finishedAt = now;
  return true;
}
