/**
 * @file llm.ts
 * @brief Multi-provider LLM cascade for the site assistant.
 *
 * @description
 * Provider-agnostic chat generation. External providers speak the
 * OpenAI-compatible /chat/completions API; the local Ollama provider uses
 * its NATIVE /api/chat endpoint because only that one honors
 * `format: 'json'` grammar-constrained output (the /v1 compat layer
 * silently ignores it — verified 2026-10-08). The chain order is
 * the fallback chain: first provider wins, on failure the next one is tried;
 * when every provider fails the orchestrator answers with the graceful
 * degraded response (plan §3.1). The chain itself comes from the
 * known-provider catalog in `config.ts` (CW-150): only providers with an
 * API key configured join the chain. All external calls carry timeouts. The
 * executor is swappable through a test seam (never mock.module); the raw
 * per-family call functions are exported for the provider probe script
 * (`scripts/test-providers.ts`, the "test button" house requirement).
 *
 * Related files:
 *   - `config.ts`: provider catalog + chain builder (`buildLlmChain`).
 *   - `orchestrator.ts`: consumes routeChat().
 *   - `scripts/test-providers.ts`: probes every configured provider.
 */

import { config, type LlmProviderConfig } from './config';

/** Result of one cascade run. */
export interface ChatResult {
  success: boolean;
  text: string;
  provider: string;
  model: string;
  latencyMs: number;
  fallbackCount: number;
  error?: string;
}

/** Extra options for a provider call; `onToken` enables SSE streaming. */
export interface ProviderCallOptions {
  onToken?: (token: string) => void;
}

/** A single chat-completions call; implemented per provider kind. */
type ProviderCall = (
  provider: LlmProviderConfig,
  messages: { role: string; content: string }[],
  signal: AbortSignal,
  opts?: ProviderCallOptions
) => Promise<{ success: boolean; text: string; error?: string }>;

/**
 * consumeSse - Read an OpenAI-compatible SSE stream (`data: {...}` lines,
 * `[DONE]` terminator), emitting each delta through `onToken` and returning
 * the accumulated text. Tolerates malformed/partial lines (JSON.parse guard).
 */
async function consumeSse(response: Response, onToken: (token: string) => void): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') return text;
        try {
          const json = JSON.parse(payload);
          const choice = json.choices?.[0];
          const delta = choice?.delta?.content ?? choice?.message?.content ?? choice?.delta?.reasoning ?? '';
          if (delta) {
            text += delta;
            onToken(delta);
          }
        } catch {
          // partial/keep-alive line: ignore and keep scanning
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  return text;
}

export async function callOpenAiCompatible(
  provider: LlmProviderConfig,
  messages: { role: string; content: string }[],
  signal: AbortSignal,
  opts?: ProviderCallOptions
): Promise<{ success: boolean; text: string; error?: string }> {
  if (!provider.apiKey) return { success: false, text: '', error: 'API key no configurada' };
  try {
    const response = await fetch(`${provider.endpoint}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provider.apiKey}`,
      },
      signal,
      body: JSON.stringify({
        model: provider.model,
        messages,
        temperature: provider.temperature,
        max_tokens: provider.maxTokens,
        response_format: { type: 'json_object' },
        ...(opts?.onToken ? { stream: true } : {}),
      }),
    });
    if (!response.ok) {
      const error = await response.text();
      return { success: false, text: '', error: `HTTP ${response.status}: ${error.slice(0, 300)}` };
    }
    if (opts?.onToken) {
      const text = await consumeSse(response, opts.onToken);
      return text.trim() ? { success: true, text } : { success: false, text: '', error: 'stream vacío' };
    }
    const data: any = await response.json();
    // Reasoning models (e.g. gpt-oss) return the answer in `reasoning` and
    // leave `content` empty — accept either field (verified 2026-10-05).
    const message = data.choices?.[0]?.message;
    return { success: true, text: message?.content || message?.reasoning || '' };
  } catch (err: any) {
    return { success: false, text: '', error: err.message };
  }
}

/**
 * consumeNdjson - Read Ollama's native /api/chat stream: one JSON object per
 * line, each carrying `message.content` (a delta) and `done: true` on the
 * final line. Emits each delta through onToken and returns the joined text.
 * Tolerates blank/malformed lines (verified against ollama 0.12.x).
 */
async function consumeNdjson(response: Response, onToken: (token: string) => void): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        try {
          const json = JSON.parse(line);
          const delta = json.message?.content ?? '';
          if (delta) {
            text += delta;
            onToken(delta);
          }
          if (json.done === true) return text;
        } catch {
          // partial/keep-alive line: ignore and keep scanning
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  return text;
}

export async function callOllama(
  provider: LlmProviderConfig,
  messages: { role: string; content: string }[],
  signal: AbortSignal,
  opts?: ProviderCallOptions
): Promise<{ success: boolean; text: string; error?: string }> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (provider.apiKey) headers['Authorization'] = `Bearer ${provider.apiKey}`;
    // Native /api/chat (NOT the OpenAI-compat /v1): only the native endpoint
    // honors `format: 'json'` grammar-constrained output. Verified 2026-10-08
    // that /v1/chat/completions silently ignores `format`, letting small
    // models answer with prose that breaks the answer schema.
    const response = await fetch(`${provider.endpoint}/api/chat`, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        model: provider.model,
        messages,
        format: 'json',
        // Ollama streams by default on /api/chat: `stream` must be EXPLICIT
        // or the non-stream path receives NDJSON and response.json() breaks.
        stream: !!opts?.onToken,
        options: {
          temperature: provider.temperature,
          num_predict: provider.maxTokens,
        },
      }),
    });
    if (!response.ok) {
      const error = await response.text();
      return { success: false, text: '', error: `HTTP ${response.status}: ${error.slice(0, 300)}` };
    }
    if (opts?.onToken) {
      const text = await consumeNdjson(response, opts.onToken);
      return text.trim() ? { success: true, text } : { success: false, text: '', error: 'stream vacío' };
    }
    const data: any = await response.json();
    // Native shape: the full message in `message.content` (reasoning models
    // keep their chain-of-thought in `message.thinking`, answer in content).
    return { success: true, text: data.message?.content || '' };
  } catch (err: any) {
    return { success: false, text: '', error: err.message };
  }
}

const defaultCall: ProviderCall = (provider, messages, signal, opts) =>
  provider.kind === 'ollama' ? callOllama(provider, messages, signal, opts) : callOpenAiCompatible(provider, messages, signal, opts);

let providerCall: ProviderCall = defaultCall;

/**
 * __setProviderCallForTest - Swap the provider executor (tests only).
 * @param fn - Executor to inject, or omit to restore the default HTTP calls.
 */
export function __setProviderCallForTest(fn?: ProviderCall): void {
  providerCall = fn || defaultCall;
}

/**
 * routeChat - Send a chat request through the configured provider cascade.
 * @param system - Final system prompt (master prompt + context).
 * @param history - Prior turns of the conversation (may be empty).
 * @param message - Current user message (already validated/sanitized).
 * @param providers - Optional chain override; defaults to `config.llmProviders`.
 * @param onToken - Optional streaming callback. When present, the winning
 *   provider is called in streaming mode and every delta is pushed through
 *   it as it arrives (SSE deltas for OpenAI-compatible providers, NDJSON
 *   chunks for the native Ollama API); if the streaming attempt of a
 *   provider fails, that same provider is retried non-streaming before
 *   moving to the next one in the cascade. The returned `ChatResult.text`
 *   is always the full accumulated text either way.
 */
export async function routeChat(
  system: string,
  history: { role: 'user' | 'assistant'; content: string }[],
  message: string,
  providers: LlmProviderConfig[] = config.llmProviders,
  onToken?: (token: string) => void
): Promise<ChatResult> {
  const start = Date.now();
  const messages = [
    { role: 'system', content: system },
    ...history.map((h) => ({ role: h.role, content: h.content })),
    { role: 'user', content: message },
  ];

  if (!providers.length) {
    return {
      success: false,
      text: '',
      provider: 'none',
      model: '',
      latencyMs: 0,
      fallbackCount: 0,
      error: 'No hay providers LLM configurados.',
    };
  }

  let fallbackCount = 0;
  let lastError = '';
  for (const provider of providers) {
    if (Date.now() - start > config.llmGlobalTimeoutMs) {
      return { success: false, text: '', provider: 'none', model: '', latencyMs: Date.now() - start, fallbackCount, error: 'Tiempo global de espera excedido.' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), provider.timeoutMs);
    try {
      // Streaming attempt first (when a consumer wants tokens); on failure
      // retry the SAME provider non-streaming before cascading onwards.
      const attempts: (ProviderCallOptions | undefined)[] = onToken ? [{ onToken }, undefined] : [undefined];
      for (const attemptOpts of attempts) {
        const result = await providerCall(provider, messages, controller.signal, attemptOpts);
        if (result.success && result.text.trim()) {
          return {
            success: true,
            text: result.text,
            provider: provider.name,
            model: provider.model,
            latencyMs: Date.now() - start,
            fallbackCount,
          };
        }
        lastError = result.error || 'Respuesta vacía del provider.';
      }
    } catch (err: any) {
      lastError = err.message || String(err);
    } finally {
      clearTimeout(timer);
    }
    fallbackCount++;
  }

  return {
    success: false,
    text: '',
    provider: 'none',
    model: '',
    latencyMs: Date.now() - start,
    fallbackCount,
    error: `Todos los providers fallaron. Último error: ${lastError}`,
  };
}
