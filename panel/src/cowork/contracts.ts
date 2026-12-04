import { z } from "zod";

// Schema definitions with strict validation
export const IntentPayloadSchema = z.object({
  // Precondition (consigna §4.1): at least one record must be selected on screen.
  selected_ids: z.array(z.string().min(1).max(128)).min(1, 'Seleccioná al menos un registro en la pantalla.').max(200),
  current_view: z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/),
  human_intent: z.string().trim().min(1).max(500),
  // Optional (spec R2.1): omitted -> {}.
  constraints: z.record(z.string().max(64), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).optional().default({}),
  trace_id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
}).strict();

export const FieldDiffSchema = z.object({
  entity: z.string().min(1).max(64),
  id: z.string().min(1).max(128),
  field: z.string().min(1).max(64),
  before: z.unknown(),
  after: z.unknown(),
}).strict();

// Lifecycle: AWAITING_HUMAN_APPROVAL -> APPROVED (claimed, applying) -> COMMITTED (written, db_commit traced);
// human reject -> CANCELLED_BY_HUMAN. REJECTED is the pre-R3.5 reject value: still accepted when reading old rows.
export const ProposalStatusSchema = z.enum([
  'AWAITING_HUMAN_APPROVAL',
  'APPROVED',
  'COMMITTED',
  'CANCELLED_BY_HUMAN',
  'REJECTED',
  'EXPIRED',
  'CONFLICT',
  'FAILED'
]);

export const ProposalSchema = z.object({
  proposal_id: z.string().regex(/^HITL-[A-F0-9]{12}$/),
  status: ProposalStatusSchema,
  skill: z.string().min(1).max(64),
  action: z.string().regex(/^[a-z][a-z0-9_.]{1,63}$/),
  args: z.record(z.string(), z.unknown()),
  diffs: z.array(FieldDiffSchema).min(1).max(500),
  summary: z.string().max(1000),
  /** Why the agent proposes this change (skill, selection method, intent): shown to the human. */
  justificacion: z.string().max(1000),
  /** Honesty policy (R2.9): data the agent needed but the MCP resource did not have; it never invents it. */
  datos_faltantes: z.array(z.string().max(300)).max(50).default([]),
  trace_id: z.string(),
  expires_at: z.string(),
}).strict();

export const JsonPatchOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), path: z.string().startsWith('/'), value: z.unknown() }).strict(),
  z.object({ op: z.literal('remove'), path: z.string().startsWith('/') }).strict(),
  z.object({ op: z.literal('replace'), path: z.string().startsWith('/'), value: z.unknown() }).strict(),
]);

export const ConfirmRequestSchema = z.object({
  // true = apply; false = cancelled by the human (nothing written).
  approved: z.boolean(),
  // Approval is bound to the exact diff the human saw (sha256 of the canonical diffs).
  diff_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  note: z.string().max(500).optional(),
}).strict();

export const TraceStageSchema = z.enum([
  'selection',
  'skill',
  'proposal',
  'approval',
  'rejection',
  'applied',
  'db_commit',
  'conflict',
  'denied',
  'failed',
  'expired',
  'legacy',
  'llm_call',
  'policy'
]);

export const TraceEventSchema = z.object({
  trace_id: z.string(),
  stage: TraceStageSchema,
  actor: z.enum(['human', 'agent', 'system']),
  data: z.record(z.string(), z.unknown()),
}).strict();

/** POST /admin/cowork/intent response: the HITL card plus which skill/provider/model produced it. */
export const IntentResponseSchema = z.object({
  ui_component: z.literal('HITL_DIFF_CARD'),
  proposal: ProposalSchema,
  diff_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  skill_loaded: z.object({ name: z.string(), version: z.string(), method: z.string() }).strict(),
  /** LLM provider that chose the skill/plan; 'deterministic' when no LLM was used. */
  provider_used: z.string(),
  /** LLM model id; null when no LLM was used. */
  model_used: z.string().nullable(),
}).strict();

// Inferred types from schemas
export type IntentPayload = z.infer<typeof IntentPayloadSchema>;
export type FieldDiff = z.infer<typeof FieldDiffSchema>;
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;
export type Proposal = z.infer<typeof ProposalSchema>;
export type JsonPatchOp = z.infer<typeof JsonPatchOpSchema>;
export type ConfirmRequest = z.infer<typeof ConfirmRequestSchema>;
export type TraceStage = z.infer<typeof TraceStageSchema>;
export type TraceEvent = z.infer<typeof TraceEventSchema>;
export type IntentResponse = z.infer<typeof IntentResponseSchema>;

// Helper functions
export function jsonPointer(...segments: (string | number)[]): string {
  return '/' + segments
    .map(segment => String(segment)
      .replace(/~/g, '~0')
      .replace(/\//g, '~1')
    )
    .join('/');
}

export function diffsToPatch(diffs: FieldDiff[]): JsonPatchOp[] {
  return diffs.map(diff => {
    const path = jsonPointer(diff.entity, diff.id, diff.field);
    if (diff.after === undefined) {
      return { op: 'remove' as const, path };
    }
    if (diff.before === undefined) {
      return { op: 'add' as const, path, value: diff.after };
    }
    return { op: 'replace' as const, path, value: diff.after };
  });
}

export function newProposalId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return 'HITL-' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}
