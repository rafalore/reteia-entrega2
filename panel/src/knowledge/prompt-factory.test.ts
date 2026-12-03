/**
 * prompt-factory.test.ts - Tests for the prompt factory templates.
 *
 * Covers the scope list (22 scopes per the workflow contract), KB context
 * injection (identity, forbidden phrases, claims, glossary) and the
 * generatePrompts guard rails (draft KB rejection, allowDraft escape hatch).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterAll } from 'bun:test';
import { db, upsertBrandKnowledgeBase, type BrandKnowledgeBase } from '../db';
import { SCOPES, buildPrompt, generatePrompts, sha256, isValidScope } from './prompt-factory';

const COMPANY = 9301;

/** Fields-only variant of the KB fixture for upsertBrandKnowledgeBase. */
function fakeKbFields(status: 'draft' | 'active') {
  const kb = fakeKb();
  return {
    identity: kb.identity!,
    audience: kb.audience!,
    tone: kb.tone!,
    differentiators: kb.differentiators!,
    glossary: kb.glossary!,
    forbidden_phrases: kb.forbidden_phrases!,
    claims: kb.claims!,
    visual_style: kb.visual_style!,
    sources_summary: kb.sources_summary!,
    status,
  };
}
/** A fully populated KB fixture. */
function fakeKb(): BrandKnowledgeBase {
  return {
    id: 1,
    company_id: COMPANY,
    identity: 'Acme Networks, ingeniería de infraestructura crítica',
    audience: 'PyMEs industriales y corporaciones',
    tone: 'profesional, técnico, directo',
    differentiators: 'Ingeniería de campo propia, respuesta 24/7',
    glossary: JSON.stringify({ radioenlace: 'enlace punto a punto por radio' }),
    forbidden_phrases: JSON.stringify(['líderes indiscutidos', 'soluciones innovadoras']),
    claims: JSON.stringify(['Cobertura nacional 24/7', 'Ingeniería certificada propia']),
    visual_style: 'Oscuro, técnico, fibra óptica',
    sources_summary: '[website] https://acme.example',
    status: 'active',
    created_at: '',
    updated_at: '',
  };
}

describe('prompt factory', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM brand_knowledge_base WHERE company_id = ?').run(COMPANY);
  });

  afterAll(() => {
    db.prepare('DELETE FROM brand_knowledge_base WHERE company_id = ?').run(COMPANY);
  });

  it('exposes the 22 scopes from the workflow contract', () => {
    // The workflow lists 6 masters + 11 networks + 5 content formats.
    expect(SCOPES.length).toBe(22);
    expect(SCOPES).toContain('system_master');
    expect(SCOPES).toContain('community_master');
    expect(SCOPES).toContain('gbp');
    expect(SCOPES).toContain('blog_seo');
    expect(SCOPES).toContain('inbox_reply');
    expect(SCOPES).toContain('newsletter');
  });

  it('buildPrompt injects KB fields for every scope', () => {
    const kb = fakeKb();
    for (const scope of SCOPES) {
      const prompt = buildPrompt(scope, kb);
      expect(prompt).toContain('Acme Networks');
      expect(prompt).toContain('PyMEs industriales');
      expect(prompt).toContain('Nunca uses estas frases');
      expect(prompt).toContain('líderes indiscutidos');
      expect(prompt).toContain('soluciones innovadoras');
      expect(prompt).toContain('Claims permitidos');
      expect(prompt).toContain('Cobertura nacional 24/7');
      expect(prompt).toContain('radioenlace');
    }
  });

  it('templates are genuinely tailored per scope', () => {
    const kb = fakeKb();
    const linkedin = buildPrompt('linkedin', kb);
    const x = buildPrompt('x', kb);
    const blog = buildPrompt('blog_seo', kb);
    // Each scope keeps its own structural fingerprint.
    expect(linkedin).toContain('LinkedIn');
    expect(linkedin).toContain('hashtags');
    expect(x).toContain('280 caracteres');
    expect(blog).toContain('H1');
    expect(blog).toContain('meta descripción');
    expect(linkedin).not.toBe(x);
    expect(x).not.toBe(blog);
  });

  it('omits placeholder-only KB fields', () => {
    const kb = fakeKb();
    kb.identity = '[COMPLETAR]';
    kb.forbidden_phrases = '[]';
    const prompt = buildPrompt('ads', kb);
    expect(prompt).not.toContain('[COMPLETAR]');
    expect(prompt).not.toContain('Nunca uses');
  });

  it('generatePrompts errors without a KB and with a draft KB', () => {
    expect(() => generatePrompts(COMPANY, ['linkedin'])).toThrow('No hay base de conocimiento');
    upsertBrandKnowledgeBase(COMPANY, fakeKbFields('draft'));
    expect(() => generatePrompts(COMPANY, ['linkedin'])).toThrow('borrador');
    expect(() => generatePrompts(COMPANY, ['linkedin'], { allowDraft: true })).not.toThrow();
  });

  it('generatePrompts rejects invalid scopes', () => {
    upsertBrandKnowledgeBase(COMPANY, fakeKbFields('active'));
    expect(() => generatePrompts(COMPANY, ['not_a_scope'])).toThrow('Ámbitos inválidos');
  });

  it('generatePrompts returns one prompt per requested scope', () => {
    upsertBrandKnowledgeBase(COMPANY, fakeKbFields('active'));
    const prompts = generatePrompts(COMPANY, ['linkedin', 'x', 'blog_seo']);
    expect(prompts.map((p) => p.scope)).toEqual(['linkedin', 'x', 'blog_seo']);
    expect(prompts.every((p) => p.content.length > 200)).toBe(true);
  });

  it('sha256 is stable and hex', () => {
    const a = sha256('comway');
    expect(a).toBe(sha256('comway'));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(sha256('otro'));
  });

  it('isValidScope validates membership', () => {
    expect(isValidScope('tiktok')).toBe(true);
    expect(isValidScope('snapchat')).toBe(false);
  });
});
