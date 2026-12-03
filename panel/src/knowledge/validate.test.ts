/**
 * validate.test.ts - Tests for the pure KB scoring logic.
 *
 * scoreAgainstKb() must be fully unit-testable without any LLM call: a
 * forbidden phrase hit zeroes the score, clean samples score high, and the
 * checklist explains each check.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import type { BrandKnowledgeBase } from '../db';
import { scoreAgainstKb } from './validate';

function fakeKb(overrides: Partial<BrandKnowledgeBase> = {}): BrandKnowledgeBase {
  return {
    id: 1,
    company_id: 1,
    identity: 'Acme Networks',
    audience: 'PyMEs industriales',
    tone: 'profesional y directo',
    differentiators: 'Ingeniería propia',
    glossary: null,
    forbidden_phrases: JSON.stringify(['líderes indiscutidos']),
    claims: JSON.stringify(['Cobertura nacional 24/7']),
    visual_style: null,
    sources_summary: null,
    status: 'active',
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

const CLEAN_SAMPLES = [
  'En Acme Networks trabajamos fibra óptica con cobertura nacional 24/7 para PyMEs industriales.',
  'Nuestro equipo de ingeniería propia diseña radioenlaces punto a punto con soporte continuo.',
];

describe('scoreAgainstKb', () => {
  it('scores 0 when a forbidden phrase is present', () => {
    const result = scoreAgainstKb([...CLEAN_SAMPLES, 'Somos los líderes indiscutidos del mercado'], fakeKb());
    expect(result.score).toBe(0);
    const check = result.checklist.find((c) => c.label === 'Frases prohibidas');
    expect(check?.pass).toBe(false);
    expect(check?.detail).toContain('líderes indiscutidos');
  });

  it('matches forbidden phrases case-insensitively', () => {
    const result = scoreAgainstKb(['SOMOS LÍDERES INDISCUTIDOS de la región'], fakeKb());
    expect(result.score).toBe(0);
  });

  it('scores high when samples are clean', () => {
    const result = scoreAgainstKb(CLEAN_SAMPLES, fakeKb());
    expect(result.score).toBe(100);
    expect(result.checklist.every((c) => c.pass)).toBe(true);
  });

  it('fails the claims check when no claim is reflected', () => {
    const result = scoreAgainstKb(
      ['Hoy hablamos de buenas prácticas de red para equipos técnicos de todo el país.'],
      fakeKb()
    );
    const claims = result.checklist.find((c) => c.label === 'Claims de marca');
    expect(claims?.pass).toBe(false);
    expect(result.score).toBe(80);
  });

  it('skips the claims check when no claims are configured', () => {
    const kb = fakeKb({ claims: '[]' });
    const result = scoreAgainstKb(['Texto genérico sin claims de ningún tipo, suficientemente largo como para pasar.'], kb);
    const claims = result.checklist.find((c) => c.label === 'Claims de marca');
    expect(claims?.pass).toBe(true);
    expect(claims?.detail).toContain('omitida');
  });

  it('fails tone check on generic AI filler', () => {
    const result = scoreAgainstKb(['En el mundo de hoy, la tecnología avanza con cobertura nacional 24/7.'], fakeKb());
    const tone = result.checklist.find((c) => c.label === 'Tono y sustancia');
    expect(tone?.pass).toBe(false);
  });

  it('fails format check with no samples', () => {
    const result = scoreAgainstKb([], fakeKb());
    const format = result.checklist.find((c) => c.label === 'Formato y longitud');
    expect(format?.pass).toBe(false);
    expect(result.score).toBeLessThan(100);
  });

  it('parses forbidden phrases from plain-text columns too', () => {
    const kb = fakeKb({ forbidden_phrases: '- spam de marca\n- clickbait barato' });
    const result = scoreAgainstKb(['Esto es clickbait barato puro'], kb);
    expect(result.score).toBe(0);
  });
});
