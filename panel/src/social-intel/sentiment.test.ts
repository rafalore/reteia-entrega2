/**
 * sentiment.test.ts - Test suite for social inbox sentiment analysis and reply generation.
 *
 * Covers normalization helpers, LLM-based sentiment analysis of inbox items,
 * and AI-generated reply suggestions persisted back to the database.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, mock } from 'bun:test';
import * as actualLlm from '../llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { db } from '../db';

/**
 * beforeAll - Ensures required environment secrets are present for tests.
 *
 * Sets fallback PANEL_ENCRYPTION_KEY and SESSION_SECRET values when the
 * environment does not provide sufficiently long secrets. This avoids
 * runtime failures in modules that validate key length during import.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

/**
 * mock.module - Replaces the LLM module with deterministic test doubles.
 *
 * The mock returns a JSON-encoded sentiment analysis by default and a
 * Spanish reply suggestion when the prompt asks for one. This keeps the
 * tests fast, isolated, and independent of external LLM availability.
 */
mock.module('../llm', () => ({
  generateContent: async ({ prompt }: { prompt: string }) => {
    // Reply-generation prompts receive a canned Spanish suggestion.
    if (prompt.includes('respuesta sugerida')) {
      return { success: true, text: 'Gracias por tu mensaje. Te contactamos a la brevedad.' };
    }
    // Sentiment-analysis prompts receive a fixed JSON payload.
    return {
      success: true,
      text: JSON.stringify({ sentiment: 'positive', priority: 'normal', reasoning: 'Mensaje amable.' }),
    };
  },
  buildSystemPrompt: (domain?: string) => domain || 'Sos un asistente de prueba.',
}));

/**
 * afterAll - Restores the real LLM module after the suite finishes.
 *
 * Reverting the mock prevents leakage into other test files that may
 * import the same module later in the same test run.
 */
afterAll(() => {
  mock.module('../llm', () => __realLlm);
});

import {
  analyzeSentimentForItem,
  generateReplySuggestion,
  normalizeSentiment,
  normalizePriority,
} from './sentiment';
import { createSocialInboxItem, getSocialInboxItemById } from '../db';

/**
 * Sentiment analysis + reply - Validates sentiment helpers and LLM integrations.
 *
 * Covers normalization of raw sentiment/priority strings, LLM-driven
 * sentiment analysis for social inbox items, and persistence of generated
 * reply suggestions.
 */
describe('Sentiment analysis + reply', () => {
  /**
   * beforeEach - Wipes the social inbox table before each test.
   *
   * Guarantees a clean state so sentiment/priority writes from one test
   * do not influence assertions in the next.
   */
  beforeEach(() => {
    db.prepare('DELETE FROM social_inbox_items').run();
  });

  /**
   * normaliza sentimiento y prioridad - Verifies sentiment and priority normalization.
   *
   * Confirms that known aliases map to canonical values and that
   * unrecognized sentiment inputs fall back to 'neutral'.
   */
  it('normaliza sentimiento y prioridad', () => {
    expect(normalizeSentiment('POSITIVE')).toBe('positive');
    expect(normalizeSentiment('urgent')).toBe('urgent');
    expect(normalizeSentiment('desconocido')).toBe('neutral');
    expect(normalizePriority('CRITICAL')).toBe('critical');
    expect(normalizePriority('alta')).toBe('high');
    expect(normalizePriority('baja')).toBe('low');
  });

  /**
   * analiza sentimiento de un item - Verifies LLM-based sentiment analysis.
   *
   * Creates a social inbox comment and checks that analyzeSentimentForItem
   * returns a positive sentiment and normal priority using the mocked LLM.
   */
  it('analiza sentimiento de un item', async () => {
    const item = createSocialInboxItem({
      channel: 'bluesky',
      account_id: 1,
      external_item_id: 'c-1',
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

    const analysis = await analyzeSentimentForItem(item);
    expect(analysis).not.toBeNull();
    expect(analysis!.sentiment).toBe('positive');
    expect(analysis!.priority).toBe('normal');
  });

  /**
   * genera y guarda respuesta sugerida - Verifies reply suggestion generation and persistence.
   *
   * Creates a mention, generates a reply suggestion, and asserts that the
   * resulting text is stored back on the social_inbox_items row.
   */
  it('genera y guarda respuesta sugerida', async () => {
    const item = createSocialInboxItem({
      channel: 'twitter',
      account_id: 2,
      external_item_id: 'm-1',
      item_type: 'mention',
      author_name: 'Usuario',
      author_handle: 'usuario',
      content: 'Hola, tengo una consulta',
      url: 'https://x.com/usuario/status/1',
      status: 'unread',
      replied_with_publication_id: null,
      raw_json: '{}',
      sentiment: null,
      priority: null,
      suggested_reply: null,
    });

    const result = await generateReplySuggestion(item.id);
    expect(result.success).toBe(true);
    expect(result.reply).toContain('Gracias');

    // Reload the row to confirm the suggested reply was persisted.
    const updated = getSocialInboxItemById(item.id);
    expect(updated?.suggested_reply).toContain('Gracias');
  });
});
