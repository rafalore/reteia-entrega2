/**
 * cw202-hashtags-seed-cleanup.test.ts - CW-202 regression for the
 * seedDefaultHashtags removal.
 *
 * seedDefaultHashtags() (src/hashtags.ts) had no production caller since
 * CW-100 (branded tags now derive from the tenant brand config and the bank
 * self-populates from suggestions). It was removed as dead code; these tests
 * pin the removal and prove the suggestion engine still works with an
 * explicitly populated bank.
 *
 * Project: Reteia (comway-panel)
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { db, createHashtag, listHashtags } from './db';
import * as hashtags from './hashtags';

// Mutable response text returned by the mocked LLM for suggestion tests.
let llmResponse = '';

// Mock LLM so hashtag suggestions are deterministic and fast.
mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: llmResponse, provider: 'mock', model: 'mock' }),
}));

// Restore the real LLM module after these tests finish.
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

describe('CW-202: seedDefaultHashtags cleanup', () => {
  beforeEach(() => {
    db.exec('DELETE FROM hashtag_bank');
  });

  afterEach(() => {
    db.exec('DELETE FROM hashtag_bank');
  });

  // The function is gone: no dead export left behind.
  it('seedDefaultHashtags is no longer exported', () => {
    expect((hashtags as any).seedDefaultHashtags).toBeUndefined();
  });

  // The engine still suggests from a bank populated via createHashtag.
  it('suggestHashtags still works with an explicitly populated bank', async () => {
    createHashtag({ tag: 'transformaciondigital', category: 'niche', network: 'all', country: 'both', score: 0.9, tenantId: 'default' });
    llmResponse = '';
    const suggestions = await hashtags.suggestHashtags({
      keywords: 'transformación digital',
      network: 'linkedin',
      count: 5,
      useLlm: false,
      tenantId: 'default',
    });
    expect(suggestions.map(s => s.tag)).toContain('transformaciondigital');
    expect(listHashtags({ tenantId: 'default' }).length).toBeGreaterThan(0);
  });
});
