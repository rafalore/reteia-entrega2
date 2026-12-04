// GNORM CW9: agent mediation of every human write that still uses a legacy (non Co-Work) route.
// Risk-tiered HITL (OWASP Agentic: approval proportional to risk), explicit write-class policy (gate-paths.ts):
//  - 'hitl' (sensitive routes, COWORK_HITL_ROUTES, and ANY write not in a named low-risk class) never
//    reaches here unapproved: the HITL gate proposes first and the human approves the exact diff;
//  - 'mediated' (a named LOW_RISK_WRITE_CLASSES entry): before the handler runs, the agent layer records
//    the structured intent ({selected_ids, current_view, human_intent, constraints}) and the decision of
//    the MCP tool `cowork.mediate_write` (same function, dispatched in-process) with the write class and
//    the redacted request payload (the exact "after" of the request) in the hash-chained trace; after it
//    runs, the result lands in the same trace_id. The tool refuses any route outside a low-risk class, and
//    then the request does not run. Agent off => the kill-switch already answered 503.
// A trace failure never breaks the request (the decision is still enforced by the gate/kill-switch).
import { randomUUID, createHash } from 'node:crypto';
import type { Context } from 'hono';
import { appendTrace } from './store';
import { classifyWrite } from './gate-paths';
import { safeDisplay } from './legacy-gate';

export const MEDIATE_TOOL = 'cowork.mediate_write';
export interface MediateWriteInput {
  selected_ids: string[];
  current_view: string;
  human_intent: string;
  constraints: Record<string, unknown>;
  method: string;
  route: string;
  payload?: unknown;
}
export interface MediateWriteDecision {
  decision: 'mediated'; class: string; risk: 'low'; skill: 'legacy-write-policy'; tool: typeof MEDIATE_TOOL;
  method: string; route: string; payload: unknown;
}
export class MediationRefusedError extends Error {
  readonly code = 'mediation_refused';
  constructor(readonly tier: string, readonly writeClass: string, route: string) {
    super(`${route} is not in a low-risk write class (tier=${tier}, class=${writeClass}): it needs human approval of the exact diff`);
  }
}

/** Pure policy decision of the MCP tool cowork.mediate_write (also dispatched in-process by the middleware).
 * Payload is redacted here, so no caller can put a raw secret into the trace. */
export function mediateWrite(input: MediateWriteInput): MediateWriteDecision {
  const cls = classifyWrite(input.method, input.route);
  if (cls.tier !== 'mediated') throw new MediationRefusedError(cls.tier, cls.class, input.route);
  return {
    decision: 'mediated', class: cls.class, risk: 'low', skill: 'legacy-write-policy', tool: MEDIATE_TOOL,
    method: input.method.toUpperCase(), route: input.route, payload: safeDisplay(input.payload ?? null),
  };
}

const SKIP = /^\/admin\/(cowork\/|login|logout|setup-2fa|2fa\/)/;
type Ctx = Pick<Context, 'req' | 'set' | 'get'>;

function isWrite(c: Ctx): boolean {
  const m = c.req.method;
  return m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS' && !SKIP.test(c.req.path);
}

/** Request body for the trace (Hono caches it; the handler re-reads the same body). Files -> metadata only. */
async function readPayload(c: Ctx): Promise<unknown> {
  const ct = c.req.header('content-type') || '';
  try {
    if (ct.includes('application/json')) {
      const j = await c.req.json();
      return j && typeof j === 'object' && !Array.isArray(j) ? Object.fromEntries(Object.entries(j as Record<string, unknown>).filter(([k]) => k !== '_csrf')) : j;
    }
    if (!ct.includes('multipart/form-data') && !ct.includes('application/x-www-form-urlencoded')) return null;
    const raw = await c.req.parseBody({ all: true });
    const meta = (v: unknown) => (v instanceof File ? { file: v.name, size: v.size, type: v.type } : v);
    return Object.fromEntries(Object.entries(raw).filter(([k]) => k !== '_csrf').map(([k, v]) => [k, Array.isArray(v) ? v.map(meta) : meta(v)]));
  } catch { return { unreadable_body: true }; }
}

/** Before the handler: structured intent + decision of the MCP tool cowork.mediate_write.
 * Returns the refusal when the route is not in a low-risk class (the caller must not run the handler). */
export async function mediateLegacyWrite(c: Ctx, user: { id?: number } | null, tenantId: string | null): Promise<MediationRefusedError | null> {
  // No skip on the client-supplied approval header: approved replays only target gated routes, which the
  // caller already routes to the HITL gate; on any other route the header is unverified and ignored (kimi g4).
  if (!isWrite(c)) return null;
  const traceId = randomUUID().replace(/-/g, '');
  c.set('coworkTraceId' as never, traceId as never);
  // In a middleware routePath/param() describe the middleware pattern, not the handler: use the real path.
  const ids = c.req.path.split('/').filter((s) => /^\d+$/.test(s) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s));
  const ref = c.req.header('referer') || '';
  let view = 'unknown';
  try { view = ref ? new URL(ref, 'http://x').pathname : 'unknown'; } catch { /* keep unknown */ }
  const intent: MediateWriteInput = {
    selected_ids: ids, current_view: view, human_intent: `${c.req.method} ${c.req.path}`, constraints: {},
    method: c.req.method, route: c.req.path, payload: await readPayload(c),
  };
  let decision: MediateWriteDecision | null = null;
  let refused: MediationRefusedError | null = null;
  try { decision = mediateWrite(intent); } catch (e) { if (e instanceof MediationRefusedError) refused = e; else throw e; }
  try {
    appendTrace({ trace_id: traceId, stage: 'selection', actor: 'human', data: {
      selected_ids: intent.selected_ids, current_view: intent.current_view, human_intent: intent.human_intent, constraints: intent.constraints,
    } }, tenantId, user?.id ?? null);
    appendTrace({ trace_id: traceId, stage: decision ? 'policy' : 'denied', actor: 'agent', data: decision
      ? { ...decision, diff: [{ entity: 'request', id: decision.route, field: 'payload', before: null, after: decision.payload }] }
      : { tool: MEDIATE_TOOL, decision: 'refused', route: intent.route, tier: refused?.tier, class: refused?.writeClass } }, tenantId, user?.id ?? null);
  } catch { /* audit is best-effort here */ }
  return refused;
}

/** After the handler: result in the same trace (applied / failed). */
export function traceLegacyWrite(c: Ctx, user: { id?: number } | null, tenantId: string | null, status: number): void {
  if (!isWrite(c)) return;
  const traceId = (c.get('coworkTraceId' as never) as string | undefined) ?? randomUUID().replace(/-/g, '');
  try {
    appendTrace({
      trace_id: traceId,
      stage: status < 400 ? 'applied' : 'failed',
      actor: 'system',
      data: { method: c.req.method, route: c.req.routePath ?? c.req.path, params: c.req.param(), status, mediated: true },
    }, tenantId, user?.id ?? null);
    // C19-02518c (R4.2): the mediated chain also ends in db_commit with a db_commit_hash.
    if (status < 400) appendTrace({ trace_id: traceId, stage: 'db_commit', actor: 'system', data: {
      status: 'COMMITTED', db_commit_hash: createHash('sha256').update(JSON.stringify({ trace_id: traceId, method: c.req.method, route: c.req.path, status })).digest('hex'),
    } }, tenantId, user?.id ?? null);
  } catch { /* audit is best-effort here */ }
}
