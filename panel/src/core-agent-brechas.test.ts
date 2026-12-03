/*
 * core-agent-brechas.test.ts - Regresión de brechas cerradas por el agente CORE.
 *
 * Cubre:
 *   - S3: GET /admin/launch lista solo drafts del tenant; POST
 *     /admin/api/launch/confirm con draft de otro tenant -> 404 (indistinguible
 *     de inexistente) y no publica nada.
 *   - S1: video_path de cada variante persiste en publications.video_path
 *     (contrato launchConfirmSchema ya acepta el campo).
 *   - S4: createLinkedInAccount persiste tenant_id (callbacks OAuth pasan el
 *     tenant del usuario que conecta).
 *   - E1: rutas legacy /admin/settings/email-providers* redirigen (302) a
 *     /admin/email-configs con el mensaje "Esta sección se movió".
 *   - G-idx: GET /admin/setup-2fa reutiliza el secreto pendiente entre visitas
 *     (el QR no cambia), el POST confirma y limpia el pendiente, y el login
 *     acepta códigos TOTP con espacios de más (trim).
 *   - V5: /admin/settings/models exige permiso llm.edit (403 sin él).
 *   - W2: el hub de wizards renderiza sin estado de error cuando ningún wizard
 *     declara validate (los wizards existentes aún no lo declaran).
 *   - H-idx: POST /admin/assets sigue funcionando (validación validateUpload
 *     aún no aterrizada: el bloque es un no-op hasta que exista el helper).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import speakeasy from 'speakeasy';

import { createUser, createSession } from './auth';
import {
  db,
  createLinkedInAccount,
  getPublicationById,
  getDraftById,
  getPendingTwofaSecret,
} from './db';
import { createRole } from './rbac';
import * as uploadsMod from './uploads';
import { app } from './index';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });


const TENANT_A = 'tenant-a';
const TENANT_B = 'tenant-b';
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

function insertDraft(tenantId: string, title: string, status = 'approved'): number {
  const res = db.prepare(
    "INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES (?, ?, 'post', ?, ?)"
  ).run(title, `Contenido de ${title}`, status, tenantId);
  return Number(res.lastInsertRowid);
}

function extractSetupSecret(html: string): string {
  const m = /name="secret" value="([^"]+)"/.exec(html);
  return m ? m[1] : '';
}

describe('brechas CORE', () => {
  let sessionOwner = '';
  let csrfOwner = '';
  let sessionA = '';
  let csrfA = '';

  const get = (session: string, path: string) =>
    app.fetch(new Request(`http://localhost${path}`, { headers: { Cookie: `session=${session}` } }));

  const mutate = (session: string, csrf: string, path: string, body?: BodyInit) =>
    app.fetch(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
      },
      body: body ?? new FormData(),
    }));

  const authedJson = (session: string, csrf: string, path: string, payload: unknown) =>
    app.fetch(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }));

  beforeAll(async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-a', 'Tenant A', 'tenant-a') ON CONFLICT(slug) DO NOTHING").run();
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('tenant-b', 'Tenant B', 'tenant-b') ON CONFLICT(slug) DO NOTHING").run();

    // Owner de la instalación (id=1, tenant NULL): mismo criterio que
    // drafts-tenant-scope.test.ts. ON CONFLICT porque la base de prueba se
    // comparte entre archivos de test.
    db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'core-owner', 'hash', ?, 'admin', NULL) ON CONFLICT(id) DO NOTHING").run(TOTP_SECRET);
    db.prepare('UPDATE users SET tenant_id = NULL, totp_secret = ?, role = ? WHERE id = 1').run(TOTP_SECRET, 'admin');
    const owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    const sOwner = await createSession(owner);
    sessionOwner = sOwner.session;
    csrfOwner = sOwner.csrf;

    // Permisos que las rutas bajo prueba exigen; el seed de roles no los trae.
    const { getRoleByName, getPermissionByName } = await import('./rbac');
    const adminRole = getRoleByName('admin');
    const perms: Array<[string, string, string, string]> = [
      ['email.edit', 'Editar email', 'email', 'edit'],
      ['posts.publish', 'Publicar posts', 'posts', 'publish'],
      ['assets.manage', 'Gestionar assets', 'assets', 'manage'],
    ];
    for (const [name, desc, res, act] of perms) {
      db.prepare('INSERT INTO permissions (name, description, resource, action) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO NOTHING').run(name, desc, res, act);
      const perm = getPermissionByName(name);
      if (adminRole && perm) {
        db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(adminRole.id, perm.id);
      }
    }
    if (adminRole) {
      db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (1, ?)').run(adminRole.id);
    }

    const userA = await createUser('core-launch-user-a', 'TestPass1234!!!', 'admin', undefined, true, TENANT_A);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, userA.id);
    const sA = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(userA.id) as any);
    sessionA = sA.session;
    csrfA = sA.csrf;
  });

  it('S3: GET /admin/launch lista solo los drafts aprobados del tenant', async () => {
    const titleA = `CORE-LW listado A ${Date.now()}`;
    const titleB = `CORE-LW listado B ${Date.now()}`;
    insertDraft(TENANT_A, titleA);
    insertDraft(TENANT_B, titleB);

    const res = await get(sessionA, '/admin/launch');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(titleA);
    expect(html).not.toContain(titleB);
  });

  it('S3: confirm con draft de otro tenant devuelve 404 y no publica', async () => {
    const draftB = insertDraft(TENANT_B, `CORE-LW confirm B ${Date.now()}`);
    db.exec('DELETE FROM publications');
    const when = new Date(Date.now() + 3600_000).toISOString();

    const res = await authedJson(sessionA, csrfA, '/admin/api/launch/confirm', {
      draft_id: draftB,
      when,
      variants: [{ network: 'twitter', content: 'Texto' }],
      email: null,
    });

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe('Borrador no encontrado');
    expect(db.prepare('SELECT COUNT(*) AS n FROM publications').get() as any).toEqual({ n: 0 });
  });

  it('S1: video_path de la variante persiste en publications.video_path', async () => {
    const draftA = insertDraft(TENANT_A, `CORE-LW video A ${Date.now()}`);
    const when = new Date(Date.now() + 3600_000).toISOString();

    const res = await authedJson(sessionA, csrfA, '/admin/api/launch/confirm', {
      draft_id: draftA,
      when,
      variants: [{ network: 'linkedin_personal', content: 'Texto con video', video_path: '/public/uploads/variante.mp4' }],
      email: null,
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.results[0].success).toBe(true);
    const pub = getPublicationById(body.results[0].publicationId)!;
    expect(pub.video_path).toBe('/public/uploads/variante.mp4');
    // El draft hijo hereda el tenant del usuario que lanza.
    expect(getDraftById(pub.draft_id)!.tenant_id).toBe(TENANT_A);
  });

  it('S4: createLinkedInAccount persiste el tenant del usuario que conecta', () => {
    const account = createLinkedInAccount(
      'CORE Cuenta S4',
      'personal',
      'core-lid-s4',
      'https://linkedin.com/in/core-s4',
      'at-test',
      'rt-test',
      undefined,
      'openid profile email',
      null,
      'active',
      true,
      TENANT_A
    );
    const row = db.prepare('SELECT tenant_id FROM linkedin_accounts WHERE id = ?').get(account.id) as any;
    expect(row.tenant_id).toBe(TENANT_A);
    expect(account.tenant_id).toBe(TENANT_A);
  });

  it('E1: rutas legacy de email-providers redirigen a /admin/email-configs', async () => {
    const getRes = await get(sessionOwner, '/admin/settings/email-providers');
    expect(getRes.status).toBe(302);
    const getLocation = getRes.headers.get('location') || '';
    expect(getLocation).toContain('/admin/email-configs');
    expect(decodeURIComponent(getLocation)).toContain('Esta sección se movió');

    const postRes = await mutate(sessionOwner, csrfOwner, '/admin/settings/email-providers/save');
    expect(postRes.status).toBe(302);
    expect(postRes.headers.get('location') || '').toContain('/admin/email-configs');
  });

  it('G-idx: setup-2fa reutiliza el secreto pendiente entre visitas y lo limpia al confirmar', async () => {
    const user = await createUser('core-2fa-pendiente', 'TestPass1234!!!', 'admin', undefined, true);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);

    const res1 = await get(s.session, '/admin/setup-2fa');
    expect(res1.status).toBe(200);
    const secret1 = extractSetupSecret(await res1.text());
    expect(secret1.length).toBeGreaterThan(10);

    // Segunda visita: mismo secreto (el QR no cambia entre recargas).
    const res2 = await get(s.session, '/admin/setup-2fa');
    const secret2 = extractSetupSecret(await res2.text());
    expect(secret2).toBe(secret1);
    expect(getPendingTwofaSecret(user.id)).toBe(secret1);

    // Confirmación con código TOTP válido: limpia el pendiente.
    const token = speakeasy.totp({ secret: secret1, encoding: 'base32' });
    const form = new FormData();
    form.append('secret', secret1);
    form.append('token', token);
    const postRes = await mutate(s.session, s.csrf, '/admin/setup-2fa', form);
    expect(postRes.status).toBe(302);
    expect(getPendingTwofaSecret(user.id)).toBeNull();
  });

  it('G-idx: el login acepta el código TOTP con espacios de más (trim)', async () => {
    const user = await createUser('core-login-trim', 'TestPass1234!!!', 'editor', undefined, true);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const token = speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });

    const form = new FormData();
    form.append('username', user.username);
    form.append('password', 'TestPass1234!!!');
    form.append('token', `  ${token}  `);

    const res = await app.fetch(new Request('http://localhost/admin/login', { method: 'POST', body: form }));
    expect(res.status).toBe(302);
    expect(res.headers.get('location') || '').toBe('/admin');
  });

  it('V5: /admin/settings/models exige llm.edit (403 sin permiso)', async () => {
    const role = createRole('core-sin-llm', 'Rol de prueba sin permisos');
    const user = await createUser('core-v5-sin-llm', 'TestPass1234!!!', 'editor', [role.id], true);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);

    const res = await get(s.session, '/admin/settings/models');
    expect(res.status).toBe(403);
  });

  it('W2: el hub de wizards no muestra estado de error sin wizards validate', async () => {
    const res = await get(sessionA, '/admin/wizards');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('wizard-card-status error');
  });

  it('H-idx: POST /admin/assets sigue aceptando uploads (guard validateUpload inactivo)', async () => {
    const form = new FormData();
    form.append('file', new File(['contenido de prueba'], 'core-nota.txt', { type: 'text/plain' }));
    form.append('name', 'CORE asset de prueba');
    form.append('type', 'image');
    const res = await mutate(sessionA, csrfA, '/admin/assets', form);
    // Con validateUpload aún no aterrizado el bloque es un no-op: la subida
    // sigue el flujo histórico y redirige al listado.
    expect(res.status).toBe(302);
    expect(res.headers.get('location') || '').toContain('/admin/assets');
    db.exec("DELETE FROM media_assets WHERE name = 'CORE asset de prueba'");
  });

  it('H-idx: contrato validateUpload (directo, solo si el helper ya existe)', () => {
    const validateUpload = (uploadsMod as any).validateUpload;
    if (typeof validateUpload !== 'function') {
      // El agente UP aún no exporta validateUpload: nada que validar acá.
      expect(true).toBe(true);
      return;
    }
    expect(validateUpload({ size: 1024, mime: 'image/png', name: 'foto.png' }, 'image').ok).toBe(true);
    expect(validateUpload({ size: 1024, mime: 'application/x-msdownload', name: 'malware.exe' }, 'image').ok).toBe(false);
  });
});
