/**
 * @file config-hub.test.ts
 * @description Tests para el hub de configuración (estilo "Panel de control de Windows")
 *   reimplementado en views.ts (settingsPanelPage + configHubSections + evaluateConfigChecks)
 *   y el CSS asociado (public/css/config-hub.css).
 * @author Agente A — Cowork nocturno Reteia
 * @date 2026-10-19
 * @see a-summary.md · spec panel-settings-frontend-summary.md (autor Agente A)
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

const { settingsPanelPage, configHubSections, evaluateConfigChecks } = await import('./views');
const { createLlmConfig, deleteLlmConfig } = await import('./db');
const { createUser, deleteUser } = await import('./auth');
const rbac = await import('./rbac');

describe('configHubSections', () => {
  it('devuelve 19 secciones con ids únicos', () => {
    const sections = configHubSections();
    // CW-202: +2 cards (llm-adapters y notifier) sobre las 17 de CW-186.
    expect(sections.length).toBe(19);
    const ids = sections.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('todas tienen href, icon, label y al menos un permiso', () => {
    for (const s of configHubSections()) {
      expect(s.href.length).toBeGreaterThan(0);
      expect(s.icon.length).toBeGreaterThan(0);
      expect(s.label.length).toBeGreaterThan(0);
      expect(s.permissions.length).toBeGreaterThan(0);
    }
  });
});

describe('evaluateConfigChecks (purA)', () => {
  it('sin checks → pending 0%', () => {
    expect(evaluateConfigChecks([])).toEqual({ status: 'pending', pct: 0 });
  });
  it('todo activo → ok 100%', () => {
    expect(evaluateConfigChecks([true, true])).toEqual({ status: 'ok', pct: 100 });
  });
  it('mitad → pending 50%', () => {
    expect(evaluateConfigChecks([true, false])).toEqual({ status: 'pending', pct: 50 });
  });
  it('un error pesa igual que un pendiente pero marca error', () => {
    expect(evaluateConfigChecks(['error', true])).toEqual({ status: 'error', pct: 50 });
  });
  it('false → pending 0%', () => {
    expect(evaluateConfigChecks([false])).toEqual({ status: 'pending', pct: 0 });
  });
});

describe('settingsPanelPage (hub Config)', () => {
  // El hub filtra por rbac: se crea un usuario temporal con todos los
  // permisos para que el render deje de depender del estado semilla de la DB.
  let testRoleId = 0;
  let uid = 0;
  beforeAll(async () => {
    rbac.ensurePermissionCatalog();
    const user = await createUser(`hub-test-${Date.now()}`, 'HubPass123!XYZ', 'admin');
    uid = user.id;
    const role = rbac.createRole(`hub-test-role-${Date.now()}`, 'Rol temporal test config-hub');
    testRoleId = role.id;
    rbac.setRolePermissions(role.id, rbac.getAllPermissions().map(p => p.id));
    rbac.assignRoleToUser(uid, role.id);
  });
  afterAll(() => {
    rbac.removeRoleFromUser(uid, testRoleId);
    rbac.deleteRole(testRoleId);
    rbac.invalidatePermissionCache();
    deleteUser(uid);
  });

  it('renderea la grilla, buscador y modo simple', () => {
    const html = settingsPanelPage({ id: uid, username: 'admin', role: 'admin' });
    expect(html).toContain('class="cat-grid"');
    expect(html).toContain('id="hub-search"');
    expect(html).toContain('data-mode="simple"');
  });

  it('admin no ve toggles de LLM (solo owner)', () => {
    const cfg = createLlmConfig('ollama', 'Hub Test Admin', 'comway-default', 'http://localhost:11435', 'test-key', 0.7, 2000, false, true);
    try {
      const html = settingsPanelPage({ id: uid, username: 'admin', role: 'admin' });
      expect(html).not.toContain(`/admin/settings/${cfg.id}/toggle`);
      expect(html).toContain('Solo el propietario puede activar modelos.');
    } finally {
      deleteLlmConfig(cfg.id);
    }
  });

  it('owner ve toggles de LLM', () => {
    const cfg = createLlmConfig('ollama', 'Hub Test Owner', 'comway-default', 'http://localhost:11435', 'test-key', 0.7, 2000, false, true);
    try {
      const html = settingsPanelPage({ id: uid, username: 'owner', role: 'owner' });
      expect(html).toContain(`/admin/settings/${cfg.id}/toggle`);
    } finally {
      deleteLlmConfig(cfg.id);
    }
  });

  it('sin acceso a nada muestra el fallback vacío, no revienta', () => {
    const html = settingsPanelPage({ id: 9999, username: 'nadie', role: 'viewer' });
    expect(html).toContain('No tenés acceso');
  });

  it('renderiza mensaje success', () => {
    const html = settingsPanelPage({ id: uid, username: 'admin', role: 'admin' }, 'Guardado');
    expect(html).toContain('Guardado');
    expect(html).toContain('alert');
  });
});
