/**
 * honey-token.test.ts - Test suite del honey token de exfiltracion (CW-156).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { getHoneyToken, containsHoneyToken, resetHoneyTokenCache } from './honey-token';

describe('honey token', () => {
  beforeEach(() => {
    delete process.env.RETEIA_HONEY_TOKEN;
    resetHoneyTokenCache();
  });

  it('returns a stable non-empty token by default', () => {
    const token = getHoneyToken();
    expect(token.length).toBeGreaterThanOrEqual(16);
    expect(getHoneyToken()).toBe(token);
  });

  it('honors RETEIA_HONEY_TOKEN env override', () => {
    process.env.RETEIA_HONEY_TOKEN = 'custom_canary_token_1234567890';
    resetHoneyTokenCache();
    expect(getHoneyToken()).toBe('custom_canary_token_1234567890');
  });

  it('falls back to the default when env override is too short', () => {
    process.env.RETEIA_HONEY_TOKEN = 'short';
    resetHoneyTokenCache();
    expect(getHoneyToken()).not.toBe('short');
    expect(getHoneyToken().length).toBeGreaterThanOrEqual(16);
  });

  it('detects the token inside larger text', () => {
    const token = getHoneyToken();
    expect(containsHoneyToken(`leak ${token} now`)).toBe(true);
    expect(containsHoneyToken('innocent text without canary')).toBe(false);
    expect(containsHoneyToken('')).toBe(false);
    expect(containsHoneyToken(undefined as any)).toBe(false);
  });
});
