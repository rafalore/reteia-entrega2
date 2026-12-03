/**
 * native-bridge.test.ts - Web-fallback behaviour for the Capacitor bridge.
 *
 * These tests run in Bun (web-like environment) so `isNative()` is false and
 * every helper must degrade gracefully instead of hitting a native plugin.
 */

import { describe, it, expect } from 'bun:test';
import {
  isNative,
  getPlatform,
  safeNativeCall,
  showSplashScreen,
  hideSplashScreen,
  shareContent,
  capturePhoto,
  registerPushNotifications,
  unregisterPushNotifications,
  setStatusBarBackground,
} from './native-bridge';
import { Style } from '@capacitor/status-bar';
import { setStatusBarStyle } from './native-bridge';

describe('native-bridge (web fallback)', () => {
  it('isNative() returns false on the test runtime', () => {
    expect(isNative()).toBe(false);
  });

  it('getPlatform() reports "web" on the test runtime', () => {
    expect(getPlatform()).toBe('web');
  });

  it('safeNativeCall returns the fallback when not native and never calls runner', async () => {
    let called = false;
    const value = await safeNativeCall(async () => { called = true; return 'native'; }, 'fallback');
    expect(value).toBe('fallback');
    expect(called).toBe(false);
  });

  it('showSplashScreen and hideSplashScreen resolve without throwing on web', async () => {
    await expect(showSplashScreen()).resolves.toBeUndefined();
    await expect(hideSplashScreen()).resolves.toBeUndefined();
  });

  it('setStatusBarStyle / setStatusBarBackground resolve without throwing on web', async () => {
    await expect(setStatusBarStyle(Style.Dark)).resolves.toBeUndefined();
    await expect(setStatusBarBackground('#000000')).resolves.toBeUndefined();
  });

  it('capturePhoto rejects on web with a clear message', async () => {
    await expect(capturePhoto()).rejects.toThrow(/native context/i);
  });

  it('registerPushNotifications resolves to null on web', async () => {
    const token = await registerPushNotifications();
    expect(token).toBeNull();
  });

  it('unregisterPushNotifications resolves without throwing on web', async () => {
    await expect(unregisterPushNotifications()).resolves.toBeUndefined();
  });

  it('shareContent falls back to clipboard when navigator.share is unavailable', async () => {
    const originalNav: any = (globalThis as any).navigator;
    let written = '';
    (globalThis as any).navigator = {
      clipboard: { writeText: async (t: string) => { written = t; } },
    };
    try {
      const ok = await shareContent({ url: 'https://reteia.local/share' });
      expect(ok).toBe(true);
      expect(written).toBe('https://reteia.local/share');
    } finally {
      (globalThis as any).navigator = originalNav;
    }
  });

  it('shareContent returns false when neither share nor clipboard are available', async () => {
    const originalNav: any = (globalThis as any).navigator;
    (globalThis as any).navigator = {};
    try {
      const ok = await shareContent({ text: 'hi' });
      expect(ok).toBe(false);
    } finally {
      (globalThis as any).navigator = originalNav;
    }
  });
});
