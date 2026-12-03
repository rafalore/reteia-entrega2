/**
 * integration.test.ts - High-level integration tests for public panel endpoints.
 *
 * Uses the exported Hono app directly so tests do not require a live HTTP
 * server and avoid interference from global fetch mocks used by other suites.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';

// Use app.fetch directly to avoid depending on a real running server
// and to avoid global fetch mocks from other tests.
process.env.PORT = '0';
const { app } = await import('./index');

/**
 * Public endpoints - Verifies login page rendering and unauthenticated redirects.
 */
describe('Integración — endpoints públicos', () => {
  /**
   * serves the login page with a 200 response.
   */
  it('GET /admin/login responde 200', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/login'));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Ingresar al');
  });

  /**
   * redirects unauthenticated requests from /admin to the login page.
   */
  it('GET /admin redirige a login sin sesión', async () => {
    const res = await app.fetch(new Request('http://localhost/admin', { redirect: 'manual' }));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/login');
  });

  /**
   * renders the login form with an error message after invalid credentials.
   */
  it('POST /admin/login con credenciales inválidas responde 200 con error', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username: 'fake', password: 'fake', token: '000000' }),
    }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text.toLowerCase()).toContain('error');
  });
});


/**
 * PWA and instance info - Validates manifest and public metadata endpoints.
 */
describe('Integración — PWA e información de instancia', () => {
  /**
   * returns a valid JSON manifest containing brand settings and icons.
   */
  it('GET /manifest.json devuelve JSON válido con brand settings', async () => {
    const res = await app.fetch(new Request('http://localhost/manifest.json'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = await res.json();
    expect(body.name).toBeString();
    expect(body.short_name).toBeString();
    expect(body.description).toBeString();
    expect(body.start_url).toBe('/admin');
    expect(body.display).toBe('standalone');
    expect(body.theme_color).toBeString();
    expect(body.background_color).toBeString();
    expect(body.icons).toBeArray();
    expect(body.icons.length).toBeGreaterThanOrEqual(1);
    expect(body.icons[0]).toHaveProperty('src');
    expect(body.icons[0]).toHaveProperty('sizes');
  });

  /**
   * Unauthenticated requests only receive public brand identity. Sensitive
   * fields (panelUrl, license, usage, whiteLabel, email identity) require a
   * session. Regression for red-team finding 2026-10-12 (info disclosure).
   */
  it('GET /api/v1/instance-info sin sesión devuelve solo brand pública', async () => {
    const res = await app.fetch(new Request('http://localhost/api/v1/instance-info'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = await res.json();
    expect(body.brand).toBeObject();
    expect(body.brand.company_name).toBeString();
    expect(body.brand).toHaveProperty('logo_path');
    expect(body.brand).toHaveProperty('primary_color');
    expect(body).not.toHaveProperty('panelUrl');
    expect(body).not.toHaveProperty('license');
    expect(body).not.toHaveProperty('usage');
    expect(body).not.toHaveProperty('whiteLabel');
    expect(body.brand).not.toHaveProperty('email_from_name');
    expect(body.brand).not.toHaveProperty('website_url');
    expect(body.brand).not.toHaveProperty('company_data');
  });

  /**
   * exposes usage data via /api/v1/usage when the endpoint is implemented.
   */
  it('GET /api/v1/usage funciona si existe', async () => {
    const res = await app.fetch(new Request('http://localhost/api/v1/usage'));
    if (res.status === 404) {
      // The endpoint is optional; getPlanUsage is exposed through /api/v1/instance-info.
      return;
    }
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = await res.json();
    expect(body).toBeObject();
    expect(body.usage).toBeObject();
    for (const key of Object.keys(body.usage)) {
      expect(body.usage[key]).toHaveProperty('current');
      expect(body.usage[key]).toHaveProperty('limit');
      expect(body.usage[key]).toHaveProperty('allowed');
    }
  });
});
