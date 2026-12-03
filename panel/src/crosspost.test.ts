/**
 * crosspost.test.ts - Tests cross-post destination discovery and variants
 *
 * Covers listing active social accounts and websites as cross-post
 * destinations, generating per-network content variants with an LLM,
 * enforcing network-specific length limits, and validating preview and
 * publish payloads with Zod schemas.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, beforeAll, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };

// Ensure minimum-length secrets exist before modules load cryptography.
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

// Mutable response text returned by the mocked LLM for variant generation.
let llmResponse = '';

// Mock the LLM module to return deterministic generated variants.
mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: llmResponse }),
  buildSystemPrompt: (content: string, _extra?: Record<string, string>) => content || 'Sos un asistente de prueba.',
}));

// Restore the real LLM module after all crosspost tests finish.
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

import { db } from './db';
import {
  listCrosspostDestinations,
  generateCrosspostVariants,
  crosspostPreviewSchema,
  crosspostPublishSchema,
  launchConfirmSchema,
  VIDEO_CAPABLE_NETWORKS,
} from './crosspost';
import {
  createLinkedInAccount,
  createTwitterAccount,
  createFacebookAccount,
  createWebsite,
} from './db';

/**
 * Crosspost destinations - Discovery of active accounts and websites.
 */
describe('Crosspost destinations', () => {
  beforeEach(() => {
    db.exec('DELETE FROM linkedin_accounts');
    db.exec('DELETE FROM twitter_accounts');
    db.exec('DELETE FROM facebook_accounts');
    db.exec('DELETE FROM websites');
  });

  // Verifies active accounts and active websites are returned as destinations.
  it('lista solo cuentas y webs activas', () => {
    createLinkedInAccount('Personal', 'personal', 'li-1', 'http://example.com', 'token', 'refresh');
    createTwitterAccount('Cuenta X', 'cuentax', 'token', 'refresh');
    createFacebookAccount({ name: 'Page', pageId: 'page-1', pageAccessToken: 'page-token', status: 'active' });
    createWebsite({ name: 'Web PY', slug: 'web-py', isActive: true });

    const groups = listCrosspostDestinations();
    expect(groups.some((g) => g.channel === 'linkedin_personal')).toBe(true);
    expect(groups.some((g) => g.channel === 'twitter')).toBe(true);
    expect(groups.some((g) => g.channel === 'facebook_page')).toBe(true);
    expect(groups.some((g) => g.channel === 'blog')).toBe(true);
  });

  // Verifies inactive accounts are excluded from destination lists.
  it('no lista cuentas inactivas', () => {
    createLinkedInAccount('Inactiva', 'personal', 'li-2', 'http://example.com', 'token', 'refresh', undefined, undefined, undefined, 'inactive');
    const groups = listCrosspostDestinations();
    expect(groups.some((g) => g.channel === 'linkedin_personal')).toBe(false);
  });
});

/**
 * Crosspost variant generation - Per-network content adaptation.
 */
describe('Crosspost variant generation', () => {
  beforeEach(() => {
    db.exec('DELETE FROM drafts');
  });

  // Verifies one variant is produced for each requested network.
  it('genera una variante por red', async () => {
    const insert = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status)
      VALUES (?, ?, 'post', 'approved')
    `).run('Borrador aprobado', 'Este es el contenido base del borrador.');
    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(Number(insert.lastInsertRowid)) as any;

    llmResponse = 'Variante generada para la red.';
    const variants = await generateCrosspostVariants(draft, ['twitter', 'linkedin_personal', 'instagram']);

    expect(variants.length).toBe(3);
    expect(variants.map((v) => v.network).sort()).toEqual(['instagram', 'linkedin_personal', 'twitter']);
  });

  // Verifies Twitter variants are truncated to fit the 280-character limit.
  it('respeta el límite de Twitter (280 caracteres)', async () => {
    const insert = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status)
      VALUES (?, ?, 'post', 'approved')
    `).run('Borrador', 'Contenido base.');
    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(Number(insert.lastInsertRowid)) as any;

    llmResponse = 'a'.repeat(400);
    const variants = await generateCrosspostVariants(draft, ['twitter']);

    expect(variants.length).toBe(1);
    expect(variants[0].network).toBe('twitter');
    expect(variants[0].content.length).toBeLessThanOrEqual(280);
  });

  // Verifies blog variants are generated when website_ids are supplied.
  it('genera variante de blog si se pasan website_ids', async () => {
    const insert = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status)
      VALUES (?, ?, 'article', 'approved')
    `).run('Artículo base', 'Contenido extenso del artículo.');
    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(Number(insert.lastInsertRowid)) as any;

    llmResponse = '# Título de blog\n\nPárrafo de prueba.';
    const variants = await generateCrosspostVariants(draft, [], [1]);

    expect(variants.some((v) => v.network === 'blog')).toBe(true);
  });

  // Verifies empty LLM output falls back to the original draft content.
  it('hace fallback al contenido original si el LLM falla', async () => {
    const insert = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status)
      VALUES (?, ?, 'post', 'approved')
    `).run('Borrador', 'Contenido fallback.');
    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(Number(insert.lastInsertRowid)) as any;

    llmResponse = '';
    const variants = await generateCrosspostVariants(draft, ['facebook_page']);

    expect(variants.length).toBe(1);
    expect(variants[0].content).toContain('Contenido fallback');
  });
});

/**
 * Crosspost payload validation - Zod schema rules for preview and publish.
 */
describe('Crosspost payload validation', () => {
  // Verifies a complete preview payload passes validation.
  it('acepta payload de preview válido', () => {
    const result = crosspostPreviewSchema.safeParse({ draft_id: 5, networks: ['twitter', 'linkedin_page'], website_ids: [1, 2] });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.draft_id).toBe(5);
      expect(result.data.networks).toEqual(['twitter', 'linkedin_page']);
      expect(result.data.website_ids).toEqual([1, 2]);
    }
  });

  // Verifies an empty destination list is still considered valid for preview.
  it('acepta preview sin redes ni webs', () => {
    const result = crosspostPreviewSchema.safeParse({ draft_id: 5, networks: [], website_ids: [] });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.networks).toEqual([]);
      expect(result.data.website_ids).toEqual([]);
    }
  });

  // Verifies a publish payload with at least one non-empty variant passes.
  it('acepta payload de publish válido', () => {
    const result = crosspostPublishSchema.safeParse({
      draft_id: 5,
      variants: [{ network: 'twitter', content: 'Hola', account_id: 1 }],
    });
    expect(result.success).toBe(true);
  });

  // Verifies publish payloads with no variants are rejected.
  it('rechaza publish sin variantes', () => {
    const result = crosspostPublishSchema.safeParse({ draft_id: 5, variants: [] });
    expect(result.success).toBe(false);
  });

  // Verifies publish payloads with empty variant content are rejected.
  it('rechaza publish con contenido vacío', () => {
    const result = crosspostPublishSchema.safeParse({
      draft_id: 5,
      variants: [{ network: 'twitter', content: '' }],
    });
    expect(result.success).toBe(false);
  });
});

/**
 * launchConfirmSchema - Video en Lanzar (S1).
 */
describe('launchConfirmSchema (video en Lanzar)', () => {
  const basePayload = { draft_id: 1, when: 'now', email: null };

  // Verifies video_path is accepted on every video-capable destination.
  it('acepta video_path en destinos que soportan video', () => {
    for (const network of VIDEO_CAPABLE_NETWORKS) {
      const result = launchConfirmSchema.safeParse({
        ...basePayload,
        variants: [{ network, content: 'Hola', video_path: '/uploads/video.mp4' }],
      });
      expect(result.success).toBe(true);
    }
  });

  // Verifies video_path is preserved on the parsed variant.
  it('guarda video_path en la variante parseada', () => {
    const parsed = launchConfirmSchema.parse({
      ...basePayload,
      variants: [{ network: 'instagram', content: 'Hola', video_path: '/uploads/video.mp4' }],
    });
    expect(parsed.variants[0].video_path).toBe('/uploads/video.mp4');
  });

  // Verifies video_path on a text-only destination is rejected with a clear error.
  it('rechaza video_path en destinos que no soportan video', () => {
    const result = launchConfirmSchema.safeParse({
      ...basePayload,
      variants: [{ network: 'twitter', content: 'Hola', video_path: '/uploads/video.mp4' }],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.message.includes('no soporta video'))).toBe(true);
      expect(result.error.issues[0].path).toEqual(['variants', 0, 'video_path']);
    }
  });

  // Verifies an Instagram variant without image or video is rejected.
  it('rechaza variante de Instagram sin imagen ni video', () => {
    const result = launchConfirmSchema.safeParse({
      ...basePayload,
      variants: [{ network: 'instagram', content: 'Solo texto' }],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('image_path'))).toBe(true);
    }
  });

  // Verifies an Instagram variant with only an image still passes.
  it('acepta variante de Instagram con imagen (sin video)', () => {
    const result = launchConfirmSchema.safeParse({
      ...basePayload,
      variants: [{ network: 'instagram', content: 'Hola', image_path: '/uploads/foto.webp' }],
    });
    expect(result.success).toBe(true);
  });

  // Verifies an Instagram variant with only a video passes.
  it('acepta variante de Instagram con video (sin imagen)', () => {
    const result = launchConfirmSchema.safeParse({
      ...basePayload,
      variants: [{ network: 'instagram', content: 'Hola', video_path: '/uploads/video.mp4' }],
    });
    expect(result.success).toBe(true);
  });
});
