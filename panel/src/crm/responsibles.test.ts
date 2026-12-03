/**
 * responsibles.test.ts - ABM de responsables de area de leads (CW-144).
 *
 * Cubre:
 *   - CRUD de db.ts (createLeadResponsible/updateLeadResponsible/deleteLeadResponsible,
 *     getAllLeadResponsibles, getLeadResponsibleById): defaults, COALESCE,
 *     filtrado por tenant.
 *   - getActiveLeadResponsiblesForArea: solo activos, solo del area pedida,
 *     solo del tenant pedido (fallback = cadena global del caller).
 *   - leadResponsibleAreas: JSON roto tolerado (nunca tira).
 *   - E2E de rutas /admin/responsibles con requireAuth de seam (sin auth real):
 *     flujo completo create (multi-select de areas via FormData repetido) ->
 *     list -> edit -> toggle -> delete, validaciones 422 y RBAC negativo
 *     (sin permiso 'email.edit' -> 403).
 *
 * Corre contra la DB default del panel; limpia lead_responsibles de su tenant
 * de prueba en beforeEach/afterAll. Sin red, sin child_process.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { Hono } from 'hono';
import {
  db,
  createLeadResponsible,
  getAllLeadResponsibles,
  getLeadResponsibleById,
  updateLeadResponsible,
  deleteLeadResponsible,
  getActiveLeadResponsiblesForArea,
  leadResponsibleAreas,
} from '../db';
import { createUser, deleteUser } from '../auth';
import { registerLeadResponsiblesRoutes } from './routes';

const TEST_TENANT = 'responsibles-test';
// Usuario real creado para el seam: audit() exige FK a users, así que el
// user inyectado en el context tiene que existir en la DB.
let seamUser: { id: number; username: string };

beforeAll(async () => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  seamUser = await createUser(`resp-test-${Date.now()}`, 'RespPass1234!!!', 'admin');
});

beforeEach(() => {
  db.prepare('DELETE FROM lead_responsibles WHERE tenant_id = ?').run(TEST_TENANT);
});

afterAll(() => {
  db.prepare('DELETE FROM lead_responsibles WHERE tenant_id = ?').run(TEST_TENANT);
  deleteUser(seamUser.id);
});

// ---------------------------------------------------------------------------
// CRUD unitario
// ---------------------------------------------------------------------------

describe('lead_responsibles CRUD (db)', () => {
  it('create: defaults activo=true, areas serializadas como JSON', () => {
    const row = createLeadResponsible(TEST_TENANT, { name: 'Ana Resp', email: 'ana@example.com', areas: ['ventas', 'soporte'] });
    expect(row.id).toBeGreaterThan(0);
    expect(row.tenant_id).toBe(TEST_TENANT);
    expect(row.active).toBe(1);
    expect(leadResponsibleAreas(row)).toEqual(['ventas', 'soporte']);
    expect(row.created_at).toBeTruthy();
    expect(row.updated_at).toBeTruthy();
  });

  it('create: active=false se respeta', () => {
    const row = createLeadResponsible(TEST_TENANT, { name: 'Ina', email: 'ina@example.com', areas: [], active: false });
    expect(row.active).toBe(0);
  });

  it('getById: trae la fila; getAll filtra por tenant', () => {
    const a = createLeadResponsible(TEST_TENANT, { name: 'A', email: 'a@example.com', areas: ['ventas'] });
    createLeadResponsible('otro-tenant', { name: 'B', email: 'b@example.com', areas: ['ventas'] });
    const fetched = getLeadResponsibleById(a.id);
    expect(fetched?.name).toBe('A');
    expect(getAllLeadResponsibles(TEST_TENANT).map((r) => r.name)).toEqual(['A']);
    db.prepare("DELETE FROM lead_responsibles WHERE tenant_id = 'otro-tenant'").run();
  });

  it('update: COALESCE solo toca los campos pasados', () => {
    const row = createLeadResponsible(TEST_TENANT, { name: 'A', email: 'a@example.com', areas: ['ventas'] });
    updateLeadResponsible(row.id, { email: 'a2@example.com' });
    const after = getLeadResponsibleById(row.id)!;
    expect(after.email).toBe('a2@example.com');
    expect(after.name).toBe('A');
    expect(leadResponsibleAreas(after)).toEqual(['ventas']);
    updateLeadResponsible(row.id, { areas: ['marketing'], active: false });
    const after2 = getLeadResponsibleById(row.id)!;
    expect(leadResponsibleAreas(after2)).toEqual(['marketing']);
    expect(after2.active).toBe(0);
  });

  it('delete: borra la fila', () => {
    const row = createLeadResponsible(TEST_TENANT, { name: 'A', email: 'a@example.com', areas: [] });
    deleteLeadResponsible(row.id);
    expect(getLeadResponsibleById(row.id) ?? null).toBeNull();
  });

  it('getActiveLeadResponsiblesForArea: solo activos del area y del tenant', () => {
    createLeadResponsible(TEST_TENANT, { name: 'V1', email: 'v1@example.com', areas: ['ventas'] });
    createLeadResponsible(TEST_TENANT, { name: 'V2', email: 'v2@example.com', areas: ['ventas', 'soporte'] });
    createLeadResponsible(TEST_TENANT, { name: 'Off', email: 'off@example.com', areas: ['ventas'], active: false });
    createLeadResponsible(TEST_TENANT, { name: 'Sop', email: 'sop@example.com', areas: ['soporte'] });
    createLeadResponsible('otro-tenant', { name: 'Otro', email: 'otro@example.com', areas: ['ventas'] });

    const ventas = getActiveLeadResponsiblesForArea('ventas', TEST_TENANT).map((r) => r.name);
    expect(ventas.sort()).toEqual(['V1', 'V2']);
    const soporte = getActiveLeadResponsiblesForArea('soporte', TEST_TENANT).map((r) => r.name);
    expect(soporte.sort()).toEqual(['Sop', 'V2']);
    expect(getActiveLeadResponsiblesForArea('marketing', TEST_TENANT)).toEqual([]);
    db.prepare("DELETE FROM lead_responsibles WHERE tenant_id = 'otro-tenant'").run();
  });

  it('leadResponsibleAreas: tolera JSON roto y devuelve []', () => {
    db.prepare(
      "INSERT INTO lead_responsibles (tenant_id, name, email, areas, active) VALUES (?, 'Roto', 'roto@example.com', 'no-json', 1)"
    ).run(TEST_TENANT);
    const row = getAllLeadResponsibles(TEST_TENANT).find((r) => r.name === 'Roto')!;
    expect(leadResponsibleAreas(row)).toEqual([]);
    // Tambien tolera un JSON que no es array.
    db.prepare("UPDATE lead_responsibles SET areas = '{\"a\":1}' WHERE id = ?").run(row.id);
    expect(leadResponsibleAreas(getLeadResponsibleById(row.id)!)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// E2E de rutas /admin/responsibles (requireAuth de seam, sin auth real)
// ---------------------------------------------------------------------------

/**
 * makeRequireAuth - Seam del requireAuth real: inyecta un usuario fake y el
 * tenant context, y exige los permisos declarados en la ruta contra la lista
 * `granted` (simula RBAC sin tocar sesiones ni la tabla de usuarios).
 */
function makeRequireAuth(granted: string[]) {
  return (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) =>
    async (c: any) => {
      const user = { id: seamUser.id, username: seamUser.username, role: 'admin' };
      c.set('user', user);
      c.set('tenantContext', { tenantId: TEST_TENANT, partnerId: null, isOwner: false });
      if (permissions.length && !permissions.every((p) => granted.includes(p))) {
        return c.html('<h1>403 - Acceso denegado</h1>', 403);
      }
      return handler(c, user);
    };
}

function renderHtml(c: any, html: string, status?: number) {
  return c.html(html, status);
}

function buildApp(granted: string[]) {
  const app = new Hono();
  registerLeadResponsiblesRoutes(app, makeRequireAuth(granted), renderHtml);
  return app;
}

function postForm(path: string, fields: Record<string, string | string[]>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const v of Array.isArray(value) ? value : [value]) fd.append(key, v);
  }
  return { method: 'POST', body: fd } as const;
}

describe('rutas /admin/responsibles (E2E, seam)', () => {
  let app: Hono;

  beforeEach(() => {
    app = buildApp(['email.edit']);
  });

  it('flujo completo: create (multi-select) → list → edit → toggle → delete', async () => {
    // Create con dos areas repetidas en el FormData (parseBody all:true → array).
    const resCreate = await app.request('/admin/responsibles', postForm('/admin/responsibles', {
      name: 'Ana Resp',
      email: 'ana@example.com',
      areas: ['ventas', 'soporte'],
    }));
    expect(resCreate.status).toBe(302);
    const rows = getAllLeadResponsibles(TEST_TENANT);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Ana Resp');
    expect(leadResponsibleAreas(rows[0]).sort()).toEqual(['soporte', 'ventas']);

    // List muestra el nombre y las areas.
    const resList = await app.request('/admin/responsibles');
    expect(resList.status).toBe(200);
    const listHtml = await resList.text();
    expect(listHtml).toContain('Ana Resp');
    expect(listHtml).toContain('ana@example.com');
    expect(listHtml).toContain('Ventas');

    // Edit (form) muestra el nombre cargado.
    const resEditForm = await app.request(`/admin/responsibles/${rows[0].id}/edit`);
    expect(resEditForm.status).toBe(200);
    expect(await resEditForm.text()).toContain('Ana Resp');

    // Update: cambia nombre, email y deja una sola area.
    const resUpdate = await app.request(`/admin/responsibles/${rows[0].id}`, postForm(`/admin/responsibles/${rows[0].id}`, {
      name: 'Ana Actualizada',
      email: 'ana2@example.com',
      areas: ['marketing'],
    }));
    expect(resUpdate.status).toBe(302);
    const updated = getLeadResponsibleById(rows[0].id)!;
    expect(updated.name).toBe('Ana Actualizada');
    expect(updated.email).toBe('ana2@example.com');
    expect(leadResponsibleAreas(updated)).toEqual(['marketing']);

    // Toggle: desactiva.
    const resToggle = await app.request(`/admin/responsibles/${rows[0].id}/toggle`, { method: 'POST' });
    expect(resToggle.status).toBe(302);
    expect(getLeadResponsibleById(rows[0].id)!.active).toBe(0);

    // Delete: borra.
    const resDelete = await app.request(`/admin/responsibles/${rows[0].id}/delete`, { method: 'POST' });
    expect(resDelete.status).toBe(302);
    expect(getLeadResponsibleById(rows[0].id) ?? null).toBeNull();
  });

  it('create: areas invalidas se filtran (solo ids de LEAD_AREAS)', async () => {
    const res = await app.request('/admin/responsibles', postForm('/admin/responsibles', {
      name: 'Filtro',
      email: 'filtro@example.com',
      areas: ['ventas', 'no-es-area', '42'],
    }));
    expect(res.status).toBe(302);
    const rows = getAllLeadResponsibles(TEST_TENANT);
    expect(leadResponsibleAreas(rows[0])).toEqual(['ventas']);
  });

  it('create: sin areas marcadas queda lista vacia (cae a cadena global)', async () => {
    const res = await app.request('/admin/responsibles', postForm('/admin/responsibles', {
      name: 'Sin Areas',
      email: 'sin@example.com',
    }));
    expect(res.status).toBe(302);
    expect(leadResponsibleAreas(getAllLeadResponsibles(TEST_TENANT)[0])).toEqual([]);
  });

  it('create: name o email vacios → 422 con mensaje', async () => {
    const resNoName = await app.request('/admin/responsibles', postForm('/admin/responsibles', { name: '', email: 'a@example.com' }));
    expect(resNoName.status).toBe(422);
    expect(await resNoName.text()).toContain('obligatorios');

    const resBadEmail = await app.request('/admin/responsibles', postForm('/admin/responsibles', { name: 'A', email: 'no-es-email' }));
    expect(resBadEmail.status).toBe(422);
    expect(await resBadEmail.text()).toContain('formato');
  });

  it('RBAC: sin permiso email.edit → 403 en list y create', async () => {
    const deniedApp = buildApp([]); // sin ningun permiso
    const resList = await deniedApp.request('/admin/responsibles');
    expect(resList.status).toBe(403);
    const resCreate = await deniedApp.request('/admin/responsibles', postForm('/admin/responsibles', {
      name: 'X', email: 'x@example.com',
    }));
    expect(resCreate.status).toBe(403);
    // No se creó nada.
    expect(getAllLeadResponsibles(TEST_TENANT)).toHaveLength(0);
  });

  it('delete de id inexistente: redirect sin romper', async () => {
    const res = await app.request('/admin/responsibles/999999/delete', { method: 'POST' });
    expect(res.status).toBe(302);
  });
});
