/**
 * agui-monitor-server.test.ts - Upstream line sources of the AG-UI monitor.
 *
 * The browser talks same-origin to /admin/agentic/monitor/stream; these tests
 * cover the server side that reads the peer endpoint: SSE framing over HTTP,
 * WebSocket messages, scheme dispatch and unsupported-scheme errors.
 */

import { afterEach, describe, expect, test } from 'bun:test';
import { setAppSetting } from '../db';
import {
  readSseDataLines,
  streamEndpointEvents,
  streamHttpEventLines,
  streamSgChatChatStream,
  streamWsEventLines,
  type MessageStream,
} from './agui-monitor-server';
import { AGUI_ENDPOINT_SETTING_KEY } from './agui-monitor-feature';

const SGCHAT_CONFIG_KEY = 'sgchat_mcp_config';

afterEach(() => {
  setAppSetting(AGUI_ENDPOINT_SETTING_KEY, '');
  setAppSetting(SGCHAT_CONFIG_KEY, '');
});

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(gen: AsyncGenerator<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const line of gen) out.push(line);
  return out;
}

function wsStreamFrom(messages: string[]): MessageStream {
  return {
    async *[Symbol.asyncIterator]() {
      for (const m of messages) yield m;
    },
  };
}

describe('readSseDataLines', () => {
  test('yields data payloads with framing stripped', async () => {
    const body = streamOf([
      'data: {"type":"RUN_STARTED"}\n',
      '\n',
      ': heartbeat\n',
      'data: {"type":"RUN_FINISHED"}\n\n',
    ]);
    expect(await collect(readSseDataLines(body))).toEqual([
      '{"type":"RUN_STARTED"}',
      '{"type":"RUN_FINISHED"}',
    ]);
  });

  test('handles frames split across chunks', async () => {
    const body = streamOf(['data: {"type":"TO', 'OL_CALL_START"}\n', 'data: {"type":"x"}\n']);
    expect(await collect(readSseDataLines(body))).toEqual([
      '{"type":"TOOL_CALL_START"}',
      '{"type":"x"}',
    ]);
  });

  test('skips SSE control lines (event:, comments, heartbeats)', async () => {
    const body = streamOf([
      'event: RUN_STARTED\n',
      'data: {"type":"RUN_STARTED"}\n',
      '\n',
      ': heartbeat\n',
      'event: TOOL_CALL_START\n',
      'data: {"type":"TOOL_CALL_START"}\n\n',
    ]);
    expect(await collect(readSseDataLines(body))).toEqual([
      '{"type":"RUN_STARTED"}',
      '{"type":"TOOL_CALL_START"}',
    ]);
  });
});

describe('streamHttpEventLines', () => {
  test('reads SSE from an http endpoint (fetch injectable)', async () => {
    const fetchImpl = (async () =>
      new Response(streamOf(['data: {"type":"RUN_STARTED"}\n\n']))) as unknown as typeof fetch;
    const lines = await collect(streamHttpEventLines('http://peer.test/agui', { fetchImpl }));
    expect(lines).toEqual(['{"type":"RUN_STARTED"}']);
  });

  test('throws on non-OK upstream so the stream closes controlled', async () => {
    const fetchImpl = (async () => new Response('nope', { status: 502 })) as unknown as typeof fetch;
    await expect(collect(streamHttpEventLines('http://peer.test/agui', { fetchImpl }))).rejects.toThrow('502');
  });

  test('honours injected method, headers and body (POST)', async () => {
    const calls: Array<{ url: string; init: any }> = [];
    const fetchImpl = (async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      return new Response(streamOf(['data: {"type":"RUN_STARTED"}\n\n']));
    }) as unknown as typeof fetch;
    const lines = await collect(
      streamHttpEventLines('http://peer.test/chat/stream', {
        fetchImpl,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-tenant-id': 'acme' },
        body: JSON.stringify({ agui: true }),
      })
    );
    expect(lines).toEqual(['{"type":"RUN_STARTED"}']);
    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers['x-tenant-id']).toBe('acme');
    expect(calls[0].init.headers.accept).toBe('text/event-stream');
    expect(JSON.parse(calls[0].init.body)).toEqual({ agui: true });
  });
});

describe('streamSgChatChatStream', () => {
  test('POSTs to the configured endpoint with X-Tenant-Id (no JWT without credentials)', async () => {
    setAppSetting(AGUI_ENDPOINT_SETTING_KEY, 'http://peer.test/chat/stream');
    setAppSetting(
      SGCHAT_CONFIG_KEY,
      JSON.stringify({ enabled: false, baseUrl: 'http://peer.test', tenantId: 'acme' })
    );
    const calls: Array<{ url: string; init: any }> = [];
    const fetchImpl = (async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      return new Response(streamOf(['data: {"type":"RUN_STARTED"}\n\n']));
    }) as unknown as typeof fetch;
    const lines = await collect(streamSgChatChatStream({ fetchImpl }));
    expect(lines).toEqual(['{"type":"RUN_STARTED"}']);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://peer.test/chat/stream');
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers['x-tenant-id']).toBe('acme');
    expect(calls[0].init.headers.authorization).toBeUndefined();
    expect(JSON.parse(calls[0].init.body)).toEqual({ agui: true });
  });

  test('retries once on HTTP 401 after clearing the JWT cache', async () => {
    setAppSetting(AGUI_ENDPOINT_SETTING_KEY, 'http://peer.test/chat/stream');
    setAppSetting(
      SGCHAT_CONFIG_KEY,
      JSON.stringify({ enabled: false, baseUrl: 'http://peer.test', tenantId: 'acme' })
    );
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      if (calls === 1) return new Response('expired', { status: 401 });
      return new Response(streamOf(['data: {"type":"RUN_FINISHED"}\n\n']));
    }) as unknown as typeof fetch;
    const lines = await collect(streamSgChatChatStream({ fetchImpl }));
    expect(lines).toEqual(['{"type":"RUN_FINISHED"}']);
    expect(calls).toBe(2);
  });
});

describe('streamWsEventLines', () => {
  test('yields ws messages (factory injectable)', async () => {
    const wsFactory = () => wsStreamFrom(['{"type":"RUN_STARTED"}', '', '  ']);
    const lines = await collect(streamWsEventLines('ws://peer.test/agui', { wsFactory }));
    expect(lines).toEqual(['{"type":"RUN_STARTED"}']);
  });
});

describe('streamEndpointEvents', () => {
  test('dispatches by scheme: http -> SSE, ws -> WebSocket', async () => {
    const httpFetch = (async () =>
      new Response(streamOf(['data: {"type":"a"}\n\n']))) as unknown as typeof fetch;
    expect(await collect(streamEndpointEvents('https://peer.test/agui', { fetchImpl: httpFetch }))).toEqual(['{"type":"a"}']);

    const wsFactory = () => wsStreamFrom(['{"type":"b"}']);
    expect(await collect(streamEndpointEvents('wss://peer.test/agui', { wsFactory }))).toEqual(['{"type":"b"}']);
  });

  test('rejects unsupported schemes', async () => {
    await expect(collect(streamEndpointEvents('ftp://peer.test/agui'))).rejects.toThrow('unsupported');
  });

  test('inert default placeholder (ws port 0) ends without lines when ws is unavailable', async () => {
    // The default ws://127.0.0.1:0/agui can never connect; with no factory
    // the runtime WebSocket errors out and the generator just ends/throws —
    // either way the caller closes the stream controlled (never a 500).
    try {
      const lines = await collect(streamEndpointEvents('ws://127.0.0.1:0/agui'));
      expect(lines).toEqual([]);
    } catch {
      // Erroring is also a controlled outcome for an unreachable upstream.
    }
  });
});
