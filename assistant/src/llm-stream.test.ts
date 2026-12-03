/**
 * llm-stream.test.ts - Streaming (SSE) behavior of the provider cascade.
 *
 * Covers:
 *  - routeChat(onToken) forwards the callback to the provider call and
 *    returns the full accumulated text.
 *  - When the streaming attempt of a provider fails, the SAME provider is
 *    retried non-streaming before cascading to the next provider.
 *  - callOpenAiCompatible consumes an SSE body (`data:` lines, `[DONE]`
 *    terminator); callOllama consumes the native NDJSON stream (one JSON
 *    object per line, `done: true` at the end). Both emit deltas in order
 *    and return the joined text.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { __setProviderCallForTest, callOpenAiCompatible, callOllama, routeChat } from './llm';

const PROVIDER: any = {
  name: 'stub', kind: 'openai_compatible', endpoint: 'http://stub', apiKey: 'k',
  model: 'm', priority: 0, timeoutMs: 1000, temperature: 0.4, maxTokens: 800,
};

afterEach(() => __setProviderCallForTest());

describe('routeChat streaming', () => {
  test('emits tokens in order and returns accumulated text', async () => {
    const seen: string[] = [];
    __setProviderCallForTest(async (_p, _m, _s, opts) => {
      expect(opts?.onToken).toBeFunction();
      for (const t of ['{"texto":"Hola ', 'mundo"}']) {
        seen.push(t);
        opts!.onToken!(t);
      }
      return { success: true, text: '{"texto":"Hola mundo"}' };
    });
    const result = await routeChat('sys', [], 'hola', [PROVIDER], (t) => seen.push('cb:' + t));
    expect(result.success).toBe(true);
    expect(result.text).toBe('{"texto":"Hola mundo"}');
    expect(seen).toEqual(['{"texto":"Hola ', 'cb:{"texto":"Hola ', 'mundo"}', 'cb:mundo"}']);
  });

  test('streaming failure falls back to non-stream on the SAME provider', async () => {
    const calls: (boolean | undefined)[] = [];
    __setProviderCallForTest(async (_p, _m, _s, opts) => {
      calls.push(!!opts?.onToken);
      if (opts?.onToken) return { success: false, text: '', error: 'stream roto' };
      return { success: true, text: '{"texto":"ok"}' };
    });
    const result = await routeChat('sys', [], 'hola', [PROVIDER], () => {});
    expect(result.success).toBe(true);
    expect(calls).toEqual([true, false]); // intento stream, retry sin stream
  });

  test('both attempts failing cascades to the next provider', async () => {
    const calls: string[] = [];
    __setProviderCallForTest(async (provider, _m, _s, opts) => {
      calls.push(provider.name + (opts?.onToken ? ':stream' : ':plain'));
      if (provider.name === 'first') return { success: false, text: '', error: 'down' };
      return { success: true, text: '{"texto":"segundo"}' };
    });
    const second = { ...PROVIDER, name: 'second' };
    const first = { ...PROVIDER, name: 'first' };
    const result = await routeChat('sys', [], 'hola', [first, second], () => {});
    expect(result.success).toBe(true);
    expect(result.provider).toBe('second');
    expect(calls).toEqual(['first:stream', 'first:plain', 'second:stream']);
  });

  test('without onToken the call is plain (no streaming attempt)', async () => {
    const calls: (boolean | undefined)[] = [];
    __setProviderCallForTest(async (_p, _m, _s, opts) => {
      calls.push(!!opts?.onToken);
      return { success: true, text: '{"texto":"ok"}' };
    });
    const result = await routeChat('sys', [], 'hola', [PROVIDER]);
    expect(result.success).toBe(true);
    expect(calls).toEqual([false]);
  });
});

/** Build a fetch Response whose body is an SSE stream of delta chunks. */
function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

describe('stream consumption (callOpenAiCompatible SSE / callOllama NDJSON)', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });

  test('callOpenAiCompatible streams deltas and returns joined text', async () => {
    globalThis.fetch = (async () => sseResponse(['{"texto":"Hola', ' mun', 'do"}'])) as any;
    const tokens: string[] = [];
    const result = await callOpenAiCompatible(PROVIDER, [{ role: 'user', content: 'hola' }], new AbortController().signal, {
      onToken: (t) => tokens.push(t),
    });
    expect(result.success).toBe(true);
    expect(result.text).toBe('{"texto":"Hola mundo"}');
    expect(tokens).toEqual(['{"texto":"Hola', ' mun', 'do"}']);
  });

  test('callOllama streams native NDJSON deltas and tolerates a malformed line', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(
          '{oops-not-json}\n\n'
          + '{"message":{"content":"ab"},"done":false}\n'
          + '{"message":{"content":"c"},"done":false}\n'
          + '{"done":true}\n',
        ));
        controller.close();
      },
    });
    globalThis.fetch = (async () => new Response(stream)) as any;
    const tokens: string[] = [];
    const result = await callOllama({ ...PROVIDER, kind: 'ollama' }, [{ role: 'user', content: 'hola' }], new AbortController().signal, {
      onToken: (t) => tokens.push(t),
    });
    expect(result.success).toBe(true);
    expect(result.text).toBe('abc');
    expect(tokens).toEqual(['ab', 'c']);
  });

  test('callOllama posts to the native /api/chat endpoint with format json', async () => {
    let seenUrl = '';
    let seenBody: any = null;
    globalThis.fetch = (async (url: any, init: any) => {
      seenUrl = String(url);
      seenBody = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ message: { content: '{"texto":"ok"}' } }));
    }) as any;
    const result = await callOllama({ ...PROVIDER, kind: 'ollama', endpoint: 'http://ollama:11434' }, [{ role: 'user', content: 'hola' }], new AbortController().signal);
    expect(result).toEqual({ success: true, text: '{"texto":"ok"}' });
    expect(seenUrl).toBe('http://ollama:11434/api/chat');
    expect(seenBody.format).toBe('json');
    expect(seenBody.stream).toBe(false);
    expect(seenBody.options.num_predict).toBe(PROVIDER.maxTokens);
  });

  test('callOllama sets stream true when onToken is given', async () => {
    let seenBody: any = null;
    globalThis.fetch = (async (_url: any, init: any) => {
      seenBody = JSON.parse(String(init.body));
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('{"message":{"content":"x"},"done":false}\n{"done":true}\n'));
          controller.close();
        },
      });
      return new Response(stream);
    }) as any;
    await callOllama({ ...PROVIDER, kind: 'ollama' }, [{ role: 'user', content: 'hola' }], new AbortController().signal, {
      onToken: () => {},
    });
    expect(seenBody.stream).toBe(true);
  });

  test('non-stream path stays unchanged when no onToken is given', async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: 'respuesta' } }] }))) as any;
    const result = await callOpenAiCompatible(PROVIDER, [{ role: 'user', content: 'hola' }], new AbortController().signal);
    expect(result).toEqual({ success: true, text: 'respuesta' });
  });
});
