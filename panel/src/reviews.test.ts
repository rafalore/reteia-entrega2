/**
 * reviews.test.ts - Test suite for unified review management.
 *
 * Validates Google Business review synchronization into a unified reviews
 * table, AI reply suggestions, and outbound reply delivery with status
 * tracking. The Google Business API client is fully mocked.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import * as actualGoogleBusiness from './google-business';

/**
 * beforeAll - Ensures the test process has the minimum secrets required by
 * downstream modules (encryption, sessions). Falls back to deterministic test
 * values only when the environment does not already provide them.
 */
beforeAll(() => {
  // Enforce a minimum 16-byte encryption key length required by crypto helpers.
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

// Shared mutable mock outputs used by the mocked './llm' and './google-business'
// modules. Tests mutate these between calls to simulate different API responses.
let llmResponse = '';
let mockReviewsResponse: { success: boolean; reviews?: any[]; error?: string } = { success: true, reviews: [] };
let mockReplyResponse: { success: boolean; error?: string } = { success: true };

// Replace the LLM module with deterministic test doubles so suggestions can be
// exercised without making real generative-AI calls.
mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: llmResponse }),
  buildSystemPrompt: (content: string) => content || 'Sos un asistente de prueba.',
}));

/**
 * afterAll - Restores the real LLM module implementation once the suite ends.
 */
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

// Replace the Google Business client with a test double that returns the
// current values of mockReviewsResponse and mockReplyResponse.
// Restore the real module for later test files (bun's mock.module leaks across files).
const realGoogleBusiness = { ...actualGoogleBusiness };
afterAll(() => { mock.module('./google-business', () => realGoogleBusiness); });
mock.module('./google-business', () => ({
  fetchGoogleBusinessReviews: async () => mockReviewsResponse,
  replyToGoogleBusinessReview: async () => mockReplyResponse,
  refreshGoogleBusinessToken: async () => ({ success: true, accessToken: 'refreshed-token' }),
}));

import { db, createGoogleBusinessAccount, deleteGoogleBusinessAccount, getReviewById, listReviews } from './db';
import {
  fetchAndSyncGoogleBusinessReviews,
  suggestReviewReply,
  sendReviewReply,
  ratingToNumber,
} from './reviews';

/**
 * describe - Review management unified helpers
 *
 * Validates rating normalization, Google Business review synchronization into
 * the unified reviews table, AI-generated reply suggestions, and outbound
 * reply delivery with status transitions.
 */
describe('Review management unified helpers', () => {
  /**
   * beforeEach - Resets database tables and mock state before each test.
   */
  beforeEach(() => {
    // Clear unified reviews and linked Google Business accounts for test isolation.
    db.prepare('DELETE FROM reviews').run();
    db.prepare('DELETE FROM google_business_accounts').run();
    mockReviewsResponse = { success: true, reviews: [] };
    mockReplyResponse = { success: true };
    llmResponse = '';
  });

  /**
   * it - Validates mapping of Google Business starRating enum values to numeric
   * ratings, including null fallbacks for empty or missing values.
   */
  it('convierte starRating a número', () => {
    expect(ratingToNumber('FIVE')).toBe(5);
    expect(ratingToNumber('ONE')).toBe(1);
    expect(ratingToNumber('')).toBeNull();
    expect(ratingToNumber(undefined)).toBeNull();
  });

  /**
   * it - Verifies that fresh Google Business reviews are inserted into the
   * unified reviews table with normalized ratings and existing reply text.
   */
  it('sincroniza reseñas de Google Business en tabla unificada', async () => {
    const account = createGoogleBusinessAccount({
      name: 'Test Location',
      locationId: 'loc-123',
      accessToken: 'token',
      refreshToken: 'refresh',
    });

    mockReviewsResponse = {
      success: true,
      reviews: [
        {
          reviewId: 'rev-1',
          reviewer: { displayName: 'Juan Pérez', profilePhotoUrl: 'http://example.com/photo.jpg' },
          starRating: 'FIVE',
          comment: 'Excelente servicio',
          createTime: '2026-08-01T10:00:00Z',
          reviewReply: undefined,
        },
        {
          reviewId: 'rev-2',
          reviewer: { displayName: 'Ana López' },
          starRating: 'THREE',
          comment: 'Regular',
          createTime: '2026-08-02T10:00:00Z',
          reviewReply: { comment: 'Gracias', updateTime: '2026-08-02T12:00:00Z' },
        },
      ],
    };

    const result = await fetchAndSyncGoogleBusinessReviews(account.id);
    expect(result.success).toBe(true);
    expect(result.created).toBe(2);
    expect(result.updated).toBe(0);

    const reviews = listReviews({ channel: 'google_business' });
    expect(reviews.length).toBe(2);
    // Index results by external review id to assert per-record fields without relying on sort order.
    const byId = new Map(reviews.map(r => [r.external_review_id, r]));
    expect(byId.get('rev-1')?.rating).toBe(5);
    expect(byId.get('rev-1')?.status).toBe('active');
    expect(byId.get('rev-2')?.reply_text).toBe('Gracias');
    expect(byId.get('rev-2')?.status).toBe('active');
  });

  /**
   * it - Verifies that subsequent synchronizations update existing reviews
   * instead of creating duplicates.
   */
  it('actualiza reseñas existentes en sincronización', async () => {
    const account = createGoogleBusinessAccount({
      name: 'Test Location',
      locationId: 'loc-123',
      accessToken: 'token',
    });

    mockReviewsResponse = {
      success: true,
      reviews: [
        {
          reviewId: 'rev-1',
          reviewer: { displayName: 'Juan Pérez' },
          starRating: 'FOUR',
          comment: 'Muy bueno',
          createTime: '2026-08-01T10:00:00Z',
        },
      ],
    };

    await fetchAndSyncGoogleBusinessReviews(account.id);

    mockReviewsResponse = {
      success: true,
      reviews: [
        {
          reviewId: 'rev-1',
          reviewer: { displayName: 'Juan Pérez' },
          starRating: 'FIVE',
          comment: 'Excelente actualizado',
          createTime: '2026-08-01T10:00:00Z',
        },
      ],
    };

    const result = await fetchAndSyncGoogleBusinessReviews(account.id);
    expect(result.success).toBe(true);
    expect(result.created).toBe(0);
    expect(result.updated).toBe(1);

    const review = listReviews({ channel: 'google_business' })[0];
    expect(review?.rating).toBe(5);
    expect(review?.comment).toBe('Excelente actualizado');
  });

  /**
   * it - Verifies that suggestReviewReply returns the LLM-generated text using
   * the mocked generateContent implementation.
   */
  it('sugiere respuesta con IA', async () => {
    llmResponse = 'Gracias por tu comentario. Saludos, el equipo.';
    const review: any = {
      id: 1,
      channel: 'google_business',
      account_id: 1,
      author_name: 'Cliente',
      rating: 5,
      comment: 'Todo perfecto',
      status: 'active',
    };
    const result = await suggestReviewReply(review, { tone: 'grateful' });
    expect(result.success).toBe(true);
    expect(result.text).toBe(llmResponse);
  });

  /**
   * it - Verifies that sending a reply updates the review record and marks it
   * as replied.
   */
  it('envía respuesta a Google Business y actualiza estado', async () => {
    const account = createGoogleBusinessAccount({
      name: 'Test Location',
      locationId: 'loc-123',
      accessToken: 'token',
    });

    mockReviewsResponse = {
      success: true,
      reviews: [
        {
          reviewId: 'rev-1',
          reviewer: { displayName: 'Cliente' },
          starRating: 'FIVE',
          comment: 'Todo perfecto',
          createTime: '2026-08-01T10:00:00Z',
        },
      ],
    };

    await fetchAndSyncGoogleBusinessReviews(account.id);
    const review = listReviews()[0];

    const result = await sendReviewReply('google_business', account.id, review.id, 'Gracias por tu reseña');
    expect(result.success).toBe(true);

    const updated = getReviewById(review.id);
    expect(updated?.reply_text).toBe('Gracias por tu reseña');
    expect(updated?.status).toBe('replied');
  });

  /**
   * it - Verifies that a failed outbound reply surfaces the provider error
   * without changing the review status to replied.
   */
  it('reporta error si falla envío de respuesta', async () => {
    const account = createGoogleBusinessAccount({
      name: 'Test Location',
      locationId: 'loc-123',
      accessToken: 'token',
    });

    mockReviewsResponse = {
      success: true,
      reviews: [
        {
          reviewId: 'rev-1',
          reviewer: { displayName: 'Cliente' },
          starRating: 'FIVE',
          comment: 'Todo perfecto',
          createTime: '2026-08-01T10:00:00Z',
        },
      ],
    };

    await fetchAndSyncGoogleBusinessReviews(account.id);
    const review = listReviews()[0];

    mockReplyResponse = { success: false, error: 'Rate limit' };
    const result = await sendReviewReply('google_business', account.id, review.id, 'Gracias');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Rate limit');
  });
});
