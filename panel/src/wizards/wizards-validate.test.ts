/**
 * wizards-validate.test.ts - Validadores de configuración por wizard (CW-178, W2).
 *
 * Cubre los cuatro validadores registrados en wizardValidators
 * (facebook, linkedin, llm, email-channel): caso OK, caso roto y caso "sin
 * empezar" (siempre null, para que el hub nunca marque ERROR a un wizard
 * tocado). También cubre validateWizardConfig para ids sin validador.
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

import { config } from '../config';
import { deleteAppSetting } from '../db';
import { wizardValidators, validateWizardConfig } from './validate';

describe('wizardValidators (W2)', () => {
  describe('facebook', () => {
    const v = wizardValidators.facebook;

    it('sin empezar (datos vacíos) → null', () => {
      expect(v({})).toBeNull();
    });

    it('falta el App Secret → issue que nombra el campo', () => {
      const issue = v({ client_id: '123456' });
      expect(issue).not.toBeNull();
      expect(issue!.message).toContain('App Secret');
    });

    it('falta el App ID → issue que nombra el campo', () => {
      const issue = v({ client_secret: 'secreto' });
      expect(issue).not.toBeNull();
      expect(issue!.message).toContain('App ID');
    });

    it('con ambas credenciales → null', () => {
      expect(v({ client_id: '123', client_secret: 'secreto' })).toBeNull();
    });
  });

  describe('linkedin', () => {
    const v = wizardValidators.linkedin;

    it('sin empezar (datos vacíos) → null', () => {
      expect(v({})).toBeNull();
    });

    it('empezado pero sin ninguna app configurada → issue', () => {
      // Las credenciales pueden venir de app_settings (tests previos) o del
      // .env (config.linkedin): pisamos el config en memoria para aislar el
      // caso "ninguna app configurada" y lo restauramos al terminar.
      const snapshot = (['personal', 'page', 'community'] as const).map((t) => ({
        type: t,
        clientId: config.linkedin[t].clientId,
        clientSecret: config.linkedin[t].clientSecret,
      }));
      try {
        for (const t of ['personal', 'page', 'community'] as const) {
          config.linkedin[t].clientId = '';
          config.linkedin[t].clientSecret = '';
        }
        for (const k of ['linkedin_app_personal_client_id', 'linkedin_app_personal_client_secret',
          'linkedin_app_page_client_id', 'linkedin_app_page_client_secret',
          'linkedin_app_community_client_id', 'linkedin_app_community_client_secret']) {
          deleteAppSetting(k);
        }
        const issue = wizardValidators.linkedin({ cualquier_cosa: '1' });
        expect(issue).not.toBeNull();
        expect(issue!.message).toContain('LinkedIn');
      } finally {
        for (const s of snapshot) {
          config.linkedin[s.type].clientId = s.clientId;
          config.linkedin[s.type].clientSecret = s.clientSecret;
        }
      }
    });
    it('empezado con al menos una app configurada → null', () => {
      const snapshot = { clientId: config.linkedin.personal.clientId, clientSecret: config.linkedin.personal.clientSecret };
      try {
        config.linkedin.personal.clientId = 'client-id-test';
        config.linkedin.personal.clientSecret = 'secret-test';
        expect(wizardValidators.linkedin({ cualquier_cosa: '1' })).toBeNull();
      } finally {
        config.linkedin.personal.clientId = snapshot.clientId;
        config.linkedin.personal.clientSecret = snapshot.clientSecret;
      }
    });
  });

  describe('llm', () => {
    const v = wizardValidators.llm;

    it('sin empezar → null', () => {
      expect(v({})).toBeNull();
    });

    it('falta endpoint y modelo → issue que nombra ambos', () => {
      const issue = v({ provider: 'ollama' });
      expect(issue).not.toBeNull();
      expect(issue!.message).toContain('endpoint');
      expect(issue!.message).toContain('modelo');
    });

    it('config completa → null', () => {
      expect(v({ provider: 'ollama', endpoint: 'http://localhost:11434', model: 'comway-default' })).toBeNull();
    });
  });

  describe('email-channel', () => {
    const v = wizardValidators['email-channel'];

    it('sin proveedor elegido → null', () => {
      expect(v({})).toBeNull();
    });

    it('SMTP sin usuario → issue', () => {
      const issue = v({ provider: 'smtp', smtp_host: 'smtp.gmail.com' });
      expect(issue).not.toBeNull();
      expect(issue!.message).toContain('SMTP');
    });

    it('SMTP completo → null', () => {
      expect(v({ provider: 'smtp', smtp_host: 'smtp.gmail.com', smtp_user: 'a@b.com' })).toBeNull();
    });

    it('Reteia Mailing sin API key → issue', () => {
      const issue = v({ provider: 'reteiamailing' });
      expect(issue).not.toBeNull();
      expect(issue!.message).toContain('Reteia Mailing');
    });

    it('Reteia Mailing con API key → null', () => {
      expect(v({ provider: 'reteiamailing', api_key: 'key-123' })).toBeNull();
    });

    it('proveedor por API key sin key → issue que nombra al proveedor', () => {
      const issue = v({ provider: 'brevo' });
      expect(issue).not.toBeNull();
      expect(issue!.message).toContain('brevo');
    });
  });

  it('validateWizardConfig devuelve null para ids sin validador', () => {
    expect(validateWizardConfig('twitter', { cualquiera: '1' })).toBeNull();
    expect(validateWizardConfig('no-existe', {})).toBeNull();
  });

  it('validateWizardConfig delega en el validador registrado', () => {
    expect(validateWizardConfig('facebook', {})).toBeNull();
    expect(validateWizardConfig('facebook', { client_id: '1' })).not.toBeNull();
  });
});
