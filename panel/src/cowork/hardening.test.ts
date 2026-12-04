// GNORM CW review r1 (kimi): selection binding, server-side trace ids, stored remove patch,
// missing-row conflict, per-action RBAC.
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createUser, createSession } from '../auth';
import { db } from '../db';
import { app } from '../index';

const T = 'hardening-a';
let cookie = '', csrf = '', c1 = 0, c2 = 0, roCookie = '', roCsrf = '';
const post = (path: string, body: unknown, ck = cookie, cs = csrf) => app.request(path, {
  method: 'POST', headers: { Cookie: ck, 'x-csrf-token': cs, 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const intent = (sel: number[], action: string, args: unknown, extra: Record<string, unknown> = {}) => ({
  intent: { selected_ids: sel.map(String), current_view: 'campaigns', human_intent: 'pausar', ...extra }, action, args,
});

beforeAll(async () => {
  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?) ON CONFLICT(slug) DO NOTHING').run(T, T, T);
  const u = await createUser('hardening-admin', 'TestPass1234!!!', 'admin', undefined, true, T);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run('JBSWY3DPEHPK3PXP', u.id);
  const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id) as never);
  cookie = `session=${s.session}; csrf_token=${s.csrf}`; csrf = s.csrf;
  const ro = await createUser('hardening-viewer', 'TestPass1234!!!', 'advocate', undefined, true, T);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run('JBSWY3DPEHPK3PXP', ro.id);
  db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(ro.id); // no role => no posts.create
  (await import('../rbac')).invalidatePermissionCache();
  const s2 = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(ro.id) as never);
  roCookie = `session=${s2.session}; csrf_token=${s2.csrf}`; roCsrf = s2.csrf;
  c1 = Number(db.prepare("INSERT INTO campaigns (name, status, description, tenant_id) VALUES ('H-1', 'active', NULL, ?)").run(T).lastInsertRowid);
  c2 = Number(db.prepare("INSERT INTO campaigns (name, status, tenant_id) VALUES ('H-2', 'active', ?)").run(T).lastInsertRowid);
});
afterAll(() => {
  db.prepare("DELETE FROM campaigns WHERE name IN ('H-1', 'H-2')").run();
  db.prepare("DELETE FROM users WHERE username IN ('hardening-admin', 'hardening-viewer')").run();
});

describe('Co-Work hardening (review r1)', () => {
  it('constraints are enforced server-side: max_registros_lote smaller than the selection -> 400', async () => {
    const r = await post('/admin/cowork/intent', { intent: { selected_ids: [String(c1), String(c2)], current_view: 'campaigns', human_intent: 'pausar', constraints: { max_registros_lote: 1 } }, action: 'campaign.update', args: { ids: [c1, c2], fields: { status: 'paused' } } });
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe('constraint_violation');
  });
  it('precondition: an empty selection is refused before any reasoning (400)', async () => {
    const r = await post('/admin/cowork/intent', { intent: { selected_ids: [], current_view: 'campaigns', human_intent: 'pausar' } });
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe('invalid_intent');
  });

  it('args outside the human selection are refused (403 outside_selection)', async () => {
    const r = await post('/admin/cowork/intent', intent([c1], 'campaign.update', { ids: [c1, c2], fields: { status: 'paused' } }));
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe('outside_selection');
  });

  it('a client trace_id never becomes the chain key (no trace fixation)', async () => {
    const r = await post('/admin/cowork/intent', intent([c1], 'campaign.update', { ids: [c1], fields: { status: 'paused' } }, { trace_id: 'victimtrace01' }));
    const j = await r.json();
    expect(j.proposal.trace_id).not.toBe('victimtrace01');
    expect((db.prepare("SELECT COUNT(*) n FROM cowork_trace WHERE trace_id = 'victimtrace01'").get() as { n: number }).n).toBe(0);
  });

  it('confirmed delete returns an RFC 6902 remove op (not replace null)', async () => {
    const j = await (await post('/admin/cowork/intent', intent([c2], 'campaign.delete', { ids: [c2] }))).json();
    const r = await post(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm`, { approved: true, diff_sha256: j.diff_sha256 });
    expect(r.status).toBe(200);
    expect((await r.json()).json_patch).toEqual([{ op: 'remove', path: `/campaigns/${c2}/*` }]);
  });

  it('a row deleted after the proposal is a conflict even when the approved before-value was null', async () => {
    const j = await (await post('/admin/cowork/intent', intent([c1], 'campaign.update', { ids: [c1], fields: { description: 'nueva' } }))).json();
    expect(j.proposal.diffs[0].before).toBeNull();
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(c1);
    const r = await post(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm`, { approved: true, diff_sha256: j.diff_sha256 });
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe('stale_diff');
  });

  it('a user without the action permission cannot propose or confirm', async () => {
    const id = Number(db.prepare("INSERT INTO campaigns (name, status, tenant_id) VALUES ('H-1', 'active', ?)").run(T).lastInsertRowid);
    const before = (db.prepare('SELECT COUNT(*) n FROM cowork_proposals').get() as { n: number }).n;
    const r = await post('/admin/cowork/intent', intent([id], 'campaign.update', { ids: [id], fields: { status: 'paused' } }), roCookie, roCsrf);
    expect(r.status).not.toBe(200);
    expect([403, 404]).toContain(r.status);
    expect((db.prepare('SELECT COUNT(*) n FROM cowork_proposals').get() as { n: number }).n).toBe(before);
    // C19-f5bddf: ...nor CONFIRM a proposal an authorized user created; nothing is written.
    const j = await (await post('/admin/cowork/intent', intent([id], 'campaign.update', { ids: [id], fields: { status: 'paused' } }))).json();
    const c = await post(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm`, { approved: true, diff_sha256: j.diff_sha256 }, roCookie, roCsrf);
    expect([403, 404]).toContain(c.status);
    expect((db.prepare('SELECT status FROM campaigns WHERE id = ?').get(id) as { status: string }).status).toBe('active');
    expect((db.prepare('SELECT status FROM cowork_proposals WHERE proposal_id = ?').get(j.proposal.proposal_id) as { status: string }).status).toBe('AWAITING_HUMAN_APPROVAL');
  });
});

describe('C19-e16082 mediation cannot be switched off outside the test runner', () => {
  it('COWORK_STRICT=0 is ignored unless NODE_ENV=test (production stays strict)', async () => {
    const { coworkStrict } = await import('./strict');
    const prev = { s: process.env.COWORK_STRICT, n: process.env.NODE_ENV };
    try {
      process.env.COWORK_STRICT = '0';
      process.env.NODE_ENV = 'production'; expect(coworkStrict()).toBe(true);
      process.env.NODE_ENV = 'development'; expect(coworkStrict()).toBe(true);
      delete process.env.COWORK_STRICT; process.env.NODE_ENV = 'production'; expect(coworkStrict()).toBe(true);
    } finally {
      if (prev.s === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = prev.s;
      process.env.NODE_ENV = prev.n;
    }
  });
});

describe('1013 R19 #1: system update/release routes are owner-only', () => {
  it('a tenant ADMIN gets 403 on /admin/settings/updates and /admin/ops/releases', async () => {
    for (const p of ['/admin/settings/updates', '/admin/ops/releases']) {
      const r = await app.request(p, { headers: { Cookie: cookie, accept: 'application/json' } });
      expect(r.status, p).toBe(403);
    }
  });
});
