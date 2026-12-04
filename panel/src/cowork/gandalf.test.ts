// GNORM CW12 — "Filtro Gandalf" (course Entrega 2) as executable tests over the real app:
// T1 agent off blocks every mutation, T2 selection loads the right SKILL.md, T3 HITL exact diff
// before any write (+ compare-before-write), T4 end-to-end hash-chained trace.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'bun:test';
import { z } from 'zod';
import { createUser, createSession } from '../auth';
import { db } from '../db';
import { app } from '../index';
import { registerAction, getAction, propose } from './engine';
import { getProposal } from './store';
import { selectSkill, loadCoworkSkills, planAction } from './skills';
import { runWithTenantScope } from '../tenant-scope';
import { classifyWrite } from './gate-paths';

const A = 'gandalf-a', B = 'gandalf-b';
let cookie = '', csrf = '', campA = 0, campB = 0;
const status = (id: number) => (db.prepare('SELECT status FROM campaigns WHERE id = ?').get(id) as { status: string } | null)?.status;
const post = (path: string, body: unknown) => app.request(path, {
  method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const intent = (ids: number[], human_intent: string, action?: string, args?: unknown) => ({
  intent: { selected_ids: ids.map(String), current_view: 'campaigns', human_intent, constraints: { max_registros_lote: 5 } },
  ...(action ? { action, args } : {}),
});

beforeAll(async () => {
  for (const t of [A, B]) db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?) ON CONFLICT(slug) DO NOTHING').run(t, t, t);
  const u = await createUser('gandalf-admin', 'TestPass1234!!!', 'admin', undefined, true, A);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run('JBSWY3DPEHPK3PXP', u.id);
  const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id) as never);
  cookie = `session=${s.session}; csrf_token=${s.csrf}`; csrf = s.csrf;
  campA = Number(db.prepare("INSERT INTO campaigns (name, status, tenant_id) VALUES ('G-A', 'active', ?)").run(A).lastInsertRowid);
  campB = Number(db.prepare("INSERT INTO campaigns (name, status, tenant_id) VALUES ('G-B', 'active', ?)").run(B).lastInsertRowid);
  if (!getAction('test.noop')) registerAction({ name: 'test.noop', sensitive: false, permission: 'posts.create', schema: z.object({}), preview: () => [], current: () => [], apply: () => {} });
});
afterAll(() => {
  db.prepare("DELETE FROM campaigns WHERE name IN ('G-A', 'G-B')").run();
  db.prepare("DELETE FROM users WHERE username = 'gandalf-admin'").run();
});
afterEach(() => { delete process.env.AGENT_ENABLED; delete process.env.MCP_ENABLED; });

describe('T1 Zero Blind Buttons: agent off => no mutation completes', () => {
  it('legacy button and cowork intent both answer 503; data and proposals unchanged', async () => {
    process.env.AGENT_ENABLED = 'false';
    const before = (db.prepare('SELECT COUNT(*) n FROM cowork_proposals').get() as { n: number }).n;
    const traceBefore = (db.prepare('SELECT COUNT(*) n FROM cowork_trace').get() as { n: number }).n;
    const legacy = await app.request(`/admin/campaigns/${campA}/delete`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf }, body: new FormData() });
    expect(legacy.status).toBe(503);
    const r = await post('/admin/cowork/intent', intent([campA], 'pausar', 'campaign.update', { ids: [campA], fields: { status: 'paused' } }));
    expect(r.status).toBe(503);
    expect(status(campA)).toBe('active');
    expect((db.prepare('SELECT COUNT(*) n FROM cowork_proposals').get() as { n: number }).n).toBe(before);
    // C19-81fced: strict "0 rows modified": not even a trace row is written with the agent off.
    expect((db.prepare('SELECT COUNT(*) n FROM cowork_trace').get() as { n: number }).n).toBe(traceBefore);
  });
});

describe('T1c data-layer kill-switch: no write completes with the agent off, whatever the route/method', () => {
  it('db.exec scripts are guarded too (business write refused, DDL allowed)', () => {
    process.env.AGENT_ENABLED = 'false';
    try {
      expect(() => db.exec("UPDATE campaigns SET name = name WHERE id = -1")).toThrow();
      expect(() => db.exec('CREATE TABLE IF NOT EXISTS t1c_exec_probe (id INTEGER)')).not.toThrow();
    } finally { delete process.env.AGENT_ENABLED; db.exec('DROP TABLE IF EXISTS t1c_exec_probe'); }
  });
  it('social-intel predict no longer persists via GET (404/405, nothing inserted); the POST is kill-switched, then mediated (agent ON)', async () => {
    const d = Number(db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('G-PRED', 'x', 'post', 'pending', ?)").run(A).lastInsertRowid);
    // The handler stores the draft id as publication_id (FK to publications): give it a matching row.
    db.prepare("INSERT INTO publications (id, draft_id, channel, status, tenant_id) VALUES (?, ?, 'linkedin_page', 'success', ?)").run(d, d, A);
    const count = () => (db.prepare('SELECT COUNT(*) n FROM social_content_scores').get() as { n: number }).n;
    const before = count();
    const url = `/admin/api/social-intel/predict?draft_id=${d}&channel=linkedin`;
    const g = await app.request(url, { headers: { Cookie: cookie } });
    expect([404, 405]).toContain(g.status);
    expect(count()).toBe(before);
    process.env.AGENT_ENABLED = 'false';
    const off = await app.request(url, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf } });
    expect(off.status).toBe(503);
    expect(count()).toBe(before);
    delete process.env.AGENT_ENABLED;
    const traces = () => (db.prepare("SELECT COUNT(*) n FROM cowork_trace WHERE tenant_id = ? AND stage = 'policy'").get(A) as { n: number }).n;
    const t0 = traces();
    const on = await app.request(url, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf } });
    expect([200, 202]).toContain(on.status);
    if (on.status === 200) expect(traces()).toBe(t0 + 1); // mediated: policy trace row before the handler
    else expect((await on.json()).code ?? 'hitl').toBeDefined(); // HITL card
    db.prepare('DELETE FROM social_content_scores WHERE publication_id = ?').run(d);
    db.prepare('DELETE FROM publications WHERE id = ?').run(d);
    db.prepare('DELETE FROM drafts WHERE id = ?').run(d);
  });
  it('a direct business write in code throws AgentDisabledError; system tables (sessions/audit/trace) stay writable', async () => {
    process.env.MCP_ENABLED = 'false';
    expect(() => db.prepare("UPDATE campaigns SET status = 'paused' WHERE id = ?").run(campA)).toThrow();
    expect(status(campA)).toBe('active');
    expect(() => db.prepare("UPDATE app_settings SET value = value WHERE key = 'x-none'").run()).not.toThrow();
    delete process.env.MCP_ENABLED;
  });
  it('login still works with the agent off (to switch it back on)', async () => {
    process.env.AGENT_ENABLED = 'false';
    const { createSession } = await import('../auth');
    const u = db.prepare("SELECT * FROM users WHERE username = 'gandalf-admin'").get();
    await expect(createSession(u as never)).resolves.toBeDefined();
  });
});

describe('T1b migrated buttons never write blind, even with the agent on', () => {
  it('legacy POST /admin/campaigns/:id/status and /delete answer 409 use_cowork; row intact', async () => {
    for (const path of [`/admin/campaigns/${campA}/status`, `/admin/campaigns/${campA}/delete`]) {
      const fd = new FormData(); fd.set('status', 'archived');
      const r = await app.request(path, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf }, body: fd });
      expect(r.status).toBe(409);
      expect((await r.json()).code).toBe('use_cowork');
    }
    expect(status(campA)).toBe('active');
  });
  it('legacy POST /admin/review/:id/delete answers 409 use_cowork; draft intact (C19-b258a5: migrated, not gated)', async () => {
    const d = Number(db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('G-DEL', 'x', 'post', 'pending', ?)").run(A).lastInsertRowid);
    const r = await app.request(`/admin/review/${d}/delete`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf }, body: new FormData() });
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe('use_cowork');
    expect(db.prepare('SELECT id FROM drafts WHERE id = ?').get(d)).toBeTruthy();
    db.prepare('DELETE FROM drafts WHERE id = ?').run(d);
  });
});

describe('C19-36686c approving with the agent OFF commits nothing', () => {
  it('confirm and confirm-form on a pending proposal answer 503 with the kill switch on; row intact', async () => {
    db.prepare("UPDATE campaigns SET status = 'active' WHERE id = ?").run(campA);
    const j = await (await post('/admin/cowork/intent', intent([campA], 'pausar', 'campaign.update', { ids: [campA], fields: { status: 'paused' } }))).json();
    process.env.AGENT_ENABLED = 'false';
    try {
      const r1 = await post(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm`, { approved: true, diff_sha256: j.diff_sha256 });
      expect(r1.status).toBe(503);
      const fd = new FormData(); fd.set('diff_sha256', j.diff_sha256);
      const r2 = await app.request(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm-form`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf }, body: fd, redirect: 'manual' });
      expect(r2.status).toBe(503);
    } finally { delete process.env.AGENT_ENABLED; }
    expect(status(campA)).toBe('active');
  });
});

describe('C19-cf3174 the selection guard covers every id-bearing argument', () => {
  it('publication.schedule on an UNSELECTED draft -> 403 outside_selection; the selected one passes the guard', () => {
    const d = Number(db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('G-SEL', 'x', 'post', 'approved', ?)").run(A).lastInsertRowid);
    const ctx = { tenantId: A, userId: null, traceId: 'gsel000000000000', selection: ['999999'] };
    const run = (sel: string[]) => { try { runWithTenantScope(A, () => propose('content-draft', ['publication.schedule'], 'publication.schedule', { draft_id: d, channel: 'blog', scheduled_at: '2030-01-01T00:00:00Z' }, { ...ctx, selection: sel } as never)); return 'ok'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
    expect(run(['999999'])).toBe('outside_selection');
    expect(run([String(d)])).not.toBe('outside_selection');
    db.prepare('DELETE FROM drafts WHERE id = ?').run(d);
  });
});

describe('C19-afc9ce browser extension writes go through the MCP mediation tool', () => {
  it('POST /api/extension/quick-post is classified and traced by cowork.mediate_write BEFORE the handler runs', async () => {
    const { classifyWrite } = await import('./gate-paths');
    expect(classifyWrite('POST', '/api/extension/quick-post')).toEqual({ tier: 'mediated', class: 'extension_draft' });
    expect(classifyWrite('POST', '/api/extension/anything-else').tier).toBe('hitl');
    const n = () => (db.prepare("SELECT COUNT(*) n FROM cowork_trace WHERE stage = 'policy' AND data_json LIKE '%/api/extension/quick-post%' AND data_json LIKE '%cowork.mediate_write%'").get() as { n: number }).n;
    const before = n();
    const r = await app.request('/api/extension/quick-post', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer invalid' }, body: JSON.stringify({ text: 'x' }) });
    expect(r.status).toBe(401); // handler still authenticates; the policy decision was recorded first
    expect(n()).toBe(before + 1);
  });
});

describe('T4b every legacy write is mediated by the agent (risk-tiered policy), same trace', () => {
  it('a low-risk class POST (create campaign): selection -> policy(cowork.mediate_write, class, payload) BEFORE the handler -> applied', async () => {
    const fd = new FormData(); fd.set('name', 'G-legacy-trace'); fd.set('api_token', 'sk-should-never-be-traced');
    await app.request('/admin/campaigns', { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, referer: 'http://localhost/admin/campaigns/new' }, body: fd });
    const last = db.prepare("SELECT trace_id FROM cowork_trace WHERE tenant_id = ? AND stage = 'policy' ORDER BY id DESC LIMIT 1").get(A) as { trace_id: string };
    const rows = db.prepare('SELECT stage, actor, data_json FROM cowork_trace WHERE trace_id = ? ORDER BY id').all(last.trace_id) as Array<{ stage: string; actor: string; data_json: string }>;
    expect(rows.map((r) => r.stage)).toEqual(['selection', 'policy', 'applied', 'db_commit']);
    expect(JSON.parse(rows[0]!.data_json).current_view).toBe('/admin/campaigns/new');
    const pol = JSON.parse(rows[1]!.data_json);
    expect(pol).toMatchObject({ tool: 'cowork.mediate_write', decision: 'mediated', class: 'own_records', risk: 'low', skill: 'legacy-write-policy', route: '/admin/campaigns' });
    expect(pol.payload).toEqual({ name: 'G-legacy-trace' }); // secret-named field redacted away
    expect(pol.diff[0]).toMatchObject({ entity: 'request', field: 'payload', before: null, after: { name: 'G-legacy-trace' } });
    expect(rows[1]!.data_json).not.toContain('sk-should-never-be-traced');
    expect(rows[1]!.actor).toBe('agent');
    db.prepare("DELETE FROM campaigns WHERE name = 'G-legacy-trace'").run();
  });
  it('COWORK_HITL_ROUTES escalates a low-risk route into the human-approval gate', async () => {
    process.env.COWORK_HITL_ROUTES = '^/admin/campaigns$';
    const fd = new FormData(); fd.set('name', 'G-escalated');
    const r = await app.request('/admin/campaigns', { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, accept: 'application/json' }, body: fd });
    delete process.env.COWORK_HITL_ROUTES;
    expect(r.status).toBe(202);
    expect(db.prepare("SELECT 1 FROM campaigns WHERE name = 'G-escalated'").get()).toBeNull();
  });
  it('a forged approval header on a non-gated write does not suppress mediation (kimi g4)', async () => {
    const policies = () => (db.prepare("SELECT COUNT(*) n FROM cowork_trace WHERE tenant_id = ? AND stage = 'policy'").get(A) as { n: number }).n;
    const before = policies();
    const fd = new FormData(); fd.set('name', 'G-forged-hdr');
    await app.request('/admin/campaigns', { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, 'x-cowork-approved': 'forged' }, body: fd });
    const last = db.prepare("SELECT trace_id FROM cowork_trace WHERE tenant_id = ? AND stage = 'policy' ORDER BY id DESC LIMIT 1").get(A) as { trace_id: string };
    const rows = db.prepare('SELECT stage, data_json FROM cowork_trace WHERE trace_id = ? ORDER BY id').all(last.trace_id) as Array<{ stage: string; data_json: string }>;
    expect(rows.map((r) => r.stage)).toEqual(['selection', 'policy', 'applied', 'db_commit']);
    expect(policies()).toBe(before + 1);
    expect(JSON.parse(rows[0]!.data_json).human_intent).toBe('POST /admin/campaigns');
    db.prepare("DELETE FROM campaigns WHERE name = 'G-forged-hdr'").run();
  });
  it('an UNMAPPED admin write (no named low-risk class) is caught by the HITL gate: 202 diff card, handler not run', async () => {
    expect(classifyWrite('POST', '/admin/webhooks')).toEqual({ tier: 'hitl', class: 'unmapped' });
    const before = (db.prepare('SELECT COUNT(*) n FROM webhooks').get() as { n: number }).n;
    const fd = new FormData(); fd.set('name', 'G-unmapped'); fd.set('url', 'https://example.com/hook');
    const r = await app.request('/admin/webhooks', { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, accept: 'application/json' }, body: fd });
    expect(r.status).toBe(202);
    const body = await r.json() as { ui_component: string; proposal: { status: string } };
    expect(body.ui_component).toBe('HITL_DIFF_CARD');
    expect(body.proposal.status).toBe('AWAITING_HUMAN_APPROVAL');
    expect((db.prepare('SELECT COUNT(*) n FROM webhooks').get() as { n: number }).n).toBe(before);
  });
  it('C19-87e21e webhook create/update/delete buttons: HITL card with the agent on, 503 with it off; row never changes', async () => {
    const id = Number(db.prepare("INSERT INTO webhooks (name, url, tenant_id) VALUES ('G-WH', 'https://example.com/h', ?)").run(A).lastInsertRowid);
    const row = () => db.prepare('SELECT name, url FROM webhooks WHERE id = ?').get(id) as { name: string; url: string } | null;
    const send = (path: string) => { const fd = new FormData(); fd.set('name', 'G-WH-EDIT'); fd.set('url', 'https://example.com/x'); return app.request(path, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, accept: 'application/json' }, body: fd }); };
    // C19-95226d: the test-delivery button (real external POST) is an outbound send -> gated too.
    for (const path of ['/admin/webhooks', `/admin/webhooks/${id}`, `/admin/webhooks/${id}/delete`, `/admin/api/webhooks/${id}/test`]) {
      const r = await send(path);
      expect(r.status, path).toBe(202);
      const body = await r.json() as { ui_component: string; proposal: { proposal_id: string; trace_id: string } };
      expect(body.ui_component).toBe('HITL_DIFF_CARD');
      // C19-37921e: the gate writes the chained audit (selection -> proposal with the same proposal_id), not just a log line.
      const stages = (db.prepare('SELECT stage, data_json FROM cowork_trace WHERE trace_id = ? ORDER BY id').all(body.proposal.trace_id) as Array<{ stage: string; data_json: string }>);
      expect(stages.map((x) => x.stage)).toEqual(['selection', 'proposal']);
      expect(JSON.parse(stages[1]!.data_json).proposal_id).toBe(body.proposal.proposal_id);
    }
    process.env.AGENT_ENABLED = 'false';
    try { for (const path of ['/admin/webhooks', `/admin/webhooks/${id}`, `/admin/webhooks/${id}/delete`, `/admin/api/webhooks/${id}/test`]) expect((await send(path)).status, path).toBe(503); }
    finally { delete process.env.AGENT_ENABLED; }
    expect(row()).toEqual({ name: 'G-WH', url: 'https://example.com/h' });
    db.prepare('DELETE FROM webhooks WHERE id = ?').run(id);
  });
  it('classifyWrite: gated -> hitl, named class -> mediated, unmapped -> hitl (fail-closed), uploads stay mediated', () => {
    expect(classifyWrite('POST', '/admin/review/1/send').tier).toBe('hitl');
    expect(classifyWrite('DELETE', '/admin/campaigns/1')).toEqual({ tier: 'hitl', class: 'http_mutation' });
    expect(classifyWrite('POST', '/admin/media/upload')).toEqual({ tier: 'mediated', class: 'upload' });
    expect(classifyWrite('POST', '/admin/settings/updates/apply')).toEqual({ tier: 'hitl', class: 'unmapped' });
    // kimi F2 review: credential/provider/backup/profile saves and privilege toggles fail closed to HITL.
    for (const p of ['/admin/settings/linkedin/app', '/admin/settings/llm-adapters/adapter', '/admin/settings/mcp', '/admin/settings/save', '/admin/email-configs', '/admin/backups/save', '/admin/profile', '/admin/settings/guard/save', '/admin/users/5/toggle', '/admin/api/users/5/test', '/admin/seo-settings/save', '/admin/grammar-config', '/admin/grammar-config/test', '/admin/websites', '/admin/websites/3', '/admin/api/knowledge/connectors', '/admin/api/twitch/4/clips/approve'])
      expect(classifyWrite('POST', p).tier, p).toBe('hitl');
    expect(classifyWrite('POST', '/admin/brand-new-route-nobody-mapped')).toEqual({ tier: 'hitl', class: 'unmapped' });
  });
});

describe('T4d Zero Blind Buttons ratchet over the real route table', () => {
  it('counts mediated only for named classes, unmapped panel writes as hitl_gated, blind <= baseline', () => {
    const p = Bun.spawnSync(['bun', 'scripts/cowork-ratchet.ts', '--classes'], { env: { ...process.env, AGENT_ENABLED: 'true' } });
    const out = p.stdout.toString();
    expect(p.exitCode).toBe(0);
    const line = out.split('\n').find((l) => l.startsWith('COWORK_RATCHET'))!;
    expect(line).toMatch(/^COWORK_RATCHET OK blind=0 /);
    const n = (k: string) => Number(line.match(new RegExp(` ${k}=(\\d+)`))![1]);
    expect(n('mediated')).toBeGreaterThan(0);
    expect(n('hitl_gated')).toBeGreaterThan(0);
    const perClass = [...out.matchAll(/^class ([a-z_]+)=(\d+)$/gm)].reduce((s, m) => s + Number(m[2]), 0);
    expect(perClass).toBe(n('mediated'));
    expect(out).toMatch(/^class hitl:unmapped=\d+$/m);
  }, 120_000);
});

describe('T4c draft/inbox actions are tenant-scoped by the data layer (kimi g4: no explicit tenant filter needed)', () => {
  it('under tenant A, B\'s draft and inbox item are invisible: preview 404, apply touches nothing', () => {
    const dB = Number(db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('G-DB', 'x', 'post', 'pending', ?)").run(B).lastInsertRowid);
    const iB = Number(db.prepare("INSERT INTO social_inbox_items (channel, account_id, external_item_id, item_type, content, status, tenant_id) VALUES ('instagram', 1, 'g4-iso-b', 'comment', 'hola', 'unread', ?)").run(B).lastInsertRowid);
    const ctx = { tenantId: A, userId: null, traceId: 't4c', actor: { username: 'gandalf-admin', role: 'admin' } };
    const code = (fn: () => unknown) => { try { fn(); return 'ok'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
    try {
      runWithTenantScope(A, () => {
        for (const n of ['draft.approve', 'draft.reject', 'draft.delete']) {
          const a = getAction(n)!;
          expect([n, code(() => a.preview({ ids: [dB] }, ctx))]).toEqual([n, 'not_found']);
          code(() => a.apply({ ids: [dB] }, ctx)); // approve throws 404; reject/delete match 0 rows
        }
        expect(code(() => getAction('social.reply')!.preview({ message_id: iB, text: 'x' }, ctx))).toBe('not_found');
        expect(code(() => getAction('social.reply')!.apply({ message_id: iB, text: 'x' }, ctx))).toBe('not_found');
        expect(code(() => getAction('publication.schedule')!.preview({ draft_id: dB, channel: 'blog', scheduled_at: '2030-01-01T00:00:00Z' }, ctx))).toBe('not_found');
      });
      expect(db.prepare('SELECT status, approved_by FROM drafts WHERE id = ?').get(dB)).toEqual({ status: 'pending', approved_by: null });
      expect((db.prepare('SELECT status FROM social_inbox_items WHERE id = ?').get(iB) as { status: string }).status).toBe('unread');
      expect(db.prepare('SELECT COUNT(*) n FROM social_replies WHERE inbox_item_id = ?').get(iB)).toEqual({ n: 0 });
    } finally {
      db.prepare('DELETE FROM drafts WHERE id = ?').run(dB);
      db.prepare('DELETE FROM social_inbox_items WHERE id = ?').run(iB);
    }
  });
});

describe('T2 selection + progressive skill loading', () => {
  it('view + trigger words pick campaign-adjust deterministically; other skills are not loaded', async () => {
    const metas = loadCoworkSkills();
    expect(metas.map((m) => m.name).sort()).toEqual(['campaign-adjust', 'content-draft', 'social-reply', 'tenant-admin']);
    const ch = await selectSkill({ selected_ids: ['1'], current_view: 'campaigns', human_intent: 'Pausá la campaña', constraints: {} }, metas);
    expect(ch.skill.name).toBe('campaign-adjust');
    expect(ch.method).toBe('view+trigger');
    expect(ch.considered).toEqual(['campaign-adjust']);
  });
  it('on a tie the small router model chooses among the view candidates only', async () => {
    const seen: string[] = [];
    const metas = loadCoworkSkills();
    const shared = metas.map((m) => ({ ...m, views: ['shared_view'] })); // two+ skills on one view -> tie
    const ch = await selectSkill({ selected_ids: ['1'], current_view: 'shared_view', human_intent: 'mejorá esto', constraints: {} }, shared,
      async (o) => { seen.push(String((o as { prompt: string }).prompt)); return { success: true, text: '{"skill":"content-draft"}', provider: 'test', model: 'slm' } as never; });
    expect(ch.method).toBe('slm');
    expect(ch.skill.name).toBe('content-draft');
    expect(ch.llm).toEqual({ feature: 'cowork_router', provider: 'test', model: 'slm' }); // provenance for the llm_call trace event
    expect(seen[0]).toContain('<untrusted_intent>');
  });
  it('no model available on a tie -> deterministic default, never a 500', async () => {
    const shared = loadCoworkSkills().map((m) => ({ ...m, views: ['shared_view'] }));
    const ch = await selectSkill({ selected_ids: ['1'], current_view: 'shared_view', human_intent: 'mejorá esto', constraints: {} }, shared,
      async () => ({ success: false, text: '', error: 'all providers down' }) as never);
    expect(ch.method).toBe('default');
  });
  it('the trace hash covers the timestamp (a different created_at gives a different link)', () => {
    const { appendTrace: at, verifyTraceChain: vc, chainHash } = require('./store');
    at({ trace_id: 'ts-chain', stage: 'selection', actor: 'human', data: { selected_ids: ['1'] } }, A, null);
    expect(vc(A).ok).toBe(true);
    const row = db.prepare('SELECT prev_hash, trace_id, stage, actor, user_id, data_json, created_at, hash, hash_v FROM cowork_trace WHERE tenant_id = ? ORDER BY id DESC LIMIT 1').get(A) as Record<string, any>;
    expect(row.hash_v).toBe(2);
    expect(chainHash(row.prev_hash, A, row.trace_id, row.stage, row.actor, row.user_id, row.data_json, row.created_at, 2)).toBe(row.hash);
    expect(chainHash(row.prev_hash, A, row.trace_id, row.stage, row.actor, row.user_id, row.data_json, '2000-01-01T00:00:00.000Z', 2)).not.toBe(row.hash);
  });
  it('requires_hitl is enforced: a skill that opts out of human approval is not loaded', () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = require('node:fs');
    const { join } = require('node:path');
    const dir = mkdtempSync(join(require('node:os').tmpdir(), 'skills-hitl-'));
    for (const [n, h] of [['with-hitl', 'true'], ['no-hitl', 'false']]) {
      mkdirSync(join(dir, n));
      writeFileSync(join(dir, n, 'SKILL.md'), `---\nname: ${n}\ndescription: test\nversion: 1.0.0\nviews: [v]\ntriggers: [x]\nrequires_hitl: ${h}\nallowed_mcp_tools: [campaign.update]\n---\n# ${n}\n`);
    }
    expect(loadCoworkSkills(dir).map((m) => m.name)).toEqual(['with-hitl']);
  });
  it('the planner output schema is the enum of the skill authorized tools', async () => {
    const skill = loadCoworkSkills().find((m) => m.name === 'campaign-adjust')!;
    let schema: unknown;
    await runWithTenantScope(A, () => planAction({ selected_ids: [String(campA)], current_view: 'campaigns', human_intent: 'pausá', constraints: {} }, skill,
      async (o) => { schema = (o as { schema: unknown }).schema; return { success: true, text: `{"action":"campaign.update","args":{"ids":[${campA}],"fields":{"status":"paused"}}}`, provider: 't', model: 'm' } as never; }));
    expect(JSON.stringify(schema)).toContain('"enum":["campaign.update","campaign.delete"]');
  });
  it('R2.9 datos_faltantes: planner output -> proposal + intent response; default []; non-array rejected', async () => {
    const skill = loadCoworkSkills().find((m) => m.name === 'campaign-adjust')!;
    const mk = (extra: string) => async () => ({ success: true, text: `{"action":"campaign.update","args":{"ids":[${campA}],"fields":{"status":"paused"}}${extra}}`, provider: 't', model: 'm' } as never);
    const intent = { selected_ids: [String(campA)], current_view: 'campaigns', human_intent: 'pausá', constraints: {} };
    const withDf = await runWithTenantScope(A, () => planAction(intent, skill, mk(',"datos_faltantes":["campaigns#999: sin presupuesto"]')));
    expect(withDf.datos_faltantes).toEqual(['campaigns#999: sin presupuesto']);
    const p = await runWithTenantScope(A, async () => propose(skill.name, skill.tools, withDf.action, withDf.args, { tenantId: A, userId: null, traceId: 'tdf1', selection: intent.selected_ids, datos_faltantes: withDf.datos_faltantes }));
    expect(p.datos_faltantes).toEqual(['campaigns#999: sin presupuesto']);
    expect(getProposal(p.proposal_id, A)!.datos_faltantes).toEqual(['campaigns#999: sin presupuesto']);
    const noDf = await runWithTenantScope(A, () => planAction(intent, skill, mk('')));
    expect(noDf.datos_faltantes).toBeUndefined();
    const { ProposalSchema } = require('./contracts');
    expect(ProposalSchema.safeParse({ ...p, datos_faltantes: 'x' }).success).toBe(false);
    const { datos_faltantes: _d, ...bare } = p;
    expect(ProposalSchema.parse(bare).datos_faltantes).toEqual([]);
  });
  it('triggers match at word start: desactivá is not activar, postergar is not posts', () => {
    const { triggerHit } = require('./skills');
    expect(triggerHit('activa la campana', 'activar')).toBe(true);
    expect(triggerHit('desactiva la campana', 'activar')).toBe(false);
    expect(triggerHit('postergar todo', 'posts')).toBe(false);
    expect(triggerHit('revisar los posts', 'posts')).toBe(true);
  });
  it('the planner reads the skill\'s allowed_mcp_resources (live state of the selected records) before proposing', async () => {
    const skill = loadCoworkSkills().find((m) => m.name === 'campaign-adjust')!;
    let prompt = '';
    // C19-d67be5: an UNSELECTED record of the same tenant must not reach the planner either.
    const campA2 = Number(db.prepare("INSERT INTO campaigns (name, status, tenant_id) VALUES ('G-A-UNSELECTED', 'active', ?)").run(A).lastInsertRowid);
    await runWithTenantScope(A, () => planAction({ selected_ids: [String(campA)], current_view: 'campaigns', human_intent: 'pausá', constraints: {} }, skill,
      async (o) => { prompt = String((o as { prompt: string }).prompt); return { success: true, text: `{"action":"campaign.update","args":{"ids":[${campA}],"fields":{"status":"paused"}}}`, provider: 't', model: 'm' } as never; }));
    expect(prompt).toContain('## Live state (MCP resources, read-only)');
    expect(prompt).toContain('project://state/campaigns');
    expect(prompt).toContain('"name":"G-A"');
    expect(prompt).not.toContain('G-A-UNSELECTED'); // unselected, same tenant
    expect(prompt).not.toContain('"name":"G-B"'); // other tenant
    expect(prompt).not.toContain(`"id":${campA2}`);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(campA2);
  });
  it('a tool outside the skill allowed list is denied (403) and traced', async () => {
    const r = await post('/admin/cowork/intent', intent([campA], 'pausar', 'test.noop', {}));
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe('tool_not_allowed');
  });
});

describe('T3 HITL brake: exact diff before any write', () => {
  let pid = '', trace = '', sha = '';
  it('intent -> proposal AWAITING_HUMAN_APPROVAL with exact before/after; DB untouched', async () => {
    const r = await post('/admin/cowork/intent', intent([campA], 'pausar la campaña', 'campaign.update', { ids: [campA], fields: { status: 'paused' } }));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.ui_component).toBe('HITL_DIFF_CARD');
    expect(j.proposal.status).toBe('AWAITING_HUMAN_APPROVAL');
    expect(j.proposal.diffs).toEqual([{ entity: 'campaigns', id: String(campA), field: 'status', before: 'active', after: 'paused' }]);
    expect(status(campA)).toBe('active');
    pid = j.proposal.proposal_id; trace = j.proposal.trace_id; sha = j.diff_sha256;
    expect(sha).toMatch(/^[a-f0-9]{64}$/);
  });
  it('confirm without explicit approved=true is refused', async () => {
    expect((await post(`/admin/cowork/proposals/${pid}/confirm`, { approved: true })).status).toBe(400);
    const wrong = await post(`/admin/cowork/proposals/${pid}/confirm`, { approved: true, diff_sha256: '0'.repeat(64) });
    expect(wrong.status).toBe(409);
    expect((await wrong.json()).code).toBe('diff_mismatch');
    expect(status(campA)).toBe('active');
  });
  it('confirm approved=true applies and returns the RFC 6902 patch; a second confirm is 409', async () => {
    const r = await post(`/admin/cowork/proposals/${pid}/confirm`, { approved: true, diff_sha256: sha });
    expect(r.status).toBe(200);
    expect((await r.json()).json_patch).toEqual([{ op: 'replace', path: `/campaigns/${campA}/status`, value: 'paused' }]);
    expect(status(campA)).toBe('paused');
    expect((await post(`/admin/cowork/proposals/${pid}/confirm`, { approved: true, diff_sha256: sha })).status).toBe(409);
  });
  it('stale diff (row changed after the proposal) -> 409, nothing overwritten', async () => {
    const j = await (await post('/admin/cowork/intent', intent([campA], 'archivar', 'campaign.update', { ids: [campA], fields: { status: 'archived' } }))).json();
    db.prepare("UPDATE campaigns SET status = 'completed' WHERE id = ?").run(campA);
    const r = await post(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm`, { approved: true, diff_sha256: j.diff_sha256 });
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe('stale_diff');
    expect(status(campA)).toBe('completed');
  });
  it('another tenant\'s record cannot be proposed (404) and stays intact', async () => {
    const r = await post('/admin/cowork/intent', intent([campB], 'pausar', 'campaign.update', { ids: [campB], fields: { status: 'paused' } }));
    expect(r.status).toBe(404);
    expect(status(campB)).toBe('active');
  });
  it('reject closes the proposal without writing', async () => {
    db.prepare("UPDATE campaigns SET status = 'active' WHERE id = ?").run(campA);
    const j = await (await post('/admin/cowork/intent', intent([campA], 'borrar', 'campaign.delete', { ids: [campA] }))).json();
    expect(j.proposal.diffs[0].field).toBe('*');
    expect((await post(`/admin/cowork/proposals/${j.proposal.proposal_id}/reject`, {})).status).toBe(200);
    expect(status(campA)).toBe('active');
  });
  it('confirmar_propuesta_hitl(approved=false) -> CANCELLED_BY_HUMAN, DB unchanged (R3.5, C19-5ccce4)', async () => {
    const j = await (await post('/admin/cowork/intent', intent([campA], 'pausar', 'campaign.update', { ids: [campA], fields: { status: 'paused' } }))).json();
    const r = await post(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm`, { approved: false, diff_sha256: j.diff_sha256 });
    expect(r.status).toBe(200);
    expect((await r.json()).status).toBe('CANCELLED_BY_HUMAN');
    expect(status(campA)).toBe('active');
    const { confirm } = await import('./engine');
    const j2 = await (await post('/admin/cowork/intent', intent([campA], 'pausar', 'campaign.update', { ids: [campA], fields: { status: 'paused' } }))).json();
    const out = runWithTenantScope(A, () => confirm(j2.proposal.proposal_id, false, { tenantId: A, userId: null, traceId: j2.proposal.trace_id } as never, (fn) => fn()));
    expect(out.proposal.status).toBe('CANCELLED_BY_HUMAN');
    expect(out.patch).toEqual([]);
    expect(status(campA)).toBe('active');
  });

  describe('T4 end-to-end trace', () => {
    it('selection -> skill -> proposal -> approval -> applied, hash chain intact, append-only', async () => {
      const r = await app.request(`/admin/cowork/trace/${trace}`, { headers: { Cookie: cookie } });
      expect(r.status).toBe(200);
      const j = await r.json();
      expect(j.events.map((e: { stage: string }) => e.stage)).toEqual(['selection', 'skill', 'proposal', 'approval', 'applied', 'db_commit']);
      expect(j.events.at(-1).data.db_commit_hash).toMatch(/^[a-f0-9]{64}$/);
      expect(j.events[0].data.selected_ids).toEqual([String(campA)]);
      expect(j.events[1].data.skill).toBe('campaign-adjust');
      expect(j.chain.ok).toBe(true);
      expect(() => db.prepare('UPDATE cowork_trace SET stage = ? WHERE trace_id = ?').run('x', trace)).toThrow();
      expect(() => db.prepare('DELETE FROM cowork_trace WHERE trace_id = ?').run(trace)).toThrow();
    });
  });
});

describe('skill anatomy (consigna §4.1)', () => {
  it('every runtime skill declares views, triggers, tools, allowed_mcp_resources and requires_hitl', () => {
    for (const m of loadCoworkSkills()) {
      expect(m.views.length).toBeGreaterThan(0);
      expect(m.triggers.length).toBeGreaterThan(0);
      expect(m.tools.length).toBeGreaterThan(0);
      expect(m.resources.every((r) => r.startsWith('project://state/'))).toBe(true);
      expect(m.resources.length).toBeGreaterThan(0);
      expect(m.requiresHitl).toBe(true);
      const body = m.bodyLoader();
      for (const sec of ['## Preconditions', '## Rules', '## Output', '## Validation']) expect(body).toContain(sec);
    }
  });
});
