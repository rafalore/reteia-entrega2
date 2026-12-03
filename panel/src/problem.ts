/**
 * problem.ts - HTTP error bodies per shared contract cw:contract:problem:1.0.0 (RFC 9457 Problem Details),
 * co-owned with Veneia (2010), GNORM N19. Media type: application/problem+json.
 *
 * Opt-in: only new routes call `problem()`; existing routes keep `c.json({ error })` (back-compat).
 * The legacy `error` key is always set (= detail) so old clients that read `error` keep working.
 * Never put secrets, stack traces or other-tenant data in `detail`.
 */
import type { Context } from 'hono';
import { maskText } from './logger';

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance?: string;
  code?: string;
  error: string;
  [ext: string]: unknown;
}

const TITLES: Record<number, string> = {
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict',
  422: 'Unprocessable Content', 429: 'Too Many Requests', 500: 'Internal Server Error', 503: 'Service Unavailable',
};
const CODE_RE = /^[a-z][a-z0-9_]{1,63}$/;

/** Build a contract-valid problem object. `code` is a stable machine code (snake_case). */
export function makeProblem(status: number, detail: string, opts: { code?: string; type?: string; title?: string; instance?: string; ext?: Record<string, unknown> } = {}): Problem {
  const st = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
  const safeDetail = maskText(String(detail));
  const p: Problem = {
    ...(opts.ext ?? {}),
    type: opts.type ?? (opts.code ? `urn:cw:error:${opts.code}` : 'about:blank'),
    title: opts.title ?? TITLES[st] ?? (st >= 500 ? 'Server Error' : 'Client Error'),
    status: st,
    detail: safeDetail,
    error: safeDetail,
  };
  if (opts.code !== undefined) {
    if (!CODE_RE.test(opts.code)) throw new Error(`problem code must match ${CODE_RE}`);
    p.code = opts.code;
  }
  if (opts.instance !== undefined) p.instance = opts.instance;
  return p;
}

/** Hono response with `application/problem+json`. */
export function problem(c: Context, status: number, detail: string, opts: Parameters<typeof makeProblem>[2] = {}): Response {
  const body = makeProblem(status, detail, { instance: new URL(c.req.url).pathname, ...opts });
  return new Response(JSON.stringify(body), {
    status: body.status,
    headers: { 'content-type': 'application/problem+json; charset=utf-8' },
  });
}
