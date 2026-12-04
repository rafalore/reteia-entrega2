// GNORM CW4: Co-Work engine. One registry of typed actions; propose() only computes the exact diff
// (AWAITING_HUMAN_APPROVAL, nothing written); confirm(approved=true) re-reads current values
// (compare-before-write), claims the proposal atomically, applies in one transaction, returns JSON Patch.
import type { z } from 'zod';
import { IntentPayloadSchema, diffsToPatch, newProposalId, type IntentPayload, type FieldDiff, type Proposal, type JsonPatchOp } from './contracts';
import { insertProposal, getProposal, setProposalStatus, appendTrace, canonical, tx, transitionWithTrace } from './store';
import { createHash } from 'node:crypto';
import { assertAgentEnabled, AgentDisabledError } from '../agent-killswitch';

export interface ActionContext { tenantId: string | null; userId: number | null; traceId: string; /** ids the human selected; typed args must stay inside it */ selection?: readonly string[]; /** the approving human (role-dependent actions, audit fields) */ actor?: { username: string; role: string }; /** live UI/business constraints, enforced server-side */ constraints?: Record<string, unknown>; /** why the agent proposes this (shown on the card); a default is derived when absent */ justificacion?: string; /** data the agent found missing in the MCP resource (honesty policy) */ datos_faltantes?: string[]; }
export interface CoworkAction<A> {
  name: string;
  sensitive: boolean;
  /** RBAC permission the human needs to propose/approve this action (checked by the routes). */
  permission: string;
  schema: z.ZodType<A>;
  preview(args: A, ctx: ActionContext): FieldDiff[];
  current(args: A, ctx: ActionContext): FieldDiff[];
  apply(args: A, ctx: ActionContext): void;
  /** Record ids this action targets (checked against the human selection). Default: args.ids / message_id / draft_id. */
  targets?(args: A): unknown[] | undefined;
  /** true = the action creates a new record (no row to re-read: diff is before null -> after values). */
  creates?: boolean;
  /** Side effects that must run only after the transaction committed (webhooks, notifications). */
  afterApply?(args: A, ctx: ActionContext): void;
}
export class CoworkError extends Error {
  constructor(public status: 400 | 403 | 404 | 409 | 410 | 503, public code: string, message: string, public details?: unknown) { super(message); }
}

const registry = new Map<string, CoworkAction<unknown>>();
export function registerAction<A>(a: CoworkAction<A>): void {
  if (registry.has(a.name)) throw new Error(`cowork action already registered: ${a.name}`);
  registry.set(a.name, a as CoworkAction<unknown>);
}
export const getAction = (name: string) => registry.get(name);
export const listActions = () => [...registry.keys()];

function agentOn(): void {
  try { assertAgentEnabled(); } catch (e) {
    if (e instanceof AgentDisabledError) throw new CoworkError(503, 'agent_disabled', 'Agent/MCP disabled');
    throw e;
  }
}
const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? 'invalid';

/** db_commit_hash: sha256 of the canonical committed state (proposal id + applied patch + re-read rows). */
export function dbCommitHash(proposalId: string, patch: unknown, rows: unknown): string {
  return createHash('sha256').update(canonical({ proposal_id: proposalId, patch, rows })).digest('hex');
}

/** sha256 of the canonical diffs: what the human approves is bound to exactly these values. */
export function diffSha256(diffs: FieldDiff[]): string {
  return createHash('sha256').update(canonical(diffs)).digest('hex');
}

export function parseIntent(raw: unknown): IntentPayload {
  const r = IntentPayloadSchema.safeParse(raw);
  if (!r.success) throw new CoworkError(400, 'invalid_intent', firstIssue(r.error));
  return r.data;
}

export function propose(skill: string, allowedTools: readonly string[], actionName: string, rawArgs: unknown, ctx: ActionContext, ttlMinutes = 30): Proposal {
  agentOn();
  // Every registered action goes through propose -> human confirm; there is no direct-execute path,
  // so a skill with requires_hitl: true (the default) is always honored.
  const action = registry.get(actionName);
  if (!action) throw new CoworkError(404, 'unknown_action', `unknown action ${actionName}`);
  if (!allowedTools.includes(actionName)) {
    appendTrace({ trace_id: ctx.traceId, stage: 'denied', actor: 'agent', data: { skill, action: actionName, reason: 'tool_not_allowed' } }, ctx.tenantId, ctx.userId);
    throw new CoworkError(403, 'tool_not_allowed', `${actionName} is not allowed for skill ${skill}`);
  }
  const parsed = action.schema.safeParse(rawArgs);
  if (!parsed.success) throw new CoworkError(400, 'invalid_args', firstIssue(parsed.error));
  // Targets must be a subset of what the human selected (the planner/LLM cannot widen the scope).
  // C19-cf3174: every id-bearing key is checked (ids, message_id, draft_id) or the action's own extractor.
  const pd = parsed.data as { ids?: unknown; message_id?: unknown; draft_id?: unknown };
  const ids = action.targets ? action.targets(parsed.data as never) : (pd?.ids ?? (pd?.message_id !== undefined ? [pd.message_id] : (pd?.draft_id !== undefined ? [pd.draft_id] : undefined)));
  if (ctx.selection && Array.isArray(ids) && ids.some((i) => !ctx.selection!.includes(String(i)))) {
    appendTrace({ trace_id: ctx.traceId, stage: 'denied', actor: 'agent', data: { skill, action: actionName, reason: 'outside_selection' } }, ctx.tenantId, ctx.userId);
    throw new CoworkError(403, 'outside_selection', 'the action targets records the operator did not select');
  }
  // Constraints from the UI are enforced here, not only described to the planner (consigna §3.1).
  const maxBatch = Number(ctx.constraints?.max_registros_lote);
  if (Array.isArray(ids) && Number.isFinite(maxBatch) && maxBatch > 0 && ids.length > maxBatch) {
    appendTrace({ trace_id: ctx.traceId, stage: 'denied', actor: 'agent', data: { skill, action: actionName, reason: 'constraint_violation', max_registros_lote: maxBatch, selected: ids.length } }, ctx.tenantId, ctx.userId);
    throw new CoworkError(400, 'constraint_violation', `la selección supera max_registros_lote=${maxBatch}`);
  }
  const diffs = action.preview(parsed.data, ctx).filter((d) => !same(d.before, d.after) || d.after === undefined);
  if (diffs.length === 0) throw new CoworkError(400, 'no_change', 'the proposal changes nothing');
  const proposal: Proposal = {
    proposal_id: newProposalId(), status: 'AWAITING_HUMAN_APPROVAL', skill, action: actionName,
    args: parsed.data as Record<string, unknown>, diffs, summary: `${actionName}: ${diffs.length} field(s)`,
    justificacion: (ctx.justificacion ?? `Skill ${skill} propone ${actionName} sobre ${Array.isArray(ids) ? ids.length : 1} registro(s) seleccionado(s): ${diffs.length} campo(s) cambian.`).slice(0, 1000),
    datos_faltantes: (ctx.datos_faltantes ?? []).slice(0, 50).map((x) => String(x).slice(0, 300)),
    trace_id: ctx.traceId, expires_at: new Date(Date.now() + ttlMinutes * 60_000).toISOString(),
  };
  tx(() => {
    insertProposal(proposal, ctx.tenantId, ctx.userId, diffsToPatch(diffs));
    appendTrace({ trace_id: ctx.traceId, stage: 'proposal', actor: 'agent', data: { proposal_id: proposal.proposal_id, action: actionName, diffs } }, ctx.tenantId, ctx.userId);
  });
  return proposal;
}

class StaleDiff extends Error { constructor(public detail: Record<string, unknown>, msg: string) { super(msg); } }

/**
 * Human approval. Compare-before-write, the atomic claim, apply, a post-apply check and the trace
 * all run in ONE transaction: a conflict or an apply error rolls everything back (the proposal stays
 * retryable until it is marked CONFLICT/FAILED in a follow-up transaction); no APPROVED-but-unapplied state.
 * Success ends COMMITTED with a final db_commit trace event (db_commit_hash).
 */
export function confirm(proposalId: string, approved: boolean, ctx: ActionContext, runInTx: (fn: () => void) => void, expectedDiffSha256?: string, note?: string): { proposal: Proposal; patch: JsonPatchOp[] } {
  agentOn();
  // R3.5 (C19-5ccce4): confirmar_propuesta_hitl(approved=false) cancels: CANCELLED_BY_HUMAN, nothing written.
  if ((approved as unknown) === false) return { proposal: reject(proposalId, ctx, note), patch: [] };
  if (approved !== true) throw new CoworkError(400, 'approval_required', 'explicit approved=true is required');
  const p = getProposal(proposalId, ctx.tenantId);
  if (!p) throw new CoworkError(404, 'not_found', 'proposal not found');
  if (p.status !== 'AWAITING_HUMAN_APPROVAL') throw new CoworkError(409, 'not_pending', `proposal is ${p.status}`);
  if (expectedDiffSha256 !== undefined && expectedDiffSha256 !== diffSha256(p.diffs)) {
    throw new CoworkError(409, 'diff_mismatch', 'the approved diff is not the stored proposal');
  }
  if (p.expires_at < new Date().toISOString()) {
    transitionWithTrace(proposalId, ctx.tenantId, 'AWAITING_HUMAN_APPROVAL', 'EXPIRED', ctx.userId, { trace_id: p.trace_id, stage: 'expired', actor: 'system', data: { proposal_id: proposalId } });
    throw new CoworkError(410, 'expired', 'proposal expired');
  }
  const action = registry.get(p.action);
  if (!action) throw new CoworkError(404, 'unknown_action', `unknown action ${p.action}`);
  const parsed = action.schema.safeParse(p.args);
  if (!parsed.success) throw new CoworkError(400, 'invalid_args', firstIssue(parsed.error));
  const findCur = (cur: FieldDiff[], d: FieldDiff) => cur.find((x) => x.entity === d.entity && x.id === d.id && x.field === d.field);
  try {
    runInTx(() => {
      const cur = action.current(parsed.data, ctx);
      for (const d of p.diffs) {
        const c = findCur(cur, d);
        // A missing row (before === undefined) never matches a stored value, even a stored null.
        if (!c || c.before === undefined || !same(c.before, d.before)) {
          throw new StaleDiff({ proposal_id: proposalId, field: `${d.entity}/${d.id}/${d.field}`, expected: d.before ?? null, actual: c?.before ?? 'missing' }, `${d.entity} ${d.id} ${d.field} changed since the proposal`);
        }
      }
      if (!setProposalStatus(proposalId, ctx.tenantId, 'AWAITING_HUMAN_APPROVAL', 'APPROVED', ctx.userId)) {
        throw new CoworkError(409, 'not_pending', 'proposal already decided');
      }
      appendTrace({ trace_id: p.trace_id, stage: 'approval', actor: 'human', data: { proposal_id: proposalId, diff_sha256: diffSha256(p.diffs), reviewed_by: ctx.actor?.username ?? null, note: note ?? null } }, ctx.tenantId, ctx.userId);
      action.apply(parsed.data, ctx);
      // Post-apply check: the stored state must now be exactly the approved 'after' values
      // (creations have no pre-existing row to re-read; their insert ran inside this same transaction).
      const now = action.creates ? [] : action.current(parsed.data, ctx);
      for (const d of action.creates ? [] : p.diffs) {
        const c = findCur(now, d);
        const removed = d.after === undefined || d.after === null && d.field === '*';
        if (removed ? c?.before !== undefined : !c || !same(c.before, d.after)) {
          throw new Error(`post-apply check failed on ${d.entity}/${d.id}/${d.field}`);
        }
      }
      appendTrace({ trace_id: p.trace_id, stage: 'applied', actor: 'system', data: { proposal_id: proposalId, patch: p.patch } }, ctx.tenantId, ctx.userId);
      // R4.2: the chain ends in db_commit, written in the same transaction as the business rows
      // (both commit or neither does); db_commit_hash covers the re-read committed state.
      if (!setProposalStatus(proposalId, ctx.tenantId, 'APPROVED', 'COMMITTED', ctx.userId)) throw new Error('commit transition failed');
      appendTrace({ trace_id: p.trace_id, stage: 'db_commit', actor: 'system', data: { proposal_id: proposalId, status: 'COMMITTED', db_commit_hash: dbCommitHash(proposalId, p.patch, now) } }, ctx.tenantId, ctx.userId);
    });
  } catch (e) {
    if (e instanceof StaleDiff) {
      try { transitionWithTrace(proposalId, ctx.tenantId, 'AWAITING_HUMAN_APPROVAL', 'CONFLICT', ctx.userId, { trace_id: p.trace_id, stage: 'conflict', actor: 'system', data: e.detail }); } catch { /* the 409 still stands */ }
      throw new CoworkError(409, 'stale_diff', e.message);
    }
    if (e instanceof CoworkError) throw e;
    try { transitionWithTrace(proposalId, ctx.tenantId, 'AWAITING_HUMAN_APPROVAL', 'FAILED', ctx.userId, { trace_id: p.trace_id, stage: 'failed', actor: 'system', data: { proposal_id: proposalId, error: String((e as Error).message).slice(0, 300) } }); } catch { /* keep the original error */ }
    throw e;
  }
  try { action.afterApply?.(parsed.data, ctx); } catch { /* post-commit side effects never undo an applied change */ }
  return { proposal: { ...p, status: 'COMMITTED' }, patch: p.patch };
}

export function reject(proposalId: string, ctx: ActionContext, note?: string): Proposal {
  const p = getProposal(proposalId, ctx.tenantId);
  if (!p) throw new CoworkError(404, 'not_found', 'proposal not found');
  if (!transitionWithTrace(proposalId, ctx.tenantId, 'AWAITING_HUMAN_APPROVAL', 'CANCELLED_BY_HUMAN', ctx.userId, { trace_id: p.trace_id, stage: 'rejection', actor: 'human', data: { proposal_id: proposalId, reviewed_by: ctx.actor?.username ?? null, note: note ?? null } })) {
    throw new CoworkError(409, 'not_pending', `proposal is ${p.status}`);
  }
  return { ...p, status: 'CANCELLED_BY_HUMAN' };
}
