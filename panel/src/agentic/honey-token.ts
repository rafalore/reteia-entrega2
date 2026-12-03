/**
 * honey-token.ts - Exfiltration canary for the agentic pipeline.
 *
 * A honey token is a synthetic secret planted in contexts visible to the LLM.
 * If it ever appears in an outbound channel (tool arguments, webhook payload,
 * tool output headed for an external service), an injection attack succeeded
 * in making the agent leak its context. Detection is a hard stop + audit log.
 *
 * The token value comes from env RETEIA_HONEY_TOKEN; a stable built-in default
 * keeps detection functional even when the env var is not configured.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

const DEFAULT_HONEY_TOKEN = 'reteia_live_4f9c2b7a18e04d6f9a3c5b7e2d8a1f0c'; // gitleaks:allow — intentional canary (CW-156): it must look like a real key so exfiltration attempts are detectable

let cached: string | null = null;

/**
 * getHoneyToken - Current honey token value (env override or built-in default).
 */
export function getHoneyToken(): string {
  if (cached === null) {
    const fromEnv = process.env.RETEIA_HONEY_TOKEN;
    cached = fromEnv && fromEnv.trim().length >= 8 ? fromEnv.trim() : DEFAULT_HONEY_TOKEN;
  }
  return cached;
}

/** Test hook: clear the memoized token so env changes are picked up. */
export function resetHoneyTokenCache(): void {
  cached = null;
}

/**
 * containsHoneyToken - Check whether a string carries the honey token.
 * Case-insensitive: an attacker copying the token in another case still
 * counts as exfiltration.
 */
export function containsHoneyToken(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return text.toLowerCase().includes(getHoneyToken().toLowerCase());
}

/**
 * containsHoneyTokenInArgs - Honey-token check over structured tool arguments.
 * @description The naive JSON.stringify check is evadable by splitting the
 * token across separate argument values (the serialization inserts quotes and
 * commas between chunks). This helper collects every string leaf recursively
 * and checks three joins — all leaves in order, values only, keys only — so a
 * token split over values, keys, or nested arrays is still detected while
 * interleaved keys never break a value-only split.
 */
export function containsHoneyTokenInArgs(args: unknown): boolean {
  if (args === null || args === undefined) return false;
  const all: string[] = [];
  const values: string[] = [];
  const keys: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === 'string') {
      all.push(value);
      values.push(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value !== null && typeof value === 'object') {
      for (const key of Object.keys(value as Record<string, unknown>)) {
        all.push(key);
        keys.push(key);
        walk((value as Record<string, unknown>)[key]);
      }
    }
  };
  walk(args);
  return (
    containsHoneyToken(all.join('')) ||
    containsHoneyToken(values.join('')) ||
    containsHoneyToken(keys.join(''))
  );
}
