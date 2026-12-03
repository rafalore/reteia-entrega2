/**
 * recycling.test.ts - Tests evergreen-content recycling queue
 *
 * Covers discovering high-engagement published posts, creating and
 * approving queue items, generating LLM-powered variations, publishing
 * recycled content, and handling max-repeat limits. The LLM module is
 * mocked so variations are deterministic and the publisher is a no-op.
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
import {
  createManualDraft,
  getRecyclingQueueItemById,
  listRecyclingQueueItems,
  type PublicationChannel,
} from './db';
import {
  suggestEvergreenPosts,
  createRecyclingItem,
  generateVariation,
  getDueRecyclingItems,
  approveRecyclingItem,
  pauseRecyclingItem,
  removeRecyclingItem,
  publishRecyclingItem,
  processDueRecyclingItems,
  type RecyclingPublisher,
} from './recycling';

// Mutable response text returned by the mocked LLM.
let llmResponse = '';

// Mutable success flag returned by the mocked LLM; set to false to test fallback.
let llmSuccess = true;

// No-op publisher used so recycled items do not hit real social APIs.
const mockPublisher: RecyclingPublisher = async () => {};

// Mock the LLM module to return deterministic content and capture prompt context.
mock.module('./llm', () => ({
  generateContent: async () => ({ success: llmSuccess, text: llmResponse }),
  buildSystemPrompt: (content: string, extras?: Record<string, string>) =>
    `${content || 'Sos un asistente de prueba.'}\nContexto: ${JSON.stringify(extras || {})}`,
}));

// Restore the real LLM module after all recycling tests finish.
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});



/**
 * insertPublishedDraft - Create an approved draft plus a historic publication with analytics.
 *
 * @param title - Draft title; should contain 'Recycling Test' for cleanup.
 * @param content - Draft body.
 * @param channel - Publication channel for the synthetic publication.
 * @param engagement - Like/comment/share counts used to compute engagement score.
 * @returns Object containing the created draft and publication id.
 */
function insertPublishedDraft(title: string, content: string, channel: PublicationChannel, engagement: { likes: number; comments: number; shares: number }) {
  const draft = createManualDraft({
    title,
    content,
    content_type: 'post',
    status: 'approved',
    network: channel,
  });

  const pubInsert = db.prepare(`
    INSERT INTO publications (draft_id, channel, account_id, published_at, status)
    VALUES (?, ?, NULL, datetime('now', '-1 day'), 'success')
  `).run(draft.id, channel);
  const publicationId = Number(pubInsert.lastInsertRowid);

  // Insert synthetic LinkedIn analytics so engagement scoring has data.
  db.prepare(`
    INSERT INTO linkedin_analytics (publication_id, likes, comments, shares, impressions, clicks)
    VALUES (?, ?, ?, ?, 1000, 50)
  `).run(publicationId, engagement.likes, engagement.comments, engagement.shares);

  return { draft, publicationId };
}

/**
 * Recycling CRUD - Create, approve, pause, remove and publish queue items.
 */
describe('Recycling CRUD', () => {
  beforeEach(() => {
    db.exec('DELETE FROM recycling_queue');
    db.exec('DELETE FROM publications');
    db.exec('DELETE FROM linkedin_analytics');
    db.exec('DELETE FROM drafts WHERE title LIKE \'%Recycling Test%\'');
    llmResponse = '';
    llmSuccess = true;
  });

  afterEach(() => {
    db.exec('DELETE FROM recycling_queue');
    db.exec('DELETE FROM publications');
    db.exec('DELETE FROM linkedin_analytics');
    db.exec('DELETE FROM drafts WHERE title LIKE \'%Recycling Test%\'');
  });

  afterAll(() => {
    mock.restore();
  });

  // Verifies new queue items start pending with a future next_run_at.
  it('crea un item de recycling en estado pending con próxima ejecución futura', () => {
    const draft = createManualDraft({ title: 'Recycling Test Draft', content: 'Contenido original', content_type: 'post', status: 'approved' });

    const item = createRecyclingItem({
      draftId: draft.id,
      channel: 'linkedin_personal',
      intervalDays: 14,
      maxRepeats: 3,
      variationPrompt: 'Variación de prueba',
    });

    expect(item.status).toBe('pending');
    expect(item.interval_days).toBe(14);
    expect(item.max_repeats).toBe(3);
    expect(item.repeat_count).toBe(0);
    expect(item.next_run_at).toBeTruthy();

    const nextRun = new Date(item.next_run_at!);
    expect(nextRun.getTime()).toBeGreaterThan(Date.now());
  });

  // Verifies evergreen suggestions rank posts by engagement and exclude low performers.
  it('sugiere publicaciones con engagement alto', () => {
    const low = insertPublishedDraft('Recycling Test Low', 'Low', 'linkedin_personal', { likes: 1, comments: 0, shares: 0 });
    const high = insertPublishedDraft('Recycling Test High', 'High', 'linkedin_personal', { likes: 50, comments: 20, shares: 10 });

    const suggestions = suggestEvergreenPosts(10);

    expect(suggestions.some((s) => s.draft_id === high.draft.id)).toBe(true);
    expect(suggestions.some((s) => s.draft_id === low.draft.id)).toBe(false);
    expect(suggestions[0].draft_id).toBe(high.draft.id);
    expect(suggestions[0].engagement_score).toBe(80);
  });

  // Verifies generateVariation returns LLM output on success.
  it('genera una variación usando el LLM mockeado', async () => {
    llmResponse = 'Texto variado de prueba.';
    const result = await generateVariation({ title: 'Título', content: 'Contenido original' });

    expect(result.success).toBe(true);
    expect(result.text).toBe('Texto variado de prueba.');
  });

  // Verifies generateVariation falls back to the original content when the LLM fails.
  it('usa fallback si el LLM falla', async () => {
    llmSuccess = false;
    llmResponse = '';
    const result = await generateVariation({ title: 'Título', content: 'Contenido original' });

    expect(result.success).toBe(false);
    expect(result.text).toContain('Contenido original');
  });

  // Verifies approving transitions the item to scheduled with a next run date.
  it('aprueba un item y lo programa', () => {
    const draft = createManualDraft({ title: 'Recycling Test Approve', content: 'Content', content_type: 'post', status: 'approved' });
    const item = createRecyclingItem({ draftId: draft.id, channel: 'twitter', intervalDays: 7 });

    const approved = approveRecyclingItem(item.id);
    expect(approved?.status).toBe('scheduled');
    expect(approved?.next_run_at).toBeTruthy();
  });

  // Verifies a scheduled item can be paused and remains paused.
  it('pausa un item programado', () => {
    const draft = createManualDraft({ title: 'Recycling Test Pause', content: 'Content', content_type: 'post', status: 'approved' });
    const item = createRecyclingItem({ draftId: draft.id, channel: 'twitter', intervalDays: 7 });
    approveRecyclingItem(item.id);

    const paused = pauseRecyclingItem(item.id);
    expect(paused?.status).toBe('paused');
  });

  // Verifies removing a queue item deletes it from the database.
  it('elimina un item de la cola', () => {
    const draft = createManualDraft({ title: 'Recycling Test Delete', content: 'Content', content_type: 'post', status: 'approved' });
    const item = createRecyclingItem({ draftId: draft.id, channel: 'twitter' });

    expect(removeRecyclingItem(item.id)).toBe(true);
    expect(getRecyclingQueueItemById(item.id)).toBeFalsy();
  });

  // Verifies items with a past next_run_at are returned as due.
  it('devuelve items vencidos listos para publicar', () => {
    const draft = createManualDraft({ title: 'Recycling Test Due', content: 'Content', content_type: 'post', status: 'approved' });
    createRecyclingItem({ draftId: draft.id, channel: 'twitter' });

    db.exec(`
      UPDATE recycling_queue
      SET status = 'scheduled', next_run_at = datetime('now', '-1 hour')
    `);

    const due = getDueRecyclingItems();
    expect(due.length).toBeGreaterThan(0);
    expect(due[0].status).toBe('scheduled');
  });

  // Verifies publishing creates a varied draft, records a publication and bumps repeat_count.
  it('publica un item de recycling creando draft variado y publicación', async () => {
    llmResponse = 'Contenido variado para republicar.';
    const draft = createManualDraft({ title: 'Recycling Test Publish', content: 'Contenido original', content_type: 'post', status: 'approved' });
    const item = createRecyclingItem({ draftId: draft.id, channel: 'twitter', intervalDays: 7, maxRepeats: 2 });
    approveRecyclingItem(item.id);

    const result = await publishRecyclingItem(item, mockPublisher);

    expect(result.success).toBe(true);
    expect(result.draftId).toBeGreaterThan(draft.id);
    expect(result.publicationId).toBeGreaterThan(0);

    const updated = getRecyclingQueueItemById(item.id);
    expect(updated?.repeat_count).toBe(1);
    expect(updated?.status).toBe('scheduled');

    const newDraft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(result.draftId!) as any;
    expect(newDraft.content).toBe('Contenido variado para republicar.');
    expect(newDraft.status).toBe('approved');
  });

  // Verifies the item is paused once repeat_count reaches max_repeats.
  it('pausa un item cuando alcanza el máximo de repeticiones', async () => {
    llmResponse = 'Última variación.';
    const draft = createManualDraft({ title: 'Recycling Test Max', content: 'Content', content_type: 'post', status: 'approved' });
    const item = createRecyclingItem({ draftId: draft.id, channel: 'twitter', intervalDays: 7, maxRepeats: 1 });
    approveRecyclingItem(item.id);

    const result = await publishRecyclingItem(item, mockPublisher);

    expect(result.success).toBe(true);
    const updated = getRecyclingQueueItemById(item.id);
    expect(updated?.status).toBe('paused');
  });

  // Verifies the batch processor picks up and publishes all due items.
  it('processDueRecyclingItems publica todos los items vencidos', async () => {
    llmResponse = 'Var.';
    const draft = createManualDraft({ title: 'Recycling Test Process', content: 'Content', content_type: 'post', status: 'approved' });
    createRecyclingItem({ draftId: draft.id, channel: 'twitter', intervalDays: 7 });

    db.exec(`
      UPDATE recycling_queue
      SET status = 'scheduled', next_run_at = datetime('now', '-1 hour')
    `);

    const results = await processDueRecyclingItems(mockPublisher);
    expect(results.length).toBe(1);
    expect(results[0].success).toBe(true);

    const items = listRecyclingQueueItems({});
    expect(items[0].repeat_count).toBe(1);
  });
});
