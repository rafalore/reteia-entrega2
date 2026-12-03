/**
 * llm-guardrails-prompt.test.ts - Tests de inyección de guardrails al system prompt.
 *
 * Verifica que las frases prohibidas configuradas en la UI (tabla
 * phrases_to_avoid) lleguen al system prompt que se envía al LLM, tanto
 * vía buildSystemPrompt como vía appendGuardrailsToSystem (system custom
 * de callers como planner/improver), y que el bloque sea idempotente.
 *
 * Project: Reteia (comway-panel)
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, mock } from 'bun:test';
import { db, getPromptByName, createPrompt, createPhraseToAvoid, deletePhraseToAvoid } from './db';

describe('Guardrails en system prompt (frases prohibidas)', () => {
  let originalSystemMaster: { content: string } | null = null;

  beforeEach(() => {
    mock.restore();
    const existing = getPromptByName('system_master');
    originalSystemMaster = existing ? { content: existing.content } : null;

    db.exec('DELETE FROM phrases_to_avoid');
    db.exec('DELETE FROM prompts');
    db.exec('DELETE FROM llm_configs');
    db.exec('DELETE FROM brand_voice_profiles');

    createPrompt('system_master', 'DEFAULT SYSTEM MASTER FOR TEST', true, 'system', 'system_master');
    db.prepare(`
      INSERT INTO llm_configs (provider, name, endpoint, api_key, model, is_active, is_default, sort_order)
      VALUES ('openrouter', 'test-openrouter', 'https://openrouter.ai/api/v1', 'test-key', 'test-model', 1, 1, 0)
    `).run();
  });

  afterEach(() => {
    db.exec('DELETE FROM phrases_to_avoid');
    db.exec('DELETE FROM prompts');
    if (originalSystemMaster) {
      createPrompt('system_master', originalSystemMaster.content, true, 'system', 'system_master');
    }
  });

  it('buildSystemPrompt incluye el bloque de frases prohibidas activas', async () => {
    createPhraseToAvoid('en el mundo actual');
    createPhraseToAvoid('transformación digital');

    const mod: typeof import('./llm') = await import(`./llm?${Date.now()}`) as any;
    const system = mod.buildSystemPrompt();
    expect(system).toContain('--- FRASES PROHIBIDAS ---');
    expect(system).toContain('"en el mundo actual"');
    expect(system).toContain('"transformación digital"');
  });

  it('buildSystemPrompt NO agrega bloque cuando no hay frases activas', async () => {
    const mod: typeof import('./llm') = await import(`./llm?${Date.now()}`) as any;
    const system = mod.buildSystemPrompt();
    expect(system).not.toContain('--- FRASES PROHIBIDAS ---');
  });

  it('frases inactivas no aparecen en el system prompt', async () => {
    const phrase = createPhraseToAvoid('sinergia total', 'generic_ai', false);
    const mod: typeof import('./llm') = await import(`./llm?${Date.now()}`) as any;
    const system = mod.buildSystemPrompt();
    expect(system).not.toContain('--- FRASES PROHIBIDAS ---');
    deletePhraseToAvoid(phrase.id);
  });

  it('appendGuardrailsToSystem agrega frases + contexto temporal a un system custom', async () => {
    createPhraseToAvoid('game changer');

    const mod: typeof import('./llm') = await import(`./llm?${Date.now()}`) as any;
    const custom = 'Sos un planner. Respondé SOLO JSON.';
    const augmented = mod.appendGuardrailsToSystem(custom);
    expect(augmented).toContain('Sos un planner. Respondé SOLO JSON.');
    expect(augmented).toContain('--- FRASES PROHIBIDAS ---');
    expect(augmented).toContain('"game changer"');
    // Contexto temporal del tenant presente y una sola vez.
    expect(augmented).toContain('CONTEXTO TEMPORAL DEL TENANT');
  });

  it('appendGuardrailsToSystem es idempotente (no duplica bloques)', async () => {
    createPhraseToAvoid('data driven');

    const mod: typeof import('./llm') = await import(`./llm?${Date.now()}`) as any;
    const once = mod.appendGuardrailsToSystem('SYSTEM X');
    const twice = mod.appendGuardrailsToSystem(once);
    expect(twice.match(/--- FRASES PROHIBIDAS ---/g)?.length).toBe(1);
    expect(twice.match(/CONTEXTO TEMPORAL DEL TENANT/g)?.length).toBe(1);
  });

  it('generateContent con system custom envía las frases prohibidas al proveedor', async () => {
    createPhraseToAvoid('paradigma');

    // El scan de entrada (checkPrompt) consulta ollama local en este LXC; se
    // desactiva temporalmente para aislar el comportamiento bajo prueba.
    const { getGuardrailConfig, saveGuardrailConfig } = await import('./guardrails');
    const prevGuard = getGuardrailConfig();
    saveGuardrailConfig({ ...prevGuard, ollamaEnabled: false, openaiModerationEnabled: false, perspectiveEnabled: false, azureEnabled: false, genericEnabled: false });

    const mod: typeof import('./llm') = await import(`./llm?${Date.now()}`) as any;
    let capturedBody: any = null;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: any, init?: any) => {
      if (String(url).includes('openrouter.ai')) {
        capturedBody = JSON.parse(String(init?.body || '{}'));
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 });
    }) as any;
    try {
      const result = await mod.generateContent({ prompt: 'Mejorá este texto', system: 'Sos un editor senior.' });
      expect(result.success).toBe(true);
      expect(capturedBody).not.toBeNull();
      const systemSent: string = capturedBody.messages?.[0]?.content ?? capturedBody.system ?? '';
      expect(String(systemSent)).toContain('--- FRASES PROHIBIDAS ---');
      expect(String(systemSent)).toContain('"paradigma"');
    } finally {
      globalThis.fetch = originalFetch;
      saveGuardrailConfig(prevGuard);
    }
  });
});

describe('Config de proveedor llega al LLM (temperature/max_tokens)', () => {
  let originalSystemMaster: { content: string } | null = null;
  let prevGuard: any = null;

  beforeEach(async () => {
    mock.restore();
    const existing = getPromptByName('system_master');
    originalSystemMaster = existing ? { content: existing.content } : null;

    db.exec('DELETE FROM phrases_to_avoid');
    db.exec('DELETE FROM prompts');
    db.exec('DELETE FROM llm_configs');

    createPrompt('system_master', 'DEFAULT SYSTEM MASTER FOR TEST', true, 'system', 'system_master');

    // Desactivar scanners externos de guardrails (ollama/moderation) para que
    // no intercepten el fetch global durante la generación bajo prueba.
    const { getGuardrailConfig, saveGuardrailConfig } = await import('./guardrails');
    prevGuard = getGuardrailConfig();
    saveGuardrailConfig({ ...prevGuard, ollamaEnabled: false, openaiModerationEnabled: false, perspectiveEnabled: false, azureEnabled: false, genericEnabled: false });
  });

  afterEach(async () => {
    db.exec('DELETE FROM llm_configs');
    db.exec('DELETE FROM prompts');
    if (originalSystemMaster) {
      createPrompt('system_master', originalSystemMaster.content, true, 'system', 'system_master');
    }
    if (prevGuard) {
      const { saveGuardrailConfig } = await import('./guardrails');
      saveGuardrailConfig(prevGuard);
    }
  });

  async function runWithCapturedBody(opts: { cfgTemp?: number; cfgMaxTokens?: number; requestTemp?: number; requestMaxTokens?: number }) {
    db.prepare(`
      INSERT INTO llm_configs (provider, name, endpoint, api_key, model, is_active, is_default, sort_order, temperature, max_tokens)
      VALUES ('openrouter', 'cfg-test', 'https://openrouter.ai/api/v1', 'test-key', 'test-model', 1, 1, 0, ?, ?)
    `).run(opts.cfgTemp ?? null, opts.cfgMaxTokens ?? null);
    const mod: typeof import('./llm') = await import(`./llm?${Date.now()}`) as any;
    let capturedBody: any = null;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: any, init?: any) => {
      if (String(url).includes('openrouter.ai')) {
        capturedBody = JSON.parse(String(init?.body || '{}'));
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 });
    }) as any;
    try {
      const result = await mod.generateContent({
        prompt: 'Escribí un post corto',
        ...(opts.requestTemp !== undefined ? { temperature: opts.requestTemp } : {}),
        ...(opts.requestMaxTokens !== undefined ? { maxTokens: opts.requestMaxTokens } : {}),
      });
      return { result, capturedBody };
    } finally {
      globalThis.fetch = originalFetch;
    }
  }

  it('temperature/max_tokens del config (UI) llegan al body cuando el request no los fija', async () => {
    const { result, capturedBody } = await runWithCapturedBody({ cfgTemp: 0.2, cfgMaxTokens: 512 });
    expect(result.success).toBe(true);
    expect(capturedBody.temperature).toBe(0.2);
    expect(capturedBody.max_tokens).toBe(512);
  });

  it('el valor explícito del request gana sobre el config del proveedor', async () => {
    const { capturedBody } = await runWithCapturedBody({ cfgTemp: 0.2, cfgMaxTokens: 512, requestTemp: 0.9, requestMaxTokens: 100 });
    expect(capturedBody.temperature).toBe(0.9);
    expect(capturedBody.max_tokens).toBe(100);
  });

  it('sin config y sin request, aplica el fallback por defecto (0.7)', async () => {
    const { capturedBody } = await runWithCapturedBody({});
    expect(capturedBody.temperature).toBe(0.7);
  });
});
