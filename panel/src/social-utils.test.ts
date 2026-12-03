/**
 * social-utils.test.ts - Unit tests for social API error utilities
 *
 * Verifies that HTTP status codes and provider-specific responses are
 * translated into user-facing error messages, including rate-limit
 * detection with retry-after hints.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { interpretSocialApiError, formatSocialApiError } from './social-utils';

/**
 * social-utils - Validate social API error formatting and classification.
 *
 * Groups tests for interpretSocialApiError (status-code based messages)
 * and formatSocialApiError (Response parsing and header inspection).
 */
describe('social-utils', () => {
  /**
   * interpretSocialApiError - Validate status-code classification.
   *
   * Checks that 429, 401, 403, and 5xx responses produce the expected
   * user-facing messages, including retry-after timing.
   */
  describe('interpretSocialApiError', () => {
    it('detecta rate limit (429) y menciona retry-after', () => {
      const msg = interpretSocialApiError('X/Twitter', 429, 'Too Many Requests', '60');
      expect(msg).toContain('Rate limit');
      expect(msg).toContain('60s');
    });

    it('detecta token inválido (401)', () => {
      const msg = interpretSocialApiError('Facebook', 401, 'Invalid token');
      expect(msg).toContain('token inválido');
    });

    it('detecta permisos insuficientes (403)', () => {
      const msg = interpretSocialApiError('Instagram', 403, 'No permission');
      expect(msg).toContain('permisos insuficientes');
    });

    it('detecta error de servidor', () => {
      const msg = interpretSocialApiError('TikTok', 503, 'Service Unavailable');
      expect(msg).toContain('error del servidor');
      expect(msg).toContain('503');
    });
  });

  /**
   * formatSocialApiError - Validate Response body and header parsing.
   *
   * Ensures that JSON error payloads are read and that rate-limit headers
   * are surfaced in the formatted error message.
   */
  describe('formatSocialApiError', () => {
    it('extrae mensaje de error JSON', async () => {
      const response = new Response(JSON.stringify({ error: { message: 'Bad request' } }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
      const msg = await formatSocialApiError('Pinterest', response);
      expect(msg).toContain('Bad request');
    });

    it('detecta rate limit desde headers', async () => {
      const response = new Response('limited', {
        status: 429,
        headers: { 'retry-after': '120' },
      });
      const msg = await formatSocialApiError('Bluesky', response);
      expect(msg).toContain('Rate limit');
      expect(msg).toContain('120s');
    });
  });
});
