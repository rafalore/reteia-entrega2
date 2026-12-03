/**
 * master-prompt.test.ts - getMasterPrompt() override contract (F2 /admin/ai).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { config } from './config';
import { buildSystemPrompt, getMasterPrompt, MASTER_PROMPT_VERSION, MASTER_PROMPT_V1 } from './master-prompt';

afterEach(() => {
  (config as any).masterPromptOverride = '';
});

describe('getMasterPrompt', () => {
  test('returns the built-in prompt when no override is set', () => {
    (config as any).masterPromptOverride = '';
    expect(getMasterPrompt()).toBe(MASTER_PROMPT_V1);
  });

  test('returns the override when ASSISTANT_MASTER_PROMPT is set', () => {
    (config as any).masterPromptOverride = 'Prompt personalizado de prueba.';
    expect(getMasterPrompt()).toBe('Prompt personalizado de prueba.');
  });

  test('buildSystemPrompt embeds the override, not the built-in prompt', () => {
    (config as any).masterPromptOverride = 'SOLO_RESPONDE_JSON';
    const system = buildSystemPrompt('ctx');
    expect(system).toContain('SOLO_RESPONDE_JSON');
    expect(system).not.toContain('Sos el asistente oficial del sitio web de Comway');
    expect(system).toContain('CONTEXTO DEL SITIO');
  });

  test('version constant stays stable for the API contract', () => {
    expect(MASTER_PROMPT_VERSION).toBe('v1.5');
  });

  test('built-in prompt carries the multilingual contract (v1.3)', () => {
    expect(MASTER_PROMPT_V1).toContain('idioma en que escribe el visitante');
    expect(MASTER_PROMPT_V1).toContain('inglés (en)');
    expect(MASTER_PROMPT_V1).toContain('portugués (pt)');
    expect(MASTER_PROMPT_V1).toContain('chino (zh)');
    expect(MASTER_PROMPT_V1).toContain('CONTEXTO DEL SITIO está en español');
  });
});
