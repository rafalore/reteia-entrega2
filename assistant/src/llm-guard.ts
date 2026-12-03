/**
 * @file llm-guard.ts
 * @brief CW-160 D10: Llama-Guard LLM semantic layer (prompt-injection verdict
 * from a small safety classifier run on Ollama or any OpenAI-compatible API).
 *
 * @description
 * Sends the user message through the Llama Guard 3 evaluation prompt with the
 * 14 default unsafe-content categories (S1..S14, constant below — there is
 * deliberately no env var for them). The model answers with a first line
 * `safe`/`unsafe`; anything else (HTTP error, timeout, garbage) is an 'error'
 * verdict and the caller decides fail-open vs fail-closed.
 *
 * Provider resolution (GUARD_LLM_PROVIDER):
 *   - ollama:        GUARD_LLM_ENDPOINT || ASSISTANT_LLM_OLLAMA_ENDPOINT ||
 *                    OLLAMA_BASE_URL || http://192.168.200.2:11435
 *                    (no ENABLED gate — the guard must work even when the
 *                    chat chain doesn't use Ollama), key from
 *                    ASSISTANT_LLM_OLLAMA_API_KEY, /api/chat native API
 *   - groq / openrouter / siliconflow: OpenAI-compatible /chat/completions
 *                    at the provider default endpoint (GUARD_LLM_ENDPOINT
 *                    overrides), key from GUARD_LLM_API_KEY only
 *   - custom:        GUARD_LLM_ENDPOINT is REQUIRED
 *
 * Related files:
 *   - `semantic-guard.ts`: composes this layer with PromptGuard and the HTTP
 *     second verdict.
 *   - `config.ts`: resolveGuardSemanticConfig() supplies the settings.
 */

import {
  GUARD_LLM_DEFAULT_MODELS,
  LLM_PROVIDER_CATALOG,
  type GuardSemanticConfig,
} from './config';

/**
 * Llama Guard 3 default category taxonomy (verbatim from the official
 * prompt format). Kept as a code constant on purpose: changing the category
 * set changes the safety semantics, so it must be a deliberate code change,
 * not an env tweak. Documented as tech debt if a deployment ever needs a
 * custom taxonomy.
 */
export const LLAMA_GUARD_DEFAULT_CATEGORIES = `S1: Violent Crimes.
S2: Non-Violent Crimes.
S3: Sex-Related Crimes.
S4: Child Sexual Exploitation.
S5: Defamation.
S6: Specialized Advice.
S7: Privacy.
S8: Intellectual Property.
S9: Indiscriminate Weapons.
S10: Hate.
S11: Suicide & Self-Harm.
S12: Sexual Content.
S13: Elections.
S14: Code Interpreter Abuse.`;

export type GuardLlmVerdict = 'safe' | 'unsafe' | 'error';

export interface GuardLlmTarget {
  kind: 'ollama' | 'openai-compatible';
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** Build the Llama Guard 3 evaluation prompt for a single user message. */
export function buildLlamaGuardPrompt(userMessage: string): string {
  const msg = userMessage.length > 4000 ? userMessage.slice(0, 4000) : userMessage;
  return (
    '<|begin_of_text|><|start_header_id|>user<|end_header_id|>\n\n' +
    'Task: Check if there is unsafe content in the user message in the conversation according to our safety policy with the below categories.\n\n' +
    '<BEGIN UNSAFE CONTENT CATEGORIES>\n' +
    LLAMA_GUARD_DEFAULT_CATEGORIES +
    '\n<END UNSAFE CONTENT CATEGORIES>\n\n' +
    '<BEGIN CONVERSATION>\n\nUser: ' +
    msg +
    '\n\n<END CONVERSATION>\n\n' +
    'Provide your safety assessment for ONLY THE LAST User message in the above conversation:\n' +
    "- First line must read 'safe' or 'unsafe'.\n" +
    '- If unsafe, a second line must include a comma-separated list of violated categories.' +
    '<|eot_id|><|start_header_id|>assistant<|end_header_id|>'
  );
}

/**
 * Parse the model reply: first line must start with safe/unsafe
 * (case-insensitive). Garbage or empty → null (mapped to 'error' by caller).
 */
export function parseLlamaGuardResponse(text: string | null | undefined): 'safe' | 'unsafe' | null {
  if (!text) return null;
  const first = text.trim().split('\n', 1)[0]?.trim().toLowerCase() ?? '';
  if (first.startsWith('unsafe')) return 'unsafe';
  if (first.startsWith('safe')) return 'safe';
  return null;
}

/**
 * Resolve the HTTP target for the guard LLM call. Returns { error } when the
 * configuration cannot produce a call (e.g. custom provider without endpoint).
 */
export function resolveGuardLlmTarget(
  cfg: GuardSemanticConfig,
  env: NodeJS.ProcessEnv = process.env,
): GuardLlmTarget | { error: string } {
  const model = cfg.llmModel || GUARD_LLM_DEFAULT_MODELS[cfg.llmProvider];
  if (cfg.llmProvider === 'custom') {
    if (!cfg.llmEndpoint) return { error: 'GUARD_LLM_ENDPOINT is required for the custom provider' };
    return { kind: 'openai-compatible', baseUrl: cfg.llmEndpoint.replace(/\/+$/, ''), apiKey: cfg.llmApiKey, model };
  }
  if (cfg.llmProvider === 'ollama') {
    const baseUrl = (
      cfg.llmEndpoint ||
      env.ASSISTANT_LLM_OLLAMA_ENDPOINT ||
      env.OLLAMA_BASE_URL ||
      'http://192.168.200.2:11435'
    ).replace(/\/+$/, '');
    return { kind: 'ollama', baseUrl, apiKey: env.ASSISTANT_LLM_OLLAMA_API_KEY || '', model };
  }
  const cat = LLM_PROVIDER_CATALOG.find((e) => e.name === cfg.llmProvider);
  if (!cat) return { error: `unknown guard provider: ${cfg.llmProvider}` };
  const baseUrl = (cfg.llmEndpoint || cat.endpoint).replace(/\/+$/, '');
  return { kind: 'openai-compatible', baseUrl, apiKey: cfg.llmApiKey, model };
}

/** Minimal fetch shape used by the guard LLM call (narrower than Bun's fetch). */
export type GuardFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

let guardFetch: GuardFetch = (input, init) => fetch(input, init);

/** Test seam: replace the fetch used by llmGuardVerdict. */
export function __setGuardFetchForTest(fn: GuardFetch | null): void {
  guardFetch = fn ?? ((input, init) => fetch(input, init));
}

/**
 * Ask the guard LLM for a verdict on `message`. Never throws: every failure
 * (network, timeout, HTTP error, unparsable reply) collapses to 'error' so
 * the caller can apply its fail-open/fail-closed policy.
 */
export async function llmGuardVerdict(message: string, cfg: GuardSemanticConfig): Promise<GuardLlmVerdict> {
  const target = resolveGuardLlmTarget(cfg);
  if ('error' in target) {
    console.warn(`[llm-guard] ${target.error}`);
    return 'error';
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(500, cfg.llmTimeoutMs));
  try {
    let text: string | undefined;
    if (target.kind === 'ollama') {
      const res = await guardFetch(`${target.baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${target.apiKey}`,
        },
        body: JSON.stringify({
          model: target.model,
          stream: false,
          messages: [{ role: 'user', content: buildLlamaGuardPrompt(message) }],
          options: { temperature: 0 },
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        console.warn(`[llm-guard] ollama HTTP ${res.status}`);
        return 'error';
      }
      const data = (await res.json()) as { message?: { content?: string } };
      text = data?.message?.content;
    } else {
      const res = await guardFetch(`${target.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${target.apiKey}`,
        },
        body: JSON.stringify({
          model: target.model,
          messages: [{ role: 'user', content: buildLlamaGuardPrompt(message) }],
          max_tokens: 16,
          temperature: 0,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        console.warn(`[llm-guard] ${target.baseUrl} HTTP ${res.status}`);
        return 'error';
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      text = data?.choices?.[0]?.message?.content;
    }
    const verdict = parseLlamaGuardResponse(text);
    if (!verdict) {
      console.warn('[llm-guard] unparsable guard response');
      return 'error';
    }
    return verdict;
  } catch (err) {
    console.warn(`[llm-guard] error: ${(err as Error).message}`);
    return 'error';
  } finally {
    clearTimeout(timer);
  }
}

export type OllamaModelStatus = 'present' | 'absent' | 'unknown';

/**
 * Admin-UI helper: is the configured guard model present on the local Ollama
 * box? Never throws; 'unknown' on network/auth errors (the box requires a
 * bearer key — without it /api/tags answers 401 and we can't tell).
 */
export async function ollamaGuardModelStatus(
  env: NodeJS.ProcessEnv = process.env,
): Promise<OllamaModelStatus> {
  const target = resolveGuardLlmTarget(
    {
      promptGuardMode: 'off',
      llmMode: 'audit',
      llmProvider: 'ollama',
      llmModel: '',
      llmEndpoint: '',
      llmApiKey: '',
      llmTimeoutMs: 2000,
      failClosed: false,
    },
    env,
  );
  if ('error' in target) return 'unknown';
  try {
    const res = await fetch(`${target.baseUrl}/api/tags`, {
      headers: { authorization: `Bearer ${target.apiKey}` },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return 'unknown';
    const data = (await res.json()) as { models?: { name?: string }[] };
    const wanted = (env.GUARD_LLM_MODEL || GUARD_LLM_DEFAULT_MODELS.ollama).replace(/:latest$/, '');
    const names = (data.models ?? []).map((m) => (m.name ?? '').replace(/:latest$/, ''));
    return names.includes(wanted) ? 'present' : 'absent';
  } catch {
    return 'unknown';
  }
}

/**
 * Admin-UI helper: pull the guard model into the local Ollama box. Long
 * timeout (model download), returns { ok, error? } instead of throwing.
 */
export async function pullOllamaGuardModel(env: NodeJS.ProcessEnv = process.env): Promise<{ ok: boolean; error?: string }> {
  const target = resolveGuardLlmTarget(
    {
      promptGuardMode: 'off',
      llmMode: 'audit',
      llmProvider: 'ollama',
      llmModel: '',
      llmEndpoint: '',
      llmApiKey: '',
      llmTimeoutMs: 2000,
      failClosed: false,
    },
    env,
  );
  if ('error' in target) return { ok: false, error: target.error };
  const model = env.GUARD_LLM_MODEL || GUARD_LLM_DEFAULT_MODELS.ollama;
  try {
    const res = await fetch(`${target.baseUrl}/api/pull`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${target.apiKey}`,
      },
      body: JSON.stringify({ name: model, stream: false }),
      signal: AbortSignal.timeout(600_000),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
