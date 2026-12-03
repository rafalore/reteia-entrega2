/**
 * schema.test.ts - Answer contract: whitelist keys, JSON extraction, degraded fallback.
 */
import { describe, expect, test } from 'bun:test';
import {
  COMPONENT_KEYS,
  validateAssistantAnswer,
  normalizeAnswer,
  degradedAnswer,
  extractJsonObject,
} from './schema';

const VALID_ANSWER = JSON.stringify({
  component_key: 'card',
  texto: 'Planes de fibra desde $X',
  fuentes: ['/ar/'],
  intencion: 'planes',
  payload: { titulo: 'Fibra', items: ['100 Mb'] },
});

describe('validateAssistantAnswer', () => {
  test('accepts a valid card answer', () => {
    const parsed = validateAssistantAnswer(VALID_ANSWER);
    expect(parsed).not.toBeNull();
    expect(parsed!.component_key).toBe('card');
    expect(parsed!.fuentes).toEqual(['/ar/']);
  });

  test('rejects a component_key outside the whitelist', () => {
    const raw = VALID_ANSWER.replace('"card"', '"video"');
    expect(validateAssistantAnswer(raw)).toBeNull();
  });

  test('accepts the plain-text "texto" component (CW regression: was 60% DEGRADED)', () => {
    const raw = VALID_ANSWER.replace('"card"', '"texto"');
    const parsed = validateAssistantAnswer(raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.component_key).toBe('texto');
    expect(parsed!.payload).toEqual({});
  });

  test('rejects answers missing required fields', () => {
    expect(validateAssistantAnswer(JSON.stringify({ component_key: 'card' }))).toBeNull();
    expect(validateAssistantAnswer('not json at all')).toBeNull();
    expect(validateAssistantAnswer('')).toBeNull();
  });

  test('extracts JSON from a fenced/markdown-wrapped model output', () => {
    const wrapped = `Acá va la respuesta:\n\`\`\`json\n${VALID_ANSWER}\n\`\`\`\nEspero que sirva.`;
    expect(validateAssistantAnswer(wrapped)).not.toBeNull();
  });
});

describe('extractJsonObject', () => {
  test('finds the first balanced object', () => {
    expect(extractJsonObject('prefix {"a":1} suffix')).toBe('{"a":1}');
    expect(extractJsonObject('none')).toBeNull();
  });
});

describe('normalizeAnswer', () => {
  test('vacio answers never keep fuentes (anti-hallucination invariant)', () => {
    const withSources = {
      component_key: 'vacio' as const,
      texto: 'No encontré nada',
      fuentes: ['/fake/'],
      intencion: 'sin_contexto',
      payload: {},
    };
    const normalized = normalizeAnswer(withSources);
    expect(normalized.fuentes).toEqual([]);
  });
});

describe('degradedAnswer', () => {
  test('produces a vacío answer with no sources', () => {
    const a = degradedAnswer('probe');
    expect(a.component_key).toBe('vacio');
    expect(a.texto).toBe('probe');
    expect(a.fuentes).toEqual([]);
    expect(COMPONENT_KEYS).toContain(a.component_key);
  });
});
