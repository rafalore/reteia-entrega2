/**
 * wizards-social-test.test.ts - Pasos "test" reales de Facebook y LinkedIn (W3).
 *
 * Cubre: el paso 'test' de facebookWizard exige credenciales guardadas (warning
 * + botón deshabilitado sin ellas), ofrece un botón que consulta el endpoint
 * JSON /admin/settings/test-facebook y nunca vuelca secretos al HTML; el paso
 * 'test' de linkedinWizard lista los tres tipos de cuenta con su estado
 * configurado y consulta /admin/settings/test-linkedin.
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
import { facebookWizard } from './facebook';
import { linkedinWizard } from './linkedin';

const ctxWith = (wizardId: string, totalSteps: number, data: Record<string, any>): WizardStepContext => ({
  wizardId,
  stepIndex: 0,
  totalSteps,
  data,
  panelUrl: 'http://localhost:4322',
} as WizardStepContext);

describe('Wizard Facebook - paso test (W3)', () => {
  const testStep = facebookWizard.steps.find(s => s.id === 'test')!;

  it('sin credenciales guardadas: warning y botón deshabilitado', () => {
    const html = renderStepBody(testStep, ctxWith('facebook', facebookWizard.steps.length, {}));
    expect(html).toContain('Faltan credenciales');
    expect(html).toContain('Volvé al paso');
    // Botón presente pero deshabilitado.
    expect(html).toContain('data-action="test-facebook"');
    expect(html).toMatch(/<button[^>]*data-action="test-facebook"[^>]*disabled/);
  });

  it('con App ID y App Secret guardados: botón habilitado y aviso de credenciales', () => {
    const html = renderStepBody(testStep, ctxWith('facebook', facebookWizard.steps.length, {
      client_id: '123456789',
      client_secret: 'super-secreto-xyz',
    }));
    expect(html).toContain('data-action="test-facebook"');
    expect(html).not.toMatch(/<button[^>]*data-action="test-facebook"[^>]*disabled/);
    expect(html).toContain('/admin/settings/test-facebook');
    expect(html).toContain('Probar conexión ahora');
    // NUNCA se vuelca el secreto al HTML.
    expect(html).not.toContain('super-secreto-xyz');
    // Apunta al test de publicación por cuenta fuera del wizard.
    expect(html).toContain('/admin/facebook');
  });
});

describe('Wizard LinkedIn - paso test (W3)', () => {
  const testStep = linkedinWizard.steps.find(s => s.id === 'test')!;

  it('lista los tres tipos de cuenta con estado configurado y botón de test', () => {
    const html = renderStepBody(testStep, ctxWith('linkedin', linkedinWizard.steps.length, {}));
    for (const t of ['personal', 'page', 'community']) {
      expect(html).toContain(`data-type="${t}"`);
    }
    expect(html).toContain('Perfil personal');
    expect(html).toContain('Página de empresa');
    expect(html).toContain('Community API');
    expect(html).toContain('data-role="li-configured"');
    expect(html).toContain('data-action="test-linkedin"');
    expect(html).toContain('/admin/settings/test-linkedin');
    expect(html).toContain('Probar conexión ahora');
  });
});
