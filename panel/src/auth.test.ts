/**
 * auth.test.ts - Unit tests for authentication primitives
 *
 * Covers bcrypt password hashing, JWT session creation and verification,
 * and TOTP secret generation/validation. These primitives back the panel
 * login flow and session middleware.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { hashPassword, verifyPassword, createSession, verifySession, verifyTOTP, generateTOTPSecret } from './auth';

/**
 * Auth - Validate password, session, and TOTP primitives.
 *
 * Verifies that password hashes can be verified, JWT sessions encode the
 * user identity and CSRF token, and TOTP secrets reject invalid codes.
 */
describe('Auth', () => {
  it('hashea y verifica contraseñas correctamente', async () => {
    const password = 'TestPassword123!';
    const hash = await hashPassword(password);
    expect(hash).toBeString();
    expect(hash.length).toBe(60); // bcrypt hashes are always 60 characters long.
    expect(await verifyPassword(password, hash)).toBe(true);
    expect(await verifyPassword('otra', hash)).toBe(false);
  });

  it('crea y verifica sesiones JWT', async () => {
    // Minimal user record needed to mint a session.
    const user = { id: 1, username: 'test@example.com', role: 'admin' as const, password_hash: 'x', totp_secret: 'y', email: null, tenant_id: null, created_at: 'now', updated_at: 'now' };
    const { session, csrf } = await createSession(user);
    expect(session).toBeString();
    expect(csrf).toMatch(/^[a-f0-9]{64}$/);
    const payload = await verifySession(session);
    expect(payload).not.toBeNull();
    expect(payload?.id).toBe(1);
    expect(payload?.username).toBe('test@example.com');
    expect(payload?.role).toBe('admin');
    expect(payload?.csrf).toBe(csrf);
    expect(await verifySession('token.invalido')).toBeNull();
  });

  it('verifica códigos TOTP', () => {
    const secret = generateTOTPSecret('test');
    expect(secret.base32).toBeString();
    expect(secret.otpauth_url).toContain('otpauth://totp/');
    // We cannot predict the current TOTP code, but we can verify that an invalid code fails.
    expect(verifyTOTP('000000', secret.base32)).toBe(false);
  });
});
