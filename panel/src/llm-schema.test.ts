/**
 * llm-schema.test.ts - Unit tests for guaranteed structured output (CW-195).
 *
 * These tests validate that the `schema` option is translated per provider
 * family (Ollama -> `format`, OpenAI-compatible -> `response_format`
 * json_schema, verified with a mocked fetch), and that `chatWithSchema`
 * validates the parsed response against the schema, retries once with
 * temperature 0 plus a correction message on broken output, and throws a
 * typed LlmSchemaError after two failed attempts.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'bun:test';

/** Dispatcher under test (translates `schema` per provider family). */
let generateWithConfig: typeof import('./llm').generateWithConfig;
/** Structured-output helper under test. */
let chatWithSchema: typeof import('./llm').chatWithSchema;
/** Typed error expected after two broken attempts. */
let LlmSchemaError: typeof import('./llm').LlmSchemaError;
/** Test-only hook that replaces the real provider executor with a stub. */
let __setProviderExecutorForTest: typeof import('./llm').__setProviderExecutorForTest;

/** Schema de ejemplo: veredicto del critic del orquestador. */
const VERDICT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['verdict'],
  properties: {
    verdict: { type: 'string', enum: ['PASS', 'REVISE', 'FAIL'] },
    reasons: { type: 'array', items: { type: 'string' } },
  },
};

const VALID_VERDICT = '{"verdict":"PASS","reasons":["tiene CTA"]}';

/**
 * mockFetch - Replace globalThis.fetch with a stub that records request
 * bodies and returns a canned OpenAI-shaped chat completion.
 *
 * @param captured - Array that receives `{url, body}` per request.
 * @returns Restore function to put the original fetch back.
 */
function mockFetch(captured: Array<{ url: string; body: any }>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    captured.push({ url: String(input), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as any;
  return () => {
    globalThis.fetch = original;
  };
}

/**
 * makeStubGenerate - Build an injectable generate fn with scripted responses.
 *
 * @param responses - Ordered responses; the last one repeats if exhausted.
 * @returns The fn plus the recorded calls (prompt/temperature/schema per call).
 */
function makeStubGenerate(responses: Array<{ text: string } | { error: string }>): {
  fn: (opts: any) => Promise<any>;
  calls: Array<{ prompt: string; temperature?: number; schema?: unknown }>;
} {
  const calls: Array<{ prompt: string; temperature?: number; schema?: unknown }> = [];
  const fn = async (opts: any) => {
    calls.push({ prompt: opts.prompt, temperature: opts.temperature, schema: opts.schema });
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    if ('error' in r) {
      return { success: false, text: '', provider: 'mock', model: 'm', error: r.error };
    }
    return { success: true, text: r.text, provider: 'mock', model: 'm' };
  };
  return { fn, calls };
}

/**
 * LLM structured output (CW-195)
 *
 * Verifies per-provider schema translation and the chatWithSchema contract
 * (validate + one correction retry + typed error).
 */
describe('LLM structured output (schema)', () => {
  /**
   * beforeAll - Import the LLM module with a cache-busting query.
   */
  beforeAll(async () => {
    // Hermetic: guard config pinned off (a fresh test DB has the guard ON and no Ollama reachable).
    { const g = await import('./guardrails'); __guardPrev = g.getGuardrailConfig(); g.saveGuardrailConfig({ ...__guardPrev, enabled: false }); }
    const mod = await import(`./llm?llm-schema-test=${Date.now()}`);
    generateWithConfig = mod.generateWithConfig;
    chatWithSchema = mod.chatWithSchema;
    LlmSchemaError = mod.LlmSchemaError;
    __setProviderExecutorForTest = mod.__setProviderExecutorForTest;
  });

  beforeEach(() => {
    __setProviderExecutorForTest(undefined);
  });

  afterEach(() => {
    __setProviderExecutorForTest(undefined);
  });

  describe('schema translation per provider family (mocked fetch)', () => {
    it('Ollama receives the schema as `format`', async () => {
      const captured: Array<{ url: string; body: any }> = [];
      const restore = mockFetch(captured);
      try {
        const result = await generateWithConfig(
          { prompt: 'Devolveme un JSON', schema: VERDICT_SCHEMA },
          { provider: 'ollama', endpoint: 'http://127.0.0.1:11434', api_key: '', model: 'llama3.1' },
          'sys',
          0.7,
          100
        );
        expect(result.success).toBe(true);
        expect(captured).toHaveLength(1);
        expect(captured[0].url).toContain('/v1/chat/completions');
        expect(captured[0].body.format).toEqual(VERDICT_SCHEMA);
        expect(captured[0].body.response_format).toBeUndefined();
      } finally {
        restore();
      }
    });

    it('OpenAI-compatible (OpenRouter) receives `response_format` json_schema', async () => {
      const captured: Array<{ url: string; body: any }> = [];
      const restore = mockFetch(captured);
      try {
        const result = await generateWithConfig(
          { prompt: 'Devolveme un JSON', schema: VERDICT_SCHEMA },
          { provider: 'openrouter', endpoint: 'https://openrouter.ai/api/v1', api_key: 'sk-or-test', model: 'gpt-4o-mini' },
          'sys',
          0.7,
          100
        );
        expect(result.success).toBe(true);
        expect(captured).toHaveLength(1);
        expect(captured[0].url).toContain('/chat/completions');
        expect(captured[0].body.response_format).toEqual({
          type: 'json_schema',
          json_schema: { name: 'response', schema: VERDICT_SCHEMA },
        });
        expect(captured[0].body.format).toBeUndefined();
      } finally {
        restore();
      }
    });

    it('other OpenAI-compatible families (groq/generic) use the same translation', async () => {
      const captured: Array<{ url: string; body: any }> = [];
      const restore = mockFetch(captured);
      try {
        await generateWithConfig(
          { prompt: 'x', schema: VERDICT_SCHEMA },
          { provider: 'groq', endpoint: 'https://api.groq.com/openai/v1', api_key: 'k', model: 'llama-3' },
          'sys',
          0.7,
          100
        );
        expect(captured[0].body.response_format.json_schema.name).toBe('response');
        expect(captured[0].body.response_format.json_schema.schema).toEqual(VERDICT_SCHEMA);
      } finally {
        restore();
      }
    });

    it('requests without schema send neither `format` nor `response_format`', async () => {
      const captured: Array<{ url: string; body: any }> = [];
      const restore = mockFetch(captured);
      try {
        await generateWithConfig(
          { prompt: 'x' },
          { provider: 'openrouter', endpoint: 'https://openrouter.ai/api/v1', api_key: 'k', model: 'm' },
          'sys',
          0.7,
          100
        );
        expect(captured[0].body.format).toBeUndefined();
        expect(captured[0].body.response_format).toBeUndefined();
      } finally {
        restore();
      }
    });
  });

  describe('chatWithSchema', () => {
    it('returns the parsed value when the response validates on first attempt', async () => {
      const { fn, calls } = makeStubGenerate([{ text: VALID_VERDICT }]);
      const result = await chatWithSchema({
        prompt: 'Evaluá el borrador',
        system: 'Sos el critic',
        temperature: 0.2,
        schema: VERDICT_SCHEMA,
        generate: fn,
      });
      expect(result.data).toEqual({ verdict: 'PASS', reasons: ['tiene CTA'] });
      expect(result.text).toBe(VALID_VERDICT);
      expect(result.provider).toBe('mock');
      expect(calls).toHaveLength(1);
      expect(calls[0].schema).toEqual(VERDICT_SCHEMA);
      expect(calls[0].temperature).toBe(0.2);
    });

    it('retries once with temperature 0 and a correction message on broken JSON', async () => {
      const { fn, calls } = makeStubGenerate([
        { text: 'no hay ningun json aca' },
        { text: VALID_VERDICT },
      ]);
      const result = await chatWithSchema({
        prompt: 'Evaluá el borrador',
        schema: VERDICT_SCHEMA,
        generate: fn,
      });
      expect(result.data).toEqual({ verdict: 'PASS', reasons: ['tiene CTA'] });
      expect(calls).toHaveLength(2);
      // Reintento con correccion: temperatura 0, prompt original + explicacion.
      expect(calls[1].temperature).toBe(0);
      expect(calls[1].prompt).toContain('Evaluá el borrador');
      expect(calls[1].prompt).toContain('no cumplió el formato JSON requerido');
    });

    it('retries when the JSON parses but violates the schema (bad enum)', async () => {
      const { fn, calls } = makeStubGenerate([
        { text: '{"verdict":"MAYBE"}' },
        { text: VALID_VERDICT },
      ]);
      const result = await chatWithSchema({
        prompt: 'Evaluá',
        schema: VERDICT_SCHEMA,
        generate: fn,
      });
      expect(result.data).toEqual({ verdict: 'PASS', reasons: ['tiene CTA'] });
      expect(calls).toHaveLength(2);
    });

    it('retries when the JSON parses but misses a required field', async () => {
      const { fn, calls } = makeStubGenerate([
        { text: '{"reasons":["sin veredicto"]}' },
        { text: VALID_VERDICT },
      ]);
      const result = await chatWithSchema({
        prompt: 'Evaluá',
        schema: VERDICT_SCHEMA,
        generate: fn,
      });
      expect(result.data).toEqual({ verdict: 'PASS', reasons: ['tiene CTA'] });
      expect(calls).toHaveLength(2);
    });

    it('also retries when generation itself fails (provider error)', async () => {
      const { fn, calls } = makeStubGenerate([
        { error: 'HTTP 500: Internal Server Error' },
        { text: VALID_VERDICT },
      ]);
      const result = await chatWithSchema({
        prompt: 'Evaluá',
        schema: VERDICT_SCHEMA,
        generate: fn,
      });
      expect(result.data).toEqual({ verdict: 'PASS', reasons: ['tiene CTA'] });
      expect(calls).toHaveLength(2);
    });

    it('throws a typed LlmSchemaError after two broken attempts', async () => {
      const { fn, calls } = makeStubGenerate([{ text: 'respuesta rota' }]);
      let caught: any;
      try {
        await chatWithSchema({
          prompt: 'Evaluá',
          schema: VERDICT_SCHEMA,
          generate: fn,
        });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(LlmSchemaError);
      expect(caught.code).toBe('LLM_SCHEMA_VALIDATION');
      expect(caught.attempts).toBe(2);
      expect(caught.lastRaw).toBe('respuesta rota');
      expect(calls).toHaveLength(2);
    });
  });

  describe('schema threading through the router', () => {
    // Hermetic: the router needs one active config (other test files may have emptied llm_configs).
    let seededConfigId: number | null = null;
    beforeAll(async () => {
      const { db } = await import('./db');
      const active = db.prepare('SELECT COUNT(*) AS n FROM llm_configs WHERE is_active = 1').get() as { n: number };
      if (active.n === 0) {
        seededConfigId = Number(db.prepare(`INSERT INTO llm_configs (provider, name, endpoint, api_key, model, is_active, is_default, sort_order)
          VALUES ('openrouter', 'llm-schema-test', 'https://openrouter.ai/api/v1', 'test-key', 'test-model', 1, 1, 0)`).run().lastInsertRowid);
      }
    });
    afterAll(async () => {
      if (seededConfigId !== null) { const { db } = await import('./db'); db.prepare('DELETE FROM llm_configs WHERE id = ?').run(seededConfigId); }
    });
    it('generateContent forwards options.schema to the router request (injected executor)', async () => {
      let seenSchema: unknown = 'not-set';
      __setProviderExecutorForTest(async (_provider, request) => {
        seenSchema = (request as { schema?: unknown }).schema;
        return { success: true, text: VALID_VERDICT, model: 'm' };
      });
      const result = await chatWithSchema({
        prompt: 'Evaluá el borrador y responde solo JSON',
        system: 'Sos el critic',
        schema: VERDICT_SCHEMA,
      });
      expect(seenSchema).toEqual(VERDICT_SCHEMA);
      expect(result.data).toEqual({ verdict: 'PASS', reasons: ['tiene CTA'] });
    });
  });
});

// Restore the guard config pinned off above.
let __guardPrev: any = null;
afterAll(async () => { if (__guardPrev) { const g = await import('./guardrails'); g.saveGuardrailConfig(__guardPrev); } });
