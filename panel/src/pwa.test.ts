/**
 * pwa.test.ts - Tests for Progressive Web App support and instance metadata.
 *
 * Covers the dynamic web app manifest, instance info endpoint, service worker
 * assets, meta tags in the admin layout, and white-label installation text.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { layout, loginPage } from './views';
import { setBrandSetting, invalidateBrandCache } from './brand';
import { runWithWhiteLabel } from './white-label';
import { buildManifest, buildInstanceInfo } from './pwa';

process.env.PORT = '0';
process.env.RETEIA_LICENSE_IP = '127.0.0.1';
process.env.RETEIA_LICENSE_MACHINE_ID = 'test-machine';
const { app } = await import('./index');

/**
 * resetBrand - Restores brand settings to a predictable test baseline.
 *
 * Seeds all required brand fields and invalidates the brand cache so that
 * subsequent manifest and layout tests observe the fixture values.
 */
function resetBrand() {
  setBrandSetting('company_name', 'Mi Empresa');
  setBrandSetting('slogan', 'Tu slogan corporativo');
  setBrandSetting('panel_title', 'Panel IA');
  setBrandSetting('accent_color', '#00f0ff');
  setBrandSetting('secondary_color', '#00152B');
  setBrandSetting('logo_path', 'public/brand/logo-blanco.webp');
  setBrandSetting('favicon_path', '/static/favicon.svg');
  setBrandSetting('pwa_theme_color', '');
  setBrandSetting('pwa_background_color', '');
  invalidateBrandCache();
}

/**
 * Dynamic manifest - Tests the /manifest.json endpoint and buildManifest().
 */
describe('PWA — manifest dinámico', () => {
  beforeEach(() => {
    resetBrand();
  });

  /**
   * serves a valid JSON manifest from the HTTP endpoint.
   */
  it('GET /manifest.json responde 200 con JSON válido', async () => {
    const res = await app.fetch(new Request('http://localhost/manifest.json'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = await res.json();
    expect(body.name).toBeString();
    expect(body.short_name).toBeString();
    expect(body.start_url).toBe('/admin');
    expect(body.display).toBe('standalone');
    expect(body.scope).toBe('/');
    expect(body.lang).toBe('es');
    expect(body.icons).toBeArray();
    expect(body.icons.length).toBeGreaterThanOrEqual(2);
    expect(body.icons.some((icon: any) => icon.sizes === '192x192')).toBe(true);
    expect(body.icons.some((icon: any) => icon.sizes === '512x512')).toBe(true);
  });

  /**
   * builds a manifest from brand settings.
   */
  it('buildManifest genera valores desde brand', () => {
    const manifest = buildManifest({
      company_name: 'Acme',
      slogan: 'Test slogan',
      panel_title: 'Acme Panel',
      accent_color: '#123456',
      secondary_color: '#ABCDEF',
      primary_color: '#000000',
      logo_path: 'public/brand/logo-blanco.webp',
      favicon_path: '/static/favicon.svg',
      pwa_theme_color: '',
      pwa_background_color: '',
      company_data: '',
      text_color: '',
      muted_color: '',
      email_from_name: '',
      default_blog_author: '',
      website_url: '',
      website_name: '',
    });
    expect(manifest.name).toBe('Acme Panel');
    expect(manifest.short_name).toBe('Acme');
    expect(manifest.description).toBe('Test slogan');
    expect(manifest.theme_color).toBe('#123456');
    expect(manifest.background_color).toBe('#ABCDEF');
    expect(manifest.icons.some((icon) => icon.src === '/static/brand/logo-blanco.webp')).toBe(true);
  });

  /**
   * prefers dedicated PWA theme/background colors when configured.
   */
  it('buildManifest usa colores PWA específicos cuando están configurados', () => {
    const manifest = buildManifest({
      company_name: 'Acme',
      slogan: '',
      panel_title: '',
      accent_color: '#00f0ff',
      secondary_color: '#00152B',
      primary_color: '#000000',
      logo_path: 'public/brand/logo-blanco.webp',
      favicon_path: '/static/favicon.svg',
      pwa_theme_color: '#FF5733',
      pwa_background_color: '#F0F0F0',
      company_data: '',
      text_color: '',
      muted_color: '',
      email_from_name: '',
      default_blog_author: '',
      website_url: '',
      website_name: '',
    });
    expect(manifest.theme_color).toBe('#FF5733');
    expect(manifest.background_color).toBe('#F0F0F0');
  });

  /**
   * falls back to generic icons when brand assets are missing.
   */
  it('buildManifest hace fallback a íconos genéricos cuando no hay assets de marca', () => {
    const manifest = buildManifest({
      company_name: 'Acme',
      slogan: '',
      panel_title: '',
      accent_color: '#00f0ff',
      secondary_color: '#00152B',
      primary_color: '#000000',
      logo_path: 'public/brand/inexistente.webp',
      favicon_path: 'public/brand/inexistente.ico',
      pwa_theme_color: '',
      pwa_background_color: '',
      company_data: '',
      text_color: '',
      muted_color: '',
      email_from_name: '',
      default_blog_author: '',
      website_url: '',
      website_name: '',
    });
    expect(manifest.icons.some((icon) => icon.src === '/icons/reteia-192x192.png')).toBe(true);
    expect(manifest.icons.some((icon) => icon.src === '/icons/reteia-512x512.png')).toBe(true);
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
  });
});

/**
 * Instance info - Tests the public instance metadata endpoint and builder.
 */
describe('PWA — instance info', () => {
  /**
   * serves public instance metadata via /api/v1/instance-info.
   */
  it('GET /api/v1/instance-info responde 200 con solo brand pública sin sesión', async () => {
    const res = await app.fetch(new Request('http://localhost/api/v1/instance-info'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = await res.json();
    expect(body.brand).toBeObject();
    expect(body.brand.company_name).toBeString();
    // Dato sensible de operación (panelUrl real) nunca se expone sin sesión.
    expect(body.panelUrl).toBeUndefined();
    expect(body.license).toBeUndefined();
    expect(body.usage).toBeUndefined();
    expect(body.whiteLabel).toBeUndefined();
  });

  /**
   * builds an instance info object containing brand, license, and usage.
   */
  it('buildInstanceInfo incluye brand, licencia y uso', async () => {
    const info = await buildInstanceInfo();
    expect(info.panelUrl).toBeString();
    expect(info.brand.company_name).toBeString();
    expect(info.license).toBeObject();
    expect(info.usage).toBeObject();
    expect(typeof info.whiteLabel).toBe('boolean');
  });
});

/**
 * Service worker assets - Verifies static PWA resources are reachable.
 */
describe('PWA — service worker', () => {
  /**
   * serves the service worker script as JavaScript.
   */
  it('GET /sw.js responde 200 con JavaScript', async () => {
    const res = await app.fetch(new Request('http://localhost/sw.js'));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Service Worker');
    expect(text).toContain('/api/v1/instance-info');
  });

  /**
   * serves the 192x192 PNG icon.
   */
  it('GET /icons/reteia-192x192.png responde 200', async () => {
    const res = await app.fetch(new Request('http://localhost/icons/reteia-192x192.png'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/png');
  });

  /**
   * serves the 512x512 PNG icon.
   */
  it('GET /icons/reteia-512x512.png responde 200', async () => {
    const res = await app.fetch(new Request('http://localhost/icons/reteia-512x512.png'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/png');
  });

  /**
   * serves the maskable 512x512 PNG icon.
   */
  it('GET /icons/reteia-maskable-512x512.png responde 200', async () => {
    const res = await app.fetch(new Request('http://localhost/icons/reteia-maskable-512x512.png'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/png');
  });
});

/**
 * Meta tags and layout - Checks PWA registration in HTML responses.
 */
describe('PWA — meta tags y registro de SW en layout', () => {
  beforeEach(() => {
    resetBrand();
  });

  /**
   * includes manifest, theme color, apple touch icon, and SW registration.
   */
  it('GET /admin/login incluye manifest, theme-color, apple-touch-icon y registro de SW', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/login'));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('<link rel="manifest" href="/manifest.json">');
    expect(text).toMatch(/<meta name="theme-color" content="#[0-9A-Fa-f]{6}">/);
    expect(text).toMatch(/<link rel="apple-touch-icon" href="[^"]+">/);
    expect(text).toContain("navigator.serviceWorker.register('/sw.js')");
  });
});

/**
 * Install button and white-label - Verifies white-label behavior in layout.
 */
describe('PWA — botón de instalación y white-label', () => {
  beforeEach(() => {
    resetBrand();
  });

  /**
   * uses brand text for the install button when white-label is enabled.
   */
  it('layout con usuario usa texto de marca cuando white-label está habilitado', () => {
    const html = runWithWhiteLabel(true, () =>
      layout('Dashboard', '<div>content</div>', { username: 'admin', role: 'admin' })
    );
    expect(html).toContain('id="pwa-install-btn"');
    expect(html).toContain('Instalar Mi Empresa');
    expect(html).toContain('hidden');
  });

  /**
   * keeps Reteia attribution when white-label is disabled.
   */
  it('layout con usuario muestra atribución Reteia cuando white-label no está habilitado', () => {
    const html = runWithWhiteLabel(false, () =>
      layout('Dashboard', '<div>content</div>', { username: 'admin', role: 'admin' })
    );
    expect(html).toContain('id="pwa-install-btn"');
    expect(html).toContain('Instalar Reteia');
  });

  /**
   * hides the "Powered by Reteia" footer under white-label.
   */
  it('login page oculta "Powered by Reteia" con white-label habilitado', () => {
    const html = runWithWhiteLabel(true, () => loginPage());
    expect(html).not.toContain('Powered by Reteia');
  });

  /**
   * shows the "Powered by Reteia" footer without white-label.
   */
  it('login page muestra "Powered by Reteia" sin white-label', () => {
    const html = runWithWhiteLabel(false, () => loginPage());
    expect(html).toContain('Powered by Reteia');
  });

  /**
   * omits the install button when no user is present.
   */
  it('layout sin usuario NO incluye botón de instalación', () => {
    const html = layout('Login', '<div>content</div>');
    expect(html).not.toContain('id="pwa-install-btn"');
  });

  /**
   * registers beforeinstallprompt and appinstalled handlers for the button.
   */
  it('el script captura beforeinstallprompt y maneja el click del botón', () => {
    const html = layout('Dashboard', '<div>content</div>', { username: 'admin', role: 'admin' });
    expect(html).toContain("window.addEventListener('beforeinstallprompt'");
    expect(html).toContain("window.addEventListener('appinstalled'");
    expect(html).toContain('deferredPrompt.prompt();');
    expect(html).toContain('pwa-install-btn');
  });
});
