/**
 * ajustes-sistema.test.ts - Wizard de configuración de la app (ajustes del
 * sistema).
 *
 * Cubre: wizard bien formado (título, descripción, icono, pasos), rutas
 * linkeadas (/admin/settings-panel en index.ts) existentes, guías linkeadas
 * (SERVER_SETTINGS.md, GENERAL_SETUP.md) existentes en docs/guides/, claves
 * gestionadas contra las del formulario real de Configuración de la app
 * (appSettingsFormHtml en src/views.ts), y applyAjustesSistemaSave: valor no
 * vacío → setAppSetting, ausencia o vacío = no tocar. Copy sin georreferencia.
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
import { getAppSetting, setAppSetting, deleteAppSetting } from '../db';
import {
  ajustesSistemaWizard,
  AJUSTES_SISTEMA_KEYS,
  applyAjustesSistemaSave,
} from './ajustes-sistema';

const INDEX_SRC = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
const VIEWS_SRC = readFileSync(new URL('../views.ts', import.meta.url), 'utf8');
const GUIDES_DIR = new URL('../../docs/guides/', import.meta.url);

const EXPECTED_STEPS = ['panel', 'notificaciones', 'ollama', 'finalizar'];

/** Guarda el estado previo de las claves para restaurarlo al terminar. */
let prevSettings: Record<string, string | undefined> = {};

function renderStep(stepId: string, data: Record<string, any> = {}): string {
  const stepIndex = ajustesSistemaWizard.steps.findIndex((s) => s.id === stepId);
  expect(stepIndex, `paso ${stepId} presente`).toBeGreaterThanOrEqual(0);
  const ctx: WizardStepContext = {
    wizardId: ajustesSistemaWizard.id,
    stepIndex,
    totalSteps: ajustesSistemaWizard.steps.length,
    data,
    panelUrl: 'http://localhost:4322',
  };
  return renderStepBody(ajustesSistemaWizard.steps[stepIndex], ctx);
}

describe('ajustes-sistema wizard (configuración de la app)', () => {
  beforeAll(() => {
    prevSettings = Object.fromEntries(AJUSTES_SISTEMA_KEYS.map((k) => [k, getAppSetting(k)]));
  });

  afterAll(() => {
    for (const k of AJUSTES_SISTEMA_KEYS) {
      if (prevSettings[k] === undefined) deleteAppSetting(k);
      else setAppSetting(k, prevSettings[k]!);
    }
  });

  it('está bien formado (id, título, descripción, icono, 4 pasos)', () => {
    expect(ajustesSistemaWizard.id).toBe('ajustes-sistema');
    expect(ajustesSistemaWizard.title.trim().length).toBeGreaterThan(0);
    expect(ajustesSistemaWizard.description.trim().length).toBeGreaterThan(0);
    expect(ajustesSistemaWizard.icon).toContain('<svg');
    expect(ajustesSistemaWizard.steps.map((s) => s.id)).toEqual(EXPECTED_STEPS);
  });

  it('las rutas linkeadas existen en los route files', () => {
    expect(INDEX_SRC).toContain("app.get('/admin/settings-panel'");
  });

  it('las guías linkeadas existen en docs/guides/', () => {
    for (const guide of ['SERVER_SETTINGS.md', 'GENERAL_SETUP.md']) {
      expect(existsSync(new URL(guide, GUIDES_DIR)), `guía ${guide}`).toBe(true);
    }
    expect(renderStep('panel')).toContain('/admin/docs/guides/SERVER_SETTINGS.md');
    expect(renderStep('notificaciones')).toContain('/admin/docs/guides/GENERAL_SETUP.md');
  });

  it('las claves gestionadas coinciden con el formulario real de Configuración de la app', () => {
    for (const key of AJUSTES_SISTEMA_KEYS) {
      expect(VIEWS_SRC).toContain(`name="${key}"`);
    }
    // El formulario real guarda exactamente estas claves (más site_root y
    // slack_webhook_url, que este wizard no toca).
    expect(INDEX_SRC).toContain("'panel_url', 'site_root', 'notification_email_to', 'notification_email_from', 'slack_webhook_url', 'ollama_url', 'ollama_api_key', 'ollama_model', 'ollama_embed_model'");
  });

  it('los pasos declaran los campos esperados', () => {
    const panel = ajustesSistemaWizard.steps.find((s) => s.id === 'panel')!;
    expect(panel.fields?.map((f) => f.name)).toEqual(['panel_url']);
    const notif = ajustesSistemaWizard.steps.find((s) => s.id === 'notificaciones')!;
    expect(notif.fields?.map((f) => f.name)).toEqual(['notification_email_to', 'notification_email_from']);
    const ollama = ajustesSistemaWizard.steps.find((s) => s.id === 'ollama')!;
    expect(ollama.fields?.map((f) => f.name)).toEqual(['ollama_url', 'ollama_model', 'ollama_embed_model']);
    const parsed = parseStepFields(ollama.fields!, { ollama_url: 'http://localhost:11434' });
    expect(parsed.ollama_url).toBe('http://localhost:11434');
    expect(parsed.ollama_model).toBe('');
  });

  it('applyAjustesSistemaSave: valor no vacío persiste, vacío/ausencia no toca', () => {
    const before = getAppSetting('panel_url');
    // Valor no vacío → guarda
    expect(applyAjustesSistemaSave({ panel_url: 'https://panel-test.ejemplo.com' })).toEqual(['panel_url']);
    expect(getAppSetting('panel_url')).toBe('https://panel-test.ejemplo.com');
    // String vacío → no tocar
    expect(applyAjustesSistemaSave({ panel_url: '' })).toEqual([]);
    expect(getAppSetting('panel_url')).toBe('https://panel-test.ejemplo.com');
    // Ausencia → no tocar
    expect(applyAjustesSistemaSave({})).toEqual([]);
    expect(getAppSetting('panel_url')).toBe('https://panel-test.ejemplo.com');
    // Varios campos a la vez
    const applied = applyAjustesSistemaSave({
      notification_email_to: 'avisos-test@ejemplo.com',
      ollama_url: 'http://localhost:11434',
      ollama_model: '',
    });
    expect(applied).toEqual(['notification_email_to', 'ollama_url']);
    expect(getAppSetting('notification_email_to')).toBe('avisos-test@ejemplo.com');
    expect(getAppSetting('ollama_url')).toBe('http://localhost:11434');
    expect(getAppSetting('ollama_model')).toBe(prevSettings['ollama_model']);
    // Restaurar para el afterAll
    if (before === undefined) deleteAppSetting('panel_url');
    else setAppSetting('panel_url', before);
  });

  it('el paso finalizar resume guardados y cierre sin cambios', () => {
    const none = renderStep('finalizar', {});
    expect(none).toContain('Sin cambios');
    const saved = renderStep('finalizar', { panel_url: 'https://panel-test.ejemplo.com', ollama_url: 'http://localhost:11434' });
    expect(saved).toContain('Ajustes guardados');
    expect(saved).toContain('panel_url');
    expect(saved).toContain('ollama_url');
    expect(saved).not.toContain('notification_email_to');
    expect(saved).toContain('/admin/settings-panel#hub-app-settings');
  });

  it('copy sin georreferencia (voseo neutro)', () => {
    for (const step of ajustesSistemaWizard.steps) {
      const ctx: WizardStepContext = {
        wizardId: ajustesSistemaWizard.id,
        stepIndex: 0,
        totalSteps: ajustesSistemaWizard.steps.length,
        data: {},
        panelUrl: 'http://localhost:4322',
      };
      const html = step.render ? step.render(ctx) : JSON.stringify(step.fields || []);
      expect(html).not.toMatch(/\b(argentina|buenos aires|caba|cordoba|uruguay|chile|paraguay|españa|mexico|provincia|pa[ií]s)\b/i);
    }
  });
});
