/**
 * error-sanitize.ts - Public-facing error message sanitization (CW-156).
 *
 * Default framework/Hono behavior echoes err.message into 500 responses,
 * leaking stack fragments, absolute paths and SQL. This module provides:
 *
 *  - sanitizePublicErrorMessage(): keeps safe single-line business messages
 *    (e.g. validation summaries) but strips stack traces, filesystem paths,
 *    and SQL-looking fragments. Defense-in-depth: routes should still return
 *    curated messages.
 *  - installSafeErrorHandlers(): global app.onError/app.notFound returning
 *    canonical text bodies while logging full detail server-side.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import type { Hono } from 'hono';
import { logger } from './logger';

/**
 * Signatures that mark a message as carrying internals. A single-line message
 * matching any of these is replaced by the canonical text.
 */
const INTERNAL_SIGNATURES: RegExp[] = [
  /\bat\s+[\w.$-]+\s*\(/, // "at fn (" stack frame
  /^\s*[\w.$]*Error\s*:/, // "TypeError: ..." / "Error: ..." header line
  /^\s*Exception\s*:/,
  /\/(?:home|var|etc|usr|opt|srv|tmp|root)\//, // absolute unix paths
  /[A-Za-z]:\\/, // windows paths
  /\b(?:select|insert|update|delete|drop|alter)\s+\w+\s+(?:from|into|table)\b/i, // SQL
  /syntax error/i,
  /UNIQUE constraint failed/i,
];

const MAX_PUBLIC_MESSAGE_LENGTH = 300;

/**
 * sanitizePublicErrorMessage - Make an error message safe for a public body.
 * @returns The original message when it is a safe single-line business message;
 *          the canonical fallback otherwise. Never throws.
 */
export function sanitizePublicErrorMessage(message: unknown, canonical = 'Internal Server Error'): string {
  if (typeof message !== 'string') return canonical;
  const trimmed = message.trim();
  if (!trimmed) return canonical;
  if (trimmed.length > MAX_PUBLIC_MESSAGE_LENGTH) return canonical;
  if (trimmed.includes('\n') || trimmed.includes('\r')) return canonical;
  for (const re of INTERNAL_SIGNATURES) {
    if (re.test(trimmed)) return canonical;
  }
  return trimmed;
}

/**
 * installSafeErrorHandlers - Global safe error handlers for a Hono app.
 * @description onError logs the full error server-side and answers 500 with a
 *              canonical plain-text body; notFound answers 404 canonically.
 *              text/plain matches Hono's default content type so clients see
 *              no behavioral change beyond sanitized bodies.
 */
export function installSafeErrorHandlers(app: Hono): void {
  app.onError((err, c) => {
    logger.error(`[http] unhandled error on ${c.req.method} ${c.req.path}: ${err?.message ?? String(err)}`);
    return c.text('Internal Server Error', 500);
  });
  app.notFound((c) => c.text('Not Found', 404));
}
