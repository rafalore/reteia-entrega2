/*
 * public-surface.test.ts - Regresión de la superficie pública anónima.
 *
 * Hallazgos red-team 2026-10-15 (CT 1013, triage: falsos positivos):
 *   - GET /api/v1/instance-info respondía 200 sin sesión.
 *   - GET /api/cookie-consent respondía 200 sin sesión.
 *
 * Ambos endpoints son públicos por diseño (la PWA consume el branding sin
 * conexión y el banner GDPR sirve defaults a visitantes anónimos), pero el
 * contrato es estricto: la proyección anónima de instance-info solo expone
 * identidad de marca y cookie-consent nunca refleja PII. Este test pindea
 * ese contrato: si alguien ensancha la proyección anónima o agrega campos
 * sensibles al payload de consent, el test falla.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll } from 'bun:test';
import { createSession } from './auth';
import { db } from './db';
import { app } from './index';

const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

// Claves exactas que la proyección anónima de /api/v1/instance-info puede
// devolver (index.ts). Cualquier clave nueva en brand o de primer nivel
// rompe este test a propósito.
const ALLOWED_ANON_BRAND_KEYS = [
  'company_name',
  'slogan',
  'logo_path',
  'favicon_path',
  'primary_color',
  'secondary_color',
  'accent_color',
  'text_color',
  'muted_color',
  'panel_title',
  'pwa_theme_color',
  'pwa_background_color',
].sort();

describe('superficie pública anónima (regresión red-team 2026-10-15)', () => {
  let sessionOwner = '';

  beforeAll(async () => {
    db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'pubsurf-owner', 'hash', ?, 'admin', NULL) ON CONFLICT(id) DO NOTHING").run(TOTP_SECRET);
    db.prepare('UPDATE users SET tenant_id = NULL, totp_secret = ? WHERE id = 1').run(TOTP_SECRET);
    const owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    sessionOwner = (await createSession(owner)).session;
  });

  it('instance-info anónimo: solo brand con claves permitidas, sin datos internos', async () => {
    const res = await app.request('/api/v1/instance-info');
    expect(res.status).toBe(200);
    const body = await res.json();

    // De primer nivel solo puede existir "brand".
    expect(Object.keys(body).sort()).toEqual(['brand']);
    expect(Object.keys(body.brand).sort()).toEqual(ALLOWED_ANON_BRAND_KEYS);

    // Blindaje explícito contra los campos sensibles del objeto completo
    // (buildInstanceInfo en pwa.ts los incluye para usuarios autenticados).
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('panelUrl');
    expect(serialized).not.toContain('license');
    expect(serialized).not.toContain('usage');
    expect(serialized).not.toContain('whiteLabel');
    expect(serialized.toLowerCase()).not.toContain('tenant');
    expect(serialized).not.toContain('@');
  });

  it('instance-info autenticado: el owner sí recibe el objeto completo', async () => {
    const res = await app.request('/api/v1/instance-info', {
      headers: { Cookie: `session=${sessionOwner}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('panelUrl');
    expect(body).toHaveProperty('license');
    expect(body).toHaveProperty('brand');
  });

  it('cookie-consent anónimo: defaults sin PII y sin estado del panel', async () => {
    const res = await app.request('/api/cookie-consent');
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(Object.keys(body).sort()).toEqual(['preferences']);
    const prefs = body.preferences;
    expect(prefs.necessary).toBe(true);
    expect(prefs.analytics).toBe(false);
    expect(prefs.marketing).toBe(false);

    const serialized = JSON.stringify(body);
    expect(serialized.toLowerCase()).not.toContain('tenant');
    expect(serialized).not.toContain('panelUrl');
    expect(serialized).not.toContain('@');
  });
});
