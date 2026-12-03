/**
 * extract.test.ts - Tests for KB consolidation (extract.ts).
 *
 * Covers tolerant JSON parsing (code fences, garbage prefix/suffix) and the
 * buildKnowledgeBase upsert flow with a mocked LLM (mock.module, same
 * pattern as hashtags.test.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterAll } from 'bun:test';
import { mock } from 'bun:test';
import * as actualLlm from '../llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { db, createKnowledgeSource, getBrandKnowledgeBase } from '../db';
import { parseJsonTolerant } from './extract';

// Mutable fixture feeding the mocked generateContent.
let llmResponse = '';
let llmShouldFail = false;

mock.module('../llm', () => ({
  generateContent: async () =>
    llmShouldFail
      ? { success: false, text: '', provider: 'mock', model: 'mock', error: 'provider caído' }
      : { success: true, text: llmResponse, provider: 'mock', model: 'mock' },
}));

afterAll(() => {
  mock.module('../llm', () => __realLlm);
});

const COMPANY = 9201;

describe('parseJsonTolerant', () => {
  it('parses clean JSON', () => {
    expect(parseJsonTolerant('{"identity":"Acme"}')).toEqual({ identity: 'Acme' });
  });

  it('strips markdown code fences', () => {
    const fenced = '```json\n{"tone":"profesional"}\n```';
    expect(parseJsonTolerant(fenced)).toEqual({ tone: 'profesional' });
  });

  it('recovers JSON surrounded by garbage', () => {
    const noisy = 'Claro, aquí va el JSON:\n{"identity":"Acme","claims":["24/7"]}\nEspero que te sirva.';
    expect(parseJsonTolerant(noisy)).toEqual({ identity: 'Acme', claims: ['24/7'] });
  });

  it('returns null when there is no JSON object', () => {
    expect(parseJsonTolerant('sin json')).toBeNull();
    expect(parseJsonTolerant('')).toBeNull();
    expect(parseJsonTolerant('{"unclosed": true')).toBeNull();
  });
});

describe('buildKnowledgeBase', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM knowledge_sources WHERE company_id = ?').run(COMPANY);
    db.prepare('DELETE FROM brand_knowledge_base WHERE company_id = ?').run(COMPANY);
    llmResponse = '';
    llmShouldFail = false;
  });

  afterAll(() => {
    db.prepare('DELETE FROM knowledge_sources WHERE company_id = ?').run(COMPANY);
    db.prepare('DELETE FROM brand_knowledge_base WHERE company_id = ?').run(COMPANY);
  });

  it('fails when there are no ready sources', async () => {
    const { buildKnowledgeBase } = await import('./extract');
    const result = await buildKnowledgeBase(COMPANY);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain('fuentes');
  });

  it('consolidates sources into a draft KB and upserts', async () => {
    createKnowledgeSource('qa', '¿Quién son?', 'Empresa de infraestructura de red', 'ready', COMPANY);
    createKnowledgeSource('website', 'https://example.com', 'Fibra óptica, radioenlaces, datos', 'ready', COMPANY);
    llmResponse = JSON.stringify({
      identity: 'Empresa de infraestructura de red',
      audience: '[COMPLETAR]',
      tone: 'profesional',
      differentiators: 'Ingeniería de campo propia',
      glossary: { radioenlace: 'enlace punto a punto por radio' },
      forbidden_phrases: ['líderes indiscutidos'],
      claims: ['Cobertura nacional 24/7'],
      visual_style: 'Oscuro, técnico',
    });

    const { buildKnowledgeBase } = await import('./extract');
    const result = await buildKnowledgeBase(COMPANY);
    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.kb.status).toBe('draft');
    expect(result.kb.identity).toContain('infraestructura');
    expect(result.kb.forbidden_phrases).toContain('líderes indiscutidos');
    expect(result.kb.sources_summary).toContain('https://example.com');

    // Second run must update the same row (unique KB per company).
    const result2 = await buildKnowledgeBase(COMPANY);
    expect(result2.success).toBe(true);
    if (result2.success) expect(result2.kb.id).toBe(result.kb.id);
    const count = db.prepare('SELECT COUNT(*) AS c FROM brand_knowledge_base WHERE company_id = ?').get(COMPANY) as { c: number };
    expect(count.c).toBe(1);
  });

  it('returns a structured error with raw output when JSON parsing fails', async () => {
    createKnowledgeSource('qa', 'Fuente', 'Texto sin estructura', 'ready', COMPANY);
    llmResponse = 'No pude generar JSON, acá va un resumen en prosa.';
    const { buildKnowledgeBase } = await import('./extract');
    const result = await buildKnowledgeBase(COMPANY);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.raw).toBe('No pude generar JSON, acá va un resumen en prosa.');
      expect(result.error).toContain('JSON');
    }
    expect(getBrandKnowledgeBase(COMPANY)).toBeUndefined();
  });

  it('returns a structured error when the LLM fails', async () => {
    createKnowledgeSource('qa', 'Fuente', 'Texto', 'ready', COMPANY);
    llmShouldFail = true;
    const { buildKnowledgeBase } = await import('./extract');
    const result = await buildKnowledgeBase(COMPANY);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain('provider');
  });
});
