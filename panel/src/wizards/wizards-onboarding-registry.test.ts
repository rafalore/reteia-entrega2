/**
 * wizards-onboarding-registry.test.ts - Registro del wizard de onboarding (CW-178, W1).
 *
 * Cubre: onboardingWizard primero en allWizards, lookup por wizardById, y el
 * aviso honesto cuando el wizard se sirve por la ruta genérica
 * /admin/wizard/:id (sin `_run` inyectado): los pasos de provisión deben
 * avisar que nada se ejecuta ni se confirma desde esa vista.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';

import { renderStepBody, type WizardStepContext } from '../wizard-framework';
import { allWizards, wizardById, onboardingWizard } from './index';

const ctxWith = (data: Record<string, any>): WizardStepContext => ({
  wizardId: 'onboarding',
  stepIndex: 0,
  totalSteps: onboardingWizard.steps.length,
  data,
  panelUrl: 'http://localhost:4322',
} as WizardStepContext);

describe('Wizard onboarding (W1)', () => {
  // The all-in-one client onboarding wizard leads the registry so its card
  // shows up first in the hub.
  it('onboardingWizard es el primero de allWizards', () => {
    expect(allWizards.length).toBeGreaterThan(0);
    expect(allWizards[0].id).toBe('onboarding');
    expect(allWizards[0]).toBe(onboardingWizard);
  });

  it('wizardById resuelve el wizard de onboarding', () => {
    expect(wizardById.onboarding).toBe(onboardingWizard);
  });

  // Generic route (/admin/wizard/:id) does not inject ctx.data._run, so the
  // provisioning steps must show the honest "read-only" notice.
  it('los pasos de provisión avisan cuando se sirven por la ruta genérica', () => {
    for (const stepId of ['reteia', 'odoo', 'sgchat']) {
      const step = onboardingWizard.steps.find(s => s.id === stepId);
      expect(step).toBeDefined();
      const html = renderStepBody(step!, ctxWith({}));
      expect(html).toContain('/admin/onboarding');
      expect(html).toContain('nada se provisiona ni se confirma acá');
    }
  });

  // Dedicated routes inject _run (even null before the first run): no notice.
  it('los pasos de provisión NO avisan cuando la ruta dedicada inyectó _run', () => {
    for (const stepId of ['reteia', 'odoo', 'sgchat']) {
      const step = onboardingWizard.steps.find(s => s.id === stepId);
      const html = renderStepBody(step!, ctxWith({ _run: null }));
      expect(html).not.toContain('nada se provisiona ni se confirma acá');
    }
  });

  // The summary step also distinguishes both serving modes.
  it('el paso resumen también muestra el aviso en la ruta genérica', () => {
    const resumen = onboardingWizard.steps.find(s => s.id === 'resumen');
    expect(resumen).toBeDefined();
    const htmlGeneric = renderStepBody(resumen!, ctxWith({}));
    expect(htmlGeneric).toContain('/admin/onboarding');
    const htmlDedicated = renderStepBody(resumen!, ctxWith({ _run: null }));
    expect(htmlDedicated).not.toContain('nada se provisiona ni se confirma acá');
  });

  // IA SOTA step: opt-in markers between extras and resumen, each module with
  // its guide link; same marker contract as the extra_* fields (CW-129).
  it('el paso inteligencia-artificial lista los 9 módulos IA con guía', () => {
    const ids = onboardingWizard.steps.map((s) => s.id);
    expect(ids).toContain('inteligencia-artificial');
    expect(ids.indexOf('inteligencia-artificial')).toBeGreaterThan(ids.indexOf('extras'));
    expect(ids.indexOf('inteligencia-artificial')).toBeLessThan(ids.indexOf('resumen'));
    const step = onboardingWizard.steps.find(s => s.id === 'inteligencia-artificial');
    expect(step!.skippable).toBe(true);
    const html = renderStepBody(step!, ctxWith({}));
    for (const feature of ['rag_hybrid', 'graphrag', 'evals', 'observabilidad', 'tool_intent_guard', 'reflexion', 'tot_planner', 'lora_adapters', 'slm_precompress']) {
      expect(html).toContain(`name="extra_ia_${feature}"`);
    }
    for (const guide of ['RAG.md', 'EVALUACIONES.md', 'OBSERVABILIDAD.md', 'PERMISOS_INTENCION.md', 'REFLEXION.md', 'TOT_PLANNER.md', 'LORA_ADAPTERS.md', 'SLM_PRECOMPRESION.md']) {
      expect(html).toContain(`/admin/docs/guides/${guide}`);
    }
    expect(html).toContain('/admin/wizard/ia-sota');
    expect(html).toContain('modo agentes autónomos');
    // Declara fields para que parseStepFields normalice los checkboxes.
    expect(step!.fields?.length).toBe(9);
  });

  // Resumen: the IA section reflects the markers and points to the ia-sota wizard.
  it('el resumen lista el estado IA solo cuando el paso participó', () => {
    const resumen = onboardingWizard.steps.find(s => s.id === 'resumen');
    // Without a run the resumen short-circuits ("nada que resumir"); inject a
    // minimal all-done run so the extras/IA sections render.
    const doneRun = {
      id: 'run-ia',
      tenant_slug: 'acme-sa',
      customer_name: 'Acme',
      plan: 'pro',
      admin_email: 'admin@acme.com',
      steps: {
        reteia: { status: 'done' },
        odoo: { status: 'done' },
        sgchat: { status: 'done' },
      },
    };
    const untouched = renderStepBody(resumen!, ctxWith({ _run: doneRun }));
    expect(untouched).toContain('asistente de funciones avanzadas de IA');
    expect(untouched).not.toContain('✅ Anotado');
    const marked = renderStepBody(resumen!, ctxWith({ _run: doneRun, extra_ia_rag_hybrid: true }));
    expect(marked).toContain('✅ Anotado');
    expect(marked).toContain('/admin/wizard/ia-sota');
  });
});
