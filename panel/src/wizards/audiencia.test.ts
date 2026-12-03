/**
 * audiencia.test.ts - Wizard de activación de las funciones de audiencia.
 *
 * Cubre: id/título/descripción/icono/doneUrl, los 4 pasos (escuchar,
 * responder, amplificar, finalizar), los 7 features del contrato contra
 * MODULES_BY_FEATURE, los links de guía /admin/docs/guides/*, las rutas
 * linkeadas verificadas contra src/index.ts, la nota de default-OFF para
 * inbound_notify y lead_notify, la normalización de checkboxes por
 * parseStepFields, el tutorial embebido de cada paso y el comportamiento de
 * applyAudienciaSave (true/false → setFeatureOverride; ausencia = no tocar).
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
import { MODULES_BY_FEATURE, DEFAULT_OFF_FEATURES } from '../modules';
import { clearFeatureOverrides, getFeatureOverride } from '../db';
import { audienciaWizard, AUDIENCIA_FEATURES, applyAudienciaSave } from './audiencia';

const EXPECTED_FEATURES = [
  'social_inbox',
  'social_listening',
  'competitor_benchmark',
  'employee_advocacy',
  'influencer_crm',
  'inbound_notify',
  'lead_notify',
];

const EXPECTED_GUIDES = [
  'UNIFIED_INBOX.md',
  'SOCIAL_LISTENING.md',
  'COMPETITOR_BENCHMARK.md',
  'EMPLOYEE_ADVOCACY.md',
  'INFLUENCER_CRM.md',
];

const EXPECTED_ROUTES = [
  '/admin/social/inbox',
  '/admin/listening',
  '/admin/competitors',
  '/admin/advocacy',
  '/admin/influencers',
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
  const stepIndex = audienciaWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: audienciaWizard.id,
    stepIndex,
    totalSteps: audienciaWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(audienciaWizard.steps[stepIndex], ctx);
}

describe('audiencia wizard (funciones de audiencia)', () => {
  it('tiene id, título, descripción, icono y doneUrl', () => {
    expect(audienciaWizard.id).toBe('audiencia');
    expect(audienciaWizard.title.trim().length).toBeGreaterThan(0);
    expect(audienciaWizard.description.trim().length).toBeGreaterThan(0);
    expect(audienciaWizard.icon).toContain('<svg');
    expect(audienciaWizard.doneUrl).toBe('/admin/social/inbox');
  });

  it('tiene los pasos escuchar, responder, amplificar y finalizar', () => {
    expect(audienciaWizard.steps.map((s) => s.id)).toEqual(['escuchar', 'responder', 'amplificar', 'finalizar']);
  });

  it('los 7 features del contrato existen en MODULES_BY_FEATURE', () => {
    expect(AUDIENCIA_FEATURES).toEqual(EXPECTED_FEATURES);
    for (const feature of EXPECTED_FEATURES) {
      expect(MODULES_BY_FEATURE.has(feature), `feature ${feature} registrado`).toBe(true);
    }
  });

  it('inbound_notify y lead_notify son default-OFF y el paso responder lo avisa', () => {
    expect(DEFAULT_OFF_FEATURES.has('inbound_notify')).toBe(true);
    expect(DEFAULT_OFF_FEATURES.has('lead_notify')).toBe(true);
    const html = renderStep('responder');
    expect(html).toContain('Los avisos vienen apagados');
    const responder = audienciaWizard.steps.find((s) => s.id === 'responder');
    for (const f of responder?.fields ?? []) {
      if (f.name === 'inbound_notify' || f.name === 'lead_notify') {
        expect(f.help).toContain('Viene apagado');
      }
    }
  });

  it('declara fields checkbox en los pasos de toggles (contrato parseStepFields)', () => {
    const names = audienciaWizard.steps.flatMap((s) => s.fields?.map((f) => f.name) ?? []);
    expect([...names].sort()).toEqual([...EXPECTED_FEATURES].sort());
    for (const f of audienciaWizard.steps.flatMap((s) => s.fields ?? [])) {
      expect(f.type).toBe('checkbox');
      expect(f.value).toBeUndefined(); // OFF by default: opt-in
    }
    const parsed = parseStepFields(audienciaWizard.steps[0].fields!, { social_listening: '1' });
    expect(parsed.social_listening).toBe(true);
    expect(parsed.competitor_benchmark).toBe(false);
  });

  it('cita guías que existen en docs/guides/ y las linkea', () => {
    const html = renderStep('escuchar') + renderStep('responder') + renderStep('amplificar');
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
    const html = renderStep('escuchar') + renderStep('responder') + renderStep('amplificar');
    for (const route of EXPECTED_ROUTES) {
      expect(html, `link a ${route} renderizado`).toContain(`href="${route}"`);
    }
  });

  it('embebe un tutorial corto por paso de toggles', () => {
    for (const stepId of ['escuchar', 'responder', 'amplificar']) {
      const html = renderStep(stepId);
      expect(html).toContain('class="credential-tutorial"');
      expect(html).toContain('Cómo usar estas funciones');
    }
  });

  it('el paso finalizar resume activadas y apagadas según lo elegido', () => {
    const none = renderStep('finalizar', {});
    expect(none).toContain('Sin cambios');
    const on = renderStep('finalizar', { social_inbox: true, influencer_crm: true });
    expect(on).toContain('Funciones activadas');
    expect(on).toContain('Quedaron apagadas');
    expect(on).toContain('/admin/modules');
    const off = renderStep('finalizar', { social_inbox: false });
    expect(off).toContain('Quedaron apagadas');
    expect(off).not.toContain('Sin cambios');
  });

  it('applyAudienciaSave persiste true/false con setFeatureOverride', () => {
    const saved = applyAudienciaSave({ social_inbox: true, inbound_notify: false });
    expect(saved).toEqual(['social_inbox', 'inbound_notify']);
    expect(getFeatureOverride('social_inbox')).toBe(true);
    expect(getFeatureOverride('inbound_notify')).toBe(false);
  });

  it('applyAudienciaSave no toca features ausentes del body', () => {
    const saved = applyAudienciaSave({ lead_notify: true });
    expect(saved).toEqual(['lead_notify']);
    expect(getFeatureOverride('lead_notify')).toBe(true);
    for (const feature of EXPECTED_FEATURES.filter((f) => f !== 'lead_notify')) {
      expect(getFeatureOverride(feature), `${feature} intacto`).toBeUndefined();
    }
  });

  it('copy sin georreferencia ni sesgo vertical (voseo neutro)', () => {
    for (const step of audienciaWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: audienciaWizard.id,
        stepIndex: 0,
        totalSteps: audienciaWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});
