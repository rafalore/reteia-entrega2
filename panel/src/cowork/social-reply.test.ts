// GNORM CW6: skill social-reply -> typed action social.reply (queued as pending_approval, HITL first).
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createUser, createSession } from '../auth';
import { db } from '../db';
import { app } from '../index';

const T = 'social-t';
let cookie = '', csrf = '', item = 0;
const post = (path: string, body: unknown) => app.request(path, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' }, body: JSON.stringify(body) });

beforeAll(async () => {
  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?) ON CONFLICT(slug) DO NOTHING').run(T, T, T);
  const u = await createUser('social-admin', 'TestPass1234!!!', 'admin', undefined, true, T);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run('JBSWY3DPEHPK3PXP', u.id);
  const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id) as never);
  cookie = `session=${s.session}; csrf_token=${s.csrf}`; csrf = s.csrf;
  item = Number(db.prepare("INSERT INTO social_inbox_items (channel, account_id, external_item_id, item_type, content, status, tenant_id) VALUES ('instagram', 1, 'cw-social-1', 'comment', '¿Tienen soporte técnico?', 'unread', ?)").run(T).lastInsertRowid);
});
afterAll(() => {
  db.prepare('DELETE FROM social_replies WHERE inbox_item_id = ?').run(item);
  db.prepare('DELETE FROM social_inbox_items WHERE id = ?').run(item);
  db.prepare("DELETE FROM users WHERE username = 'social-admin'").run();
});

describe('social.reply (skill social-reply)', () => {
  it('view social_inbox + reply intent loads social-reply; the reply is only proposed; approval queues it', async () => {
    const r = await post('/admin/cowork/intent', {
      intent: { selected_ids: [String(item)], current_view: 'social_inbox', human_intent: 'responder que sí, por WhatsApp' },
      action: 'social.reply', args: { message_id: item, text: 'Sí, tenemos soporte técnico por WhatsApp.' },
    });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.proposal.skill).toBe('social-reply');
    expect(j.proposal.diffs.map((d: { field: string }) => d.field)).toEqual(['status', 'reply_text']);
    expect(db.prepare('SELECT COUNT(*) n FROM social_replies WHERE inbox_item_id = ?').get(item)).toEqual({ n: 0 });
    const ok = await post(`/admin/cowork/proposals/${j.proposal.proposal_id}/confirm`, { approved: true, diff_sha256: j.diff_sha256 });
    expect(ok.status).toBe(200);
    const row = db.prepare('SELECT status, text FROM social_replies WHERE inbox_item_id = ?').get(item) as { status: string; text: string };
    expect(row).toEqual({ status: 'pending_approval', text: 'Sí, tenemos soporte técnico por WhatsApp.' });
    expect((db.prepare('SELECT status FROM social_inbox_items WHERE id = ?').get(item) as { status: string }).status).toBe('pending_approval');
  });
  it('a reply to a message the operator did not select is refused (403 outside_selection)', async () => {
    const r = await post('/admin/cowork/intent', {
      intent: { selected_ids: ['999999'], current_view: 'social_inbox', human_intent: 'responder' },
      action: 'social.reply', args: { message_id: item, text: 'x' },
    });
    expect(r.status).toBe(403);
  });
});
