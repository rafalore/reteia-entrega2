import { AsyncLocalStorage } from 'async_hooks';

interface WhiteLabelStore {
  enabled: boolean;
}

const als = new AsyncLocalStorage<WhiteLabelStore>();

/**
 * Runs the given function inside an AsyncLocalStorage context with the
 * white-label flag set. Views and other synchronous helpers can then read
 * the flag via isWhiteLabelEnabled() without needing the Hono context.
 */
export function runWithWhiteLabel<T>(enabled: boolean, fn: () => T): T {
  return als.run({ enabled }, fn);
}

/**
 * Returns whether white-label mode is enabled for the current request.
 * Defaults to false when called outside a wrapped context.
 */
export function isWhiteLabelEnabled(): boolean {
  return als.getStore()?.enabled ?? false;
}
