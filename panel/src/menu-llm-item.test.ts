/*
 * menu-llm-item.test.ts - CW-176: reorganizacion del menu lateral.
 *
 * Verifica en el HTML del layout():
 *   - Item nuevo "Proveedores de IA" -> /admin/settings/llm, visible solo
 *     para el owner (ownerOnly) con permiso llm.edit.
 *   - Items nuevos de rutas /admin/* que no tenian entrada: Seguridad
 *     (/admin/security, solo requireAuth), Frases a evitar
 *     (/admin/phrases-to-avoid, prompts.view) y Reteia Mailing
 *     (/admin/settings/envialosimple, settings.view).
 *   - Subgrupos presentes: Inteligencia artificial, Marca, Multimedia y
 *     Seguridad (Configurar) junto a Privacidad y datos (Configurar) y
 *     Publicidad (Redes sociales) ya
 *     existentes. El subgrupo "Redes" se colapsó en el item único "Canales"
 *     → /admin/community; el email quedó consolidado en un item único "Email"
 *     (/admin/email) y Reteia Mailing se movió al grupo Marketing.
 *   - Orden alfabetico por label dentro de Configurar y Administrar.
 *
 * El owner es el user id=1 sin tenant (mismo criterio que ownerOnly del
 * menu). Corre contra la DB default del panel.
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

import { db } from './db';
import {
  createRole, deleteRole, setRolePermissions, assignRoleToUser,
  removeRoleFromUser, getPermissionByName, invalidatePermissionCache,
  ensureTestReportPermissions,
} from './rbac';
import { layout } from './views';

const OWNER_PERMS = [
  'llm.edit', 'prompts.view', 'settings.view', 'test_reports.view',
  // CW-186: items de Configurar con permission (fail-closed) que el owner
  // necesita para seguir viendo la cadena alfabetica de hrefs.
  'backups.view', 'gdpr.view', 'link_in_bio.view', 'brand.view',
  'image.view', 'video.view', 'audio.view', 'security.view', 'mcp.view',
  'websites.view', 'tutorials.view', 'wordpress.view',
];

let roleId = 0;
let createdOwner = false;
let owner: any = null;
// CW-191: cuando Bun corre varios archivos en el mismo worker, la copia de la
// DB se comparte y otro test puede haber creado al user id=1 CON tenant
// (ownerOnly exige id=1 sin tenant). Guardamos el tenant para restaurarlo.
let restoreTenant: string | null | undefined = undefined;

/** pos - Posicion de un href completo (con comillas) en el HTML. */
function pos(html: string, href: string): number {
  return html.indexOf(`href="${href}"`);
}

/** sliceGroup - Recorta el bloque HTML de un grupo del menu lateral. */
function sliceGroup(html: string, label: string): string {
  // CW-178: el summary del grupo envuelve el label en <span> y lleva
  // data-label, asi que se localiza por el atributo (unambiguous).
  const start = html.indexOf(`data-label="${label}">`);
  expect(start).toBeGreaterThan(-1);
  const rest = html.slice(start + 1);
  const end = rest.indexOf('menu-group-summary');
  return end === -1 ? rest : rest.slice(0, end);
}

describe('CW-176: menu lateral reorganizado', () => {
  beforeAll(() => {
    ensureTestReportPermissions();
    const permIds = OWNER_PERMS
      .map(name => getPermissionByName(name)?.id)
      .filter((id): id is number => typeof id === 'number');
    expect(permIds).toHaveLength(OWNER_PERMS.length);
    const role = createRole(`cw176-menu-test-${Date.now()}`);
    roleId = role.id;
    setRolePermissions(roleId, permIds);
    // Owner = user id 1 sin tenant (criterio ownerOnly del menu).
    const existing = db.prepare('SELECT id, tenant_id FROM users WHERE id = 1').get() as any;
    if (!existing) {
      db.prepare("INSERT INTO users (id, username, password_hash, role, tenant_id, totp_secret) VALUES (1, 'cw176-owner', 'hash', 'admin', NULL, 'JBSWY3DPEHPK3PXP')").run();
      createdOwner = true;
    } else if (existing.tenant_id != null) {
      restoreTenant = existing.tenant_id;
      db.prepare('UPDATE users SET tenant_id = NULL WHERE id = 1').run();
    }
    assignRoleToUser(1, roleId);
    invalidatePermissionCache();
    owner = db.prepare('SELECT * FROM users WHERE id = 1').get();
  });

  afterAll(() => {
    removeRoleFromUser(1, roleId);
    deleteRole(roleId);
    invalidatePermissionCache();
    if (createdOwner) db.prepare('DELETE FROM users WHERE id = 1').run();
    else if (restoreTenant !== undefined) db.prepare('UPDATE users SET tenant_id = ? WHERE id = 1').run(restoreTenant);
  });

  it('el owner ve el item Proveedores de IA en /admin/settings/llm', () => {
    const html = layout('Test', '', owner);
    expect(html).toContain('href="/admin/settings/llm"');
    expect(html).toContain('Proveedores de IA');
  });

  it('el item LLM es exclusivo del owner (ownerOnly + llm.edit)', () => {
    const html = layout('Test', '', { username: 'editor-sin-id', role: 'editor' });
    expect(html).not.toContain('href="/admin/settings/llm"');
  });

  it('items nuevos: Seguridad, Frases a evitar y Reteia Mailing', () => {
    const html = layout('Test', '', owner);
    expect(html).toContain('href="/admin/security"');
    expect(html).toContain('href="/admin/phrases-to-avoid"');
    expect(html).toContain('href="/admin/settings/envialosimple"');
    expect(html).toContain('Reteia Mailing');
    // Item sin permission (la ruta solo exige requireAuth): visible para
    // cualquier usuario autenticado. Los items con permission se filtran.
    const plain = layout('Test', '', { username: 'editor-sin-id', role: 'editor' });
    expect(plain).toContain('href="/admin/security"');
    expect(plain).not.toContain('href="/admin/phrases-to-avoid"');
  });

  it('subgrupos presentes (Marca, IA, Multimedia, Seguridad; Redes se colapsó)', () => {
    const html = layout('Test', '', owner);
    // 6 subgrupos: Publicidad (Redes sociales) + Privacidad y datos,
    // Inteligencia artificial, Marca, Multimedia y
    // Seguridad (Configurar). El subgrupo "Redes" se colapsó en el item único
    // "Canales" → /admin/community; el subgrupo Email fue reemplazado por el
    // item único "Email" (/admin/email).
    const subgroupCount = html.split('class="menu-subgroup"').length - 1;
    expect(subgroupCount).toBe(6);
    for (const label of ['Publicidad', 'Inteligencia artificial', 'Marca', 'Multimedia', 'Seguridad']) {
      expect(html).toContain(`<span class="nav-label">${label}</span></summary>`);
    }
  });

  it('Configurar: orden alfabetico por label (items y subgrupos)', () => {
    const html = sliceGroup(layout('Test', '', owner), 'Configurar');
    // Cadena de hrefs en el orden alfabetico de sus labels. Los subgrupos
    // quedan entre medio segun su label (Inteligencia artificial, Marca,
    // Multimedia, Privacidad y datos, Seguridad). "Asistentes guiados" es el
    // wizards, "Configuración" es el hub /admin/settings-panel; los items
    // "Config general" (/admin/app-settings) y "Config. avanzada"
    // (/admin/system) desaparecieron (el hub los reemplaza). Email es item
    // unico y Reteia Mailing se fue al grupo Marketing.
    const chain = [
      '/admin/wizards',            // Asistentes guiados
      '/admin/settings-panel',     // Configuración (hub)
      '/admin/backups',            // Copias de seguridad
      '/admin/email-configs',      // Email
      '/admin/link-in-bio',        // Enlaces de perfil
      '/admin/modules',            // Módulos
      '/admin/websites',           // Sitios web
      '/admin/tutorials',          // Tutoriales
      '/admin/wordpress-sites',    // WordPress
    ];
    let prev = -1;
    for (const href of chain) {
      const idx = pos(html, href);
      expect(idx).toBeGreaterThan(prev);
      prev = idx;
    }
  });

  it('Administrar: orden alfabetico por label', () => {
    const html = sliceGroup(layout('Test', '', owner), 'Administrar');
    const chain = [
      '/admin/webhooks',               // Avisos automáticos
      '/admin/help',                   // Ayuda
      '/admin/assets',                 // Biblioteca de recursos
      '/admin/billing/provider-credits',// Créditos
      '/admin/utm',                    // Enlaces de campaña
      '/admin/analytics',              // Estadísticas
      '/admin/billing',                // Facturación
      '/admin/hashtags',               // Hashtags
      '/admin/integrations/hubspot',   // HubSpot
      '/admin/integrations/looker-studio', // Looker Studio
      '/admin/best-time-to-post',      // Mejor horario
      '/admin/reports/narrative',      // Reportes
      '/admin/reports/tests',          // Reportes de tests
      '/admin/roles',                  // Roles
      '/admin/integrations/salesforce',// Salesforce
      '/admin/integrations/slack',     // Slack
      '/admin/ab-tests',               // Tests A/B
      '/admin/users',                  // Usuarios
    ];
    let prev = -1;
    for (const href of chain) {
      const idx = pos(html, href);
      expect(idx).toBeGreaterThan(prev);
      prev = idx;
    }
  });
});
