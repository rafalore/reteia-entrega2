/**
 * config.test.ts - Provider catalog chain building (CW-150).
 *
 * Covers: chain includes only providers with an API key, catalog order is
 * the fallback order, per-provider model/endpoint overrides, legacy JSON
 * escape hatch, Ollama local always last, and everything OFF with no keys.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { buildLlmChain, GUARD_LLM_DEFAULT_MODELS, LLM_PROVIDER_CATALOG, resolveGuardSemanticConfig } from './config';

const TOUCHED: string[] = [];

/** Set an env var for the duration of one test (restored in afterEach). */
function setEnv(name: string, value: string | undefined): void {
  TOUCHED.push(name);
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

/** Clear every env var the chain builder reads, so a local `.env` with
 * real keys cannot leak into these tests. */
function clearAllChainEnv(): void {
  for (const entry of LLM_PROVIDER_CATALOG) {
    setEnv(`${entry.envPrefix}_API_KEY`, undefined);
    setEnv(`${entry.envPrefix}_MODEL`, undefined);
    setEnv(`${entry.envPrefix}_ENDPOINT`, undefined);
    setEnv(`${entry.envPrefix}_TIMEOUT_MS`, undefined);
    setEnv(`${entry.envPrefix}_DISABLED`, undefined);
  }
  for (const name of [
    'ASSISTANT_LLM_TIMEOUT_MS',
    'ASSISTANT_LLM_TEMPERATURE',
    'ASSISTANT_LLM_MAX_TOKENS',
    'ASSISTANT_LLM_PROVIDERS',
    'ASSISTANT_LLM_OLLAMA_ENABLED',
    'ASSISTANT_LLM_OLLAMA_FIRST',
    'ASSISTANT_LLM_OLLAMA_ENDPOINT',
    'ASSISTANT_LLM_OLLAMA_API_KEY',
    'ASSISTANT_LLM_OLLAMA_MODEL',
    'ASSISTANT_LLM_OLLAMA_TIMEOUT_MS',
    'OLLAMA_BASE_URL',
  ]) {
    setEnv(name, undefined);
  }
}

afterEach(() => {
  for (const name of TOUCHED.splice(0)) {
    // Values from a local .env were loaded by dotenv at import time; tests
    // that cleared them are done with them, and CI never has them.
    delete process.env[name];
  }
});

describe('buildLlmChain (CW-150 catalog)', () => {
  test('only providers with an API key join the chain, in catalog order', () => {
    clearAllChainEnv();
    setEnv('ASSISTANT_LLM_GROQ_API_KEY', 'groq-key');
    setEnv('ASSISTANT_LLM_SILICONFLOW_API_KEY', 'sf-key');
    const chain = buildLlmChain();
    expect(chain.map((p) => p.name)).toEqual(['groq', 'siliconflow']);
    expect(chain[0].model).toBe('qwen/qwen3.8-27b');
    expect(chain[0].endpoint).toBe('https://api.groq.com/openai/v1');
    expect(chain[1].model).toBe('Qwen/Qwen2.5-7B-Instruct');
    expect(chain[1].endpoint).toBe('https://api.siliconflow.com/v1');
    // Fallback order is expressed by ascending priority.
    expect(chain[0].priority).toBeLessThan(chain[1].priority);
  });

  test('per-provider model and endpoint overrides win over defaults', () => {
    clearAllChainEnv();
    setEnv('ASSISTANT_LLM_GEMINI_API_KEY', 'gem-key');
    setEnv('ASSISTANT_LLM_GEMINI_MODEL', 'gemini-2.5-pro');
    setEnv('ASSISTANT_LLM_GEMINI_ENDPOINT', 'https://example.test/v1/');
    const chain = buildLlmChain();
    expect(chain).toHaveLength(1);
    expect(chain[0].model).toBe('gemini-2.5-pro');
    expect(chain[0].endpoint).toBe('https://example.test/v1'); // trailing slash stripped
  });

  test('providers without a default model are skipped unless a model is set', () => {
    clearAllChainEnv();
    setEnv('ASSISTANT_LLM_HUGGINGFACE_API_KEY', 'hf-key');
    expect(buildLlmChain()).toHaveLength(0);
    setEnv('ASSISTANT_LLM_HUGGINGFACE_MODEL', 'meta-llama/Llama-3.1-8B-Instruct');
    const chain = buildLlmChain();
    expect(chain.map((p) => p.name)).toEqual(['huggingface']);
  });

  test('no keys anywhere → empty chain (everything OFF by default)', () => {
    clearAllChainEnv();
    expect(buildLlmChain()).toHaveLength(0);
  });

  test('legacy ASSISTANT_LLM_PROVIDERS JSON still works, after the catalog', () => {
    clearAllChainEnv();
    setEnv('ASSISTANT_LLM_GROQ_API_KEY', 'groq-key');
    setEnv(
      'ASSISTANT_LLM_PROVIDERS',
      '[{"name":"custom","kind":"openai_compatible","endpoint":"https://custom.test/v1","apiKey":"ck","model":"m"}]'
    );
    const chain = buildLlmChain();
    expect(chain.map((p) => p.name)).toEqual(['groq', 'custom']);
  });

  test('Ollama local is always the last link when enabled', () => {
    clearAllChainEnv();
    setEnv('ASSISTANT_LLM_GROQ_API_KEY', 'groq-key');
    setEnv('ASSISTANT_LLM_OLLAMA_ENABLED', 'true');
    setEnv('ASSISTANT_LLM_OLLAMA_MODEL', 'qwen3:8b');
    const chain = buildLlmChain();
    expect(chain.map((p) => p.name)).toEqual(['groq', 'ollama']);
    expect(chain[1].kind).toBe('ollama');
    expect(chain[1].priority).toBeGreaterThan(chain[0].priority);
  });

  test('ASSISTANT_LLM_OLLAMA_FIRST=1 makes local Ollama the primary link', () => {
    clearAllChainEnv();
    setEnv('ASSISTANT_LLM_GROQ_API_KEY', 'groq-key');
    setEnv('ASSISTANT_LLM_OLLAMA_ENABLED', 'true');
    setEnv('ASSISTANT_LLM_OLLAMA_FIRST', '1');
    setEnv('ASSISTANT_LLM_OLLAMA_MODEL', 'comway-default');
    const chain = buildLlmChain();
    expect(chain.map((p) => p.name)).toEqual(['ollama', 'groq']);
    expect(chain[0].kind).toBe('ollama');
    expect(chain[0].priority).toBeLessThan(chain[1].priority);
  });

  test('Ollama disabled by default even with local router reachable', () => {
    clearAllChainEnv();
    setEnv('ASSISTANT_LLM_GROQ_API_KEY', 'groq-key');
    const chain = buildLlmChain();
    expect(chain.map((p) => p.name)).toEqual(['groq']);
  });

  test('ASSISTANT_LLM_<P>_DISABLED=true skips a keyed provider, chain order preserved', () => {
    clearAllChainEnv();
    setEnv('ASSISTANT_LLM_GROQ_API_KEY', 'groq-key');
    setEnv('ASSISTANT_LLM_SILICONFLOW_API_KEY', 'sf-key');
    setEnv('ASSISTANT_LLM_CEREBRAS_API_KEY', 'cb-key');
    setEnv('ASSISTANT_LLM_SILICONFLOW_DISABLED', 'true');
    const chain = buildLlmChain();
    expect(chain.map((p) => p.name)).toEqual(['groq', 'cerebras']);
    expect(chain[0].priority).toBeLessThan(chain[1].priority);
    // "false" does NOT disable (bool reader).
    setEnv('ASSISTANT_LLM_SILICONFLOW_DISABLED', 'false');
    expect(buildLlmChain().map((p) => p.name)).toEqual(['groq', 'siliconflow', 'cerebras']);
  });
});

describe('resolveGuardSemanticConfig (CW-160)', () => {
  const GUARD_VARS = [
    'GUARD_PROMPTGUARD_MODE',
    'GUARD_LLM_MODE',
    'GUARD_LLM_PROVIDER',
    'GUARD_LLM_MODEL',
    'GUARD_LLM_ENDPOINT',
    'GUARD_LLM_API_KEY',
    'GUARD_LLM_TIMEOUT_MS',
    'GUARD_FAIL_CLOSED',
  ];

  /** Empty env → everything OFF (house rule: opt-in, identical behavior). */
  test('defaults: all modes off, ollama provider, 3000ms timeout, fail-open', () => {
    const cfg = resolveGuardSemanticConfig({});
    expect(cfg).toEqual({
      promptGuardMode: 'off',
      llmMode: 'off',
      llmProvider: 'ollama',
      llmModel: '',
      llmEndpoint: '',
      llmApiKey: '',
      llmTimeoutMs: 3000,
      failClosed: false,
    });
  });

  test('parses modes strictly; unknown values fall back to off/ollama', () => {
    const cfg = resolveGuardSemanticConfig({
      GUARD_PROMPTGUARD_MODE: 'enforce',
      GUARD_LLM_MODE: 'audit',
      GUARD_LLM_PROVIDER: 'groq',
    });
    expect(cfg.promptGuardMode).toBe('enforce');
    expect(cfg.llmMode).toBe('audit');
    expect(cfg.llmProvider).toBe('groq');
    const junk = resolveGuardSemanticConfig({
      GUARD_PROMPTGUARD_MODE: 'ENFORCE',
      GUARD_LLM_MODE: 'block',
      GUARD_LLM_PROVIDER: 'sketchy',
    });
    expect(junk.promptGuardMode).toBe('off');
    expect(junk.llmMode).toBe('off');
    expect(junk.llmProvider).toBe('ollama');
  });

  test('timeout clamps to a sane floor; fail-closed accepts true/1', () => {
    expect(resolveGuardSemanticConfig({ GUARD_LLM_TIMEOUT_MS: '10' }).llmTimeoutMs).toBe(500);
    expect(resolveGuardSemanticConfig({ GUARD_LLM_TIMEOUT_MS: 'junk' }).llmTimeoutMs).toBe(3000);
    expect(resolveGuardSemanticConfig({ GUARD_FAIL_CLOSED: 'true' }).failClosed).toBe(true);
    expect(resolveGuardSemanticConfig({ GUARD_FAIL_CLOSED: '1' }).failClosed).toBe(true);
    expect(resolveGuardSemanticConfig({ GUARD_FAIL_CLOSED: 'yes' }).failClosed).toBe(false);
  });

  test('endpoint trailing slashes are stripped', () => {
    expect(resolveGuardSemanticConfig({ GUARD_LLM_ENDPOINT: 'http://x.test/v1/' }).llmEndpoint).toBe('http://x.test/v1');
  });

  test('default models exist for every provider', () => {
    for (const p of ['ollama', 'groq', 'openrouter', 'siliconflow', 'custom'] as const) {
      expect(GUARD_LLM_DEFAULT_MODELS[p].length).toBeGreaterThan(0);
    }
  });

  afterEach(() => {
    for (const name of GUARD_VARS) setEnv(name, undefined);
  });
});
