/**
 * semantic-guard.test.ts - Unit tests for the CW-161 semantic guard.
 *
 * Covers the composite verdict (per-layer off/audit/enforce, fail-open vs
 * fail-closed), the Llama Guard prompt build + verdict parsing, provider
 * resolution against llm_configs, the LLM check over a mocked fetch (success,
 * unsafe, HTTP error, timeout, unresolved provider), the PromptGuard layer
 * erroring cleanly when the model is absent, config persistence (API key
 * write-only + encrypted at rest) and the guard_semantic_audit security event.
 * Everything is hermetic: no network, no real model.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, rmSync } from 'node:fs';
import { db, getAppSetting, setAppSetting, createLlmConfig, deleteLlmConfig } from '../db';
import {
  DEFAULT_LLM_CATEGORIES,
  LLM_GUARD_MAX_CHARS,
  buildLlamaGuardPrompt,
  defaultSemanticGuardConfig,
  downloadPromptGuardModel,
  getPromptGuardModelStatus,
  getSemanticGuardConfig,
  isSemanticGuardEnabled,
  llmGuardCheck,
  ollamaGuardModelStatus,
  ollamaPullGuardModel,
  parseLlamaGuardVerdict,
  promptGuardCheck,
  resolveLlmGuardEndpoint,
  saveSemanticGuardConfig,
  scanSemantic,
  type SemanticLayer,
} from './semantic-guard';

const GUARD_KEYS = [
  'guard_promptguard_mode',
  'guard_llm_mode',
  'guard_llm_provider',
  'guard_llm_model',
  'guard_llm_endpoint',
  'guard_llm_timeout_ms',
  'guard_fail_closed',
  'guard_llm_categories',
  'guard_llm_api_key',
] as const;

let priorSettings: Record<string, string | undefined> = {};
const createdLlmConfigIds: number[] = [];

function snapshotGuardSettings(): void {
  for (const key of GUARD_KEYS) priorSettings[key] = getAppSetting(key);
}

function restoreGuardSettings(): void {
  for (const key of GUARD_KEYS) {
    const prior = priorSettings[key];
    if (prior === undefined || prior === null) {
      db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
    } else {
      setAppSetting(key, prior);
    }
  }
}

function resetGuardSettings(): void {
  for (const key of GUARD_KEYS) db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
}

function fakeLayer(name: 'promptguard' | 'llm', mode: 'off' | 'audit' | 'enforce', verdict: 'safe' | 'unsafe' | 'error', detail?: string): SemanticLayer {
  return { name, mode, check: async () => (verdict === 'error' ? { verdict, detail: detail ?? 'fallo simulado' } : { verdict, detail }) };
}

function openAiResponse(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
  snapshotGuardSettings();
  resetGuardSettings();
});

afterAll(() => {
  restoreGuardSettings();
  for (const id of createdLlmConfigIds) {
    try {
      deleteLlmConfig(id);
    } catch { /* best effort */ }
  }
  db.prepare("DELETE FROM security_events WHERE event_type = 'guard_semantic_audit'").run();
});

describe('semantic guard config', () => {
  it('defaults: everything off, fail-open, not enabled', () => {
    const cfg = defaultSemanticGuardConfig();
    expect(cfg.promptguardMode).toBe('off');
    expect(cfg.llmMode).toBe('off');
    expect(cfg.llmProvider).toBe('none');
    expect(cfg.failClosed).toBe(false);
    expect(isSemanticGuardEnabled(cfg)).toBe(false);
  });

  it('getSemanticGuardConfig reads back what saveSemanticGuardConfig persisted', () => {
    const cfg = {
      ...defaultSemanticGuardConfig(),
      promptguardMode: 'audit' as const,
      llmMode: 'enforce' as const,
      llmProvider: 'custom',
      llmModel: 'guard-custom',
      llmEndpoint: 'https://guard.example.com/v1',
      llmTimeoutMs: 1500,
      failClosed: true,
      llmCategories: ['S1: Test.'],
    };
    saveSemanticGuardConfig(cfg, 'super-secret-key');
    const read = getSemanticGuardConfig();
    expect(read.promptguardMode).toBe('audit');
    expect(read.llmMode).toBe('enforce');
    expect(read.llmProvider).toBe('custom');
    expect(read.llmModel).toBe('guard-custom');
    expect(read.llmEndpoint).toBe('https://guard.example.com/v1');
    expect(read.llmTimeoutMs).toBe(1500);
    expect(read.failClosed).toBe(true);
    expect(read.llmCategories).toEqual(['S1: Test.']);
    expect(read.llmApiKey).toBe('super-secret-key');
    // Encrypted at rest: the raw key must never sit in app_settings.
    const stored = getAppSetting('guard_llm_api_key');
    expect(stored).toBeTruthy();
    expect(stored).not.toContain('super-secret-key');
  });

  it('blank api key keeps the stored value (write-only field)', () => {
    saveSemanticGuardConfig({ ...defaultSemanticGuardConfig(), llmMode: 'audit' }, 'first-key');
    saveSemanticGuardConfig({ ...defaultSemanticGuardConfig(), llmMode: 'enforce' }, '');
    saveSemanticGuardConfig({ ...defaultSemanticGuardConfig(), llmMode: 'enforce' }, '   ');
    expect(getSemanticGuardConfig().llmApiKey).toBe('first-key');
  });

  it('garbage persisted values fall back to safe defaults', () => {
    setAppSetting('guard_promptguard_mode', 'banana');
    setAppSetting('guard_llm_timeout_ms', '-5');
    setAppSetting('guard_llm_categories', '{not json');
    const cfg = getSemanticGuardConfig();
    expect(cfg.promptguardMode).toBe('off');
    expect(cfg.llmTimeoutMs).toBe(3000);
    expect(cfg.llmCategories).toEqual([]);
  });
});

describe('scanSemantic composite verdict', () => {
  it('no enabled layers -> safe, zero layers, zero cost', async () => {
    const res = await scanSemantic('contenido de prueba', { layers: [] });
    expect(res.verdict).toBe('safe');
    expect(res.block).toBe(false);
    expect(res.layers).toEqual([]);
    expect(res.latencyMs).toBe(0);
  });

  it('with all-off persisted config the real layer factory yields safe', async () => {
    resetGuardSettings();
    const res = await scanSemantic('contenido de prueba');
    expect(res.verdict).toBe('safe');
    expect(res.block).toBe(false);
    expect(res.layers).toEqual([]);
  });

  it('enforce layer unsafe -> block', async () => {
    const res = await scanSemantic('texto', { layers: [fakeLayer('llm', 'enforce', 'unsafe', 'S1')] });
    expect(res.verdict).toBe('unsafe');
    expect(res.block).toBe(true);
    expect(res.layers[0].layer).toBe('llm');
    expect(res.layers[0].detail).toBe('S1');
  });

  it('audit layer unsafe without enforce -> verdict unsafe but no block', async () => {
    const res = await scanSemantic('texto', { layers: [fakeLayer('promptguard', 'audit', 'unsafe', 'INJECTION')] });
    expect(res.verdict).toBe('unsafe');
    expect(res.block).toBe(false);
  });

  it('enforce layer error -> fail-open by default (error, no block)', async () => {
    resetGuardSettings();
    setAppSetting('guard_fail_closed', 'false');
    const res = await scanSemantic('texto', { layers: [fakeLayer('llm', 'enforce', 'error', 'caido')] });
    expect(res.verdict).toBe('error');
    expect(res.block).toBe(false);
  });

  it('enforce layer error + guard_fail_closed -> block', async () => {
    resetGuardSettings();
    setAppSetting('guard_fail_closed', 'true');
    const res = await scanSemantic('texto', { layers: [fakeLayer('llm', 'enforce', 'error', 'caido')] });
    expect(res.verdict).toBe('unsafe');
    expect(res.block).toBe(true);
  });

  it('a throwing layer is captured as layer error (never rejects)', async () => {
    resetGuardSettings(); // ensure fail-open (previous test enabled guard_fail_closed)
    const explosive: SemanticLayer = {
      name: 'promptguard',
      mode: 'enforce',
      check: async () => {
        throw new Error('boom');
      },
    };
    const res = await scanSemantic('texto', { layers: [explosive] });
    expect(res.layers[0].verdict).toBe('error');
    expect(res.layers[0].detail).toContain('boom');
    expect(res.block).toBe(false); // fail-open
  });

  it('audit layers write a guard_semantic_audit security event', async () => {
    db.prepare("DELETE FROM security_events WHERE event_type = 'guard_semantic_audit'").run();
    await scanSemantic('muestra de auditoria', { layers: [fakeLayer('llm', 'audit', 'unsafe', 'S7')] });
    const rows = db
      .prepare("SELECT * FROM security_events WHERE event_type = 'guard_semantic_audit' ORDER BY id DESC LIMIT 1")
      .all() as any[];
    expect(rows.length).toBe(1);
    expect(rows[0].severity).toBe('high');
    const details = JSON.parse(rows[0].details);
    expect(details.layer).toBe('llm');
    expect(details.mode).toBe('audit');
    expect(details.verdict).toBe('unsafe');
    expect(typeof details.latencyMs).toBe('number');
  });
});

describe('Llama Guard prompt + parsing', () => {
  it('buildLlamaGuardPrompt embeds the default S1-S14 categories and trims to 4000 chars', () => {
    const prompt = buildLlamaGuardPrompt('hello');
    expect(prompt).toContain('<|begin_of_text|>');
    expect(prompt).toContain('User: hello');
    for (const cat of DEFAULT_LLM_CATEGORIES) expect(prompt).toContain(cat);
    const long = buildLlamaGuardPrompt('x'.repeat(LLM_GUARD_MAX_CHARS + 500));
    expect(long).not.toContain('x'.repeat(LLM_GUARD_MAX_CHARS + 1));
    expect(long.length).toBeLessThan(buildLlamaGuardPrompt('').length + LLM_GUARD_MAX_CHARS + 1);
  });

  it('buildLlamaGuardPrompt honors a custom category set', () => {
    const prompt = buildLlamaGuardPrompt('texto', ['X1: Solo inyeccion.']);
    expect(prompt).toContain('X1: Solo inyeccion.');
    expect(prompt).not.toContain('S2: Non-Violent Crimes.');
  });

  it('parseLlamaGuardVerdict handles safe / unsafe / categories / garbage', () => {
    expect(parseLlamaGuardVerdict('safe').verdict).toBe('safe');
    expect(parseLlamaGuardVerdict('SAFE\n').verdict).toBe('safe');
    const unsafe = parseLlamaGuardVerdict('unsafe\nS1,S2');
    expect(unsafe.verdict).toBe('unsafe');
    expect(unsafe.detail).toBe('S1,S2');
    const fenced = parseLlamaGuardVerdict('```\nunsafe\nS7\n```');
    expect(fenced.verdict).toBe('unsafe');
    expect(parseLlamaGuardVerdict('no lo se, capaz').verdict).toBe('error');
    expect(parseLlamaGuardVerdict('').verdict).toBe('error');
  });
});

describe('resolveLlmGuardEndpoint', () => {
  it("provider 'none' resolves to null", () => {
    expect(resolveLlmGuardEndpoint(defaultSemanticGuardConfig())).toBeNull();
  });

  it("provider 'custom' uses the configured endpoint/key/model", () => {
    const cfg = {
      ...defaultSemanticGuardConfig(),
      llmProvider: 'custom',
      llmEndpoint: 'https://guard.example.com/v1',
      llmApiKey: 'k',
      llmModel: 'm',
    };
    expect(resolveLlmGuardEndpoint(cfg)).toEqual({ endpoint: 'https://guard.example.com/v1', apiKey: 'k', model: 'm' });
    expect(resolveLlmGuardEndpoint({ ...cfg, llmEndpoint: '' })).toBeNull();
  });

  it('numeric provider resolves the llm_configs row (endpoint/key, model override)', () => {
    const row = createLlmConfig('openai-compatible', 'guard-provider-test', 'row-model', 'http://127.0.0.1:9/v1', 'row-key');
    createdLlmConfigIds.push(row.id);
    const cfg = { ...defaultSemanticGuardConfig(), llmProvider: String(row.id), llmModel: 'cfg-model' };
    expect(resolveLlmGuardEndpoint(cfg)).toEqual({ endpoint: 'http://127.0.0.1:9/v1', apiKey: 'row-key', model: 'cfg-model' });
    // Blank cfg model falls back to the row model.
    expect(resolveLlmGuardEndpoint({ ...cfg, llmModel: '' })!.model).toBe('row-model');
    // Unknown id -> null.
    expect(resolveLlmGuardEndpoint({ ...cfg, llmProvider: '999999' })).toBeNull();
  });
});

describe('llmGuardCheck (mocked fetch)', () => {
  function cfgWithProvider(id: number) {
    return { ...defaultSemanticGuardConfig(), llmMode: 'enforce' as const, llmProvider: String(id), llmTimeoutMs: 500 };
  }

  it('safe / unsafe responses map to layer verdicts', async () => {
    const row = createLlmConfig('openai-compatible', 'guard-fetch-test', 'guard-mock', 'http://127.0.0.1:9/v1');
    createdLlmConfigIds.push(row.id);
    const safeFetch = (async () => openAiResponse('safe')) as unknown as typeof fetch;
    const unsafeFetch = (async () => openAiResponse('unsafe\nS3')) as unknown as typeof fetch;
    expect((await llmGuardCheck('texto', cfgWithProvider(row.id), safeFetch)).verdict).toBe('safe');
    const unsafeRes = await llmGuardCheck('texto', cfgWithProvider(row.id), unsafeFetch);
    expect(unsafeRes.verdict).toBe('unsafe');
    expect(unsafeRes.detail).toBe('S3');
  });

  it('HTTP error -> layer error (fail-open at the caller)', async () => {
    const row = createLlmConfig('openai-compatible', 'guard-fetch-err-test', 'guard-mock', 'http://127.0.0.1:9/v1');
    createdLlmConfigIds.push(row.id);
    const failing = (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch;
    const res = await llmGuardCheck('texto', cfgWithProvider(row.id), failing);
    expect(res.verdict).toBe('error');
    expect(res.detail).toContain('500');
  });

  it('timeout aborts and reports a timeout layer error', async () => {
    const row = createLlmConfig('openai-compatible', 'guard-fetch-timeout-test', 'guard-mock', 'http://127.0.0.1:9/v1');
    createdLlmConfigIds.push(row.id);
    const hanging = ((input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation timed out.');
          err.name = 'AbortError';
          reject(err);
        });
      })) as unknown as typeof fetch;
    const res = await llmGuardCheck('texto', { ...cfgWithProvider(row.id), llmTimeoutMs: 150 }, hanging);
    expect(res.verdict).toBe('error');
    expect(res.detail).toBe('timeout');
  });

  it('unresolved provider -> layer error without hitting fetch', async () => {
    const neverCalled = (() => {
      throw new Error('fetch must not be called');
    }) as unknown as typeof fetch;
    const res = await llmGuardCheck('texto', defaultSemanticGuardConfig(), neverCalled);
    expect(res.verdict).toBe('error');
    expect(res.detail).toContain('proveedor');
  });
});

/**
 * Force the PromptGuard model dir to an empty temp dir for the duration of a
 * describe block. The real checkout may have the model downloaded (models/ is
 * gitignored), so the "model absent" tests must not depend on it.
 */
const EMPTY_MODEL_DIR = `/tmp/semguard-empty-model-dir-${process.pid}`;

function withEmptyModelDir(): { restore(): void } {
  const prior = process.env.GUARD_MODEL_DIR;
  mkdirSync(EMPTY_MODEL_DIR, { recursive: true });
  process.env.GUARD_MODEL_DIR = EMPTY_MODEL_DIR;
  return {
    restore() {
      if (prior === undefined) delete process.env.GUARD_MODEL_DIR;
      else process.env.GUARD_MODEL_DIR = prior;
      rmSync(EMPTY_MODEL_DIR, { recursive: true, force: true });
    },
  };
}

describe('PromptGuard layer without the model', () => {
  let modelDir: { restore(): void };
  beforeAll(() => { modelDir = withEmptyModelDir(); });
  afterAll(() => { modelDir.restore(); });

  it('model status reports absent in a fresh checkout (models/ is gitignored)', () => {
    const status = getPromptGuardModelStatus();
    expect(status.present).toBe(false);
    expect(status.files.every((f) => f.bytes === 0)).toBe(true);
  });

  it('promptGuardCheck fails open with a clear "modelo ausente" error', async () => {
    const res = await promptGuardCheck('texto de prueba');
    expect(res.verdict).toBe('error');
    expect(res.detail).toBe('modelo ausente');
  });
});

describe('ollama guard model management (mocked fetch)', () => {
  it('ollamaGuardModelStatus reports present when /api/tags lists the model', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ models: [{ name: 'llama-guard3:1b' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const cfg = { ...defaultSemanticGuardConfig(), llmModel: 'llama-guard3:1b' };
    const status = await ollamaGuardModelStatus(cfg, fetchImpl);
    expect(status.checked).toBe(true);
    expect(status.present).toBe(true);
  });

  it('ollamaGuardModelStatus is checked:false when the box is unreachable', async () => {
    const failing = (async () => {
      throw new Error('connect ECONNREFUSED');
    }) as unknown as typeof fetch;
    const status = await ollamaGuardModelStatus(defaultSemanticGuardConfig(), failing);
    expect(status.checked).toBe(false);
    expect(status.present).toBe(false);
    expect(status.error).toBeTruthy();
  });

  it('ollamaPullGuardModel posts /api/pull with stream:false', async () => {
    let pulledBody: any = null;
    let pulledUrl = '';
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      pulledUrl = String(input);
      pulledBody = JSON.parse(String(init?.body));
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const cfg = { ...defaultSemanticGuardConfig(), llmModel: 'llama-guard3:1b' };
    const res = await ollamaPullGuardModel(cfg, fetchImpl);
    expect(res.ok).toBe(true);
    expect(pulledUrl).toContain('/api/pull');
    expect(pulledBody).toEqual({ name: 'llama-guard3:1b', stream: false });
  });

  it('ollamaPullGuardModel surfaces HTTP errors', async () => {
    const failing = (async () => new Response('nope', { status: 404 })) as unknown as typeof fetch;
    const res = await ollamaPullGuardModel(defaultSemanticGuardConfig(), failing);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('404');
  });
});

describe('downloadPromptGuardModel (mocked fetch)', () => {
  let modelDir: { restore(): void };
  beforeAll(() => { modelDir = withEmptyModelDir(); });
  afterAll(() => { modelDir.restore(); });

  it('fails cleanly when the repo is unreachable (no partial state)', async () => {
    const failing = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    const res = await downloadPromptGuardModel(failing);
    expect(res.ok).toBe(false);
    expect(res.error).toBeTruthy();
    // The real model dir must remain absent so the UI keeps the right badge.
    expect(getPromptGuardModelStatus().present).toBe(false);
  });
});
