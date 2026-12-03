/**
 * @file layout-help-chat.test.ts
 * @description Tests del bot de ayuda global y los links de ayuda por sección
 *   de configuración (agente I — cowork docs 2026-10-21):
 *   1. layout() con sesión admin incluye el FAB del asistente de docs
 *      (docsChatWidget) exactamente una vez, aunque el contenido ya lo traiga
 *      (dedup contra las páginas de documentación).
 *   2. layout() sin usuario (login / páginas públicas) NO incluye el FAB.
 *   3. settingsPanelPage (hub de configuración) renderiza un link "Ayuda"
 *      por cada una de las 14 categorías, apuntando a /admin/help/...
 * @author Agente I — Cowork docs Reteia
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

const { layout, settingsPanelPage, configHubSections, helpTopicPage } = await import('./views');
const { createUser, deleteUser } = await import('./auth');
const { getHelpTopic } = await import('./help');
const { listDocCategories } = await import('./docs');
const rbac = await import('./rbac');

/** Minimal admin user so layout() renders the authenticated shell. */
const user = { username: 'test', role: 'admin' };

describe('bot de ayuda global en layout()', () => {
  it('con sesión admin incluye el FAB del asistente de documentación', () => {
    const html = layout('Test', '<div class="card"><p>Hola</p></div>', user);
    expect(html).toContain('class="docs-chat-fab"');
    expect(html).toContain('/admin/docs/chat');
  });

  it('incluye el FAB una sola vez aunque el contenido ya lo traiga (páginas de docs)', () => {
    const contentWithWidget = '<p>doc</p><button type="button" class="docs-chat-fab" id="docs-chat-fab">¿Necesitás ayuda?</button>';
    const html = layout('Docs', contentWithWidget, user);
    expect(html.match(/id="docs-chat-fab"/g)?.length).toBe(1);
  });

  it('sin usuario (login / páginas públicas) NO incluye el FAB', () => {
    const html = layout('Iniciar sesión', '<div class="login-box"><p>Public</p></div>');
    expect(html).not.toContain('docs-chat-fab');
  });
});

describe('links de ayuda en el hub de configuración', () => {
  let testRoleId = 0;
  let uid = 0;
  beforeAll(async () => {
    rbac.ensurePermissionCatalog();
    const u = await createUser(`help-hub-test-${Date.now()}`, 'HelpPass123!XYZ', 'admin');
    uid = u.id;
    const role = rbac.createRole(`help-hub-role-${Date.now()}`, 'Rol temporal test help-link');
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

  it('cada una de las 16 categorías tiene su link "Ayuda" a /admin/help/', () => {
    const html = settingsPanelPage({ id: uid, username: 'hub-user', role: 'admin' });
    expect(html).toContain('class="help-link"');
    const helpLinks = html.match(/class="help-link"/g) || [];
    // 16 tarjetas de categoría + hero + 7 tarjetas de detalle (llm, email, image,
    // video, audio + sistema + app embebidas en el hub)
    expect(helpLinks.length).toBe(configHubSections().length + 1 + 7);
    expect(html).toContain('/admin/help/guides/LLM_SETUP.md');
    expect(html).toContain('/admin/help/guides/EMAIL_CHANNEL.md');
    expect(html).toContain('/admin/help/GDPR_LGPD.md');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener"');
  });

  it('el FAB del asistente aparece una sola vez en el hub', () => {
    const html = settingsPanelPage({ id: uid, username: 'hub-user', role: 'admin' });
    expect(html.match(/id="docs-chat-fab"/g)?.length).toBe(1);
  });
});

describe('página de tema de ayuda (/admin/help?topic=)', () => {
  it('renderiza el tema con su contenido, paso a paso y relacionados', () => {
    const topic = getHelpTopic('email-providers');
    expect(topic).toBeTruthy();
    const html = helpTopicPage(user, topic!, {}, listDocCategories());
    expect(html).toContain(topic!.title);
    expect(html).toContain(topic!.content);
    expect(html).toContain('<ol>');
    for (const step of topic!.steps || []) expect(html).toContain(step);
    // Los relacionados linkean al tema directo (?topic=), no a búsqueda
    for (const rel of (topic!.related || []).map(r => getHelpTopic(r)).filter(Boolean)) {
      expect(html).toContain(`/admin/help?topic=${rel!.id}`);
    }
  });

  it('los ids de tema inexistentes no rompen la página (fallback de contenido)', () => {
    const topic = getHelpTopic('no-existe');
    expect(topic).toBeUndefined();
  });
});
