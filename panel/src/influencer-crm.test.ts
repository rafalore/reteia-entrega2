/**
 * influencer-crm.test.ts - Tests for the influencer CRM module.
 *
 * Validates influencer CRUD, search and filtering, collaboration lifecycle,
 * score calculation, follower-range queries, aggregated KPIs, and distinct
 * niche/tag collection.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';

/**
 * beforeAll - Ensure encryption and session secrets are set for tests.
 *
 * User and influencer helpers rely on encryption utilities that need a key of
 * at least 16 bytes; this guard avoids runtime failures.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db } from './db';
import { createUser, deleteUser } from './auth';
import {
  createInfluencer,
  getInfluencer,
  listInfluencers,
  updateInfluencer,
  deleteInfluencer,
  addCollaboration,
  listCollaborations,
  updateCollaborationStatus,
  searchInfluencers,
  calculateInfluencerScore,
  deleteCollaboration,
  getInfluencerKpis,
} from './influencer-crm';

/**
 * Influencer CRM - Tests for the influencer relationship management module.
 *
 * Covers creation, retrieval, filtering, updates, cascading deletion,
 * collaborations, score computation, follower-range search, and KPIs.
 */
describe('Influencer CRM', () => {
  let userId: number;

  beforeEach(async () => {
    // Reset collaborations, test influencers, and test users before each test.
    db.prepare('DELETE FROM influencer_collaborations').run();
    db.prepare("DELETE FROM influencers WHERE name LIKE 'test-%'").run();
    db.prepare("DELETE FROM users WHERE username LIKE 'test-influencer-%'").run();

    const user = await createUser('test-influencer-user', 'TestPass123!', 'editor');
    userId = user.id;
  });

  it('crea y recupera un influencer', () => {
    const created = createInfluencer({
      name: 'test-creator',
      email: 'creator@example.com',
      niche: 'Tecnología',
      followersEstimate: 50000,
      engagementEstimate: 3.5,
      tags: ['latam', 'tech'],
      socialHandles: { instagram: '@creator', tiktok: '@creator_tt' },
      rateCurrency: 'USD',
      rateAmount: 250,
    }, userId);

    expect(created.id).toBeGreaterThan(0);
    expect(created.name).toBe('test-creator');
    expect(created.status).toBe('prospect');

    const detail = getInfluencer(created.id);
    expect(detail).toBeTruthy();
    expect(detail!.collaborations).toEqual([]);
    expect(detail!.score).toBeGreaterThan(0);
  });

  it('lista y filtra influencers', () => {
    createInfluencer({ name: 'test-alpha', niche: 'Moda', status: 'active' }, userId);
    createInfluencer({ name: 'test-beta', niche: 'Tecnología', status: 'prospect' }, userId);
    createInfluencer({ name: 'test-gamma', niche: 'Moda', status: 'contacted' }, userId);

    const all = listInfluencers();
    expect(all.influencers.length).toBeGreaterThanOrEqual(3);
    expect(all.total).toBeGreaterThanOrEqual(3);

    const moda = searchInfluencers({ niche: 'Moda' });
    expect(moda.influencers.length).toBe(2);

    const active = searchInfluencers({ status: 'active' });
    expect(active.influencers.length).toBe(1);
    expect(active.influencers[0].name).toBe('test-alpha');

    const search = searchInfluencers({ search: 'beta' });
    expect(search.influencers.length).toBe(1);
  });

  it('actualiza un influencer', () => {
    const created = createInfluencer({ name: 'test-update', status: 'prospect' }, userId);
    const updated = updateInfluencer(created.id, { status: 'active', followersEstimate: 10000 });
    expect(updated).toBeTruthy();
    expect(updated!.status).toBe('active');
    expect(updated!.followers_estimate).toBe(10000);
  });

  it('elimina un influencer y sus colaboraciones en cascada', () => {
    const created = createInfluencer({ name: 'test-delete' }, userId);
    addCollaboration({
      influencerId: created.id,
      campaignName: 'Campaña test',
      deliverables: '1 reel',
    });

    expect(listCollaborations(created.id).length).toBe(1);

    const deleted = deleteInfluencer(created.id);
    expect(deleted).toBe(true);
    expect(getInfluencer(created.id)).toBeUndefined();
    expect(listCollaborations(created.id).length).toBe(0);
  });

  it('gestiona colaboraciones', () => {
    const influencer = createInfluencer({ name: 'test-collab' }, userId);

    const collab = addCollaboration({
      influencerId: influencer.id,
      campaignName: 'Lanzamiento verano',
      deliverables: '3 stories + 1 post',
      cost: 300,
      status: 'planned',
    });

    expect(collab.influencer_id).toBe(influencer.id);
    expect(collab.campaign_name).toBe('Lanzamiento verano');

    const updated = updateCollaborationStatus(collab.id, 'in_progress');
    expect(updated).toBeTruthy();
    expect(updated!.status).toBe('in_progress');

    const all = listCollaborations();
    expect(all.length).toBeGreaterThanOrEqual(1);

    deleteCollaboration(collab.id);
    expect(listCollaborations(influencer.id).length).toBe(0);
  });

  it('lanza error al crear colaboración para influencer inexistente', () => {
    expect(() => addCollaboration({ influencerId: 999999, campaignName: 'x' })).toThrow();
  });

  it('calcula score basado en engagement y followers', () => {
    // Create two influencers with very different reach and engagement.
    const low = createInfluencer({ name: 'test-low', followersEstimate: 100, engagementEstimate: 0.5 }, userId);
    const high = createInfluencer({
      name: 'test-high',
      followersEstimate: 1000000,
      engagementEstimate: 8.0,
      email: 'high@example.com',
      rateAmount: 1000,
      socialHandles: { instagram: '@high' },
    }, userId);

    const scoreLow = calculateInfluencerScore(low);
    const scoreHigh = calculateInfluencerScore(high);

    expect(scoreHigh).toBeGreaterThan(scoreLow);
    expect(scoreHigh).toBeGreaterThan(0);
  });

  it('multiplica score según el estado', () => {
    // Use identical follower/engagement inputs so only status affects the score.
    const base = { followersEstimate: 10000, engagementEstimate: 2.0 };
    const prospect = createInfluencer({ ...base, name: 'test-status-prospect', status: 'prospect' }, userId);
    const active = createInfluencer({ ...base, name: 'test-status-active', status: 'active' }, userId);

    expect(calculateInfluencerScore(active)).toBeGreaterThan(calculateInfluencerScore(prospect));
  });

  it('filtra por rango de followers', () => {
    createInfluencer({ name: 'test-small', followersEstimate: 1000 }, userId);
    createInfluencer({ name: 'test-medium', followersEstimate: 50000 }, userId);
    createInfluencer({ name: 'test-large', followersEstimate: 500000 }, userId);

    // Only test-medium falls inside the 10k-100k follower window.
    const mid = searchInfluencers({ minFollowers: 10000, maxFollowers: 100000 });
    expect(mid.influencers.length).toBe(1);
    expect(mid.influencers[0].name).toBe('test-medium');
  });

  it('devuelve KPIs agregados', () => {
    // Isolate KPI fixtures from other tests in this suite.
    db.prepare('DELETE FROM influencer_collaborations').run();
    db.prepare("DELETE FROM influencers WHERE name LIKE 'test-kpi-%'").run();

    const a = createInfluencer({ name: 'test-kpi-a', status: 'active', followersEstimate: 10000, engagementEstimate: 2.0 }, userId);
    createInfluencer({ name: 'test-kpi-b', status: 'prospect', followersEstimate: 1000, engagementEstimate: 1.0 }, userId);
    addCollaboration({ influencerId: a.id, status: 'in_progress' });

    const kpis = getInfluencerKpis();
    expect(kpis.total).toBeGreaterThanOrEqual(2);
    expect(kpis.byStatus.active).toBeGreaterThanOrEqual(1);
    expect(kpis.activeCollaborations).toBeGreaterThanOrEqual(1);
    expect(kpis.avgScore).toBeGreaterThan(0);
  });

  it('searchInfluencers devuelve nichos y etiquetas distintas', () => {
    createInfluencer({ name: 'test-meta', niche: 'Meta-nicho', tags: ['meta', 'test'] }, userId);
    const result = searchInfluencers();
    expect(result.niches).toContain('Meta-nicho');
    expect(result.tags).toContain('meta');
  });
});
