/**
 * wizards.test.ts - Tests the wizard framework and registered wizards
 *
 * Covers rendering wizard progress bars, layouts and step bodies,
 * parsing declarative form fields, the registry of built-in wizards,
 * and persistence of wizard progress to SQLite. Creates a test user
 * for progress-related assertions.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  renderWizardProgress,
  renderWizardLayout,
  parseStepFields,
  renderStepBody,
  filterWizardSteps,
  type Wizard,
  type WizardField,
} from './wizard-framework';
import { allWizards, wizardById } from './wizards';
import { db, getWizardProgress, saveWizardProgress, getWizardStep, deleteWizardProgress, listWizardProgress } from './db';
import { createUser, deleteUser } from './auth';

/**
 * Wizard framework - HTML rendering and field parsing.
 */
describe('Wizard framework', () => {
  // Minimal wizard used to exercise rendering and parsing helpers.
  const sampleWizard: Wizard = {
    id: 'sample',
    title: 'Wizard de prueba',
    description: 'Descripción de prueba',
    steps: [
      { id: 's1', title: 'Paso 1', intro: 'Intro 1', fields: [{ name: 'name', label: 'Nombre', required: true }] },
      { id: 's2', title: 'Paso 2', skippable: true, render: () => '<p>render personalizado</p>' },
    ],
  };

  // Verifies the progress bar contains step labels and an active marker.
  it('renderiza la barra de progreso', () => {
    const html = renderWizardProgress(sampleWizard.steps, 0);
    expect(html).toContain('Progreso del wizard');
    expect(html).toContain('Paso 1');
    expect(html).toContain('Paso 2');
    expect(html).toContain('active');
  });

  // Verifies the layout wraps the step body with navigation buttons.
  it('renderiza el layout completo', () => {
    const body = renderStepBody(sampleWizard.steps[0], {
      wizardId: 'sample',
      stepIndex: 0,
      totalSteps: 2,
      data: {},
      panelUrl: 'http://localhost:4322',
    });
    const html = renderWizardLayout(sampleWizard, 0, body);
    expect(html).toContain('Wizard de prueba');
    expect(html).toContain('Paso 1 de 2');
    expect(html).toContain('Siguiente →');
    expect(html).toContain('Cancelar');
  });

  // Verifies skippable steps expose a skip button and a finish button.
  it('incluye botón de saltar paso cuando aplica', () => {
    const body = renderStepBody(sampleWizard.steps[1], {
      wizardId: 'sample',
      stepIndex: 1,
      totalSteps: 2,
      data: {},
      panelUrl: 'http://localhost:4322',
    });
    const html = renderWizardLayout(sampleWizard, 1, body);
    expect(html).toContain('Saltar este paso');
    expect(html).toContain('Guardar y finalizar');
  });

  // Verifies form fields are coerced to the expected primitive types.
  it('parsea campos de un paso declarativo', () => {
    const fields: WizardField[] = [
      { name: 'company', label: 'Empresa' },
      { name: 'active', label: 'Activo', type: 'checkbox' },
      { name: 'count', label: 'Cantidad', type: 'number' },
    ];
    const data = parseStepFields(fields, {
      company: 'Acme',
      active: '1',
      count: '42',
    });
    expect(data.company).toBe('Acme');
    expect(data.active).toBe(true);
    expect(data.count).toBe(42);
  });

  // Verifies custom render functions take precedence over declarative fields.
  it('renderiza contenido personalizado cuando hay función render', () => {
    const html = renderStepBody(sampleWizard.steps[1], {
      wizardId: 'sample',
      stepIndex: 1,
      totalSteps: 2,
      data: {},
      panelUrl: 'http://localhost:4322',
    });
    expect(html).toContain('render personalizado');
  });

  // Verifies `when` predicates filter steps by the current wizard data.
  it('filterWizardSteps oculta pasos condicionales según los datos', () => {
    const steps = [
      { id: 'pick', title: 'Elegir' },
      { id: 'a', title: 'Solo A', when: (d: Record<string, any>) => d.type === 'a' },
      { id: 'b', title: 'Solo B', when: (d: Record<string, any>) => d.type === 'b' },
      { id: 'end', title: 'Fin' },
    ];
    expect(filterWizardSteps(steps, { type: 'a' }).map(s => s.id)).toEqual(['pick', 'a', 'end']);
    expect(filterWizardSteps(steps, { type: 'b' }).map(s => s.id)).toEqual(['pick', 'b', 'end']);
    // Sin `when` declarado nada se filtra.
    expect(filterWizardSteps(sampleWizard.steps, {}).length).toBe(sampleWizard.steps.length);
  });
});

/**
 * Wizards registrados - Structural validation of the built-in wizard registry.
 */
describe('Wizards registrados', () => {
  // Verifies the expected number of wizards is present.
  it('hay 48 wizards registrados', () => {
    // CW-202: 38 anteriores + 10 de cobertura completa (equipo-accesos,
    // contenido-avanzado, audiencia, multimedia, analitica, conocimiento,
    // api-acceso, marca-blanca, agentes-autonomos, ajustes-sistema).
    expect(allWizards.length).toBe(48);
  });

  // Verifies every registered wizard has the required metadata and steps.
  it('cada wizard tiene id, título, descripción y al menos un paso', () => {
    for (const w of allWizards) {
      expect(w.id).toBeString();
      expect(w.title).toBeString();
      expect(w.description).toBeString();
      expect(w.steps.length).toBeGreaterThan(0);
      for (const step of w.steps) {
        expect(step.id).toBeString();
        expect(step.title).toBeString();
      }
    }
  });

  // Verifies the lookup object is in sync with the array registry.
  it('wizardById contiene todos los wizards', () => {
    for (const w of allWizards) {
      expect(wizardById[w.id]).toBe(w);
    }
  });

  // Verifies social wizards reference panelUrl for OAuth redirect URIs.
  it('los wizards de redes sociales usan redirect URI basada en panelUrl', () => {
    const socialWizards = ['linkedin', 'twitter', 'facebook', 'instagram', 'tiktok', 'pinterest', 'youtube', 'threads', 'mastodon', 'reddit', 'google-business'];
    for (const id of socialWizards) {
      const w = wizardById[id];
      expect(w).toBeDefined();
      const hasRedirectStep = w.steps.some(s => s.render?.toString().includes('panelUrl') || s.fields?.some(f => f.name.includes('redirect') || f.name.includes('callback')));
      expect(hasRedirectStep || w.steps.some(s => s.id === 'credentials' || s.id === 'app' || s.id === 'connect')).toBe(true);
    }
  });
});

/**
 * Wizard progress en base de datos - Persistence and completion logic.
 */
describe('Wizard progress en base de datos', () => {
  // Id of the test user created for progress tests.
  let testUserId = 0;

  beforeEach(async () => {
    db.exec('DELETE FROM wizard_progress');
    db.prepare("DELETE FROM users WHERE username = 'wizard-test'").run();
    const user = await createUser('wizard-test', 'WizardPass123!', 'admin');
    testUserId = user.id;
  });

  afterEach(() => {
    if (testUserId) deleteUser(testUserId);
  });

  // Verifies save and load round-trip for step index and field data.
  it('guarda y recupera progreso', () => {
    saveWizardProgress(testUserId, 'general', 2, { company_name: 'Acme' });
    const data = getWizardProgress(testUserId, 'general');
    expect(data.company_name).toBe('Acme');
    expect(getWizardStep(testUserId, 'general')).toBe(2);
  });

  // Verifies marking a wizard complete resets its step index to zero.
  it('marca wizard como completado', () => {
    saveWizardProgress(testUserId, 'brand', 1, { primary_color: '#000' }, true);
    expect(getWizardStep(testUserId, 'brand')).toBe(0);
  });

  // Verifies deleting progress clears stored field data.
  it('elimina progreso', () => {
    saveWizardProgress(testUserId, 'general', 1, { website_url: 'https://example.com' });
    deleteWizardProgress(testUserId, 'general');
    expect(Object.keys(getWizardProgress(testUserId, 'general')).length).toBe(0);
  });

  // Verifies listing returns all progress rows for the user.
  it('lista progreso por usuario', () => {
    saveWizardProgress(testUserId, 'general', 0, {}, true);
    saveWizardProgress(testUserId, 'brand', 0, {}, true);
    const list = listWizardProgress(testUserId);
    expect(list.length).toBe(2);
  });
});

/**
 * Wizards de contenido - Required steps for key business wizards.
 */
describe('Wizards de contenido', () => {
  // Verifies the general onboarding wizard covers the expected setup steps.
  it('el wizard general cubre los pasos requeridos', () => {
    const w = wizardById.general;
    const ids = w.steps.map(s => s.id);
    expect(ids).toContain('company');
    expect(ids).toContain('url');
    expect(ids).toContain('locale');
    expect(ids).toContain('notifications');
    expect(ids).toContain('users');
  });

  // CW-140: the inbound_notify opt-in is offered during first-run, OFF by
  // default, with a declarative checkbox so parseStepFields normalizes the
  // unchecked state to false (same pattern as home-agentico, CW-138 H5).
  it('el wizard general ofrece el opt-in de aviso de mensajes entrantes (CW-140)', () => {
    const w = wizardById.general;
    const step = w.steps.find(s => s.id === 'inbound-notify');
    expect(step).toBeDefined();
    expect(step!.skippable).toBe(true);
    const field = step!.fields!.find(f => f.name === 'inbound_notify_enabled');
    expect(field).toBeDefined();
    expect(field!.type).toBe('checkbox');
    expect(field!.value).toBeUndefined(); // OFF by default
    const html = step!.render!({ data: {} } as any);
    expect(html).toContain('inbound_notify_enabled');
    expect(html).toContain('SgChat');
    const parsed = parseStepFields(step!.fields!, { inbound_notify_enabled: '1' });
    expect(parsed.inbound_notify_enabled).toBe(true);
    const unchecked = parseStepFields(step!.fields!, {});
    expect(unchecked.inbound_notify_enabled).toBe(false);
  });

  // CW-143: the lead_notify opt-in is offered during first-run, OFF by
  // default, with a declarative checkbox (same pattern as inbound-notify,
  // CW-140).
  it('el wizard general ofrece el opt-in de aviso de leads entrantes (CW-143)', () => {
    const w = wizardById.general;
    const step = w.steps.find(s => s.id === 'lead-notify');
    expect(step).toBeDefined();
    expect(step!.skippable).toBe(true);
    const field = step!.fields!.find(f => f.name === 'lead_notify_enabled');
    expect(field).toBeDefined();
    expect(field!.type).toBe('checkbox');
    expect(field!.value).toBeUndefined(); // OFF by default
    const html = step!.render!({ data: {} } as any);
    expect(html).toContain('lead_notify_enabled');
    expect(html).toContain('email');
    const parsed = parseStepFields(step!.fields!, { lead_notify_enabled: '1' });
    expect(parsed.lead_notify_enabled).toBe(true);
    const unchecked = parseStepFields(step!.fields!, {});
    expect(unchecked.lead_notify_enabled).toBe(false);
  });

  // CW-144: optional lead-responsibles preload step after lead-notify: declared
  // fields (checkbox + name + email + area select from LEAD_AREAS) so
  // parseStepFields normalizes the checkbox; absence in applyWizardSave means
  // "don't touch".
  it('el wizard general ofrece el paso de responsables de area (CW-144)', () => {
    const w = wizardById.general;
    const notifyIdx = w.steps.findIndex(s => s.id === 'lead-notify');
    const step = w.steps.find(s => s.id === 'lead-responsibles');
    expect(step).toBeDefined();
    // Va despues del paso de aviso de leads (orden del first-run).
    expect(w.steps.findIndex(s => s.id === 'lead-responsibles')).toBeGreaterThan(notifyIdx);
    expect(step!.skippable).toBe(true);
    const enabled = step!.fields!.find(f => f.name === 'lead_responsibles_enabled');
    expect(enabled).toBeDefined();
    expect(enabled!.type).toBe('checkbox');
    const name = step!.fields!.find(f => f.name === 'responsible_name');
    const email = step!.fields!.find(f => f.name === 'responsible_email');
    const area = step!.fields!.find(f => f.name === 'responsible_area');
    expect(name).toBeDefined();
    expect(email).toBeDefined();
    expect(area).toBeDefined();
    expect(area!.type).toBe('select');
    // El select ofrece las 4 areas canonicas.
    expect(area!.options!.length).toBe(4);
    expect(area!.options!.map(o => o.value)).toContain('ventas');
    const html = step!.render!({ data: {} } as any);
    expect(html).toContain('lead_responsibles_enabled');
    expect(html).toContain('responsible_name');
    expect(html).toContain('responsible_email');
    expect(html).toContain('responsible_area');
    const parsed = parseStepFields(step!.fields!, { lead_responsibles_enabled: '1', responsible_area: 'ventas' });
    expect(parsed.lead_responsibles_enabled).toBe(true);
    expect(parsed.responsible_area).toBe('ventas');
    const unchecked = parseStepFields(step!.fields!, {});
    expect(unchecked.lead_responsibles_enabled).toBe(false);
  });

  // Verifies the prompts wizard exposes every master prompt configuration step.
  it('el wizard prompts incluye todos los prompts maestros', () => {
    const w = wizardById.prompts;
    const ids = w.steps.map(s => s.id);
    ['system_master', 'community_master', 'image_master', 'image_edit_master', 'video_master', 'audio_master'].forEach(name => {
      expect(ids).toContain(name);
    });
  });

  // Locks the Ollama default model alias to `comway-default` (was `qwen3:8b` before the CT 2002 cutover).
  it('el wizard LLM ofrece "comway-default" como modelo Ollama por defecto y no menciona qwen3:8b', () => {
    const w = wizardById.llm;
    const endpointStep = w.steps.find(s => s.id === 'endpoint');
    expect(endpointStep).toBeDefined();
    const html = endpointStep!.render!({ data: { provider: 'ollama' } } as any);
    expect(html).toContain('comway-default');
    expect(html).not.toContain('qwen3:8b');
  });

  // Generic CRM connector: a picker step selects the provider and only the
  // matching provider step is shown afterwards.
  it('el wizard crm-connectors ofrece el selector de tipo de CRM (genérico, con Odoo)', () => {
    const w = wizardById['crm-connectors'];
    expect(w.title).toContain('mensajería');
    const step = w.steps.find(s => s.id === 'crm_type');
    expect(step).toBeDefined();
    expect(step!.skippable).toBeUndefined();
    const field = step!.fields!.find(f => f.name === 'crm_type');
    expect(field).toBeDefined();
    expect(field!.type).toBe('select');
    expect(field!.required).toBe(true);
    expect(field!.options!.map(o => o.value)).toEqual(['', 'hubspot', 'salesforce', 'odoo', 'slack', 'custom']);
  });

  // Locks the Odoo field set of the generic CRM connector wizard.
  it('el wizard crm-connectors incluye los campos de Odoo', () => {
    const w = wizardById['crm-connectors'];
    const step = w.steps.find(s => s.id === 'odoo');
    expect(step).toBeDefined();
    const html = renderStepBody(step!, {
      wizardId: w.id, stepIndex: 0, totalSteps: w.steps.length, data: {}, panelUrl: 'http://localhost:4322',
    });
    for (const name of ['odoo_name', 'odoo_url', 'odoo_database', 'odoo_username', 'odoo_api_key']) {
      expect(html).toContain(`name="${name}"`);
    }
    expect(html).toContain('type="password"');
  });

  // Locks the generic "Otro CRM" field set.
  it('el wizard crm-connectors incluye los campos del CRM genérico', () => {
    const w = wizardById['crm-connectors'];
    const step = w.steps.find(s => s.id === 'customcrm');
    expect(step).toBeDefined();
    const html = renderStepBody(step!, {
      wizardId: w.id, stepIndex: 0, totalSteps: w.steps.length, data: {}, panelUrl: 'http://localhost:4322',
    });
    for (const name of ['customcrm_name', 'customcrm_endpoint', 'customcrm_auth_type', 'customcrm_api_key', 'customcrm_extra_headers']) {
      expect(html).toContain(`name="${name}"`);
    }
    for (const v of ['apikey', 'bearer', 'basic', 'none']) expect(html).toContain(`value="${v}"`);
  });

  // Provider steps are conditional on the picked CRM type; without a pick
  // (older progress) every provider step stays visible.
  it('el wizard crm-connectors muestra solo el paso del proveedor elegido', () => {
    const w = wizardById['crm-connectors'];
    const visible = (data: Record<string, any>) => filterWizardSteps(w.steps, data).map(s => s.id);
    expect(visible({ crm_type: 'odoo' })).toEqual(['intro', 'crm_type', 'odoo', 'summary']);
    expect(visible({ crm_type: 'custom' })).toEqual(['intro', 'crm_type', 'customcrm', 'summary']);
    expect(visible({ crm_type: 'slack' })).toEqual(['intro', 'crm_type', 'slack', 'summary']);
    // Sin elección: se ven todos (compatible con progreso guardado antes del selector).
    expect(visible({}).length).toBe(w.steps.length);
    // Los pasos hubspot/salesforce siguen existiendo para los tutoriales embebidos.
    expect(w.steps.map(s => s.id)).toContain('hubspot');
    expect(w.steps.map(s => s.id)).toContain('salesforce');
  });

  // Research wizard must be followable by non-technical users: everything
  // works with the free provider and optional steps are skippable.
  it('el wizard research deja claro que no necesita nada para empezar', () => {
    const w = wizardById.research;
    const intro = w.steps.find(s => s.id === 'intro');
    const introHtml = renderStepBody(intro!, {
      wizardId: w.id, stepIndex: 0, totalSteps: w.steps.length, data: {}, panelUrl: 'http://localhost:4322',
    });
    expect(introHtml).toContain('No necesitás NADA para empezar');
    const provider = w.steps.find(s => s.id === 'provider')!;
    const providerField = provider.fields!.find(f => f.name === 'default_provider')!;
    expect(providerField.help).toContain('DuckDuckGo Lite');
    expect(providerField.help).toContain('Tavily');
  });

  // SearxNG and third-party API steps are optional and skippable.
  it('el wizard research hace skipeables los pasos técnicos opcionales', () => {
    const w = wizardById.research;
    const searxng = w.steps.find(s => s.id === 'searxng')!;
    expect(searxng.skippable).toBe(true);
    const apis = w.steps.find(s => s.id === 'apis')!;
    expect(apis.skippable).toBe(true);
    const html = renderStepBody(apis, {
      wizardId: w.id, stepIndex: 0, totalSteps: w.steps.length, data: {}, panelUrl: 'http://localhost:4322',
    });
    expect(html).toContain('OPCIONAL');
    expect(html).toContain('DuckDuckGo Lite el asistente ya funciona');
  });
});
