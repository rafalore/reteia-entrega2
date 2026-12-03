/**
 * ops-emitter.test.ts - Test suite del emisor de eventos operativos
 * (NotifierEvent@1.0.0, contrato FROZEN con SgChat/Veneia).
 *
 * Cubre:
 *   - Conformancia del shape del evento contra el contrato
 *     ({tenant_id|null, event_type, area, severity, dedupe_key, payload,
 *     summary}; dedupe_key = <event_type>:<domain_id>).
 *   - OFF-by-default: sin env gate no se emite nada y no se llama transporte.
 *   - Opt-in per-tenant (app_settings `ops_notifier_enabled:<tenantId>`).
 *   - Eventos platform-global (tenant_id null) pasan solo por el gate global.
 *   - Fail-open: un transporte que tira nunca rompe al llamador.
 *   - Un test por helper ops.* (llm_down, degraded, breaker_open,
 *     latency_high, error_rate_high).
 *
 * Corre contra la DB default del panel (mismo patron que wizard-general-save):
 * restaura los app_settings y env vars que toca.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

import {
  OPS_EVENT_TYPES,
  type OpsNotifierEvent,
  type OpsSeverity,
  isOpsNotifierGloballyEnabled,
  opsNotifierOptInKey,
  isOpsNotifierEnabledForTenant,
  setOpsNotifierOptIn,
  opsNotifierAllows,
  __setOpsTransportForTest,
  emitOpsEvent,
  emitOpsLlmDown,
  emitOpsDegraded,
  emitOpsBreakerOpen,
  emitOpsLatencyHigh,
  emitOpsErrorRateHigh,
  opsDomainIdForRun,
} from './ops-emitter';

type DbModule = typeof import('../db');

let dbMod: DbModule;

const CONTRACT_SEVERITIES: OpsSeverity[] = ['info', 'warning', 'high', 'critical'];
const TOUCHED_TENANTS = ['ops-emitter-test-a', 'ops-emitter-test-b'];
let priorSettings: Record<string, string | undefined> = {};
const captured: OpsNotifierEvent[] = [];

// Contrato NotifierEvent@1.0.0: valida el shape exacto del evento emitido.
function expectContractShape(event: OpsNotifierEvent, domainId: string): void {
  // Campos requeridos presentes con el tipo correcto.
  expect(typeof event.tenant_id === 'string' || event.tenant_id === null).toBe(true);
  expect((OPS_EVENT_TYPES as readonly string[]).includes(event.event_type)).toBe(true);
  expect(event.event_type.startsWith('ops.')).toBe(true);
  expect(typeof event.area).toBe('string');
  expect(event.area.length).toBeGreaterThan(0);
  expect(CONTRACT_SEVERITIES).toContain(event.severity);
  expect(typeof event.dedupe_key).toBe('string');
  expect(typeof event.payload).toBe('object');
  expect(event.payload).not.toBeNull();
  expect(typeof event.summary === 'string' || event.summary === null).toBe(true);
  // dedupe_key contract: <event_type>:<domain_id>.
  expect(event.dedupe_key).toBe(`${event.event_type}:${domainId}`);
}

describe('ops-emitter (NotifierEvent@1.0.0)', () => {
  beforeAll(async () => {
    dbMod = await import('../db');
    for (const tenantId of TOUCHED_TENANTS) {
      priorSettings[opsNotifierOptInKey(tenantId)] = dbMod.getAppSetting(opsNotifierOptInKey(tenantId));
    }
    __setOpsTransportForTest((event) => {
      captured.push(event);
    });
  });

  afterAll(async () => {
    __setOpsTransportForTest();
    delete process.env.OPS_NOTIFIER_ENABLED;
    delete process.env.OPS_NOTIFIER_ENDPOINT;
    for (const tenantId of TOUCHED_TENANTS) {
      const key = opsNotifierOptInKey(tenantId);
      const prior = priorSettings[key];
      if (prior === undefined || prior === null) {
        dbMod.db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
      } else {
        dbMod.setAppSetting(key, prior);
      }
    }
  });

  // ------------------------------------------------------------------
  // Gates
  // ------------------------------------------------------------------

  it('gate global: OFF por default (sin env), ON con OPS_NOTIFIER_ENABLED=true', () => {
    delete process.env.OPS_NOTIFIER_ENABLED;
    expect(isOpsNotifierGloballyEnabled()).toBe(false);
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    expect(isOpsNotifierGloballyEnabled()).toBe(true);
    process.env.OPS_NOTIFIER_ENABLED = '1'; // solo 'true' prende
    expect(isOpsNotifierGloballyEnabled()).toBe(false);
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  it('opt-in per-tenant: app_settings ops_notifier_enabled:<tenantId>, default off', () => {
    const tenantId = TOUCHED_TENANTS[0];
    expect(isOpsNotifierEnabledForTenant(tenantId)).toBe(false);
    setOpsNotifierOptIn(tenantId, true);
    expect(dbMod.getAppSetting(opsNotifierOptInKey(tenantId))).toBe('true');
    expect(isOpsNotifierEnabledForTenant(tenantId)).toBe(true);
    setOpsNotifierOptIn(tenantId, false);
    expect(isOpsNotifierEnabledForTenant(tenantId)).toBe(false);
  });

  it('opsNotifierAllows: global apagado mata todo; tenant null solo pide global; tenant pide opt-in', () => {
    delete process.env.OPS_NOTIFIER_ENABLED;
    expect(opsNotifierAllows(null)).toBe(false);
    expect(opsNotifierAllows(TOUCHED_TENANTS[0])).toBe(false);

    process.env.OPS_NOTIFIER_ENABLED = 'true';
    expect(opsNotifierAllows(null)).toBe(true);
    expect(opsNotifierAllows(TOUCHED_TENANTS[1])).toBe(false);
    setOpsNotifierOptIn(TOUCHED_TENANTS[1], true);
    expect(opsNotifierAllows(TOUCHED_TENANTS[1])).toBe(true);
    setOpsNotifierOptIn(TOUCHED_TENANTS[1], false);
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  // ------------------------------------------------------------------
  // OFF-by-default: sin emision, sin costo
  // ------------------------------------------------------------------

  it('OFF-by-default: gate apagado => no emite y no llama al transporte', () => {
    delete process.env.OPS_NOTIFIER_ENABLED;
    setOpsNotifierOptIn(TOUCHED_TENANTS[0], true); // hasta opt-in no alcanza
    captured.length = 0;

    const gatedTenant = emitOpsEvent({
      tenantId: TOUCHED_TENANTS[0],
      eventType: 'ops.llm_down',
      domainId: 'goal-x',
      severity: 'high',
    });
    const gatedGlobal = emitOpsEvent({
      tenantId: null,
      eventType: 'ops.llm_down',
      domainId: 'route-y',
      severity: 'high',
    });

    expect(gatedTenant).toBeNull();
    expect(gatedGlobal).toBeNull();
    expect(captured.length).toBe(0);
  });

  it('global ON pero tenant sin opt-in => no emite para ese tenant', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    captured.length = 0;

    const gated = emitOpsEvent({
      tenantId: TOUCHED_TENANTS[1], // sin opt-in
      eventType: 'ops.degraded',
      domainId: 'goal-z',
      severity: 'warning',
    });
    expect(gated).toBeNull();
    expect(captured.length).toBe(0);
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  // ------------------------------------------------------------------
  // Emision conforme al contrato
  // ------------------------------------------------------------------

  it('global ON + tenant optado in => emite evento conforme al contrato', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    setOpsNotifierOptIn(TOUCHED_TENANTS[0], true);
    captured.length = 0;

    const event = emitOpsEvent({
      tenantId: TOUCHED_TENANTS[0],
      eventType: 'ops.llm_down',
      domainId: 'goal-42',
      severity: 'high',
      payload: { error: 'Todos los proveedores fallaron.' },
      summary: 'Sector goal-42 caido',
    });

    expect(event).not.toBeNull();
    expect(captured.length).toBe(1);
    const emitted = captured[0];
    expectContractShape(emitted, 'goal-42');
    expect(emitted.tenant_id).toBe(TOUCHED_TENANTS[0]);
    expect(emitted.event_type).toBe('ops.llm_down');
    expect(emitted.area).toBe('ops');
    expect(emitted.severity).toBe('high');
    expect(emitted.summary).toBe('Sector goal-42 caido');
    expect(emitted.payload.error).toBe('Todos los proveedores fallaron.');
    expect(emitted.payload.domain_id).toBe('goal-42');
    // Contexto temporal del tenant incluido en el payload.
    expect(typeof emitted.payload.emitted_at).toBe('string');
    expect(typeof emitted.payload.timezone).toBe('string');

    setOpsNotifierOptIn(TOUCHED_TENANTS[0], false);
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  it('evento platform-global (tenant_id null): solo pide el gate global', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    captured.length = 0;

    const event = emitOpsEvent({
      tenantId: null,
      eventType: 'ops.breaker_open',
      domainId: 'llm-route-main',
      severity: 'critical',
    });

    expect(event).not.toBeNull();
    expect(captured.length).toBe(1);
    expectContractShape(captured[0], 'llm-route-main');
    expect(captured[0].tenant_id).toBeNull();
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  // ------------------------------------------------------------------
  // Fail-open
  // ------------------------------------------------------------------

  it('fail-open: transporte que tira sincronicamente nunca rompe al llamador', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    __setOpsTransportForTest(() => {
      throw new Error('transporte roto');
    });

    let event: OpsNotifierEvent | null = null;
    expect(() => {
      event = emitOpsEvent({
        tenantId: null,
        eventType: 'ops.latency_high',
        domainId: 'route-a',
        severity: 'warning',
      });
    }).not.toThrow();
    expect(event).not.toBeNull(); // el evento se armo y se intento despachar

    __setOpsTransportForTest((e) => {
      captured.push(e);
    });
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  it('fail-open: transporte async que rechaza nunca rompe ni queda colgado', async () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    let rejected = false;
    __setOpsTransportForTest(() => {
      return new Promise<void>((_, reject) => {
        rejected = true;
        reject(new Error('endpoint 500'));
      });
    });

    let event: OpsNotifierEvent | null = null;
    expect(() => {
      event = emitOpsEvent({
        tenantId: null,
        eventType: 'ops.error_rate_high',
        domainId: 'route-b',
        severity: 'high',
      });
    }).not.toThrow();
    expect(event).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(rejected).toBe(true); // el rechazo se manejo (log fail-open), sin unhandled

    __setOpsTransportForTest((e) => {
      captured.push(e);
    });
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  it('endpoint vacio (default): transporte HTTP es no-op local con log, sin fetch', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    delete process.env.OPS_NOTIFIER_ENDPOINT;
    // Sin transporte inyectado: va al postToEndpoint real, que con endpoint
    // vacio solo loguea. No debe tirar ni hacer red.
    __setOpsTransportForTest();
    expect(() =>
      emitOpsEvent({ tenantId: null, eventType: 'ops.degraded', domainId: 'route-c', severity: 'warning' })
    ).not.toThrow();
    __setOpsTransportForTest((e) => {
      captured.push(e);
    });
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  // ------------------------------------------------------------------
  // Helpers tipados: uno por ops.* del contrato
  // ------------------------------------------------------------------

  it('helper emitOpsLlmDown: shape + dedupe_key + severidad default', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    captured.length = 0;

    const event = emitOpsLlmDown('goal-7', 'Todos los proveedores fallaron.', {
      tenantId: null,
      payload: { run_id: 'r1', node_id: 'n1' },
    });

    expect(event).not.toBeNull();
    expect(captured.length).toBe(1);
    expectContractShape(captured[0], 'goal-7');
    expect(captured[0].event_type).toBe('ops.llm_down');
    expect(captured[0].severity).toBe('high');
    expect(captured[0].dedupe_key).toBe('ops.llm_down:goal-7');
    expect(captured[0].payload.error).toBe('Todos los proveedores fallaron.');
    expect(typeof captured[0].summary).toBe('string');
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  it('helper emitOpsDegraded: shape + dedupe_key + severidad default', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    captured.length = 0;

    const event = emitOpsDegraded('goal-7', 'fallback:ollama', { tenantId: null });

    expect(event).not.toBeNull();
    expect(captured.length).toBe(1);
    expectContractShape(captured[0], 'goal-7');
    expect(captured[0].event_type).toBe('ops.degraded');
    expect(captured[0].severity).toBe('warning');
    expect(captured[0].dedupe_key).toBe('ops.degraded:goal-7');
    expect(captured[0].payload.detail).toBe('fallback:ollama');
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  it('helper emitOpsBreakerOpen: shape + dedupe_key + severidad default', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    captured.length = 0;

    const event = emitOpsBreakerOpen('llm-route-main', 'Umbral de fallos alcanzado', { tenantId: null });

    expect(event).not.toBeNull();
    expect(captured.length).toBe(1);
    expectContractShape(captured[0], 'llm-route-main');
    expect(captured[0].event_type).toBe('ops.breaker_open');
    expect(captured[0].severity).toBe('critical');
    expect(captured[0].dedupe_key).toBe('ops.breaker_open:llm-route-main');
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  it('helper emitOpsLatencyHigh: shape + payload con latencia y umbral', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    captured.length = 0;

    const event = emitOpsLatencyHigh('route-a', 12_000, 8_000, { tenantId: null });

    expect(event).not.toBeNull();
    expect(captured.length).toBe(1);
    expectContractShape(captured[0], 'route-a');
    expect(captured[0].event_type).toBe('ops.latency_high');
    expect(captured[0].severity).toBe('warning');
    expect(captured[0].dedupe_key).toBe('ops.latency_high:route-a');
    expect(captured[0].payload.latency_ms).toBe(12_000);
    expect(captured[0].payload.threshold_ms).toBe(8_000);
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  it('helper emitOpsErrorRateHigh: shape + payload con tasas', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    captured.length = 0;

    const event = emitOpsErrorRateHigh('route-b', 0.42, 0.25, { tenantId: null });

    expect(event).not.toBeNull();
    expect(captured.length).toBe(1);
    expectContractShape(captured[0], 'route-b');
    expect(captured[0].event_type).toBe('ops.error_rate_high');
    expect(captured[0].severity).toBe('high');
    expect(captured[0].dedupe_key).toBe('ops.error_rate_high:route-b');
    expect(captured[0].payload.error_rate).toBe(0.42);
    expect(captured[0].payload.threshold_rate).toBe(0.25);
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  it('los helpers nunca emiten handoff.* (set cerrado ops.*)', () => {
    process.env.OPS_NOTIFIER_ENABLED = 'true';
    captured.length = 0;

    emitOpsLlmDown('d', 'e');
    emitOpsDegraded('d', 'e');
    emitOpsBreakerOpen('d', 'e');
    emitOpsLatencyHigh('d', 1, 1);
    emitOpsErrorRateHigh('d', 1, 1);

    expect(captured.length).toBe(5);
    for (const event of captured) {
      expect(event.event_type.startsWith('ops.')).toBe(true);
      expect(event.event_type.startsWith('handoff.')).toBe(false);
    }
    delete process.env.OPS_NOTIFIER_ENABLED;
  });

  it('domain id de corrida: goal-<id> si hay goal, preset-<preset> si no', () => {
    expect(opsDomainIdForRun({ goal_id: 'g1', preset: 'research' })).toBe('goal-g1');
    expect(opsDomainIdForRun({ goal_id: null, preset: 'research' })).toBe('preset-research');
  });
});
