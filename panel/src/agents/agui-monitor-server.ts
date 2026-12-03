/**
 * agui-monitor-server.ts - Server side of the AG-UI live monitor (CW-134).
 *
 * Two responsibilities:
 *
 * 1. Upstream line sources: connects to the configured endpoint
 *    (`agui_endpoint_url`, or SgChat MCP bridge base URL + `/chat/stream` by
 *    default — confirmed by SgChat 2026-09-23, CW-134 fase 2) and yields
 *    event payloads. http(s):// is read as SSE (POST with `X-Tenant-Id` +
 *    `Authorization: Bearer <panel JWT>` auth); ws(s):// as WebSocket. Both
 *    are injectable for tests. The browser cannot talk to the peer directly
 *    (CSP connect-src 'self'), so the panel re-streams same-origin.
 *
 * 2. Admin routes (all requireAuth, all fail-closed when the
 *    `agui_live_monitor` flag is OFF):
 *    - GET /admin/agentic/monitor         -> live monitor page
 *    - GET /admin/agentic/monitor/config  -> JSON config for the client
 *    - GET /admin/agentic/monitor/stream  -> same-origin SSE re-stream
 *
 * Render rule of agentic_events_v1: unknown events never crash the pipeline;
 * an unreachable upstream is a controlled connection-error state, not a 500.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  AGUI_HARD_CAPS,
  AGUI_PRESETS,
  getAguiEndpoint,
  isAguiMonitorEnabled,
} from './agui-monitor-feature';
import { aguiMonitorDisabledPage, aguiMonitorPage } from './agui-monitor-views';
import {
  clearSgChatJwtCache,
  getSgChatJwtToken,
  getSgChatMcpConfig,
} from '../mcp/sgchat';

/**
 * @summary Minimal async-iterable message source (used for WebSocket).
 */
export interface MessageStream {
  [Symbol.asyncIterator](): AsyncIterator<string>;
}

export interface UpstreamDeps {
  fetchImpl?: typeof fetch;
  wsFactory?: (url: string) => MessageStream;
  signal?: AbortSignal;
  /** HTTP method for SSE endpoints (SgChat /chat/stream uses POST). */
  method?: string;
  /** Extra request headers (auth, tenant, content type). */
  headers?: Record<string, string>;
  /** Request body for POST SSE endpoints. */
  body?: string;
}

/**
 * @summary Reads an SSE response body and yields the `data` payloads
 * (framing stripped). Comment lines and heartbeats are skipped.
 */
export async function* readSseDataLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      for (let idx = buffer.indexOf('\n'); idx >= 0; idx = buffer.indexOf('\n')) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':')) continue;
        // SSE control lines (event name, id, retry) carry no payload; only
        // `data:` lines (or bare non-SSE lines, kept for compat) are yielded.
        if (trimmed.startsWith('event:')) continue;
        yield trimmed.startsWith('data:') ? trimmed.slice(5).trimStart() : trimmed;
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* stream already closed */
    }
  }
}

/**
 * @summary Connects to an http(s) endpoint and yields SSE data payloads.
 * Honours the injected method/headers/body (SgChat /chat/stream is an
 * authenticated POST), defaults to GET otherwise.
 */
export async function* streamHttpEventLines(
  endpoint: string,
  deps: UpstreamDeps = {}
): AsyncGenerator<string> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const res = await fetchImpl(endpoint, {
    method: deps.method ?? 'GET',
    headers: { accept: 'text/event-stream', ...deps.headers },
    body: deps.body,
    signal: deps.signal,
  });
  if (!res.ok || !res.body) throw new Error(`upstream HTTP ${res.status}`);
  yield* readSseDataLines(res.body);
}

/**
 * @summary Default WebSocket factory: wraps the runtime WebSocket into an
 * async-iterable of message payloads, ending on close/error.
 */
function browserWsFactory(url: string): MessageStream {
  const ws = new WebSocket(url);
  const queue: string[] = [];
  const waiters: Array<() => void> = [];
  let settled = false;
  const push = () => { for (const fn of waiters.splice(0)) fn(); };
  ws.addEventListener('message', (ev) => {
    queue.push(String(ev.data));
    push();
  });
  ws.addEventListener('close', () => {
    settled = true;
    push();
  });
  ws.addEventListener('error', () => {
    settled = true;
    push();
  });
  return {
    [Symbol.asyncIterator](): AsyncIterator<string> {
      return {
        next(): Promise<IteratorResult<string>> {
          if (queue.length > 0) return Promise.resolve({ value: queue.shift()!, done: false });
          if (settled) return Promise.resolve({ value: undefined as never, done: true });
          return new Promise((resolve) => {
            waiters.push(() => {
              if (queue.length > 0) resolve({ value: queue.shift()!, done: false });
              else resolve({ value: undefined as never, done: true });
            });
          });
        },
      };
    },
  };
}

/**
 * @summary Connects to a ws(s) endpoint and yields message payloads.
 */
export async function* streamWsEventLines(
  endpoint: string,
  deps: UpstreamDeps = {}
): AsyncGenerator<string> {
  const factory = deps.wsFactory ?? browserWsFactory;
  for await (const message of factory(endpoint)) {
    const trimmed = message.trim();
    if (trimmed) yield trimmed;
  }
}

/**
 * @summary Yields event payloads from the configured upstream, choosing the
 * transport by URL scheme. Throws on unsupported schemes only.
 */
export async function* streamEndpointEvents(
  endpoint: string,
  deps: UpstreamDeps = {}
): AsyncGenerator<string> {
  const url = new URL(endpoint);
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    yield* streamHttpEventLines(endpoint, deps);
    return;
  }
  if (url.protocol === 'ws:' || url.protocol === 'wss:') {
    yield* streamWsEventLines(endpoint, deps);
    return;
  }
  throw new Error(`unsupported upstream scheme: ${url.protocol}`);
}

/**
 * @summary Authenticated SgChat chat stream (CW-134 fase 2). POSTs to the
 * configured endpoint (see getAguiEndpoint) with `Content-Type: application/
 * json`, `X-Tenant-Id` and `Authorization: Bearer <panel JWT>` (reusing the
 * MCP bridge credentials + in-memory JWT cache). `body.agui` activates the
 * SgChat AG-UI hint. On HTTP 401 the JWT cache is cleared and the request is
 * retried once with a fresh token. Non-http(s) endpoints (including the inert
 * default placeholder) fall through to the generic scheme dispatch.
 */
export async function* streamSgChatChatStream(
  deps: UpstreamDeps = {}
): AsyncGenerator<string> {
  const endpoint = getAguiEndpoint();
  const url = new URL(endpoint);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    yield* streamEndpointEvents(endpoint, deps);
    return;
  }
  const cfg = getSgChatMcpConfig();
  for (let attempt = 0; ; attempt++) {
    const token = await getSgChatJwtToken();
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (cfg.tenantId) headers['x-tenant-id'] = cfg.tenantId;
    if (token) headers.authorization = `Bearer ${token}`;
    try {
      yield* streamHttpEventLines(endpoint, {
        ...deps,
        method: 'POST',
        headers,
        body: JSON.stringify({ agui: true }),
      });
      return;
    } catch (err: any) {
      const unauthorized = typeof err?.message === 'string' && err.message.includes('HTTP 401');
      if (unauthorized && attempt === 0) {
        clearSgChatJwtCache();
        continue;
      }
      throw err;
    }
  }
}

/**
 * @summary Registers the AG-UI monitor admin routes.
 */
export function registerAguiMonitorRoutes(
  app: any,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response
): void {
  app.get('/admin/agentic/monitor', requireAuth((c: any, user: any) => {
    if (!isAguiMonitorEnabled()) {
      return renderHtml(c, aguiMonitorDisabledPage(user));
    }
    return renderHtml(c, aguiMonitorPage(user));
  }));

  app.get('/admin/agentic/monitor/config', requireAuth((c: any) => {
    if (!isAguiMonitorEnabled()) {
      return c.json({ error: 'Función no activada.' }, 403);
    }
    return c.json({
      enabled: true,
      streamUrl: '/admin/agentic/monitor/stream',
      endpoint: getAguiEndpoint(),
      presets: AGUI_PRESETS,
      hardCaps: AGUI_HARD_CAPS,
    });
  }));

  app.get('/admin/agentic/monitor/stream', requireAuth(async (c: any) => {
    if (!isAguiMonitorEnabled()) {
      return c.json({ error: 'Función no activada.' }, 403);
    }
    const encoder = new TextEncoder();
    const signal: AbortSignal | undefined = c.req?.raw?.signal;
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const payload of streamSgChatChatStream({ signal })) {
            const clean = payload.replace(/\r?\n/g, ' ').trim();
            if (clean) controller.enqueue(encoder.encode(`data: ${clean}\n\n`));
          }
        } catch {
          // Upstream unreachable or aborted: close the stream. The client
          // shows the connection-error state and retries with backoff.
        } finally {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      },
    });
    return new Response(body, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  }));
}
