/**
 * license.test.ts - Unit tests for the local license resolution module.
 *
 * The external license-server system was removed: license.ts now resolves
 * against a perpetual local state (every feature allowed, every limit
 * unlimited, status always active/owner). These tests pin that contract.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, afterAll } from 'bun:test';
import {
  getLicenseStatus,
  invalidateLicenseCache,
  resetLicenseCache,
  licenseAllowsFeature,
  licenseAllowsFeatureSync,
  hasFeature,
  hasFeatureSync,
  checkLimit,
  enforceLimit,
  enforceLimitSync,
  getLicenseLimitsSync,
  getPlanUsage,
  getInstanceId,
  setFeatureOverrideProvider,
} from './license';

/**
 * License module - Perpetual local state.
 *
 * Every feature is allowed, every numeric limit is unlimited and the status
 * is always active/owner. Local overrides (wired by db.ts via
 * setFeatureOverrideProvider) can only turn a module OFF, never ON.
 */
describe('License module', () => {
  beforeEach(() => {
    process.env.INSTANCE_ID = `instance-test-${Math.random().toString(36).slice(2)}`;
    setFeatureOverrideProvider(undefined);
  });

  afterEach(() => {
    setFeatureOverrideProvider(undefined);
  });

  // Re-wire the db.ts provider for later test files (this suite unplugs the shared global).
  afterAll(async () => {
    const { getFeatureOverride } = await import('./db');
    setFeatureOverrideProvider((feature: string) => getFeatureOverride(feature));
  });

  /**
   * reports a perpetual active/owner status with no limits or expiry.
   */
  it('getLicenseStatus devuelve siempre un estado activo/owner sin límites', async () => {
    const status = await getLicenseStatus();
    expect(status.valid).toBe(true);
    expect(status.status).toBe('active');
    expect(status.tier).toBe('owner');
    expect(status.expiresAt).toBeNull();
    expect(status.limits).toEqual({});
    expect(status.features.length).toBeGreaterThan(0);
    expect(status.features).toContain('ads');
    expect(status.features).toContain('white_label');
  });

  /**
   * cache invalidation is a no-op and keeps the perpetual status.
   */
  it('invalidateLicenseCache y resetLicenseCache son no-op', async () => {
    invalidateLicenseCache();
    resetLicenseCache();
    const status = await getLicenseStatus();
    expect(status.valid).toBe(true);
    expect(status.status).toBe('active');
  });

  /**
   * pure license-level checks always allow every feature.
   */
  it('licenseAllowsFeature permite todo, con y sin override local', async () => {
    expect(await licenseAllowsFeature('ads')).toBe(true);
    expect(licenseAllowsFeatureSync('cualquier_cosa')).toBe(true);

    setFeatureOverrideProvider(() => false);
    expect(await licenseAllowsFeature('ads')).toBe(true);
  });

  /**
   * hasFeature respects a local OFF override but treats ON as a no-op.
   */
  it('hasFeature respeta override OFF local; override ON es no-op', async () => {
    expect(await hasFeature('ads')).toBe(true);
    expect(hasFeatureSync('ads')).toBe(true);

    setFeatureOverrideProvider((feature) => (feature === 'ads' ? false : undefined));
    expect(await hasFeature('ads')).toBe(false);
    expect(hasFeatureSync('ads')).toBe(false);
    expect(await hasFeature('video_generation')).toBe(true);

    setFeatureOverrideProvider(() => true);
    expect(await hasFeature('ads')).toBe(true);
  });

  /**
   * numeric limits no longer exist, so checkLimit always allows.
   */
  it('checkLimit siempre permite cualquier valor', async () => {
    expect(await checkLimit('social_accounts', 0)).toBe(true);
    expect(await checkLimit('social_accounts', 999999)).toBe(true);
    expect(await checkLimit('inexistent_limit', 1)).toBe(true);
  });

  /**
   * enforceLimit (sync and async) always reports allowed without a limit.
   */
  it('enforceLimit siempre devuelve allowed sin límite', async () => {
    const asyncResult = await enforceLimit('social_accounts', 42);
    expect(asyncResult.allowed).toBe(true);
    expect(asyncResult.current).toBe(42);
    expect(asyncResult.limit).toBeUndefined();

    const syncResult = enforceLimitSync('posts_per_month', 7);
    expect(syncResult.allowed).toBe(true);
    expect(syncResult.current).toBe(7);
  });

  /**
   * getLicenseLimitsSync reports no limits at all.
   */
  it('getLicenseLimitsSync devuelve un mapa vacío', () => {
    expect(getLicenseLimitsSync()).toEqual({});
  });

  /**
   * getPlanUsage reports current usage with null (unlimited) limits.
   */
  it('getPlanUsage reporta uso actual con límites null', async () => {
    const usage = await getPlanUsage();
    for (const key of [
      'social_accounts',
      'team_members',
      'posts_per_month',
      'image_generations_per_month',
      'video_renders_per_month',
      'storage_mb',
    ]) {
      expect(usage[key]).toBeDefined();
      expect(usage[key].limit).toBeNull();
      expect(usage[key].allowed).toBe(true);
      expect(typeof usage[key].current).toBe('number');
    }
  });

  /**
   * getInstanceId returns the env instance id when set.
   */
  it('getInstanceId devuelve el INSTANCE_ID del entorno', () => {
    const expected = process.env.INSTANCE_ID;
    expect(expected).toBeDefined();
    expect(getInstanceId()).toBe(expected!);
  });
});
