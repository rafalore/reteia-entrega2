// Exam rehearsal T3: MCP create_draft / schedule_post only PROPOSE; a human approves from /admin/cowork.
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createSession } from '../auth';
import { db } from '../db';
import { app } from '../index';
import { createMcpServer } from '../mcp/server';

const KEY = 'test-mcp-queue-key';
let cookie = '', csrf = '';
const rpc = (method: string, params: unknown) => createMcpServer({ apiKey: KEY }).request(new Request('http://localhost/streamable', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}`, Host: 'localhost' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
}));

beforeAll(async () => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) process.env.PANEL_ENCRYPTION_KEY = ('test-encryption-key-' + '32chars-long!!');
  // owner (id 1, no tenant) sees owner-scope MCP proposals
  db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'queue-owner', 'hash', 'JBSWY3DPEHPK3PXP', 'admin', NULL) ON CONFLICT(id) DO NOTHING").run();
  db.prepare("UPDATE users SET tenant_id = NULL, totp_secret = 'JBSWY3DPEHPK3PXP' WHERE id = 1").run();
  const { getRoleByName } = await import('../rbac');
  const r = getRoleByName('admin'); if (r) db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (1, ?)').run(r.id);
  const s = await createSession(db.prepare('SELECT * FROM users WHERE id = 1').get() as never);
  cookie = `session=${s.session}; csrf_token=${s.csrf}`; csrf = s.csrf;
});
afterAll(() => { db.prepare("DELETE FROM drafts WHERE title = 'MCP-QUEUE-DRAFT'").run(); });

describe('MCP writes are proposals; humans approve them from the queue', () => {
  it('create_draft inserts nothing and returns AWAITING_HUMAN_APPROVAL', async () => {
    const j = await (await rpc('tools/call', { name: 'create_draft', arguments: { title: 'MCP-QUEUE-DRAFT', content: 'hola', content_type: 'post' } })).json();
    expect(JSON.stringify(j.result)).toContain('AWAITING_HUMAN_APPROVAL');
    expect(db.prepare("SELECT 1 FROM drafts WHERE title = 'MCP-QUEUE-DRAFT'").get()).toBeNull();
  });
  it('the queue page lists it; Aprobar (bound to the diff hash) creates the draft once', async () => {
    const page = await app.request('/admin/cowork', { headers: { Cookie: cookie } });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('MCP-QUEUE-DRAFT');
    const card = html.slice(html.lastIndexOf('<section class="card" data-proposal=', html.indexOf('MCP-QUEUE-DRAFT')));
    const pid = card.match(/HITL-[A-F0-9]{12}/)![0];
    const sha = card.match(/name="diff_sha256" value="([a-f0-9]{64})"/)![1]!;
    const fd = new FormData(); fd.set('diff_sha256', sha);
    const ok = await app.request(`/admin/cowork/proposals/${pid}/confirm-form`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf }, body: fd, redirect: 'manual' });
    expect(ok.status).toBe(302);
    expect((db.prepare("SELECT COUNT(*) n FROM drafts WHERE title = 'MCP-QUEUE-DRAFT'").get() as { n: number }).n).toBe(1);
  });
  it('MCP social_reply has no auto_approve: the argument is rejected and no reply is approved or even created', async () => {
    const item = Number(db.prepare("INSERT INTO social_inbox_items (channel, account_id, external_item_id, item_type, content, status, tenant_id) VALUES ('instagram', 1, 'queue-auto-1', 'comment', 'hola', 'unread', 'default')").run().lastInsertRowid);
    const res = await (await rpc('tools/call', { name: 'social_reply', arguments: { platform: 'instagram', target_id: String(item), text: 'auto?', auto_approve: true } })).json() as { error?: unknown; result?: { isError?: boolean; content?: Array<{ text: string }> } };
    // C19-4da799: the strict schema REJECTS the unknown argument (JSON-RPC error or isError result naming it).
    const rejected = res.error !== undefined || res.result?.isError === true;
    expect(rejected).toBe(true);
    expect(JSON.stringify(res)).toMatch(/auto_approve|unrecognized|Unrecognized|inv[aá]lid/i);
    const row = db.prepare('SELECT status FROM social_replies WHERE inbox_item_id = ?').get(item) as { status: string } | null;
    expect(row ?? null).toBeNull();
    db.prepare('DELETE FROM social_replies WHERE inbox_item_id = ?').run(item);
    db.prepare('DELETE FROM social_inbox_items WHERE id = ?').run(item);
  });
});
