/**
 * home-agentico.test.ts - Wizard de activación del home agéntico (CW-138, H5).
 *
 * Cubre: registro en allWizards/wizardById, ids y orden de los 5 pasos, paso
 * "activar" con tutorial embebido (data-tutorial="home-agentico") y campos de
 * activación/brief, paso "probar" con cliente del chat y nota honesta de 404,
 * paso "brief" con link de regeneración, y el paso opt-in agregado al wizard
 * general antes de "users".
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';

/**
 * beforeAll - Bootstrap determinístico del entorno de test.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { renderStepBody, type WizardStepContext } from '../wizard-framework';
import { allWizards, wizardById, generalWizard } from './index';
import { homeAgenticoWizard } from './home-agentico';

function renderStep(wizardId: string, stepId: string, data: Record<string, any> = {}): string {
  const wizard = wizardById[wizardId];
  expect(wizard, `wizard ${wizardId} registrado`).toBeTruthy();
  const stepIndex = wizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} en ${wizardId}`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: wizard.id,
    stepIndex,
    totalSteps: wizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(wizard.steps[stepIndex], ctx);
}

describe('home-agentico wizard (CW-138 H5)', () => {
  it('está registrado en allWizards y wizardById', () => {
    expect(allWizards.map((w) => w.id)).toContain('home-agentico');
    expect(wizardById['home-agentico']).toBe(homeAgenticoWizard);
  });

  it('tiene exactamente 5 pasos en el orden esperado', () => {
    expect(homeAgenticoWizard.steps.map((s) => s.id)).toEqual([
      'activar',
      'conectar',
      'probar',
      'brief',
      'finalizar',
    ]);
  });

  it('tiene título, descripción e icono', () => {
    expect(homeAgenticoWizard.title.trim().length).toBeGreaterThan(0);
    expect(homeAgenticoWizard.description.trim().length).toBeGreaterThan(0);
    expect(homeAgenticoWizard.icon).toContain('<svg');
  });

  it('el paso "activar" embedea el tutorial y los campos de activación/brief', () => {
    const html = renderStep('home-agentico', 'activar');
    expect(html).toContain('credential-tutorial');
    expect(html).toContain('data-tutorial="home-agentico"');
    expect(html).toContain('name="home_agentico_enabled"');
    expect(html).toContain('name="home_brief_enabled"');
    expect(html).toContain('name="home_brief_hour"');
    // Declara fields para que parseStepFields normalice checkboxes a boolean.
    const activar = homeAgenticoWizard.steps[0];
    expect(activar.fields?.map((f) => f.name)).toContain('home_agentico_enabled');
  });

  it('el paso "conectar" linkea /admin/wizards', () => {
    const html = renderStep('home-agentico', 'conectar');
    expect(html).toContain('/admin/wizards');
  });

  it('el paso "probar" postea al chat y avisa honesto si aún no está activo', () => {
    const html = renderStep('home-agentico', 'probar');
    expect(html).toContain('/admin/home/chat');
    expect(html).toContain('404');
    expect(html).toContain('finalizá el asistente');
  });

  it('el paso "brief" explica la regeneración manual', () => {
    const html = renderStep('home-agentico', 'brief');
    expect(html).toContain('Regenerar brief');
  });

  it('el paso "finalizar" resume según lo elegido y linkea /admin/home', () => {
    const on = renderStep('home-agentico', 'finalizar', {
      home_agentico_enabled: true,
      home_brief_enabled: true,
      home_brief_hour: 9,
    });
    expect(on).toContain('/admin/home');
    expect(on).toContain('9:00');
    const off = renderStep('home-agentico', 'finalizar', { home_agentico_enabled: false });
    expect(off).toContain('desactivado');
  });

  it('copy 100 % genérico: sin sesgo Comway/ISP/telco', () => {
    for (const step of homeAgenticoWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: homeAgenticoWizard.id,
        stepIndex: 0,
        totalSteps: homeAgenticoWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      // \b evita falsos positivos tipo "isp" dentro de "display" (CSS inline).
      expect(html).not.toMatch(/\b(comway|isp|telco|fibra|internet)\b/i);
    }
  });
});

describe('wizard general: paso opt-in home agéntico (CW-138 H5)', () => {
  it('incluye el paso "home-agentico" skippable antes de "users"', () => {
    const ids = generalWizard.steps.map((s) => s.id);
    const idxHome = ids.indexOf('home-agentico');
    const idxUsers = ids.indexOf('users');
    expect(idxHome).toBeGreaterThanOrEqual(0);
    expect(idxUsers).toBeGreaterThan(0);
    expect(idxHome).toBeLessThan(idxUsers);
    const step = generalWizard.steps[idxHome];
    expect(step.skippable).toBe(true);
  });

  it('el paso opt-in embedea el tutorial y el checkbox de activación', () => {
    const html = renderStep('general', 'home-agentico');
    expect(html).toContain('data-tutorial="home-agentico"');
    expect(html).toContain('name="home_agentico_enabled"');
  });
});
