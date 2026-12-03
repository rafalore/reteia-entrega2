/**
 * validate.ts - Per-wizard configuration validators (CW-178, W2).
 *
 * Each validator inspects the wizard's saved progress data and returns a
 * human-readable issue when the configuration is incomplete or broken, or
 * null when everything looks consistent. The hub of wizards
 * (renderWizardIndexPage in src/index.ts) uses these to render the ERROR
 * state on a wizard card; the check only runs when the wizard already has
 * progress, so a wizard never started stays "Sin configurar".
 *
 * Validators must be pure data checks (no network calls): they run while
 * rendering the hub and must stay fast.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getLinkedInAppConfig, type LinkedInAccountType } from '../linkedin';

/**
 * WizardConfigIssue - A configuration problem worth surfacing as ERROR state.
 */
export interface WizardConfigIssue {
  /** Short, user-facing message (Spanish UI, voseo). */
  message: string;
}

/**
 * WizardValidator - Signature of a per-wizard configuration check.
 *
 * @param data - Saved wizard progress data (wizard_progress row contents).
 * @returns An issue when the config is incomplete/broken, or null when OK.
 */
export type WizardValidator = (data: Record<string, any>) => WizardConfigIssue | null;

const missing = (data: Record<string, any>, keys: string[]): string[] =>
  keys.filter((k) => !String(data[k] ?? '').trim());

/**
 * wizardValidators - Registry of per-wizard configuration checks.
 *
 * Only wizards whose saved data has a clear completeness criterion are listed;
 * wizards without an entry can never show the ERROR state.
 */
export const wizardValidators: Record<string, WizardValidator> = {
  /**
   * Facebook: the App ID and App Secret are both required to sign Graph API
   * calls. Flag the config once the user started filling credentials but one
   * of the two is missing.
   */
  facebook: (data) => {
    const started = ['client_id', 'client_secret', 'access_token'].some((k) => String(data[k] ?? '').trim());
    if (!started) return null;
    const gaps = missing(data, ['client_id', 'client_secret']);
    if (!gaps.length) return null;
    const label = gaps.includes('client_id') ? 'el App ID' : '';
    const label2 = gaps.includes('client_secret') ? 'el App Secret' : '';
    return {
      message: `Configuración incompleta: falta ${[label, label2].filter(Boolean).join(' y ')}. Cargalo en el asistente antes de publicar.`,
    };
  },

  /**
   * LinkedIn: credentials are saved by the per-type forms directly into
   * app_settings (not wizard_progress), so this check reads the stored app
   * config. It only flags when the wizard was started (there is progress
   * data at all) but none of the three app types has a Client ID + Secret.
   */
  linkedin: (data) => {
    const started = Object.keys(data).length > 0;
    if (!started) return null;
    const types: LinkedInAccountType[] = ['personal', 'page', 'community'];
    const anyConfigured = types.some((t) => {
      const cfg = getLinkedInAppConfig(t);
      return Boolean(cfg.clientId && cfg.clientSecret);
    });
    if (anyConfigured) return null;
    return {
      message: 'Ninguna app de LinkedIn está configurada (perfil, página o community). Cargá al menos un Client ID y Client Secret en el asistente.',
    };
  },

  /**
   * LLM: provider, endpoint and model are all required for a usable config.
   */
  llm: (data) => {
    const started = ['provider', 'endpoint', 'model'].some((k) => String(data[k] ?? '').trim());
    if (!started) return null;
    const gaps = missing(data, ['provider', 'endpoint', 'model']);
    if (!gaps.length) return null;
    const names: Record<string, string> = { provider: 'el proveedor', endpoint: 'el endpoint', model: 'el modelo' };
    return {
      message: `Configuración incompleta: falta ${gaps.map((g) => names[g]).join(', ')}. Sin esos datos el panel no puede generar contenido.`,
    };
  },

  /**
   * Email channel: every provider needs its own required fields. SMTP needs
   * host + user (password is validated by the test step); API-key providers
   * need the key.
   */
  'email-channel': (data) => {
    const provider = String(data.provider ?? '').trim();
    if (!provider) return null;
    if (provider === 'smtp') {
      const gaps = missing(data, ['smtp_host', 'smtp_user']);
      if (!gaps.length) return null;
      const names: Record<string, string> = { smtp_host: 'el servidor SMTP', smtp_user: 'el usuario SMTP' };
      return { message: `Configuración SMTP incompleta: falta ${gaps.map((g) => names[g]).join(' y ')}.` };
    }
    if (provider === 'reteiamailing') {
      if (String(data.api_key ?? '').trim()) return null;
      return { message: 'Falta la API key de Reteia Mailing. Sin ella no se pueden enviar campañas de marketing.' };
    }
    if (String(data.api_key ?? '').trim()) return null;
    return { message: `Falta la API key del proveedor ${provider}. Cargala en el asistente para poder enviar.` };
  },
};

/**
 * validateWizardConfig - Run the registered validator for a wizard.
 *
 * @param wizardId - Wizard identifier.
 * @param data - Saved wizard progress data.
 * @returns The issue found, or null when the wizard has no validator or the
 *   configuration is consistent.
 */
export function validateWizardConfig(wizardId: string, data: Record<string, any>): WizardConfigIssue | null {
  const validator = wizardValidators[wizardId];
  return validator ? validator(data) : null;
}
