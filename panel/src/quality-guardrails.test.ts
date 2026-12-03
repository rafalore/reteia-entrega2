/**
 * quality-guardrails.test.ts - Unit tests for the quality guardrails module.
 *
 * These tests validate option normalization, prompt assembly, and the
 * heuristic scanner that flags generic AI-sounding phrases. No database or
 * network access is required.
 */

import { describe, it, expect } from 'bun:test';
import {
  defaultQualityOptions,
  normalizeQualityOptions,
  buildQualityPrompt,
  detectGenericPhrases,
  buildGenericPhraseWarning,
  QUALITY_OPTION_DEFINITIONS,
  type PromptQualityOptions,
} from './quality-guardrails';

/** Return a fresh options object with every option set to the given value. */
function allOptions(value: boolean): PromptQualityOptions {
  const opts: PromptQualityOptions = {};
  for (const def of QUALITY_OPTION_DEFINITIONS) {
    opts[def.key] = value;
  }
  return opts;
}

describe('defaultQualityOptions', () => {
  it('returns all known options disabled by default', () => {
    const opts = defaultQualityOptions();
    for (const def of QUALITY_OPTION_DEFINITIONS) {
      expect(opts[def.key]).toBe(false);
    }
  });
});

describe('normalizeQualityOptions', () => {
  it('returns defaults when input is null', () => {
    const opts = normalizeQualityOptions(null);
    expect(opts.avoid_generic_phrases).toBe(false);
    expect(opts.require_story_or_data).toBe(false);
  });

  it('returns defaults when input is undefined', () => {
    const opts = normalizeQualityOptions(undefined);
    expect(opts.human_voice_first).toBe(false);
  });

  it('returns defaults when input is an invalid JSON string', () => {
    const opts = normalizeQualityOptions('{not json');
    expect(opts.no_engagement_bait).toBe(false);
  });

  it('parses a valid JSON string of options', () => {
    const opts = normalizeQualityOptions('{"require_takeaway":true,"ban_meta_text":false}');
    expect(opts.require_takeaway).toBe(true);
    expect(opts.ban_meta_text).toBe(false);
  });

  it('accepts an already-parsed object', () => {
    const opts = normalizeQualityOptions({ platform_specific_adaptation: true });
    expect(opts.platform_specific_adaptation).toBe(true);
  });

  it('ignores unknown keys', () => {
    const opts = normalizeQualityOptions({ unknown_option: true, require_story_or_data: true } as any);
    expect((opts as any).unknown_option).toBeUndefined();
    expect(opts.require_story_or_data).toBe(true);
  });

  it('coerces non-boolean values to defaults', () => {
    const opts = normalizeQualityOptions({ avoid_generic_phrases: 'yes' } as any);
    expect(opts.avoid_generic_phrases).toBe(false);
  });
});

describe('buildQualityPrompt', () => {
  it('returns an empty string when no options are active', () => {
    const empty = defaultQualityOptions();
    expect(buildQualityPrompt(empty)).toBe('');
  });

  it('returns an empty string with an empty object', () => {
    expect(buildQualityPrompt({})).toBe('');
  });

  it('includes the guardrails header when at least one option is active', () => {
    const prompt = buildQualityPrompt({ require_takeaway: true });
    expect(prompt).toContain('GUARDRAILS DE CALIDAD');
    expect(prompt).toContain('APRENDIZAJE PRÁCTICO');
  });

  it('includes prompt text for every active option', () => {
    const prompt = buildQualityPrompt(allOptions(true));
    for (const def of QUALITY_OPTION_DEFINITIONS) {
      expect(prompt).toContain(def.promptText.trim().slice(0, 40));
    }
  });

  it('omits inactive options from the generated prompt', () => {
    const prompt = buildQualityPrompt({ avoid_generic_phrases: true });
    expect(prompt).toContain('EVITAR FRASES GENÉRICAS');
    expect(prompt).not.toContain('HISTORIA O DATO CONCRETO');
  });
});

describe('detectGenericPhrases', () => {
  it('returns an empty array for empty or whitespace text', () => {
    expect(detectGenericPhrases('')).toEqual([]);
    expect(detectGenericPhrases('   ')).toEqual([]);
  });

  it('flags known generic phrases case-insensitively', () => {
    const text = 'En el mundo actual, la transformación digital es clave.';
    const found = detectGenericPhrases(text);
    expect(found).toContain('en el mundo actual');
    expect(found).toContain('la transformación digital');
  });

  it('detects engagement bait phrases', () => {
    const text = 'Doble tap si estás de acuerdo y etiqueta a un amigo.';
    const found = detectGenericPhrases(text);
    expect(found).toContain('doble tap');
    expect(found).toContain('etiqueta a un amigo');
  });

  it('detects meta-text phrases', () => {
    const text = 'Aquí tienes un resumen. Espero que te sirva.';
    const found = detectGenericPhrases(text);
    expect(found).toContain('aquí tienes');
    expect(found).toContain('espero que te sirva');
  });

  it('returns only unique matches when a phrase repeats', () => {
    const text = 'sinergia y más sinergia';
    const found = detectGenericPhrases(text);
    expect(found.filter((p) => p === 'sinergia').length).toBe(1);
  });

  it('does not flag unrelated text', () => {
    const text = 'El perro corre rápido por el parque.';
    expect(detectGenericPhrases(text)).toEqual([]);
  });
});

describe('buildGenericPhraseWarning', () => {
  it('returns an empty string when no phrases are provided', () => {
    expect(buildGenericPhraseWarning([])).toBe('');
  });

  it('lists matched phrases in the warning text', () => {
    const warning = buildGenericPhraseWarning(['sinergia', 'game changer']);
    expect(warning).toContain('sinergia');
    expect(warning).toContain('game changer');
    expect(warning).toContain('pueden sonar genéricas');
  });
});
