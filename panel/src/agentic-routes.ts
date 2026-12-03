/**
 * agentic-routes.ts - Rutas del wizard de goals del runtime agentico v2
 * (CW-92, slice 3).
 *
 * Wires del goal model (src/agents/goals.ts) al panel admin:
 *   GET  /admin/agentic                      -> listado de goals del tenant.
 *   GET  /admin/agentic/new                  -> wizard guiado (canal, cantidad,
 *                                               fechas, tono).
 *   POST /admin/agentic                      -> crea el goal (draft).
 *   GET  /admin/agentic/goals/:id            -> detalle: dialogo + plan editable.
 *   POST /admin/agentic/goals/:id/dialogue   -> responde al supervisor (el
 *                                               supervisor puede volver a
 *                                               preguntar, max 3 rondas).
 *   POST /admin/agentic/goals/:id/plan/generate -> planifica con IA (planner).
 *   POST /admin/agentic/goals/:id/plan       -> guarda el plan editado a mano
 *                                               (validado con Zod; nunca se
 *                                               ejecuta un plan invalido).
 *   POST /admin/agentic/goals/:id/execute    -> dispara la corrida contra el
 *                                               orchestrator v2 (preflight
 *                                               sincronico de validacion +
 *                                               cupo; la corrida corre en
 *                                               background).
 *
 * Bandeja de aprobaciones HITL (CW-96), mismo gating doble:
 *   GET  /admin/agentic/approvals             -> bandeja: nodos/goals pausados
 *                                               esperando decision del tenant.
 *   POST /admin/agentic/approvals/:runId/:nodeId/resolve -> aprueba o rechaza
 *                                               el gate (resolveNodeApproval).
 *                                               En la aprobacion, si el
 *                                               artefacto es una propuesta de
 *                                               servicio protegido (CW-106),
 *                                               de tenant protegido (CW-108) u
 *                                               Odoo (CW-83), applyServiceProposal
 *                                               / applyTenantProposal /
 *                                               applyOdooProposal aplican el
 *                                               cambio real con actor humano.
 *   GET  /admin/agent-audit                -> auditoria del agent_audit_log
 *                                               append-only (CW-83): acciones
 *                                               agente-vs-humano sobre Odoo,
 *                                               filtrable y paginada. Owner-only.
 *   POST /admin/agentic/approvals/:runId/:nodeId/edit    -> corrige el
 *                                               artefacto a mano y cierra el
 *                                               nodo (editNodeArtifact).
 *   POST /admin/agentic/goals/:id/resume      -> reanuda la ultima corrida
 *                                               pendiente del goal (resumeGoal
 *                                               en background).
 *
 * Gating doble (fail-closed): flag opt-in estricto agentic_runtime ON y la
 * feature premium del tenant. Con cualquiera de las dos apagada, la pagina
 * informativa manda al usuario a /admin/modules.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { getTenantContext } from './tenant';
import { audit } from './rbac';
import { hasFeatureForRequest } from './features';
import { isAgenticRuntimeEnabled } from './agents/runtime-feature';
import {
  createAgentGoal,
  getAgentGoal,
  listAgentGoals,
  updateAgentGoal,
  appendGoalDialogue,
  supervisorConverse,
  canAskMore,
  planGoal,
  extractJson,
  goalPlanSchema,
  type AgentGoal,
  type GoalDraft,
} from './agents/goals';
import { executeGoal, preflightGoalExecution, resumeGoal } from './agents/goal-runner';
import { resolveNodeApproval, editNodeArtifact } from './agents/orchestrator-v2';
import { listPendingApprovals, listResumableRuns } from './agents/approvals';
import { applyServiceProposal } from './agents/service-tools';
import { applyTenantProposal } from './agents/tenant-tools';
import { applyOdooProposal, listAgentAudit } from './agents/odoo-tools';
import { applyHomeProposal } from './agents/home-tools';
import { getAgentRun } from './db';
import * as views from './views';

/**
 * @summary Gate del runtime agentico: opt-in estricto + entitlement premium.
 */
async function agenticEnabled(c: any): Promise<boolean> {
  if (!isAgenticRuntimeEnabled()) return false;
  return hasFeatureForRequest('agentic_runtime', c);
}

/**
 * @summary Tenant efectivo del request: el dueno opera en 'default'.
 */
function tenantIdOf(c: any): string {
  const ctx = getTenantContext(c);
  return ctx.tenantId ?? 'default';
}

/**
 * @summary AgentGoal -> GoalDraft (lo que ven el supervisor y el planner).
 */
function toDraft(goal: AgentGoal): GoalDraft {
  return {
    id: goal.id,
    title: goal.title,
    description: goal.description,
    objective: goal.objective,
    channels: goal.channels,
    constraints: goal.constraints,
    tone: goal.tone,
  };
}

export function registerAgenticRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response
) {
  /**
   * @summary 404 de goal: lista con error (fail-closed, mismo layout admin).
   */
  const goalOr404 = (c: any, user: any, tenantId: string, id: string): AgentGoal | Response => {
    const goal = getAgentGoal(tenantId, id);
    if (!goal) {
      return renderHtml(c, views.agenticGoalsPage(user, [], undefined, 'Goal no encontrado.'), 404);
    }
    return goal;
  };

  app.get('/admin/agentic', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const goals = listAgentGoals(tenantIdOf(c));
    return renderHtml(
      c,
      views.agenticGoalsPage(user, goals, c.req.query('message') || undefined, c.req.query('error') || undefined)
    );
  }));

  app.get('/admin/agentic/new', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    return renderHtml(c, views.agenticGoalWizardPage(user, c.req.query('error') || undefined));
  }));

  app.post('/admin/agentic', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const body = await c.req.parseBody();
    const title = String(body.title || '').trim();
    const objective = String(body.objective || '').trim();
    if (!title || !objective) {
      return renderHtml(c, views.agenticGoalWizardPage(user, 'Titulo y objetivo son obligatorios.'), 400);
    }

    const rawChannels = body['channels[]'];
    const channels = (Array.isArray(rawChannels) ? rawChannels : rawChannels ? [rawChannels] : []).map(String);
    const quantity = Number(body.quantity || 0);
    const deadline = String(body.deadline || '').trim();
    const constraints: Record<string, unknown> = {};
    if (Number.isFinite(quantity) && quantity > 0) constraints.quantity = Math.floor(quantity);
    if (deadline) constraints.deadline = deadline;
    const tone = String(body.tone || '').trim() || null;
    if (tone) constraints.tone = tone;

    const goal = createAgentGoal(tenantIdOf(c), {
      title,
      objective,
      description: String(body.description || '').trim(),
      channels,
      constraints,
      tone,
      preset: (['conservador', 'equilibrado', 'maxima'] as const).includes(body.preset as any)
        ? (body.preset as AgentGoal['preset'])
        : 'equilibrado',
      created_by: user.username ?? null,
    });
    audit(c, 'create', 'agent_goal', goal.id, `Goal creado desde el wizard (title: ${goal.title})`);
    return c.redirect(`/admin/agentic/goals/${encodeURIComponent(goal.id)}`);
  }));

  app.get('/admin/agentic/goals/:id', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const goal = goalOr404(c, user, tenantIdOf(c), c.req.param('id'));
    if (goal instanceof Response) return goal;
    return renderHtml(c, views.agenticGoalDetailPage(user, goal, {
      message: c.req.query('message') || undefined,
      error: c.req.query('error') || undefined,
    }));
  }));

  app.post('/admin/agentic/goals/:id/dialogue', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const id = c.req.param('id');
    const goal = goalOr404(c, user, tenantId, id);
    if (goal instanceof Response) return goal;

    const body = await c.req.parseBody();
    const answer = String(body.answer || '').trim();
    if (!answer) {
      return c.redirect(`/admin/agentic/goals/${encodeURIComponent(id)}?error=${encodeURIComponent('La respuesta no puede estar vacia.')}`);
    }
    appendGoalDialogue(tenantId, id, { role: 'user', content: answer });
    audit(c, 'dialogue', 'agent_goal', id, 'Respuesta del usuario al supervisor');

    // El supervisor puede volver a preguntar (max 3 rondas); pasado ese limite
    // el wizard sigue con lo que tenga.
    const fresh = getAgentGoal(tenantId, id)!;
    if (canAskMore(fresh.dialogue)) {
      const reply = await supervisorConverse({ goal: toDraft(fresh), dialogue: fresh.dialogue });
      if (!reply.sufficient && reply.questions.length > 0) {
        appendGoalDialogue(tenantId, id, { role: 'supervisor', content: reply.questions.join('\n') });
      }
    }
    return c.redirect(`/admin/agentic/goals/${encodeURIComponent(id)}`);
  }));

  app.post('/admin/agentic/goals/:id/plan/generate', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const id = c.req.param('id');
    const goal = goalOr404(c, user, tenantId, id);
    if (goal instanceof Response) return goal;

    const result = await planGoal({ goal: toDraft(goal) });
    if (!result.ok) {
      const detail = result.issues.length > 0 ? ` ${result.issues.join(' | ')}` : '';
      return c.redirect(
        `/admin/agentic/goals/${encodeURIComponent(id)}?error=${encodeURIComponent(`${result.error}${detail}`)}`
      );
    }
    updateAgentGoal(tenantId, id, { plan: result.plan });
    audit(c, 'plan', 'agent_goal', id, 'Plan generado por el planner (IA)');
    return c.redirect(
      `/admin/agentic/goals/${encodeURIComponent(id)}?message=${encodeURIComponent('Plan generado. Revisalo y editalo a mano si queres antes de ejecutar.')}`
    );
  }));

  app.post('/admin/agentic/goals/:id/plan', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const id = c.req.param('id');
    const goal = goalOr404(c, user, tenantId, id);
    if (goal instanceof Response) return goal;

    const body = await c.req.parseBody();
    const raw = String(body.plan_json || '');
    const extracted = extractJson(raw);
    if (!extracted.ok) {
      return c.redirect(
        `/admin/agentic/goals/${encodeURIComponent(id)}?error=${encodeURIComponent(`Plan invalido: ${extracted.error}`)}`
      );
    }
    const validated = goalPlanSchema.safeParse(extracted.value);
    if (!validated.success) {
      const issues = validated.error.issues
        .map((issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`)
        .join(' | ');
      return c.redirect(
        `/admin/agentic/goals/${encodeURIComponent(id)}?error=${encodeURIComponent(`Plan invalido: ${issues}`)}`
      );
    }
    if (validated.data.goal_id !== id) {
      return c.redirect(
        `/admin/agentic/goals/${encodeURIComponent(id)}?error=${encodeURIComponent(`El goal_id del plan (${validated.data.goal_id}) no coincide con este goal (${id}).`)}`
      );
    }
    updateAgentGoal(tenantId, id, { plan: validated.data });
    audit(c, 'plan_edit', 'agent_goal', id, 'Plan editado a mano (gate humano)');
    return c.redirect(
      `/admin/agentic/goals/${encodeURIComponent(id)}?message=${encodeURIComponent('Plan guardado. El humano manda: se ejecuta exactamente esto.')}`
    );
  }));

  app.post('/admin/agentic/goals/:id/execute', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const id = c.req.param('id');
    const goal = goalOr404(c, user, tenantId, id);
    if (goal instanceof Response) return goal;

    // Validacion + cupo sincronicos: si entra a la cola o el plan esta roto,
    // el usuario se entera en el redirect. La corrida en si se dispara en
    // background para no trabar el POST (puede tardar minutos con gates HITL).
    const preflight = preflightGoalExecution(tenantId, id);
    if (preflight.status === 'error') {
      return c.redirect(
        `/admin/agentic/goals/${encodeURIComponent(id)}?error=${encodeURIComponent(preflight.error ?? 'No se pudo ejecutar el goal.')}`
      );
    }
    if (preflight.status === 'queued') {
      audit(c, 'execute', 'agent_goal', id, 'Ejecucion encolada (sin cupo)');
      return c.redirect(
        `/admin/agentic/goals/${encodeURIComponent(id)}?message=${encodeURIComponent('Goal encolado: se ejecuta automaticamente cuando se libere cupo.')}`
      );
    }
    // CW-131.4: ventana de corridas/hora llena (rate-limit por tenant).
    if (preflight.status === 'rate_limited') {
      audit(c, 'execute', 'agent_goal', id, 'Ejecucion rechazada (rate-limit de corridas/hora)');
      return c.redirect(
        `/admin/agentic/goals/${encodeURIComponent(id)}?error=${encodeURIComponent('Limite de corridas por hora alcanzado para este workspace. Espera a que se libere la ventana de 1 hora.')}`
      );
    }

    // Idempotente: executeGoal vuelve a pedir cupo (ya 'active', no-op) y corre.
    void Promise.resolve()
      .then(() => executeGoal(tenantId, id))
      .catch((err) => console.error(`[goal-runner] ejecucion en background fallo (${id}):`, err));
    audit(c, 'execute', 'agent_goal', id, 'Ejecucion disparada');
    return c.redirect(
      `/admin/agentic/goals/${encodeURIComponent(id)}?message=${encodeURIComponent('Ejecucion disparada. Los pasos publish frenan en aprobacion humana.')}`
    );
  }));

  // ============================================================================
  // Bandeja de aprobaciones HITL (CW-96)
  // ============================================================================

  /**
   * @summary 404 de corrida para la bandeja: valida pertenencia al tenant
   * (fail-closed) antes de tocar el gate. Sin esto, resolveNodeApproval y
   * editNodeArtifact (run-scoped) resolverian gates de corridas ajenas.
   */
  const runOr404 = (c: any, user: any, tenantId: string, runId: string): { runId: string } | Response => {
    const run = getAgentRun(runId);
    if (!run || run.tenant_id !== tenantId) {
      return renderHtml(
        c,
        views.agenticApprovalsPage(user, listPendingApprovals(tenantId), listResumableRuns(tenantId), {
          error: 'Corrida no encontrada.',
        }),
        404
      );
    }
    return { runId };
  };

  app.get('/admin/agentic/approvals', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    return renderHtml(
      c,
      views.agenticApprovalsPage(user, listPendingApprovals(tenantId), listResumableRuns(tenantId), {
        message: c.req.query('message') || undefined,
        error: c.req.query('error') || undefined,
      })
    );
  }));

  // CW-83: vista de auditoria del agent/human audit log sobre Odoo
  // (agent_audit_log, append-only). Owner-only (mismo criterio que el item de
  // menu): el dueño audita las acciones agente-vs-humano de su instalacion.
  // Filtros por query: scope, actor, result, from, to, page (50/pagina).
  app.get('/admin/agent-audit', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    if (!(user && user.id === 1 && !user.tenant_id)) {
      return renderHtml(
        c,
        views.layout('Acceso denegado', `
          <section class="hero">
            <h1>Acceso denegado</h1>
            <p>La auditoría de agentes es exclusiva del dueño de la instalación.</p>
          </section>
        `, user),
        403
      );
    }
    const page = listAgentAudit({
      tenantId: tenantIdOf(c),
      scope: c.req.query('scope') || undefined,
      actor: c.req.query('actor') || undefined,
      result: c.req.query('result') || undefined,
      from: c.req.query('from') || undefined,
      to: c.req.query('to') || undefined,
      page: parseInt(c.req.query('page') || '1', 10) || 1,
      perPage: 50,
    });
    return renderHtml(c, views.agentAuditPage(user, page, {
      scope: c.req.query('scope') || '',
      actor: c.req.query('actor') || '',
      result: c.req.query('result') || '',
      from: c.req.query('from') || '',
      to: c.req.query('to') || '',
    }));
  }));

  app.post('/admin/agentic/approvals/:runId/:nodeId/resolve', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const runId = c.req.param('runId');
    const nodeId = c.req.param('nodeId');
    const checked = runOr404(c, user, tenantId, runId);
    if (checked instanceof Response) return checked;

    const body = await c.req.parseBody();
    const decision = String(body.decision || '');
    if (decision !== 'approve' && decision !== 'reject') {
      return c.redirect(
        `/admin/agentic/approvals?error=${encodeURIComponent('Decision invalida: usa approve o reject.')}`
      );
    }
    const reason = String(body.reason || '').trim() || undefined;
    // CW-106: si el artefacto del nodo es una propuesta de cambio de servicio
    // protegido (tool_mcp enable/disable sobre feature premium o default-OFF),
    // el efecto real se aplica recien aca, con el visto bueno humano. Sin esto,
    // aprobar el gate solo reanudaria la corrida y el cambio nunca llegaria a
    // feature_overrides: el executor no vuelve a correr.
    if (decision === 'approve') {
      const applied = applyServiceProposal(runId, nodeId, tenantId, user.username ?? 'human');
      if (applied && !applied.ok) {
        return c.redirect(
          `/admin/agentic/approvals?error=${encodeURIComponent(`La propuesta de servicio no se pudo aplicar: ${applied.error}`)}`
        );
      }
      if (applied) {
        audit(c, 'approve_service_change', 'agent_run', runId, `Servicio aplicado tras aprobacion: ${JSON.stringify(applied.value)}`);
      }
      // CW-108: mismo patron para propuestas de tenants (create/suspend/
      // reactivate): el efecto real se aplica aca, con actor humano.
      const tenantApplied = applyTenantProposal(runId, nodeId, tenantId, user.username ?? 'human');
      if (tenantApplied && !tenantApplied.ok) {
        return c.redirect(
          `/admin/agentic/approvals?error=${encodeURIComponent(`La propuesta de tenant no se pudo aplicar: ${tenantApplied.error}`)}`
        );
      }
      if (tenantApplied) {
        audit(c, 'approve_tenant_change', 'agent_run', runId, `Tenant aplicado tras aprobacion: ${JSON.stringify(tenantApplied.value)}`);
      }
      // CW-83: mismo patron para propuestas Odoo (escrituras crm/sale/
      // subscription): el efecto real se aplica aca, con actor humano, y la
      // ejecucion queda en el audit log append-only (actor 'human').
      const odooApplied = await applyOdooProposal(runId, nodeId, tenantId, user.username ?? 'human');
      if (odooApplied && !odooApplied.ok) {
        return c.redirect(
          `/admin/agentic/approvals?error=${encodeURIComponent(`La propuesta de Odoo no se pudo aplicar: ${odooApplied.error}`)}`
        );
      }
      if (odooApplied) {
        audit(c, 'approve_odoo_change', 'agent_run', runId, `Odoo aplicado tras aprobacion: ${JSON.stringify(odooApplied.value)}`);
      }
      // CW-138: mismo patron para propuestas del home agéntico (crear_borrador):
      // la corrida solo propone; el efecto real (INSERT en drafts con status
      // 'pending') se aplica aca, con actor humano.
      const homeApplied = applyHomeProposal(runId, nodeId, tenantId, user.username ?? 'human');
      if (homeApplied && !homeApplied.ok) {
        return c.redirect(
          `/admin/agentic/approvals?error=${encodeURIComponent(`La propuesta del home no se pudo aplicar: ${homeApplied.error}`)}`
        );
      }
      if (homeApplied) {
        audit(c, 'approve_home_change', 'agent_run', runId, `Home aplicado tras aprobacion: ${JSON.stringify(homeApplied.value)}`);
      }
    }
    try {
      resolveNodeApproval(runId, nodeId, { approve: decision === 'approve', reason }, { tenantId });
    } catch (err) {
      return c.redirect(
        `/admin/agentic/approvals?error=${encodeURIComponent(`No se pudo resolver el gate: ${(err as Error).message}`)}`
      );
    }
    audit(c, decision === 'approve' ? 'approve' : 'reject', 'agent_run', runId, `Gate ${nodeId}: ${decision}${reason ? ` (${reason})` : ''}`);
    const msg = decision === 'approve'
      ? 'Paso aprobado. Cuando la corrida no tenga mas frenos, reanudala desde aca.'
      : 'Paso rechazado. Podes corregir el resultado a mano y reanudar la corrida.';
    return c.redirect(`/admin/agentic/approvals?message=${encodeURIComponent(msg)}`);
  }));

  app.post('/admin/agentic/approvals/:runId/:nodeId/edit', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const runId = c.req.param('runId');
    const nodeId = c.req.param('nodeId');
    const checked = runOr404(c, user, tenantId, runId);
    if (checked instanceof Response) return checked;

    const body = await c.req.parseBody();
    const raw = String(body.artifact ?? '');
    if (!raw.trim()) {
      return c.redirect(
        `/admin/agentic/approvals?error=${encodeURIComponent('El contenido editado no puede estar vacio.')}`
      );
    }
    // Misma semantica que la via programatica: el valor es `unknown`. Si el
    // texto es JSON valido se guarda parseado; si no, se guarda como texto.
    let value: unknown = raw;
    try {
      value = JSON.parse(raw);
    } catch {
      value = raw;
    }
    const reason = String(body.reason || '').trim() || undefined;
    try {
      editNodeArtifact(runId, nodeId, value, { reason, tenantId });
    } catch (err) {
      return c.redirect(
        `/admin/agentic/approvals?error=${encodeURIComponent(`No se pudo editar: ${(err as Error).message}`)}`
      );
    }
    audit(c, 'edit_artifact', 'agent_run', runId, `Artefacto del nodo ${nodeId} editado a mano${reason ? ` (${reason})` : ''}`);
    return c.redirect(
      `/admin/agentic/approvals?message=${encodeURIComponent('Resultado corregido a mano. Reanuda la corrida para que siga desde este paso.')}`
    );
  }));

  app.post('/admin/agentic/goals/:id/resume', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const id = c.req.param('id');
    const goal = goalOr404(c, user, tenantId, id);
    if (goal instanceof Response) return goal;

    // Igual que execute: la reanudacion corre en background (puede tardar con
    // gates HITL) y los errores sincronicos (goal sin corrida pendiente) se
    // ven en la bandeja como ausencia de boton Reanudar.
    void Promise.resolve()
      .then(() => resumeGoal(tenantId, id))
      .catch((err) => console.error(`[goal-runner] reanudacion en background fallo (${id}):`, err));
    audit(c, 'resume', 'agent_goal', id, 'Reanudacion disparada desde la bandeja de aprobaciones');
    return c.redirect(
      `/admin/agentic/approvals?message=${encodeURIComponent('Corrida reanudada en segundo plano. Si frena de nuevo, vuelve a aparecer aca.')}`
    );
  }));
}
