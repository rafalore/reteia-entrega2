/**
 * email-templates.test.ts - Tests for branded transactional email templates.
 *
 * Covers HTML rendering, logo URL resolution, fallback values, action buttons,
 * plain text generation, HTML escaping, preview text, and custom footers.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { buildEmailTemplate, logoUrlFromBrand } from './email-templates';
import type { BrandSettings } from './brand';

/**
 * makeBrand - Builds a BrandSettings fixture with optional overrides.
 *
 * @param overrides - Partial brand values to override defaults.
 * @returns A complete BrandSettings object for email template tests.
 */
function makeBrand(overrides: Partial<BrandSettings> = {}): BrandSettings {
  return {
    company_name: 'Comway',
    slogan: 'Tecnología e ingeniería',
    company_data: 'Comway SRL · Buenos Aires · www.comway.com',
    logo_path: 'public/brand/logo-blanco.webp',
    favicon_path: '/static/favicon.svg',
    primary_color: '#00081A',
    secondary_color: '#00152B',
    accent_color: '#00f0ff',
    text_color: '#f8fafc',
    muted_color: '#94a3b8',
    panel_title: 'Panel Comway',
    email_from_name: 'Comway Panel',
    default_blog_author: 'Equipo Editorial',
    website_url: 'https://www.comway.com',
    website_name: 'Comway',
    pwa_theme_color: '#00f0ff',
    pwa_background_color: '#00152B',
    ...overrides,
  };
}

/**
 * email-templates - End-to-end tests for buildEmailTemplate and logoUrlFromBrand.
 */
describe('email-templates', () => {
  /**
   * renders branded HTML containing company name, colors, logo, and body.
   */
  it('renders branded HTML with company name, colors and logo', () => {
    const brand = makeBrand();
    const { html } = buildEmailTemplate({
      brand,
      subject: 'Reporte semanal',
      bodyHtml: '<p>Resumen de actividad.</p>',
    });

    expect(html).toContain('Comway');
    expect(html).toContain('Tecnología e ingeniería');
    expect(html).toContain('#00081A');
    expect(html).toContain('#00152B');
    expect(html).toContain('#00f0ff');
    expect(html).toContain('/static/brand/logo-blanco.webp');
    expect(html).toContain('Resumen de actividad.');
    expect(html).toContain('Reporte semanal');
  });

  /**
   * maps public/ logo paths to the public /static/ URL prefix.
   */
  it('converts public/ logo paths to /static/', () => {
    const brand = makeBrand({ logo_path: 'public/brand/logo.png' });
    expect(logoUrlFromBrand(brand, 'https://www.comway.com')).toBe('https://www.comway.com/static/brand/logo.png');
  });

  /**
   * leaves absolute http(s) logo URLs unchanged.
   */
  it('keeps absolute http(s) logo URLs unchanged', () => {
    const brand = makeBrand({ logo_path: 'https://cdn.example.com/logo.png' });
    expect(logoUrlFromBrand(brand, 'https://www.comway.com')).toBe('https://cdn.example.com/logo.png');
  });

  /**
   * uses generic placeholders when brand values are empty.
   */
  it('falls back to generic placeholders when brand values are empty', () => {
    const brand = makeBrand({
      company_name: '',
      panel_title: '',
      email_from_name: '',
      primary_color: '',
      accent_color: '',
      logo_path: '',
      website_url: '',
    });
    const { html, text } = buildEmailTemplate({
      brand,
      subject: 'Alerta',
      bodyHtml: '<p>Algo pasó.</p>',
    });

    expect(html).toContain('Mi Empresa');
    expect(html).toContain('#00081A');
    expect(html).toContain('#00f0ff');
    expect(text).toContain('Mi Empresa');
  });

  /**
   * renders a call-to-action button when both URL and text are provided.
   */
  it('renders action button when actionUrl and actionText are provided', () => {
    const brand = makeBrand();
    const { html } = buildEmailTemplate({
      brand,
      subject: 'Bienvenido',
      bodyHtml: '<p>Activá tu cuenta.</p>',
      actionUrl: 'https://www.comway.com/activate',
      actionText: 'Activar cuenta',
    });

    expect(html).toContain('https://www.comway.com/activate');
    expect(html).toContain('Activar cuenta');
  });

  /**
   * omits the action button when action data is missing.
   */
  it('does not render action button when action data is missing', () => {
    const brand = makeBrand();
    const { html } = buildEmailTemplate({
      brand,
      subject: 'Notificación',
      bodyHtml: '<p>Sin acción.</p>',
    });

    expect(html).not.toContain('href="https://www.comway.com/activate"');
  });

  /**
   * converts HTML body content into a readable plain text fallback.
   */
  it('generates readable plain text fallback', () => {
    const brand = makeBrand();
    const { text } = buildEmailTemplate({
      brand,
      subject: 'Resumen diario',
      bodyHtml: '<p>Línea 1<br>Línea 2</p><ul><li>Item A</li><li>Item B</li></ul>',
      actionUrl: 'https://www.comway.com/panel',
      actionText: 'Abrir panel',
    });

    expect(text).toContain('Comway');
    expect(text).toContain('Resumen diario');
    expect(text).toContain('Línea 1');
    expect(text).toContain('Línea 2');
    expect(text).toContain('Item A');
    expect(text).toContain('Item B');
    expect(text).toContain('Abrir panel: https://www.comway.com/panel');
  });

  /**
   * escapes HTML in brand values to prevent XSS injection.
   */
  it('escapes HTML in brand values to avoid injection', () => {
    const brand = makeBrand({
      company_name: '<script>alert(1)</script>',
      primary_color: '#ff0000" onload="evil()',
    });
    const { html } = buildEmailTemplate({
      brand,
      subject: 'Test',
      bodyHtml: '<p>Hola.</p>',
    });

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('onload="evil()"');
  });

  /**
   * surfaces preview text in the generated HTML.
   */
  it('uses preview text when provided', () => {
    const brand = makeBrand();
    const { html } = buildEmailTemplate({
      brand,
      subject: 'Reporte',
      previewText: 'Este es el preview',
      bodyHtml: '<p>Cuerpo.</p>',
    });

    expect(html).toContain('Este es el preview');
  });

  /**
   * includes custom footer HTML when supplied.
   */
  it('renders custom footer HTML when provided', () => {
    const brand = makeBrand();
    const { html } = buildEmailTemplate({
      brand,
      subject: 'Reporte',
      bodyHtml: '<p>Cuerpo.</p>',
      footerHtml: '<p>Footer personalizado</p>',
    });

    expect(html).toContain('Footer personalizado');
  });
});
