/**
 * ia-sota.test.ts - Wizard de activación de los módulos IA SOTA.
 *
 * Cubre: registro en allWizards/wizardById, ids de los 2 pasos, paso
 * "modulos" con los 9 toggles declarados (contrato parseStepFields), los 9
 * links de guía /admin/docs/guides/*, la nota de dependencia con el modo
 * agentes autónomos para tot_planner y reflexion, y el cierre honesto del
 * paso "finalizar" según lo elegido.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { renderStepBody, parseStepFields, type WizardStepContext } from '../wizard-framework';
import { allWizards, wizardById } from './index';
import { iaSotaWizard, IA_SOTA_MODULES, IA_SOTA_FEATURES } from './ia-sota';

const EXPECTED_FEATURES = [
  'rag_hybrid',
  'graphrag',
  'evals',
  'observabilidad',
  'tool_intent_guard',
  'reflexion',
  'tot_planner',
  'lora_adapters',
  'slm_precompress',
];

function renderStep(stepId: string, data: Record<string, any> = {}): string {
  const stepIndex = iaSotaWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: iaSotaWizard.id,
    stepIndex,
    totalSteps: iaSotaWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(iaSotaWizard.steps[stepIndex], ctx);
}

describe('ia-sota wizard (módulos IA SOTA)', () => {
  it('está registrado en allWizards y wizardById', () => {
    expect(allWizards.map((w) => w.id)).toContain('ia-sota');
    expect(wizardById['ia-sota']).toBe(iaSotaWizard);
  });

  it('tiene título, descripción e icono', () => {
    expect(iaSotaWizard.title.trim().length).toBeGreaterThan(0);
    expect(iaSotaWizard.description.trim().length).toBeGreaterThan(0);
    expect(iaSotaWizard.icon).toContain('<svg');
  });

  it('tiene los pasos modulos y finalizar', () => {
    expect(iaSotaWizard.steps.map((s) => s.id)).toEqual(['modulos', 'finalizar']);
  });

  it('cubre los 9 módulos IA SOTA con su guía', () => {
    expect(IA_SOTA_FEATURES).toEqual(EXPECTED_FEATURES);
    expect(IA_SOTA_MODULES.length).toBe(9);
    const html = renderStep('modulos');
    for (const feature of EXPECTED_FEATURES) {
      expect(html).toContain(`name="${feature}"`);
    }
    // Guide links (RAG.md cubre rag_hybrid y graphrag).
    for (const guide of ['RAG.md', 'EVALUACIONES.md', 'OBSERVABILIDAD.md', 'PERMISOS_INTENCION.md', 'REFLEXION.md', 'TOT_PLANNER.md', 'LORA_ADAPTERS.md', 'SLM_PRECOMPRESION.md']) {
      expect(html).toContain(`/admin/docs/guides/${guide}`);
    }
  });

  it('declara fields para que parseStepFields normalice los checkboxes', () => {
    const modulos = iaSotaWizard.steps[0];
    expect(modulos.fields?.map((f) => f.name)).toEqual(EXPECTED_FEATURES);
    for (const f of modulos.fields ?? []) {
      expect(f.type).toBe('checkbox');
      expect(f.value).toBeUndefined(); // OFF by default
    }
    const parsed = parseStepFields(modulos.fields!, { rag_hybrid: '1' });
    expect(parsed.rag_hybrid).toBe(true);
    expect(parsed.evals).toBe(false);
  });

  it('tot_planner y reflexion avisan que requieren el modo agentes autónomos', () => {
    const html = renderStep('modulos');
    expect(html).toContain('modo agentes autónomos');
    for (const f of iaSotaWizard.steps[0].fields ?? []) {
      if (f.name === 'tot_planner' || f.name === 'reflexion') {
        expect(f.help).toContain('modo agentes autónomos');
      }
    }
  });

  it('el paso finalizar resume activadas y apagadas según lo elegido', () => {
    const none = renderStep('finalizar', {});
    expect(none).toContain('Sin cambios');
    const on = renderStep('finalizar', { rag_hybrid: true, evals: true });
    expect(on).toContain('Funciones activadas');
    expect(on).toContain('Quedaron apagadas');
    expect(on).toContain('/admin/modules');
    const off = renderStep('finalizar', { rag_hybrid: false });
    expect(off).toContain('Quedaron apagadas');
    expect(off).not.toContain('Sin cambios');
  });

  it('copy sin georreferencia ni sesgo vertical (voseo neutro)', () => {
    for (const step of iaSotaWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: iaSotaWizard.id,
        stepIndex: 0,
        totalSteps: iaSotaWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});
