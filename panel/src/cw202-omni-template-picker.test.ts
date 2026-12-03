/*
 * cw202-omni-template-picker.test.ts - Regresión CW-202: picker "Elegir
 * plantilla" alcanzable desde el tab Crear del centro omnicanal.
 *
 * Antes del fix, el selector de plantillas solo existía en el composer clásico
 * (generatePage) y /admin/generate redirige a /admin/omni, cuyo tab Crear no
 * lo ofrecía: el picker quedaba inalcanzable. Cubre:
 *   - GET /admin/omni?tab=crear muestra el botón "Elegir plantilla", el modal
 *     del selector y el script que consulta /admin/api/content-templates.
 *   - GET /admin/api/content-templates (la fuente de datos del picker) responde
 *     con las plantillas sembradas, con sesión real.
 *
 * Corre sobre la DB de test aislada por worker (test-setup.ts), con sesión y
 * CSRF reales. No usa APIs externas.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createUser, createSession } from './auth';
import { runWithTenantScope } from './tenant-scope';
import { db } from './db';
import { createTemplate } from './templates';
import { app } from './index';

const TENANT = 'cw202-tpl';
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

describe('CW-202: picker Elegir plantilla en el tab Crear del omnicanal', () => {
  let session = '';
  let csrf = '';
  let templateId = 0;

  beforeAll(async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES (?, 'CW202 Tpl', ?) ON CONFLICT(id) DO NOTHING").run(TENANT, TENANT);
    const user = await createUser('cw202-tpl-user', 'TestPass1234!!!', 'admin', undefined, true, TENANT);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const created = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = created.session;
    csrf = created.csrf;

    const tpl = runWithTenantScope(TENANT, () => createTemplate({
      name: 'Plantilla CW202 lanzamiento',
      network: 'LinkedIn',
      industry: 'Tecnología',
      objective: 'awareness',
      tone: 'professional',
      prompt_template: 'Escribí un post sobre {topic} para {audience}.',
      variables_json: JSON.stringify({ topic: 'monitoreo de redes', audience: 'PyMEs' }),
    }));
    templateId = tpl.id;
  });

  afterAll(() => {
    db.prepare('DELETE FROM content_templates WHERE id = ?').run(templateId);
  });

  it('GET /admin/omni?tab=crear muestra el botón, el modal y el fetch al API de plantillas', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/omni?tab=crear', {
      headers: { Cookie: `session=${session}` },
    }));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Elegir plantilla');
    expect(html).toContain('id="omni-open-template-picker"');
    expect(html).toContain('id="omni-template-picker-modal"');
    expect(html).toContain('id="omni-tpl-use"');
    expect(html).toContain('/admin/api/content-templates');
    // Sin onclick inline: los listeners se delegan por id (patrón del repo).
    expect(html).not.toContain('onclick=');
  });

  it('GET /admin/api/content-templates responde con la plantilla sembrada', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/api/content-templates?q=CW202', {
      headers: { Cookie: `session=${session}` },
    }));
    expect(res.status).toBe(200);
    const data = await res.json() as any;
    expect(Array.isArray(data.templates)).toBe(true);
    const names = data.templates.map((t: any) => t.name);
    expect(names).toContain('Plantilla CW202 lanzamiento');
  });
});
