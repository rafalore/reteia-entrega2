/**
 * @file config-hub-completo.test.ts
 * @description CW-186 — Hub de configuración completo + consolidación del
 *   sidebar de Configurar. Verifica:
 *   - configHubSections devuelve 16 categorías (ids únicos, permisos del
 *     catálogo RBAC real, fail-closed), incluidas las cards "App de LinkedIn"
 *     y "Configuración de la app" con sus hrefs nuevos.
 *   - settingsPanelPage renderiza las tarjetas nuevas con su helpLink a
 *     /admin/help/<doc> y marca activo el item "Configuración" del sidebar.
 *   - Sidebar: items con `permission` solo visibles para usuarios con id y
 *     permiso; el hub (/admin/settings-panel) y Módulos siguen visibles para
 *     cualquier usuario autenticado; "Config. avanzada" ya no existe.
 * @author Agente de desarrollo — Cowork Reteia
 * @date 2026-10-21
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

const { layout, settingsPanelPage, configHubSections } = await import('./views');
const { createUser, deleteUser } = await import('./auth');
const { ALL_SEED_PERMISSIONS } = await import('./rbac-catalog');
const rbac = await import('./rbac');

const SEED_NAMES = new Set(ALL_SEED_PERMISSIONS.map(p => p.name));

describe('CW-186: configHubSections completo', () => {
  it('devuelve 19 secciones con ids únicos', () => {
    const sections = configHubSections();
    // CW-202: +2 cards (llm-adapters y notifier) sobre las 17 de CW-186.
    expect(sections.length).toBe(19);
    const ids = sections.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('incluye las 5 categorías nuevas con su href', () => {
    const byId = new Map(configHubSections().map(s => [s.id, s]));
    for (const [id, href] of [
      ['sitios', '/admin/websites'],
      ['asistentes', '/admin/wizards'],
      ['backups', '/admin/backups'],
      ['modulos', '/admin/modules'],
      ['seguridad', '/admin/security'],
    ] as const) {
      expect(byId.has(id), `falta sección "${id}"`).toBe(true);
      expect(byId.get(id)!.href).toBe(href);
    }
    // Las cards Sistema y "Configuración de la app" apuntan a su sección
    // embebida dentro del hub (los GETs /admin/system y /admin/app-settings
    // redirigen ahí).
    expect(byId.get('sistema')!.href).toBe('/admin/settings-panel#hub-sistema');
    expect(byId.get('app')!.href).toBe('/admin/settings-panel#hub-app-settings');
    // Card nueva: credenciales de la app de LinkedIn (página standalone).
    expect(byId.get('linkedin-app')!.href).toBe('/admin/settings/linkedin-app');
  });

  it('todos los permisos de cada sección existen en el catálogo RBAC (fail-closed)', () => {
    for (const s of configHubSections()) {
      expect(s.permissions.length, `sección "${s.id}" sin permisos`).toBeGreaterThan(0);
      for (const perm of s.permissions) {
        expect(SEED_NAMES.has(perm), `permiso "${perm}" de "${s.id}" fuera del catálogo`).toBe(true);
      }
    }
  });
});

describe('CW-186: hub render + sidebar', () => {
  // Usuario con todos los permisos para que el render del hub no dependa
  // del estado semilla de la DB (mismo patrón que config-hub.test.ts).
  let testRoleId = 0;
  let uid = 0;
  beforeAll(async () => {
    rbac.ensurePermissionCatalog();
    const user = await createUser(`hub-cw186-${Date.now()}`, 'HubPass123!XYZ', 'admin');
    uid = user.id;
    const role = rbac.createRole(`hub-cw186-role-${Date.now()}`, 'Rol temporal test CW-186');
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

  it('las tarjetas nuevas renderizan con su link de ayuda', () => {
    const html = settingsPanelPage({ id: uid, username: 'admin', role: 'admin' });
    for (const href of ['/admin/wizards', '/admin/backups', '/admin/modules', '/admin/security', '/admin/websites']) {
      expect(html).toContain(`href="${href}"`);
    }
    for (const doc of ['guides/wizards.md', 'guides/BACKUP.md', 'guides/MODULOS.md', 'guides/SECURITY_SCAN.md', 'guides/WEBSITES_CONNECTOR.md']) {
      expect(html).toContain(`/admin/help/${doc}`);
    }
  });

  it('el título del hub marca activo el item "Configuración" del sidebar', () => {
    const html = layout('Configuración', '<div class="card"><p>x</p></div>', { id: uid, username: 'admin', role: 'admin' });
    expect(html).toContain('class="nav-item active" data-label="Configuración"');
  });

  it('sidebar: usuario completo ve Backups; usuario sin id no (fail-closed)', () => {
    const full = layout('Test', '', { id: uid, username: 'admin', role: 'admin' });
    expect(full).toContain('href="/admin/backups"');
    // Sin id numérico no hay permisos resolubles: los items con `permission`
    // se ocultan, pero el hub y Módulos siguen visibles (página siempre accesible).
    const plain = layout('Test', '', { username: 'editor-sin-id', role: 'editor' });
    expect(plain).not.toContain('href="/admin/backups"');
    expect(plain).not.toContain('href="/admin/gdpr"');
    expect(plain).toContain('href="/admin/settings-panel"');
    expect(plain).toContain('href="/admin/modules"');
    expect(plain).toContain('href="/admin/security"');
  });

  it('sidebar: "Configuración" apunta al hub; "Config. avanzada" ya no existe', () => {
    const html = layout('Test', '', { id: uid, username: 'admin', role: 'admin' });
    expect(html).toContain('href="/admin/settings-panel"');
    expect(html).not.toContain('href="/admin/system"');
    expect(html).not.toContain('href="/admin/app-settings"');
  });
});
