/*
 * onboarding.test.ts - Tests de la orquestacion de alta de cliente (CW-82).
 *
 * Cubre el modulo src/onboarding.ts (maquina de estados de la corrida de
 * alta) con MCP mockeado via OnboardingDeps y una base en memoria:
 *
 *   1. Exito total: reteia + odoo + sgchat confirmados -> run completed.
 *   2. Odoo caido: el paso queda failed (no aborta); al reintentar con Odoo
 *      de vuelta queda done, con la MISMA idempotency_key (no duplica).
 *   3. SgChat sin write: la corrida genera el payload HITL exacto (status
 *      'manual', nunca finge exito) y la confirmacion humana queda auditada
 *      (confirmed_by / confirmed_at).
 *   4. Idempotencia: doble createOnboardingRun con el mismo slug devuelve la
 *      corrida existente; re-ejecutar un paso 'done' es no-op y no vuelve a
 *      llamar a los MCP.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach } from 'bun:test';
import { Database } from 'bun:sqlite';
import {
  ONBOARDING_STEPS,
  validateOnboardingInput,
  createOnboardingRun,
  getOnboardingRun,
  listOnboardingRuns,
  runOnboardingStep,
  buildSgChatHitlPayload,
  confirmSgChatManual,
  type OnboardingDeps,
  type OnboardingInput,
  type OnboardingRun,
} from './onboarding';
import { planDefaultFlags } from './entitlements';
import { onboardingWizard } from './wizards/onboarding';
import { renderStepBody, type WizardStepContext } from './wizard-framework';

/**
 * Base en memoria con el mismo schema de tenants (migrate.ts) y de
 * onboarding_runs (scripts/migrate.ts, espejo src/db.ts).
 */
function memDb(): Database {
  const mem = new Database(':memory:');
  mem.exec(`
    CREATE TABLE tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      partner_id TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO tenants (id, name, slug) VALUES ('default', 'Default', 'default');

    CREATE TABLE onboarding_runs (
      id TEXT PRIMARY KEY,
      tenant_slug TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      plan TEXT NOT NULL,
      admin_email TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('in_progress', 'pending_action', 'completed')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  return mem;
}

const INPUT: OnboardingInput = {
  customerName: 'Acme S.A.',
  tenantSlug: 'acme-sa',
  plan: 'pro',
  adminEmail: 'admin@acme.com',
};

/** Fetch de Odoo que responde 200 con un body MCP tipico. */
function odooOkFetch(partnerId: number | string) {
  return (async () =>
    new Response(JSON.stringify({ result: { partner_id: partnerId } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;
}

/** Deps con Odoo y SgChat sanos (los tests los pisan por paso). */
function happyDeps(overrides: Partial<OnboardingDeps> = {}): OnboardingDeps {
  return {
    odooBaseUrl: 'https://odoo.example.test',
    odooFetch: odooOkFetch(777),
    sgchatListTools: async () => ['llm.route', 'tenant.create'],
    sgchatCall: async () => ({ ok: true }),
    ...overrides,
  };
}

describe('validateOnboardingInput / createOnboardingRun', () => {
  let db: Database;
  beforeEach(() => {
    db = memDb();
  });

  it('valida nombre, slug, plan y email con mensajes en espanol', () => {
    expect(validateOnboardingInput({ ...INPUT, customerName: '  ' })).toContain('nombre');
    expect(validateOnboardingInput({ ...INPUT, tenantSlug: 'Acme SA' })).toContain('identificador');
    expect(validateOnboardingInput({ ...INPUT, tenantSlug: 'acme_sa' })).toContain('identificador');
    expect(validateOnboardingInput({ ...INPUT, plan: '' })).toContain('plan');
    expect(validateOnboardingInput({ ...INPUT, adminEmail: 'no-email' })).toContain('email');
    expect(validateOnboardingInput(INPUT)).toBeNull();
  });

  it('createOnboardingRun con slug invalido devuelve error (no escribe nada)', () => {
    const result = createOnboardingRun({ ...INPUT, tenantSlug: 'Slug Malo' }, db);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('identificador');
    expect(listOnboardingRuns(db)).toHaveLength(0);
  });

  it('idempotencia: doble submit del mismo slug devuelve la corrida existente', () => {
    const first = createOnboardingRun(INPUT, db);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.existing).toBe(false);
    expect(first.run.id).toBe('onb-acme-sa');

    const second = createOnboardingRun(INPUT, db);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.existing).toBe(true);
    expect(second.run.id).toBe(first.run.id);
    // Una sola fila: no se duplico nada.
    expect(listOnboardingRuns(db)).toHaveLength(1);
  });
});

describe('onboarding: escenario 1 - exito total', () => {
  let db: Database;
  beforeEach(() => {
    db = memDb();
  });

  it('reteia + odoo + sgchat confirmados => run completed con refs', async () => {
    const created = createOnboardingRun(INPUT, db);
    if (!created.ok) throw new Error('createOnboardingRun fallo');
    const runId = created.run.id;

    const reteia = await runOnboardingStep(runId, 'reteia', happyDeps(), db);
    expect(reteia.ok).toBe(true);
    expect(reteia.step.status).toBe('done');
    expect(reteia.step.ref).toBe('acme-sa');
    // El tenant quedo creado en Reteia.
    expect(db.prepare("SELECT id FROM tenants WHERE slug = 'acme-sa'").get()).not.toBeNull();

    const odoo = await runOnboardingStep(runId, 'odoo', happyDeps(), db);
    expect(odoo.ok).toBe(true);
    expect(odoo.step.status).toBe('done');
    expect(odoo.step.ref).toBe('777');

    const sgchat = await runOnboardingStep(runId, 'sgchat', happyDeps(), db);
    expect(sgchat.ok).toBe(true);
    expect(sgchat.step.status).toBe('done');
    expect(sgchat.step.method).toBe('auto');

    const final = getOnboardingRun(runId, db);
    expect(final?.status).toBe('completed');
    for (const s of ONBOARDING_STEPS) expect(final?.steps[s].status).toBe('done');
  });
});

describe('onboarding: escenario 2 - Odoo caido + reintento', () => {
  let db: Database;
  beforeEach(() => {
    db = memDb();
  });

  it('Odoo no responde => paso failed sin abortar; reintento confirma con la misma idempotency_key', async () => {
    const created = createOnboardingRun(INPUT, db);
    if (!created.ok) throw new Error('createOnboardingRun fallo');
    const runId = created.run.id;
    await runOnboardingStep(runId, 'reteia', happyDeps(), db);

    const bodies: any[] = [];
    const downFetch = (async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      throw new Error('connect ECONNREFUSED');
    }) as unknown as typeof fetch;

    const down = await runOnboardingStep(runId, 'odoo', happyDeps({ odooFetch: downFetch }), db);
    expect(down.ok).toBe(false);
    expect(down.step.status).toBe('failed');
    expect(down.step.error).toContain('Odoo');
    expect(down.step.error).toContain('idempotencia');
    // El resto del flujo sigue: sgchat se puede ejecutar igual.
    const runAfter = getOnboardingRun(runId, db);
    expect(runAfter?.steps.reteia.status).toBe('done');
    expect(runAfter?.status).toBe('pending_action');

    // Reintento con Odoo de vuelta: mismo alta, misma clave.
    const upFetch = (async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ result: { partner_id: 777 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    const retried = await runOnboardingStep(runId, 'odoo', happyDeps({ odooFetch: upFetch }), db);
    expect(retried.ok).toBe(true);
    expect(retried.step.status).toBe('done');
    expect(retried.step.ref).toBe('777');
    expect(bodies).toHaveLength(2);
    expect(bodies[0].name).toBe('customer.provision');
    expect(bodies[0].arguments.idempotency_key).toBe('onboarding-acme-sa-odoo');
    expect(bodies[1].arguments.idempotency_key).toBe('onboarding-acme-sa-odoo');
    // Un solo tenant: el reintento no duplico el alta local.
    expect(db.prepare("SELECT COUNT(*) AS n FROM tenants WHERE slug = 'acme-sa'").get() as any).toEqual({ n: 1 });
  });

  it('Odoo MCP sin configurar (sin URL) => failed con instruccion clara', async () => {
    const created = createOnboardingRun(INPUT, db);
    if (!created.ok) throw new Error('createOnboardingRun fallo');
    const result = await runOnboardingStep(created.run.id, 'odoo', { odooBaseUrl: '' }, db);
    expect(result.ok).toBe(false);
    expect(result.step.status).toBe('failed');
    expect(result.step.error).toContain('ODOO_MCP_URL');
  });
});

describe('onboarding: escenario 3 - SgChat sin write => HITL', () => {
  let db: Database;
  beforeEach(() => {
    db = memDb();
  });

  it('sin herramienta de alta => status manual con el payload exacto (nunca finge exito)', async () => {
    const created = createOnboardingRun(INPUT, db);
    if (!created.ok) throw new Error('createOnboardingRun fallo');
    const runId = created.run.id;
    await runOnboardingStep(runId, 'reteia', happyDeps(), db);
    await runOnboardingStep(runId, 'odoo', happyDeps(), db);

    const sgchatCalls: any[] = [];
    const result = await runOnboardingStep(
      runId,
      'sgchat',
      happyDeps({
        // SgChat solo expone herramientas de lectura/enrutado: no hay write.
        sgchatListTools: async () => ['llm.route', 'guard.check', 'rag.query'],
        sgchatCall: async (tool: string, args: Record<string, unknown>) => {
          sgchatCalls.push([tool, args]);
          return { ok: true };
        },
      }),
      db,
    );
    expect(result.ok).toBe(false);
    expect(result.step.status).toBe('manual');
    expect(result.step.method).toBeNull();
    // No se llamo ninguna herramienta: no hay write que invocar.
    expect(sgchatCalls).toHaveLength(0);

    const hitl = result.step.detail.hitl as Record<string, unknown>;
    expect(hitl.tenant_slug).toBe('acme-sa');
    expect(hitl.customer_name).toBe('Acme S.A.');
    expect(hitl.plan).toBe('pro');
    expect(hitl.admin_email).toBe('admin@acme.com');
    expect(hitl.idempotency_key).toBe('onboarding-acme-sa-sgchat');
    expect(hitl.flags).toEqual(planDefaultFlags('pro'));

    // La corrida queda en pending_action (humano pendiente), no completed.
    expect(getOnboardingRun(runId, db)?.status).toBe('pending_action');
  });

  it('buildSgChatHitlPayload es exacto y estable (mismo payload en cada reintento)', async () => {
    const created = createOnboardingRun(INPUT, db);
    if (!created.ok) throw new Error('createOnboardingRun fallo');
    const first = buildSgChatHitlPayload(created.run);
    const second = buildSgChatHitlPayload(getOnboardingRun(created.run.id, db)!);
    expect(second).toEqual(first);
    expect(first.source).toBe('reteia-onboarding-wizard');
  });

  it('confirmSgChatManual registra quien confirmo y cuando; rechaza pasos no manuales', async () => {
    const created = createOnboardingRun(INPUT, db);
    if (!created.ok) throw new Error('createOnboardingRun fallo');
    const runId = created.run.id;

    // Antes de que el paso quede 'manual', la confirmacion se rechaza.
    const early = confirmSgChatManual(runId, 'operador-1', db);
    expect(early.ok).toBe(false);

    await runOnboardingStep(runId, 'reteia', happyDeps(), db);
    await runOnboardingStep(runId, 'odoo', happyDeps(), db);
    await runOnboardingStep(runId, 'sgchat', happyDeps({ sgchatListTools: async () => ['llm.route'] }), db);

    const confirmed = confirmSgChatManual(runId, 'operador-1', db);
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    const step = confirmed.run.steps.sgchat;
    expect(step.status).toBe('done');
    expect(step.method).toBe('manual');
    expect(step.detail.confirmed_by).toBe('operador-1');
    expect(String(step.detail.confirmed_at)).toContain('T');
    expect(confirmed.run.status).toBe('completed');
  });

  it('integracion SgChat deshabilitada (listTools null) => manual con payload HITL', async () => {
    const created = createOnboardingRun(INPUT, db);
    if (!created.ok) throw new Error('createOnboardingRun fallo');
    await runOnboardingStep(created.run.id, 'reteia', happyDeps(), db);
    await runOnboardingStep(created.run.id, 'odoo', happyDeps(), db);
    const result = await runOnboardingStep(
      created.run.id,
      'sgchat',
      happyDeps({ sgchatListTools: async () => null }),
      db,
    );
    expect(result.step.status).toBe('manual');
    expect(result.step.detail.hitl).toBeDefined();
  });
});

describe('onboarding: escenario 4 - idempotencia de pasos', () => {
  let db: Database;
  beforeEach(() => {
    db = memDb();
  });

  it('re-ejecutar pasos confirmados es no-op y NO vuelve a llamar a los MCP', async () => {
    const created = createOnboardingRun(INPUT, db);
    if (!created.ok) throw new Error('createOnboardingRun fallo');
    const runId = created.run.id;

    let odooCalls = 0;
    let sgchatCalls = 0;
    const deps = happyDeps({
      odooFetch: (async () => {
        odooCalls += 1;
        return new Response(JSON.stringify({ result: { partner_id: 1 } }), { status: 200 });
      }) as unknown as typeof fetch,
      sgchatCall: async () => {
        sgchatCalls += 1;
        return { ok: true };
      },
    });

    for (const step of ONBOARDING_STEPS) {
      const first = await runOnboardingStep(runId, step, deps, db);
      expect(first.ok).toBe(true);
      const replay = await runOnboardingStep(runId, step, deps, db);
      expect(replay.noop).toBe(true);
      expect(replay.step.status).toBe('done');
    }

    expect(odooCalls).toBe(1);
    expect(sgchatCalls).toBe(1);
    // Idempotencia tambien a nivel tenant: existe un solo tenant acme-sa.
    expect(db.prepare("SELECT COUNT(*) AS n FROM tenants WHERE slug = 'acme-sa'").get() as any).toEqual({ n: 1 });
    expect(getOnboardingRun(runId, db)?.status).toBe('completed');
  });

  it('doble corrida entrelazada del mismo slug comparte la misma fila', async () => {
    const a = createOnboardingRun(INPUT, db);
    const b = createOnboardingRun({ ...INPUT, customerName: 'Otro Nombre' }, db);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b.existing).toBe(true);
    expect(b.run.customer_name).toBe(a.run.customer_name); // no pisa la corrida original
    expect(listOnboardingRuns(db)).toHaveLength(1);
  });
});


/**
 * CW-129 - First Run: render del wizard (minimo viable, extras opt-in).
 *
 * No toca la maquina de estados ni la red: arma una corrida en memoria y
 * renderiza el paso 1 (datos), el paso 5 (extras) y el paso 6 (resumen)
 * con el contexto que inyectarian las rutas de index.ts.
 */
describe('onboarding wizard render (CW-129 First Run)', () => {
  const TS = '2026-09-21T00:00:00.000Z';

  function stepState(status: 'done' | 'pending'): any {
    return {
      status,
      attempts: status === 'done' ? 1 : 0,
      error: null,
      ref: status === 'done' ? 'ok' : null,
      method: status === 'done' ? 'auto' : null,
      detail: {},
      updated_at: TS,
    };
  }

  /** Corrida minima en memoria: los 3 sistemas confirmados. */
  function doneRun(): OnboardingRun {
    return {
      id: 'onb-acme-sa',
      tenant_slug: 'acme-sa',
      customer_name: 'Acme S.A.',
      plan: 'starter',
      admin_email: 'admin@acme.com',
      steps: { reteia: stepState('done'), odoo: stepState('done'), sgchat: stepState('done') },
      status: 'completed',
      created_at: TS,
      updated_at: TS,
    };
  }

  function renderStep(stepId: string, data: Record<string, any>): string {
    const stepIndex = onboardingWizard.steps.findIndex((s) => s.id === stepId);
    expect(stepIndex, `paso ${stepId} existe`).toBeGreaterThanOrEqual(0);
    const ctx: WizardStepContext = {
      wizardId: 'onboarding',
      stepIndex,
      totalSteps: onboardingWizard.steps.length,
      data,
      panelUrl: 'http://localhost:4322',
    };
    return renderStepBody(onboardingWizard.steps[stepIndex], ctx);
  }

  it('paso datos: plan por defecto starter, tip de minimo viable y tutorial propio', () => {
    const html = renderStep('datos', {});
    expect(html).toContain('<option value="starter" selected>');
    expect(html).toContain('Con estos 4 datos alcanza');
    expect(html).toContain('data-tutorial="onboarding"');
    // Tuteo y promesa de sistema funcionando sin extras.
    expect(html).toContain('funcionando');
  });

  it('resumen con minimo (sin extras): sistema funcionando y los 4 extras OFF', () => {
    const html = renderStep('resumen', { _run: doneRun() });
    expect(html).toContain('Tu sistema ya está funcionando');
    expect(html).toContain('acme-sa');
    // Ningun extra activado: 4 apagados, 0 activos.
    expect((html.match(/✅ Activo/g) || []).length).toBe(0);
    expect((html.match(/⏸️ Apagado/g) || []).length).toBe(4);
  });

  it('resumen con 2 extras ON lista exactamente esos 2 con su boton', () => {
    const html = renderStep('resumen', { _run: doneRun(), extra_redes: true, extra_email: '1' });
    expect((html.match(/✅ Activo/g) || []).length).toBe(2);
    expect((html.match(/⏸️ Apagado/g) || []).length).toBe(2);
    expect(html).toContain('/admin/wizard/facebook');
    expect(html).toContain('/admin/wizard/email-channel');
    // Los otros dos quedan como "podés activarlo después".
    expect(html).toContain('Publicidad (Ads)');
    expect(html).toContain('CRM');
  });

  it('resumen con 1 extra ON lista exactamente ese y los otros 3 OFF', () => {
    const html = renderStep('resumen', { _run: doneRun(), extra_crm: true });
    expect((html.match(/✅ Activo/g) || []).length).toBe(1);
    expect((html.match(/⏸️ Apagado/g) || []).length).toBe(3);
    expect(html).toContain('Conectar CRM →');
    expect(html).toContain('/admin/wizard/crm-connectors');
  });

  it('atrás no pierde datos: el paso extras refleja lo persistido', () => {
    const html = renderStep('extras', { extra_redes: true, extra_email: true, extra_ads: false });
    expect(html).toContain('name="extra_redes" value="1" checked');
    expect(html).toContain('name="extra_email" value="1" checked');
    expect(html).toContain('name="extra_ads" value="1"');
    expect(html).not.toContain('name="extra_ads" value="1" checked');
    expect(html).not.toContain('name="extra_crm" value="1" checked');
    // Todos los extras arrancan OFF y son explicitamente opt-in.
    const fresh = renderStep('extras', {});
    expect(fresh).not.toContain('checked');
  });
});
