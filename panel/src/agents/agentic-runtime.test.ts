/**
 * agentic-runtime.test.ts - Test suite del feature flag `agentic_runtime` (CW-90, slice 3).
 *
 * Cubre la semantica opt-in estricta del runtime agentico v2: default OFF real
 * (a diferencia del resto de los modulos, default ON salvo override), registro
 * en el catalogo de modulos (grupo IA, premium) y las garantias de que ningun
 * preset lo prende sin una activacion explicita.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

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

import { setFeatureOverride, deleteFeatureOverride } from '../db';
import { FEATURES, FEATURES_PREMIUM } from '../features';
import {
  MODULE_GROUPS,
  MODULES_BY_FEATURE,
  TOGGLEABLE_FEATURES,
  PRESETS,
  applyPreset,
} from '../modules';
import { isAgenticRuntimeEnabled } from './runtime-feature';

/**
 * Limpia el override del flag para no contaminar otros tests.
 */
function cleanFlag(): void {
  deleteFeatureOverride('agentic_runtime');
}

/**
 * Feature flag agentic_runtime (CW-90 slice 3).
 */
describe('Feature flag agentic_runtime', () => {
  beforeEach(() => {
    cleanFlag();
  });

  afterEach(() => {
    cleanFlag();
  });

  /**
   * it - Sin override, el flag esta apagado (default OFF real).
   */
  it('default OFF: sin override el runtime esta deshabilitado', () => {
    expect(isAgenticRuntimeEnabled()).toBe(false);
    expect(isAgenticRuntimeEnabled('tenant-x')).toBe(false);
    expect(isAgenticRuntimeEnabled('tenant-x', 7)).toBe(false);
  });

  /**
   * it - Override explicito ON lo prende; OFF lo apaga; borrarlo vuelve a OFF.
   */
  it('override: ON explicito lo habilita, OFF lo deshabilita y borrarlo vuelve a OFF', () => {
    setFeatureOverride('agentic_runtime', true);
    expect(isAgenticRuntimeEnabled()).toBe(true);

    setFeatureOverride('agentic_runtime', false);
    expect(isAgenticRuntimeEnabled()).toBe(false);

    deleteFeatureOverride('agentic_runtime');
    expect(isAgenticRuntimeEnabled()).toBe(false);
  });

  /**
   * it - El flag esta declarado como feature premium y es toggleable.
   */
  it('registro: figura en FEATURES_PREMIUM y en el catalogo de modulos (grupo IA, premium)', () => {
    expect(FEATURES).toContain('agentic_runtime');
    expect(FEATURES_PREMIUM).toContain('agentic_runtime');

    const mod = MODULES_BY_FEATURE.get('agentic_runtime');
    expect(mod).toBeDefined();
    expect(mod!.premium).toBe(true);
    expect(mod!.label.length).toBeGreaterThan(0);
    expect(mod!.description.length).toBeGreaterThan(0);

    const iaGroup = MODULE_GROUPS.find((g) => g.id === 'ia');
    expect(iaGroup).toBeDefined();
    expect(iaGroup!.modules.some((m) => m.feature === 'agentic_runtime')).toBe(true);

    expect(TOGGLEABLE_FEATURES).toContain('agentic_runtime');
  });

  /**
   * it - Ningun preset de tamano lo incluye: queda OFF hasta activacion explicita.
   */
  it('presets: esencial/estandar/avanzado no lo prenden; applyPreset deja el flag en OFF', () => {
    for (const preset of PRESETS) {
      if (preset.id === 'total') continue; // "Total" lista todo lo toggleable por definicion.
      expect(preset.enabled).not.toContain('agentic_runtime');
    }

    // Aplicar cualquier preset nunca lo prende: sin override explicito
    // (applyPreset borra overrides de los modulos de su lista) el flag sigue OFF.
    for (const preset of PRESETS) {
      applyPreset(preset.id);
      expect(isAgenticRuntimeEnabled()).toBe(false);
    }
  });
});
