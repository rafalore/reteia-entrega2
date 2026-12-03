/**
 * modules.test.ts - Unit tests for the on/off module system.
 *
 * Covers the feature_overrides store, the license x override resolution in
 * hasFeature, preset application, and registry integrity.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterAll } from 'bun:test';
import {
  setFeatureOverride,
  getFeatureOverride,
  listFeatureOverrides,
  deleteFeatureOverride,
  clearFeatureOverrides,
} from './db';
import { hasFeature, licenseAllowsFeature, resetLicenseCache, setFeatureOverrideProvider } from './license';
import { getFeatureOverride as __dbGetFeatureOverride } from './db';
import {
  MODULE_GROUPS,
  MODULES_BY_FEATURE,
  CORE_MODULES,
  PRESETS,
  TOGGLEABLE_FEATURES,
  applyPreset,
} from './modules';
import { FEATURES } from './features';

describe('feature_overrides store', () => {
  beforeEach(() => {
    clearFeatureOverrides();
  });

  it('returns undefined when no override exists', () => {
    expect(getFeatureOverride('rss_feeds')).toBeUndefined();
  });

  it('persists and updates an override', () => {
    setFeatureOverride('rss_feeds', false);
    expect(getFeatureOverride('rss_feeds')).toBe(false);
    setFeatureOverride('rss_feeds', true);
    expect(getFeatureOverride('rss_feeds')).toBe(true);
    expect(listFeatureOverrides()).toHaveLength(1);
  });

  it('deletes a single override back to default', () => {
    setFeatureOverride('rss_feeds', false);
    deleteFeatureOverride('rss_feeds');
    expect(getFeatureOverride('rss_feeds')).toBeUndefined();
  });

  it('clears every override', () => {
    setFeatureOverride('rss_feeds', false);
    setFeatureOverride('campaigns', false);
    clearFeatureOverrides();
    expect(listFeatureOverrides()).toHaveLength(0);
  });
});

describe('hasFeature resolution (perpetual license x override)', () => {
  beforeEach(() => {
    // Hermetic: wire the db.ts override provider (a previous test file may have unplugged it).
    setFeatureOverrideProvider((feature: string) => __dbGetFeatureOverride(feature));
    resetLicenseCache();
    clearFeatureOverrides();
  });

  it('base features are ON by default', async () => {
    expect(await hasFeature('rss_feeds')).toBe(true);
  });

  it('a local override can turn a base feature OFF (Total plan, basics only)', async () => {
    setFeatureOverride('rss_feeds', false);
    expect(await hasFeature('rss_feeds')).toBe(false);
    deleteFeatureOverride('rss_feeds');
    expect(await hasFeature('rss_feeds')).toBe(true);
  });

  it('premium features are always allowed; a local ON override is a no-op and OFF still disables', async () => {
    // Without the license server every premium feature is allowed by default.
    expect(await licenseAllowsFeature('ads')).toBe(true);
    expect(await hasFeature('ads')).toBe(true);

    setFeatureOverride('ads', true);
    expect(await hasFeature('ads')).toBe(true);

    setFeatureOverride('ads', false);
    expect(await hasFeature('ads')).toBe(false);
  });
});

describe('presets', () => {
  beforeEach(() => {
    clearFeatureOverrides();
  });

  it('Esencial turns every toggleable module OFF', () => {
    applyPreset('esencial');
    for (const feature of TOGGLEABLE_FEATURES) {
      expect(getFeatureOverride(feature)).toBe(false);
    }
  });

  it('Estándar keeps its list ON (no override) and turns the rest OFF', () => {
    const preset = applyPreset('estandar')!;
    expect(preset.id).toBe('estandar');
    for (const feature of TOGGLEABLE_FEATURES) {
      if (preset.enabled.includes(feature)) {
        expect(getFeatureOverride(feature)).toBeUndefined();
      } else {
        expect(getFeatureOverride(feature)).toBe(false);
      }
    }
  });

  it('Total removes all overrides (everything back to license default)', () => {
    setFeatureOverride('rss_feeds', false);
    applyPreset('total');
    expect(listFeatureOverrides()).toHaveLength(0);
  });

  it('returns undefined for an unknown preset', () => {
    expect(applyPreset('no-existe')).toBeUndefined();
  });
});

describe('module registry integrity', () => {
  it('every toggleable feature belongs to exactly one group and is a known feature', () => {
    const known = new Set<string>(FEATURES);
    for (const feature of TOGGLEABLE_FEATURES) {
      expect(known.has(feature)).toBe(true);
      expect(MODULES_BY_FEATURE.has(feature)).toBe(true);
    }
    // No duplicates across groups.
    const all = MODULE_GROUPS.flatMap((g) => g.modules.map((m) => m.feature));
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(TOGGLEABLE_FEATURES.length);
  });

  it('every known feature is either toggleable or explicitly absent by design', () => {
    // Guard against adding a feature to features.ts and forgetting the registry.
    const registered = new Set(TOGGLEABLE_FEATURES);
    const unregistered = FEATURES.filter((f) => !registered.has(f as any));
    expect(unregistered).toEqual([]);
  });

  it('core modules are never present as toggleable', () => {
    const toggleable = new Set(TOGGLEABLE_FEATURES);
    for (const core of CORE_MODULES) {
      expect(toggleable.has(core.id as any)).toBe(false);
    }
  });

  it('presets only reference valid toggleable features', () => {
    const toggleable = new Set<string>(TOGGLEABLE_FEATURES);
    for (const preset of PRESETS) {
      for (const feature of preset.enabled) {
        expect(toggleable.has(feature)).toBe(true);
      }
    }
  });
});

// Leave no override behind (a module left OFF here would 403 later test files).
afterAll(() => clearFeatureOverrides());
