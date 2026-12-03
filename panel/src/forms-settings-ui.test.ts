/**
 * forms-settings-ui.test.ts - Unit tests for form & settings pages (F2.4)
 *
 * Verifies that the LLM settings page (/admin/settings) renders progressive
 * disclosure for advanced fields (accessible toggle with aria-expanded /
 * aria-controls, remembered per session), that URL / API key fields carry
 * client-side validation hooks (data-validate, aria-describedby, role=alert
 * error messages with human microcopy), and that the webhooks and Slack
 * settings pages expose the same validation pattern on their URL inputs.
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

import { settingsPage, webhooksPage, slackSettingsPage, systemHubPage, systemHubItems, emailProvidersPage, SETTINGS_CATEGORIES } from './views';

const mockUser = { username: 'forms-ui', role: 'admin' };

const slackData = {
  config: {
    enabled: false,
    webhookUrl: '',
    channel: '',
    emoji: '',
    username: '',
    alertTypes: {} as Record<string, boolean>,
  },
};

describe('LLM settings form (settings page)', () => {
  it('renders advanced fields behind an accessible progressive-disclosure toggle', () => {
    const html = settingsPage(mockUser, [], {});

    expect(html).toContain('class="adv-toggle"');
    expect(html).toContain('id="llm-adv-toggle"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="llm-adv-panel"');
    expect(html).toContain('id="llm-adv-panel"');
    // Advanced fields live inside the collapsible panel.
    expect(html).toContain('id="llm-endpoint"');
    expect(html).toContain('id="llm-api_key"');
  });

  it('opens the advanced panel by default when editing an existing config', () => {
    const editing = { id: 1, provider: 'ollama', model: 'comway-default', endpoint: '', api_key: '', temperature: 0.7, max_tokens: 2000 };
    const html = settingsPage(mockUser, [], {}, editing);

    expect(html).toContain('aria-expanded="true"');
  });

  it('wires client-side validation with role=alert errors and human microcopy', () => {
    const html = settingsPage(mockUser, [], {});

    expect(html).toContain('data-validate="url"');
    expect(html).toContain('data-validate="apikey"');
    expect(html).toContain('aria-describedby="llm-endpoint-error"');
    expect(html).toContain('aria-describedby="llm-api_key-error"');
    expect(html).toContain('id="llm-endpoint-error" role="alert" hidden');
    expect(html).toContain('id="llm-api_key-error" role="alert" hidden');
    expect(html).toContain('Esta dirección no parece una URL válida. Debería empezar con https://');
    expect(html).toContain('Esta clave no parece válida. Verificá que no tenga espacios al final.');
    // The layout script ships the shared validation rules + session memory.
    expect(html).toContain('FIELD_RULES');
    expect(html).toContain('panel-adv-');
  });

  it('uses friendly labels for technical knobs and explains them inline', () => {
    const html = settingsPage(mockUser, [], {});

    expect(html).toContain('Creatividad');
    expect(html).toContain('Extensión máxima de respuesta');
    expect(html).toContain('Gasto máximo en USD (opcional)');
    expect(html).toContain('label-info');
    // Technical hints tell the user why each field matters.
    expect(html).toContain('más alta = más creativa, más baja = más fiel y predecible');
  });
});

describe('Webhooks form', () => {
  it('exposes URL validation with an accessible error message', () => {
    const html = webhooksPage(mockUser, [], ['post.published']);

    expect(html).toContain('id="hook-url"');
    expect(html).toContain('data-validate="url"');
    expect(html).toContain('aria-describedby="hook-url-error"');
    expect(html).toContain('id="hook-url-error" role="alert" hidden');
    expect(html).toContain('Esta dirección no parece una URL válida. Debería empezar con https://');
  });

  it('carries the same validation into the edit dialog', () => {
    const webhook = { id: 7, name: 'Avisos al sitio', url: 'https://example.com/hook', events: '["post.published"]', secret: '' };
    const html = webhooksPage(mockUser, [webhook], ['post.published']);

    expect(html).toContain('id="edit-hook-url-7"');
    expect(html).toContain('aria-describedby="edit-hook-url-7-error"');
  });
});

describe('Slack settings form', () => {
  it('validates the webhook URL and explains where it comes from', () => {
    const html = slackSettingsPage(mockUser, slackData);

    expect(html).toContain('data-validate="url"');
    expect(html).toContain('aria-describedby="slack-webhook-url-error"');
    expect(html).toContain('id="slack-webhook-url-error" role="alert" hidden');
    expect(html).toContain('La dirección que te da Slack al crear el Incoming Webhook');
    expect(html).toContain('https://hooks.slack.com/');
  });
});

describe('Regresión: navegación de configuración', () => {
  it('el botón Editar de un proveedor LLM abre su formulario (no redirige a otro lado)', () => {
    const html = settingsPage(mockUser, [
      { id: 1, provider: 'openrouter', name: 'OpenRouter', model: 'x', endpoint: '', is_active: true, sort_order: 1 },
    ], {});

    expect(html).toContain('/admin/settings/llm?edit=1');
    expect(html).not.toContain('/admin/settings?edit=1');
  });

  it('la tarjeta "Sistema" de Config. avanzada apunta al hub de sistema', () => {
    const system = SETTINGS_CATEGORIES.find(c => c.id === 'system');
    expect(system).toBeDefined();
    expect(system!.href).toBe('/admin/system');
  });

  it('el hub de sistema lista usuarios, roles, auditoría, config general, email y seguridad', () => {
    const items = systemHubItems();
    const hrefs = items.map(i => i.href);

    expect(hrefs).toContain('/admin/users');
    expect(hrefs).toContain('/admin/roles');
    expect(hrefs).toContain('/admin/audit-logs');
    expect(hrefs).toContain('/admin/app-settings');
    expect(hrefs).toContain('/admin/email-configs');
    expect(hrefs).toContain('/admin/security');
  });

  it('el hub aclara que el email del sistema es transaccional (no marketing)', () => {
    const email = systemHubItems().find(i => i.href === '/admin/email-configs');
    expect(email).toBeDefined();
    expect(email!.label).toBe('Email del sistema');
    expect(email!.description).toContain('Reteia Mailing');
  });

  it('un usuario sin permisos ve el mensaje de acceso en el hub', () => {
    const html = systemHubPage({ id: 999999, username: 'sin-permisos', role: 'viewer' });

    expect(html).toContain('No tenés acceso a ninguna sección de sistema.');
  });
});

describe('Regresión: aclaración transaccional en Proveedores de email', () => {
  it('la página explica que es correo transaccional y deriva el marketing a Reteia Mailing', () => {
    const html = emailProvidersPage(mockUser, []);

    expect(html).toContain('transaccional');
    expect(html).toContain('no es para marketing');
    expect(html).toContain('/admin/settings/envialosimple');
    expect(html).toContain('Reteia Mailing');
  });
});
