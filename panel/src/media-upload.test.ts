/**
 * media-upload.test.ts - Integration tests for manual media upload and asset attachment.
 *
 * Exercises /admin/media/upload and draft creation/attachment endpoints, verifying
 * MIME validation, size limits, and asset relation creation.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, mock } from 'bun:test';
import { db } from './db';
import { createUser, createSession, generateTOTPSecret } from './auth';
import { config } from './config';
import * as imageModule from './image';

// Handler-logic test: the HITL gate in front of this route is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });

/**
 * cleanupTestData - Removes rows created during media upload tests.
 *
 * Wipes asset_relations, publications, drafts, media_assets, and the test admin
 * user so each test starts from a clean database state.
 */
const cleanupTestData = () => {
  db.prepare('DELETE FROM asset_relations').run();
  db.prepare('DELETE FROM publications').run();
  db.prepare('DELETE FROM drafts').run();
  db.prepare('DELETE FROM media_assets').run();
  db.prepare("DELETE FROM users WHERE username = 'admin-media'").run();
};

let app: any;
let adminUser: Awaited<ReturnType<typeof createUser>>;
let sessionToken: string;
let csrfToken: string;

// Preserve the real Bun.write implementation so it can be restored after tests.
const originalBunWrite = Bun.write;

beforeAll(async () => {
  // Bind to an ephemeral port, enable test mode, and limit upload size.
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.MEDIA_UPLOAD_MAX_SIZE_MB = '1';
  // Ensure secrets are long enough for encryption and session signing.
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }

  // Stub image processing so tests do not require real image codecs.
  mock.module('./image', () => ({
    ...imageModule,
    processUploadedImage: mock(() => ({ success: true, url: '/generated/manual-test.webp', filename: 'manual-test.webp' })),
  }));

  // @ts-ignore — replace global writes to avoid touching the real filesystem.
  Bun.write = mock(() => Promise.resolve(undefined));

  app = (await import('./index')).app;
});

beforeEach(async () => {
  cleanupTestData();
  // Create an admin user and a valid TOTP secret so session creation succeeds.
  adminUser = await createUser('admin-media', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('admin-media');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterAll(() => {
  cleanupTestData();
  Bun.write = originalBunWrite;
});

/**
 * authRequest - Builds an authenticated HTTP request against the test app.
 *
 * Attaches the session and CSRF cookies required by the admin routes.
 *
 * @param method - HTTP method.
 * @param path - URL path (prepended with http://localhost).
 * @param body - Optional request body.
 * @returns The Response returned by app.fetch.
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
    },
    body,
  }));
}

/**
 * Media upload manual - Tests the manual media upload endpoint.
 *
 * Verifies image and video uploads, MIME type rejection, and file size limits.
 */
describe('Media upload manual', () => {
  it('sube una imagen y registra el asset', async () => {
    const form = new FormData();
    form.append('file', new File([Buffer.from('fake-image')], 'photo.jpg', { type: 'image/jpeg' }));
    const res = await authRequest('POST', '/admin/media/upload', form);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.asset.type).toBe('image');
    expect(json.asset.filename).toBe('manual-test.webp');
    expect(json.asset.mime_type).toBe('image/jpeg');
    expect(json.asset.created_by).toBe(adminUser.id);
  });

  it('sube un video y registra el asset', async () => {
    const form = new FormData();
    form.append('file', new File([Buffer.from('fake-video')], 'clip.mp4', { type: 'video/mp4' }));
    const res = await authRequest('POST', '/admin/media/upload', form);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.asset.type).toBe('video');
    expect(json.asset.filename).toMatch(/\.mp4$/);
    expect(json.asset.mime_type).toBe('video/mp4');
  });

  it('rechaza MIME no permitido', async () => {
    const form = new FormData();
    form.append('file', new File([Buffer.from('x')], 'doc.pdf', { type: 'application/pdf' }));
    const res = await authRequest('POST', '/admin/media/upload', form);
    expect(res.status).toBe(415);
    const json = await res.json();
    expect(json.success).toBe(false);
  });

  it('rechaza archivos demasiado grandes', async () => {
    // Temporarily shrink the size limit to trigger the 413 path without a huge file.
    config.mediaUpload.maxSizeBytes = 10;
    const form = new FormData();
    form.append('file', new File([Buffer.alloc(100)], 'big.jpg', { type: 'image/jpeg' }));
    const res = await authRequest('POST', '/admin/media/upload', form);
    expect(res.status).toBe(413);
    const json = await res.json();
    expect(json.success).toBe(false);
    config.mediaUpload.maxSizeBytes = parseInt(process.env.MEDIA_UPLOAD_MAX_SIZE_MB || '1', 10) * 1024 * 1024;
  });
});

/**
 * Borradores manuales - Tests manual draft creation with and without media.
 *
 * Verifies that drafts can be created plain or linked to a hero media asset.
 */
describe('Borradores manuales', () => {
  it('crea un borrador sin media', async () => {
    const form = new URLSearchParams();
    form.append('title', 'Título de prueba');
    form.append('content', 'Contenido de prueba');
    form.append('content_type', 'post');
    const res = await authRequest('POST', '/admin/drafts/new', form);
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toMatch(/^\/admin\/review\//);
    const match = location.match(/\/admin\/review\/(\d+)/);
    expect(match).toBeTruthy();
    const draftId = parseInt(match![1]);
    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as any;
    expect(draft.title).toBe('Título de prueba');
    expect(draft.content).toBe('Contenido de prueba');
    expect(draft.hero_image).toBeNull();
  });

  it('crea un borrador con un asset como hero image y crea relación', async () => {
    const assetRes = await authRequest('POST', '/admin/media/upload', (() => {
      const f = new FormData();
      f.append('file', new File([Buffer.from('x')], 'hero.jpg', { type: 'image/jpeg' }));
      return f;
    })());
    const { asset } = await assetRes.json();

    const form = new URLSearchParams();
    form.append('title', 'Post con hero');
    form.append('content', 'Contenido');
    form.append('content_type', 'post');
    form.append('hero_asset_id', String(asset.id));
    const res = await authRequest('POST', '/admin/drafts/new', form);
    expect(res.status).toBe(302);
    const match = (res.headers.get('location') || '').match(/\/admin\/review\/(\d+)/);
    expect(match).toBeTruthy();
    const draftId = parseInt(match![1]);
    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as any;
    expect(draft.hero_image).toBe(`/static/generated/${asset.filename}`);
    expect(draft.hero_alt).toBe(asset.name);

    const relation = db.prepare(`
      SELECT * FROM asset_relations WHERE source_type = 'draft' AND source_id = ? AND target_type = 'media_asset' AND target_id = ?
    `).get(draftId, asset.id) as any;
    expect(relation).toBeTruthy();
  });
});

/**
 * Adjuntar asset a borrador existente - Tests asset attachment to an existing draft.
 *
 * Verifies that attaching a media asset updates the draft hero image and creates
 * the corresponding asset relation.
 */
describe('Adjuntar asset a borrador existente', () => {
  it('actualiza hero_image y crea relación', async () => {
    const assetRes = await authRequest('POST', '/admin/media/upload', (() => {
      const f = new FormData();
      f.append('file', new File([Buffer.from('x')], 'attach.jpg', { type: 'image/jpeg' }));
      return f;
    })());
    const { asset } = await assetRes.json();

    const draftInsert = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)
    `).run('Borrador base', 'Contenido base', 'post', 'pending');
    const draftId = Number(draftInsert.lastInsertRowid);

    const form = new URLSearchParams();
    form.append('asset_id', String(asset.id));
    const res = await authRequest('POST', `/admin/review/${draftId}/attach-asset`, form);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain(`/admin/review/${draftId}`);

    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as any;
    expect(draft.hero_image).toBe(`/static/generated/${asset.filename}`);

    const relation = db.prepare(`
      SELECT * FROM asset_relations WHERE source_type = 'draft' AND source_id = ? AND target_type = 'media_asset' AND target_id = ?
    `).get(draftId, asset.id) as any;
    expect(relation).toBeTruthy();
  });
});
