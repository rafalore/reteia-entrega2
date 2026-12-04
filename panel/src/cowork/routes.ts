// GNORM CW5: Co-Work HTTP surface. UI sends an intent (selection + view + intent + constraints);
// the agent selects a skill, plans one allowed tool call and PROPOSES (exact diff, nothing written).
// Only an explicit human confirm(approved=true) applies it; the answer is an RFC 6902 JSON Patch.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { problem } from '../problem';
import { setAppSetting } from '../db';
import { getCurrentTenantId } from '../tenant-scope';
import { isAgentEnabled } from '../agent-killswitch';
import { ConfirmRequestSchema, type IntentResponse } from './contracts';
import { CoworkError, parseIntent, propose, confirm, reject, diffSha256, getAction, type ActionContext } from './engine';
import { hasAnyPermission } from '../rbac';
import { appendTrace, getProposal, getTrace, verifyTraceChain, listPending } from './store';
import { selectSkill, planAction } from './skills';
import { runInTx } from './actions';
import { confirmLegacy } from './legacy-gate';
import { getCookie } from 'hono/cookie';
import { coworkQueuePage } from '../views';

type RequireAuth = (h: (c: any, user: any) => Promise<Response> | Response, ...perms: string[]) => (c: any) => Promise<Response>;

const ctxOf = (user: { id?: number; username?: string; role?: string } | null, traceId: string, selection?: readonly string[]): ActionContext => ({
  tenantId: getCurrentTenantId(), userId: user?.id ?? null, traceId, selection,
  actor: user?.username ? { username: user.username, role: user.role ?? '' } : undefined,
});
/** Per-action RBAC on top of the route permission: the human must hold the action's permission. */
function assertActionPermission(user: { id?: number } | null, actionName: string): void {
  const a = getAction(actionName);
  if (a && (!user?.id || !hasAnyPermission(user.id, [a.permission]))) throw new CoworkError(403, 'forbidden', `missing permission ${a.permission}`);
}
// Trace ids are always minted server-side (a client value would let anyone append to another trace).
const newTraceId = () => randomUUID().replace(/-/g, '');

function fail(c: any, e: unknown): Response {
  if (e instanceof CoworkError) return problem(c, e.status, e.message, { code: e.code });
  if ((e as { code?: string })?.code === 'agent_disabled') return problem(c, 503, 'Agent/MCP disabled', { code: 'agent_disabled' });
  return problem(c, 500, 'cowork error', { code: 'cowork_error' });
}

const forwardOf = (c: any) => ({ cookie: c.req.header('cookie') || '', csrf: getCookie(c, 'csrf_token') || '' });
function legacyFail(c: any, e: unknown): Response {
  const x = e as { status?: number; code?: string; message?: string };
  if (x?.status) return problem(c, x.status, x.message || 'error', { code: x.code || 'error' });
  return fail(c, e);
}

async function jsonBody(c: any): Promise<unknown> {
  try { return await c.req.json(); } catch { throw new CoworkError(400, 'invalid_json', 'body must be JSON'); }
}

export function registerCoworkRoutes(app: Hono<any>, requireAuth: RequireAuth, renderHtml?: (c: any, html: string, status?: number) => Response | Promise<Response>): void {
  // Intent -> skill -> plan -> proposal. Optional {action,args} lets a structured UI control skip the
  // planner (deterministic path) while still passing skill selection and the allowed-tools check.
  app.post('/admin/cowork/intent', requireAuth(async (c, user) => {
    try {
      const body = (await jsonBody(c)) as { intent?: unknown; action?: unknown; args?: unknown } & Record<string, unknown>;
      const intent = parseIntent(body.intent ?? body);
      // C19-81fced: kill switch first — with the agent off nothing is written, not even the trace.
      if (!isAgentEnabled()) throw new CoworkError(503, 'agent_disabled', 'Agent/MCP disabled');
      const ctx = { ...ctxOf(user, newTraceId(), intent.selected_ids), constraints: intent.constraints };
      appendTrace({ trace_id: ctx.traceId, stage: 'selection', actor: 'human', data: { selected_ids: intent.selected_ids, current_view: intent.current_view, human_intent: intent.human_intent, constraints: intent.constraints, client_trace_id: intent.trace_id ?? null } }, ctx.tenantId, ctx.userId);
      const choice = await selectSkill(intent);
      if (choice.llm) appendTrace({ trace_id: ctx.traceId, stage: 'llm_call', actor: 'agent', data: { ...choice.llm } }, ctx.tenantId, ctx.userId);
      appendTrace({ trace_id: ctx.traceId, stage: 'skill', actor: 'agent', data: { skill: choice.skill.name, version: choice.skill.version, method: choice.method, considered: choice.considered } }, ctx.tenantId, ctx.userId);
      const plan = typeof body.action === 'string' && body.args && typeof body.args === 'object'
        ? { action: body.action, args: body.args as Record<string, unknown> }
        : await planAction(intent, choice.skill);
      if ('llm' in plan && plan.llm) appendTrace({ trace_id: ctx.traceId, stage: 'llm_call', actor: 'agent', data: { ...plan.llm } }, ctx.tenantId, ctx.userId);
      assertActionPermission(user, plan.action);
      // Provenance for the card (R2.3): the planner's LLM, else the router's; 'deterministic' when none ran.
      const llm = ('llm' in plan && plan.llm) || choice.llm;
      const justificacion = `Skill ${choice.skill.name} v${choice.skill.version} (selección: ${choice.method}) propone ${plan.action} para "${intent.human_intent.slice(0, 200)}" sobre ${intent.selected_ids.length} registro(s) seleccionado(s).`;
      const proposal = propose(choice.skill.name, choice.skill.tools, plan.action, plan.args, { ...ctx, justificacion, datos_faltantes: ('datos_faltantes' in plan && Array.isArray(plan.datos_faltantes)) ? plan.datos_faltantes : [] });
      const out: IntentResponse = {
        ui_component: 'HITL_DIFF_CARD', proposal, diff_sha256: diffSha256(proposal.diffs),
        skill_loaded: { name: choice.skill.name, version: choice.skill.version, method: choice.method },
        provider_used: llm ? llm.provider : 'deterministic', model_used: llm ? llm.model : null,
      };
      return c.json(out);
    } catch (e) { return fail(c, e); }
  }, 'posts.create'));

  app.get('/admin/cowork/proposals/:id', requireAuth(async (c) => {
    const p = getProposal(c.req.param('id'), getCurrentTenantId());
    return p ? c.json({ proposal: p, diff_sha256: diffSha256(p.diffs) }) : problem(c, 404, 'proposal not found', { code: 'not_found' });
  }, 'posts.create'));

  app.post('/admin/cowork/proposals/:id/confirm', requireAuth(async (c, user) => {
    try {
      const req = ConfirmRequestSchema.safeParse(await jsonBody(c));
      if (!req.success) throw new CoworkError(400, 'approval_required', 'body must be {"approved": true|false, "diff_sha256": "<sha of the shown diff>"}');
      const p = getProposal(c.req.param('id'), getCurrentTenantId());
      if (!p) throw new CoworkError(404, 'not_found', 'proposal not found');
      if (req.data.approved === false) {
        assertActionPermission(user, p.action);
        const r = reject(p.proposal_id, ctxOf(user, p.trace_id), req.data.note);
        return c.json({ status: r.status, result: 'CANCELLED_BY_HUMAN', trace_id: p.trace_id });
      }
      if (p.action === 'legacy.request') {
        const r = await confirmLegacy(p.proposal_id, getCurrentTenantId(), user?.id ?? null, req.data.diff_sha256, forwardOf(c), (path, init) => Promise.resolve(app.request(path, init)));
        // The original handler's response travels back so fetch-based pages keep working unchanged.
        return c.json({ status: r.proposal.status, legacy_status: r.status, legacy_location: r.location, legacy_content_type: r.contentType, legacy_body: r.body.slice(0, 1_000_000), json_patch: p.patch, trace_id: p.trace_id });
      }
      assertActionPermission(user, p.action);
      const out = confirm(p.proposal_id, true, ctxOf(user, p.trace_id), runInTx, req.data.diff_sha256, req.data.note);
      return c.json({ status: out.proposal.status, json_patch: out.patch, trace_id: p.trace_id });
    } catch (e) { return legacyFail(c, e); }
  }, 'posts.create'));

  app.post('/admin/cowork/proposals/:id/reject', requireAuth(async (c, user) => {
    try {
      const p = getProposal(c.req.param('id'), getCurrentTenantId());
      if (!p) throw new CoworkError(404, 'not_found', 'proposal not found');
      assertActionPermission(user, p.action);
      const body = (await c.req.json().catch(() => ({}))) as { note?: unknown };
      const out = reject(p.proposal_id, ctxOf(user, p.trace_id), typeof body.note === 'string' ? body.note.slice(0, 500) : undefined);
      return c.json({ status: out.status });
    } catch (e) { return fail(c, e); }
  }, 'posts.create'));

  // End-to-end audit: selection -> skill -> proposal -> approval -> applied, plus chain integrity.
  app.get('/admin/cowork/trace/:traceId', requireAuth(async (c) => {
    const tid = getCurrentTenantId();
    const rows = getTrace(c.req.param('traceId'), tid);
    if (rows.length === 0) return problem(c, 404, 'trace not found', { code: 'not_found' });
    return c.json({ trace_id: c.req.param('traceId'), events: rows, chain: verifyTraceChain(tid) });
  }, 'posts.create'));

  // HITL card for gated legacy actions (HTML forms): approve -> the original handler runs once.
  app.post('/admin/cowork/proposals/:id/confirm-form', requireAuth(async (c, user) => {
    try {
      const body = await c.req.parseBody();
      const p = getProposal(c.req.param('id'), getCurrentTenantId());
      if (!p) throw new CoworkError(404, 'not_found', 'proposal not found');
      if (p.action !== 'legacy.request') {
        // Typed Co-Work action approved from the approvals queue (HTML form).
        assertActionPermission(user, p.action);
        confirm(p.proposal_id, true, ctxOf(user, p.trace_id), runInTx, String(body.diff_sha256 || ''));
        return c.redirect(`/admin/cowork?message=${encodeURIComponent('Cambio aplicado.')}&error=0`);
      }
      const r = await confirmLegacy(p.proposal_id, getCurrentTenantId(), user?.id ?? null, String(body.diff_sha256 || ''), forwardOf(c), (path, init) => Promise.resolve(app.request(path, init)));
      const back = typeof p.args.return_to === 'string' ? p.args.return_to : '/admin';
      // A failed original action must never look like success.
      if (r.status >= 400) return problem(c, r.status, `La acción aprobada falló (HTTP ${r.status}).`, { code: 'legacy_failed' });
      return c.redirect(r.location || back);
    } catch (e) { return legacyFail(c, e); }
  }));
  app.post('/admin/cowork/proposals/:id/reject-form', requireAuth(async (c, user) => {
    try {
      const p = getProposal(c.req.param('id'), getCurrentTenantId());
      if (!p) throw new CoworkError(404, 'not_found', 'proposal not found');
      const rb = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
      if (String(rb.diff_sha256 || '') !== diffSha256(p.diffs)) throw new CoworkError(409, 'diff_mismatch', 'the rejected card is not the stored proposal');
      reject(p.proposal_id, ctxOf(user, p.trace_id));
      const back = typeof p.args.return_to === 'string' ? p.args.return_to : '/admin/cowork';
      return c.redirect(`${back}${back.includes('?') ? '&' : '?'}message=${encodeURIComponent('Propuesta rechazada. No se cambió nada.')}&error=0`);
    } catch (e) { return fail(c, e); }
  }));

  // Human approvals queue: every pending proposal of the tenant (from the UI, the planner or MCP clients).
  app.get('/admin/cowork', requireAuth(async (c, user) => {
    const items = listPending(getCurrentTenantId()).map((p) => ({ ...p, sha: diffSha256(p.diffs) }));
    const html = coworkQueuePage(user, items, c.req.query('message') || undefined, c.req.query('error') === '1');
    return renderHtml ? renderHtml(c, html) : c.html(html); // renderHtml adds the CSP nonce for layout scripts
  }, 'posts.create'));

  // Owner-only kill-switch (stays reachable while the agent is off; see AGENT_OFF_ALLOWED).
  app.post('/admin/cowork/switch', requireAuth(async (c, user) => {
    if (getCurrentTenantId() !== null || user?.id !== 1) return problem(c, 403, 'owner only', { code: 'forbidden' });
    const body = (await c.req.json().catch(() => ({}))) as { enabled?: unknown };
    if (typeof body.enabled !== 'boolean') return problem(c, 400, 'body must be {"enabled": boolean}', { code: 'invalid_args' });
    setAppSetting('agent_enabled', body.enabled ? 'true' : 'false');
    appendTrace({ trace_id: `switch${Date.now()}`, stage: body.enabled ? 'approval' : 'denied', actor: 'human', data: { agent_enabled: body.enabled } }, null, user.id);
    return c.json({ agent_enabled: isAgentEnabled() });
  }));
}
