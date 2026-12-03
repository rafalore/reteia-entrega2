/**
 * agentic-triggers-routes.ts - Rutas de la UI de triggers del runtime agentico
 * (CW-93, slice 4).
 *
 *   GET  /admin/agentic/triggers              -> listado del tenant.
 *   GET  /admin/agentic/triggers/new          -> formulario de alta.
 *   POST /admin/agentic/triggers              -> crea (arma next_fire en
 *                                                schedule/rss).
 *   GET  /admin/agentic/triggers/:id          -> ficha + historial de eventos.
 *   GET  /admin/agentic/triggers/:id/edit     -> formulario de edicion.
 *   POST /admin/agentic/triggers/:id          -> guarda cambios (re-arma
 *                                                next_fire si toca config).
 *   POST /admin/agentic/triggers/:id/delete   -> borra el trigger.
 *   POST /admin/agentic/triggers/events/:eventId/confirm
 *                                             -> confirma un disparo que quedo
 *                                                esperando (autonomia 0).
 *
 * Gating doble (fail-closed), el mismo que el wizard de goals: flag opt-in
 * estricto agentic_runtime ON y feature premium del tenant. Todo CRUD se
 * scopea por tenant; el 404 es la respuesta de cualquier acceso cruzado.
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
import { listAgentGoals } from './agents/goals';
import {
  createAgentTrigger,
  getAgentTrigger,
  listAgentTriggers,
  updateAgentTrigger,
  deleteAgentTrigger,
  listTriggerEvents,
  getTriggerEvent,
  createTriggerSchema,
  type AgentTrigger,
  type TriggerType,
} from './agents/triggers';
import { computeNextFire, confirmTriggerEvent } from './agents/trigger-engine';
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
 * @summary Arma next_fire_at de un trigger schedule/rss recien creado o cuya
 * config cambio. Webhook e inbox no tienen proximo disparo (son por evento).
 */
function armNextFire(tenantId: string, trigger: AgentTrigger): void {
  if (trigger.type !== 'schedule' && trigger.type !== 'rss') return;
  const next = computeNextFire(trigger, Date.now());
  updateAgentTrigger(tenantId, trigger.id, { next_fire_at: next });
}

export function registerAgenticTriggersRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response
) {
  const triggerOr404 = (c: any, user: any, tenantId: string, id: string): AgentTrigger | Response => {
    const trigger = getAgentTrigger(tenantId, id);
    if (!trigger) {
      return renderHtml(c, views.agenticTriggersPage(user, [], undefined, 'Trigger no encontrado.'), 404);
    }
    return trigger;
  };

  app.get('/admin/agentic/triggers', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const triggers = listAgentTriggers(tenantIdOf(c));
    return renderHtml(
      c,
      views.agenticTriggersPage(user, triggers, c.req.query('message') || undefined, c.req.query('error') || undefined)
    );
  }));

  app.get('/admin/agentic/triggers/new', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    return renderHtml(
      c,
      views.agenticTriggerFormPage(user, listAgentGoals(tenantIdOf(c)), {
        error: c.req.query('error') || undefined,
      })
    );
  }));

  app.post('/admin/agentic/triggers', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const body = await c.req.parseBody();

    const rawDenied = body['denied_actions[]'];
    const denied = (Array.isArray(rawDenied) ? rawDenied : rawDenied ? [rawDenied] : []).map(String);
    const type = String(body.type || 'webhook') as TriggerType;
    const config: Record<string, unknown> = {};
    if (type === 'schedule') {
      const cron = String(body.cron || '').trim();
      if (cron) config.cron = cron;
    }
    if (type === 'inbox') {
      const keyword = String(body.keyword || '').trim();
      if (keyword) config.keyword = keyword;
    }
    if (type === 'rss') {
      const feedUrl = String(body.feed_url || '').trim();
      if (feedUrl) config.feed_url = feedUrl;
      const interval = Number(body.interval_min || 0);
      if (Number.isFinite(interval) && interval > 0) config.interval_min = Math.floor(interval);
    }

    const parsed = createTriggerSchema.safeParse({
      name: String(body.name || '').trim(),
      type,
      goal_id: String(body.goal_id || '').trim(),
      autonomy_level: Number(body.autonomy_level ?? 1),
      enabled: body.enabled === '1' || body.enabled === 'on',
      config,
      denied_actions: denied,
    });
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => issue.message)
        .join(' | ');
      return renderHtml(
        c,
        views.agenticTriggerFormPage(user, listAgentGoals(tenantId), { error: issues }),
        400
      );
    }

    const trigger = createAgentTrigger(tenantId, parsed.data);
    armNextFire(tenantId, trigger);
    audit(c, 'create', 'agent_trigger', trigger.id, `Trigger creado (name: ${trigger.name}, type: ${trigger.type})`);
    return c.redirect(`/admin/agentic/triggers/${encodeURIComponent(trigger.id)}?message=${encodeURIComponent('Trigger creado.')}`);
  }));

  app.get('/admin/agentic/triggers/:id', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const trigger = triggerOr404(c, user, tenantId, c.req.param('id'));
    if (trigger instanceof Response) return trigger;
    const goals = listAgentGoals(tenantId);
    const goal = goals.find((g) => g.id === trigger.goal_id) ?? null;
    const events = listTriggerEvents(tenantId).filter((e) => e.trigger_id === trigger.id).slice(0, 50);
    return renderHtml(
      c,
      views.agenticTriggerDetailPage(user, trigger, goal, events, {
        message: c.req.query('message') || undefined,
        error: c.req.query('error') || undefined,
      })
    );
  }));

  app.get('/admin/agentic/triggers/:id/edit', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const trigger = triggerOr404(c, user, tenantId, c.req.param('id'));
    if (trigger instanceof Response) return trigger;
    return renderHtml(
      c,
      views.agenticTriggerFormPage(user, listAgentGoals(tenantId), {
        trigger,
        error: c.req.query('error') || undefined,
      })
    );
  }));

  app.post('/admin/agentic/triggers/:id', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const id = c.req.param('id');
    const trigger = triggerOr404(c, user, tenantId, id);
    if (trigger instanceof Response) return trigger;

    const body = await c.req.parseBody();
    const rawDenied = body['denied_actions[]'];
    const denied = (Array.isArray(rawDenied) ? rawDenied : rawDenied ? [rawDenied] : []).map(String);
    const patch = {
      name: String(body.name || '').trim(),
      goal_id: String(body.goal_id || '').trim(),
      autonomy_level: Number(body.autonomy_level ?? 1) as 0 | 1 | 2,
      enabled: body.enabled === '1' || body.enabled === 'on',
      config: trigger.config,
      denied_actions: denied,
    };
    // Solo el nombre/goal/autonomia/enabled/deny-list se editan por formulario;
    // la config del evento se conserva (cambiarla es borrar y crear otro).
    const parsed = createTriggerSchema.safeParse({ ...patch, type: trigger.type });
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => issue.message).join(' | ');
      return renderHtml(
        c,
        views.agenticTriggerFormPage(user, listAgentGoals(tenantId), { trigger, error: issues }),
        400
      );
    }
    // El Zod ya valido tipos: usamos su salida tipada para el patch.
    updateAgentTrigger(tenantId, id, {
      name: parsed.data.name,
      goal_id: parsed.data.goal_id,
      autonomy_level: parsed.data.autonomy_level,
      enabled: parsed.data.enabled,
      config: trigger.config,
      denied_actions: parsed.data.denied_actions,
    });
    const fresh = getAgentTrigger(tenantId, id)!;
    armNextFire(tenantId, fresh);
    audit(c, 'update', 'agent_trigger', id, `Trigger actualizado (name: ${fresh.name})`);
    return c.redirect(`/admin/agentic/triggers/${encodeURIComponent(id)}?message=${encodeURIComponent('Cambios guardados.')}`);
  }));

  app.post('/admin/agentic/triggers/:id/delete', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const id = c.req.param('id');
    const trigger = triggerOr404(c, user, tenantId, id);
    if (trigger instanceof Response) return trigger;
    deleteAgentTrigger(tenantId, id);
    audit(c, 'delete', 'agent_trigger', id, `Trigger borrado (name: ${trigger.name})`);
    return c.redirect(`/admin/agentic/triggers?message=${encodeURIComponent('Trigger borrado. El historial de eventos quedo guardado.')}`);
  }));

  app.post('/admin/agentic/triggers/events/:eventId/confirm', requireAuth(async (c, user) => {
    if (!(await agenticEnabled(c))) {
      return renderHtml(c, views.agenticDisabledPage(user));
    }
    const tenantId = tenantIdOf(c);
    const eventId = c.req.param('eventId');
    const pending = getTriggerEvent(tenantId, eventId);
    if (!pending || !pending.trigger_id) {
      return c.redirect(`/admin/agentic/triggers?error=${encodeURIComponent('Evento no encontrado.')}`);
    }
    // La confirmacion re-chequea todo (flags, deny-list, presupuesto) antes de
    // ejecutar: entre el evento y el click pudo cambiar cualquier cosa.
    const result = await confirmTriggerEvent(tenantId, eventId);
    if (!result.ok) {
      return c.redirect(
        `/admin/agentic/triggers/${encodeURIComponent(pending.trigger_id)}?error=${encodeURIComponent(result.error)}`
      );
    }
    audit(c, 'confirm', 'agent_trigger', pending.trigger_id, 'Disparo confirmado por humano (autonomia 0)');
    return c.redirect(
      `/admin/agentic/triggers/${encodeURIComponent(pending.trigger_id)}?message=${encodeURIComponent('Ejecucion confirmada y disparada.')}`
    );
  }));
}
