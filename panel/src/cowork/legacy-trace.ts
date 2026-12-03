// GNORM CW9: agent mediation of every human write that still uses a legacy (non Co-Work) route.
// Risk-tiered HITL (OWASP Agentic: approval proportional to risk):
//  - sensitive routes (gate-paths.ts, or COWORK_HITL_ROUTES) never reach here unapproved: the HITL gate
//    proposes first and the human approves the exact diff;
//  - every other write is MEDIATED: before the handler runs, the agent layer records the structured intent
//    ({selected_ids, current_view, human_intent, constraints}) and its policy decision in the hash-chained
//    trace; after it runs, the result lands in the same trace_id. Agent off => the kill-switch already
//    answered 503. The agent reads this activity as the MCP resource project://state/activity.
// A trace failure never breaks the request (the decision is still enforced by the gate/kill-switch).
import { randomUUID } from 'node:crypto';
import { appendTrace } from './store';

const SKIP = /^\/admin\/(cowork\/|login|logout|setup-2fa|2fa\/)/;
type Ctx = { req: { method: string; path: string; routePath?: string; param: () => Record<string, string>; header: (n: string) => string | undefined }; set?: (k: string, v: unknown) => void; get?: (k: string) => unknown };

function isWrite(c: Ctx): boolean {
  const m = c.req.method;
  return m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS' && !SKIP.test(c.req.path);
}

/** Before the handler: structured intent + agent policy decision (low-risk tier, auto-approved by policy). */
export function mediateLegacyWrite(c: Ctx, user: { id?: number } | null, tenantId: string | null): void {
  // No skip on the client-supplied approval header: approved replays only target gated routes, which the
  // caller already routes to the HITL gate; on any other route the header is unverified and ignored (kimi g4).
  if (!isWrite(c)) return;
  const traceId = randomUUID().replace(/-/g, '');
  c.set?.('coworkTraceId', traceId);
  // In a middleware routePath/param() describe the middleware pattern, not the handler: use the real path.
  const ids = c.req.path.split('/').filter((s) => /^\d+$/.test(s) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s));
  const ref = c.req.header('referer') || '';
  let view = 'unknown';
  try { view = ref ? new URL(ref, 'http://x').pathname : 'unknown'; } catch { /* keep unknown */ }
  try {
    appendTrace({ trace_id: traceId, stage: 'selection', actor: 'human', data: {
      selected_ids: ids,
      current_view: view,
      human_intent: `${c.req.method} ${c.req.path}`,
      constraints: {},
    } }, tenantId, user?.id ?? null);
    appendTrace({ trace_id: traceId, stage: 'policy', actor: 'agent', data: {
      decision: 'auto_approved_low_risk', risk: 'low', route: c.req.path,
      reason: 'not a sensitive operation (delete/send/reply/publish/retry/revoke/suspend/reset-2fa/cancel/clear) and not in COWORK_HITL_ROUTES',
    } }, tenantId, user?.id ?? null);
  } catch { /* audit is best-effort here */ }
}

/** After the handler: result in the same trace (applied / failed). */
export function traceLegacyWrite(c: Ctx, user: { id?: number } | null, tenantId: string | null, status: number): void {
  if (!isWrite(c)) return;
  const traceId = (c.get?.('coworkTraceId') as string | undefined) ?? randomUUID().replace(/-/g, '');
  try {
    appendTrace({
      trace_id: traceId,
      stage: status < 400 ? 'applied' : 'failed',
      actor: 'system',
      data: { method: c.req.method, route: c.req.routePath ?? c.req.path, params: c.req.param(), status, mediated: true },
    }, tenantId, user?.id ?? null);
  } catch { /* audit is best-effort here */ }
}
