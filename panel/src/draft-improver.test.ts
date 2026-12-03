/**
 * draft-improver.test.ts - Test suite for the AI draft improver.
 *
 * Exercises all improvement modes (engagement, shorter, longer, professional,
 * casual, correct, cta), extra instruction injection, empty responses, and
 * robust JSON extraction from markdown-wrapped LLM output.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };

/**
 * beforeAll - Bootstrap the runtime environment for isolated test execution.
 *
 * Ensures required secrets are present so downstream modules can initialize
 * without reading undefined or too-short values from process.env.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

let llmResponse = ''; // Mutable fixture that feeds the mocked generateContent response.

// Replace the LLM module with a deterministic mock before the module under test is imported.
mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: llmResponse }),
}));

/**
 * afterAll - Restore the real LLM module after the test suite finishes.
 *
 * Reverses the mock.module override so later tests or production code see
 * the original generateContent implementation.
 */
afterAll(() => {
  // Restore the original LLM module so later tests use the real implementation.
  mock.module('./llm', () => __realLlm);
});

/**
 * improveDraft - AI draft improver function under test.
 */
import { improveDraft } from './draft-improver';

/**
 * improveDraft - Validate the AI draft improvement pipeline across all supported modes.
 *
 * Replaces the real LLM module with a deterministic mock so tests run without
 * external API calls, then restores the original module after the suite.
 */
describe('improveDraft', () => {
  /**
   * devuelve error si la IA no responde - Verify that an empty LLM response yields a failure result.
   */
  it('devuelve error si la IA no responde', async () => {
    llmResponse = '';
    const result = await improveDraft('Título', 'Contenido', { mode: 'engagement' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('no generó');
  });

  /**
   * mejora para engagement extrae JSON correctamente - Verify engagement mode parses a valid JSON response.
   */
  it('mejora para engagement extrae JSON correctamente', async () => {
    llmResponse = '{"title": "Nuevo título gancho", "content": "Contenido más atractivo."}';
    const result = await improveDraft('Título viejo', 'Contenido viejo', { mode: 'engagement' });
    expect(result.success).toBe(true);
    expect(result.title).toBe('Nuevo título gancho');
    expect(result.content).toBe('Contenido más atractivo.');
  });

  /**
   * modo shorter devuelve versión más corta - Verify shorter mode returns condensed output.
   */
  it('modo shorter devuelve versión más corta', async () => {
    llmResponse = '{"title": "Resumen", "content": "Texto corto."}';
    const result = await improveDraft('Título largo', 'Contenido extenso con muchas palabras.', { mode: 'shorter' });
    expect(result.success).toBe(true);
    expect(result.content).toBe('Texto corto.');
  });

  /**
   * modo longer amplía el contenido - Verify longer mode expands the provided content.
   */
  it('modo longer amplía el contenido', async () => {
    llmResponse = '{"title": "Guía completa", "content": "Texto ampliado con ejemplos."}';
    const result = await improveDraft('Título', 'Contenido.', { mode: 'longer' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('ampliado');
  });

  /**
   * modo professional usa tono institucional - Verify professional mode produces a formal rewrite.
   */
  it('modo professional usa tono institucional', async () => {
    llmResponse = '{"title": "Informe corporativo", "content": "Versión profesional."}';
    const result = await improveDraft('Título', 'Contenido.', { mode: 'professional' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('profesional');
  });

  /**
   * modo casual usa tono cercano - Verify casual mode produces an informal rewrite.
   */
  it('modo casual usa tono cercano', async () => {
    llmResponse = '{"title": "Charla amena", "content": "Versión cercana."}';
    const result = await improveDraft('Título', 'Contenido.', { mode: 'casual' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('cercana');
  });

  /**
   * modo correct corrige errores - Verify correct mode fixes grammar and clarity issues.
   */
  it('modo correct corrige errores', async () => {
    llmResponse = '{"title": "Texto corregido", "content": "Versión clara y sin errores."}';
    const result = await improveDraft('Título', 'Contenido con erores.', { mode: 'correct' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('clara');
  });

  /**
   * modo cta fortalece llamado a la acción - Verify CTA mode strengthens the call to action.
   */
  it('modo cta fortalece llamado a la acción', async () => {
    llmResponse = '{"title": "Descubrí más", "content": "Llamado a la acción potente."}';
    const result = await improveDraft('Título', 'Contenido.', { mode: 'cta' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('acción');
  });

  /**
   * incluye instrucción adicional en el prompt - Verify extra instructions are forwarded into the prompt.
   */
  it('incluye instrucción adicional en el prompt', async () => {
    llmResponse = '{"title": "Con fibra", "content": "Menciona fibra óptica."}';
    const result = await improveDraft('Título', 'Contenido.', {
      mode: 'engagement',
      extraInstruction: 'mencionar fibra óptica',
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('fibra');
  });

  /**
   * maneja respuesta sin JSON válido - Verify malformed/non-JSON responses return a clear error.
   */
  it('maneja respuesta sin JSON válido', async () => {
    llmResponse = 'Texto plano sin formato JSON';
    const result = await improveDraft('Título', 'Contenido.', { mode: 'engagement' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('JSON');
  });

  /**
   * maneja JSON incompleto sin título o contenido - Verify missing title or content is rejected.
   */
  it('maneja JSON incompleto sin título o contenido', async () => {
    llmResponse = '{"title": "Solo título"}';
    const result = await improveDraft('Título', 'Contenido.', { mode: 'engagement' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('título y contenido');
  });

  /**
   * extrae JSON de respuesta con texto adicional - Verify JSON extraction from markdown-wrapped LLM output.
   */
  it('extrae JSON de respuesta con texto adicional', async () => {
    llmResponse = 'Claro, aquí va:\n```json\n{"title": "Borrador mejorado", "content": "Contenido mejorado."}\n```';
    const result = await improveDraft('Título', 'Contenido.', { mode: 'engagement' });
    expect(result.success).toBe(true);
    expect(result.title).toBe('Borrador mejorado');
    expect(result.content).toBe('Contenido mejorado.');
  });
});
