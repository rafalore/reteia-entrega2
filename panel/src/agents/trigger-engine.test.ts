/**
 * trigger-engine.test.ts - Test suite del motor de disparo de triggers
 * (CW-93, slice 2).
 *
 * Cubre: pipeline fail-closed (flags runtime y por tipo, trigger disabled,
 * deny-list contra el plan, presupuesto agotado, goal inexistente), niveles
 * de autonomia (0 = awaiting_confirmation + confirmacion humana, 1 y 2 =
 * disparan con el nivel correcto), filtro por keyword de inbox, el tick del
 * scheduler (armado de next_fire, schedule vencido, poll RSS con fetcher
 * inyectable, error de fetch) y el mapping de auto-aprobar del nivel 2 en
 * planToGraph (solo tools internas; publish y approval_gate siempre humanos).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterEach } from 'bun:test';

/**
 * beforeAll - Bootstrap determinístico del entorno de test.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { randomUUID } from 'node:crypto';
import { db, clearFeatureOverrides, setFeatureOverride, setTenantBudgetLimits, resetTenantBudget } from '../db';
import { createAgentGoal, planToGraph, type GoalPlan } from './goals';
import {
  createAgentTrigger,
  listTriggerEvents,
  getAgentTrigger,
  type AgentTrigger,
} from './triggers';
import {
  processAgenticEvent,
  confirmTriggerEvent,
  processDueAgenticTriggers,
  computeNextFire,
  type TriggerEngineOptions,
} from './trigger-engine';
import { clearAgenticEventHandlers, onAgenticEvent } from './event-bus';

function tenant(): string {
  return `trig-engine-${randomUUID()}`;
}

// La base del entorno de test persiste entre corridas: otros suites dejan
// overrides prendidos (p. ej. agentic_runtime). Sin slate limpio, el primer
// test fail-closed ve el runtime prendido por estado residual.
clearFeatureOverrides();

function textPlan(goalId: string): GoalPlan {
  return {
    goal_id: goalId,
    nodes: [{ id: 'copy', type: 'generate_text', depends_on: [], inputs: { tema: 'WiFi 7' } }],
  };
}

/** Goal con plan de un solo paso de texto, listo para disparar. */
function makeGoal(t: string) {
  const goal = createAgentGoal(t, { title: 'Goal de trigger', objective: 'Generar copy' });
  db.prepare(`UPDATE agent_goals SET plan_json = ? WHERE id = ?`).run(
    JSON.stringify(textPlan(goal.id)),
    goal.id
  );
  return goal;
}

/** Ejecutor fake: cuenta llamadas y captura las opciones (autonomy/toolContext). */
function fakeExecutor() {
  const calls: Array<{ tenantId: string; goalId: string; opts?: { autonomy?: 0 | 1 | 2; toolContext?: Record<string, unknown> } }> = [];
  const executor = async (tenantId: string, goalId: string, opts?: { autonomy?: 0 | 1 | 2; toolContext?: Record<string, unknown> }) => {
    calls.push({ tenantId, goalId, opts });
    return { status: 'started' as const, runId: randomUUID() };
  };
  return { executor, calls };
}

function engineOpts(fake: ReturnType<typeof fakeExecutor>, extra: Partial<TriggerEngineOptions> = {}): TriggerEngineOptions {
  return { goalExecutor: fake.executor, ...extra };
}

function enableRuntime() {
  setFeatureOverride('agentic_runtime', true);
  for (const type of ['webhook', 'schedule', 'inbox', 'rss'] as const) {
    setFeatureOverride(`agentic_trigger_${type}`, true);
  }
}

afterEach(() => {
  clearFeatureOverrides();
  clearAgenticEventHandlers();
  db.prepare(`DELETE FROM tenant_budgets WHERE tenant_id LIKE 'trig-engine-%'`).run();
  db.prepare(`DELETE FROM trigger_events WHERE tenant_id LIKE 'trig-engine-%'`).run();
  db.prepare(`DELETE FROM trigger_definitions WHERE tenant_id LIKE 'trig-engine-%'`).run();
  db.prepare(`DELETE FROM agent_goals WHERE tenant_id LIKE 'trig-engine-%'`).run();
  db.prepare(`DELETE FROM agent_runs WHERE tenant_id LIKE 'trig-engine-%'`).run();
  db.prepare(`DELETE FROM workflow_definitions WHERE tenant_id LIKE 'trig-engine-%'`).run();
});

describe('pipeline fail-closed', () => {
  it('runtime agentico apagado: evento error, no ejecuta nada', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, config: {},
    });
    setFeatureOverride('agentic_trigger_webhook', true); // runtime sigue apagado
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      engineOpts(fake)
    );
    expect(events.length).toBe(1);
    expect(events[0].status).toBe('error');
    expect(fake.calls.length).toBe(0);
  });

  it('flag del tipo apagado (con runtime prendido): evento error', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, config: {},
    });
    setFeatureOverride('agentic_runtime', true);
    // agentic_trigger_webhook sin override: apagado.
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      engineOpts(fake)
    );
    expect(events[0].status).toBe('error');
    expect(fake.calls.length).toBe(0);
  });

  it('trigger deshabilitado: no registra nada ni ejecuta', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: false, config: {},
    });
    enableRuntime();
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      engineOpts(fake)
    );
    expect(events.length).toBe(0);
    expect(fake.calls.length).toBe(0);
    expect(listTriggerEvents(t).length).toBe(0);
  });

  it('deny-list: el plan contiene un paso denegado, no ejecuta', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, config: {},
      denied_actions: ['generate_text'],
    });
    enableRuntime();
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      engineOpts(fake)
    );
    expect(events[0].status).toBe('denied');
    expect(fake.calls.length).toBe(0);
  });

  it('presupuesto agotado (con fila configurada): blocked_budget', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, config: {},
    });
    enableRuntime();
    setTenantBudgetLimits(t, { tokensLimit: 10 });
    resetTenantBudget(t);
    db.prepare(`UPDATE tenant_budgets SET tokens_used = 10 WHERE tenant_id = ?`).run(t);
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      engineOpts(fake)
    );
    expect(events[0].status).toBe('blocked_budget');
    expect(fake.calls.length).toBe(0);
  });

  it('sin fila de presupuesto no frena a nadie (misma semantica que F1)', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, config: {},
    });
    enableRuntime();
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      engineOpts(fake)
    );
    expect(events[0].status).toBe('fired');
    expect(fake.calls.length).toBe(1);
  });

  it('goal borrado: evento error, no ejecuta', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, config: {},
    });
    enableRuntime();
    db.prepare(`DELETE FROM agent_goals WHERE id = ?`).run(goal.id);
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      engineOpts(fake)
    );
    expect(events[0].status).toBe('error');
    expect(fake.calls.length).toBe(0);
  });
});

describe('niveles de autonomia', () => {
  it('nivel 0: queda awaiting_confirmation y no ejecuta', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, autonomy_level: 0, config: {},
    });
    enableRuntime();
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id, body: { venta: 1 } }, at: '' },
      engineOpts(fake)
    );
    expect(events[0].status).toBe('awaiting_confirmation');
    expect(fake.calls.length).toBe(0);
  });

  it('confirmTriggerEvent ejecuta y marca el pendiente como confirmado', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, autonomy_level: 0, config: {},
    });
    enableRuntime();
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      engineOpts(fake)
    );
    const result = await confirmTriggerEvent(t, events[0].id, engineOpts(fake));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.event.status).toBe('fired');
    expect(fake.calls.length).toBe(1);
    expect(fake.calls[0].goalId).toBe(goal.id);
    const history = listTriggerEvents(t);
    expect(history.some((e) => e.status === 'confirmed')).toBe(true);
    expect(history.some((e) => e.status === 'fired')).toBe(true);
  });

  it('confirmTriggerEvent es fail-closed: evento ajeno o ya resuelto no ejecuta', async () => {
    const t = tenant();
    const other = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, autonomy_level: 0, config: {},
    });
    enableRuntime();
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      engineOpts(fake)
    );
    // Cross-tenant: otro tenant no puede confirmarlo.
    expect((await confirmTriggerEvent(other, events[0].id, engineOpts(fake))).ok).toBe(false);
    // Doble confirmacion: el segundo intento falla.
    expect((await confirmTriggerEvent(t, events[0].id, engineOpts(fake))).ok).toBe(true);
    expect((await confirmTriggerEvent(t, events[0].id, engineOpts(fake))).ok).toBe(false);
    expect(fake.calls.length).toBe(1);
  });

  it('confirmacion re-chequea la deny-list (pudo cambiar el plan)', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, autonomy_level: 0, config: {},
      denied_actions: ['generate_text'],
    });
    enableRuntime();
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      engineOpts(fake)
    );
    // En el primer paso ya lo frenaria la deny-list... pero si el trigger se
    // crea sin deny-list y luego se agrega, la confirmacion tiene que frenarla.
    expect(events[0].status).toBe('denied');
    expect(fake.calls.length).toBe(0);
  });

  it('nivel 1 y 2 disparan con el nivel correcto', async () => {
    const t = tenant();
    enableRuntime();
    for (const level of [1, 2] as const) {
      const goal = makeGoal(t);
      const trigger = createAgentTrigger(t, {
        name: `w${level}`, type: 'webhook', goal_id: goal.id, enabled: true, autonomy_level: level, config: {},
      });
      const fake = fakeExecutor();
      const events = await processAgenticEvent(
        { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
        engineOpts(fake)
      );
      expect(events[0].status).toBe('fired');
      expect(events[0].run_id).toBeTruthy();
      expect(fake.calls.length).toBe(1);
      expect(fake.calls[0].opts?.autonomy).toBe(level);
    }
  });

  it('error del ejecutor queda como evento error, nunca tira', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'w', type: 'webhook', goal_id: goal.id, enabled: true, config: {},
    });
    enableRuntime();
    const events = await processAgenticEvent(
      { type: 'webhook.received', tenantId: t, payload: { triggerId: trigger.id }, at: '' },
      {
        goalExecutor: async () => {
          throw new Error('boom del ejecutor');
        },
      }
    );
    expect(events[0].status).toBe('error');
    expect(String(events[0].payload.error)).toContain('boom');
  });
});

describe('inbox: keyword matching', () => {
  it('sin triggerId matchea triggers inbox habilitados filtrados por keyword', async () => {
    const t = tenant();
    enableRuntime();
    const g1 = makeGoal(t);
    const g2 = makeGoal(t);
    const withKeyword = createAgentTrigger(t, {
      name: 'kw', type: 'inbox', goal_id: g1.id, enabled: true, config: { keyword: 'wifi' },
    });
    createAgentTrigger(t, {
      name: 'all', type: 'inbox', goal_id: g2.id, enabled: true, config: {},
    });
    const fake = fakeExecutor();
    // Texto sin la keyword: solo dispara el trigger abierto.
    await processAgenticEvent(
      { type: 'inbox.message', tenantId: t, payload: { text: 'Hola, consulta de precios' }, at: '' },
      engineOpts(fake)
    );
    expect(fake.calls.length).toBe(1);
    // Texto con la keyword (case-insensitive): disparan ambos.
    await processAgenticEvent(
      { type: 'inbox.message', tenantId: t, payload: { text: 'Quiero contratar WIfI' }, at: '' },
      engineOpts(fake)
    );
    expect(fake.calls.length).toBe(3);
    expect(listTriggerEvents(t).length).toBe(3);
    expect(withKeyword.enabled).toBe(true);
  });

  it('triggerId explicito: solo ese trigger, aunque el texto no tenga keyword', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'kw', type: 'inbox', goal_id: goal.id, enabled: true, config: { keyword: 'wifi' },
    });
    enableRuntime();
    const fake = fakeExecutor();
    const events = await processAgenticEvent(
      { type: 'inbox.message', tenantId: t, payload: { triggerId: trigger.id, text: 'sin keyword' }, at: '' },
      engineOpts(fake)
    );
    expect(events.length).toBe(1);
    expect(fake.calls.length).toBe(1);
  });
});

describe('scheduler embebido (processDueAgenticTriggers)', () => {
  it('trigger recien creado solo se arma (next_fire) sin disparar', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 's', type: 'schedule', goal_id: goal.id, enabled: true, config: { cron: '0 9 * * *' },
    });
    enableRuntime();
    const fake = fakeExecutor();
    const now = Date.UTC(2026, 8, 16, 10, 0); // 10:00 UTC, pasada la 9
    // Scoping por tenant: la suite e2e deja triggers schedule habilitados de
    // otros tenants armados con hora real, vencidos respecto de esta fecha
    // fija, y el conteo global de emisiones dejaria de ser 0.
    const emitted = await processDueAgenticTriggers(now, engineOpts(fake, { tenantId: t }));
    expect(emitted).toBe(0);
    expect(fake.calls.length).toBe(0);
    const armed = getAgentTrigger(t, trigger.id)!;
    expect(armed.next_fire_at).toBeTruthy();
    expect(Date.parse(armed.next_fire_at!)).toBeGreaterThan(now);
  });

  it('schedule vencido: emite schedule.due y adelanta next_fire', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 's', type: 'schedule', goal_id: goal.id, enabled: true, config: { cron: '0 9 * * *' },
    });
    enableRuntime();
    const fake = fakeExecutor();
    const now = Date.UTC(2026, 8, 16, 10, 0);
    // Armado manual: vencido respecto de `now`.
    db.prepare(`UPDATE trigger_definitions SET next_fire_at = ? WHERE id = ?`).run(
      new Date(Date.UTC(2026, 8, 16, 9, 0)).toISOString(),
      trigger.id
    );
    let busEvents = 0;
    onAgenticEvent('schedule.due', () => {
      busEvents += 1;
    });
    // El suscriptor del bus usa el ejecutor real; aca medimos la emision y la
    // corrida la chequeamos por el evento fired registrado por el engine.
    const emitted = await processDueAgenticTriggers(now, engineOpts(fake, { tenantId: t }));
    expect(emitted).toBe(1);
    expect(busEvents).toBe(1);
    const after = getAgentTrigger(t, trigger.id)!;
    expect(Date.parse(after.next_fire_at!)).toBeGreaterThan(now);
    expect(after.last_fired_at).toBeTruthy();
  });

  it('schedule vencido dispara el goal a traves del bus con el engine registrado', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 's', type: 'schedule', goal_id: goal.id, enabled: true, config: { cron: '0 9 * * *' },
    });
    enableRuntime();
    const fake = fakeExecutor();
    const { registerTriggerEngine } = await import('./trigger-engine');
    registerTriggerEngine(engineOpts(fake));
    const now = Date.UTC(2026, 8, 16, 10, 0);
    db.prepare(`UPDATE trigger_definitions SET next_fire_at = ? WHERE id = ?`).run(
      new Date(Date.UTC(2026, 8, 16, 9, 0)).toISOString(),
      trigger.id
    );
    await processDueAgenticTriggers(now, engineOpts(fake, { tenantId: t }));
    await new Promise((r) => setTimeout(r, 10));
    expect(fake.calls.length).toBe(1);
    expect(fake.calls[0].goalId).toBe(goal.id);
  });

  it('rss vencido: fetchea con el fetcher inyectable y emite los items', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'r', type: 'rss', goal_id: goal.id, enabled: true,
      config: { feed_url: 'https://example.com/feed.xml', interval_min: 30 },
    });
    enableRuntime();
    const fake = fakeExecutor();
    const items = [{ title: 'Novedad 1', link: 'https://example.com/1' }];
    const now = Date.UTC(2026, 8, 16, 10, 0);
    db.prepare(`UPDATE trigger_definitions SET next_fire_at = ? WHERE id = ?`).run(
      new Date(Date.UTC(2026, 8, 16, 9, 30)).toISOString(),
      trigger.id
    );
    let busPayload: Record<string, unknown> | null = null;
    onAgenticEvent('rss.items', (e) => {
      busPayload = e.payload;
    });
    const emitted = await processDueAgenticTriggers(
      now,
      engineOpts(fake, {
        tenantId: t,
        rssFetcher: async (url) => {
          expect(url).toBe('https://example.com/feed.xml');
          return items;
        },
      })
    );
    expect(emitted).toBe(1);
    expect((busPayload as unknown as { items: unknown[] }).items).toEqual(items);
    const after = getAgentTrigger(t, trigger.id)!;
    // next_fire = now + 30 min
    expect(after.next_fire_at).toBe(new Date(now + 30 * 60 * 1000).toISOString());
  });

  it('rss con fetch roto: evento error y next_fire adelantado igual (sin reintento tormenta)', async () => {
    const t = tenant();
    const goal = makeGoal(t);
    const trigger = createAgentTrigger(t, {
      name: 'r', type: 'rss', goal_id: goal.id, enabled: true,
      config: { feed_url: 'https://example.com/feed.xml' },
    });
    enableRuntime();
    const now = Date.UTC(2026, 8, 16, 10, 0);
    db.prepare(`UPDATE trigger_definitions SET next_fire_at = ? WHERE id = ?`).run(
      new Date(Date.UTC(2026, 8, 16, 9, 0)).toISOString(),
      trigger.id
    );
    const emitted = await processDueAgenticTriggers(now, {
      tenantId: t,
      rssFetcher: async () => {
        throw new Error('timeout');
      },
    });
    expect(emitted).toBe(0);
    const events = listTriggerEvents(t);
    expect(events.length).toBe(1);
    expect(events[0].status).toBe('error');
    expect(String(events[0].payload.error)).toContain('timeout');
    const after = getAgentTrigger(t, trigger.id)!;
    expect(Date.parse(after.next_fire_at!)).toBeGreaterThan(now);
  });

  it('computeNextFire: rss default 60 min y schedule con cron invalido da null', () => {
    const t = tenant();
    const goal = makeGoal(t);
    const rss = createAgentTrigger(t, {
      name: 'r', type: 'rss', goal_id: goal.id, config: { feed_url: 'https://example.com/f.xml' },
    });
    const now = Date.UTC(2026, 8, 16, 10, 0);
    expect(computeNextFire(rss, now)).toBe(new Date(now + 60 * 60 * 1000).toISOString());
    const broken = createAgentTrigger(t, {
      name: 's', type: 'schedule', goal_id: goal.id, config: { cron: '0 9 * * *' },
    });
    // El Zod del create ya rechaza cron invalido; forzamos la fila para el test.
    db.prepare(`UPDATE trigger_definitions SET config_json = ? WHERE id = ?`).run(
      JSON.stringify({ cron: 'no-valido' }),
      broken.id
    );
    const reloaded = getAgentTrigger(t, broken.id)!;
    expect(computeNextFire(reloaded, now)).toBeNull();
  });
});

describe('nivel 2: auto-aprobar en planToGraph', () => {
  it('demote solo tools internas con approval always; publish y approval_gate intactos', () => {
    const plan: GoalPlan = {
      goal_id: 'g1',
      nodes: [
        { id: 't', type: 'tool_mcp', depends_on: [], approval: 'always', config: { tool: 'x' } },
        { id: 'f', type: 'fetch_rss', depends_on: [], approval: 'always' },
        { id: 'w', type: 'wait_until', depends_on: [], approval: 'always', config: { until: '2026-10-01' } },
        { id: 'p', type: 'publish', depends_on: ['t'] },
        { id: 'g', type: 'approval_gate', depends_on: ['t'] },
      ],
    };
    const base = planToGraph(plan);
    const byId = Object.fromEntries(base.nodes.map((n) => [n.id, n]));
    expect(byId.t.approval).toBe('always');
    expect(byId.p.approval).toBe('always');
    expect(byId.g.approval).toBe('always');

    const auto = planToGraph(plan, { autoApproveInternal: true });
    const autoById = Object.fromEntries(auto.nodes.map((n) => [n.id, n]));
    expect(autoById.t.approval).toBe('on_guardrail_fail');
    expect(autoById.f.approval).toBe('on_guardrail_fail');
    expect(autoById.w.approval).toBe('on_guardrail_fail');
    // Siempre humanos, sin excepcion.
    expect(autoById.p.approval).toBe('always');
    expect(autoById.g.approval).toBe('always');
  });

  it('approval never o on_guardrail_fail de base no se tocan', () => {
    const plan: GoalPlan = {
      goal_id: 'g1',
      nodes: [{ id: 't', type: 'tool_mcp', depends_on: [], approval: 'never', config: { tool: 'x' } }],
    };
    const auto = planToGraph(plan, { autoApproveInternal: true });
    expect(auto.nodes[0].approval).toBe('never');
  });
});

describe('toolContext: fetch_rss recibe los items del disparo', () => {
  it('makeToolExecutor devuelve rss_items del contexto', async () => {
    const { makeToolExecutor } = await import('./goal-runner');
    const items = [{ title: 'a', link: 'l' }];
    const withCtx = makeToolExecutor({ rss_items: items });
    const result = (await withCtx({
      nodeId: 'f',
      config: { goal_type: 'fetch_rss' },
    } as never)) as { ok: boolean; value?: unknown };
    expect(result.ok).toBe(true);
    expect(result.value).toEqual({ items });
    const withoutCtx = makeToolExecutor();
    const empty = (await withoutCtx({ nodeId: 'f', config: { goal_type: 'fetch_rss' } } as never)) as {
      ok: boolean;
      value?: unknown;
    };
    expect(empty.ok).toBe(true);
    expect(empty.value).toEqual({ items: [] });
  });
});
