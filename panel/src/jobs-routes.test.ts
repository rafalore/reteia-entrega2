/*
 * jobs-routes.test.ts - Tests del wiring HTTP de la cola de jobs (slice S8d).
 *
 * Cubre las rutas /admin/jobs* end-to-end:
 *   - Auth: sin login redirige a /admin/login.
 *   - Scoping multi-tenant (fail-closed): un tenant no ve trabajos de otro
 *     ni en el listado ni en el detalle (404); el retry ajeno tambien da 404.
 *   - Owner (user id=1, tenant NULL) ve todos los tenants y la columna Tenant.
 *   - Filtro opt ?status=.
 *   - Estados con badge texto+icono+color en el HTML ("Detenido", "Listo").
 *   - Empty state para un tenant sin trabajos.
 *   - POST /admin/jobs/:id/retry: failed -> pending (302 + estado), done ->
 *     409 con microcopy humano.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll } from 'bun:test';
import { db } from './db';
import { createUser, createSession } from './auth';
import { enqueueJob, getJob } from './jobs';
import { app } from './index';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front of it has its own
// tests (src/cowork/legacy-gate.test.ts). COWORK_STRICT=0 lets the request reach the handler directly.
import { beforeAll as __cwBefore, afterAll as __cwAfter } from 'bun:test';
const __cwStrict = process.env.COWORK_STRICT;
__cwBefore(() => { process.env.COWORK_STRICT = '0'; });
__cwAfter(() => { if (__cwStrict === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __cwStrict; });

const TOTP_SECRET = 'JBSWY3DPEHPK3PXP'; // base32 de ejemplo, evita el redirect a setup-2fa
const TENANT_A = 'e2e-jobs-a';
const TENANT_B = 'e2e-jobs-b';
const TENANT_C = 'e2e-jobs-c';

function setJobStatus(id: string, status: string, fields = ''): void {
  db.prepare(`UPDATE jobs SET status = ? ${fields} WHERE id = ?`).run(status, id);
}

describe('rutas /admin/jobs (scoping multi-tenant, e2e)', () => {
  let sessionOwner = '';
  let csrfOwner = '';
  let sessionA = '';
  let csrfA = '';
  let sessionB = '';
  let csrfB = '';
  let sessionC = '';
  let csrfC = '';

  function authedRequest(session: string, csrf: string, method: string, path: string, body?: string) {
    return app.fetch(new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body,
    }));
  }

  function ownerRequest(method: string, path: string, body?: string) {
    return authedRequest(sessionOwner, csrfOwner, method, path, body);
  }
  function tenantARequest(method: string, path: string, body?: string) {
    return authedRequest(sessionA, csrfA, method, path, body);
  }
  function tenantBRequest(method: string, path: string, body?: string) {
    return authedRequest(sessionB, csrfB, method, path, body);
  }
  function tenantCRequest(method: string, path: string, body?: string) {
    return authedRequest(sessionC, csrfC, method, path, body);
  }

  beforeAll(async () => {
    for (const t of [TENANT_A, TENANT_B, TENANT_C]) {
      db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?) ON CONFLICT(slug) DO NOTHING').run(t, `E2E ${t}`, t);
    }

    // Dueno: user id=1 siempre opera sin tenant. Cada worker tiene su propia copia.
    db.prepare('UPDATE users SET tenant_id = NULL WHERE id = 1').run();
    let owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    if (!owner) {
      db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'jobs-owner', 'hash', ?, 'admin', NULL) ON CONFLICT(id) DO NOTHING").run(TOTP_SECRET);
      owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
    }
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = 1').run(TOTP_SECRET);
    const ownerSession = await createSession(owner);
    sessionOwner = ownerSession.session;
    csrfOwner = ownerSession.csrf;

    for (const [username, tenant, setter] of [
      ['jobs-user-a', TENANT_A, (s: string, c: string) => { sessionA = s; csrfA = c; }],
      ['jobs-user-b', TENANT_B, (s: string, c: string) => { sessionB = s; csrfB = c; }],
      ['jobs-user-c', TENANT_C, (s: string, c: string) => { sessionC = s; csrfC = c; }],
    ] as const) {
      const created = await createUser(username, 'TestPass1234!!!', 'admin', undefined, true, tenant);
      db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, created.id);
      const session = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(created.id) as any);
      setter(session.session, session.csrf);
    }
  });

  it('sin login: GET /admin/jobs redirige a /admin/login', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/jobs'));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/login');
  });

  it('tenant A lista solo sus trabajos y ve el item en el nav', async () => {
    enqueueJob(db, { tenantId: TENANT_A, type: 'e2e.jobs.a-lista' });
    enqueueJob(db, { tenantId: TENANT_B, type: 'e2e.jobs.b-lista' });
    const res = await tenantARequest('GET', '/admin/jobs');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('e2e.jobs.a-lista');
    expect(html).not.toContain('e2e.jobs.b-lista');
    expect(html).toContain('href="/admin/jobs"');
  });

  it('filtro ?status=done solo muestra trabajos listos', async () => {
    const doneId = enqueueJob(db, { tenantId: TENANT_A, type: 'e2e.jobs.a-done' });
    setJobStatus(doneId, 'done', ', finished_at = 1000');
    enqueueJob(db, { tenantId: TENANT_A, type: 'e2e.jobs.a-pend' });
    const res = await tenantARequest('GET', '/admin/jobs?status=done');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('e2e.jobs.a-done');
    expect(html).not.toContain('e2e.jobs.a-pend');
    expect(html).not.toContain('e2e.jobs.a-lista');
  });

  it('owner ve todos los tenants, con columna Tenant', async () => {
    const res = await ownerRequest('GET', '/admin/jobs');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('e2e.jobs.a-lista');
    expect(html).toContain('e2e.jobs.b-lista');
    expect(html).toContain('<th>Tenant</th>');
    expect(html).toContain(TENANT_A);
    expect(html).toContain(TENANT_B);
  });

  it('detalle de trabajo ajeno = 404 (fail-closed)', async () => {
    const jobB = enqueueJob(db, { tenantId: TENANT_B, type: 'e2e.jobs.b-detalle' });
    const res = await tenantARequest('GET', `/admin/jobs/${jobB}`);
    expect(res.status).toBe(404);
  });

  it('detalle propio: muestra estado "Falló", el error y el botón Reintentar', async () => {
    const id = enqueueJob(db, { tenantId: TENANT_A, type: 'e2e.jobs.a-failed' });
    setJobStatus(id, 'failed', ", attempts = 2, last_error = 'boom de prueba'");
    const res = await tenantARequest('GET', `/admin/jobs/${id}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('e2e.jobs.a-failed');
    expect(html).toContain('Falló');
    expect(html).toContain('boom de prueba');
    expect(html).toContain('Reintentar');
  });

  it('badges con texto en el HTML: Detenido (dead) y Listo (done)', async () => {
    const deadId = enqueueJob(db, { tenantId: TENANT_B, type: 'e2e.jobs.b-dead' });
    setJobStatus(deadId, 'dead', ", attempts = 3, last_error = 'agotado'");
    const doneId = enqueueJob(db, { tenantId: TENANT_B, type: 'e2e.jobs.b-hecho' });
    setJobStatus(doneId, 'done', ', finished_at = 2000');
    // Detalle del dead: badge texto+icono+color, nunca solo color.
    const resDead = await tenantBRequest('GET', `/admin/jobs/${deadId}`);
    expect(resDead.status).toBe(200);
    expect(await resDead.text()).toContain('Detenido');
    // Detalle del done.
    const resDone = await tenantBRequest('GET', `/admin/jobs/${doneId}`);
    expect(resDone.status).toBe(200);
    expect(await resDone.text()).toContain('Listo');
    // Listado: clases de badge presentes en filas (los filtros son botones, no badges).
    const resList = await tenantBRequest('GET', '/admin/jobs');
    const html = await resList.text();
    expect(html).toContain('badge rejected');
    expect(html).toContain('badge approved');
    expect(html).toContain('badge pending');
  });

  it('empty state para tenant sin trabajos', async () => {
    const res = await tenantCRequest('GET', '/admin/jobs');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Todavía no hay trabajos en la cola');
    expect(html).toContain('Se crean al generar contenido con IA');
  });

  it('retry de failed: reencola a pending y redirige al detalle', async () => {
    const id = enqueueJob(db, { tenantId: TENANT_A, type: 'e2e.jobs.a-retry-ok' });
    setJobStatus(id, 'failed', ", attempts = 2, last_error = 'transitorio'");
    const res = await tenantARequest('POST', `/admin/jobs/${id}/retry`);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain(`/admin/jobs/${id}`);
    const job = getJob(db, id)!;
    expect(job.status).toBe('pending');
    expect(job.attempts).toBe(0);
    expect(job.last_error).toBeNull();
  });

  it('retry de done: 409 con microcopy humano', async () => {
    const id = enqueueJob(db, { tenantId: TENANT_A, type: 'e2e.jobs.a-retry-done' });
    setJobStatus(id, 'done', ', finished_at = 3000');
    const res = await tenantARequest('POST', `/admin/jobs/${id}/retry`);
    expect(res.status).toBe(409);
    const html = await res.text();
    expect(html).toContain('no se puede reintentar');
    // El estado no cambió.
    expect(getJob(db, id)!.status).toBe('done');
  });

  it('retry de trabajo ajeno = 404 (fail-closed)', async () => {
    const jobB = enqueueJob(db, { tenantId: TENANT_B, type: 'e2e.jobs.b-retry' });
    setJobStatus(jobB, 'failed', ", last_error = 'x'");
    const res = await tenantARequest('POST', `/admin/jobs/${jobB}/retry`);
    expect(res.status).toBe(404);
    expect(getJob(db, jobB)!.status).toBe('failed');
  });
});
