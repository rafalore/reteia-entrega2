/**
 * brand-voice.test.ts - Tests brand voice profile management
 *
 * Covers CRUD operations for brand voice profiles, activation semantics,
 * prompt construction from profile fields, AI-driven analysis of example
 * drafts, and integration with the system master prompt. Restores LLM
 * mocks between tests and preserves the original system master prompt.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, mock } from 'bun:test';
import { db, getPromptByName, createPrompt } from './db';
import {
  createBrandVoiceProfile,
  getBrandVoiceProfile,
  listBrandVoiceProfiles,
  updateBrandVoiceProfile,
  deleteBrandVoiceProfile,
  setActiveBrandVoiceProfile,
  getActiveBrandVoiceProfile,
  buildBrandVoicePrompt,
  analyzeDraftsForVoice,
} from './brand-voice';
import type { GenerateResult } from './llm';

/**
 * insertDraft - Create a minimal draft row for brand voice testing.
 *
 * @param title - Draft title.
 * @param content - Draft body.
 * @param status - Publication status; defaults to 'approved'.
 * @param network - Optional target network.
 * @returns The id of the inserted draft.
 */
function insertDraft(title: string, content: string, status: 'pending' | 'approved' | 'published' = 'approved', network: string | null = null): number {
  const result = db.prepare(`
    INSERT INTO drafts (title, content, content_type, status, network, updated_at)
    VALUES (?, ?, 'post', ?, ?, CURRENT_TIMESTAMP)
  `).run(title, content, status, network);
  return Number(result.lastInsertRowid);
}

/**
 * Brand voice profiles - CRUD, activation, prompt building and analysis.
 */
describe('Brand voice profiles', () => {
  // Holds the original system_master prompt so it can be restored after tests.
  let originalSystemMaster: { content: string } | null = null;

  beforeEach(() => {
    // Other test files mock './llm' globally; restore the real module before each test.
    mock.restore();

    const existing = getPromptByName('system_master');
    originalSystemMaster = existing ? { content: existing.content } : null;

    db.exec('DELETE FROM memory_vectors');
    db.exec('DELETE FROM brand_voice_profiles');
    db.exec('DELETE FROM drafts');
    db.exec('DELETE FROM llm_configs');
    db.exec('DELETE FROM prompts');

    // Provide a stable, predictable system master prompt for buildSystemPrompt tests.
    createPrompt('system_master', 'DEFAULT SYSTEM MASTER FOR TEST', true, 'system', 'system_master');

    // Add a dummy LLM config so buildSystemPrompt can resolve a default provider.
    db.prepare(`
      INSERT INTO llm_configs (provider, name, endpoint, api_key, model, is_active, is_default, sort_order)
      VALUES ('openrouter', 'test-openrouter', 'https://openrouter.ai/api/v1', 'test-key', 'test-model', 1, 1, 0)
    `).run();
  });

  afterEach(() => {
    db.exec('DELETE FROM prompts');
    if (originalSystemMaster) {
      createPrompt('system_master', originalSystemMaster.content, true, 'system', 'system_master');
    }
  });

  // Verifies profile creation and retrieval with default inactive state.
  it('creates and retrieves a profile', () => {
    const profile = createBrandVoiceProfile({
      name: 'Corporativo',
      description: 'Tono formal',
      tone_words: ['profesional', 'claro'],
      forbidden_words: ['jerga'],
      example_phrases: ['Bienvenidos a nuestra comunidad.'],
      example_drafts: [],
    });

    expect(profile.name).toBe('Corporativo');
    expect(profile.is_active).toBe(0);

    const retrieved = getBrandVoiceProfile(profile.id);
    expect(retrieved).toBeDefined();
    expect(retrieved?.description).toBe('Tono formal');
  });

  // Verifies profiles are listed ordered by most recently updated first.
  it('lists profiles ordered by updated_at', () => {
    createBrandVoiceProfile({ name: 'A' });
    createBrandVoiceProfile({ name: 'B' });
    const list = listBrandVoiceProfiles();
    expect(list.length).toBe(2);
    expect(list[0].name).toBe('B');
  });

  // Verifies update merges new values into stored profile fields.
  it('updates profile fields', () => {
    const profile = createBrandVoiceProfile({ name: 'A' });
    const updated = updateBrandVoiceProfile(profile.id, {
      name: 'A2',
      tone_words: ['amigable'],
      forbidden_words: ['slang'],
    });
    expect(updated?.name).toBe('A2');
    expect(JSON.parse(updated?.tone_words || '[]')).toEqual(['amigable']);
  });

  // Verifies delete removes the profile row.
  it('deletes a profile', () => {
    const profile = createBrandVoiceProfile({ name: 'To delete' });
    expect(deleteBrandVoiceProfile(profile.id)).toBe(true);
    expect(getBrandVoiceProfile(profile.id)).toBeUndefined();
  });

  // Verifies activation is mutually exclusive across profiles.
  it('only allows one active profile per brand', () => {
    const a = createBrandVoiceProfile({ name: 'A' });
    const b = createBrandVoiceProfile({ name: 'B' });

    setActiveBrandVoiceProfile(a.id);
    expect(getActiveBrandVoiceProfile()?.id).toBe(a.id);

    setActiveBrandVoiceProfile(b.id);
    expect(getActiveBrandVoiceProfile()?.id).toBe(b.id);
    expect(getBrandVoiceProfile(a.id)?.is_active).toBe(0);
  });

  // Verifies the prompt builder includes every profile section and example draft title.
  it('builds a brand voice prompt with all sections', () => {
    const draftId = insertDraft('Título ejemplo', 'Contenido de ejemplo', 'approved', 'linkedin');
    const profile = createBrandVoiceProfile({
      name: 'Perfil Test',
      description: 'Descripción test',
      tone_words: ['profesional', 'directo'],
      forbidden_words: ['metatexto'],
      example_phrases: ['Frase uno.', 'Frase dos.'],
      example_drafts: [draftId],
      generated_rules: 'Regla generada.',
    });

    const prompt = buildBrandVoicePrompt(profile);
    expect(prompt).toContain('Perfil Test');
    expect(prompt).toContain('Descripción test');
    expect(prompt).toContain('profesional');
    expect(prompt).toContain('metatexto');
    expect(prompt).toContain('Frase uno');
    expect(prompt).toContain('Título ejemplo');
    expect(prompt).toContain('Regla generada');
  });

  // Verifies analyzing example drafts extracts rules and persists them to the profile.
  it('analyzes drafts and persists generated rules', async () => {
    const draftId = insertDraft('Post técnico', 'Este es un contenido técnico y directo.', 'published');
    const profile = createBrandVoiceProfile({
      name: 'Analizable',
      example_drafts: [draftId],
    });

    const generated = JSON.stringify({
      tone_words: ['técnico', 'directo'],
      forbidden_words: ['vago'],
      example_phrases: ['Contenido preciso.'],
      generated_rules: 'Usar lenguaje técnico pero accesible.',
    });

    const generateFn = async (): Promise<GenerateResult> => ({
      success: true,
      text: generated,
      provider: 'mock',
      model: 'mock',
    });

    const result = await analyzeDraftsForVoice(profile.id, [draftId], generateFn);
    expect(result.success).toBe(true);

    const updated = getBrandVoiceProfile(profile.id);
    expect(updated?.generated_rules).toContain('técnico');
    expect(JSON.parse(updated?.tone_words || '[]')).toContain('técnico');
  });

  // Verifies the active profile is appended to the system master prompt.
  it('buildSystemPrompt appends active brand voice', async () => {
    const draftId = insertDraft('Ejemplo', 'Texto de ejemplo', 'approved');
    createBrandVoiceProfile({
      name: 'Activo',
      tone_words: ['cálido'],
      example_drafts: [draftId],
      generated_rules: 'Ser cálido.',
      is_active: true,
    });

    // Force a fresh module load so earlier mocks of './llm' do not leak into this test.
    const mod: typeof import('./llm') = await import(`./llm?${Date.now()}`) as any;
    const system = mod.buildSystemPrompt();
    expect(system).toContain('--- VOZ DE MARCA ---');
    expect(system).toContain('Activo');
    expect(system).toContain('cálido');
  });

  // Verifies no brand voice section is injected when no profile is active.
  it('buildSystemPrompt is unchanged when no active profile exists', async () => {
    const mod: typeof import('./llm') = await import(`./llm?${Date.now()}`) as any;
    const withoutProfile = mod.buildSystemPrompt();
    expect(withoutProfile).not.toContain('--- VOZ DE MARCA ---');
  });
});
