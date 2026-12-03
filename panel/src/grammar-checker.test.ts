/**
 * grammar-checker.test.ts - Unit tests for the grammar checker module
 *
 * Covers the multi-provider grammar pipeline (primary LanguageTool, Ollama
 * fallback, LanguageTool Cloud fallback), severity mapping, persistence of
 * checks into SQLite, settings round-trips, and partial JSON parsing from
 * Ollama responses.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { db } from './db';
import {
  checkGrammar,
  getGrammarSettings,
  setGrammarSettings,
  saveGrammarCheck,
  getGrammarChecksByDraft,
} from './grammar-checker';

/** Reference to the original global fetch implementation. */
const originalFetch = globalThis.fetch;

/**
 * Replaces globalThis.fetch with a test-controlled implementation.
 *
 * @param response - Async function returning a Response for the requested URL.
 */
function mockFetch(response: (url: string, init: any) => Promise<Response>) {
  globalThis.fetch = response as any;
}

/**
 * Restores the original global fetch implementation.
 */
function restoreFetch() {
  globalThis.fetch = originalFetch;
}

/**
 * Grammar checker - Tests for provider selection, fallback chains, and persistence.
 */
describe('Grammar checker', () => {
  /**
   * Resets grammar_checks and restores default checker settings before each test.
   */
  beforeEach(() => {
    db.exec('DELETE FROM grammar_checks');
    setGrammarSettings({
      languagetoolUrl: 'http://localhost:8081/v2/check',
      languagetoolApiKey: '',
      cloudUrl: 'https://api.languagetool.org/api/v2/check',
      cloudApiKey: '',
      ollamaUrl: 'http://localhost:11434',
      ollamaModel: 'comway-default',
      ollamaFallback: true,
      cloudFallback: true,
      autoCheck: true,
      language: 'es',
    });
  });

  /**
   * Restores the original fetch implementation after each test.
   */
  afterEach(() => {
    restoreFetch();
  });

  /**
   * Verifies that checkGrammar uses the primary LanguageTool provider by default.
   */
  it('devuelve problemas desde LanguageTool primario', async () => {
    mockFetch(async () =>
      Response.json({
        matches: [
          {
            message: 'Posible error de concordancia',
            offset: 10,
            length: 5,
            replacements: [{ value: 'texto' }],
            rule: { issueType: 'grammar' },
          },
        ],
      }),
    );
    const result = await checkGrammar('Este texto tienen errores.');
    expect(result.provider).toBe('languagetool');
    expect(result.issues.length).toBe(1);
    expect(result.issues[0].message).toBe('Posible error de concordancia');
    expect(result.issues[0].severity).toBe('error');
  });

  /**
   * Verifies that checkGrammar maps LanguageTool issue types to internal severities.
   */
  it('mapea severidades según el tipo de problema', async () => {
    mockFetch(async () =>
      Response.json({
        matches: [
          { message: 'Ortografía', offset: 0, length: 4, replacements: [], rule: { issueType: 'misspelling' } },
          { message: 'Estilo', offset: 5, length: 3, replacements: [], rule: { issueType: 'style' } },
          { message: 'Tipografía', offset: 9, length: 2, replacements: [], rule: { issueType: 'typographical' } },
          { message: 'Otro', offset: 12, length: 1, replacements: [], rule: { issueType: 'locale-violation' } },
        ],
      }),
    );
    const result = await checkGrammar('test');
    expect(result.issues[0].severity).toBe('error');
    expect(result.issues[1].severity).toBe('warning');
    expect(result.issues[2].severity).toBe('warning');
    expect(result.issues[3].severity).toBe('info');
  });

  /**
   * Verifies that checkGrammar falls back to Ollama when the primary LanguageTool fails.
   */
  it('hace fallback a Ollama cuando LanguageTool falla', async () => {
    let calls = 0;
    mockFetch(async (url) => {
      calls++;
      if (url.includes('localhost:8081')) {
        return new Response('Error', { status: 500 });
      }
      return Response.json({
        response: JSON.stringify({
          issues: [{ message: 'Error Ollama', offset: 0, length: 4, suggestions: ['fix'], severity: 'error' }],
        }),
      });
    });
    const result = await checkGrammar('test');
    expect(result.provider).toBe('ollama');
    expect(result.issues.length).toBe(1);
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  /**
   * Verifies the cloud LanguageTool fallback when both primary and Ollama fail.
   */
  it('hace fallback a LanguageTool cloud si Ollama también falla', async () => {
    let calls = 0;
    mockFetch(async (url) => {
      calls++;
      if (url.includes('localhost:8081') || url.includes('localhost:11434')) {
        return new Response('Error', { status: 500 });
      }
      return Response.json({
        matches: [{ message: 'Cloud ok', offset: 0, length: 4, replacements: [], rule: { issueType: 'grammar' } }],
      });
    });
    const result = await checkGrammar('test');
    expect(result.provider).toBe('languagetool-cloud');
    expect(result.issues.length).toBe(1);
  });

  /**
   * Verifies that checkGrammar returns an empty issue list when all providers fail.
   */
  it('devuelve lista vacía cuando todos los proveedores fallan', async () => {
    mockFetch(async () => new Response('Error', { status: 500 }));
    const result = await checkGrammar('test');
    expect(result.issues.length).toBe(0);
  });

  /**
   * Verifies that checkGrammar persists the result when the save option is true.
   */
  it('guarda el resultado en la base de datos cuando save=true', async () => {
    mockFetch(async () => Response.json({ matches: [] }));
    await checkGrammar('test', { save: true });
    const rows = db.prepare('SELECT * FROM grammar_checks WHERE provider = ?').all('languagetool') as any[];
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(JSON.parse(rows[0].issues_json)).toEqual([]);
  });

  /**
   * Verifies that saveGrammarCheck stores the provider and issue list in SQLite.
   */
  it('saveGrammarCheck persiste proveedor e issues', () => {
    const record = saveGrammarCheck(undefined, 'ollama', [
      { message: 'm', offset: 0, length: 1, suggestions: ['a'], severity: 'hint' },
    ]);
    expect(record.draft_id).toBeNull();
    expect(record.provider).toBe('ollama');
    const parsed = JSON.parse(record.issues_json);
    expect(parsed[0].message).toBe('m');
  });

  /**
   * Verifies that grammar settings can be written and read back from app_settings.
   */
  it('lee y escribe configuración desde app_settings', () => {
    setGrammarSettings({ language: 'en', ollamaFallback: false, languagetoolUrl: 'http://lt:8081/v2/check' });
    const settings = getGrammarSettings();
    expect(settings.language).toBe('en');
    expect(settings.ollamaFallback).toBe(false);
    expect(settings.languagetoolUrl).toBe('http://lt:8081/v2/check');
  });

  /**
   * Verifies that Ollama responses containing JSON embedded in prose are parsed.
   */
  it('parsea JSON parcial dentro de la respuesta de Ollama', async () => {
    mockFetch(async (url) => {
      if (url.includes('localhost:8081')) return new Response('Error', { status: 500 });
      return Response.json({ response: 'Aquí está el JSON: {"issues":[{"message":"ok","offset":0,"length":1,"suggestions":[],"severity":"info"}]}' });
    });
    const result = await checkGrammar('x');
    expect(result.provider).toBe('ollama');
    expect(result.issues.length).toBe(1);
    expect(result.issues[0].severity).toBe('info');
  });
});
