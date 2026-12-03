/**
 * ad-comments.test.ts - Tests for ad comment synchronization and replies.
 *
 * Validates fetching comments from Meta and LinkedIn (via mock adapters),
 * syncing them into the local database and unified inbox, replying to
 * comments, importing comments from CSV, and cascading deletion.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';

/**
 * beforeAll - Ensure encryption and session secrets are set for tests.
 *
 * Ad account and comment helpers rely on encryption utilities that need a key
 * of at least 16 bytes; this guard avoids runtime failures.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import {
  db,
  createAdAccount,
  deleteAdAccount,
  getAdAccountById,
  getAdAccounts,
  getAdComments,
  getAdCommentById,
  countAdCommentsByStatus,
  getSocialInboxItems,
} from './db';
import {
  fetchAdComments,
  syncAdComments,
  replyToAdComment,
  importAdCommentsCsv,
  parseAdCommentsCsv,
  metaAdsMockAdapter,
  linkedInAdsMockAdapter,
  type AdCommentsAdapter,
  type FetchedAdComment,
} from './ad-comments';

/**
 * Ad Comments Sync - Tests for the ad comment import and reply flow.
 *
 * Covers mock adapter fetching, sync-to-inbox unification, reply status
 * updates, CSV import with and without headers, custom adapter overrides,
 * and cascading account deletion.
 */
describe('Ad Comments Sync', () => {
  beforeEach(() => {
    // Reset ad comments, accounts, and inbox items created by these tests.
    db.prepare('DELETE FROM ad_comments').run();
    db.prepare('DELETE FROM ad_accounts').run();
    db.prepare("DELETE FROM social_inbox_items WHERE channel IN ('meta_ads', 'linkedin_ads')").run();
  });

  it('crea y recupera cuentas de ads', () => {
    const account = createAdAccount({
      channel: 'meta_ads',
      adAccountId: 'act_123456',
      networkAccountId: 'biz_123',
      accessToken: 'EAA_test_token',
      status: 'active',
      createdBy: null,
    });

    expect(account.id).toBeGreaterThan(0);
    expect(account.channel).toBe('meta_ads');
    expect(account.ad_account_id).toBe('act_123456');
    expect(account.access_token).toBe('EAA_test_token');

    const fetched = getAdAccountById(account.id);
    expect(fetched).toBeDefined();
    expect(fetched?.access_token).toBe('EAA_test_token');

    const all = getAdAccounts();
    expect(all.length).toBe(1);
  });

  it('usa el adapter mock de Meta para traer comentarios', async () => {
    const account = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_meta_1', accessToken: 'token' });
    // useMock selects the bundled Meta mock adapter instead of live Graph API.
    const result = await fetchAdComments(account, { useMock: true });
    expect(result.error).toBeUndefined();
    expect(result.comments.length).toBeGreaterThan(0);
    expect(result.comments[0].external_comment_id).toContain('meta_mock');
  });

  it('usa el adapter mock de LinkedIn para traer comentarios', async () => {
    const account = createAdAccount({ channel: 'linkedin_ads', adAccountId: '12345', accessToken: 'token' });
    // useMock selects the bundled LinkedIn mock adapter instead of live API.
    const result = await fetchAdComments(account, { useMock: true });
    expect(result.error).toBeUndefined();
    expect(result.comments.length).toBeGreaterThan(0);
    expect(result.comments[0].external_comment_id).toContain('li_mock');
  });

  it('syncAdComments guarda comentarios y los unifica al social inbox', async () => {
    const account = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_meta_1', accessToken: 'token' });
    const results = await syncAdComments({ useMock: true });
    expect(results.length).toBe(1);
    expect(results[0].saved).toBeGreaterThan(0);

    const comments = getAdComments({ adAccountId: account.id });
    expect(comments.length).toBe(results[0].saved);

    // Comments fetched from ad accounts are mirrored into the unified inbox.
    const inbox = getSocialInboxItems({ channel: 'meta_ads' });
    expect(inbox.length).toBe(comments.length);
  });

  it('replyToAdComment marca el comentario como respondido', async () => {
    const account = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_meta_1', accessToken: 'token' });
    await syncAdComments({ useMock: true });

    const comment = getAdComments({ adAccountId: account.id })[0];
    const result = await replyToAdComment(account.channel, account.id, comment.id, 'Gracias por tu consulta', { useMock: true });
    expect(result.success).toBe(true);

    const updated = getAdCommentById(comment.id);
    expect(updated?.status).toBe('replied');
    expect(updated?.replied_text).toBe('Gracias por tu consulta');
    expect(updated?.replied_at).toBeTruthy();
  });

  it('importa comentarios desde CSV', () => {
    const account = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_csv', accessToken: 'token' });
    // CSV fixture with the expected header and two comment rows.
    const csv = `external_comment_id,ad_id,post_id,author_name,author_id,message,parent_id
csv_1,ad1,post1,Juan,j123,¿Tienen stock?,
csv_2,ad1,post1,Ana,a456,Quiero más info,`;

    const result = importAdCommentsCsv(csv, account.id);
    expect(result.saved).toBe(2);
    expect(result.errors.length).toBe(0);

    const comments = getAdComments({ adAccountId: account.id });
    expect(comments.length).toBe(2);

    const counts = countAdCommentsByStatus(account.id);
    expect(counts.all).toBe(2);

    const inbox = getSocialInboxItems({ channel: 'meta_ads' });
    expect(inbox.length).toBe(2);
  });

  it('parseAdCommentsCsv soporta CSV sin header', () => {
    // Single-row CSV without a header; the parser falls back to positional parsing.
    const csv = `c1,ad1,post1,Juan,j123,Hola,`;
    const rows = parseAdCommentsCsv(csv);
    expect(rows.length).toBe(1);
    expect(rows[0].external_comment_id).toBe('c1');
    expect(rows[0].message).toBe('Hola');
  });

  it('los adapters personalizados sobrescriben el default', async () => {
    const account = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_custom', accessToken: 'token' });
    // A custom adapter supplied via options overrides the default mock/live logic.
    const customAdapter: AdCommentsAdapter = {
      channel: 'meta_ads',
      async fetchComments() {
        return {
          comments: [
            { external_comment_id: 'custom_1', message: 'Mensaje custom' },
          ],
        };
      },
      async replyToComment() {
        return { success: true, remote_reply_id: 'reply_custom' };
      },
    };

    const result = await fetchAdComments(account, { customAdapter });
    expect(result.comments.length).toBe(1);
    expect(result.comments[0].external_comment_id).toBe('custom_1');

    await syncAdComments({ customAdapter });
    const comments = getAdComments({ adAccountId: account.id });
    expect(comments.length).toBe(1);
    expect(comments[0].message).toBe('Mensaje custom');
  });

  it('elimina cuenta de ads y sus comentarios en cascada', () => {
    const account = createAdAccount({ channel: 'meta_ads', adAccountId: 'act_delete', accessToken: 'token' });
    importAdCommentsCsv('external_comment_id,message\nc1,Hola', account.id);
    expect(getAdComments({ adAccountId: account.id }).length).toBe(1);

    // Deleting the ad account must also remove its associated comments.
    deleteAdAccount(account.id);
    expect(getAdAccountById(account.id)).toBeNull();
    expect(getAdComments({ adAccountId: account.id }).length).toBe(0);
  });
});
