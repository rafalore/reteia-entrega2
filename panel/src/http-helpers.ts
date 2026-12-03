/**
 * http-helpers.ts - tiny request helpers shared by route handlers (GNORM N30 dedup slice 1).
 * Replace boilerplate repeated in src/index.ts: flash message query params and the numeric :id param.
 */
import type { Context } from 'hono';

/** Flash message passed by redirect: `?message=...&error=1`. */
export function readFlash(c: Context): { message: string | undefined; isError: boolean } {
  return { message: c.req.query('message'), isError: c.req.query('error') === '1' };
}

/** Numeric route param (default `:id`), decimal only; NaN when absent or not a number. */
export function idParam(c: Context, name = 'id'): number {
  return Number.parseInt(c.req.param(name) ?? '', 10);
}
