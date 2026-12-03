/**
 * contenido-avanzado.test.ts - Wizard de activación de las funciones de contenido.
 *
 * Cubre: id/título/descripción/icono/doneUrl, los 3 pasos (organizar,
 * optimizar, finalizar), los 7 features del contrato contra MODULES_BY_FEATURE,
 * los 7 links de guía /admin/docs/guides/*, las rutas linkeadas verificadas
 * contra src/index.ts, la normalización de checkboxes por parseStepFields, el
 * tutorial embebido de cada paso y el comportamiento de applyContenidoSave
 * (true/false → setFeatureOverride; ausencia = no tocar).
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
import { contenidoAvanzadoWizard, CONTENIDO_FEATURES, applyContenidoSave } from './contenido-avanzado';

const EXPECTED_FEATURES = [
  'campaigns',
  'rss_feeds',
  'ab_testing',
  'utm_builder',
  'link_in_bio',
  'bulk_scheduling',
  'coediting',
];

const EXPECTED_GUIDES = [
  'CAMPAIGNS.md',
  'RSS_AUTO_POSTING.md',
  'AB_TESTING.md',
  'UTM_ROI.md',
  'LINK_IN_BIO.md',
  'BULK_SCHEDULE.md',
  'COEDITING.md',
];

const EXPECTED_ROUTES = [
  '/admin/campaigns',
  '/admin/rss',
  '/admin/ab-tests',
  '/admin/utm',
  '/admin/link-in-bio',
  '/admin/bulk-schedule',
  '/admin/review',
];

let routeSource = '';

beforeAll(() => {
  routeSource = readFileSync(join(import.meta.dir, '..', 'index.ts'), 'utf8');
});

beforeEach(() => {
  clearFeatureOverrides();
});

afterEach(() => {
  clearFeatureOverrides();
});

function renderStep(stepId: string, data: Record<string, any> = {}): string {
  const stepIndex = contenidoAvanzadoWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: contenidoAvanzadoWizard.id,
    stepIndex,
    totalSteps: contenidoAvanzadoWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(contenidoAvanzadoWizard.steps[stepIndex], ctx);
}

describe('contenido-avanzado wizard (funciones de contenido)', () => {
  it('tiene id, título, descripción, icono y doneUrl', () => {
    expect(contenidoAvanzadoWizard.id).toBe('contenido-avanzado');
    expect(contenidoAvanzadoWizard.title.trim().length).toBeGreaterThan(0);
    expect(contenidoAvanzadoWizard.description.trim().length).toBeGreaterThan(0);
    expect(contenidoAvanzadoWizard.icon).toContain('<svg');
    expect(contenidoAvanzadoWizard.doneUrl).toBe('/admin/campaigns');
  });

  it('tiene los pasos organizar, optimizar y finalizar', () => {
    expect(contenidoAvanzadoWizard.steps.map((s) => s.id)).toEqual(['organizar', 'optimizar', 'finalizar']);
  });

  it('los 7 features del contrato existen en MODULES_BY_FEATURE', () => {
    expect(CONTENIDO_FEATURES).toEqual(EXPECTED_FEATURES);
    for (const feature of EXPECTED_FEATURES) {
      expect(MODULES_BY_FEATURE.has(feature), `feature ${feature} registrado`).toBe(true);
    }
  });

  it('declara fields checkbox en los pasos de toggles (contrato parseStepFields)', () => {
    const names = contenidoAvanzadoWizard.steps.flatMap((s) => s.fields?.map((f) => f.name) ?? []);
    // Los pasos presentan los toggles agrupados; el contrato es el mismo set.
    expect([...names].sort()).toEqual([...EXPECTED_FEATURES].sort());
    for (const f of contenidoAvanzadoWizard.steps.flatMap((s) => s.fields ?? [])) {
      expect(f.type).toBe('checkbox');
      expect(f.value).toBeUndefined(); // OFF by default: opt-in
    }
    const parsed = parseStepFields(contenidoAvanzadoWizard.steps[0].fields!, { campaigns: '1' });
    expect(parsed.campaigns).toBe(true);
    expect(parsed.rss_feeds).toBe(false);
  });

  it('cita las 7 guías que existen en docs/guides/ y las linkea', () => {
    const html = renderStep('organizar') + renderStep('optimizar');
    for (const guide of EXPECTED_GUIDES) {
      const path = join(import.meta.dir, '..', '..', 'docs', 'guides', guide);
      expect(existsSync(path), `docs/guides/${guide} existe`).toBe(true);
      expect(html).toContain(`/admin/docs/guides/${guide}`);
    }
  });

  it('linkea rutas reales verificadas en src/index.ts', () => {
    for (const route of EXPECTED_ROUTES) {
      expect(routeSource, `ruta ${route} registrada`).toContain(`'${route}'`);
    }
    const html = renderStep('organizar') + renderStep('optimizar');
    for (const route of EXPECTED_ROUTES) {
      expect(html, `link a ${route} renderizado`).toContain(`href="${route}"`);
    }
  });

  it('embebe un tutorial corto por paso de toggles', () => {
    for (const stepId of ['organizar', 'optimizar']) {
      const html = renderStep(stepId);
      expect(html).toContain('class="credential-tutorial"');
      expect(html).toContain('Cómo usar estas funciones');
    }
  });

  it('el paso finalizar resume activadas y apagadas según lo elegido', () => {
    const none = renderStep('finalizar', {});
    expect(none).toContain('Sin cambios');
    const on = renderStep('finalizar', { campaigns: true, utm_builder: true });
    expect(on).toContain('Funciones activadas');
    expect(on).toContain('Quedaron apagadas');
    expect(on).toContain('/admin/modules');
    const off = renderStep('finalizar', { campaigns: false });
    expect(off).toContain('Quedaron apagadas');
    expect(off).not.toContain('Sin cambios');
  });

  it('applyContenidoSave persiste true/false con setFeatureOverride', () => {
    const saved = applyContenidoSave({ campaigns: true, rss_feeds: false });
    expect(saved).toEqual(['campaigns', 'rss_feeds']);
    expect(getFeatureOverride('campaigns')).toBe(true);
    expect(getFeatureOverride('rss_feeds')).toBe(false);
  });

  it('applyContenidoSave no toca features ausentes del body', () => {
    const saved = applyContenidoSave({ ab_testing: true });
    expect(saved).toEqual(['ab_testing']);
    expect(getFeatureOverride('ab_testing')).toBe(true);
    for (const feature of EXPECTED_FEATURES.filter((f) => f !== 'ab_testing')) {
      expect(getFeatureOverride(feature), `${feature} intacto`).toBeUndefined();
    }
  });

  it('copy sin georreferencia ni sesgo vertical (voseo neutro)', () => {
    for (const step of contenidoAvanzadoWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: contenidoAvanzadoWizard.id,
        stepIndex: 0,
        totalSteps: contenidoAvanzadoWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});
