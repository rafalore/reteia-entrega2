/**
 * campaigns.test.ts - Tests for editorial campaign management and generation.
 *
 * Covers campaign CRUD, plan parsing from LLM output, draft generation linked
 * to campaigns, thread post generation, and repetition guard integration.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import * as actualMemory from './memory';
import {
  createCampaign, getCampaignById, getAllCampaigns, updateCampaign, deleteCampaign,
  getCampaignsWithStats, getDraftsByCampaign, countDraftsByCampaign, getThreadPosts,
  incrementCampaignPostsCreated,
} from './db';
import { buildCampaignPlan, generateNextCampaignPost, generateThreadPost } from './campaigns';
import { findSimilarRecentTopics } from './social-intel/repetition-guard';
import { db } from './db';

// Mock the LLM module for generation tests.
let llmResponse = '';
mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: llmResponse }),
  buildSystemPrompt: (content: string) => content || 'Sos un asistente de prueba.',
}));

/**
 * afterAll - Restores the real LLM module after the test suite finishes.
 */
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

// Stub the memory module so campaign generation does not depend on embeddings.
// Restore the real module for later test files (bun's mock.module leaks across files).
const realMemory = { ...actualMemory };
afterAll(() => { mock.module('./memory', () => realMemory); });
mock.module('./memory', () => ({
  remember: async () => ({ success: true, id: 1 }),
  recall: async () => ({ success: true, results: [] }),
}));

/**
 * Editorial campaigns - Tests campaign CRUD and statistics.
 */
describe('Campañas editoriales', () => {
  beforeEach(() => {
    db.exec('DELETE FROM drafts WHERE campaign_id IS NOT NULL');
    db.exec('DELETE FROM campaigns');
  });

  afterEach(() => {
    db.exec('DELETE FROM drafts WHERE campaign_id IS NOT NULL');
    db.exec('DELETE FROM campaigns');
  });

  /**
   * creates and retrieves a campaign with default active status.
   */
  it('crea y recupera una campaña', () => {
    const campaign = createCampaign({
      name: 'Campaña de prueba',
      description: 'Descripción',
      objective: 'Generar awareness',
      targetAudience: 'IT managers',
      keywords: '5G, IoT',
      desiredPosts: 5,
    });

    expect(campaign.id).toBeGreaterThan(0);
    expect(campaign.name).toBe('Campaña de prueba');
    expect(campaign.status).toBe('active');

    const fetched = getCampaignById(campaign.id);
    expect(fetched).not.toBeUndefined();
    expect(fetched?.name).toBe('Campaña de prueba');
  });

  /**
   * lists all campaigns and updates a campaign status.
   */
  it('lista campañas y actualiza estado', () => {
    const c1 = createCampaign({ name: 'Campaña A' });
    const c2 = createCampaign({ name: 'Campaña B' });
    const all = getAllCampaigns();
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(all.some(c => c.id === c1.id)).toBe(true);
    expect(all.some(c => c.id === c2.id)).toBe(true);

    updateCampaign(c1.id, { status: 'paused' });
    const updated = getCampaignById(c1.id);
    expect(updated?.status).toBe('paused');
  });

  /**
   * deletes a campaign and nullifies its drafts' campaign_id.
   */
  it('elimina campaña sin borrar borradores', () => {
    const campaign = createCampaign({ name: 'Campaña temporal' });
    const draftInsert = db.prepare(`
      INSERT INTO drafts (title, content, content_type, campaign_id, campaign_order, status)
      VALUES (?, ?, 'post', ?, 1, 'pending')
    `).run('Borrador vinculado', 'Contenido', campaign.id);
    const draftId = Number(draftInsert.lastInsertRowid);

    deleteCampaign(campaign.id);
    expect(getCampaignById(campaign.id)).toBeUndefined();

    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as any;
    expect(draft.campaign_id).toBeNull();
  });

  /**
   * calculates posts created and progress percentage from linked drafts.
   */
  it('muestra estadísticas de campaña', () => {
    const campaign = createCampaign({ name: 'Campaña con posts', desiredPosts: 5 });
    db.prepare(`
      INSERT INTO drafts (title, content, content_type, campaign_id, campaign_order, status)
      VALUES (?, ?, 'post', ?, 1, 'pending'), (?, ?, 'post', ?, 2, 'pending')
    `).run('Post 1', 'Contenido 1', campaign.id, 'Post 2', 'Contenido 2', campaign.id);

    const stats = getCampaignsWithStats();
    const found = stats.find(c => c.id === campaign.id);
    expect(found).not.toBeUndefined();
    expect(found?.posts_created_count).toBe(2);
    expect(found?.progress_percent).toBe(40);
  });
});

/**
 * Campaign planning - Tests LLM-based editorial plan parsing.
 */
describe('Planificación de campañas', () => {
  /**
   * parses a numbered LLM response into a campaign plan with the expected items.
   */
  it('genera un plan editorial parseando la respuesta del LLM', async () => {
    llmResponse = `1. Problema: la complejidad de redes industriales.
2. Solución: monitoreo centralizado con IA.
3. Caso práctico: fábrica reduce downtime 30%.
4. Datos: el 60% de las industrias planea modernizar.
5. CTA: agendá una demo.`;

    const campaign = createCampaign({ name: 'Campaña plan', desiredPosts: 5 });
    const plan = await buildCampaignPlan(campaign);

    expect(plan.success).toBe(true);
    expect(plan.plan?.items.length).toBe(5);
    expect(plan.plan?.items[0].title.toLowerCase()).toContain('problema');
  });
});

/**
 * Campaign post generation - Tests draft creation from campaigns.
 */
describe('Generación de posts de campaña', () => {
  beforeEach(() => {
    db.exec('DELETE FROM drafts WHERE campaign_id IS NOT NULL');
    db.exec('DELETE FROM campaigns');
  });

  afterEach(() => {
    db.exec('DELETE FROM drafts WHERE campaign_id IS NOT NULL');
    db.exec('DELETE FROM campaigns');
  });

  /**
   * generates the next ordered post for a campaign and persists it as a draft.
   */
  it('genera el siguiente post de una campaña y lo vincula', async () => {
    llmResponse = 'Post de prueba generado para la campaña.\nIncluye contenido relevante.';

    const campaign = createCampaign({ name: 'Campaña generación', desiredPosts: 3 });
    const result = await generateNextCampaignPost(campaign, 1);

    expect(result.success).toBe(true);
    expect(result.draftId).toBeGreaterThan(0);

    const posts = getDraftsByCampaign(campaign.id);
    expect(posts.length).toBe(1);
    expect(posts[0].campaign_order).toBe(1);
    expect(posts[0].campaign_id).toBe(campaign.id);

    const count = countDraftsByCampaign(campaign.id);
    expect(count).toBe(1);
  });
});

/**
 * Threads - Tests multi-post thread generation.
 */
describe('Hilos / threads', () => {
  beforeEach(() => {
    db.exec('DELETE FROM drafts WHERE is_thread_post = 1');
    db.exec('DELETE FROM campaigns');
  });

  afterEach(() => {
    db.exec('DELETE FROM drafts WHERE is_thread_post = 1');
    db.exec('DELETE FROM campaigns');
  });

  /**
   * generates N linked thread posts under the same parent draft.
   */
  it('genera un hilo de N posts vinculados al mismo padre', async () => {
    llmResponse = 'Post del hilo de prueba.';

    const result = await generateThreadPost({
      topic: 'Hilo de prueba',
      keywords: 'test',
      target: 'devs',
      index: 1,
      count: 3,
    });

    expect(result.success).toBe(true);
    const parentId = result.draftId!;

    const result2 = await generateThreadPost({
      topic: 'Hilo de prueba',
      keywords: 'test',
      target: 'devs',
      index: 2,
      count: 3,
      threadParentId: parentId,
    });
    expect(result2.success).toBe(true);

    const thread = getThreadPosts(parentId);
    expect(thread.length).toBe(2);
    expect(thread.every(d => d.is_thread_post === 1)).toBe(true);
  });
});

/**
 * Repetition guard - Tests the topic similarity guard.
 */
describe('Repetition guard', () => {
  /**
   * reports no repetition when the memory backend returns no similar topics.
   */
  it('devuelve sin repetición cuando no hay memoria similar', async () => {
    const result = await findSimilarRecentTopics('tema único e irrepetible', 'keywords');
    expect(result.hasRepetition).toBe(false);
    expect(result.similar.length).toBe(0);
  });
});
