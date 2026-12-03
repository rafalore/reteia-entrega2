/**
 * @file provider-test.ts
 * @brief Per-provider ping for the admin UI "Test" buttons (F2 /admin/ai).
 *
 * @description
 * `resolveProvider(name)` rebuilds one provider's config straight from the
 * environment (catalog entry + `ASSISTANT_LLM_*` vars, or the Ollama family)
 * so the admin cards reflect the CURRENT env — including values just saved
 * through the UI in this same process. `pingProvider()` talks to that
 * provider's `/chat/completions` directly, bypassing the fallback chain, with
 * a 5-token ping and the provider's own timeout. Errors are truncated to 200
 * chars and the API key is NEVER copied into the error text (defensive
 * scrubbing on top of provider error bodies).
 *
 * Related files:
 *   - `config.ts`: LLM_PROVIDER_CATALOG + env readers.
 *   - `llm.ts`: the production cascade (routeChat) used for "Test full chain".
 *   - `admin-ui.ts`: providers tab buttons.
 */

import { LLM_PROVIDER_CATALOG, type LlmProviderConfig } from './config';

/** Result of one direct provider ping. */
export interface ProviderPingResult {
  ok: boolean;
  latencyMs: number;
  error?: string;
}

/** Fetch seam for tests (never mock.module). */
type FetchFn = typeof fetch;
let fetchImpl: FetchFn = fetch;
export function __setFetchForTest(fn?: FetchFn): void {
  fetchImpl = fn || fetch;
}

/** Scrub the key out of an arbitrary string (defense in depth). */
function scrub(text: string, apiKey: string): string {
  let out = text;
  if (apiKey) out = out.split(apiKey).join('••••');
  return out;
}

/**
 * resolveProvider - Build one provider's effective config from the current
 * environment: `<P>_DISABLED` is NOT honored here (a disabled provider can
 * still be probed), catalog defaults apply for model/endpoint/timeout.
 * Returns null for unknown names.
 */
export function resolveProvider(name: string): LlmProviderConfig | null {
  const key = name.trim().toLowerCase();
  const sharedTimeout = parseInt(process.env.ASSISTANT_LLM_TIMEOUT_MS || '', 10) || 30_000;
  const sharedTemperature = parseFloat(process.env.ASSISTANT_LLM_TEMPERATURE || '') || 0.4;
  const sharedMaxTokens = parseInt(process.env.ASSISTANT_LLM_MAX_TOKENS || '', 10) || 800;

  if (key === 'ollama') {
    return {
      name: 'ollama',
      kind: 'ollama',
      endpoint: (process.env.ASSISTANT_LLM_OLLAMA_ENDPOINT || process.env.OLLAMA_BASE_URL || 'http://192.168.200.2:11435').replace(/\/+$/, ''),
      apiKey: process.env.ASSISTANT_LLM_OLLAMA_API_KEY || '',
      model: process.env.ASSISTANT_LLM_OLLAMA_MODEL || 'qwen3:8b',
      priority: 0,
      timeoutMs: parseInt(process.env.ASSISTANT_LLM_OLLAMA_TIMEOUT_MS || '', 10) || 60_000,
      temperature: sharedTemperature,
      maxTokens: sharedMaxTokens,
    };
  }

  const entry = LLM_PROVIDER_CATALOG.find((e) => e.name === key);
  if (!entry) return null;
  const apiKey = process.env[`${entry.envPrefix}_API_KEY`] || '';
  const model = (process.env[`${entry.envPrefix}_MODEL`] || entry.defaultModel).trim();
  if (!apiKey || !model) return null; // nothing to probe without both
  return {
    name: entry.name,
    kind: 'openai_compatible',
    endpoint: (process.env[`${entry.envPrefix}_ENDPOINT`] || entry.endpoint).replace(/\/+$/, ''),
    apiKey,
    model,
    priority: 0,
    timeoutMs: parseInt(process.env[`${entry.envPrefix}_TIMEOUT_MS`] || '', 10) || sharedTimeout,
    temperature: sharedTemperature,
    maxTokens: sharedMaxTokens,
  };
}

/**
 * pingProvider - Minimal direct probe: POST /chat/completions (Ollama:
 * /v1/chat/completions) with `{max_tokens: 64, messages: [ping]}`. No
 * `response_format` — some providers (Groq) reject json_object prompts that
 * do not mention JSON, which would false-negative a connectivity test.
 * max_tokens must clear the reasoning budget of reasoning models (gpt-oss-20b
 * returns EMPTY content when truncated mid-reasoning), hence 64, not 5.
 */
export async function pingProvider(provider: LlmProviderConfig): Promise<ProviderPingResult> {
  const url = provider.kind === 'ollama'
    ? `${provider.endpoint}/v1/chat/completions`
    : `${provider.endpoint}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (provider.apiKey) headers['Authorization'] = `Bearer ${provider.apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(provider.timeoutMs, 30_000));
  const start = Date.now();
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: provider.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 64,
      }),
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      const body = scrub(await res.text().catch(() => ''), provider.apiKey);
      return { ok: false, latencyMs, error: `HTTP ${res.status}: ${body}`.slice(0, 200) };
    }
    const data: any = await res.json().catch(() => null);
    // Reasoning models answer in `reasoning` with empty `content` — the ping
    // must accept either, like the llm.ts cascade does.
    const message = data?.choices?.[0]?.message;
    const text = message?.content || message?.reasoning;
    if (typeof text !== 'string' || !text.trim()) {
      return { ok: false, latencyMs, error: 'Respuesta vacía del provider.' };
    }
    return { ok: true, latencyMs };
  } catch (err: any) {
    const message = scrub(err?.message || String(err), provider.apiKey);
    return { ok: false, latencyMs: Date.now() - start, error: message.slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}
