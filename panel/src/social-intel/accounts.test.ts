/**
 * accounts.test.ts - Unit and integration tests for unified social account management.
 *
 * Exercises account normalization, health check logging, token refresh, social inbox
 * CRUD, and calendar aggregation across Bluesky, Twitter, LinkedIn, and YouTube.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';

beforeAll(() => {
  // Provide minimum-length encryption and session secrets for tests.
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db } from '../db';
import {
  listAllAccounts,
  getAccountHealth,
  refreshAccountIfNeeded,
  checkAllAccountsHealth,
} from './accounts';
import {
  createBlueskyAccount,
  createTwitterAccount,
  createLinkedInAccount,
  createYoutubeAccount,
  createSocialInboxItem,
  getSocialInboxItems,
  markSocialInboxItemStatus,
  countUnreadSocialInboxItems,
  createAccountHealthLog,
  getLatestAccountHealthLog,
  getAccountHealthLogs,
} from '../db';
import { getCalendarItems } from './calendar';

/**
 * Unified Social Accounts - Tests the social account abstraction layer.
 *
 * Verifies that accounts from different channels are normalized, health checks
 * are logged, token refresh behaves per network, and inactive accounts are handled.
 */
describe('Unified Social Accounts', () => {
  beforeEach(() => {
    // Clear all tables that may be touched by account, inbox, or calendar tests.
    db.prepare('DELETE FROM social_inbox_items').run();
    db.prepare('DELETE FROM account_health_logs').run();
    db.prepare('DELETE FROM publications').run();
    db.prepare('DELETE FROM drafts').run();
    db.prepare('DELETE FROM bluesky_accounts').run();
    db.prepare('DELETE FROM twitter_accounts').run();
    db.prepare('DELETE FROM linkedin_accounts').run();
    db.prepare('DELETE FROM youtube_accounts').run();
    db.prepare('DELETE FROM google_business_accounts').run();
    // Every source listAllAccounts() reads (rows leaked by other test files would change the counts).
    try { db.prepare('DELETE FROM facebook_accounts').run(); } catch { /* table absent */ }
    try { db.prepare('DELETE FROM instagram_accounts').run(); } catch { /* table absent */ }
    try { db.prepare('DELETE FROM mastodon_accounts').run(); } catch { /* table absent */ }
    try { db.prepare('DELETE FROM pinterest_accounts').run(); } catch { /* table absent */ }
    try { db.prepare('DELETE FROM threads_accounts').run(); } catch { /* table absent */ }
    try { db.prepare('DELETE FROM tiktok_accounts').run(); } catch { /* table absent */ }
  });

  it('normaliza cuentas de múltiples redes', () => {
    createBlueskyAccount({ handle: 'comway.bsky.social', did: 'did:abc', accessToken: 'token', status: 'active' });
    createTwitterAccount('Comway', 'comway', 'access-token', 'refresh-token', new Date(Date.now() + 86400000).toISOString());
    createLinkedInAccount('Comway Personal', 'personal', 'linkedin-id-1', 'https://linkedin.com/in/comway');
    createYoutubeAccount({ name: 'Comway YouTube', channelId: 'UC123', channelTitle: 'Comway', accessToken: 'token', status: 'active' });

    const accounts = listAllAccounts();
    expect(accounts.length).toBe(4);

    const bluesky = accounts.find(a => a.channel === 'bluesky');
    expect(bluesky).toBeTruthy();
    expect(bluesky?.handle).toBe('comway.bsky.social');
    expect(bluesky?.profile_url).toContain('bsky.app/profile');

    const twitter = accounts.find(a => a.channel === 'twitter');
    expect(twitter).toBeTruthy();
    expect(twitter?.status).toBe('active');

    const linkedin = accounts.find(a => a.channel === 'linkedin_personal');
    expect(linkedin).toBeTruthy();
    expect(linkedin?.name).toBe('Comway Personal');

    const youtube = accounts.find(a => a.channel === 'youtube');
    expect(youtube).toBeTruthy();
    expect(youtube?.name).toBe('Comway YouTube');
    expect(youtube?.profile_url).toContain('youtube.com/channel/UC123');
  });

  it('health check logging guarda y recupera logs', () => {
    createLinkedInAccount('Health Test', 'personal', 'id-1', 'https://linkedin.com', 'access-token', 'refresh-token', new Date(Date.now() + 172800000).toISOString(), 'w_member_social');
    const accounts = listAllAccounts();
    const account = accounts.find(a => a.channel === 'linkedin_personal')!;

    const log = createAccountHealthLog({
      channel: account.channel,
      accountId: account.account_id,
      status: 'ok',
      scopes: ['w_member_social'],
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    });

    expect(log.channel).toBe('linkedin_personal');
    expect(log.status).toBe('ok');

    const latest = getLatestAccountHealthLog(account.channel, account.account_id);
    expect(latest).toBeTruthy();
    expect(latest?.status).toBe('ok');

    const health = getAccountHealth(account.channel, account.account_id);
    expect(health.status).toBe('ok');
    expect(health.token_valid).toBe(true);
    expect(health.scopes).toContain('w_member_social');
  });

  it('checkAllAccountsHealth recorre cuentas activas', async () => {
    createBlueskyAccount({ handle: 'active.bsky.social', did: 'did:active', accessToken: 'token', status: 'active' });
    createBlueskyAccount({ handle: 'inactive.bsky.social', did: 'did:inactive', accessToken: 'token', status: 'inactive' });

    const result = await checkAllAccountsHealth();
    expect(result.checked).toBe(2);

    const logs = getAccountHealthLogs();
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(logs.some(l => l.status === 'inactive')).toBe(true);
  });

  it('refreshAccountIfNeeded devuelve mensaje para redes sin refresh automático', async () => {
    createBlueskyAccount({ handle: 'norefresh.bsky.social', did: 'did:norefresh', accessToken: 'token', status: 'active' });
    const account = listAllAccounts().find(a => a.channel === 'bluesky' && a.handle === 'norefresh.bsky.social')!;

    const result = await refreshAccountIfNeeded(account.channel, account.account_id);
    expect(result.success).toBe(true);
    expect(result.message).toContain('no implementado');
  });

  it('refreshAccountIfNeeded refresca token de YouTube', async () => {
    // Mock the OAuth token refresh endpoint for YouTube.
    const originalFetch = global.fetch;
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ access_token: 'new-yt-token', expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    createYoutubeAccount({
      name: 'YT Refresh',
      accessToken: 'old-token',
      refreshToken: 'refresh-token',
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      status: 'active',
    });
    const account = listAllAccounts().find(a => a.channel === 'youtube')!;

    const result = await refreshAccountIfNeeded(account.channel, account.account_id);
    expect(result.success).toBe(true);
    expect(result.message).toContain('YouTube token refrescado');

    global.fetch = originalFetch;
  });
});

/**
 * Social Inbox CRUD - Tests creation and deduplication of inbox items.
 *
 * Verifies that social inbox items can be created, filtered by channel/status,
 * marked as read, and deduplicated by their external item id.
 */
describe('Social Inbox CRUD', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM social_inbox_items').run();
  });

  it('crea, lista y actualiza items de inbox', () => {
    const item = createSocialInboxItem({
      channel: 'bluesky',
      account_id: 1,
      external_item_id: 'reply-1',
      item_type: 'comment',
      author_name: 'Usuario',
      author_handle: 'usuario.bsky.social',
      content: 'Muy buen post',
      url: 'https://bsky.app/profile/comway/post/1',
      status: 'unread',
      replied_with_publication_id: null,
      raw_json: '{}',
      sentiment: null,
      priority: null,
      suggested_reply: null,
    });

    expect(item.id).toBeGreaterThan(0);
    expect(item.status).toBe('unread');

    const items = getSocialInboxItems({ channel: 'bluesky' });
    expect(items.length).toBe(1);

    markSocialInboxItemStatus(item.id, 'read');
    const updated = getSocialInboxItems({ status: 'read' });
    expect(updated.length).toBe(1);

    const unread = countUnreadSocialInboxItems('bluesky');
    expect(unread).toBe(0);
  });

  it('evita duplicados por external_item_id', () => {
    createSocialInboxItem({
      channel: 'twitter',
      account_id: 2,
      external_item_id: 'mention-1',
      item_type: 'mention',
      author_name: 'Usuario',
      author_handle: 'usuario',
      content: 'Primera versión',
      url: 'https://x.com/usuario/status/1',
      status: 'unread',
      replied_with_publication_id: null,
      raw_json: '{}',
      sentiment: null,
      priority: null,
      suggested_reply: null,
    });

    createSocialInboxItem({
      channel: 'twitter',
      account_id: 2,
      external_item_id: 'mention-1',
      item_type: 'mention',
      author_name: 'Usuario',
      author_handle: 'usuario',
      content: 'Segunda versión',
      url: 'https://x.com/usuario/status/1',
      status: 'unread',
      replied_with_publication_id: null,
      raw_json: '{}',
      sentiment: null,
      priority: null,
      suggested_reply: null,
    });

    const items = getSocialInboxItems({ channel: 'twitter' });
    expect(items.length).toBe(1);
    expect(items[0].content).toBe('Segunda versión');
  });
});

/**
 * Social Calendar - Tests calendar aggregation.
 *
 * Verifies that published and scheduled publications are merged and that
 * date-range filtering returns the expected items.
 */
describe('Social Calendar', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM publications').run();
    db.prepare('DELETE FROM drafts').run();
  });

  it('combina publicaciones programadas y publicadas', () => {
    const draft = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)
    `).run('Draft calendario', 'Contenido', 'post', 'approved');
    const draftId = Number(draft.lastInsertRowid);

    const now = new Date();
    const yesterday = new Date(now.getTime() - 86400000).toISOString();
    const tomorrow = new Date(now.getTime() + 86400000).toISOString();

    db.prepare(`
      INSERT INTO publications (draft_id, channel, status, published_at, scheduled_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(draftId, 'linkedin_personal', 'success', yesterday, null);

    db.prepare(`
      INSERT INTO publications (draft_id, channel, status, published_at, scheduled_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(draftId, 'twitter', 'pending', null, tomorrow);

    const items = getCalendarItems();
    expect(items.length).toBe(2);

    const published = items.find(i => i.type === 'published');
    expect(published).toBeTruthy();
    expect(published?.channel).toBe('linkedin_personal');

    const scheduled = items.find(i => i.type === 'scheduled');
    expect(scheduled).toBeTruthy();
    expect(scheduled?.channel).toBe('twitter');

    const ranged = getCalendarItems(
      new Date(now.getTime() - 172800000).toISOString(),
      new Date(now.getTime() + 172800000).toISOString()
    );
    expect(ranged.length).toBe(2);
  });
});
