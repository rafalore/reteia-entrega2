/**
 * llm-task.test.ts - Unit tests for task-based LLM provider selection.
 *
 * These tests verify that the router prefers specific provider names for
 * specialized tasks such as Spanish/English documentation. The tests create
 * temporary LLM configurations in SQLite, exercise preferredProvidersForTask(),
 * and clean up afterwards so the suite remains isolated from seed data.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { preferredProvidersForTask } from './llm';
import { createLlmConfig, updateLlmConfig, getActiveLlmConfigs, deleteLlmConfig } from './db';

/**
 * LLM task-based provider preference
 *
 * Validates that preferredProvidersForTask() returns ranked provider names for
 * known writing tasks and falls back to undefined when no matching model exists.
 */
describe('LLM task-based provider preference', () => {
  /** Database IDs created during a test; used by afterEach to remove rows. */
  const createdIds: number[] = [];

  /**
   * beforeEach - Disable any pre-seeded LLM configs.
   *
   * Iterates over currently active configs and marks them inactive so each
   * test starts with a predictable active-provider list.
   */
  beforeEach(() => {
    // Disable any pre-seeded configs so the test has a clean active set.
    for (const cfg of getActiveLlmConfigs()) {
      updateLlmConfig(cfg.id, { isActive: false });
    }
  });

  /**
   * afterEach - Delete configs created by the current test.
   *
   * Swallows deletion errors so a failed cleanup does not mask test results,
   * then clears the tracking array for the next test.
   */
  afterEach(() => {
    for (const id of createdIds) {
      try { deleteLlmConfig(id); } catch {}
    }
    createdIds.length = 0;
  });

  /**
   * prefers doc-friendly local models for doc tasks.
   *
   * A fast, non-think model named "Fast" should outrank the default think
   * model when the task is Spanish documentation (doc_es).
   */
  it('prefers doc-friendly local models for doc tasks', () => {
    const def = createLlmConfig('ollama', 'Default', 'comway-default', 'http://localhost:11435', '', 0.7, 2000, true, true);
    const fast = createLlmConfig('ollama', 'Fast', 'comway-fast', 'http://localhost:11435', '', 0.3, 1000, false, true);
    createdIds.push(def.id, fast.id);

    const prefs = preferredProvidersForTask('doc_es');
    expect(prefs).toEqual(['Fast']);
  });

  /**
   * returns undefined for general tasks.
   *
   * General-purpose prompts do not require a task-specific provider override,
   * so preferredProvidersForTask() should return undefined.
   */
  it('returns undefined for general tasks', () => {
    const def = createLlmConfig('ollama', 'Default', 'comway-default', 'http://localhost:11435', '', 0.7, 2000, true, true);
    createdIds.push(def.id);

    expect(preferredProvidersForTask('general')).toBeUndefined();
  });

  /**
   * falls back to undefined when no doc-friendly model exists.
   *
   * Translation tasks have no dedicated local model in the seeded config,
   * so the router must not fabricate a preference.
   */
  it('falls back to undefined when no doc-friendly model exists', () => {
    const def = createLlmConfig('ollama', 'Default', 'comway-default', 'http://localhost:11435', '', 0.7, 2000, true, true);
    createdIds.push(def.id);

    expect(preferredProvidersForTask('translate_es_en')).toBeUndefined();
  });
});
