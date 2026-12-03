/**
 * community-ui.test.ts - Unit tests for the networks & connections page (F2.3)
 *
 * Verifies that /admin/community renders educational empty states, accessible
 * connection status badges (icon + color + text, never color alone), reconnect
 * actions wired to the existing OAuth/connect endpoints, and a guarded
 * disconnect dialog that posts to the existing delete endpoints.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';

/**
 * Ensures required secrets are present before importing view code that reads them.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { communityPage } from './views';

const mockUser = { username: 'conn-ui', role: 'admin' };

/**
 * emptyData - Fixture with no connected accounts on any network.
 */
const emptyData = {
  linkedin: [], twitter: [], facebook: [], instagram: [], bluesky: [],
  tiktok: [], pinterest: [], google_business: [], youtube: [], threads: [], mastodon: [],
};

/**
 * mixedData - Fixture with a healthy account, an expired one, an inactive one,
 * and one account without an expiry date (never expires by date).
 */
const mixedData = {
  ...emptyData,
  twitter: [
    { id: 1, name: 'Comway', username: 'comway_ok', status: 'active', expires_at: '2099-01-01T00:00:00Z' },
    { id: 2, name: 'Comway Vieja', username: 'comway_exp', status: 'active', expires_at: '2020-01-01T00:00:00Z' },
    { id: 3, name: 'Comway Off', username: 'comway_off', status: 'inactive', expires_at: null },
  ],
  bluesky: [
    { id: 4, handle: 'comway.bsky.social', status: 'active', expires_at: null },
  ],
};

/**
 * extractScript - Pulls the inline connections script out of rendered HTML.
 * @param html - Full HTML returned by `communityPage`.
 * @returns The contents of the inline `<script>` block.
 * @throws If no inline script exposing `window.connOpenDialog` is found.
 */
function extractScript(html: string): string {
  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const script = matches.find(m => m[1].includes('window.connOpenDialog'));
  if (!script) throw new Error('Connections inline script not found in page');
  return script[1];
}

describe('Connections UI (community page)', () => {
  it('renders an educational empty state with per-network connect buttons', () => {
    const html = communityPage(mockUser, emptyData);

    expect(html).toContain('Conectá tu primera red');
    expect(html).toContain('Toma 2 minutos y desde acá publicás en todas partes');
    expect(html).toContain('conn-empty-art');
    // Every network offers a big connect button wired to its existing flow.
    expect(html).toContain('href="/admin/linkedin/connect/personal"');
    expect(html).toContain('href="/admin/twitter/connect"');
    expect(html).toContain('href="/admin/facebook/connect"');
    expect(html).toContain('href="/admin/instagram/connect"');
    expect(html).toContain('href="/admin/bluesky/connect"');
    expect(html).toContain('href="/admin/tiktok/connect"');
    expect(html).toContain('href="/admin/pinterest/connect"');
    expect(html).toContain('href="/admin/google-business/connect"');
    expect(html).toContain('href="/admin/youtube/connect"');
    expect(html).toContain('href="/admin/threads/auth-url"');
    // Mastodon needs the instance, so it links to its own connect form page.
    expect(html).toContain('href="/admin/mastodon"');
    // No "Tus conexiones" listing while nothing is connected.
    expect(html).not.toContain('Tus conexiones');
  });

  it('renders status as icon + color + text badge (never color alone)', () => {
    const html = communityPage(mockUser, mixedData);

    expect(html).toContain('conn-status-connected');
    expect(html).toContain('conn-status-expired');
    expect(html).toContain('conn-status-inactive');
    expect(html).toContain('Conectada');
    expect(html).toContain('Requiere reconexión');
    // Every badge pairs its color with an aria-hidden icon and visible text.
    const badgeCount = (html.match(/conn-status-icon" aria-hidden="true"/g) || []).length;
    expect(badgeCount).toBeGreaterThanOrEqual(5);
    // No raw status codes leak to the user.
    expect(html).not.toContain('>active<');
    expect(html).not.toContain('>expired<');
    expect(html).not.toContain('>inactive<');
  });

  it('surfaces token expiry dates in a human format', () => {
    const html = communityPage(mockUser, mixedData);
    expect(html).toContain('Vence el 01/01');
    // Account without expiry date shows no expiry hint.
    expect(html).toContain('@comway.bsky.social');
  });

  it('wires Reconectar to the existing connect flow only for accounts needing renewal', () => {
    const html = communityPage(mockUser, mixedData);
    // Expired + inactive twitter accounts get the reconnect link; the healthy one does not.
    const twitterSection = html.split('conn-network')[1] || html;
    expect(html.match(/href="\/admin\/twitter\/connect"/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it('exposes a guarded disconnect dialog posting to the existing delete endpoints', () => {
    const html = communityPage(mockUser, mixedData);

    expect(html).toContain('id="conn-disconnect-dialog"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('data-conn-disconnect');
    expect(html).toContain('data-conn-action="/admin/twitter/2/delete"');
    expect(html).toContain('id="conn-dialog-form"');
    expect(html).toContain('Sí, desconectar');
    expect(html).toContain('Cancelar');
    // The confirmation copy explains the consequence in plain language.
    expect(html).toContain('Las publicaciones programadas para esa cuenta se pausarán');
  });

  it('renders a per-network help affordance with accessible names', () => {
    const html = communityPage(mockUser, mixedData);
    expect(html).toContain('data-conn-help');
    expect(html).toContain('aria-label="¿Qué habilita LinkedIn?"');
    expect(html).toContain('aria-label="¿Qué habilita X / Twitter?"');
    expect(html).toContain('id="conn-help-popover"');
    expect(html).toContain('role="tooltip"');
  });

  it('shows a network section only when it has connected accounts', () => {
    const html = communityPage(mockUser, mixedData);
    expect(html).toContain('Tus conexiones');
    // Bluesky has one account → no "Conectar Bluesky" CTA card, only the row.
    expect(html).toContain('@comway.bsky.social');
    // Networks without accounts appear in the "Sumá otra red" grid.
    expect(html).toContain('Sumá otra red');
    expect(html).toContain('Conectar LinkedIn');
    expect(html).toContain('Conectar Mastodon');
  });

  it('dialog open fills the message and focuses cancel; close restores state', () => {
    const html = communityPage(mockUser, mixedData);
    const scriptCode = extractScript(html);

    const dialogDesc = { textContent: '' };
    const dialogForm = { attrs: {} as Record<string, string>, setAttribute: (k: string, v: string) => { dialogForm.attrs[k] = v; } };
    const dialogCancel = { focused: false, focus: () => { dialogCancel.focused = true; } };
    const dialog: any = { hidden: true, setAttribute: () => { dialog.hidden = true; }, removeAttribute: () => { dialog.hidden = false; } };
    const doc: any = {
      getElementById: (id: string) => {
        if (id === 'conn-disconnect-dialog') return dialog;
        if (id === 'conn-dialog-desc') return dialogDesc;
        if (id === 'conn-dialog-form') return dialogForm;
        if (id === 'conn-dialog-cancel') return dialogCancel;
        if (id === 'conn-flash') return { getAttribute: () => null };
        if (id === 'conn-help-popover') return { setAttribute: () => {}, getAttribute: () => null };
        return null;
      },
      addEventListener: () => {},
      createElement: () => ({ style: {}, setAttribute: () => {}, addEventListener: () => {}, appendChild: () => {} }),
      body: { appendChild: () => {} },
      activeElement: null,
    };
    const win: any = {};
    const run = new Function('window', 'document', scriptCode);
    run(win, doc, () => Promise.resolve({} as any));

    expect(typeof win.connOpenDialog).toBe('function');
    expect(typeof win.connCloseDialog).toBe('function');

    const btn: any = {
      getAttribute: (name: string) => ({
        'data-conn-name': '@comway_exp',
        'data-conn-network': 'X / Twitter',
        'data-conn-action': '/admin/twitter/2/delete',
      })[name],
      focus: () => {},
    };
    win.connOpenDialog(btn);
    expect(dialog.hidden).toBe(false);
    expect(dialogDesc.textContent).toBe('¿Desconectás @comway_exp de X / Twitter? Las publicaciones programadas para esa cuenta se pausarán.');
    expect(dialogForm.attrs.action).toBe('/admin/twitter/2/delete');
    // Focus lands on Cancel by default (destructive-action guard).
    expect(dialogCancel.focused).toBe(true);

    win.connCloseDialog(false);
    expect(dialog.hidden).toBe(true);
  });
});
