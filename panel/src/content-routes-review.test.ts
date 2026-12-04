/**
 * content-routes-review.test.ts - Regression tests for the verified findings of
 * the brand-voice / SEO / grammar route review: form preload of JSON columns,
 * tenant ownership of persisted SEO/grammar results, settings-level permission
 * on global checker/SEO credentials, malformed JSON handling, query-aware flash
 * redirects, SEO score badge rendering and '<' escaping of JSON-in-script.
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { db, createBrandVoiceProfile, createManualDraft } from './db';
import { createUser, createSession } from './auth';
import { assignRoleToUser, getRoleByName, createRole, deleteRole, setRolePermissions, getPermissionByName } from './rbac';
import { resetRateLimits } from './security';
import { redirectWithMessage } from './seo-routes';
import { seoEditorPage, seoAssistantPage } from './seo-views';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });

const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const TENANT_A = `crr-a-${RUN}`;
const TENANT_B = `crr-b-${RUN}`;
const USER_A = `crr-a-${RUN}`;
const USER_B = `crr-b-${RUN}`;
const USER_E = `crr-e-${RUN}`;
const DRAFT_TITLE = `crr-draft-${RUN}`;

let app: any;
let sessA = '', csrfA = '', sessB = '', csrfB = '', sessE = '', csrfE = '';
let draftId = 0, bvId = 0, roleId = 0;

function authed(method: string, path: string, body: BodyInit | null, session: string, csrf: string, extra: Record<string, string> = {}) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: { Cookie: `session=${session}; csrf_token=${csrf}`, 'x-csrf-token': csrf, ...extra },
    body,
  }));
}
const jsonHeaders = { 'content-type': 'application/json', accept: 'application/json' };

describe('content routes review fixes', () => {
  beforeAll(async () => {
    process.env.PORT = '0';
    resetRateLimits();
    db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT_A, TENANT_A, TENANT_A);
    db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT_B, TENANT_B, TENANT_B);
    const userA = await createUser(USER_A, 'TestPass1234!!!', 'admin', undefined, true, TENANT_A);
    const userB = await createUser(USER_B, 'TestPass1234!!!', 'admin', undefined, true, TENANT_B);
    const userE = await createUser(USER_E, 'TestPass1234!!!', 'editor', undefined, true, TENANT_A);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id IN (?, ?, ?)').run(TOTP, userA.id, userB.id, userE.id);
    const superadmin = getRoleByName('superadmin');
    if (superadmin) {
      assignRoleToUser(userA.id, superadmin.id);
      assignRoleToUser(userB.id, superadmin.id);
    }
    // Content-only role: may run grammar checks and SEO analysis, but not edit settings.
    const role = createRole(`crr-content-${RUN}`, 'content only');
    roleId = role.id;
    setRolePermissions(roleId, ['content.grammar.check', 'content.seo.analyze']
      .map((n) => getPermissionByName(n)?.id).filter((x): x is number => !!x));
    assignRoleToUser(userE.id, roleId);

    const get = (id: number) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
    const sA = await createSession(get(userA.id));
    const sB = await createSession(get(userB.id));
    const sE = await createSession(get(userE.id));
    sessA = sA.session; csrfA = sA.csrf; sessB = sB.session; csrfB = sB.csrf; sessE = sE.session; csrfE = sE.csrf;
    app = (await import('./index')).app;

    draftId = createManualDraft({ title: DRAFT_TITLE, content: `contenido A ${RUN}`, content_type: 'post', status: 'approved', tenantId: TENANT_A }).id;
    bvId = createBrandVoiceProfile({
      name: `crr-bv-${RUN}`, tone_words: ['amable', 'cercano'], example_drafts: [draftId], tenant_id: TENANT_A,
    }).id;
  });

  afterAll(() => {
    db.prepare('DELETE FROM seo_analyses WHERE draft_id = ?').run(draftId);
    db.prepare('DELETE FROM grammar_checks WHERE draft_id = ?').run(draftId);
    db.prepare('DELETE FROM brand_voice_profiles WHERE id = ?').run(bvId);
    db.prepare('DELETE FROM draft_revisions WHERE draft_id = ?').run(draftId);
    db.prepare('DELETE FROM drafts WHERE id = ?').run(draftId);
    deleteRole(roleId);
    db.prepare('DELETE FROM users WHERE username IN (?, ?, ?)').run(USER_A, USER_B, USER_E);
    db.prepare('DELETE FROM tenants WHERE id IN (?, ?)').run(TENANT_A, TENANT_B);
  });

  it('brand-voice edit form preloads JSON-stored tone words and example drafts', async () => {
    const res = await authed('GET', `/admin/brand-voice/${bvId}/edit`, null, sessA, csrfA);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`<option value="${draftId}" selected>`);
    expect(html).toContain('amable\ncercano');
    expect(html).not.toContain('[&quot;amable');
  });

  it('brand-voice example-draft list does not show another tenant\'s drafts', async () => {
    const res = await authed('GET', '/admin/brand-voice/new', null, sessB, csrfB);
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain(DRAFT_TITLE);
  });

  it('SEO save rejects another tenant\'s draft and writes nothing', async () => {
    const body = JSON.stringify({ draft_id: draftId, keyword: 'x', analysis: { score: 10, readabilityScore: 1, recommendations: [], gscData: null } });
    const res = await authed('POST', '/admin/seo-assistant/save', body, sessB, csrfB, jsonHeaders);
    expect(res.status).toBe(404);
    const n = db.prepare('SELECT COUNT(*) AS n FROM seo_analyses WHERE draft_id = ?').get(draftId) as { n: number };
    expect(n.n).toBe(0);
  });

  it('1013: SEO analyze (GET and POST) answers 404 for another tenant\'s draft; picker hides it', async () => {
    const g = await authed('GET', `/admin/api/seo/analyze?draft_id=${draftId}&keyword=x`, null, sessB, csrfB);
    expect(g.status).toBe(404);
    const p = await authed('POST', '/admin/api/seo/analyze', JSON.stringify({ draft_id: draftId, keyword: 'x' }), sessB, csrfB, jsonHeaders);
    expect(p.status).toBe(404);
    const page = await authed('GET', '/admin/seo-assistant', null, sessB, csrfB);
    expect(await page.text()).not.toContain(DRAFT_TITLE);
    const own = await authed('GET', `/admin/api/seo/analyze?draft_id=${draftId}&keyword=x`, null, sessA, csrfA);
    expect(own.status).toBe(200);
  });

  it('SEO save still works for the owning tenant', async () => {
    const body = JSON.stringify({ draft_id: draftId, keyword: 'x', analysis: { score: 10, readabilityScore: 1, recommendations: [], gscData: null } });
    const res = await authed('POST', '/admin/seo-assistant/save', body, sessA, csrfA, jsonHeaders);
    expect(res.status).toBe(200);
  });

  it('grammar check rejects another tenant\'s draft_id and writes nothing', async () => {
    const res = await authed('POST', '/admin/api/grammar/check', JSON.stringify({ text: 'hola', draft_id: draftId }), sessB, csrfB, jsonHeaders);
    expect(res.status).toBe(404);
    const n = db.prepare('SELECT COUNT(*) AS n FROM grammar_checks WHERE draft_id = ?').get(draftId) as { n: number };
    expect(n.n).toBe(0);
  });

  it('grammar check answers 400 on malformed JSON', async () => {
    const res = await authed('POST', '/admin/api/grammar/check', '{not json', sessB, csrfB, jsonHeaders);
    expect(res.status).toBe(400);
  });

  it('content-only user cannot view or change global grammar / SEO settings', async () => {
    expect((await authed('GET', '/admin/grammar-config', null, sessE, csrfE)).status).toBe(403);
    const fd = new FormData();
    fd.append('languagetool_url', 'http://attacker.invalid/v2/check');
    expect((await authed('POST', '/admin/grammar-config', fd, sessE, csrfE)).status).toBe(403);
    expect((await authed('GET', '/admin/seo-settings', null, sessE, csrfE)).status).toBe(403);
  });

  it('redirectWithMessage appends to an existing query string', () => {
    let to = '';
    const c = { redirect: (u: string) => { to = u; return new Response(null, { status: 302 }); } };
    redirectWithMessage(c, '/admin/seo-editor?slug=a%20b', 'ok');
    expect(to).toBe('/admin/seo-editor?slug=a%20b&message=ok&error=0');
    redirectWithMessage(c, '/admin/seo-editor', 'ok', true);
    expect(to).toBe('/admin/seo-editor?message=ok&error=1');
  });

  it('SEO assistant badge is built client-side from a.score', () => {
    const html = seoAssistantPage({ username: 'u', role: 'admin' }, { drafts: [] } as any);
    expect(html).toContain("badge.textContent = a.score + '/100'");
    expect(html).not.toContain("' + a.score + '/1");
  });

  it('SEO editor escapes < in JSON embedded in the inline script', () => {
    const evil = '</script><script>alert(1)</script>';
    const html = seoEditorPage({ username: 'u', role: 'admin' }, {
      posts: [],
      current: { slug: 's', title: evil, description: '', seoTitle: null, canonicalUrl: null, ogImage: null, ogImageAlt: null, noIndex: false, heroImage: null, heroAlt: null },
      siteUrl: 'https://example.test',
    });
    expect(html).not.toContain(evil);
    expect(html).toContain('\\u003c/script>');
  });
});
