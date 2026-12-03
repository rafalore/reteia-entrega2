/**
 * provider-test.test.ts - resolveProvider env mapping + pingProvider against a local stub server.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { pingProvider, resolveProvider, __setFetchForTest } from './provider-test';

const TOUCHED: string[] = [];
function setEnv(name: string, value: string | undefined): void {
  TOUCHED.push(name);
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(() => {
  for (const name of TOUCHED.splice(0)) delete process.env[name];
  __setFetchForTest();
});

describe('resolveProvider', () => {
  test('builds a catalog provider from its env family', () => {
    setEnv('ASSISTANT_LLM_GROQ_API_KEY', 'groq-key');
    const p = resolveProvider('groq')!;
    expect(p.name).toBe('groq');
    expect(p.kind).toBe('openai_compatible');
    expect(p.apiKey).toBe('groq-key');
    expect(p.endpoint).toBe('https://api.groq.com/openai/v1');
    expect(p.model).toBe('qwen/qwen3.8-27b');
    expect(p.timeoutMs).toBe(30_000);
  });

  test('model/endpoint/timeout overrides win; missing key → null', () => {
    setEnv('ASSISTANT_LLM_GROQ_API_KEY', 'k');
    setEnv('ASSISTANT_LLM_GROQ_MODEL', 'custom-model');
    setEnv('ASSISTANT_LLM_GROQ_ENDPOINT', 'https://proxy.test/v1/');
    setEnv('ASSISTANT_LLM_GROQ_TIMEOUT_MS', '1234');
    const p = resolveProvider('groq')!;
    expect(p.model).toBe('custom-model');
    expect(p.endpoint).toBe('https://proxy.test/v1');
    expect(p.timeoutMs).toBe(1234);

    setEnv('ASSISTANT_LLM_GROQ_API_KEY', undefined);
    expect(resolveProvider('groq')).toBeNull();
  });

  test('ollama resolves from its own env family with local defaults', () => {
    // A local .env may pin a deployment model (e.g. comway-default); the
    // default-behavior assertion needs a clean slate.
    setEnv('ASSISTANT_LLM_OLLAMA_MODEL', undefined);
    const p = resolveProvider('ollama')!;
    expect(p.kind).toBe('ollama');
    expect(p.model).toBe('qwen3:8b');
    setEnv('ASSISTANT_LLM_OLLAMA_MODEL', 'llama3.2');
    setEnv('ASSISTANT_LLM_OLLAMA_ENDPOINT', 'http://127.0.0.1:11434/');
    expect(resolveProvider('ollama')!.model).toBe('llama3.2');
    expect(resolveProvider('ollama')!.endpoint).toBe('http://127.0.0.1:11434');
  });

  test('unknown provider → null', () => {
    expect(resolveProvider('nope')).toBeNull();
  });
});

describe('pingProvider (local stub server)', () => {
  let server: ReturnType<typeof Bun.serve>;
  let baseUrl: string;

  beforeAll(() => {
    server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        await req.json().catch(() => ({}));
        if (url.pathname.includes('/fail')) {
          // Body deliberately echoes the Authorization header: the scrub must hide the key.
          const auth = req.headers.get('authorization') || '';
          return new Response(`{"error":"bad key ${auth}"}`, { status: 401 });
        }
        if (url.pathname.includes('/empty')) {
          return Response.json({ choices: [{ message: { content: '  ' } }] });
        }
        if (url.pathname.endsWith('/chat/completions')) {
          return Response.json({ choices: [{ message: { content: 'pong' } }] });
        }
        return new Response('not found', { status: 404 });
      },
    });
    baseUrl = `http://127.0.0.1:${server.port}`;
  });

  afterAll(() => {
    server.stop(true);
  });

  function stub(name: string, endpoint: string, apiKey = '') {
    return { name, kind: 'openai_compatible' as const, endpoint, apiKey, model: 'm', priority: 0, timeoutMs: 5000, temperature: 0.4, maxTokens: 800 };
  }

  test('ok: 200 + content → ok:true with latency', async () => {
    const result = await pingProvider(stub('fake', `${baseUrl}/ok`));
    expect(result.ok).toBe(true);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.error).toBeUndefined();
  });

  test('failure: error truncated to 200 chars and key never echoed', async () => {
    const result = await pingProvider(stub('fake', `${baseUrl}/fail`, 'super-secret-key'));
    expect(result.ok).toBe(false);
    expect(result.error).toContain('HTTP 401');
    expect(result.error!.length).toBeLessThanOrEqual(200);
    expect(result.error).not.toContain('super-secret-key');
    expect(result.error).toContain('••••');
  });

  test('empty model content → ok:false', async () => {
    const result = await pingProvider(stub('fake', `${baseUrl}/empty`));
    expect(result.ok).toBe(false);
    expect(result.error).toContain('vacía');
  });

  test('unreachable endpoint → ok:false with error message', async () => {
    const result = await pingProvider(stub('fake', 'http://127.0.0.1:1'));
    expect(result.ok).toBe(false);
    expect(result.error?.length).toBeGreaterThan(0);
  });
});
