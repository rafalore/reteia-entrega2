/**
 * @file config.ts
 * @brief Environment-based configuration for the site assistant.
 *
 * @description
 * Single-tenant service: every setting comes from the environment (the F2
 * `/admin/ai` UI will write these values through the same env contract).
 * All feature flags are OFF by default (house rule): the assistant only
 * answers when `ASSISTANT_ENABLED=true`, admin endpoints only work when
 * `ASSISTANT_ADMIN_TOKEN` is set, and lead email alerts only fire when both
 * SMTP and recipients are configured.
 *
 * Related files:
 *   - `db.ts`: database path.
 *   - `llm.ts`: consumes the provider chain built by `buildLlmChain()`
 *     (known-provider catalog, CW-150; legacy `ASSISTANT_LLM_PROVIDERS` JSON
 *     kept as an escape hatch).
 *   - `embeddings.ts`: provider selected by `ASSISTANT_EMBED_*`.
 */

import { config as loadEnv } from 'dotenv';

loadEnv();

function str(name: string, fallback = ''): string {
  const value = process.env[name];
  return value === undefined || value === null ? fallback : value;
}

function bool(name: string, fallback = false): boolean {
  const value = process.env[name];
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function int(name: string, fallback: number): number {
  const value = parseInt(process.env[name] || '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function num(name: string, fallback: number): number {
  const value = parseFloat(process.env[name] || '');
  return Number.isFinite(value) ? value : fallback;
}

function list(name: string): string[] {
  return str(name)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * A single LLM provider entry in the fallback chain. All providers speak the
 * OpenAI-compatible `/chat/completions` format (Ollama included); this covers
 * Gemini, Groq, Cerebras, Mistral, OpenRouter and any other compatible API.
 */
export interface LlmProviderConfig {
  /** Unique name used in logs and latency reporting. */
  name: string;
  /** Provider family: `ollama` or `openai_compatible`. */
  kind: 'ollama' | 'openai_compatible';
  /** Base endpoint, without trailing slash. */
  endpoint: string;
  /** API key (empty for local Ollama). */
  apiKey: string;
  /** Model identifier sent to the provider. */
  model: string;
  /** Lower priority is tried earlier (fallback chain order). */
  priority: number;
  /** Per-request timeout in milliseconds. */
  timeoutMs: number;
  /** Sampling temperature default for this provider. */
  temperature: number;
  /** Max output tokens default for this provider. */
  maxTokens: number;
}

/**
 * Known-provider catalog (CW-150). Every entry speaks the OpenAI-compatible
 * `/chat/completions` format and is configured through a family of env vars:
 *
 *   <PREFIX>_API_KEY    — required; providers without a key are skipped, so
 *                         the chain is built ONLY from configured providers
 *   <PREFIX>_MODEL      — optional; falls back to the free default model
 *   <PREFIX>_ENDPOINT   — optional; falls back to the provider default URL
 *   <PREFIX>_TIMEOUT_MS — optional; falls back to ASSISTANT_LLM_TIMEOUT_MS
 *   <PREFIX>_DISABLED   — optional; `true` skips the provider even when a key
 *                         is set (admin UI toggle, keeps the key on file)
 *
 * Chain order = catalog order (owner decision): Groq → SiliconFlow →
 * Cerebras → Gemini → OpenRouter → DeepSeek → HuggingFace, then any legacy
 * `ASSISTANT_LLM_PROVIDERS` JSON entries. Local Ollama is appended last by
 * default, or pushed FIRST when `ASSISTANT_LLM_OLLAMA_FIRST=1` (local-first
 * mode: cloud keys become the fallback cascade).
 */
export interface LlmCatalogEntry {
  /** Unique provider name used in logs and latency reporting. */
  name: string;
  /** Env var prefix, e.g. ASSISTANT_LLM_GROQ. */
  envPrefix: string;
  /** Default base endpoint (without trailing slash). */
  endpoint: string;
  /** Default free-tier model; empty means the provider needs an explicit
   *  <PREFIX>_MODEL to join the chain (e.g. HuggingFace). */
  defaultModel: string;
}

export const LLM_PROVIDER_CATALOG: LlmCatalogEntry[] = [
  // Default model verified against the owner's key (2026-10-05): the former
  // free defaults llama-3.1-8b-instant and llama-3.3-70b-versatile are retired
  // (404 model_not_found), and gpt-oss-20b answers with an EMPTY content
  // field (reasoning-only model — breaks the JSON contract). qwen/qwen3.8-27b
  // is the only catalog model that returns usable content on this key.
  // Override per deployment via _MODEL.
  { name: 'groq', envPrefix: 'ASSISTANT_LLM_GROQ', endpoint: 'https://api.groq.com/openai/v1', defaultModel: 'qwen/qwen3.8-27b' },
  // The owner's key is an international-platform key: api.siliconflow.cn
  // rejects it (30014 token invalid), api.siliconflow.com accepts it.
  { name: 'siliconflow', envPrefix: 'ASSISTANT_LLM_SILICONFLOW', endpoint: 'https://api.siliconflow.com/v1', defaultModel: 'Qwen/Qwen2.5-7B-Instruct' },
  { name: 'cerebras', envPrefix: 'ASSISTANT_LLM_CEREBRAS', endpoint: 'https://api.cerebras.ai/v1', defaultModel: 'llama3.1-8b' },
  { name: 'gemini', envPrefix: 'ASSISTANT_LLM_GEMINI', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai', defaultModel: 'gemini-2.5-flash' },
  // OpenRouter free models rotate frequently (slugs ending in :free retire
  // without notice); qwen3.8-27b:free went paid and gemma-4-31b-it:free
  // stopped returning choices (verified 2026-10-05). nvidia/nemotron-3-super
  // is the current working free default. Override via _MODEL when it rotates.
  { name: 'openrouter', envPrefix: 'ASSISTANT_LLM_OPENROUTER', endpoint: 'https://openrouter.ai/api/v1', defaultModel: 'nvidia/nemotron-3-super-120b-a12b:free' },
  { name: 'deepseek', envPrefix: 'ASSISTANT_LLM_DEEPSEEK', endpoint: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' },
  { name: 'huggingface', envPrefix: 'ASSISTANT_LLM_HUGGINGFACE', endpoint: 'https://router.huggingface.co/v1', defaultModel: '' },
];

/**
 * buildLlmChain - Assemble the fallback chain from the provider catalog.
 * Only providers with an API key configured join the chain; with no keys at
 * all the chain is empty and the chat endpoint answers with the graceful
 * degraded response (house rule: everything OFF by default).
 */
export function buildLlmChain(): LlmProviderConfig[] {
  const chain: LlmProviderConfig[] = [];
  let priority = 0;
  const sharedTimeout = int('ASSISTANT_LLM_TIMEOUT_MS', 30_000);
  const sharedTemperature = num('ASSISTANT_LLM_TEMPERATURE', 0.4);
  const sharedMaxTokens = int('ASSISTANT_LLM_MAX_TOKENS', 800);
  const ollamaEntry = (): LlmProviderConfig | null => {
    if (!bool('ASSISTANT_LLM_OLLAMA_ENABLED')) return null;
    return {
      name: 'ollama',
      kind: 'ollama' as const,
      endpoint: str('ASSISTANT_LLM_OLLAMA_ENDPOINT', str('OLLAMA_BASE_URL', 'http://192.168.200.2:11435')).replace(/\/+$/, ''),
      apiKey: str('ASSISTANT_LLM_OLLAMA_API_KEY'),
      model: str('ASSISTANT_LLM_OLLAMA_MODEL', 'qwen3:8b'),
      priority: 0,
      timeoutMs: int('ASSISTANT_LLM_OLLAMA_TIMEOUT_MS', 60_000),
      temperature: sharedTemperature,
      maxTokens: sharedMaxTokens,
    };
  };
  // Owner decision (2026-10-05): with ASSISTANT_LLM_OLLAMA_FIRST=1 the local
  // Ollama box becomes the PRIMARY provider (free, unlimited, no PII leaves
  // the LAN) and the cloud keys become fallbacks. Without the flag Ollama
  // stays the last link, as originally planned (plan §3.1).
  const ollamaFirst = bool('ASSISTANT_LLM_OLLAMA_FIRST');
  const local = ollamaEntry();
  if (local && ollamaFirst) chain.push({ ...local, priority: priority++ });
  for (const entry of LLM_PROVIDER_CATALOG) {
    if (bool(`${entry.envPrefix}_DISABLED`)) continue; // switched off via the admin UI
    const apiKey = str(`${entry.envPrefix}_API_KEY`);
    if (!apiKey) continue; // no key → skipped
    const model = str(`${entry.envPrefix}_MODEL`, entry.defaultModel).trim();
    if (!model) continue; // no default model and none configured → skipped
    chain.push({
      name: entry.name,
      kind: 'openai_compatible',
      endpoint: str(`${entry.envPrefix}_ENDPOINT`, entry.endpoint).replace(/\/+$/, ''),
      apiKey,
      model,
      priority: priority++,
      timeoutMs: int(`${entry.envPrefix}_TIMEOUT_MS`, sharedTimeout),
      temperature: sharedTemperature,
      maxTokens: sharedMaxTokens,
    });
  }
  // Legacy escape hatch: raw JSON chain entries keep working, after the catalog.
  for (const provider of parseProviderChain(str('ASSISTANT_LLM_PROVIDERS'))) {
    chain.push({ ...provider, priority: priority++ });
  }
  // Local Ollama is the last link by default; with ASSISTANT_LLM_OLLAMA_FIRST
  // it was already pushed at the top of the chain.
  const localLast = ollamaEntry();
  if (localLast && !ollamaFirst) chain.push({ ...localLast, priority: priority++ });
  return chain;
}

/**
 * Parse `ASSISTANT_LLM_PROVIDERS`, a JSON array of provider objects. A
 * malformed value logs a warning and yields an empty chain (the chat
 * endpoint then answers with the graceful degraded response).
 */
export function parseProviderChain(raw: string): LlmProviderConfig[] {
  if (!raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('not an array');
    const providers: LlmProviderConfig[] = [];
    for (const [index, entry] of parsed.entries()) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const kind = e.kind === 'ollama' ? 'ollama' : 'openai_compatible';
      const endpoint = String(e.endpoint || '').replace(/\/+$/, '');
      const model = String(e.model || '').trim();
      if (!endpoint || !model) continue;
      providers.push({
        name: String(e.name || `provider-${index}`),
        kind,
        endpoint,
        apiKey: String(e.apiKey || ''),
        model,
        priority: Number.isFinite(Number(e.priority)) ? Number(e.priority) : index,
        timeoutMs: Number.isFinite(Number(e.timeoutMs)) ? Number(e.timeoutMs) : 30_000,
        temperature: Number.isFinite(Number(e.temperature)) ? Number(e.temperature) : 0.4,
        maxTokens: Number.isFinite(Number(e.maxTokens)) ? Number(e.maxTokens) : 800,
      });
    }
    return providers.sort((a, b) => a.priority - b.priority);
  } catch {
    console.warn('[config] ASSISTANT_LLM_PROVIDERS is not a valid JSON array; provider chain empty.');
    return [];
  }
}

/**
 * CW-160 semantic guard (D9 PromptGuard local + D10 Llama-Guard LLM).
 *
 * Both layers are OFF by default: without the GUARD_* env vars the behavior
 * is identical to CW-153 (regex layers only). Modes:
 *   - off:    layer not even constructed
 *   - audit:  every verdict logged to the security log, never blocks
 *   - enforce: 'unsafe' blocks; errors honor GUARD_FAIL_CLOSED (default allow)
 */
export type GuardMode = 'off' | 'audit' | 'enforce';
export type GuardLlmProvider = 'ollama' | 'groq' | 'openrouter' | 'siliconflow' | 'custom';

export interface GuardSemanticConfig {
  promptGuardMode: GuardMode;
  llmMode: GuardMode;
  llmProvider: GuardLlmProvider;
  llmModel: string;
  llmEndpoint: string;
  llmApiKey: string;
  llmTimeoutMs: number;
  failClosed: boolean;
}

/** Free/default Llama-Guard models per provider (override GUARD_LLM_MODEL). */
export const GUARD_LLM_DEFAULT_MODELS: Record<GuardLlmProvider, string> = {
  ollama: 'llama-guard3:1b',
  groq: 'llama-guard-3-8b',
  openrouter: 'meta-llama/llama-guard-3-8b',
  siliconflow: 'meta-llama/Llama-Guard-3-8B',
  custom: 'llama-guard3:1b',
};

export function parseGuardMode(raw: string | undefined): GuardMode {
  return raw === 'audit' || raw === 'enforce' ? raw : 'off';
}

export function parseGuardLlmProvider(raw: string | undefined): GuardLlmProvider {
  return raw === 'groq' || raw === 'openrouter' || raw === 'siliconflow' || raw === 'custom' ? raw : 'ollama';
}

/**
 * Resolve the CW-160 semantic guard config from an env (defaults to
 * process.env). Exported separately from the `config` snapshot so tests can
 * pass an explicit env without mutating the process one.
 */
export function resolveGuardSemanticConfig(env: NodeJS.ProcessEnv = process.env): GuardSemanticConfig {
  const strEnv = (name: string, fallback = ''): string => {
    const v = env[name];
    return v === undefined || v === '' ? fallback : String(v);
  };
  return {
    promptGuardMode: parseGuardMode(strEnv('GUARD_PROMPTGUARD_MODE')),
    llmMode: parseGuardMode(strEnv('GUARD_LLM_MODE')),
    llmProvider: parseGuardLlmProvider(strEnv('GUARD_LLM_PROVIDER')),
    llmModel: strEnv('GUARD_LLM_MODEL'),
    llmEndpoint: strEnv('GUARD_LLM_ENDPOINT').replace(/\/+$/, ''),
    llmApiKey: strEnv('GUARD_LLM_API_KEY'),
    llmTimeoutMs: Math.max(500, parseInt(strEnv('GUARD_LLM_TIMEOUT_MS', '3000'), 10) || 3000),
    failClosed: strEnv('GUARD_FAIL_CLOSED') === 'true' || strEnv('GUARD_FAIL_CLOSED') === '1',
  };
}

export const config = {
  env: str('NODE_ENV', 'development'),
  isTest: str('NODE_ENV') === 'test',
  port: int('ASSISTANT_PORT', 4323),
  /** Master switch (OFF by default). When false the API serves 503 + graceful payload. */
  enabled: bool('ASSISTANT_ENABLED', false),
  databasePath: str('ASSISTANT_DB_PATH', 'database/assistant.db'),

  /** Public base URL of the site being indexed (crawler entry point). */
  siteBaseUrl: str('ASSISTANT_SITE_BASE', 'http://localhost:4321').replace(/\/+$/, ''),
  /** Extra crawl entry paths relative to siteBaseUrl (comma separated). */
  sitePaths: list('ASSISTANT_SITE_PATHS').length
    ? list('ASSISTANT_SITE_PATHS')
    : ['/', '/ar/', '/py/'],
  /** Path prefixes the crawler is allowed to follow (same-origin only). */
  crawlAllowPrefixes: list('ASSISTANT_CRAWL_ALLOW_PREFIXES').length
    ? list('ASSISTANT_CRAWL_ALLOW_PREFIXES')
    : ['/', '/ar/', '/py/', '/reteia', '/veneia'],
  /** Hard cap on pages per indexing run. */
  crawlMaxPages: int('ASSISTANT_CRAWL_MAX_PAGES', 30),
  /** Page fetch timeout in milliseconds. */
  crawlTimeoutMs: int('ASSISTANT_CRAWL_TIMEOUT_MS', 10_000),

  /** RAG cosine similarity threshold (default 0.75 per plan). */
  ragThreshold: num('ASSISTANT_RAG_SIMILARITY_THRESHOLD', num('ASSISTANT_RAG_THRESHOLD', 0.75)),
  /**
   * Lexical-overlap threshold used in degraded mode (CW-151): when no real
   * embedding provider is reachable and vectors come from the keyword-hash
   * fallback, retrieval scores chunks by fraction of significant query words
   * present instead of cosine similarity.
   */
  ragLexicalThreshold: num('ASSISTANT_RAG_LEXICAL_THRESHOLD', 0.5),
  /** RAG top-k chunks injected into the prompt (default 3 per plan). */
  ragTopK: int('ASSISTANT_RAG_TOP_K', 3),
  /** Max characters of retrieved context injected into the prompt. */
  ragMaxContextChars: int('ASSISTANT_RAG_MAX_CONTEXT_CHARS', 6000),

  /** Embedding provider: `ollama` (default local) or `openai_compatible`. */
  embedProvider: str('ASSISTANT_EMBED_PROVIDER', 'ollama') === 'openai_compatible' ? 'openai_compatible' : 'ollama',
  embedEndpoint: str('ASSISTANT_EMBED_ENDPOINT', str('OLLAMA_BASE_URL', 'http://192.168.200.2:11435')).replace(/\/+$/, ''),
  embedApiKey: str('ASSISTANT_EMBED_API_KEY', ''),
  embedModel: str('ASSISTANT_EMBED_MODEL', 'nomic-embed-text'),
  embedTimeoutMs: int('ASSISTANT_EMBED_TIMEOUT_MS', 3000),

  /**
   * Vision model for image uploads (admin-fed RAG sources): captions the
   * image so its text can be chunked and embedded like any other source.
   * Ollama `/api/generate` with `images` (base64). Empty = image uploads
   * rejected with a clear admin message.
   */
  visionModel: str('ASSISTANT_VISION_MODEL', 'comway-vision:latest'),
  visionEndpoint: str('ASSISTANT_VISION_ENDPOINT', str('OLLAMA_BASE_URL', 'http://192.168.200.2:11435')).replace(/\/+$/, ''),
  visionApiKey: str('ASSISTANT_VISION_API_KEY', str('ASSISTANT_LLM_OLLAMA_API_KEY', '')),

  /**
   * LLM fallback chain (CW-150): built from the known-provider catalog by
   * `buildLlmChain()` — only providers with an API key configured join the
   * chain, in catalog order, with Ollama local always last when enabled.
   * `ASSISTANT_LLM_PROVIDERS` (raw JSON) remains as a legacy escape hatch
   * appended after the catalog.
   */
  llmProviders: buildLlmChain(),
  /** Global ceiling for one cascade run across all providers. */
  llmGlobalTimeoutMs: int('ASSISTANT_LLM_GLOBAL_TIMEOUT_MS', 90_000),

  /** Per-session budget: max messages and min seconds between messages. */
  sessionMaxMessages: int('ASSISTANT_SESSION_MAX_MESSAGES', 30),
  sessionMinIntervalMs: int('ASSISTANT_SESSION_MIN_INTERVAL_MS', 1500),
  /** Per-session daily cap on accepted messages (CW-153). */
  sessionDailyMaxMessages: int('ASSISTANT_SESSION_DAILY_MAX_MESSAGES', 100),
  /** Per-session sliding-window rate limit (messages / window ms). */
  sessionRateLimitCount: int('ASSISTANT_SESSION_RATE_LIMIT_COUNT', 10),
  sessionRateLimitWindowMs: int('ASSISTANT_SESSION_RATE_LIMIT_WINDOW_MS', 60_000),
  /**
   * Per-IP sliding-window rate limit on the public endpoints (CW-147).
   * Backstop for the per-session limit, which is bypassable because the
   * session id is client-supplied (`x-session-id`). The client IP is read
   * from `X-Real-IP` / `X-Forwarded-For` (overwritten by the nginx gateway)
   * with the socket address as fallback.
   */
  ipRateLimitCount: int('ASSISTANT_IP_RATE_LIMIT_COUNT', 30),
  ipRateLimitWindowMs: int('ASSISTANT_IP_RATE_LIMIT_WINDOW_MS', 60_000),

  /** Max characters accepted for a single chat message. */
  maxMessageChars: int('ASSISTANT_MAX_MESSAGE_CHARS', 2000),
  /** History turns (user+assistant messages) sent back to the model. */
  historyMaxMessages: int('ASSISTANT_HISTORY_MAX_MESSAGES', 10),

  /** Bearer token guarding the admin endpoints. Empty = admin API OFF. */
  adminToken: str('ASSISTANT_ADMIN_TOKEN', ''),
  /** Browser-login credentials for the /admin UI (user + password form). */
  adminUser: str('ASSISTANT_ADMIN_USER', 'info@comway.com.ar'),
  adminPassword: str('ASSISTANT_ADMIN_PASSWORD', ''),

  /**
   * Master prompt override (F2 /admin/ai): when non-empty it replaces the
   * built-in MASTER_PROMPT_V1 (see master-prompt.ts getMasterPrompt()).
   * Persisted by the admin UI as ASSISTANT_MASTER_PROMPT in `.env`.
   */
  masterPromptOverride: str('ASSISTANT_MASTER_PROMPT', ''),

  /** Lead alert email (SMTP, same minimal protocol the panel smtp.ts uses). */
  smtp: {
    host: str('ASSISTANT_SMTP_HOST', ''),
    port: int('ASSISTANT_SMTP_PORT', 465),
    user: str('ASSISTANT_SMTP_USER', ''),
    pass: str('ASSISTANT_SMTP_PASS', ''),
    secure: bool('ASSISTANT_SMTP_SECURE', true),
    fromAddress: str('ASSISTANT_SMTP_FROM', str('ASSISTANT_SMTP_USER', '')),
    fromName: str('ASSISTANT_SMTP_FROM_NAME', 'Asistente Comway'),
  },
  /** Comma-separated recipients of lead alerts. Empty = alerts OFF. */
  leadRecipients: list('ASSISTANT_LEAD_RECIPIENTS'),

  /**
   * Optional external second-verdict endpoint (CW-153): POST {session,
   * message} → {verdict:'block'|'allow'}, 2s timeout, fail-open. Empty =
   * layer disabled (default; house rule everything OFF).
   */
  guardSecondVerdictUrl: str('ASSISTANT_GUARD_SECOND_VERDICT_URL', ''),

  /**
   * Semantic guard layers (CW-160, D9+D10): local PromptGuard-2 classifier and
   * Llama-Guard LLM verdict. Snapshot of resolveGuardSemanticConfig() at boot;
   * runtime code re-resolves dynamically so env changes apply without restart.
   */
  guardSemantic: resolveGuardSemanticConfig(),

  /**
   * Optional fixed canary token (CW-163 output guard): when non-empty, every
   * session uses this exact token instead of a per-session random one. Only
   * useful to correlate leak events across processes behind a restart; the
   * random per-session default is safer and stays the default (empty).
   */
  canaryToken: str('ASSISTANT_CANARY_TOKEN', ''),

  /**
   * Hosts the assistant answer may link to (CW-153 output guard): any other
   * http(s) host is degraded to plain text, `javascript:`/`data:` URLs are
   * dropped. `localhost`/`127.0.0.1` are included for test parity.
   */
  outputAllowedHosts: list('ASSISTANT_OUTPUT_ALLOWED_HOSTS').length
    ? list('ASSISTANT_OUTPUT_ALLOWED_HOSTS')
    : [
        'comway.com.ar',
        'www.comway.com.ar',
        'wa.me',
        'api.whatsapp.com',
        'instagram.com',
        'www.instagram.com',
        'linkedin.com',
        'www.linkedin.com',
        'youtube.com',
        'www.youtube.com',
        'maps.google.com',
        'localhost',
        '127.0.0.1',
      ],
} as const;
