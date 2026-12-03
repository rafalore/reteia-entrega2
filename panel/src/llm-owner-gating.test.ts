/**
 * llm-owner-gating.test.ts - Owner-only gating de las rutas satélite LLM.
 *
 * La configuración de proveedores LLM es global (tabla llm_configs sin
 * tenant_id), por decisión del dueño solo el owner de la instalación puede
 * tocarla. La ruta principal GET /admin/settings/llm ya exigía requireOwner;
 * estas 3 rutas satélite quedaron endurecidas igual:
 *   - POST /admin/settings/test/:id     (test de conexión de config guardada)
 *   - GET  /admin/settings/models       (listado de modelos del provider)
 *   - POST /admin/settings/test-llm     (test de conexión con credenciales
 *                                        aún no guardadas, CW-171)
 *
 * Un admin de tenant SÍ tiene el permiso llm.edit (rol admin default), pero
 * como no es owner debe recibir 403 SIN que la respuesta filtre datos (nombre
 * de la config, API key, lista de modelos). El owner (tenant_id NULL) con
 * llm.edit accede con normalidad.
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { db, createLlmConfig, deleteLlmConfig } from './db';
import { createUser, createSession } from './auth';
import { getRoleByName, getPermissionByName } from './rbac';
import { resetRateLimits } from './security';

const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const TENANT = `llmog-${RUN}`;
const ADMIN = `llmog-admin-${RUN}`;
const OWNER = `llmog-owner-${RUN}`;
const LEAKED_KEY = ('sk-llmog-LEA' + 'KED-KEY-0001');
const DEAD_ENDPOINT = 'http://127.0.0.1:1';

let app: any;
let adminSession = '', adminCsrf = '';
let ownerSession = '', ownerCsrf = '';
let configId = 0;

function req(session: string, csrf: string, method: string, path: string, body?: BodyInit, contentType?: string) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${session}; csrf_token=${csrf}`,
      'x-csrf-token': csrf,
      ...(contentType ? { 'Content-Type': contentType } : {}),
    },
    body,
  }));
}

describe('LLM owner gating: rutas satélite solo para el dueño', () => {
  beforeAll(async () => {
    process.env.PORT = '0';
    resetRateLimits();
    app = (await import('./index')).app;

    db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT, TENANT, TENANT);

    // Admin de tenant: rol admin (tiene llm.edit por default) pero con tenant.
    const admin = await createUser(ADMIN, 'TestPass1234!!!', 'admin', undefined, true, TENANT);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP, admin.id);
    const sAdmin = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(admin.id) as any);
    adminSession = sAdmin.session; adminCsrf = sAdmin.csrf;

    // Owner de la instalación: tenant NULL (mismo criterio que
    // core-agent-brechas / drafts-tenant-scope). El rol efectivo vive en
    // user_roles, por eso se linkea el rol admin acá.
    db.prepare("INSERT INTO users (username, password_hash, totp_secret, role, tenant_id) VALUES (?, 'hash', ?, 'admin', NULL) ON CONFLICT(username) DO NOTHING").run(OWNER, TOTP);
    const owner = db.prepare('SELECT * FROM users WHERE username = ?').get(OWNER) as any;
    const adminRole = getRoleByName('admin');
    if (adminRole) {
      db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)').run(owner.id, adminRole.id);
    }
    // El seed de permisos puede no traer llm.edit en la base de prueba:
    // garantizar permiso + vínculo con el rol admin (idempotente).
    db.prepare("INSERT INTO permissions (name, description, resource, action) VALUES ('llm.edit', 'Gestionar configuraciones LLM', 'llm', 'edit') ON CONFLICT(name) DO NOTHING").run();
    const perm = getPermissionByName('llm.edit');
    if (adminRole && perm) {
      db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(adminRole.id, perm.id);
    }
    const sOwner = await createSession(owner);
    ownerSession = sOwner.session; ownerCsrf = sOwner.csrf;

    // Config global del owner con endpoint muerto (el test falla rápido
    // offline) y API key que no debe filtrarse nunca.
    const cfg = createLlmConfig('ollama', 'LLOG Owner Config', 'llama3', DEAD_ENDPOINT, LEAKED_KEY);
    configId = cfg.id;
  });

  afterAll(() => {
    deleteLlmConfig(configId);
    db.prepare('DELETE FROM user_roles WHERE user_id = (SELECT id FROM users WHERE username = ?)').run(OWNER);
    db.prepare('DELETE FROM users WHERE username = ?').run(OWNER);
    db.prepare('DELETE FROM users WHERE username = ?').run(ADMIN);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(TENANT);
  });

  it('tenant admin: POST /admin/settings/test/:id -> 403 sin filtrar datos', async () => {
    const res = await req(adminSession, adminCsrf, 'POST', `/admin/settings/test/${configId}`, new FormData());
    expect(res.status).toBe(403);
    const body = await res.text();
    expect(body).not.toContain(LEAKED_KEY);
    expect(body).not.toContain('LLOG Owner Config');
  });

  it('tenant admin: GET /admin/settings/models -> 403 sin listar modelos', async () => {
    const res = await req(adminSession, adminCsrf, 'GET', `/admin/settings/models?provider=ollama&endpoint=${encodeURIComponent(DEAD_ENDPOINT)}`);
    expect(res.status).toBe(403);
    const body = await res.text();
    expect(body).not.toContain(LEAKED_KEY);
    expect(body).not.toContain('"models"');
  });

  it('tenant admin: POST /admin/settings/test-llm -> 403 sin filtrar datos', async () => {
    const res = await req(adminSession, adminCsrf, 'POST', '/admin/settings/test-llm', JSON.stringify({
      provider: 'ollama', endpoint: DEAD_ENDPOINT, api_key: LEAKED_KEY, model: 'llama3',
    }), 'application/json');
    expect(res.status).toBe(403);
    const body = await res.text();
    expect(body).not.toContain(LEAKED_KEY);
    expect(body).not.toContain('"success"');
  });

  it('owner: POST /admin/settings/test/:id ejecuta el test (endpoint muerto -> página con error, 200)', async () => {
    const res = await req(ownerSession, ownerCsrf, 'POST', `/admin/settings/test/${configId}`, new FormData());
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Error de conexión');
    expect(html).not.toContain(LEAKED_KEY);
  });

  it('owner: GET /admin/settings/models responde JSON (endpoint muerto -> success:false, 200)', async () => {
    const res = await req(ownerSession, ownerCsrf, 'GET', `/admin/settings/models?provider=ollama&endpoint=${encodeURIComponent(DEAD_ENDPOINT)}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('success');
  });

  it('owner: POST /admin/settings/test-llm con body válido responde JSON (endpoint muerto -> success:false, 200)', async () => {
    // El handler lee campos con c.req.parseBody() (form, no JSON — igual que
    // el test de wizard-llm-probe); el wizard LLM manda JSON, tema aparte.
    const form = new URLSearchParams({ provider: 'ollama', endpoint: DEAD_ENDPOINT, api_key: '', model: 'llama3' });
    const res = await req(ownerSession, ownerCsrf, 'POST', '/admin/settings/test-llm', form.toString(), 'application/x-www-form-urlencoded');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(false);
  });
});
