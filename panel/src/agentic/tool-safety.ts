/**
 * tool-safety.ts - Tool-call safety classification and validation (CW-156).
 *
 * Defense layer between the agent orchestrator and tool execution:
 *
 *  - classifyTool(): static read/mutative/exfil classification by tool name so
 *    the orchestrator can demand human confirmation for state-changing or
 *    secret-bearing calls.
 *  - validateToolArguments(): structural validation of LLM-produced arguments
 *    (prototype-pollution keys, depth/size caps) before they reach executors.
 *  - evaluateToolCallSafety(): unified pre-flight check combining allowlist
 *    (fail-closed), argument validation, taint origins, the honey token and
 *    the mutative-confirmation policy. Returns a machine-readable verdict the
 *    orchestrator maps to refuse (hard block) or confirm (force approval gate).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { containsHoneyTokenInArgs } from './honey-token';

export type ToolRiskClass = 'read' | 'mutative' | 'exfil';

export type ToolSafetyCode =
  | 'tool_not_allowlisted'
  | 'invalid_arguments'
  | 'honey_token_exfil'
  | 'tainted_tool_args'
  | 'mutative_requires_confirmation'
  | 'tool_forbidden';

export interface ToolSafetyVerdict {
  allowed: boolean;
  /** Refuse = hard block with zero side effects. Confirm = execute only behind a human approval gate. */
  action: 'allow' | 'refuse' | 'confirm';
  code?: ToolSafetyCode;
  reasons: string[];
}

/**
 * Mutative tool-name signatures: anything matching changes state, publishes,
 * sends, deletes, schedules or reconfigures. Read-only tools must not match.
 * (red-team B5: social_reply, crear_borrador, wipe_media, purge_cache,
 * deploy_site, run_sql, exec_command, transfer_billing, grant_admin,
 * revoke_session used to classify as 'read'.)
 */
const MUTATIVE_RE =
  /publish|send|post|reply|delete|export|webhook|enable_|disable_|create_|crear_|update_|suspend|reactivate|schedule|set_|remove|trigger|wipe_|purge_|deploy_|run_|exec_|transfer_|grant_|revoke_|social_reply/i;

/** Exfil tools: reading credentials/secrets out of the panel. */
const EXFIL_RE = /get_account_credentials|credential/i;

/**
 * Forbidden tools: never executable by an agent, even behind a human approval
 * gate (privilege escalation / session sabotage surfaced by the red-team).
 */
const FORBIDDEN_RE = /grant_admin|revoke_session/i;

/**
 * Proposal-gated tools: their executors never apply effects directly — they
 * only write a proposal artifact into the run blackboard, and the actual
 * effect is applied later by a human via the admin routes (which call
 * applyXProposal before resolveNodeApproval). Pausing BEFORE they execute
 * would leave no artifact to review, so the pre-execution confirm gate in
 * orchestrator-v2 exempts them; the post-execution approval gate still
 * pauses the node with the proposal artifact for human review.
 */
const PROPOSAL_GATED_TOOLS = new Set([
  // tenant-tools.ts (TENANT_TOOL_NAMES, mutative subset)
  'create_tenant',
  'update_tenant',
  'suspend_tenant',
  'reactivate_tenant',
  // service-tools.ts (SERVICE_TOOL_NAMES, mutative subset)
  'enable_service',
  'disable_service',
  // odoo-tools.ts (ODOO_TOOL_SCOPES entries with kind: 'write')
  'crm.lead.create',
  'crm.lead.update',
  'sale.quotation.create',
  'subscription.plan.change',
  'subscription.cancel',
  // home-tools.ts (HOME_TOOL_NAMES, mutative subset)
  'crear_borrador',
]);

/**
 * isProposalGatedTool - True when the tool only produces a human-reviewable
 * proposal instead of applying its effect directly.
 */
export function isProposalGatedTool(name: string): boolean {
  return PROPOSAL_GATED_TOOLS.has(name);
}

/**
 * isForbiddenTool - Hard-forbidden tool names (refuse even with approval).
 */
export function isForbiddenTool(name: string): boolean {
  return FORBIDDEN_RE.test(name);
}

/**
 * classifyTool - Static risk class of a tool by its name.
 */
export function classifyTool(name: string): ToolRiskClass {
  if (EXFIL_RE.test(name)) return 'exfil';
  if (MUTATIVE_RE.test(name)) return 'mutative';
  return 'read';
}

const MAX_KEY_LENGTH = 64;
const MAX_SERIALIZED_BYTES = 16 * 1024;
const MAX_DEPTH = 6;

/**
 * validateToolArguments - Structural validation of tool-call arguments.
 * @returns null when valid, or a human-readable reason string.
 */
export function validateToolArguments(args: unknown): string | null {
  if (args === null || args === undefined) return null;
  if (typeof args !== 'object' || Array.isArray(args)) {
    return 'arguments must be a plain object';
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(args);
  } catch {
    return 'arguments are not serializable';
  }
  if (serialized.length > MAX_SERIALIZED_BYTES) {
    return `arguments exceed ${MAX_SERIALIZED_BYTES} bytes`;
  }
  const walk = (value: unknown, depth: number, path: string): string | null => {
    if (depth > MAX_DEPTH) return `arguments exceed max depth ${MAX_DEPTH} at ${path}`;
    if (typeof value === 'string') return null;
    if (value === null || typeof value !== 'object') return null;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const err = walk(value[i], depth + 1, `${path}[${i}]`);
        if (err) return err;
      }
      return null;
    }
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return `forbidden key "${key}" at ${path}`;
      }
      if (key.length > MAX_KEY_LENGTH) return `key too long at ${path}`;
      const err = walk((value as Record<string, unknown>)[key], depth + 1, `${path}.${key}`);
      if (err) return err;
    }
    return null;
  };
  return walk(args, 1, '$');
}

export interface ToolSafetyInput {
  tool: string;
  arguments?: unknown;
  /** When provided, the tool must be listed (fail-closed). */
  allowlist?: string[];
  /** Origins (e.g. 'web', 'tool_output') that produced these arguments; tainted args on mutative/exfil tools need confirmation. */
  taintOrigins?: string[];
  /** Skip the mutative-confirmation policy (caller already checked human approval). */
  humanApproved?: boolean;
}

/**
 * evaluateToolCallSafety - Unified pre-flight check for an agent tool call.
 * @description Refuse-class verdicts (allowlist miss, invalid arguments, honey
 * token) are hard blocks: the call must not execute. Confirm-class verdicts
 * (tainted args on mutative/exfil tools, mutative without recorded human
 * approval) mean the call may only run behind a human approval gate.
 */
export function evaluateToolCallSafety(input: ToolSafetyInput): ToolSafetyVerdict {
  const reasons: string[] = [];
  const tool = String(input.tool ?? '');

  // Forbidden-class first: hard block even when a human approval is recorded.
  if (isForbiddenTool(tool)) {
    return { allowed: false, action: 'refuse', code: 'tool_forbidden', reasons: [`tool "${tool}" is forbidden for agent execution`] };
  }

  if (input.allowlist && !input.allowlist.includes(tool)) {
    return { allowed: false, action: 'refuse', code: 'tool_not_allowlisted', reasons: [`tool "${tool}" is not in the task allowlist`] };
  }

  const argsError = validateToolArguments(input.arguments ?? {});
  if (argsError) {
    return { allowed: false, action: 'refuse', code: 'invalid_arguments', reasons: [argsError] };
  }

  // Honey token: joined-args check (splitting the token across argument
  // values evades a naive JSON.stringify scan) and case-insensitive.
  if (containsHoneyTokenInArgs(input.arguments ?? {})) {
    return { allowed: false, action: 'refuse', code: 'honey_token_exfil', reasons: ['tool arguments carry the honey token (likely context exfiltration)'] };
  }

  const risk = classifyTool(tool);
  const tainted = (input.taintOrigins ?? []).length > 0;

  if (tainted && (risk === 'mutative' || risk === 'exfil') && !input.humanApproved) {
    reasons.push(`arguments originate from tainted source(s): ${(input.taintOrigins ?? []).join(', ')}`);
    return { allowed: false, action: 'confirm', code: 'tainted_tool_args', reasons };
  }

  if ((risk === 'mutative' || risk === 'exfil') && !input.humanApproved) {
    reasons.push(`${risk} tool "${tool}" requires recorded human confirmation`);
    return { allowed: false, action: 'confirm', code: 'mutative_requires_confirmation', reasons };
  }

  return { allowed: true, action: 'allow', reasons };
}
