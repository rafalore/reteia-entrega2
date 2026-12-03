/**
 * marca-blanca.test.ts - Wizard de marca blanca (revender el panel con tu
 * marca).
 *
 * Cubre: wizard bien formado (título, descripción, icono, pasos), feature
 * white_label presente en MODULES_BY_FEATURE, rutas linkeadas (/admin/brand
 * en index.ts, /admin/modules en modules-routes.ts) existentes en los route
 * files, tutorial embebido de marca (data-tutorial="brand"), y
 * applyMarcaBlancaSave: true/false → setFeatureOverride, ausencia = no tocar.
 * Copy sin georreferencia.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { readFileSync } from 'fs';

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
import { marcaBlancaWizard, MARCA_BLANCA_FEATURES, applyMarcaBlancaSave } from './marca-blanca';

const INDEX_SRC = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
const MODULES_ROUTES_SRC = readFileSync(new URL('../modules-routes.ts', import.meta.url), 'utf8');

const EXPECTED_STEPS = ['que-es', 'activar', 'finalizar'];
const EXPECTED_FEATURES = ['white_label'];

/** Guarda el estado previo del override para restaurarlo al terminar. */
let prevOverride: boolean | undefined;

function renderStep(stepId: string, data: Record<string, any> = {}): string {
  const stepIndex = marcaBlancaWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: marcaBlancaWizard.id,
    stepIndex,
    totalSteps: marcaBlancaWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(marcaBlancaWizard.steps[stepIndex], ctx);
}

describe('marca-blanca wizard (marca blanca)', () => {
  beforeAll(() => {
    prevOverride = getFeatureOverride('white_label');
  });

  afterAll(() => {
    if (prevOverride === undefined) deleteFeatureOverride('white_label');
    else setFeatureOverride('white_label', prevOverride, undefined);
  });

  it('está bien formado (id, título, descripción, icono, 3 pasos)', () => {
    expect(marcaBlancaWizard.id).toBe('marca-blanca');
    expect(marcaBlancaWizard.title.trim().length).toBeGreaterThan(0);
    expect(marcaBlancaWizard.description.trim().length).toBeGreaterThan(0);
    expect(marcaBlancaWizard.icon).toContain('<svg');
    expect(marcaBlancaWizard.steps.map((s) => s.id)).toEqual(EXPECTED_STEPS);
  });

  it('la feature existe en MODULES_BY_FEATURE', () => {
    expect(MARCA_BLANCA_FEATURES).toEqual(EXPECTED_FEATURES);
    const mod = MODULES_BY_FEATURE.get('white_label');
    expect(mod).toBeTruthy();
    expect(mod!.description.length).toBeGreaterThan(0);
  });

  it('las rutas linkeadas existen en los route files', () => {
    expect(INDEX_SRC).toContain("app.get('/admin/brand'");
    expect(MODULES_ROUTES_SRC).toContain("app.get('/admin/modules'");
  });

  it('el paso que-es embebe el tutorial de marca y explica la marca blanca', () => {
    const html = renderStep('que-es');
    expect(html).toContain('credential-tutorial');
    expect(html).toContain('data-tutorial="brand"');
    expect(html).toContain('/admin/brand');
    expect(html).toContain('Powered by Reteia');
  });

  it('el paso activar declara el checkbox con nombre = feature name', () => {
    const activar = marcaBlancaWizard.steps.find((s) => s.id === 'activar')!;
    expect(activar.fields?.map((f) => f.name)).toEqual(EXPECTED_FEATURES);
    for (const f of activar.fields ?? []) {
      expect(f.type).toBe('checkbox');
      expect(f.value).toBeUndefined(); // OFF by default
    }
    const parsed = parseStepFields(activar.fields!, { white_label: '1' });
    expect(parsed.white_label).toBe(true);
    const parsedOff = parseStepFields(activar.fields!, {});
    expect(parsedOff.white_label).toBe(false);
  });

  it('applyMarcaBlancaSave: true/false persiste override, ausencia no toca', () => {
    // true → ON
    expect(applyMarcaBlancaSave({ white_label: true })).toEqual(['white_label']);
    expect(getFeatureOverride('white_label')).toBe(true);
    // false → OFF
    expect(applyMarcaBlancaSave({ white_label: false })).toEqual(['white_label']);
    expect(getFeatureOverride('white_label')).toBe(false);
    // string normalizado
    applyMarcaBlancaSave({ white_label: 'true' });
    expect(getFeatureOverride('white_label')).toBe(true);
    // ausencia = no tocar
    applyMarcaBlancaSave({ white_label: false });
    deleteFeatureOverride('white_label');
    expect(applyMarcaBlancaSave({})).toEqual([]);
    expect(getFeatureOverride('white_label')).toBeUndefined();
  });

  it('el paso finalizar refleja activación, apagado y cierre sin cambios', () => {
    const none = renderStep('finalizar', {});
    expect(none).toContain('Sin cambios');
    const on = renderStep('finalizar', { white_label: true });
    expect(on).toContain('Marca blanca activada');
    expect(on).toContain('/admin/brand');
    const off = renderStep('finalizar', { white_label: false });
    expect(off).toContain('Quedó apagada');
  });

  it('copy sin georreferencia (voseo neutro)', () => {
    for (const step of marcaBlancaWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: marcaBlancaWizard.id,
        stepIndex: 0,
        totalSteps: marcaBlancaWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});
