/*
 * upload-image-endpoint.test.ts - Regresión del contrato HTTP de los
 * endpoints JSON de subida de imágenes (POST /admin/upload-image y
 * POST /admin/upload-reference-image).
 *
 * Los errores de validación deben responder con el status HTTP real:
 *   - 413 cuando el archivo supera el tope de 5 MB de imágenes.
 *   - 400 para cualquier otro rechazo (extensión/MIME no permitido, archivo
 *     vacío o faltante).
 *
 * Antes ambos casos respondían 200 con { success: false }, lo que rompía los
 * casos E2E "Upload de imagen grande (>5MB)" y "Upload de archivo no-imagen"
 * (scripts/e2e-test.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';

import { createUser, createSession, deleteUser } from './auth';
import { db } from './db';
import { app } from './index';

const USERNAME = 'upload-endpoint-tester';
const PASSWORD = 'UploadTest123!';
const MB = 1024 * 1024;
// Cualquier secreto TOTP válido: createUser deja el secreto en estado
// pendiente y requireAuth redirige a /admin/setup-2fa hasta que se confirme.
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

describe('upload-image endpoints: HTTP status contract', () => {
  let session = '';
  let csrf = '';
  let userId = 0;

  const postImage = (path: string, file?: File) => {
    const form = new FormData();
    if (file) form.append('image', file);
    return app.fetch(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
      },
      body: form,
    }));
  };

  // PNG magic bytes + zero padding: passes type checks so only size fires.
  function bigPng(sizeBytes: number): File {
    const header = Buffer.from('89504e470d0a1a0a', 'hex');
    return new File([Buffer.concat([header, Buffer.alloc(sizeBytes - header.length)])], 'big.png', { type: 'image/png' });
  }

  beforeAll(async () => {
    const user = await createUser(USERNAME, PASSWORD, 'admin');
    userId = user.id;
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, userId);
    const confirmed = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
    const s = await createSession(confirmed);
    session = s.session;
    csrf = s.csrf;
  });

  afterAll(() => {
    try { deleteUser(userId); } catch {}
  });

  it('upload-image: imagen > 5MB responde 413', async () => {
    const res = await postImage('/admin/upload-image', bigPng(6 * MB));
    expect(res.status).toBe(413);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  it('upload-image: archivo no-imagen responde 400', async () => {
    const res = await postImage('/admin/upload-image', new File(['not an image'], 'bad.txt', { type: 'text/plain' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  it('upload-image: archivo faltante responde 400', async () => {
    const res = await postImage('/admin/upload-image');
    expect(res.status).toBe(400);
  });

  it('upload-reference-image: imagen > 5MB responde 413', async () => {
    const res = await postImage('/admin/upload-reference-image', bigPng(6 * MB));
    expect(res.status).toBe(413);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  it('upload-reference-image: archivo no-imagen responde 400', async () => {
    const res = await postImage('/admin/upload-reference-image', new File(['not an image'], 'bad.txt', { type: 'text/plain' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
  });
});
