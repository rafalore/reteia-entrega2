/**
 * llm-edit-flow.test.ts - Circuito completo del bug "Editar proveedor LLM
 * vuelve a la ventana anterior" (reporte del owner).
 *
 * Causa raíz: /admin/settings hace 302 a /admin/settings-panel descartando el
 * query string, así que los links que apuntaban a `/admin/settings?edit=<id>`
 * (o al Cancelar del form de edición) rebotaban al panel general. Fix:
 * todos los links del flujo de edición de proveedores LLM apuntan a
 * `/admin/settings/llm[?edit=<id>]`.
 *
 * Verifica a nivel HTTP con sesión de owner sobre la app real:
 *   - GET /admin/settings/llm?edit=<id> -> 200 y el form trae
 *     `<input type="hidden" name="id" value="<id>">` (modo edición real).
 *   - El HTML de la lista contiene `/admin/settings/llm?edit=<id>` y NUNCA
 *     `/admin/settings?edit=` ni `href="/admin/settings"` suelto (el Cancelar
 *     del form de edición también apunta a /admin/settings/llm).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { db, createLlmConfig, deleteLlmConfig } from './db';
import { createSession } from './auth';
import { getRoleByName, assignRoleToUser, removeRoleFromUser } from './rbac';
import { resetRateLimits } from './security';

const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();

let app: any;
let session = '', csrf = '';
let configId = 0;
let addedSuperadmin = false;

function ownerHeaders(): Record<string, string> {
  return {
    Cookie: `session=${session}; csrf_token=${csrf}`,
    'x-csrf-token': csrf,
  };
}

describe('Flujo de edición de proveedor LLM (owner)', () => {
  beforeAll(async () => {
    process.env.PORT = '0';
    resetRateLimits();

    // Owner: user id=1 sin tenant (mismo criterio que requireOwner y que
    // semantic-guard-integration.test.ts). El rol superadmin le da llm.edit.
    db.prepare('UPDATE users SET tenant_id = NULL WHERE id = 1').run();
    let owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    if (!owner) {
      db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'llm-edit-flow-owner', 'hash', ?, 'admin', NULL)").run(TOTP);
      owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    }
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = 1').run(TOTP);
    const superadmin = getRoleByName('superadmin');
    if (superadmin) {
      const already = db.prepare('SELECT 1 FROM user_roles WHERE user_id = 1 AND role_id = ?').get(superadmin.id);
      if (!already) {
        assignRoleToUser(1, superadmin.id);
        addedSuperadmin = true;
      }
    }
    const s = await createSession(owner);
    session = s.session; csrf = s.csrf;

    app = (await import('./index')).app;

    // Provider de prueba: ollama con endpoint muerto para que el handler
    // falle rápido offline (mismo truco que redteam2-classic-secrets).
    const cfg = createLlmConfig('ollama', `llm-edit-flow-${RUN}`, 'llama3', 'http://127.0.0.1:1', 'sk-test-edit-flow');
    configId = cfg.id;
  });

  afterAll(() => {
    deleteLlmConfig(configId);
    if (addedSuperadmin) {
      const superadmin = getRoleByName('superadmin');
      if (superadmin) removeRoleFromUser(1, superadmin.id);
    }
  });

  it('GET /admin/settings/llm?edit=<id> con owner da 200 y renderiza el form de edición', async () => {
    const res = await app.fetch(new Request(`http://localhost/admin/settings/llm?edit=${configId}`, {
      headers: ownerHeaders(),
    }));
    expect(res.status).toBe(200);
    const html = await res.text();
    // Modo edición: hidden input con el id de la configuración.
    expect(html).toContain(`<input type="hidden" name="id" value="${configId}">`);
    // El Cancelar del form vuelve a la lista de LLM, no a /admin/settings
    // (esa ruta hace 302 a /admin/settings-panel y descarta el contexto).
    expect(html).toContain('<a href="/admin/settings/llm"><button type="button" class="secondary">Cancelar</button></a>');
    // La clave nunca se re-envía al cliente (write-only).
    expect(html).not.toContain('sk-test-edit-flow');
  });

  it('la lista de proveedores enlaza Editar a /admin/settings/llm?edit=<id>', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/settings/llm', {
      headers: ownerHeaders(),
    }));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`/admin/settings/llm?edit=${configId}`);
    // Patrón viejo del bug: query edit sobre la ruta que redirige.
    expect(html).not.toContain(`/admin/settings?edit=${configId}`);
  });
});
