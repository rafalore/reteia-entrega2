/**
 * @file server.ts
 * @brief HTTP layer of the site assistant (Hono app factory).
 *
 * @description
 * Exported `buildApp()` so tests drive the full API through `app.fetch`
 * against a temp DB — no listeners, no network. Routes:
 *   - `GET  /health`           liveness + feature state (works even when disabled).
 *   - `GET  /`                 branded chat client (chat-page.ts); when the
 *     assistant is disabled it shows an explanatory panel instead.
 *   - `POST /api/chat`         AI-First conversation; `x-session-id` header (auto-created).
 *                              Per-session + per-IP rate limits (CW-147).
 *                              With `"stream": true` in the body it answers
 *                              `text/event-stream`: `token` events per delta
 *                              plus a final `done` event carrying the same
 *                              JSON payload as the non-stream response.
 *   - `POST /api/leads`        public lead capture (honeypot-protected,
 *                              per-IP rate-limited).
 *   - `GET|POST /api/admin/*`  index status/run + lead list; Bearer
 *     `ASSISTANT_ADMIN_TOKEN`, empty token = admin API OFF (401/404 semantics).
 *   - `GET|POST /admin/*`       browser admin UI (F2): `/admin/login` cookie
 *     session + `/admin/ai` tabs + `/admin/wizard` first-run wizard
 *     (admin-auth.ts / admin-ui.ts). Enabled only when the admin token is set.
 *
 * CORS on the public endpoints is pinned by default to the public site
 * origins (`https://comway.com.ar`, `https://www.comway.com.ar`) plus local
 * dev (`http://localhost:4321|4322`); `ASSISTANT_CORS_ORIGINS` overrides the
 * list. The real protection is still the honeypot/rate-limit plus the
 * session limits, not the origin allow-list. When `ASSISTANT_ENABLED=false`
 * the chat/lead endpoints answer 503 with a graceful JSON payload and
 * `/health` still reports `enabled:false` plus `provider_healthy` and
 * `indexed_pages` so the site widget can hard-gate on real availability.
 *
 * Related files:
 *   - `orchestrator.ts`: chat pipeline.
 *   - `leads.ts`: lead parse/persist/notify.
 *   - `indexer.ts`: admin indexing.
 */

import { Hono } from 'hono';
import { config } from './config';
import { handleChat } from './orchestrator';
import { listLeads, notifyLead, parseLeadBody, saveLead, markNotified } from './leads';
import { indexStats, indexStatus, runIndexing } from './indexer';
import { listSources } from './sources';
import { MASTER_PROMPT_VERSION } from './master-prompt';
import { registerAdminAuthRoutes, constantTimeEqual, adminSessionOk, verifyCsrfNonce } from './admin-auth';
import { registerAdminUiRoutes } from './admin-ui';
import { getDb } from './db';
import { newSessionId, sanitizeSessionId } from './sessions';
import { admitIp, clientIpFromRequest } from './iprate';
import { logSecurityEvent } from './security-log';
import { chatPageHtml } from './chat-page';
import { runGuardTest } from './guard';

/** Allowed origins when ASSISTANT_CORS_ORIGINS is not set (public site + local dev). */
const DEFAULT_CORS_ORIGINS = [
  'https://comway.com.ar',
  'https://www.comway.com.ar',
  'http://localhost:4321',
  'http://localhost:4322',
];

/** Resolve Access-Control-Allow-Origin for public endpoints (pinned allow-list). */
export function resolveCorsOrigin(requestOrigin: string | undefined): string | null {
  const raw = process.env.ASSISTANT_CORS_ORIGINS;
  const allowed = (raw === undefined || raw.trim() === ''
    ? DEFAULT_CORS_ORIGINS
    : raw.split(',').map((s) => s.trim()).filter(Boolean));
  if (allowed.includes('*')) return requestOrigin || '*';
  return requestOrigin && allowed.includes(requestOrigin) ? requestOrigin : null;
}

function corsHeaders(origin: string | undefined): Record<string, string> {
  const resolved = resolveCorsOrigin(origin);
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-session-id, Authorization',
    'Access-Control-Max-Age': '600',
  };
  if (resolved) headers['Access-Control-Allow-Origin'] = resolved;
  return headers;
}

function json(c: { json: (body: unknown, status?: number, headers?: Record<string, string>) => Response }, body: unknown, status = 200, headers: Record<string, string> = {}) {
  return c.json(body, status, headers);
}

/** Graceful 503 payload when the feature flag is off. */
function disabledPayload() {
  return {
    ok: false,
    error: 'assistant_disabled',
    mensaje: 'El asistente no está disponible en este momento. Podés explorar el sitio clásico desde el menú principal.',
  };
}

function adminAuthorized(c: { req: { header: (name: string) => string | undefined } }): boolean {
  if (!config.adminToken) return false;
  const auth = c.req.header('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  return token.length > 0 && constantTimeEqual(token, config.adminToken);
}

/**
 * Client IP for the per-IP rate limit (CW-147). Trusts X-Real-IP /
 * X-Forwarded-For because the nginx gateway overwrites them with the real
 * client address; falls back to the socket address, else 'unknown'.
 */
function clientIp(c: { req: { header: (name: string) => string | undefined }; env: unknown }): string {
  const socketIp = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)
    ?.incoming?.socket?.remoteAddress;
  return clientIpFromRequest({
    xRealIp: c.req.header('x-real-ip'),
    xForwardedFor: c.req.header('x-forwarded-for'),
    socketIp,
  });
}

/** 429 payload for both the per-IP and per-session limiters. */
function rateLimitedPayload(retryAfterSec: number | undefined) {
  return { ok: false, error: 'rate_limited', retry_after_sec: retryAfterSec ?? 1 };
}

/** Build the Hono app. Exported for tests and tooling; no listener here. */
export function buildApp() {
  // Open the DB eagerly so /health reflects index state from the first request.
  getDb();

  const app = new Hono();

  // Browser admin UI (F2): login/session + tabs + wizard. Both no-op safely
  // when ASSISTANT_ADMIN_TOKEN is empty (login page reports "Admin API OFF").
  registerAdminAuthRoutes(app);
  registerAdminUiRoutes(app);

  app.get('/health', (c) => {
    const stats = indexStats();
    return c.json(
      {
        status: 'ok',
        enabled: config.enabled,
        provider_healthy: config.llmProviders.length > 0,
        indexed_pages: stats.pages,
        prompt_version: config.masterPromptOverride ? 'custom' : MASTER_PROMPT_VERSION,
        pages: stats.pages,
        chunks: stats.chunks,
      },
      200,
      corsHeaders(c.req.header('Origin'))
    );
  });

  app.get('/', (c) =>
    c.html(chatPageHtml({ enabled: config.enabled, siteUrl: 'https://comway.com.ar' }), 200, {
      'Cache-Control': 'no-store',
      ...corsHeaders(c.req.header('Origin')),
    })
  );

  app.options('/api/chat', (c) => new Response(null, { status: 204, headers: corsHeaders(c.req.header('Origin')) }));
  app.options('/api/leads', (c) => new Response(null, { status: 204, headers: corsHeaders(c.req.header('Origin')) }));

  app.post('/api/chat', async (c) => {
    const headers = corsHeaders(c.req.header('Origin'));
    if (!config.enabled) return json(c, disabledPayload(), 503, headers);

    // CW-147: per-IP backstop. The per-session limit is bypassable (the
    // session id is client-supplied), so a rotated-session attacker still
    // hits this ceiling.
    const ipGate = admitIp(`chat:${clientIp(c)}`);
    if (!ipGate.ok) {
      void logSecurityEvent({ type: 'rate_limited', ip: clientIp(c), snippet: 'POST /api/chat' });
      return json(c, rateLimitedPayload(ipGate.retryAfterSec), 429, {
        ...headers,
        'Retry-After': String(ipGate.retryAfterSec ?? 1),
      });
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return json(c, { ok: false, error: 'invalid_json' }, 400, headers);
    }
    const rawMessage = (body as Record<string, unknown> | null)?.message;
    const message = typeof rawMessage === 'string' ? rawMessage : '';
    const wantStream = (body as Record<string, unknown> | null)?.stream === true;
    const sessionId = sanitizeSessionId(c.req.header('x-session-id')) || newSessionId();

    // SSE mode (AI-First widget streams tokens). Pre-stream failures that are
    // already known here (disabled / per-IP limit / bad body) keep their JSON
    // status codes; once the stream starts, terminal errors ride inside the
    // final `done` event so the client always gets a closing frame.
    if (wantStream) {
      const encoder = new TextEncoder();
      let cancelled = false;
      const sse = new ReadableStream<Uint8Array>({
        async start(controller) {
          const send = (obj: unknown) => {
            if (!cancelled) controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
          };
          // CW-163: never let an unexpected pipeline exception surface its
          // message to the client — log server-side, send a generic error.
          let outcome;
          try {
            outcome = await handleChat({ sessionId, message, ip: clientIp(c), userAgent: c.req.header('user-agent') }, (t) => send({ t }));
          } catch (err) {
            console.error('[chat] unhandled error (SSE):', err);
            send({ ok: false, error: 'internal_error' });
            try { controller.close(); } catch { /* already cancelled */ }
            return;
          }
          if (cancelled) return;
          if (!outcome.ok) {
            send({
              ok: false,
              error: outcome.failure.error,
              ...(outcome.failure.retryAfterSec !== undefined ? { retry_after_sec: outcome.failure.retryAfterSec } : {}),
            });
          } else {
            send({ ok: true, session_id: outcome.meta.session_id, answer: outcome.answer, meta: outcome.meta });
          }
          try { controller.close(); } catch { /* already cancelled */ }
        },
        cancel() { cancelled = true; },
      });
      return new Response(sse, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', ...headers },
      });
    }

    // CW-163: unexpected pipeline exceptions are logged server-side and
    // answered with a generic error — internal details never reach the client.
    let outcome;
    try {
      outcome = await handleChat({ sessionId, message, ip: clientIp(c), userAgent: c.req.header('user-agent') });
    } catch (err) {
      console.error('[chat] unhandled error:', err);
      return json(c, { ok: false, error: 'internal_error' }, 500, headers);
    }
    if (!outcome.ok) {
      const extra = outcome.failure.retryAfterSec !== undefined ? { retry_after_sec: outcome.failure.retryAfterSec } : {};
      // CW-162: session-limit 429s also carry the Retry-After header.
      if (outcome.failure.status === 429) headers['Retry-After'] = String(outcome.failure.retryAfterSec ?? 1);
      return json(c, { ok: false, error: outcome.failure.error, ...extra }, outcome.failure.status, headers);
    }
    return json(c, { ok: true, session_id: outcome.meta.session_id, answer: outcome.answer, meta: outcome.meta }, 200, headers);
  });

  app.post('/api/leads', async (c) => {
    const headers = corsHeaders(c.req.header('Origin'));
    if (!config.enabled) return json(c, disabledPayload(), 503, headers);

    // CW-147: per-IP backstop on lead capture too (spam/abuse of the
    // public form endpoint).
    const ipGate = admitIp(`leads:${clientIp(c)}`);
    if (!ipGate.ok) {
      void logSecurityEvent({ type: 'rate_limited', ip: clientIp(c), snippet: 'POST /api/leads' });
      return json(c, rateLimitedPayload(ipGate.retryAfterSec), 429, {
        ...headers,
        'Retry-After': String(ipGate.retryAfterSec ?? 1),
      });
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return json(c, { ok: false, error: 'invalid_json' }, 400, headers);
    }
    const parsed = parseLeadBody(body);
    // Honeypot hit: silently accepted, nothing persisted (capture contract).
    if (parsed.ok && parsed.data && parsed.data.nombre === '') {
      return json(c, { ok: true, accepted: true }, 202, headers);
    }
    if (!parsed.ok || !parsed.data) {
      return json(c, { ok: false, error: parsed.error ?? 'invalid_body' }, parsed.status ?? 422, headers);
    }
    const id = saveLead(parsed.data);
    const notified = await notifyLead(parsed.data);
    if (notified) markNotified(id);
    return json(c, { ok: true, id, notified }, 201, headers);
  });

/**
 * adminGate - Bearer check plus a per-IP throttle on FAILED attempts: the
 * sliding-window bucket `admin:<ip>` only counts unauthorized requests, so
 * legitimate authenticated admin traffic is never limited, while a
 * wrong-token brute force hits 429 after `ipRateLimitCount` attempts.
 * Returns the Response to return, or null when the request may proceed.
 */
function adminGate(
  c: Parameters<typeof adminAuthorized>[0] & {
    env: unknown;
    json: (body: unknown, status?: number, headers?: Record<string, string>) => Response;
  },
) {
  if (adminAuthorized(c)) return null;
  const gate = admitIp(`admin:${clientIp(c)}`);
  if (!gate.ok) {
    void logSecurityEvent({ type: 'rate_limited', ip: clientIp(c), snippet: 'admin unauthorized' });
    return json(c, rateLimitedPayload(gate.retryAfterSec), 429, { 'Retry-After': String(gate.retryAfterSec ?? 1) });
  }
  return json(c, { ok: false, error: 'unauthorized' }, 401);
}

  // ---- Admin (Bearer token; empty token = admin API OFF) ----

  app.get('/api/admin/index', async (c) => {
    const denied = adminGate(c);
    if (denied) return denied;
    return c.json({ ok: true, pages: indexStatus(), stats: indexStats() });
  });

  app.post('/api/admin/index', async (c) => {
    const denied = adminGate(c);
    if (denied) return denied;
    try {
      const result = await runIndexing();
      return c.json({ ok: true, ...result, stats: indexStats() });
    } catch (err) {
      // CW-163: internal failure details (paths, provider errors, stack) stay
      // server-side; the client gets a stable, opaque error code.
      console.error('[admin] indexing failed:', err);
      return json(c, { ok: false, error: 'indexing_failed', stats: indexStats() }, 502);
    }
  });

  app.get('/api/admin/leads', async (c) => {
    const denied = adminGate(c);
    if (denied) return denied;
    const url = new URL(c.req.url);
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10) || 50));
    const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0);
    return c.json({ ok: true, leads: listLeads(limit, offset) });
  });

  app.get('/api/admin/sources', async (c) => {
    const denied = adminGate(c);
    if (denied) return denied;
    return c.json({ ok: true, sources: listSources(), stats: indexStats() });
  });

  /**
   * POST /api/admin/guard/test (CW-160): run a probe message through the
   * regex layers and every configured semantic layer. Auth: valid Bearer
   * token, OR cookie session + single-use CSRF nonce in the JSON body;
   * failures go through adminGate for the 429/401 semantics.
   */
  app.post('/api/admin/guard/test', async (c) => {
    let body: { message?: unknown; csrf?: unknown } | null = null;
    try {
      body = await c.req.json();
    } catch {
      body = null;
    }
    if (!adminAuthorized(c) && !(adminSessionOk(c) && verifyCsrfNonce(body?.csrf))) {
      const denied = adminGate(c);
      if (denied) return denied;
      return json(c, { ok: false, error: 'unauthorized' }, 401);
    }
    const message = typeof body?.message === 'string' ? body.message : '';
    if (!message.trim()) return json(c, { ok: false, error: 'message_required' }, 400);
    return c.json(await runGuardTest(message));
  });

  return app;
}
