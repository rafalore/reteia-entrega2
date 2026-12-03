/**
 * hashtags.test.ts - Tests hashtag extraction, scoring and suggestion
 *
 * Covers parsing hashtags from post content, scoring them per social
 * network, and suggesting a merged set of bank and LLM-generated hashtags
 * while respecting per-network count limits and usage counters.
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
  createHashtag,
  listHashtags,
  searchHashtags,
  getHashtagById,
  deleteHashtag,
  toggleHashtagActive,
  incrementHashtagUsage,
} from './db';
import {
  extractHashtagsFromContent,
  scoreHashtagsForNetwork,
} from './hashtags';

// Mutable response text returned by the mocked LLM for suggestion tests.
let llmResponse = '';

// Mock LLM so hashtag suggestions are deterministic and fast.
mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: llmResponse, provider: 'mock', model: 'mock' }),
}));

// Restore the real LLM module after all hashtag tests finish.
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

/**
 * Hashtag engine - Extraction, scoring and suggestion.
 */
describe('Hashtag engine', () => {
  beforeEach(() => {
    db.exec('DELETE FROM hashtag_bank');
  });

  afterEach(() => {
    db.exec('DELETE FROM hashtag_bank');
  });

  // Verifies extraction strips the hash sign and lowercases the tag.
  it('extracts hashtags from content', () => {
    const text = 'Post sobre #fibraoptica y #IoTIndustrial para #Argentina';
    expect(extractHashtagsFromContent(text)).toEqual(['fibraoptica', 'iotindustrial', 'argentina']);
  });

  // Verifies graceful behavior when no hashtags are present.
  it('returns empty array when content has no hashtags', () => {
    expect(extractHashtagsFromContent('sin hashtags aquí')).toEqual([]);
  });

  // Verifies LinkedIn scoring boosts branded hashtags above community ones.
  it('scores hashtags for a network preferring branded on LinkedIn', () => {
    const tags = [
      { tag: 'comway', category: 'branded' as const, source: 'bank' as const, score: 0.7 },
      { tag: 'tecnologia', category: 'community' as const, source: 'bank' as const, score: 0.8 },
    ];
    const scored = scoreHashtagsForNetwork(tags, 'linkedin');
    expect(scored[0].tag).toBe('comway');
    expect(scored[0].score).toBeGreaterThan(scored[1].score);
  });

  // Verifies LLM suggestions are parsed, merged with the bank and capped by count.
  it('suggestHashtags returns merged bank + LLM suggestions', async () => {
    llmResponse = '#transformaciondigital - niche - 0.99\n#iotindustrial - niche - 0.98\n#argentina - location - 0.97';
    const { suggestHashtags } = await import('./hashtags');
    // CW-202: the bank is populated explicitly; seedDefaultHashtags was removed as dead code.
    createHashtag({ tag: 'transformaciondigital', category: 'niche', network: 'all', country: 'both', score: 0.9, tenantId: 'default' });
    const suggestions = await suggestHashtags({
      content: 'Post sobre transformación digital e IoT industrial',
      keywords: 'transformación digital, IoT',
      network: 'linkedin',
      country: 'ar',
      count: 5,
      useLlm: true,
      tenantId: 'default',
    });
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.length).toBeLessThanOrEqual(5);
    const tags = suggestions.map(s => s.tag);
    expect(tags.some(t => t.includes('transformaciondigital') || t.includes('iot'))).toBe(true);
  });

  // Verifies Twitter suggestions are hard-capped regardless of the requested count.
  it('suggestHashtags respects count limit per network', async () => {
    const { suggestHashtags } = await import('./hashtags');
    // CW-202: populate the bank directly instead of the removed seed helper.
    for (const tag of ['tecnologia', 'innovacion', 'automatizacion', 'machinelearning']) {
      createHashtag({ tag, category: 'community', network: 'all', country: 'both', score: 0.7, tenantId: 'default' });
    }
    const suggestions = await suggestHashtags({
      content: 'Post corto',
      keywords: 'tecnologia, innovacion, automatizacion, machinelearning',
      network: 'twitter',
      count: 10,
      useLlm: false,
      tenantId: 'default',
    });
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.length).toBeLessThanOrEqual(3);
  });

  // Verifies suggestion increments the usage counter of chosen bank hashtags.
  it('suggestHashtags persists chosen hashtags and increments usage', async () => {
    const { suggestHashtags } = await import('./hashtags');
    // CW-202: populate the bank directly instead of the removed seed helper.
    createHashtag({ tag: 'marketingdigital', category: 'niche', network: 'all', country: 'both', score: 0.85, tenantId: 'default' });
    await suggestHashtags({
      content: 'Post sobre marketing digital',
      keywords: 'marketing digital',
      network: 'linkedin',
      country: 'both',
      count: 5,
      useLlm: false,
      tenantId: 'default',
    });
    const row = db.prepare("SELECT usage_count FROM hashtag_bank WHERE tag = 'marketingdigital' AND tenant_id = 'default'").get() as { usage_count: number } | undefined;
    expect(row?.usage_count).toBeGreaterThanOrEqual(1);
  });
});

/**
 * CW-100: aislamiento cross-tenant del banco (fail-closed, contrato S1).
 */
describe('Hashtag bank multi-tenant (CW-100)', () => {
  beforeEach(() => {
    db.exec('DELETE FROM hashtag_bank');
  });

  afterEach(() => {
    db.exec('DELETE FROM hashtag_bank');
  });

  // Fail-closed: sin tenant_id las operaciones tiran error (claim ausente = deny).
  it('rejects operations without tenantId (fail-closed)', () => {
    expect(() => createHashtag({ tag: 'sintenant', category: 'niche', tenantId: '' })).toThrow();
    expect(() => listHashtags({ tenantId: '' })).toThrow();
  });

  // Cada tenant ve solo su propio banco.
  it('isolates list and search per tenant', () => {
    createHashtag({ tag: 'tagtenant-a', category: 'niche', tenantId: 'tenant-a' });
    createHashtag({ tag: 'tagtenant-b', category: 'niche', tenantId: 'tenant-b' });
    const a = listHashtags({ tenantId: 'tenant-a' }).map(h => h.tag);
    const b = listHashtags({ tenantId: 'tenant-b' }).map(h => h.tag);
    expect(a).toContain('tagtenant-a');
    expect(a).not.toContain('tagtenant-b');
    expect(b).toContain('tagtenant-b');
    expect(b).not.toContain('tagtenant-a');
    expect(searchHashtags('tagtenant', { tenantId: 'tenant-a' }).map(h => h.tag)).toEqual(['tagtenant-a']);
  });

  // El mismo tag puede existir en dos tenants (UNIQUE compuesto).
  it('allows same tag in different tenants (composite unique)', () => {
    createHashtag({ tag: 'mismotag', category: 'niche', tenantId: 'tenant-a' });
    createHashtag({ tag: 'mismotag', category: 'trending', tenantId: 'tenant-b' });
    expect(listHashtags({ tenantId: 'tenant-a' })[0].category).toBe('niche');
    expect(listHashtags({ tenantId: 'tenant-b' })[0].category).toBe('trending');
    // Upsert: re-crear en el mismo tenant actualiza, no duplica.
    createHashtag({ tag: 'mismotag', category: 'community', tenantId: 'tenant-a' });
    expect(listHashtags({ tenantId: 'tenant-a' }).filter(h => h.tag === 'mismotag')).toHaveLength(1);
  });

  // Lectura/escritura de una fila ajena = miss (cross-tenant no filtra por id solo).
  it('getById / delete / toggle / usage are tenant-scoped', () => {
    const created = createHashtag({ tag: 'propio', category: 'niche', tenantId: 'tenant-a' });
    expect(getHashtagById(created.id, 'tenant-a')?.tag).toBe('propio');
    expect(getHashtagById(created.id, 'tenant-b')).toBeUndefined();
    incrementHashtagUsage(created.id, 'tenant-b');
    expect(getHashtagById(created.id, 'tenant-a')?.usage_count).toBe(0);
    incrementHashtagUsage(created.id, 'tenant-a');
    expect(getHashtagById(created.id, 'tenant-a')?.usage_count).toBe(1);
    toggleHashtagActive(created.id, 'tenant-b');
    expect(getHashtagById(created.id, 'tenant-a')?.is_active).toBe(1);
    deleteHashtag(created.id, 'tenant-b');
    expect(getHashtagById(created.id, 'tenant-a')).toBeDefined();
    deleteHashtag(created.id, 'tenant-a');
    expect(getHashtagById(created.id, 'tenant-a')).toBeUndefined();
  });
});
