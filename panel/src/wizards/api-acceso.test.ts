/**
 * api-acceso.test.ts - Wizard de acceso API para otros sistemas.
 *
 * Cubre: wizard bien formado (título, descripción, icono, pasos), feature
 * api_access presente en MODULES_BY_FEATURE, rutas linkeadas (/admin/extension
 * en extension-routes.ts, /admin/modules en modules-routes.ts) existentes en
 * los route files, guía linkeada (API_REFERENCE.md) existente en docs/guides/,
 * y applyApiAccesoSave: true/false → setFeatureOverride, ausencia = no tocar.
 * Copy sin georreferencia.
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
import { apiAccesoWizard, API_ACCESO_FEATURES, applyApiAccesoSave } from './api-acceso';

const EXTENSION_ROUTES_SRC = readFileSync(new URL('../extension-routes.ts', import.meta.url), 'utf8');
const MODULES_ROUTES_SRC = readFileSync(new URL('../modules-routes.ts', import.meta.url), 'utf8');
const GUIDES_DIR = new URL('../../docs/guides/', import.meta.url);

const EXPECTED_STEPS = ['que-es', 'activar', 'api-keys', 'finalizar'];
const EXPECTED_FEATURES = ['api_access'];

/** Guarda el estado previo del override para restaurarlo al terminar. */
let prevOverride: boolean | undefined;

function renderStep(stepId: string, data: Record<string, any> = {}): string {
  const stepIndex = apiAccesoWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: apiAccesoWizard.id,
    stepIndex,
    totalSteps: apiAccesoWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(apiAccesoWizard.steps[stepIndex], ctx);
}

describe('api-acceso wizard (acceso API para otros sistemas)', () => {
  beforeAll(() => {
    prevOverride = getFeatureOverride('api_access');
  });

  afterAll(() => {
    if (prevOverride === undefined) deleteFeatureOverride('api_access');
    else setFeatureOverride('api_access', prevOverride, undefined);
  });

  it('está bien formado (id, título, descripción, icono, 4 pasos)', () => {
    expect(apiAccesoWizard.id).toBe('api-acceso');
    expect(apiAccesoWizard.title.trim().length).toBeGreaterThan(0);
    expect(apiAccesoWizard.description.trim().length).toBeGreaterThan(0);
    expect(apiAccesoWizard.icon).toContain('<svg');
    expect(apiAccesoWizard.steps.map((s) => s.id)).toEqual(EXPECTED_STEPS);
  });

  it('la feature existe en MODULES_BY_FEATURE', () => {
    expect(API_ACCESO_FEATURES).toEqual(EXPECTED_FEATURES);
    const mod = MODULES_BY_FEATURE.get('api_access');
    expect(mod).toBeTruthy();
    expect(mod!.description.length).toBeGreaterThan(0);
  });

  it('las rutas linkeadas existen en los route files', () => {
    expect(EXTENSION_ROUTES_SRC).toContain("app.get('/admin/extension'");
    expect(MODULES_ROUTES_SRC).toContain("app.get('/admin/modules'");
  });

  it('la guía linkeada existe en docs/guides/ y el copy explica qué es una API', () => {
    expect(existsSync(new URL('API_REFERENCE.md', GUIDES_DIR))).toBe(true);
    const html = renderStep('que-es');
    expect(html).toContain('/admin/docs/guides/API_REFERENCE.md');
    expect(html).toContain('API');
    const keys = renderStep('api-keys');
    expect(keys).toContain('/admin/extension');
    expect(keys).toContain('rk_');
  });

  it('el paso activar declara el checkbox con nombre = feature name', () => {
    const activar = apiAccesoWizard.steps.find((s) => s.id === 'activar')!;
    expect(activar.fields?.map((f) => f.name)).toEqual(EXPECTED_FEATURES);
    for (const f of activar.fields ?? []) {
      expect(f.type).toBe('checkbox');
      expect(f.value).toBeUndefined(); // OFF by default
    }
    const parsed = parseStepFields(activar.fields!, { api_access: '1' });
    expect(parsed.api_access).toBe(true);
    const parsedOff = parseStepFields(activar.fields!, {});
    expect(parsedOff.api_access).toBe(false);
  });

  it('applyApiAccesoSave: true/false persiste override, ausencia no toca', () => {
    // true → ON
    expect(applyApiAccesoSave({ api_access: true })).toEqual(['api_access']);
    expect(getFeatureOverride('api_access')).toBe(true);
    // false → OFF
    expect(applyApiAccesoSave({ api_access: false })).toEqual(['api_access']);
    expect(getFeatureOverride('api_access')).toBe(false);
    // string normalizado
    applyApiAccesoSave({ api_access: 'true' });
    expect(getFeatureOverride('api_access')).toBe(true);
    // ausencia = no tocar
    applyApiAccesoSave({ api_access: false });
    deleteFeatureOverride('api_access');
    expect(applyApiAccesoSave({})).toEqual([]);
    expect(getFeatureOverride('api_access')).toBeUndefined();
  });

  it('el paso finalizar refleja la activación y el cierre sin cambios', () => {
    const none = renderStep('finalizar', {});
    expect(none).toContain('Sin cambios');
    const on = renderStep('finalizar', { api_access: true });
    expect(on).toContain('Acceso API activado');
    expect(on).toContain('/admin/extension');
    expect(on).toContain('/admin/modules');
    const off = renderStep('finalizar', { api_access: false });
    expect(off).not.toContain('Acceso API activado');
  });

  it('copy sin georreferencia (voseo neutro)', () => {
    for (const step of apiAccesoWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: apiAccesoWizard.id,
        stepIndex: 0,
        totalSteps: apiAccesoWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});
