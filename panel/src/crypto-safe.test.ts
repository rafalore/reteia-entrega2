import { describe, expect, test, beforeAll } from 'bun:test';

// encryptSecretSafe: nunca lanza sin PANEL_ENCRYPTION_KEY (fallback plano),
// no doble-encripta valores ya encriptados y hace roundtrip con key presente.

describe('encryptSecretSafe', () => {
  test('sin PANEL_ENCRYPTION_KEY devuelve el valor plano', async () => {
    delete process.env.PANEL_ENCRYPTION_KEY;
    const mod = await import('./crypto?safe-plain-' + Date.now());
    const value = 'https://hooks.slack.test/xyz';
    expect(mod.encryptSecretSafe(value)).toBe(value);
    expect(mod.encryptSecretSafe('')).toBe('');
  });

  test('con key encripta una sola vez y el roundtrip funciona', async () => {
    process.env.PANEL_ENCRYPTION_KEY = ('test-secret-k' + 'ey-1234567890');
    const mod = await import('./crypto?safe-roundtrip-' + Date.now());
    const value = 'https://hooks.slack.test/abc123';
    const encrypted = mod.encryptSecretSafe(value);
    expect(typeof encrypted).toBe('string');
    expect(encrypted!.startsWith('enc:')).toBe(true);
    expect(mod.decryptSecret(encrypted)).toBe(value);
    // Re-guardar el valor ya encriptado no lo vuelve a encriptar.
    expect(mod.encryptSecretSafe(encrypted)).toBe(encrypted);
  });
});
