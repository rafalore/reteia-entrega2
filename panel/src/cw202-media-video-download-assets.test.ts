/**
 * cw202-media-video-download-assets.test.ts - CW-202 (agente MEDIA): tests E2E
 * para los botones "Descargar MP4" y "Guardar en assets" del flujo de
 * post-producción de video.
 *
 * Antes del fix no existía ningún endpoint para bajar el video renderizado ni
 * para archivarlo en la biblioteca de assets; la página del proyecto tampoco
 * ofrecía los botones. Estos tests ejercitan las rutas nuevas con sesión y
 * CSRF reales y verifican el estado en DB y en disco.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { mkdirSync, existsSync, rmSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { db, createVideoJob, createVideoProject, getVideoProject } from './db';
import { createUser, createSession, generateTOTPSecret } from './auth';
import { config } from './config';

const RUN = Date.now();
const TEST_FILE_BASENAME = `cw202-test-${RUN}.mp4`;
const TEST_FILE_CONTENT = Buffer.from(`cw202-video-final-${RUN}`);
const TEST_FILE_RELATIVE = `generated/videos/final/${TEST_FILE_BASENAME}`;
const TEST_FILE_PATH = resolve(config.siteRoot, 'public', TEST_FILE_RELATIVE);
const OUTPUT_PATH = `/${TEST_FILE_RELATIVE}`;

let app: any;
let adminUser: Awaited<ReturnType<typeof createUser>>;
let otherUser: Awaited<ReturnType<typeof createUser>>;
let sessionToken = '';
let csrfToken = '';
let otherSession = '';
let otherCsrf = '';
let jobId = 0;
let projectId = 0;

/**
 * cleanupTestData - Removes rows and files created during these tests.
 */
const cleanupTestData = () => {
  db.prepare('DELETE FROM video_projects WHERE name LIKE ?').run(`cw202-proyecto-%`);
  db.prepare('DELETE FROM video_jobs WHERE params LIKE ?').run('%cw202-test%');
  // Assets creados por el endpoint save-asset (descripción fija).
  const assets = db.prepare("SELECT filename FROM media_assets WHERE description LIKE 'Video final del proyecto de post-producción #%'").all() as { filename: string }[];
  for (const asset of assets) {
    const assetPath = resolve(process.cwd(), 'public', 'generated', asset.filename);
    try { if (existsSync(assetPath)) rmSync(assetPath); } catch {}
    db.prepare('DELETE FROM media_assets WHERE filename = ?').run(asset.filename);
  }
  db.prepare("DELETE FROM users WHERE username IN ('cw202-admin', 'cw202-other')").run();
};

beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('./index')).app;

  // Archivo "renderizado" real en disco (misma convención que
  // applyVideoPostProduction: public/generated/videos/final bajo siteRoot).
  mkdirSync(resolve(TEST_FILE_PATH, '..'), { recursive: true });
  await Bun.write(TEST_FILE_PATH, TEST_FILE_CONTENT);
});

beforeEach(async () => {
  cleanupTestData();
  adminUser = await createUser('cw202-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('cw202-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;

  otherUser = await createUser('cw202-other', 'TestPass123!', 'admin');
  const otherSecret = generateTOTPSecret('cw202-other');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(otherSecret.base32, otherUser.id);
  const other = await createSession(otherUser);
  otherSession = other.session;
  otherCsrf = other.csrf;

  const job = createVideoJob(adminUser.id, { prompt: 'cw202-test', initial_image: null }, undefined, true);
  jobId = job.id;
  db.prepare("UPDATE video_jobs SET status = 'completed', result_url = ? WHERE id = ?").run(`/generated/videos/${TEST_FILE_BASENAME}`, jobId);
  const project = createVideoProject({
    name: `cw202-proyecto-${RUN}`,
    videoJobId: jobId,
    outputPath: OUTPUT_PATH,
    status: 'completed',
  });
  projectId = project.id;
});

afterAll(() => {
  cleanupTestData();
  try { if (existsSync(TEST_FILE_PATH)) rmSync(TEST_FILE_PATH); } catch {}
});

/**
 * authRequest - Builds an authenticated HTTP request against the test app.
 *
 * @param method - HTTP method.
 * @param path - URL path.
 * @param body - Optional request body.
 * @param session - Session cookie value.
 * @param csrf - CSRF token (header); pass '' to omit it (CSRF negative tests).
 * @returns The Response returned by app.fetch.
 */
function authRequest(method: string, path: string, body: BodyInit | null | undefined, session: string, csrf: string) {
  const headers: Record<string, string> = { Cookie: `session=${session}; csrf_token=${csrf}` };
  if (csrf) headers['x-csrf-token'] = csrf;
  return app.fetch(new Request(`http://localhost${path}`, { method, headers, body }));
}

/**
 * Descargar MP4 - GET /admin/video-projects/:id/download.
 */
describe('CW-202: descarga del video final', () => {
  it('la página del proyecto muestra los botones Descargar MP4 y Guardar en assets', async () => {
    const res = await authRequest('GET', `/admin/video-projects/${projectId}`, null, sessionToken, csrfToken);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Descargar MP4');
    expect(html).toContain(`/admin/video-projects/${projectId}/download`);
    expect(html).toContain(`/admin/video-projects/${projectId}/save-asset`);
  });

  it('descarga el MP4 renderizado como attachment', async () => {
    const res = await authRequest('GET', `/admin/video-projects/${projectId}/download`, null, sessionToken, csrfToken);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('video/mp4');
    const disposition = res.headers.get('content-disposition') || '';
    expect(disposition).toContain('attachment');
    expect(disposition).toContain(TEST_FILE_BASENAME);
    const body = Buffer.from(await res.arrayBuffer());
    expect(Buffer.compare(body, TEST_FILE_CONTENT)).toBe(0);
  });

  it('exige sesión para descargar', async () => {
    const res = await app.fetch(new Request(`http://localhost/admin/video-projects/${projectId}/download`));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/login');
  });

  it('un usuario ajeno al job no puede descargar (404)', async () => {
    const res = await authRequest('GET', `/admin/video-projects/${projectId}/download`, null, otherSession, otherCsrf);
    expect(res.status).toBe(404);
  });

  it('proyecto sin renderizar redirige con mensaje de error', async () => {
    const draftProject = createVideoProject({ name: `cw202-proyecto-${RUN}-sin-render`, videoJobId: jobId, status: 'draft' });
    const res = await authRequest('GET', `/admin/video-projects/${draftProject.id}/download`, null, sessionToken, csrfToken);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
  });

  it('bloquea output_path con path traversal (404)', async () => {
    const evil = createVideoProject({
      name: `cw202-proyecto-${RUN}-traversal`,
      videoJobId: jobId,
      outputPath: '/generated/videos/../../secrets.txt',
      status: 'completed',
    });
    const res = await authRequest('GET', `/admin/video-projects/${evil.id}/download`, null, sessionToken, csrfToken);
    expect(res.status).toBe(404);
  });
});

/**
 * Guardar en assets - POST /admin/video-projects/:id/save-asset.
 */
describe('CW-202: guardar el video final en la biblioteca de assets', () => {
  it('copia el MP4 a public/generated y registra el asset tipo video', async () => {
    const res = await authRequest('POST', `/admin/video-projects/${projectId}/save-asset`, new URLSearchParams(), sessionToken, csrfToken);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain(`/admin/video-projects/${projectId}`);

    const asset = db.prepare('SELECT * FROM media_assets WHERE original_name = ? ORDER BY id DESC').get(TEST_FILE_BASENAME) as any;
    expect(asset).toBeTruthy();
    expect(asset.type).toBe('video');
    expect(asset.folder).toBe('videos');
    expect(asset.mime_type).toBe('video/mp4');
    expect(asset.size_bytes).toBe(TEST_FILE_CONTENT.length);
    expect(asset.created_by).toBe(adminUser.id);
    expect(asset.name).toBe(`cw202-proyecto-${RUN}`);

    // El archivo quedó copiado en el directorio que sirve la biblioteca.
    const copiedPath = resolve(process.cwd(), 'public', 'generated', asset.filename);
    expect(existsSync(copiedPath)).toBe(true);
    expect(Buffer.compare(readFileSync(copiedPath), TEST_FILE_CONTENT)).toBe(0);

    // Y la URL canónica de la biblioteca resuelve el video.
    const staticRes = await app.fetch(new Request(`http://localhost/static/generated/${asset.filename}`));
    expect(staticRes.status).toBe(200);
    expect(staticRes.headers.get('content-type')).toBe('video/mp4');
  });

  it('rechaza el POST sin token CSRF (403)', async () => {
    const res = await authRequest('POST', `/admin/video-projects/${projectId}/save-asset`, new URLSearchParams(), sessionToken, '');
    expect(res.status).toBe(403);
  });

  it('un usuario ajeno al job no puede guardar el asset (404)', async () => {
    const res = await authRequest('POST', `/admin/video-projects/${projectId}/save-asset`, new URLSearchParams(), otherSession, otherCsrf);
    expect(res.status).toBe(404);
  });

  it('proyecto sin renderizar no crea asset', async () => {
    const draftProject = createVideoProject({ name: `cw202-proyecto-${RUN}-sin-render2`, videoJobId: jobId, status: 'draft' });
    const res = await authRequest('POST', `/admin/video-projects/${draftProject.id}/save-asset`, new URLSearchParams(), sessionToken, csrfToken);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
    const asset = db.prepare('SELECT * FROM media_assets WHERE name = ?').get(`cw202-proyecto-${RUN}-sin-render2`) as any;
    expect(asset).toBeFalsy();
    expect(getVideoProject(draftProject.id)?.status).toBe('draft');
  });
});
