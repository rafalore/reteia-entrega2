/**
 * case-studies.test.ts - Unit tests for the case-study repository module.
 *
 * This file exercises the CRUD operations and result-parsing logic for case
 * studies in the Reteia admin panel. It seeds and cleans test rows in the
 * application database, and validates filters used by the public landing page.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';
import { db } from './db';
import {
  createCaseStudy,
  getCaseStudyById,
  listCaseStudies,
  listFeaturedCaseStudies,
  updateCaseStudy,
  deleteCaseStudy,
  parseCaseStudyResults,
  type CaseStudyInput,
} from './case-studies';
import { createUser, createSession, generateTOTPSecret } from './auth';
import { getRoleByName, getPermissionByName } from './rbac';

/**
 * cleanCaseStudies - Remove test case-study rows from the database.
 *
 * Deletes every row whose title or client_name starts with "test-", keeping
 * the database free of leftover fixture data between test runs.
 */
function cleanCaseStudies() {
  // Hard-delete only rows created by this test suite to avoid wiping real data.
  db.exec("DELETE FROM case_studies WHERE title LIKE 'test-%' OR client_name LIKE 'test-%'");
}

/**
 * makeInput - Build a default CaseStudyInput for tests.
 * @param overrides - Optional fields to merge into the default fixture.
 * @returns A complete CaseStudyInput object.
 */
function makeInput(overrides: Partial<CaseStudyInput> = {}): CaseStudyInput {
  return {
    title: 'test-case-title',
    client_name: 'test-client',
    industry: 'Tecnología',
    challenge: 'test-challenge',
    solution: 'test-solution',
    results: ['+100% eficiencia', '-50% costos'],
    quote: 'test-quote',
    author: 'test-author',
    role: 'CEO',
    logo_url: '/static/logos/test.webp',
    featured: false,
    country: 'both',
    ...overrides, // caller-supplied values override the fixture defaults
  };
}

/**
 * Case Studies - End-to-end tests for the case-study repository.
 *
 * Covers create/read/update/delete paths, filtered listing for the admin
 * panel, featured selection for the landing page, country targeting, and
 * graceful handling of malformed result JSON.
 */
describe('Case Studies', () => {
  /**
   * beforeAll - Ensure required secrets are present for the test process.
   *
   * Some panel modules validate PANEL_ENCRYPTION_KEY and SESSION_SECRET at
   * import time; supply deterministic fallback values when the environment
   * does not already provide sufficiently strong ones.
   */
  beforeAll(() => {
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      // Use a deterministic 32-character fallback only in test environments.
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    if (!process.env.SESSION_SECRET) {
      // Fallback session secret for isolated test runs.
      process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
    }
  });

  /**
   * beforeEach - Reset case-study state before every test.
   */
  beforeEach(() => {
    cleanCaseStudies();
  });

  it('crea y recupera un caso de éxito', () => {
    const created = createCaseStudy(makeInput({ title: 'test-create', client_name: 'test-create-client' }));
    expect(created.id).toBeGreaterThan(0);
    expect(created.title).toBe('test-create');
    expect(created.client_name).toBe('test-create-client');

    const fetched = getCaseStudyById(created.id);
    expect(fetched).toBeTruthy();
    expect(fetched!.title).toBe('test-create');
    expect(parseCaseStudyResults(fetched!)).toEqual(['+100% eficiencia', '-50% costos']);
  });

  it('lista casos de éxito con filtros', () => {
    createCaseStudy(makeInput({ title: 'test-alpha', client_name: 'client-alpha', industry: 'Agencia', featured: true, country: 'ar' }));
    createCaseStudy(makeInput({ title: 'test-beta', client_name: 'client-beta', industry: 'SaaS', featured: false, country: 'py' }));
    createCaseStudy(makeInput({ title: 'test-gamma', client_name: 'client-gamma', industry: 'E-commerce', featured: true, country: 'both' }));

    const all = listCaseStudies();
    expect(all.total).toBeGreaterThanOrEqual(3);
    expect(all.caseStudies.length).toBeGreaterThanOrEqual(3);

    const featured = listCaseStudies({ featured: true });
    expect(featured.caseStudies.length).toBe(2);
    expect(featured.caseStudies.every((cs) => cs.featured === 1)).toBe(true);

    const ar = listCaseStudies({ country: 'ar' });
    expect(ar.caseStudies.length).toBeGreaterThanOrEqual(2);

    const search = listCaseStudies({ search: 'beta' });
    expect(search.caseStudies.length).toBe(1);
    expect(search.caseStudies[0].title).toBe('test-beta');
  });

  it('devuelve casos destacados para la landing', () => {
    createCaseStudy(makeInput({ title: 'test-featured-1', client_name: 'client-1', featured: true, country: 'ar' }));
    createCaseStudy(makeInput({ title: 'test-featured-2', client_name: 'client-2', featured: true, country: 'py' }));
    createCaseStudy(makeInput({ title: 'test-not-featured', client_name: 'client-3', featured: false }));

    const featured = listFeaturedCaseStudies('ar', 10);
    expect(featured.length).toBeGreaterThanOrEqual(1);
    expect(featured.every((cs) => cs.featured === 1)).toBe(true);
    expect(featured.some((cs) => cs.country === 'ar' || cs.country === 'both')).toBe(true);
  });

  it('actualiza un caso de éxito', () => {
    const created = createCaseStudy(makeInput({ title: 'test-update', client_name: 'client-update' }));
    const updated = updateCaseStudy(created.id, { title: 'test-updated-title', featured: true });
    expect(updated).toBeTruthy();
    expect(updated!.title).toBe('test-updated-title');
    expect(updated!.featured).toBe(1);

    const updatedWithResults = updateCaseStudy(created.id, { results: ['resultado uno', 'resultado dos'] });
    expect(parseCaseStudyResults(updatedWithResults!)).toEqual(['resultado uno', 'resultado dos']);
  });

  it('no actualiza un caso inexistente', () => {
    const result = updateCaseStudy(999999, { title: 'nope' });
    expect(result).toBeUndefined();
  });

  it('elimina un caso de éxito', () => {
    const created = createCaseStudy(makeInput({ title: 'test-delete', client_name: 'client-delete' }));
    expect(getCaseStudyById(created.id)).toBeTruthy();

    const deleted = deleteCaseStudy(created.id);
    expect(deleted).toBe(true);
    expect(getCaseStudyById(created.id)).toBeUndefined();
  });

  it('no elimina un caso inexistente', () => {
    const deleted = deleteCaseStudy(999999);
    expect(deleted).toBe(false);
  });

  it('parsea resultados inválidos como array vacío', () => {
    const created = createCaseStudy(makeInput({ results: [] }));
    // Simulate a corrupted results_json column directly in the database.
    db.prepare('UPDATE case_studies SET results_json = ? WHERE id = ?').run('not-json', created.id);
    const fetched = getCaseStudyById(created.id)!;
    expect(parseCaseStudyResults(fetched)).toEqual([]);
  });

  it('soporta país both para ambos mercados', () => {
    createCaseStudy(makeInput({ title: 'test-both', client_name: 'client-both', country: 'both', featured: true }));

    // 'both' should match queries for either country market.
    const ar = listCaseStudies({ country: 'ar', featured: true });
    const py = listCaseStudies({ country: 'py', featured: true });
    expect(ar.caseStudies.length).toBe(1);
    expect(py.caseStudies.length).toBe(1);
  });
});

/**
 * Integration tests for the public case-study API and the admin marketing routes.
 *
 * These tests exercise the full Hono stack: public landing endpoint, permission
 * middleware, CSRF protection, and form-based creation flow.
 */
describe('Case Studies — integration', () => {
  let app: any;

  /**
   * Ensures the case_studies RBAC permissions are linked to admin/editor roles.
   * Tests may run against a database that was not freshly migrated, so we
   * upsert the permissions and assignments idempotently.
   */
  function ensureCaseStudyPermissions() {
    const view = { name: 'case_studies.view', description: 'Ver casos de éxito de Reteia', resource: 'case_studies', action: 'view' };
    const manage = { name: 'case_studies.manage', description: 'Gestionar casos de éxito de Reteia', resource: 'case_studies', action: 'manage' };
    db.prepare(`
      INSERT INTO permissions (name, description, resource, action)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET
        description = excluded.description,
        resource = excluded.resource,
        action = excluded.action
    `).run(view.name, view.description, view.resource, view.action);
    db.prepare(`
      INSERT INTO permissions (name, description, resource, action)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET
        description = excluded.description,
        resource = excluded.resource,
        action = excluded.action
    `).run(manage.name, manage.description, manage.resource, manage.action);

    for (const roleName of ['admin', 'editor']) {
      const role = getRoleByName(roleName);
      if (!role) continue;
      const permNames = roleName === 'admin'
        ? [view.name, manage.name]
        : [view.name];
      for (const permName of permNames) {
        const perm = getPermissionByName(permName);
        if (perm) {
          db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(role.id, perm.id);
        }
      }
    }
  }

  /**
   * Remove transient test users created by this suite.
   */
  function cleanTestUsers() {
    db.prepare("DELETE FROM users WHERE username LIKE 'case-studies-%'").run();
  }

  /**
   * Build an authenticated request with session and CSRF cookies/headers.
   */
  function authRequest(
    method: string,
    path: string,
    session: { session: string; csrf: string },
    body?: BodyInit | null
  ) {
    return app.fetch(new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: `session=${session.session}; csrf_token=${session.csrf}`,
        'x-csrf-token': session.csrf,
        ...(body instanceof URLSearchParams ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body,
    }));
  }

  /**
   * beforeAll - Configure test environment and load the Hono app.
   */
  beforeAll(async () => {
    process.env.PORT = '0';
    process.env.NODE_ENV = 'test';
    if (!process.env.SESSION_SECRET) {
      process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
    }
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    ensureCaseStudyPermissions();
    app = (await import('./index')).app;
  });

  /**
   * beforeEach - Reset case-study and user fixtures before every integration test.
   */
  beforeEach(() => {
    cleanCaseStudies();
    cleanTestUsers();
  });

  it('GET /api/case-studies devuelve casos destacados filtrados por país', async () => {
    createCaseStudy(makeInput({ title: 'test-api-ar', client_name: 'client-ar', featured: true, country: 'ar' }));
    createCaseStudy(makeInput({ title: 'test-api-py', client_name: 'client-py', featured: true, country: 'py' }));
    createCaseStudy(makeInput({ title: 'test-api-not-featured', client_name: 'client-nf', featured: false, country: 'ar' }));

    const res = await app.fetch(new Request('http://localhost/api/case-studies?country=ar&limit=10'));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { caseStudies: any[] };
    expect(data.caseStudies).toBeArray();
    expect(data.caseStudies.length).toBeGreaterThanOrEqual(1);
    expect(data.caseStudies.some((cs) => cs.title === 'test-api-ar')).toBe(true);
    expect(data.caseStudies.some((cs) => cs.title === 'test-api-not-featured')).toBe(false);
    expect(data.caseStudies.some((cs) => cs.title === 'test-api-py')).toBe(false);
  });

  it('GET /admin/marketing/case-studies responde 200 con el listado', async () => {
    const user = await createUser('case-studies-admin-list', 'TestPass123!', 'admin');
    const secret = generateTOTPSecret('case-studies-admin-list');
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, user.id);
    const session = await createSession(user);

    createCaseStudy(makeInput({ title: 'test-admin-list', client_name: 'client-list' }));

    const res = await authRequest('GET', '/admin/marketing/case-studies', session);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('test-admin-list');
  });

  it('POST /admin/marketing/case-studies crea un caso y redirige a edición', async () => {
    const user = await createUser('case-studies-admin-create', 'TestPass123!', 'admin');
    const secret = generateTOTPSecret('case-studies-admin-create');
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, user.id);
    const session = await createSession(user);

    const form = new URLSearchParams();
    form.append('title', 'test-admin-create');
    form.append('client_name', 'client-create');
    form.append('industry', 'SaaS');
    form.append('challenge', 'Mantener presencia en redes sin aumentar el equipo.');
    form.append('solution', 'Automatización editorial con Reteia.');
    form.append('results', '+50% leads\n-20% costos operativos');
    form.append('quote', 'Reteia nos cambió la operación de contenido.');
    form.append('author', 'Juan Pérez');
    form.append('role', 'CMO');
    form.append('logo_url', '/static/logos/client-create.webp');
    form.append('featured', 'on');
    form.append('country', 'ar');

    const res = await authRequest('POST', '/admin/marketing/case-studies', session, form);
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('/admin/marketing/case-studies/');
    expect(location).toContain('/edit');

    const row = db.prepare('SELECT * FROM case_studies WHERE title = ?').get('test-admin-create') as any;
    expect(row).toBeTruthy();
    expect(row.client_name).toBe('client-create');
    expect(row.featured).toBe(1);
    expect(row.country).toBe('ar');
  });
});
