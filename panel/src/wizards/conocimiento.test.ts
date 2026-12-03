/**
 * conocimiento.test.ts - Wizard de la base de conocimiento y funciones de
 * contexto de IA.
 *
 * Cubre: wizard bien formado (título, descripción, icono, pasos), features
 * rag_hybrid/graphrag presentes en MODULES_BY_FEATURE, rutas linkeadas
 * (/admin/knowledge, /admin/knowledge/connectors, /admin/knowledge/graph,
 * /admin/settings/llm) existentes en los route files, guías linkeadas
 * (conectores-conocimiento.md, EMBEDDINGS.md, RAG.md) existentes en
 * docs/guides/, y applyConocimientoSave: true/false → setFeatureOverride,
 * ausencia = no tocar. Copy sin georreferencia.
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
import { conocimientoWizard, CONOCIMIENTO_FEATURES, applyConocimientoSave } from './conocimiento';

const INDEX_SRC = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
const GUIDES_DIR = new URL('../../docs/guides/', import.meta.url);

const EXPECTED_STEPS = ['fuentes', 'embeddings', 'funciones', 'finalizar'];
const EXPECTED_FEATURES = ['rag_hybrid', 'graphrag'];

/** Guarda el estado previo de los overrides para restaurarlo al terminar. */
let prevOverrides: Record<string, boolean | undefined> = {};

function renderStep(stepId: string, data: Record<string, any> = {}): string {
  const stepIndex = conocimientoWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: conocimientoWizard.id,
    stepIndex,
    totalSteps: conocimientoWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(conocimientoWizard.steps[stepIndex], ctx);
}

describe('conocimiento wizard (base de conocimiento)', () => {
  beforeAll(() => {
    prevOverrides = Object.fromEntries(EXPECTED_FEATURES.map((f) => [f, getFeatureOverride(f)]));
  });

  afterAll(() => {
    for (const f of EXPECTED_FEATURES) {
      if (prevOverrides[f] === undefined) deleteFeatureOverride(f);
      else setFeatureOverride(f, prevOverrides[f], undefined);
    }
  });

  it('está bien formado (id, título, descripción, icono, 4 pasos)', () => {
    expect(conocimientoWizard.id).toBe('conocimiento');
    expect(conocimientoWizard.title.trim().length).toBeGreaterThan(0);
    expect(conocimientoWizard.description.trim().length).toBeGreaterThan(0);
    expect(conocimientoWizard.icon).toContain('<svg');
    expect(conocimientoWizard.steps.map((s) => s.id)).toEqual(EXPECTED_STEPS);
  });

  it('las features existen en MODULES_BY_FEATURE', () => {
    expect(CONOCIMIENTO_FEATURES).toEqual(EXPECTED_FEATURES);
    for (const feature of CONOCIMIENTO_FEATURES) {
      expect(MODULES_BY_FEATURE.has(feature), `feature ${feature} registrada`).toBe(true);
    }
  });

  it('las rutas linkeadas existen en los route files', () => {
    expect(INDEX_SRC).toContain("app.get('/admin/knowledge'");
    expect(INDEX_SRC).toContain("app.get('/admin/knowledge/connectors'");
    expect(INDEX_SRC).toContain("app.route('/admin/knowledge/graph'");
    expect(INDEX_SRC).toContain("app.get('/admin/settings/llm'");
  });

  it('las guías linkeadas existen en docs/guides/', () => {
    for (const guide of ['conectores-conocimiento.md', 'EMBEDDINGS.md', 'RAG.md']) {
      expect(existsSync(new URL(guide, GUIDES_DIR)), `guía ${guide}`).toBe(true);
    }
    const html = renderStep('fuentes') + renderStep('embeddings') + renderStep('funciones');
    for (const guide of ['conectores-conocimiento.md', 'EMBEDDINGS.md', 'RAG.md']) {
      expect(html).toContain(`/admin/docs/guides/${guide}`);
    }
  });

  it('el paso funciones declara checkboxes con nombre = feature name', () => {
    const funciones = conocimientoWizard.steps.find((s) => s.id === 'funciones')!;
    expect(funciones.fields?.map((f) => f.name)).toEqual(EXPECTED_FEATURES);
    for (const f of funciones.fields ?? []) {
      expect(f.type).toBe('checkbox');
      expect(f.value).toBeUndefined(); // OFF by default
      expect(f.help).toContain('/admin/docs/guides/RAG.md');
    }
    const parsed = parseStepFields(funciones.fields!, { rag_hybrid: '1' });
    expect(parsed.rag_hybrid).toBe(true);
    expect(parsed.graphrag).toBe(false);
  });

  it('applyConocimientoSave: true/false persiste override, ausencia no toca', () => {
    // true → ON
    const appliedOn = applyConocimientoSave({ rag_hybrid: true });
    expect(appliedOn).toEqual(['rag_hybrid']);
    expect(getFeatureOverride('rag_hybrid')).toBe(true);
    // false → OFF
    const appliedOff = applyConocimientoSave({ rag_hybrid: false, graphrag: true });
    expect(appliedOff.sort()).toEqual(['graphrag', 'rag_hybrid'].sort());
    expect(getFeatureOverride('rag_hybrid')).toBe(false);
    expect(getFeatureOverride('graphrag')).toBe(true);
    // strings normalizados también aplican
    applyConocimientoSave({ graphrag: 'false' });
    expect(getFeatureOverride('graphrag')).toBe(false);
    // ausencia = no tocar: graphrag queda en false, rag_hybrid no se crea
    deleteFeatureOverride('rag_hybrid');
    const appliedNone = applyConocimientoSave({});
    expect(appliedNone).toEqual([]);
    expect(getFeatureOverride('rag_hybrid')).toBeUndefined();
    expect(getFeatureOverride('graphrag')).toBe(false);
  });

  it('el paso finalizar resume activadas y apagadas según lo elegido', () => {
    const none = renderStep('finalizar', {});
    expect(none).toContain('Sin cambios');
    const on = renderStep('finalizar', { rag_hybrid: true, graphrag: true });
    expect(on).toContain('Funciones activadas');
    expect(on).not.toContain('Quedaron apagadas');
    expect(on).toContain('/admin/knowledge');
    const off = renderStep('finalizar', { rag_hybrid: false });
    expect(off).toContain('Quedaron apagadas');
    expect(off).not.toContain('Sin cambios');
  });

  it('copy sin georreferencia (voseo neutro)', () => {
    for (const step of conocimientoWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: conocimientoWizard.id,
        stepIndex: 0,
        totalSteps: conocimientoWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});
