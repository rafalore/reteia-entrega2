/**
 * agentes-autonomos.test.ts - Wizard del modo agentes autónomos y sus
 * triggers.
 *
 * Cubre: wizard bien formado (título, descripción, icono, pasos), features
 * agentic_runtime y agentic_trigger_* presentes en MODULES_BY_FEATURE, rutas
 * linkeadas (/admin/agentic en agentic-routes.ts, /admin/modules en
 * modules-routes.ts, /admin/settings/llm en index.ts) existentes en los route
 * files, guía linkeada (AGENTIC_RUNTIME.md) existente en docs/guides/, copy
 * real del presupuesto diario (1.000.000 de tokens y USD 5) y de los perfiles
 * (Conservador/Equilibrado/Máxima), y applyAgentesAutonomosSave: true/false →
 * setFeatureOverride, ausencia = no tocar. Copy sin georreferencia.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { existsSync, readFileSync } from 'fs';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { renderStepBody, parseStepFields, type WizardStepContext } from '../wizard-framework';
import { MODULES_BY_FEATURE } from '../modules';
import { getFeatureOverride, setFeatureOverride, deleteFeatureOverride } from '../db';
import {
  agentesAutonomosWizard,
  AGENTES_FEATURES,
  applyAgentesAutonomosSave,
} from './agentes-autonomos';

const INDEX_SRC = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
const AGENTIC_ROUTES_SRC = readFileSync(new URL('../agentic-routes.ts', import.meta.url), 'utf8');
const MODULES_ROUTES_SRC = readFileSync(new URL('../modules-routes.ts', import.meta.url), 'utf8');
const GUIDES_DIR = new URL('../../docs/guides/', import.meta.url);

const EXPECTED_STEPS = ['que-es', 'presupuesto', 'activar', 'triggers', 'finalizar'];
const EXPECTED_FEATURES = [
  'agentic_runtime',
  'agentic_trigger_webhook',
  'agentic_trigger_schedule',
  'agentic_trigger_inbox',
  'agentic_trigger_rss',
];

/** Guarda el estado previo de los overrides para restaurarlo al terminar. */
let prevOverrides: Record<string, boolean | undefined> = {};

function renderStep(stepId: string, data: Record<string, any> = {}): string {
  const stepIndex = agentesAutonomosWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: agentesAutonomosWizard.id,
    stepIndex,
    totalSteps: agentesAutonomosWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(agentesAutonomosWizard.steps[stepIndex], ctx);
}

describe('agentes-autonomos wizard (modo agentes autónomos)', () => {
  beforeAll(() => {
    prevOverrides = Object.fromEntries(EXPECTED_FEATURES.map((f) => [f, getFeatureOverride(f)]));
  });

  afterAll(() => {
    for (const f of EXPECTED_FEATURES) {
      if (prevOverrides[f] === undefined) deleteFeatureOverride(f);
      else setFeatureOverride(f, prevOverrides[f], undefined);
    }
  });

  it('está bien formado (id, título, descripción, icono, 5 pasos)', () => {
    expect(agentesAutonomosWizard.id).toBe('agentes-autonomos');
    expect(agentesAutonomosWizard.title.trim().length).toBeGreaterThan(0);
    expect(agentesAutonomosWizard.description.trim().length).toBeGreaterThan(0);
    expect(agentesAutonomosWizard.icon).toContain('<svg');
    expect(agentesAutonomosWizard.steps.map((s) => s.id)).toEqual(EXPECTED_STEPS);
  });

  it('las features existen en MODULES_BY_FEATURE', () => {
    expect(AGENTES_FEATURES).toEqual(EXPECTED_FEATURES);
    for (const feature of EXPECTED_FEATURES) {
      expect(MODULES_BY_FEATURE.has(feature), `feature ${feature} registrada`).toBe(true);
    }
  });

  it('las rutas linkeadas existen en los route files', () => {
    expect(AGENTIC_ROUTES_SRC).toContain("app.get('/admin/agentic'");
    expect(MODULES_ROUTES_SRC).toContain("app.get('/admin/modules'");
    expect(INDEX_SRC).toContain("app.get('/admin/settings/llm'");
  });

  it('la guía linkeada existe y el copy explica presupuesto y perfiles reales', () => {
    expect(existsSync(new URL('AGENTIC_RUNTIME.md', GUIDES_DIR))).toBe(true);
    const queEs = renderStep('que-es');
    expect(queEs).toContain('/admin/docs/guides/AGENTIC_RUNTIME.md');
    expect(queEs).toContain('/admin/agentic');
    const presupuesto = renderStep('presupuesto');
    expect(presupuesto).toContain('1.000.000 de tokens');
    expect(presupuesto).toContain('USD 5');
    for (const perfil of ['Conservador', 'Equilibrado', 'Máxima']) {
      expect(presupuesto).toContain(perfil);
    }
  });

  it('los triggers avisan que requieren el modo agentes autónomos', () => {
    const triggers = agentesAutonomosWizard.steps.find((s) => s.id === 'triggers')!;
    expect(triggers.fields?.map((f) => f.name)).toEqual(EXPECTED_FEATURES.slice(1));
    for (const f of triggers.fields ?? []) {
      expect(f.type).toBe('checkbox');
      expect(f.value).toBeUndefined(); // OFF by default
      expect(f.help).toContain('modo agentes autónomos');
    }
    const activar = agentesAutonomosWizard.steps.find((s) => s.id === 'activar')!;
    expect(activar.fields?.map((f) => f.name)).toEqual(['agentic_runtime']);
  });

  it('declara fields para que parseStepFields normalice los checkboxes', () => {
    const parsed = parseStepFields(activarFields(), { agentic_runtime: '1' });
    expect(parsed.agentic_runtime).toBe(true);
    const triggers = agentesAutonomosWizard.steps.find((s) => s.id === 'triggers')!;
    const parsedTriggers = parseStepFields(triggers.fields!, { agentic_trigger_webhook: '1' });
    expect(parsedTriggers.agentic_trigger_webhook).toBe(true);
    expect(parsedTriggers.agentic_trigger_rss).toBe(false);
  });

  it('applyAgentesAutonomosSave: true/false persiste override, ausencia no toca', () => {
    // true → ON
    expect(applyAgentesAutonomosSave({ agentic_runtime: true })).toEqual(['agentic_runtime']);
    expect(getFeatureOverride('agentic_runtime')).toBe(true);
    // false → OFF; strings normalizados → ON
    applyAgentesAutonomosSave({ agentic_runtime: false });
    expect(getFeatureOverride('agentic_runtime')).toBe(false);
    applyAgentesAutonomosSave({ agentic_runtime: 'true' });
    expect(getFeatureOverride('agentic_runtime')).toBe(true);
    // Todos los triggers de una
    const applied = applyAgentesAutonomosSave({
      agentic_trigger_webhook: true,
      agentic_trigger_schedule: true,
      agentic_trigger_inbox: true,
      agentic_trigger_rss: true,
    });
    expect(applied).toEqual(EXPECTED_FEATURES.slice(1));
    expect(getFeatureOverride('agentic_trigger_rss')).toBe(true);
    // ausencia = no tocar: limpio runtime y no se recrea
    applyAgentesAutonomosSave({ agentic_runtime: false });
    deleteFeatureOverride('agentic_runtime');
    expect(applyAgentesAutonomosSave({})).toEqual([]);
    expect(getFeatureOverride('agentic_runtime')).toBeUndefined();
  });

  it('el paso finalizar resume activadas y apagadas según lo elegido', () => {
    const none = renderStep('finalizar', {});
    expect(none).toContain('Sin cambios');
    const on = renderStep('finalizar', { agentic_runtime: true, agentic_trigger_webhook: true });
    expect(on).toContain('Funciones activadas');
    expect(on).toContain('Quedaron apagadas');
    expect(on).toContain('/admin/agentic');
    const off = renderStep('finalizar', { agentic_runtime: false });
    expect(off).toContain('Nada activado');
  });

  it('copy sin georreferencia (voseo neutro)', () => {
    for (const step of agentesAutonomosWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: agentesAutonomosWizard.id,
        stepIndex: 0,
        totalSteps: agentesAutonomosWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});

function activarFields() {
  const activar = agentesAutonomosWizard.steps.find((s) => s.id === 'activar')!;
  return activar.fields!;
}
