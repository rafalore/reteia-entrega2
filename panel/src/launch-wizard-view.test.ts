/**
 * launch-wizard-view.test.ts - Tests for the 5-step launch wizard view.
 *
 * Covers the wizard rendering of launchPage: step sections and progress bar,
 * draft selector with thumbnails, endpoint URLs used by the client script,
 * destination channels, the closed-choice email provider selector, and the
 * wizard navigation buttons.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';

// Ensure minimum-length secrets exist before modules load cryptography.
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { launchPage } from './views';

const USER = { username: 'tester', role: 'admin' };

function render(): string {
  return launchPage(USER, [{ id: 1, title: 'Borrador A', hero_image: '/uploads/hero.webp' }], [
    { channel: 'twitter', label: 'Redes sociales', items: [{ channel: 'twitter', id: 5, label: '@comway' }] },
    { channel: 'blog', label: 'Websites', items: [{ channel: 'blog', id: 2, label: 'comway.com.ar' }] },
  ], [
    { id: 1, name: 'SMTP principal', enabled: true, provider: 'smtp' },
    { id: 2, name: 'Brevo backup', enabled: false, provider: 'brevo' },
  ], undefined, false);
}

describe('launchPage wizard (5 pasos)', () => {
  it('renders the five step sections and the progress bar', () => {
    const html = render();
    expect(html).toContain('id="wiz-launch"');
    expect(html).toContain('id="wiz-progress"');
    for (let n = 1; n <= 5; n++) {
      expect(html).toContain(`id="wiz-step-${n}"`);
      expect(html).toContain(`data-step="${n}"`);
    }
  });

  it('renders the draft selector with the draft titles', () => {
    const html = render();
    expect(html).toContain('id="wiz-draft"');
    expect(html).toContain('Borrador A');
    expect(html).toContain('data-hero="/uploads/hero.webp"');
    expect(html).toContain('wiz-draft-thumb');
  });

  it('uses the wizard endpoints in the client script', () => {
    const html = render();
    expect(html).toContain('/admin/api/image-gallery');
    expect(html).toContain('/admin/api/crosspost/preview');
    expect(html).toContain('/admin/api/launch/confirm');
    expect(html).toContain('/admin/api/social/calendar');
    expect(html).toContain('/admin/upload-image');
  });

  it('renders destination checkboxes with their channels', () => {
    const html = render();
    expect(html).toContain('data-channel="twitter"');
    expect(html).toContain('data-channel="blog"');
  });

  it('keeps the email provider selector closed-choice', () => {
    const html = render();
    expect(html).toContain('launch-email-config');
    expect(html).toContain('SMTP principal');
    // El proveedor deshabilitado no debe aparecer como opción seleccionable.
    expect(html).not.toContain('>Brevo backup</option>');
  });

  it('shows a notice when no email provider is enabled', () => {
    const html = launchPage(USER, [], [], [{ id: 1, name: 'X', enabled: false, provider: 'smtp' }]);
    expect(html).toContain('No hay proveedores de email habilitados');
  });

  it('renders the wizard navigation buttons', () => {
    const html = render();
    expect(html).toContain('id="wiz-prev"');
    expect(html).toContain('id="wiz-next"');
    expect(html).toContain('id="wiz-confirm"');
  });

  it('includes the step-4 calendar controls and hidden draft data', () => {
    const html = render();
    expect(html).toContain('id="wiz-cal"');
    expect(html).toContain('wiz-cal-cell');
    expect(html).toContain('name="launch-when" value="now"');
    expect(html).toContain('name="launch-when" value="schedule"');
    expect(html).toContain('id="launch-date"');
    expect(html).toContain('id="launch-time"');
    expect(html).toContain('WIZ_DRAFTS');
  });
});
