/**
 * task-prompts.test.ts - Unit tests for task detection and prompt enrichment.
 *
 * Covers detectWritingTask(), getTaskSystemPrompt(), and cleanModelOutput().
 * The functions classify user prompts into writing tasks (documentation,
 * translation, copywriting) and attach strict system prompts that keep model
 * output clean and free of meta-text wrappers.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { detectWritingTask, getTaskSystemPrompt, cleanModelOutput } from './task-prompts';

/**
 * task-prompts
 *
 * Verifies prompt classification, the presence of strict guard clauses in task
 * system prompts, and post-processing that strips common meta-text wrappers.
 */
describe('task-prompts', () => {
  /**
   * detects Spanish documentation task.
   *
   * Phrases such as "Escribí una guía" or "Manual de configuración" must map
   * to the doc_es task so the router can apply the Spanish documentation prompt.
   */
  it('detects Spanish documentation task', () => {
    expect(detectWritingTask('Escribí una guía de usuario para conectar LinkedIn')).toBe('doc_es');
    expect(detectWritingTask('Manual de configuración de 2FA')).toBe('doc_es');
  });

  /**
   * detects English documentation task.
   *
   * English documentation requests should map to doc_en so the English prompt
   * rules are applied instead of the Spanish defaults.
   */
  it('detects English documentation task', () => {
    expect(detectWritingTask('Write documentation in english for the API')).toBe('doc_en');
  });

  /**
   * detects translation tasks.
   *
   * Directional cues such as "al inglés" or "to Spanish" must produce the
   * correct language-pair task identifiers.
   */
  it('detects translation tasks', () => {
    expect(detectWritingTask('Traducí esto al inglés')).toBe('translate_es_en');
    expect(detectWritingTask('Translate this to Spanish')).toBe('translate_en_es');
  });

  /**
   * no confunde la dirección de traducción con preposiciones (CW-95 H3).
   *
   * La heurística vieja ('en ' / 'es ') clasificaba "Traducí la guía que está
   * en español" como es→en y "Traducí este post que es sobre X" como en→es.
   * La detección debe basarse en el idioma destino explícito.
   */
  it('no confunde la dirección de traducción con preposiciones (CW-95 H3)', () => {
    expect(detectWritingTask('Traducí la guía que está en español')).toBe('translate_en_es');
    expect(detectWritingTask('Traducí este post que es sobre conectividad')).toBe('translate_es_en');
    expect(detectWritingTask('Traducí al ingles manteniendo el tuteo')).toBe('translate_es_en');
    expect(detectWritingTask('Traducí a espanol neutro')).toBe('translate_en_es');
  });

  /**
   * detects copywriting task.
   *
   * Marketing/copy requests in either Spanish or English are classified as
   * copy_es or copy_en so copy-specific system prompts can be used.
   */
  it('detects copywriting task', () => {
    expect(detectWritingTask('Creá un email de onboarding')).toBe('copy_es');
    expect(detectWritingTask('Write a landing page headline in english')).toBe('copy_en');
  });

  /**
   * returns no prompt for general task.
   *
   * Tasks that cannot be classified should not receive a specialized system
   * prompt; getTaskSystemPrompt('general') must return undefined.
   */
  it('returns no prompt for general task', () => {
    expect(getTaskSystemPrompt('general')).toBeUndefined();
  });

  /**
   * returns strict doc prompts.
   *
   * Documentation prompts must contain explicit guard clauses that forbid
   * meta-text, emojis, and other undesired model behaviors.
   */
  it('returns strict doc prompts', () => {
    const es = getTaskSystemPrompt('doc_es') || '';
    expect(es).toContain('NUNCA');
    expect(es).toContain('metatexto');
    expect(es).toContain('NO uses emojis');

    const en = getTaskSystemPrompt('doc_en') || '';
    expect(en).toContain('NEVER');
    expect(en).toContain('meta-text');
  });

  /**
   * cleans common meta-text wrappers.
   *
   * Model output frequently contains framing phrases or quotes; cleanModelOutput
   * must strip them and leave only the requested content.
   */
  it('cleans common meta-text wrappers', () => {
    expect(cleanModelOutput('Aquí tienes:\n\n"El contenido."')).toBe('El contenido.');
    expect(cleanModelOutput('Espero que te sirva.\nEl contenido.\nSaludos.')).toBe('El contenido.');
    expect(cleanModelOutput('"El contenido."')).toBe('El contenido.');
  });
});
