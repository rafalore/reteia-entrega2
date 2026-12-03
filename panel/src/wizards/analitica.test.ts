/**
 * analitica.test.ts - Wizard de activación de analítica, reportes y Looker Studio.
 *
 * Cubre: id/título/descripción/icono/doneUrl, los 4 pasos (medir, reportar,
 * looker, finalizar), los 4 features del contrato contra MODULES_BY_FEATURE,
 * los links de guía /admin/docs/guides/*, las rutas linkeadas verificadas
 * contra los archivos de rutas reales (src/index.ts, src/feature-routes.ts,
 * src/test-reports-routes.ts, src/looker-studio-routes.ts), la normalización
 * de checkboxes por parseStepFields, el tutorial embebido de cada paso y el
 * comportamiento de applyAnaliticaSave (true/false → setFeatureOverride;
 * ausencia = no tocar).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { renderStepBody, parseStepFields, type WizardStepContext } from '../wizard-framework';
import { MODULES_BY_FEATURE } from '../modules';
import { clearFeatureOverrides, getFeatureOverride } from '../db';
import { analiticaWizard, ANALITICA_FEATURES, applyAnaliticaSave } from './analitica';

const EXPECTED_FEATURES = ['advanced_analytics', 'reports', 'paid_reports', 'looker_studio'];

const EXPECTED_GUIDES = [
  'ANALYTICS.md',
  'REPORTES_TESTS.md',
  'NARRATIVE_REPORTS.md',
  'LOOKER_STUDIO.md',
];

const ROUTE_SOURCES = ['index.ts', 'feature-routes.ts', 'test-reports-routes.ts', 'looker-studio-routes.ts'];

const EXPECTED_ROUTES = [
  '/admin/analytics',
  '/admin/analytics/goals',
  '/admin/analytics/alerts',
  '/admin/reports/tests',
  '/admin/reports/narrative',
  '/admin/integrations/looker-studio',
];

let routeSource = '';

beforeAll(() => {
  routeSource = ROUTE_SOURCES.map((f) => readFileSync(join(import.meta.dir, '..', f), 'utf8')).join('\n');
});

beforeEach(() => {
  clearFeatureOverrides();
});

afterEach(() => {
  clearFeatureOverrides();
});

function renderStep(stepId: string, data: Record<string, any> = {}): string {
  const stepIndex = analiticaWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: analiticaWizard.id,
    stepIndex,
    totalSteps: analiticaWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(analiticaWizard.steps[stepIndex], ctx);
}

describe('analitica wizard (analítica, reportes y Looker Studio)', () => {
  it('tiene id, título, descripción, icono y doneUrl', () => {
    expect(analiticaWizard.id).toBe('analitica');
    expect(analiticaWizard.title.trim().length).toBeGreaterThan(0);
    expect(analiticaWizard.description.trim().length).toBeGreaterThan(0);
    expect(analiticaWizard.icon).toContain('<svg');
    expect(analiticaWizard.doneUrl).toBe('/admin/analytics');
  });

  it('tiene los pasos medir, reportar, looker y finalizar', () => {
    expect(analiticaWizard.steps.map((s) => s.id)).toEqual(['medir', 'reportar', 'looker', 'finalizar']);
  });

  it('los 4 features del contrato existen en MODULES_BY_FEATURE', () => {
    expect(ANALITICA_FEATURES).toEqual(EXPECTED_FEATURES);
    for (const feature of EXPECTED_FEATURES) {
      expect(MODULES_BY_FEATURE.has(feature), `feature ${feature} registrado`).toBe(true);
    }
    // paid_reports es la única premium del grupo.
    expect(MODULES_BY_FEATURE.get('paid_reports')!.premium).toBe(true);
  });

  it('declara fields checkbox en los pasos de toggles (contrato parseStepFields)', () => {
    const names = analiticaWizard.steps.flatMap((s) => s.fields?.map((f) => f.name) ?? []);
    expect([...names].sort()).toEqual([...EXPECTED_FEATURES].sort());
    for (const f of analiticaWizard.steps.flatMap((s) => s.fields ?? [])) {
      expect(f.type).toBe('checkbox');
      expect(f.value).toBeUndefined(); // OFF by default: opt-in
    }
    const parsed = parseStepFields(analiticaWizard.steps[0].fields!, { advanced_analytics: '1' });
    expect(parsed.advanced_analytics).toBe(true);
  });

  it('cita guías que existen en docs/guides/ y las linkea', () => {
    const html = renderStep('medir') + renderStep('reportar') + renderStep('looker');
    for (const guide of EXPECTED_GUIDES) {
      const path = join(import.meta.dir, '..', '..', 'docs', 'guides', guide);
      expect(existsSync(path), `docs/guides/${guide} existe`).toBe(true);
      expect(html).toContain(`/admin/docs/guides/${guide}`);
    }
  });

  it('linkea rutas reales verificadas en los archivos de rutas', () => {
    for (const route of EXPECTED_ROUTES) {
      expect(routeSource, `ruta ${route} registrada`).toContain(`'${route}'`);
    }
    const html = renderStep('medir') + renderStep('reportar') + renderStep('looker');
    for (const route of EXPECTED_ROUTES) {
      expect(html, `link a ${route} renderizado`).toContain(`href="${route}"`);
    }
  });

  it('embebe un tutorial corto en cada paso de funciones', () => {
    for (const stepId of ['medir', 'reportar', 'looker']) {
      const html = renderStep(stepId);
      expect(html).toContain('class="credential-tutorial"');
      expect(html).toContain('Cómo usar');
    }
  });

  it('el paso finalizar resume activadas y apagadas según lo elegido', () => {
    const none = renderStep('finalizar', {});
    expect(none).toContain('Sin cambios');
    const on = renderStep('finalizar', { advanced_analytics: true, looker_studio: true });
    expect(on).toContain('Funciones activadas');
    expect(on).toContain('Quedaron apagadas');
    expect(on).toContain('/admin/modules');
    const off = renderStep('finalizar', { advanced_analytics: false });
    expect(off).toContain('Quedaron apagadas');
    expect(off).not.toContain('Sin cambios');
  });

  it('applyAnaliticaSave persiste true/false con setFeatureOverride', () => {
    const saved = applyAnaliticaSave({ advanced_analytics: true, paid_reports: false });
    expect(saved).toEqual(['advanced_analytics', 'paid_reports']);
    expect(getFeatureOverride('advanced_analytics')).toBe(true);
    expect(getFeatureOverride('paid_reports')).toBe(false);
  });

  it('applyAnaliticaSave no toca features ausentes del body', () => {
    const saved = applyAnaliticaSave({ looker_studio: true });
    expect(saved).toEqual(['looker_studio']);
    expect(getFeatureOverride('looker_studio')).toBe(true);
    for (const feature of EXPECTED_FEATURES.filter((f) => f !== 'looker_studio')) {
      expect(getFeatureOverride(feature), `${feature} intacto`).toBeUndefined();
    }
  });

  it('copy sin georreferencia ni sesgo vertical (voseo neutro)', () => {
    for (const step of analiticaWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: analiticaWizard.id,
        stepIndex: 0,
        totalSteps: analiticaWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});
