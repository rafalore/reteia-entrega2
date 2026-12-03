/**
 * advocacy.test.ts - Tests employee-advocacy campaign lifecycle
 *
 * Covers creation, listing, status changes and archiving of advocacy
 * campaigns, scheduling and publishing of employee shares, AI-driven
 * variant generation, and leaderboard aggregation. The LLM module is
 * mocked so variant suggestions return deterministic JSON.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { db } from './db';
import * as advocacy from './advocacy';
import {
  createAdvocacyCampaign,
  getAdvocacyCampaignById,
  createAdvocacyShare,
  listAdvocacyShares,
  getAdvocacyLeaderboard,
} from './db';
import type { User, Draft } from './db';

// Mock the LLM module so advocacy variant suggestions return deterministic JSON.
mock.module('./llm', () => ({
  generateContent: async () => ({
    success: true,
    text: JSON.stringify([
      { network: 'linkedin_personal', content: 'Variante LinkedIn de prueba', engagementEstimate: 75 },
      { network: 'twitter', content: 'Variante X de prueba', engagementEstimate: 60 },
    ]),
  }),
  buildSystemPrompt: (content: string) => content || 'Sos un asistente de prueba.',
}));

// Restore the real LLM module after all advocacy tests finish.
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

/**
 * createTestUser - Insert a minimal user row for advocacy tests.
 *
 * @param role - Role to assign; defaults to 'advocate'.
 * @returns The inserted user record.
 */
function createTestUser(role: User['role'] = 'advocate'): User {
  const result = db.prepare(`
    INSERT INTO users (username, password_hash, totp_secret, role)
    VALUES (?, ?, ?, ?)
  `).run(`advtest_${Date.now()}_${Math.random().toString(36).slice(2)}`, 'hash', 'PENDING_SETUP', role);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid) as User;
}

/**
 * createTestDraft - Insert an approved post draft to use as campaign source.
 *
 * @returns The inserted draft record.
 */
function createTestDraft(): Draft {
  const result = db.prepare(`
    INSERT INTO drafts (title, content, content_type, category, country, status)
    VALUES (?, ?, 'post', 'test', 'both', 'approved')
  `).run('Borrador advocacy', 'Contenido base para advocacy');
  return db.prepare('SELECT * FROM drafts WHERE id = ?').get(result.lastInsertRowid) as Draft;
}

/**
 * Employee Advocacy - Campaigns, shares, variants and leaderboard.
 */
describe('Employee Advocacy', () => {
  beforeEach(() => {
    db.exec('DELETE FROM advocacy_shares');
    db.exec('DELETE FROM advocacy_campaigns');
    db.exec("DELETE FROM users WHERE username LIKE 'advtest_%'");
    db.exec("DELETE FROM drafts WHERE title = 'Borrador advocacy'");
  });

  afterEach(() => {
    db.exec('DELETE FROM advocacy_shares');
    db.exec('DELETE FROM advocacy_campaigns');
    db.exec("DELETE FROM users WHERE username LIKE 'advtest_%'");
    db.exec("DELETE FROM drafts WHERE title = 'Borrador advocacy'");
  });

  // Verifies that a campaign is created linked to a draft and can be fetched back.
  it('crea y recupera una campaña de advocacy', () => {
    const draft = createTestDraft();
    const campaign = createAdvocacyCampaign({
      name: 'Campaña Advocacy Test',
      draftId: draft.id,
      instructions: 'Compartí con hashtag #reteia',
      rewards: '100 puntos',
    });

    expect(campaign.id).toBeGreaterThan(0);
    expect(campaign.name).toBe('Campaña Advocacy Test');
    expect(campaign.status).toBe('active');

    const fetched = getAdvocacyCampaignById(campaign.id);
    expect(fetched).not.toBeUndefined();
    expect(fetched?.draft_id).toBe(draft.id);
  });

  // Verifies the active/archived filter and share-count aggregation in listings.
  it('lista campañas activas y cuenta shares', () => {
    const c1 = createAdvocacyCampaign({ name: 'Campaña A' });
    createAdvocacyCampaign({ name: 'Campaña B' });
    createAdvocacyCampaign({ name: 'Campaña C', status: 'archived' });

    const active = advocacy.listAdvocacyCampaigns(false);
    expect(active.some(c => c.id === c1.id)).toBe(true);
    expect(active.some(c => c.name === 'Campaña C')).toBe(false);

    const all = advocacy.listAdvocacyCampaigns(true);
    expect(all.some(c => c.name === 'Campaña C')).toBe(true);
  });

  // Verifies pause and archive transitions update campaign status.
  it('actualiza estado de campaña', () => {
    const campaign = createAdvocacyCampaign({ name: 'Campaña pausable' });
    advocacy.updateAdvocacyCampaignStatus(campaign.id, 'paused');
    const updated = getAdvocacyCampaignById(campaign.id);
    expect(updated?.status).toBe('paused');

    advocacy.archiveAdvocacyCampaign(campaign.id);
    const archived = getAdvocacyCampaignById(campaign.id);
    expect(archived?.status).toBe('archived');
  });

  // Verifies scheduling a share attaches it to the campaign, user and account.
  it('agenda un share para un empleado', () => {
    const user = createTestUser('advocate');
    const draft = createTestDraft();
    const campaign = createAdvocacyCampaign({ name: 'Campaña shareable', draftId: draft.id });

    // Minimal account record mimicking an active LinkedIn personal account.
    const account = {
      id: 1,
      channel: 'linkedin_personal' as const,
      account_id: 1,
      name: 'Usuario LinkedIn',
      handle: null,
      status: 'active' as const,
      expires_at: null,
      scopes: null,
      profile_url: null,
      metrics_summary: { total_posts: 0, last_30_days_posts: 0 },
    };

    const share = advocacy.scheduleAdvocacyShare(
      campaign.id,
      user.id,
      account,
      'Contenido personalizado',
      new Date(Date.now() + 60_000).toISOString(),
      80
    );

    expect(share.id).toBeGreaterThan(0);
    expect(share.status).toBe('scheduled');
    expect(share.user_id).toBe(user.id);
    expect(share.account_channel).toBe('linkedin_personal');

    const shares = listAdvocacyShares({ userId: user.id });
    expect(shares.length).toBe(1);
  });

  // Verifies the LLM generates per-network copy variants for the given accounts.
  it('genera variantes de copy con IA', async () => {
    const user = createTestUser('advocate');
    const draft = createTestDraft();
    const campaign = createAdvocacyCampaign({ name: 'Campaña IA', draftId: draft.id });
    const accounts = [
      {
        id: 1,
        channel: 'linkedin_personal' as const,
        account_id: 1,
        name: 'Usuario LinkedIn',
        handle: null,
        status: 'active' as const,
        expires_at: null,
        scopes: null,
        profile_url: null,
        metrics_summary: { total_posts: 0, last_30_days_posts: 0 },
      },
      {
        id: 2,
        channel: 'twitter' as const,
        account_id: 2,
        name: 'Usuario X',
        handle: '@usuariox',
        status: 'active' as const,
        expires_at: null,
        scopes: null,
        profile_url: null,
        metrics_summary: { total_posts: 0, last_30_days_posts: 0 },
      },
    ];

    const result = await advocacy.suggestAdvocacyVariants(campaign, user, accounts, { countPerNetwork: 1 });
    expect(result.success).toBe(true);
    expect(result.variants?.length).toBeGreaterThanOrEqual(2);
    expect(result.variants?.some(v => v.network === 'linkedin_personal')).toBe(true);
    expect(result.variants?.some(v => v.network === 'twitter')).toBe(true);
  });

  // Verifies the leaderboard only counts shares with status 'shared'.
  it('calcula leaderboard por shares compartidos', () => {
    const u1 = createTestUser('advocate');
    const u2 = createTestUser('advocate');
    const draft = createTestDraft();
    const campaign = createAdvocacyCampaign({ name: 'Campaña leaderboard', draftId: draft.id });

    createAdvocacyShare({
      campaignId: campaign.id,
      userId: u1.id,
      accountChannel: 'linkedin_personal',
      accountId: 1,
      variantContent: 'Share 1',
      status: 'shared',
      engagementEstimate: 50,
    });
    createAdvocacyShare({
      campaignId: campaign.id,
      userId: u1.id,
      accountChannel: 'twitter',
      accountId: 2,
      variantContent: 'Share 2',
      status: 'shared',
      engagementEstimate: 30,
    });
    createAdvocacyShare({
      campaignId: campaign.id,
      userId: u2.id,
      accountChannel: 'linkedin_personal',
      accountId: 3,
      variantContent: 'Share 3',
      status: 'pending',
      engagementEstimate: 20,
    });

    const leaderboard = getAdvocacyLeaderboard(10);
    expect(leaderboard.length).toBe(1);
    expect(leaderboard[0].user_id).toBe(u1.id);
    expect(leaderboard[0].shares).toBe(2);
    expect(leaderboard[0].engagement).toBe(80);
  });

  // Verifies the due-share processor is a no-op when the queue is empty.
  it('publishDueAdvocacyShares no falla cuando no hay shares vencidos', async () => {
    const result = await advocacy.publishDueAdvocacyShares();
    expect(result.processed).toBe(0);
    expect(result.errors).toBe(0);
  });
});
