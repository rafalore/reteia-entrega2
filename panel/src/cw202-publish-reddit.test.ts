/*
 * cw202-publish-reddit.test.ts - Regresión CW-202: Reddit en el publish flow.
 *
 * Antes del fix, POST /admin/publish/:id manejaba 11 canales y Reddit no se
 * podía publicar desde la UI aunque el conector (publishRedditPost) existía.
 * Cubre:
 *   - GET /admin/review/:id ofrece el checkbox de la cuenta de Reddit con su
 *     campo de subreddit optativo.
 *   - POST /admin/publish/:id con reddit_account_<id>=on publica un self post
 *     vía oauth.reddit.com/api/submit (fetch mockeado), con el subreddit
 *     elegido y, si falta, en el perfil propio (u_<username>).
 *   - La publicación queda registrada en publications (channel='reddit').
 *
 * Corre sobre la DB de test aislada por worker (test-setup.ts), con sesión y
 * CSRF reales. No toca la API real de Reddit.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterEach, afterAll } from 'bun:test';
import { createUser, createSession } from './auth';
import { runWithTenantScope } from './tenant-scope';
import { db, createRedditAccount } from './db';
import { app } from './index';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });


const TENANT = 'cw202-reddit';
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

const originalFetch = global.fetch;
/** Llamadas capturadas a la API de Reddit durante cada test. */
let redditCalls: { url: string; body: string }[] = [];

function mockRedditFetch() {
  global.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.startsWith('https://oauth.reddit.com/')) {
      redditCalls.push({ url, body: String(init?.body ?? '') });
      return new Response(JSON.stringify({
        json: { data: { id: 'cw202abc', url: 'https://www.reddit.com/r/emprendedores/comments/cw202abc/x/' } },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return originalFetch(input, init);
  }) as any;
}

describe('CW-202: Reddit cableado al flujo de revisión/publicación', () => {
  let session = '';
  let csrf = '';
  let accountId = 0;
  let draftId = 0;
  let draft2Id = 0;

  function authedPost(path: string, fields: Array<[string, string]>) {
    const fd = new FormData();
    for (const [k, v] of fields) fd.append(k, v);
    return app.fetch(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
      },
      body: fd,
    }));
  }

  beforeAll(async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES (?, 'CW202 Reddit', ?) ON CONFLICT(slug) DO NOTHING").run(TENANT, TENANT);
    const user = await createUser('cw202-reddit-user', 'TestPass1234!!!', 'admin', undefined, true, TENANT);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const created = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = created.session;
    csrf = created.csrf;

    const account = runWithTenantScope(TENANT, () => createRedditAccount({
      name: 'Comway',
      username: 'comway',
      clientId: 'test-reddit-client-id',
      accessToken: 'reddit-access-token',
      refreshToken: 'reddit-refresh-token',
      scopes: 'identity submit read',
      status: 'active',
    }, true));
    accountId = account.id;

    const res = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status, tenant_id)
      VALUES ('Draft CW202 Reddit', 'Contenido del borrador para Reddit', 'post', 'approved', ?)
    `).run(TENANT);
    draftId = Number(res.lastInsertRowid);
    // Segundo borrador: el índice idx_publications_unique_success impide dos
    // publicaciones exitosas del mismo draft+canal+cuenta.
    const res2 = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status, tenant_id)
      VALUES ('Draft CW202 Reddit perfil', 'Contenido para el perfil propio', 'post', 'approved', ?)
    `).run(TENANT);
    draft2Id = Number(res2.lastInsertRowid);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    redditCalls = [];
  });

  it('GET /admin/review/:id muestra el checkbox de Reddit con subreddit optativo', async () => {
    const res = await app.fetch(new Request(`http://localhost/admin/review/${draftId}`, {
      headers: { Cookie: `session=${session}` },
    }));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`name="reddit_account_${accountId}"`);
    expect(html).toContain(`name="reddit_subreddit_${accountId}"`);
  });

  it('POST /admin/publish/:id publica en el subreddit elegido y registra la publicación', async () => {
    mockRedditFetch();
    const res = await authedPost(`/admin/publish/${draftId}`, [
      ['publish_when', 'now'],
      [`reddit_account_${accountId}`, 'on'],
      [`reddit_subreddit_${accountId}`, 'emprendedores'],
    ]);
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain(`/admin/review/${draftId}`);
    expect(location).toContain('error=0');

    // El conector pegó en /api/submit con sr, título y kind=self.
    expect(redditCalls.length).toBe(1);
    expect(redditCalls[0].url).toBe('https://oauth.reddit.com/api/submit');
    const body = new URLSearchParams(redditCalls[0].body);
    expect(body.get('sr')).toBe('emprendedores');
    expect(body.get('kind')).toBe('self');
    expect(body.get('title')).toBe('Draft CW202 Reddit');
    expect(body.get('text')).toContain('Contenido del borrador para Reddit');

    // Quedó la publicación en la DB con el external id de Reddit.
    const pub = db.prepare("SELECT * FROM publications WHERE draft_id = ? AND channel = 'reddit'").get(draftId) as any;
    expect(pub).toBeTruthy();
    expect(pub.status).toBe('success');
    expect(pub.external_id).toBe('t3_cw202abc');
    expect(pub.url).toContain('reddit.com');
  });

  it('sin subreddit publica en el perfil propio (u_<username>)', async () => {
    mockRedditFetch();
    const res = await authedPost(`/admin/publish/${draft2Id}`, [
      ['publish_when', 'now'],
      [`reddit_account_${accountId}`, 'on'],
    ]);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=0');
    expect(redditCalls.length).toBe(1);
    const body = new URLSearchParams(redditCalls[0].body);
    expect(body.get('sr')).toBe('u_comway');
    expect(body.get('title')).toBe('Draft CW202 Reddit perfil');
  });
});
