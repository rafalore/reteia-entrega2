/**
 * triggers.test.ts - Test suite del modelo de triggers + flags por tipo +
 * event bus interno (CW-93, slice 1).
 *
 * Cubre: validacion Zod (config por tipo, cron invalido rechazado), CRUD con
 * aislamiento por tenant, token de webhook (generado, buscable, fail-closed),
 * deny-list contra el plan, auditoria de eventos con scoping por tenant,
 * flags OFF-by-default (fail-closed, ningun preset los prende) y el bus de
 * eventos (suscripcion, desuscripcion, dispatch no bloqueante, limpieza).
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
import {
  createAgentTrigger,
  getAgentTrigger,
  findTriggerByWebhookToken,
  listAgentTriggers,
  updateAgentTrigger,
  markTriggerFired,
  deleteAgentTrigger,
  planDeniedActions,
  recordTriggerEvent,
  listTriggerEvents,
  getTriggerEvent,
  type CreateTriggerInput,
} from './triggers';
import { isTriggerTypeEnabled, triggerFeatureName } from './trigger-feature';
import {
  onAgenticEvent,
  emitAgenticEvent,
  clearAgenticEventHandlers,
  AGENTIC_TRIGGER_EVENT_TYPES,
} from './event-bus';
import { DEFAULT_OFF_FEATURES, MODULES_BY_FEATURE, applyPreset, TOGGLEABLE_FEATURES } from '../modules';
import { resolveModuleSync } from '../modules-views';
import { getFeatureOverride, setFeatureOverride, deleteFeatureOverride, clearFeatureOverrides, db } from '../db';
import type { GoalPlan } from './goals';

const TENANT_A = 'trig-test-tenant-a';
const TENANT_B = 'trig-test-tenant-b';

function baseInput(overrides: Partial<CreateTriggerInput> = {}): CreateTriggerInput {
  return {
    name: 'Trigger de prueba',
    type: 'schedule',
    goal_id: randomUUID(),
    config: { cron: '0 9 * * *' },
    ...overrides,
  };
}

afterEach(() => {
  db.prepare(`DELETE FROM trigger_definitions WHERE tenant_id IN (?, ?)`).run(TENANT_A, TENANT_B);
  db.prepare(`DELETE FROM trigger_events WHERE tenant_id IN (?, ?)`).run(TENANT_A, TENANT_B);
  clearFeatureOverrides();
  clearAgenticEventHandlers();
});

describe('createTriggerSchema (via createAgentTrigger)', () => {
  it('crea un trigger valido con defaults (enabled off, autonomia 1)', () => {
    const t = createAgentTrigger(TENANT_A, baseInput());
    expect(t.id).toBeTruthy();
    expect(t.enabled).toBe(false);
    expect(t.autonomy_level).toBe(1);
    expect(t.denied_actions).toEqual([]);
    expect(t.type).toBe('schedule');
    expect(t.config.cron).toBe('0 9 * * *');
    expect(t.tenant_id).toBe(TENANT_A);
  });

  it('rechaza input sin nombre o con goal vacio', () => {
    expect(() => createAgentTrigger(TENANT_A, baseInput({ name: '' }))).toThrow();
    expect(() => createAgentTrigger(TENANT_A, baseInput({ goal_id: '' }))).toThrow();
  });

  it('rechaza tipos desconocidos', () => {
    expect(() =>
      createAgentTrigger(TENANT_A, baseInput({ type: 'telegram' as never }))
    ).toThrow();
  });

  it('schedule: exige cron y valida su sintaxis', () => {
    expect(() =>
      createAgentTrigger(TENANT_A, baseInput({ config: {} }))
    ).toThrow(/cron/i);
    expect(() =>
      createAgentTrigger(TENANT_A, baseInput({ config: { cron: '65 9 * * *' } }))
    ).toThrow(/cron/i);
    expect(() =>
      createAgentTrigger(TENANT_A, baseInput({ config: { cron: 'cada mañana' } }))
    ).toThrow(/cron/i);
  });

  it('rss: exige feed_url valida', () => {
    expect(() =>
      createAgentTrigger(TENANT_A, baseInput({ type: 'rss', config: {} }))
    ).toThrow(/feed_url|RSS/i);
    expect(() =>
      createAgentTrigger(TENANT_A, baseInput({ type: 'rss', config: { feed_url: 'no-es-url' } }))
    ).toThrow();
    const ok = createAgentTrigger(
      TENANT_A,
      baseInput({ type: 'rss', config: { feed_url: 'https://example.com/feed.xml', interval_min: 15 } })
    );
    expect(ok.config.interval_min).toBe(15);
  });

  it('rss: interval_min tiene piso de 5 minutos', () => {
    expect(() =>
      createAgentTrigger(
        TENANT_A,
        baseInput({ type: 'rss', config: { feed_url: 'https://example.com/feed.xml', interval_min: 1 } })
      )
    ).toThrow();
  });

  it('deny-list solo acepta tipos de paso conocidos', () => {
    expect(() =>
      createAgentTrigger(TENANT_A, baseInput({ denied_actions: ['publish', 'hack'] as never }))
    ).toThrow();
    const t = createAgentTrigger(TENANT_A, baseInput({ denied_actions: ['publish', 'tool_mcp'] }));
    expect(t.denied_actions).toEqual(['publish', 'tool_mcp']);
  });
});

describe('CRUD con aislamiento por tenant', () => {
  it('get/list/update/delete quedan en el tenant', () => {
    const a = createAgentTrigger(TENANT_A, baseInput({ name: 'A' }));
    createAgentTrigger(TENANT_B, baseInput({ name: 'B' }));

    expect(listAgentTriggers(TENANT_A).map((t) => t.name)).toEqual(['A']);
    expect(listAgentTriggers(TENANT_B).map((t) => t.name)).toEqual(['B']);
    expect(getAgentTrigger(TENANT_B, a.id)).toBeNull();

    expect(updateAgentTrigger(TENANT_B, a.id, { name: 'secuestro' })).toBeNull();
    expect(getAgentTrigger(TENANT_A, a.id)!.name).toBe('A');

    const updated = updateAgentTrigger(TENANT_A, a.id, { enabled: true, autonomy_level: 2 });
    expect(updated!.enabled).toBe(true);
    expect(updated!.autonomy_level).toBe(2);

    expect(deleteAgentTrigger(TENANT_B, a.id)).toBe(false);
    expect(deleteAgentTrigger(TENANT_A, a.id)).toBe(true);
    expect(getAgentTrigger(TENANT_A, a.id)).toBeNull();
  });

  it('markTriggerFired guarda last_fired_at y el proximo next_fire_at', () => {
    const t = createAgentTrigger(TENANT_A, baseInput());
    markTriggerFired(TENANT_A, t.id, '2026-10-01T09:00:00.000Z');
    const after = getAgentTrigger(TENANT_A, t.id)!;
    expect(after.last_fired_at).toBeTruthy();
    expect(after.next_fire_at).toBe('2026-10-01T09:00:00.000Z');
  });
});

describe('webhook: token', () => {
  it('genera un token al crear y lo expone', () => {
    const t = createAgentTrigger(TENANT_A, baseInput({ type: 'webhook', config: {} }));
    expect(t.webhook_token).toBeTruthy();
    expect(String(t.webhook_token).length).toBeGreaterThanOrEqual(8);
    expect(t.config.token).toBe(t.webhook_token);
  });

  it('findTriggerByWebhookToken encuentra el trigger sin conocer el tenant', () => {
    const t = createAgentTrigger(TENANT_A, baseInput({ type: 'webhook', config: {} }));
    const found = findTriggerByWebhookToken(t.webhook_token!);
    expect(found!.id).toBe(t.id);
    expect(found!.tenant_id).toBe(TENANT_A);
  });

  it('fail-closed: tokens vacios o cortos no traen nada', () => {
    expect(findTriggerByWebhookToken('')).toBeNull();
    expect(findTriggerByWebhookToken('abc')).toBeNull();
    expect(findTriggerByWebhookToken(randomUUID())).toBeNull();
  });

  it('solo matchea triggers de tipo webhook', () => {
    const t = createAgentTrigger(TENANT_A, baseInput({ type: 'webhook', config: {} }));
    // Un schedule no tiene token: buscar por el token de otro trigger no
    // puede devolver un schedule aunque coincida (defensa en profundidad).
    const schedule = createAgentTrigger(TENANT_B, baseInput({ name: 'schedule' }));
    expect(schedule.webhook_token).toBeNull();
    expect(findTriggerByWebhookToken(t.webhook_token!)!.type).toBe('webhook');
  });
});

describe('deny-list contra el plan', () => {
  it('detecta los tipos de paso denegados presentes en el plan', () => {
    const plan = {
      version: 1,
      nodes: [
        { id: 'a', type: 'generate_text', depends_on: [] },
        { id: 'b', type: 'publish', depends_on: ['a'] },
        { id: 'c', type: 'tool_mcp', depends_on: ['a'] },
      ],
    } as unknown as GoalPlan;
    expect(planDeniedActions(plan, ['publish'])).toEqual(['publish']);
    expect(planDeniedActions(plan, ['publish', 'tool_mcp'])).toEqual(['publish', 'tool_mcp']);
    expect(planDeniedActions(plan, ['generate_video'])).toEqual([]);
    expect(planDeniedActions(plan, [])).toEqual([]);
  });
});

describe('auditoria de eventos (trigger_events)', () => {
  it('registra y lista eventos del tenant, mas recientes primero', () => {
    const t = createAgentTrigger(TENANT_A, baseInput());
    recordTriggerEvent(TENANT_A, { trigger_id: t.id, type: 'schedule.due', status: 'fired', goal_id: t.goal_id });
    recordTriggerEvent(TENANT_A, { trigger_id: t.id, type: 'schedule.due', status: 'denied' });
    const events = listTriggerEvents(TENANT_A);
    expect(events.length).toBe(2);
    expect(events[0].status).toBe('denied');
    expect(events[1].status).toBe('fired');
    expect(events[1].goal_id).toBe(t.goal_id);
  });

  it('scoping por tenant y get fail-closed', () => {
    const ev = recordTriggerEvent(TENANT_A, { type: 'webhook.received', status: 'fired' });
    expect(listTriggerEvents(TENANT_B)).toEqual([]);
    expect(getTriggerEvent(TENANT_A, ev.id)!.id).toBe(ev.id);
    expect(getTriggerEvent(TENANT_B, ev.id)).toBeNull();
  });
});

describe('feature flags por tipo de trigger (OFF-by-default)', () => {
  it('nombres de flag por tipo', () => {
    expect(triggerFeatureName('webhook')).toBe('agentic_trigger_webhook');
    expect(triggerFeatureName('schedule')).toBe('agentic_trigger_schedule');
    expect(triggerFeatureName('inbox')).toBe('agentic_trigger_inbox');
    expect(triggerFeatureName('rss')).toBe('agentic_trigger_rss');
  });

  it('fail-closed: sin override o con override false, apagado', () => {
    expect(isTriggerTypeEnabled('webhook')).toBe(false);
    setFeatureOverride('agentic_trigger_webhook', false);
    expect(isTriggerTypeEnabled('webhook')).toBe(false);
  });

  it('solo prenden con override explicito true', () => {
    setFeatureOverride('agentic_trigger_webhook', true);
    expect(isTriggerTypeEnabled('webhook')).toBe(true);
    expect(isTriggerTypeEnabled('rss')).toBe(false);
    deleteFeatureOverride('agentic_trigger_webhook');
    expect(isTriggerTypeEnabled('webhook')).toBe(false);
  });

  it('los flags estan en FEATURES como premium y en el catalogo de modulos', () => {
    for (const type of ['webhook', 'schedule', 'inbox', 'rss'] as const) {
      const feature = triggerFeatureName(type);
      expect(TOGGLEABLE_FEATURES).toContain(feature as (typeof TOGGLEABLE_FEATURES)[number]);
      const mod = MODULES_BY_FEATURE.get(feature);
      expect(mod).toBeDefined();
      expect(mod!.premium).toBe(true);
      expect(DEFAULT_OFF_FEATURES.has(feature)).toBe(true);
    }
  });

  it('resolveModuleSync: default-off aparece apagado hasta el toggle explicito', () => {
    const mod = MODULES_BY_FEATURE.get('agentic_trigger_schedule')!;
    const off = resolveModuleSync(mod);
    expect(off.state).toBe('off');
    expect(off.reason).toContain('Viene apagado');
    setFeatureOverride('agentic_trigger_schedule', true);
    const on = resolveModuleSync(mod);
    expect(on.state).toBe('on');
    setFeatureOverride('agentic_trigger_schedule', false);
    expect(resolveModuleSync(mod).state).toBe('off');
  });

  it('ningun preset prende los flags default-off (incluido Total)', () => {
    applyPreset('total');
    expect(getFeatureOverride('agentic_trigger_webhook')).not.toBe(true);
    expect(getFeatureOverride('agentic_trigger_schedule')).not.toBe(true);
    expect(getFeatureOverride('agentic_trigger_inbox')).not.toBe(true);
    expect(getFeatureOverride('agentic_trigger_rss')).not.toBe(true);
    expect(isTriggerTypeEnabled('webhook')).toBe(false);
    // Y el agentic_runtime original sigue igual de apagado.
    expect(getFeatureOverride('agentic_runtime')).not.toBe(true);
  });
});

describe('event bus interno', () => {
  it('despacha el evento a los handlers suscritos', async () => {
    const seen: string[] = [];
    onAgenticEvent('webhook.received', (e) => {
      seen.push(`${e.tenantId}:${e.payload.hola}`);
    });
    emitAgenticEvent('webhook.received', TENANT_A, { hola: 'mundo' });
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([`${TENANT_A}:mundo`]);
  });

  it('desuscribir corta el dispatch (idempotente)', async () => {
    let n = 0;
    const off = onAgenticEvent('inbox.message', () => {
      n += 1;
    });
    emitAgenticEvent('inbox.message', TENANT_A, {});
    off();
    off();
    emitAgenticEvent('inbox.message', TENANT_A, {});
    await new Promise((r) => setTimeout(r, 0));
    expect(n).toBe(1);
  });

  it('un handler que falla no corta a los demas ni al emisor', async () => {
    const seen: string[] = [];
    onAgenticEvent('rss.items', () => {
      throw new Error('boom');
    });
    onAgenticEvent('rss.items', () => {
      seen.push('ok');
    });
    emitAgenticEvent('rss.items', TENANT_A, {});
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual(['ok']);
  });

  it('tipos conocidos y clear para tests', () => {
    expect(AGENTIC_TRIGGER_EVENT_TYPES).toContain('schedule.due');
    let n = 0;
    onAgenticEvent('schedule.due', () => {
      n += 1;
    });
    clearAgenticEventHandlers();
    emitAgenticEvent('schedule.due', TENANT_A, {});
    expect(n).toBe(0);
  });
});
