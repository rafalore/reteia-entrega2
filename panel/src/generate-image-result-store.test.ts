/*
 * generate-image-result-store.test.ts - e2e FIX-502: POST /admin/generate-image
 * ya no pasa el resultado (base64) por la URL.
 *
 * Cubre:
 *   - POST /admin/generate-image: redirige a /admin/generate-image SIN el
 *     parametro ?result= (un payload grande de imagen + variantes excedia el
 *     buffer de header de nginx -> 'upstream sent too big header' -> 502) y
 *     guarda el payload en app_settings (generate_image_last_result_<userId>).
 *   - GET /admin/generate-image: lee el setting una sola vez (lo limpia) y
 *     renderiza el resultado.
 *   - Compatibilidad: ?result= base64 en el GET sigue parseandose.
 *   - Fallo de generacion: result.success=false registra image_generations con
 *     status='error' y error_message (antes no quedaba ninguna traza).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, mock } from 'bun:test';
import * as actualImageGeneration from './image-generation';
import { getAppSetting } from './db';

// Mutable mock: each test sets the result the fake provider "generates".
let mockedResult: any = { success: true, path: '/generated/test.webp' };

mock.module('./image-generation', () => ({
  ...actualImageGeneration,
  generateImage: async (_options: any) => mockedResult,
}));

const { app } = await import('./index');
const { db } = await import('./db');
const { createUser, createSession } = await import('./auth');

describe('e2e: POST /admin/generate-image guarda el resultado en DB (FIX-502)', () => {
  const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';
  const USERNAME = 'fix502-generate-image';
  let session = '';
  let csrf = '';
  let userId = 0;

  const postForm = (body: URLSearchParams) =>
    app.fetch(new Request('http://localhost/admin/generate-image', {
      method: 'POST',
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    }));

  const formBody = () => {
    const body = new URLSearchParams();
    body.set('prompt', 'Hero image de prueba FIX-502');
    body.set('size', 'auto');
    body.set('image_variant_linkedin', 'on');
    return body;
  };

  beforeAll(async () => {
    const user = await createUser(USERNAME, 'TestPass1234!!!', 'admin', undefined, true);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    userId = user.id;
    const s = await createSession(user);
    session = s.session;
    csrf = s.csrf;
  });

  beforeEach(() => {
    db.prepare('DELETE FROM app_settings WHERE key = ?').run(`generate_image_last_result_${userId}`);
    db.prepare('DELETE FROM image_generations WHERE user_id = ?').run(userId);
    mockedResult = {
      success: true,
      path: '/generated/fix502-master.webp',
      url: '/generated/fix502-master.webp',
      filename: 'fix502-master.webp',
      variants: [
        { network: 'linkedin', url: '/generated/fix502-linkedin.webp', width: 1200, height: 627 },
        { network: 'twitter', url: '/generated/fix502-twitter.webp', width: 1600, height: 900 },
      ],
    };
  });

  it('redirige SIN ?result= en la Location y guarda el payload en app_settings', async () => {
    const res = await postForm(formBody());

    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toBe('/admin/generate-image');
    expect(location).not.toContain('result=');

    const stored = getAppSetting(`generate_image_last_result_${userId}`);
    expect(stored).toBeTruthy();
    const decoded = JSON.parse(stored!);
    expect(decoded.result.success).toBe(true);
    expect(decoded.result.path).toBe('/generated/fix502-master.webp');
    expect(decoded.result.variants).toHaveLength(2);
    expect(decoded.formValues.prompt).toBe('Hero image de prueba FIX-502');
    expect(decoded.formValues.image_variant_linkedin).toBe('on');
  });

  it('el GET lee el setting una vez, lo limpia y renderiza el resultado', async () => {
    const postRes = await postForm(formBody());
    expect(postRes.status).toBe(302);
    expect(getAppSetting(`generate_image_last_result_${userId}`)).toBeTruthy();

    const getRes = await app.fetch(new Request('http://localhost/admin/generate-image', {
      headers: { Cookie: `session=${session}` },
    }));
    expect(getRes.status).toBe(200);
    const html = await getRes.text();
    expect(html).toContain('/generated/fix502-master.webp');
    expect(html).toContain('Variantes generadas');

    // Setting consumed: a second GET renders no result card.
    expect(getAppSetting(`generate_image_last_result_${userId}`)).toBeUndefined();
    const getRes2 = await app.fetch(new Request('http://localhost/admin/generate-image', {
      headers: { Cookie: `session=${session}` },
    }));
    const html2 = await getRes2.text();
    expect(html2).not.toContain('/generated/fix502-master.webp');
  });

  it('compat: ?result= base64 en el GET sigue parseandose', async () => {
    const payload = Buffer.from(JSON.stringify({
      result: { success: true, path: '/generated/legacy.webp' },
      formValues: { prompt: 'legacy' },
    })).toString('base64');
    const res = await app.fetch(new Request(
      `http://localhost/admin/generate-image?result=${encodeURIComponent(payload)}`,
      { headers: { Cookie: `session=${session}` } },
    ));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('/generated/legacy.webp');
  });

  it('success=false registra image_generations con status=error y error_message', async () => {
    mockedResult = { success: false, error: 'El proveedor rechazó el prompt.' };

    const res = await postForm(formBody());
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/generate-image');

    const row = db.prepare(
      'SELECT * FROM image_generations WHERE user_id = ? ORDER BY id DESC LIMIT 1',
    ).get(userId) as any;
    expect(row).toBeTruthy();
    expect(row.status).toBe('error');
    expect(row.error_message).toBe('El proveedor rechazó el prompt.');

    // The failed result is also stored so the GET can show it back.
    const stored = getAppSetting(`generate_image_last_result_${userId}`);
    expect(stored).toBeTruthy();
    expect(JSON.parse(stored!).result.success).toBe(false);
  });

  it('success con path registra status=completed', async () => {
    const res = await postForm(formBody());
    expect(res.status).toBe(302);

    const row = db.prepare(
      'SELECT * FROM image_generations WHERE user_id = ? ORDER BY id DESC LIMIT 1',
    ).get(userId) as any;
    expect(row).toBeTruthy();
    expect(row.status).toBe('completed');
    expect(row.result_path).toBe('/generated/fix502-master.webp');
  });
});
