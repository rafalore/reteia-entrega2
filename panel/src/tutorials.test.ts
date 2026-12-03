/**
 * tutorials.test.ts - Integration tests for the video tutorial system.
 *
 * These tests use the real SQLite database and the actual Hono router. They do
 * not mock './db'; rows are inserted and cleaned up inside the test helpers.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';
import { Hono } from 'hono';
import { db } from './db';
import {
  createTutorial,
  getTutorial,
  listTutorials,
  updateTutorial,
  deleteTutorial,
  trackProgress,
  markCompleted,
  getUserProgress,
  getUserProgressMap,
  formatDuration,
  type TutorialInput,
} from './tutorials';
import { createTutorialRoutes } from './tutorials-routes';
import { createUser, generateTOTPSecret } from './auth';
import { tutorialsWizard } from './wizards/tutorials';

function cleanTestTutorials() {
  // Remove test rows by title prefix to avoid touching real data.
  const rows = db.prepare("SELECT id FROM video_tutorials WHERE title LIKE 'test-%'").all() as { id: number }[];
  for (const row of rows) {
    db.prepare('DELETE FROM tutorial_progress WHERE tutorial_id = ?').run(row.id);
    db.prepare('DELETE FROM video_tutorials WHERE id = ?').run(row.id);
  }
}

function cleanTestUsers() {
  db.prepare("DELETE FROM users WHERE username LIKE 'tutorials-%'").run();
}

function makeInput(overrides: Partial<TutorialInput> = {}): TutorialInput {
  return {
    title: 'test-tutorial',
    description: 'test description',
    duration_seconds: 125,
    video_url: 'https://example.com/video.mp4',
    thumbnail_url: 'https://example.com/thumb.webp',
    category: 'general',
    sort_order: 0,
    is_active: true,
    ...overrides,
  };
}

async function makeUser(role: 'admin' | 'editor' | 'advocate' = 'admin') {
  const username = `tutorials-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const user = await createUser(username, 'TestPass123!', role);
  const secret = generateTOTPSecret(username);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, user.id);
  return user;
}

describe('Tutorials — DB helpers', () => {
  beforeAll(() => {
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    if (!process.env.SESSION_SECRET) {
      process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
    }
    process.env.NODE_ENV = 'test';
  });

  beforeEach(() => {
    cleanTestTutorials();
    cleanTestUsers();
  });

  afterEach(() => {
    cleanTestTutorials();
    cleanTestUsers();
  });

  it('crea y recupera un tutorial', () => {
    const created = createTutorial(makeInput({ title: 'test-create' }));
    expect(created.id).toBeGreaterThan(0);
    expect(created.title).toBe('test-create');

    const fetched = getTutorial(created.id);
    expect(fetched).toBeTruthy();
    expect(fetched!.is_active).toBe(1);
    expect(formatDuration(fetched!.duration_seconds)).toBe('2:05');
  });

  it('lista tutoriales con filtros', () => {
    createTutorial(makeInput({ title: 'test-alpha', category: 'contenido' }));
    createTutorial(makeInput({ title: 'test-beta', category: 'analytics', is_active: false }));
    createTutorial(makeInput({ title: 'test-gamma', category: 'contenido' }));

    const all = listTutorials();
    expect(all.total).toBeGreaterThanOrEqual(3);

    const active = listTutorials({ activeOnly: true });
    expect(active.tutorials.every((t) => t.is_active === 1)).toBe(true);

    const contenido = listTutorials({ category: 'contenido' });
    expect(contenido.tutorials.length).toBe(2);

    const search = listTutorials({ search: 'beta' });
    expect(search.tutorials.length).toBe(1);
    expect(search.tutorials[0].title).toBe('test-beta');
  });

  it('actualiza un tutorial', () => {
    const created = createTutorial(makeInput({ title: 'test-update' }));
    const updated = updateTutorial(created.id, { title: 'test-updated', duration_seconds: 60, is_active: false });
    expect(updated).toBeTruthy();
    expect(updated!.title).toBe('test-updated');
    expect(updated!.duration_seconds).toBe(60);
    expect(updated!.is_active).toBe(0);
  });

  it('no actualiza un tutorial inexistente', () => {
    expect(updateTutorial(999999, { title: 'nope' })).toBeUndefined();
  });

  it('elimina un tutorial', () => {
    const created = createTutorial(makeInput({ title: 'test-delete' }));
    expect(deleteTutorial(created.id)).toBe(true);
    expect(getTutorial(created.id)).toBeUndefined();
  });

  it('registra progreso y lo completa', async () => {
    const user = await makeUser('editor');
    const tutorial = createTutorial(makeInput({ title: 'test-progress' }));

    trackProgress(user.id, tutorial.id, 35);
    let progress = getUserProgress(user.id);
    expect(progress.length).toBe(1);
    expect(progress[0].progressPct).toBe(35);

    trackProgress(user.id, tutorial.id, 20);
    progress = getUserProgress(user.id);
    expect(progress[0].progressPct).toBe(35);

    markCompleted(user.id, tutorial.id);
    progress = getUserProgress(user.id);
    expect(progress[0].progressPct).toBe(100);
    expect(progress[0].completedAt).toBeTruthy();

    const map = getUserProgressMap(user.id);
    expect(map.get(tutorial.id)).toBe(100);
  });
});

describe('Tutorials — HTTP routes', () => {
  let app: Hono;
  let adminUser: { id: number; username: string; role: string };

  function requireAuth(handler: (c: any, user: any) => Promise<Response> | Response) {
    return async (c: any) => handler(c, adminUser);
  }

  function renderHtml(_c: any, html: string, status?: number) {
    return new Response(html, { status: status ?? 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    if (!process.env.SESSION_SECRET) {
      process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
    }
    cleanTestUsers();
    const user = await makeUser('admin');
    adminUser = { id: user.id, username: user.username, role: user.role };

    app = new Hono();
    app.route('/', createTutorialRoutes(requireAuth as any, renderHtml));
  });

  beforeEach(() => {
    cleanTestTutorials();
  });

  afterEach(() => {
    cleanTestTutorials();
  });

  it('GET /admin/api/tutorials devuelve tutoriales activos', async () => {
    createTutorial(makeInput({ title: 'test-api-active' }));
    createTutorial(makeInput({ title: 'test-api-inactive', is_active: false }));

    const res = await app.request('/admin/api/tutorials');
    expect(res.status).toBe(200);
    const data = (await res.json()) as { tutorials: any[]; total: number };
    expect(data.tutorials.some((t) => t.title === 'test-api-active')).toBe(true);
    expect(data.tutorials.some((t) => t.title === 'test-api-inactive')).toBe(false);
  });

  it('GET /admin/api/tutorials/:id devuelve un tutorial', async () => {
    const tutorial = createTutorial(makeInput({ title: 'test-api-get' }));
    const res = await app.request(`/admin/api/tutorials/${tutorial.id}`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { tutorial: any };
    expect(data.tutorial.title).toBe('test-api-get');
  });

  it('POST /admin/api/tutorials/:id/progreso registra avance', async () => {
    const tutorial = createTutorial(makeInput({ title: 'test-api-progress' }));
    const res = await app.request(`/admin/api/tutorials/${tutorial.id}/progress`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ progress_pct: 50 }),
    });
    expect(res.status).toBe(200);
    const progress = getUserProgress(adminUser.id);
    expect(progress[0].progressPct).toBe(50);
  });

  it('POST /admin/api/tutorials crea un tutorial', async () => {
    const res = await app.request('/admin/api/tutorials', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(makeInput({ title: 'test-api-create' })),
    });
    expect(res.status).toBe(201);
    const data = (await res.json()) as { tutorial: any };
    expect(data.tutorial.title).toBe('test-api-create');
  });

  it('PUT /admin/api/tutorials/:id actualiza un tutorial', async () => {
    const tutorial = createTutorial(makeInput({ title: 'test-api-put' }));
    const res = await app.request(`/admin/api/tutorials/${tutorial.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'test-api-put-updated' }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { tutorial: any };
    expect(data.tutorial.title).toBe('test-api-put-updated');
  });

  it('DELETE /admin/api/tutorials/:id elimina un tutorial', async () => {
    const tutorial = createTutorial(makeInput({ title: 'test-api-delete' }));
    const res = await app.request(`/admin/api/tutorials/${tutorial.id}`, { method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(getTutorial(tutorial.id)).toBeUndefined();
  });

  it('GET /admin/tutorials renderiza la biblioteca', async () => {
    createTutorial(makeInput({ title: 'test-html-library' }));
    const res = await app.request('/admin/tutorials');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Biblioteca de tutoriales');
    expect(html).toContain('test-html-library');
  });

  it('GET /admin/tutorials/:id renderiza el reproductor', async () => {
    const tutorial = createTutorial(makeInput({ title: 'test-html-player' }));
    const res = await app.request(`/admin/tutorials/${tutorial.id}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('test-html-player');
    expect(html).toContain('tutorial-video');
    expect(html).toContain('Progreso');
  });

  it('GET /admin/tutorials/new renderiza el formulario admin', async () => {
    const res = await app.request('/admin/tutorials/new');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Nuevo tutorial');
  });

  it('las páginas de tutoriales usan layout standalone sin sidebar', async () => {
    createTutorial(makeInput({ title: 'test-html-standalone' }));
    for (const path of ['/admin/tutorials', '/admin/tutorials/new']) {
      const res = await app.request(path);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('help-standalone');
      expect(html).not.toContain('class="sidebar"');
      expect(html).not.toContain('topbar-help-btn');
    }
    const tutorial = createTutorial(makeInput({ title: 'test-html-standalone-player' }));
    const res = await app.request(`/admin/tutorials/${tutorial.id}`);
    const html = await res.text();
    expect(html).toContain('help-standalone');
    expect(html).not.toContain('class="sidebar"');
  });
});

describe('Tutorials — onboarding wizard', () => {
  beforeEach(() => {
    cleanTestTutorials();
    cleanTestUsers();
  });

  afterEach(() => {
    cleanTestTutorials();
    cleanTestUsers();
  });

  it('renderiza recomendaciones según el rol', async () => {
    createTutorial(makeInput({ title: 'test-wizard-content', category: 'contenido' }));
    createTutorial(makeInput({ title: 'test-wizard-config', category: 'configuracion' }));

    const step = tutorialsWizard.steps[0];
    const html = step.render!({
      wizardId: 'tutorials',
      stepIndex: 0,
      totalSteps: 1,
      data: { _role: 'editor' },
      panelUrl: 'http://localhost',
    });
    expect(html).toContain('test-wizard-content');
    expect(html).toContain('test-wizard-config');
    expect(html).toContain('Otros tutoriales');
    expect(html).toContain('editor');
  });
});
