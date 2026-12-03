/**
 * wizards-modules.test.ts - Tests for the modules onboarding wizard (F3).
 *
 * Covers:
 *   - The wizard is registered in allWizards / wizardById.
 *   - suggestPreset maps onboarding answers to preset ids (incl. skip fallbacks).
 *   - The preset step renders the 3 selectable presets, pre-selects the
 *     suggested one and shows the guidance infoBox.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';
import { execFileSync } from 'child_process';
import { resolve } from 'path';
import { allWizards, wizardById } from './index';
import { modulesWizard, suggestPreset } from './modules';
import { renderStepBody } from '../wizard-framework';
import { applyPreset } from '../modules';
import { getFeatureOverride, clearFeatureOverrides } from '../db';

beforeAll(() => {
  execFileSync('bun', ['run', 'scripts/migrate.ts'], { cwd: resolve(import.meta.dir, '../..'), env: { ...process.env, NODE_ENV: 'test', SESSION_SECRET: process.env.SESSION_SECRET || 'test-session-secret-32chars-long!!', PANEL_ENCRYPTION_KEY: process.env.PANEL_ENCRYPTION_KEY || 'test-encryption-key-32chars-long!!' } });
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

describe('Wizard de módulos (F3)', () => {
  it('está registrado en el índice de wizards', () => {
    expect(allWizards.map((w) => w.id)).toContain('modules');
    expect(wizardById.modules).toBe(modulesWizard);
    expect(modulesWizard.steps.length).toBe(3);
    expect(modulesWizard.steps[0].skippable).toBe(true);
    expect(modulesWizard.steps[1].skippable).toBe(true);
  });

  it('suggestPreset mapea respuestas a presets', () => {
    expect(suggestPreset('sola', 'vender')).toBe('esencial');
    expect(suggestPreset('pyme', 'ahorrar')).toBe('esencial');
    expect(suggestPreset('pyme', 'visibilidad')).toBe('estandar');
    expect(suggestPreset('equipo', 'vender')).toBe('estandar');
    expect(suggestPreset('agencia', 'visibilidad')).toBe('avanzado');
    // Skipped answers fall back to the safe middle ground.
    expect(suggestPreset('', '')).toBe('estandar');
  });

  it('el paso de preset pre-selecciona la sugerencia y muestra los 3 niveles', () => {
    const presetStep = modulesWizard.steps[2];
    const html = renderStepBody(presetStep, {
      wizardId: 'modules',
      stepIndex: 2,
      totalSteps: 3,
      data: { company_size: 'agencia', main_goal: 'visibilidad' },
      panelUrl: 'http://localhost',
    });
    expect(html).toContain('name="module_preset"');
    expect(html).toContain('value="esencial"');
    expect(html).toContain('value="estandar"');
    expect(html).toContain('value="avanzado"');
    // Suggested for agencia is avanzado → pre-selected option.
    expect(html).toMatch(/<option value="avanzado" selected>/);
    expect(html).not.toContain('value="total"');
    expect(html).toContain('Nuestro consejo');
  });

  it('applyPreset persiste los overrides elegidos por el wizard', () => {
    clearFeatureOverrides();
    try {
      const preset = applyPreset('esencial');
      expect(preset?.id).toBe('esencial');
      // Esencial turns every non-core toggleable feature off.
      expect(getFeatureOverride('ab_testing')).toBe(false);
      expect(getFeatureOverride('video_generation')).toBe(false);
    } finally {
      clearFeatureOverrides();
    }
  });
});
