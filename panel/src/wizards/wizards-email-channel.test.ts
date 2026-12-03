/**
 * wizards-email-channel.test.ts - Paso test y copy de marketing (W5).
 *
 * Cubre: el select de proveedores presenta "Reteia Mailing (marketing)" y
 * aclara que el email transaccional vive en el paso «Email» del wizard inicial;
 * el paso 'test' bloquea «Guardar y finalizar» hasta que el test de Reteia
 * Mailing dé OK (data-ok + script que deshabilita el botón), y para los demás
 * proveedores ofrece el campo test_email + botón de envío real contra el
 * endpoint del wizard.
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
import { emailChannelWizard } from './email-channel';

const providerStep = emailChannelWizard.steps.find(s => s.id === 'provider')!;
const testStep = emailChannelWizard.steps.find(s => s.id === 'test')!;

const ctxWith = (data: Record<string, any>, extra: Record<string, any> = {}): WizardStepContext => ({
  wizardId: 'email-channel',
  stepIndex: 0,
  totalSteps: emailChannelWizard.steps.length,
  data,
  panelUrl: 'http://localhost:4322',
  ...extra,
} as WizardStepContext);

describe('Wizard email-channel - copy de marketing (W5)', () => {
  it('ofrece Reteia Mailing (marketing) y aclara transaccional ≠ marketing', () => {
    const html = renderStepBody(providerStep, ctxWith({}));
    expect(html).toContain('Reteia Mailing (marketing)');
    expect(html).toContain('transaccional');
    expect(html).toContain('6.a');
  });

  it('la descripción del wizard habla de campañas de marketing', () => {
    expect(emailChannelWizard.description).toContain('marketing');
  });
});

describe('Wizard email-channel - paso test (W5)', () => {
  it('Reteia Mailing con test OK habilita finalizar (data-ok="true")', () => {
    const html = renderStepBody(testStep, ctxWith({ provider: 'reteiamailing' }, {
      mailingTestResult: { success: true, profile: { name: 'Reteia', email: 'hola@reteia.example' } },
    }));
    expect(html).toContain('data-ok="true"');
    expect(html).toContain('Conexión exitosa');
    expect(html).not.toContain('Guardar bloqueado');
  });

  it('Reteia Mailing sin resultado bloquea finalizar y avisa', () => {
    const html = renderStepBody(testStep, ctxWith({ provider: 'reteiamailing' }));
    expect(html).toContain('data-ok="false"');
    expect(html).toContain('Guardar bloqueado');
    // El script deshabilita el botón finish hasta que el test dé OK.
    expect(html).toContain('button[value="finish"]');
  });

  it('Reteia Mailing con test fallido bloquea finalizar', () => {
    const html = renderStepBody(testStep, ctxWith({ provider: 'reteiamailing' }, {
      mailingTestResult: { success: false, error: 'API key inválida' },
    }));
    expect(html).toContain('data-ok="false"');
    expect(html).toContain('API key inválida');
  });

  it('otros proveedores: campo test_email + botón de envío real', () => {
    const html = renderStepBody(testStep, ctxWith({ provider: 'brevo' }));
    expect(html).toContain('name="test_email"');
    expect(html).toContain('data-action="test-email-send"');
    expect(html).toContain('/admin/wizard/email-channel/test-send');
    expect(html).toContain('Enviar email de prueba ahora');
  });
});
