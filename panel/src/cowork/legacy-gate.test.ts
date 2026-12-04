// GNORM CW9: generic HITL gate on sensitive legacy routes keeps the original handler (no function lost).
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createUser, createSession } from '../auth';
import { db } from '../db';
import { app } from '../index';

const T = 'gate-a';
let cookie = '', csrf = '', pub = 0, draft = 0;
const form = (path: string, fields: Record<string, string> = {}, extra: Record<string, string> = {}) => {
  const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return app.request(path, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, referer: 'http://localhost/admin/publications', ...extra }, body: fd, redirect: 'manual' });
};
const exists = (id: number) => !!db.prepare('SELECT 1 FROM publications WHERE id = ?').get(id);

beforeAll(async () => {
  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?) ON CONFLICT(slug) DO NOTHING').run(T, T, T);
  const u = await createUser('gate-admin', 'TestPass1234!!!', 'admin', undefined, true, T);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run('JBSWY3DPEHPK3PXP', u.id);
  const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id) as never);
  cookie = `session=${s.session}; csrf_token=${s.csrf}`; csrf = s.csrf;
  draft = Number(db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('GATE-D', 'x', 'post', 'approved', ?)").run(T).lastInsertRowid);
});
afterAll(() => {
  db.prepare("DELETE FROM publications WHERE draft_id = ?").run(draft);
  db.prepare("DELETE FROM drafts WHERE title = 'GATE-D'").run();
  db.prepare("DELETE FROM users WHERE username = 'gate-admin'").run();
});
const newPub = () => Number(db.prepare("INSERT INTO publications (draft_id, channel, status, tenant_id) VALUES (?, 'blog', 'error', ?)").run(draft, T).lastInsertRowid);

describe('generic HITL gate — JSON routes keep working after approval', () => {
  it('POST /admin/api/social/inbox/:id/reply (JSON): card first; after approval the original handler gets the JSON body', async () => {
    const item = Number(db.prepare("INSERT INTO social_inbox_items (channel, account_id, external_item_id, item_type, content, status, tenant_id) VALUES ('instagram', 1, 'gate-json-1', 'comment', 'hola', 'unread', ?)").run(T).lastInsertRowid);
    const card = await app.request(`/admin/api/social/inbox/${item}/reply`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ text: 'Gracias por escribir' }) });
    expect(card.status).toBe(202);
    const j = await card.json();
    expect(j.proposal.diffs.find((d: { entity: string }) => d.entity === 'request').after.json).toEqual({ text: 'Gracias por escribir' });
    expect(db.prepare('SELECT COUNT(*) n FROM social_replies WHERE inbox_item_id = ?').get(item)).toEqual({ n: 0 });
    const ok = await app.request(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' }, body: JSON.stringify({ approved: true, diff_sha256: j.diff_sha256 }) });
    const res = await ok.json();
    expect(res.legacy_status).toBe(200);
    expect((db.prepare('SELECT text FROM social_replies WHERE inbox_item_id = ?').get(item) as { text: string }).text).toBe('Gracias por escribir');
    db.prepare('DELETE FROM social_replies WHERE inbox_item_id = ?').run(item);
    db.prepare('DELETE FROM social_inbox_items WHERE id = ?').run(item);
  });
});

describe('generic HITL gate — external effects by class (exam r4)', () => {
  it('publish-now, ad push/boost/toggle, comment hide, site deploy, launch/bulk confirm and advocacy share are gated', async () => {
    const { isGatedPath } = await import('./gate-paths');
    for (const p of ['/admin/publish/5', '/admin/ads/campaigns/3/push', '/admin/ads/campaigns/3/toggle-status', '/admin/ads/boost/7', '/admin/ads/queue/process',
      '/admin/linkedin/comments/hide', '/admin/instagram/comments/hide', '/admin/link-in-bio/2/deploy', '/admin/api/launch/confirm', '/admin/bulk-schedule/confirm', '/advocacy/camp-1/schedule'])
      expect([p, isGatedPath(p)]).toEqual([p, true]);
    for (const p of ['/admin/publications', '/admin/campaigns/new', '/admin/settings/brand']) expect([p, isGatedPath(p)]).toEqual([p, false]);
  });
  it('POST /admin/publish/:id answers the HITL card (202), nothing published', async () => {
    const d = Number(db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('gate-pub', 'x', 'post', 'approved', ?)").run(T).lastInsertRowid);
    const r = await app.request(`/admin/publish/${d}`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, accept: 'application/json' }, body: new FormData() });
    expect(r.status).toBe(202);
    expect((await r.json()).ui_component).toBe('HITL_DIFF_CARD');
    expect(db.prepare('SELECT COUNT(*) n FROM publications WHERE draft_id = ?').get(d)).toEqual({ n: 0 });
    db.prepare('DELETE FROM drafts WHERE id = ?').run(d);
  });
});

describe('generic HITL gate — compare-before-write sees hidden fields (exam r5)', () => {
  it('a concurrent change in a truncated/redacted column is a conflict (409 stale_diff), nothing replayed', async () => {
    pub = newPub();
    db.prepare('UPDATE publications SET error_message = ? WHERE id = ?').run('x'.repeat(300), pub);
    const card = await app.request(`/admin/publications/${pub}/delete`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, accept: 'application/json' }, body: new FormData() });
    expect(card.status).toBe(202);
    const j = await card.json();
    db.prepare('UPDATE publications SET error_message = ? WHERE id = ?').run('x'.repeat(250) + 'y'.repeat(50), pub); // beyond the 200-char display
    const r = await app.request(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' }, body: JSON.stringify({ approved: true, diff_sha256: j.diff_sha256 }) });
    expect(r.status).toBe(409);
    expect(db.prepare('SELECT COUNT(*) n FROM publications WHERE id = ?').get(pub)).toEqual({ n: 1 });
  });
});

describe('generic HITL gate — review r2 (fail closed)', () => {
  it('a body with an x[] array or a file is refused (409), the handler never runs', async () => {
    pub = newPub();
    const arr = await app.request(`/admin/publications/${pub}/delete`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: 'x[]=1&x[]=2' });
    expect(arr.status).toBe(409);
    const fd = new FormData(); fd.set('f', new File(['x'], 'x.txt'));
    const file = await app.request(`/admin/publications/${pub}/delete`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, accept: 'application/json' }, body: fd });
    expect(file.status).toBe(409);
    expect(exists(pub)).toBe(true);
    db.prepare('DELETE FROM publications WHERE id = ?').run(pub);
  });
  it('every registered POST route with a sensitive last segment is recognized by the gate (no fail-open)', async () => {
    const { isGatedPath } = await import('./gate-paths');
    const { postRouteExists } = await import('../index');
    const concrete = (p: string) => p.replace(/:([A-Za-z0-9_]+)(\{[^}]+\})?\??/g, '1').replace(/\*$/, 'x');
    const sensitive = app.routes.filter((r) => r.method === 'POST' && isGatedPath(concrete(r.path)));
    expect(sensitive.length).toBeGreaterThan(50);
    expect(sensitive.filter((r) => !postRouteExists(concrete(r.path))).map((r) => r.path)).toEqual([]);
  });
  it('no destructive verb exists outside the gated list, for POST, PUT, PATCH or ALL handlers', () => {
    const DESTRUCTIVE = /\/(remove|disable|unpublish|purge|wipe|destroy|erase|drop|terminate|deactivate)$/;
    const offenders = app.routes.filter((r) => ['POST', 'PUT', 'PATCH', 'DELETE', 'ALL'].includes(r.method) && DESTRUCTIVE.test(r.path) && !/^\/(admin|advocacy)\//.test(r.path) || (['POST', 'ALL'].includes(r.method) && DESTRUCTIVE.test(r.path))).map((r) => `${r.method} ${r.path}`);
    expect(offenders).toEqual([]);
  });
  it('every sensitive human route lives under /admin or /advocacy, where the gate is mounted', async () => {
    const { isGatedPath } = await import('./gate-paths');
    const concrete = (p: string) => p.replace(/:([A-Za-z0-9_]+)(\{[^}]+\})?\??/g, '1');
    const outside = app.routes.filter((r) => r.method === 'POST' && isGatedPath(concrete(r.path)) && !/^\/(admin|advocacy)\//.test(r.path)).map((r) => `${r.method} ${r.path}`);
    expect(outside).toEqual([]);
    // C19-d20ad9: non-POST mutating handlers (PUT/PATCH/DELETE/ALL) outside the gate mounts must be machine/public API only.
    const MACHINE = /^\/(api\/|mcp(\/|$)|webhooks\/|track-view$|docs\/|embed|health)/;
    const outsideOther = app.routes.filter((r) => ['PUT', 'PATCH', 'DELETE', 'ALL'].includes(r.method) && !/^\/(admin|advocacy)(\/|$)/.test(r.path) && !MACHINE.test(r.path) && r.path !== '/*' && r.path !== '*').map((r) => `${r.method} ${r.path}`);
    expect(outsideOther).toEqual([]);
  });
  it('HTTP DELETE is always gated (destructive): a real DELETE on an admin route answers a 202 HITL card and the row is intact', async () => {
    const del = app.routes.find((r) => r.method === 'DELETE' && r.path === '/admin/api/tutorials/:id');
    expect(del).toBeDefined();
    const tid = Number(db.prepare("INSERT INTO video_tutorials (title, video_url, category, sort_order, is_active) VALUES ('GATE-DEL', 'https://example.com/v', 'general', 0, 1)").run().lastInsertRowid);
    const r = await app.request(del!.path.replace(':id', String(tid)), { method: 'DELETE', headers: { Cookie: cookie, 'x-csrf-token': csrf, accept: 'application/json' } });
    expect(r.status).toBe(202);
    expect((await r.json()).proposal.proposal_id).toBeDefined();
    expect(db.prepare('SELECT 1 FROM video_tutorials WHERE id = ?').get(tid)).toBeTruthy();
    db.prepare('DELETE FROM video_tutorials WHERE id = ?').run(tid);
  });
  it('trailing slash never reaches a gated handler (Hono strict routing tripwire)', async () => {
    pub = newPub();
    const r = await app.request(`/admin/publications/${pub}/delete/`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, accept: 'application/json' }, body: new FormData() });
    expect([404, 202]).toContain(r.status);
    expect(exists(pub)).toBe(true);
    db.prepare('DELETE FROM publications WHERE id = ?').run(pub);
  });
});

describe('generic HITL gate — review r1 hardening', () => {
  it('another tenant\'s row is never shown: 404, no proposal', async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('gate-b', 'gate-b', 'gate-b') ON CONFLICT(slug) DO NOTHING").run();
    const other = Number(db.prepare("INSERT INTO publications (draft_id, channel, status, tenant_id) VALUES (?, 'blog', 'error', 'gate-b')").run(draft).lastInsertRowid);
    const before = (db.prepare('SELECT COUNT(*) n FROM cowork_proposals').get() as { n: number }).n;
    const r = await form(`/admin/publications/${other}/delete`, {}, { accept: 'application/json' });
    expect(r.status).toBe(404);
    expect((db.prepare('SELECT COUNT(*) n FROM cowork_proposals').get() as { n: number }).n).toBe(before);
    db.prepare('DELETE FROM publications WHERE id = ?').run(other);
  });
  it('a path that is not a registered route is not gated (normal 404, no card)', async () => {
    const r = await form('/admin/no-such-thing/1/delete', {}, { accept: 'application/json' });
    expect(r.status).toBe(404);
  });
  it('secrets never reach the card: secret-named columns dropped, token-like values redacted', async () => {
    const { safeDisplay } = await import('./legacy-gate');
    const shown = safeDisplay({ id: 1, name: 'ok', api_key: 'sk-abc', password_hash: 'x', note: 'a'.repeat(40), settings: '{"token":"zzz"}' }) as Record<string, unknown>;
    expect(shown.api_key).toBeUndefined();
    expect(shown.password_hash).toBeUndefined();
    expect(shown.note).toBe('[REDACTED]');
    expect(JSON.stringify(shown)).not.toContain('zzz');
    expect(shown.name).toBe('ok');
  });
  it('the request payload is on the card and inside diff_sha256 (what the human approves is what runs)', async () => {
    pub = newPub();
    const j = await (await form(`/admin/publications/${pub}/delete?from=list`, { reason: 'dup' }, { accept: 'application/json' })).json();
    const payload = j.proposal.diffs.find((d: { entity: string }) => d.entity === 'request');
    expect(payload.after).toEqual({ method: 'POST', query: '?from=list', form: { reason: 'dup' } });
    db.prepare('DELETE FROM publications WHERE id = ?').run(pub);
  });
});

describe('generic HITL gate (legacy sensitive routes)', () => {
  it('a delete is only PROPOSED (202 card with the record snapshot); nothing deleted', async () => {
    pub = newPub();
    const r = await form(`/admin/publications/${pub}/delete`, {}, { accept: 'application/json' });
    expect(r.status).toBe(202);
    const j = await r.json();
    expect(j.proposal.action).toBe('legacy.request');
    expect(j.proposal.diffs[0].entity).toBe('publications');
    expect(j.proposal.diffs[0].before.id).toBe(pub);
    expect(exists(pub)).toBe(true);
  });

  it('HTML form post renders the approval page; approve runs the ORIGINAL handler once', async () => {
    pub = newPub();
    const r = await form(`/admin/publications/${pub}/delete`);
    expect(r.status).toBe(202);
    const html = await r.text();
    expect(html).toContain('Revisá el cambio antes de aplicarlo');
    const pid = html.match(/HITL-[A-F0-9]{12}/)![0];
    const sha = html.match(/name="diff_sha256" value="([a-f0-9]{64})"/)![1]!;
    expect(exists(pub)).toBe(true);
    const ok = await form(`/admin/cowork/proposals/${pid}/confirm-form`, { diff_sha256: sha });
    expect(ok.status).toBe(302);
    expect(ok.headers.get('location')).toBe('/admin/publications'); // the original redirect
    expect(exists(pub)).toBe(false);
    const again = await form(`/admin/cowork/proposals/${pid}/confirm-form`, { diff_sha256: sha });
    expect(again.status).toBe(409);
  });

  it('reject keeps the record; a wrong sha is refused; a forged approval header does nothing', async () => {
    pub = newPub();
    const j = await (await form(`/admin/publications/${pub}/delete`, {}, { accept: 'application/json' })).json();
    expect((await form(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm-form`, { diff_sha256: '0'.repeat(64) })).status).toBe(409);
    expect((await form(`/admin/cowork/proposals/${j.proposal.proposal_id}/reject-form`)).status).toBe(409); // must carry the card hash
    expect((await form(`/admin/cowork/proposals/${j.proposal.proposal_id}/reject-form`, { diff_sha256: j.diff_sha256 })).status).toBe(302);
    expect(db.prepare('SELECT status FROM cowork_proposals WHERE proposal_id = ?').get(j.proposal.proposal_id)).toEqual({ status: 'CANCELLED_BY_HUMAN' });
    expect(exists(pub)).toBe(true);
    const forged = await form(`/admin/publications/${pub}/delete`, {}, { accept: 'application/json', 'x-cowork-approved': 'deadbeef' });
    expect(forged.status).toBe(202);
    expect(exists(pub)).toBe(true);
  });

  it('the full chain is traced: selection -> proposal -> approval -> applied (+ legacy write)', async () => {
    pub = newPub();
    const j = await (await form(`/admin/publications/${pub}/delete`, {}, { accept: 'application/json' })).json();
    await form(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm-form`, { diff_sha256: j.diff_sha256 });
    const stages = (db.prepare('SELECT stage FROM cowork_trace WHERE trace_id = ? ORDER BY id').all(j.proposal.trace_id) as Array<{ stage: string }>).map((r) => r.stage);
    expect(stages).toEqual(['selection', 'proposal', 'approval', 'applied', 'db_commit']);
    const last = db.prepare("SELECT data_json FROM cowork_trace WHERE trace_id = ? AND stage = 'db_commit'").get(j.proposal.trace_id) as { data_json: string };
    expect(JSON.parse(last.data_json).db_commit_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(db.prepare('SELECT status FROM cowork_proposals WHERE proposal_id = ?').get(j.proposal.proposal_id)).toEqual({ status: 'COMMITTED' });
  });
});
