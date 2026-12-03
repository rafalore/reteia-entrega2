/**
 * native-bridge.ts - Safe Capacitor plugin helpers with web fallbacks.
 *
 * This module wraps the Capacitor plugins used by the Reteia panel so the same
 * UI code can run inside the native wrapper and in a normal browser/PWA. When
 * Capacitor is not available, every helper degrades gracefully to a web API or
 * a no-op instead of throwing.
 */

import { Capacitor } from '@capacitor/core';
import { CameraResultType, CameraSource } from '@capacitor/camera';
import { Style } from '@capacitor/status-bar';

/** True when the code is running inside a Capacitor Android or iOS shell. */
export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

/** Returns the active Capacitor platform name: 'ios', 'android', or 'web'. */
export function getPlatform(): 'ios' | 'android' | 'web' {
  return Capacitor.getPlatform() as 'ios' | 'android' | 'web';
}

/**
 * Helper that runs a Capacitor plugin method only when running natively.
 * On web it immediately resolves to the provided fallback value.
 */
export async function safeNativeCall<T>(
  runner: () => Promise<T>,
  fallback: T,
  label = 'native call',
): Promise<T> {
  if (!isNative()) {
    return fallback;
  }
  try {
    return await runner();
  } catch (err) {
    console.warn(`[native-bridge] ${label} failed:`, err);
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Splash screen
// ---------------------------------------------------------------------------

/** Show the native splash screen (no-op on web). */
export async function showSplashScreen(): Promise<void> {
  if (!isNative()) return;
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.show();
  } catch (err) {
    console.warn('[native-bridge] SplashScreen.show failed:', err);
  }
}

/** Hide the native splash screen (no-op on web). */
export async function hideSplashScreen(): Promise<void> {
  if (!isNative()) return;
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide();
  } catch (err) {
    console.warn('[native-bridge] SplashScreen.hide failed:', err);
  }
}

// ---------------------------------------------------------------------------
// Status bar
// ---------------------------------------------------------------------------

/** Set the native status bar style (no-op on web). */
export async function setStatusBarStyle(style: Style): Promise<void> {
  if (!isNative()) return;
  try {
    const { StatusBar } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style });
  } catch (err) {
    console.warn('[native-bridge] StatusBar.setStyle failed:', err);
  }
}

/** Set the native status bar background color (no-op on web). */
export async function setStatusBarBackground(color: string): Promise<void> {
  if (!isNative()) return;
  try {
    const { StatusBar } = await import('@capacitor/status-bar');
    await StatusBar.setBackgroundColor({ color });
  } catch (err) {
    console.warn('[native-bridge] StatusBar.setBackgroundColor failed:', err);
  }
}

// ---------------------------------------------------------------------------
// Share
// ---------------------------------------------------------------------------

export interface ShareOptions {
  title?: string;
  text?: string;
  url?: string;
}

/**
 * Share content using the native share sheet, falling back to the Web Share API
 * when running in a browser that supports it.
 */
export async function shareContent(options: ShareOptions): Promise<boolean> {
  if (isNative()) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share(options);
      return true;
    } catch (err) {
      console.warn('[native-bridge] Share.share failed:', err);
      return false;
    }
  }

  if (navigator.share) {
    try {
      await navigator.share(options);
      return true;
    } catch {
      return false;
    }
  }

  // Final fallback: copy the URL to the clipboard if available.
  if (options.url && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(options.url);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

export interface CameraPhoto {
  base64String?: string;
  webPath?: string;
  path?: string;
  format: string;
}

export interface CameraOptions {
  quality?: number;
  allowEditing?: boolean;
  resultType?: 'base64' | 'uri' | 'dataUrl';
  source?: 'camera' | 'photos' | 'prompt';
}

/**
 * Capture or pick a photo. On native this uses the Capacitor Camera plugin.
 * On web it returns a rejected promise so the caller can fall back to a regular
 * HTML file input.
 */
export async function capturePhoto(options: CameraOptions = {}): Promise<CameraPhoto> {
  if (!isNative()) {
    throw new Error('Camera requires native context; use a file input on web.');
  }

  const { Camera } = await import('@capacitor/camera');
  const source = options.source === 'camera'
    ? CameraSource.Camera
    : options.source === 'photos'
      ? CameraSource.Photos
      : CameraSource.Prompt;

  const resultType = options.resultType === 'base64'
    ? CameraResultType.Base64
    : options.resultType === 'dataUrl'
      ? CameraResultType.DataUrl
      : CameraResultType.Uri;

  const result = await Camera.getPhoto({
    quality: options.quality ?? 90,
    allowEditing: options.allowEditing ?? false,
    resultType,
    source,
  });

  return {
    base64String: result.base64String,
    webPath: result.webPath,
    path: result.path,
    format: result.format,
  };
}

// ---------------------------------------------------------------------------
// Push notifications
// ---------------------------------------------------------------------------

export interface PushToken {
  value: string;
}

/**
 * Register for push notifications on native. On web this resolves to null and
 * the panel should rely on its own web-push flow instead.
 */
export async function registerPushNotifications(): Promise<PushToken | null> {
  if (!isNative()) return null;

  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const { receive } = await PushNotifications.requestPermissions();
    if (receive !== 'granted') {
      return null;
    }

    await PushNotifications.register();

    return new Promise<PushToken | null>((resolve) => {
      const listener = (token: { value: string }) => {
        PushNotifications.removeAllListeners().catch(() => undefined);
        resolve({ value: token.value });
      };
      PushNotifications.addListener('registration', listener).catch(() => {
        PushNotifications.removeAllListeners().catch(() => undefined);
        resolve(null);
      });

      // Timeout in case the native event never fires.
      setTimeout(() => {
        PushNotifications.removeAllListeners().catch(() => undefined);
        resolve(null);
      }, 10000);
    });
  } catch (err) {
    console.warn('[native-bridge] PushNotifications registration failed:', err);
    return null;
  }
}

/** Remove all push notification listeners (safe to call on web, no-op there). */
export async function unregisterPushNotifications(): Promise<void> {
  if (!isNative()) return;
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    await PushNotifications.removeAllListeners();
  } catch (err) {
    console.warn('[native-bridge] PushNotifications.removeAllListeners failed:', err);
  }
}
