/**
 * cw202-menu-copys.test.ts - CW-202 regression tests for the menu copy fixes.
 *
 * The sidebar group is "Configurar" (not "Configuración") and feature names
 * follow the current menu labels ("Reutilizar", "Reciclaje", "Conexión con
 * SgChat", "Avisos automáticos"). Covers the disabled-module pages of
 * observability / LoRA adapters / GraphRAG / evals, the omnichannel
 * Reutilizar and Plantillas tabs, the Reteia Mailing compose guard, the
 * generated API reference and the in-app help topics.
 *
 * Project: Reteia (comway-panel)
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db, getFeatureOverride, setFeatureOverride, getAppSetting, setAppSetting } from './db';
import { createUser, createSession, generateTOTPSecret, getUserById } from './auth';
import { assignRoleToUser, getRoleByName } from './rbac';
import { config } from './config';
import { renderApiReferenceMarkdown } from './api-docs';
import { HELP_TOPICS } from './help';

// Hono app instance loaded once for all tests.
let app: any;

// Authenticated admin user created before each test.
let adminUser: Awaited<ReturnType<typeof createUser>>;

// Session cookie issued to adminUser.
let sessionToken: string;

// CSRF token associated with sessionToken.
let csrfToken: string;

// Modules whose disabled pages are asserted; they are DEFAULT_OFF feature gates.
const OFF_FEATURES = ['observabilidad', 'lora_adapters', 'graphrag', 'evals'] as const;

// Previous feature override values, restored after the suite.
const prevOverrides = new Map<string, boolean | undefined>();

// Previous Reteia Mailing API key, restored after the suite.
let prevMailingKey: string | null = null;

// Previous Reteia Mailing API key (config singleton), restored after the suite.
let prevConfigMailingKey = '';

/**
 * authRequest - Perform an authenticated request against the test app.
 *
 * @param method - HTTP method.
 * @param path - URL path.
 * @param body - Optional request body.
 * @returns The Hono response promise.
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
    },
    body,
  }));
}

// Load the application once after setting required secrets.
beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;
});

// Create a clean admin user with superadmin role and a valid session/CSRF pair,
// and force the audited modules OFF so their disabled pages render.
beforeEach(async () => {
  adminUser = await createUser(`cw202-copy-${Date.now()}`, 'TestPass123!', 'admin');
  const secret = generateTOTPSecret(adminUser.username);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const reloaded = getUserById(adminUser.id);
  if (reloaded) adminUser = reloaded;
  const superadminRole = getRoleByName('superadmin');
  if (superadminRole) {
    assignRoleToUser(adminUser.id, superadminRole.id);
  }
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;

  // The compose guard falls back to the config singleton when no app_setting
  // exists; blank it so the "missing API key" branch fires deterministically.
  prevConfigMailingKey = config.notifications.envialoSimpleApiKey;
  config.notifications.envialoSimpleApiKey = '';

  for (const feature of OFF_FEATURES) {
    if (!prevOverrides.has(feature)) prevOverrides.set(feature, getFeatureOverride(feature));
    setFeatureOverride(feature, false);
  }
});

afterAll(() => {
  for (const [feature, prev] of prevOverrides) {
    setFeatureOverride(feature, prev === true);
  }
  config.notifications.envialoSimpleApiKey = prevConfigMailingKey;
  if (prevMailingKey !== null) setAppSetting('envialosimple_api_key', prevMailingKey);
  db.prepare("DELETE FROM users WHERE username LIKE 'cw202-copy-%'").run();
});

/**
 * Disabled-module pages must point to "Configurar → Módulos", the real
 * sidebar group (was "Configuración → Módulos", pre-CW-202).
 */
describe('CW-202 disabled-module pages point to Configurar → Módulos', () => {
  it('observability', async () => {
    const res = await authRequest('GET', '/admin/observability');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Configurar → Módulos');
    expect(html).not.toContain('Configuración → Módulos');
  });

  it('LoRA adapters', async () => {
    const res = await authRequest('GET', '/admin/settings/llm-adapters');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Configurar → Módulos');
    expect(html).not.toContain('Configuración → Módulos');
  });

  it('GraphRAG', async () => {
    const res = await authRequest('GET', '/admin/knowledge/graph');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Configurar → Módulos');
    expect(html).not.toContain('Configuración → Módulos');
  });

  it('Evaluaciones', async () => {
    const res = await authRequest('GET', '/admin/evals');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Configurar → Módulos');
    expect(html).not.toContain('Configuración → Módulos');
  });
});

/**
 * Omnicanal tabs must use the current sidebar feature names and menu groups.
 */
describe('CW-202 omnicanal tab copies', () => {
  it('Reutilizar tab uses "Reutilizar" and "Reciclaje" (pre-CW-186: "Repurpose"/"Recycling")', async () => {
    const res = await authRequest('GET', '/admin/omni?tab=reutilizar');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('>Reutilizar</h3>');
    expect(html).toContain('Abrir Reutilizar');
    expect(html).toContain('Ayuda de Reutilizar');
    expect(html).toContain('>Reciclaje</h3>');
    expect(html).toContain('Abrir Reciclaje');
    expect(html).not.toContain('Repurpose');
    expect(html).not.toContain('Recycling');
  });

  it('Plantillas tab points to Configurar → Proveedores de contenido', async () => {
    const res = await authRequest('GET', '/admin/omni?tab=plantillas');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Configurar → Proveedores de contenido');
    expect(html).not.toContain('Configuración → Proveedores de contenido');
  });
});

/**
 * Reteia Mailing compose guard must reference the real sidebar location of
 * the API key settings ("Marketing → Reteia Mailing").
 */
describe('CW-202 mailing compose guard copy', () => {
  it('points to Marketing → Reteia Mailing', async () => {
    prevMailingKey = getAppSetting('envialosimple_api_key') ?? null;
    db.prepare("DELETE FROM app_settings WHERE key = 'envialosimple_api_key'").run();
    const res = await authRequest('GET', '/admin/mailing-studio/compose');
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('Marketing → Reteia Mailing');
    expect(html).not.toContain('Configuración → Reteia Mailing');
  });
});

/**
 * Unit-level copies: generated API reference and in-app help topics.
 */
describe('CW-202 generated docs and help copies', () => {
  it('API reference points to Configurar → Conexión con SgChat and Administrar → Avisos automáticos', () => {
    const md = renderApiReferenceMarkdown({ info: { title: 'Panel', version: '1.0.0' }, paths: {}, 'x-mcp-tools': [] } as any);
    expect(md).toContain('Configurar → Conexión con SgChat');
    expect(md).toContain('Administrar → Avisos automáticos');
    expect(md).not.toContain('Configuración → MCP');
    expect(md).not.toContain('Configuración → Webhooks');
  });

  it('help topics use current menu and button names', () => {
    const repurposing = HELP_TOPICS.find(t => t.id === 'repurposing');
    expect(repurposing).toBeDefined();
    const repurposingSteps = repurposing?.steps ?? [];
    for (const step of repurposingSteps) {
      expect(step).not.toContain('Repurpose');
    }
    expect(repurposingSteps.join(' ')).toContain('Reutilizar para redes');

    const ragHybrid = HELP_TOPICS.find(t => t.id === 'rag-hybrid');
    expect(ragHybrid).toBeDefined();
    const ragHybridSteps = ragHybrid?.steps ?? [];
    for (const step of ragHybridSteps) {
      expect(step).not.toContain('Configuración → IA');
    }
    expect(ragHybridSteps.join(' ')).toContain('Configurar → Inteligencia artificial → Proveedores de IA');
  });
});
