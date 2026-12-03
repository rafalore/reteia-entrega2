/**
 * reflexion.test.ts - Reflexion: buffer episodico de lecciones entre corridas (SOTA fase 3).
 *
 * Cubre src/reflexion.ts (recordLesson/lessonsForTenant/maybeLearnFromCycle) y
 * la integracion con makeCriticExecutor (goal-runner.ts): con el flag
 * `reflexion` ON el prompt del critic recibe las lecciones del tenant y el
 * ciclo deja una leccion nueva tras REVISE->PASS o FAIL motivado; OFF = prompt
 * byte a byte igual al comportamiento previo y cero aprendizaje. El LLM se
 * inyecta siempre (sin providers reales) y los casos rotos no explotan ni
 * guardan basura.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

/**
 * beforeAll - Bootstrap determinístico del entorno de test.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db, getAppSetting, setFeatureOverride, deleteFeatureOverride } from './db';
import {
  REFLEXION_FEATURE,
  isReflexionEnabled,
  lessonsForTenant,
  recordLesson,
  maybeLearnFromCycle,
  LESSON_SOURCE_CRITIC_CYCLE,
  type ReflexionLlmFn,
} from './reflexion';
import { makeCriticExecutor } from './agents/goal-runner';
import type { V2CriticContext } from './agents/orchestrator-v2';

const TENANT_A = 'tenant-reflexion-a';
const TENANT_B = 'tenant-reflexion-b';
const LESSONS_KEY_A = `reflexion_lessons:${TENANT_A}`;

/**
 * Limpia el estado que toca esta suite: buffers app_settings del feature y el
 * override del flag (el registro del flag en features/modules lo hace el lead).
 */
function cleanReflexionState(): void {
  db.exec("DELETE FROM app_settings WHERE key LIKE 'reflexion\\_lessons:%' ESCAPE '\\'");
  deleteFeatureOverride(REFLEXION_FEATURE);
}

/**
 * Contexto de critic minimio para invocar al executor default directamente.
 */
function criticCtx(tenantId: string, iteration = 1): V2CriticContext {
  return {
    runId: 'run-reflexion-test',
    tenantId,
    nodeId: 'copy',
    attempt: 1,
    iteration,
    checklist: ['tiene CTA', 'sin datos sensibles'],
    artifact: 'Borrador de prueba',
    signal: new AbortController().signal,
  };
}

/**
 * LLM inyectado que registra los prompts recibidos y responde con el handler.
 */
function makeFakeLlm(handler: (prompt: string) => string): { llm: ReflexionLlmFn; prompts: string[] } {
  const prompts: string[] = [];
  const llm: ReflexionLlmFn = async (prompt) => {
    prompts.push(prompt);
    return handler(prompt);
  };
  return { llm, prompts };
}

describe('reflexion - buffer episodico de lecciones', () => {
  beforeEach(cleanReflexionState);
  afterEach(cleanReflexionState);

  it('recordLesson persiste y recorta a las 5 mas recientes', () => {
    for (let i = 1; i <= 7; i++) {
      const entry = recordLesson(TENANT_A, `Leccion numero ${i}`, { source: 'test' });
      expect(entry).not.toBeNull();
      expect(entry!.lesson).toBe(`Leccion numero ${i}`);
      expect(entry!.source).toBe('test');
      expect(entry!.created_at.length).toBeGreaterThan(0);
    }
    const lessons = lessonsForTenant(TENANT_A);
    expect(lessons).toHaveLength(5);
    // Cronologicas (mas reciente al final): se conservan del 3 al 7.
    expect(lessons.map((l) => l.lesson)).toEqual([
      'Leccion numero 3',
      'Leccion numero 4',
      'Leccion numero 5',
      'Leccion numero 6',
      'Leccion numero 7',
    ]);
    // El storage crudo tambien quedo recortado.
    const raw = getAppSetting(LESSONS_KEY_A);
    expect(raw).toBeDefined();
    expect((JSON.parse(raw!) as unknown[]).length).toBe(5);
  });

  it('maxLessons configurable y corte por parametro en la lectura', () => {
    recordLesson(TENANT_A, 'primera', { source: 'test', maxLessons: 2 });
    recordLesson(TENANT_A, 'segunda', { source: 'test', maxLessons: 2 });
    recordLesson(TENANT_A, 'tercera', { source: 'test', maxLessons: 2 });
    expect(lessonsForTenant(TENANT_A).map((l) => l.lesson)).toEqual(['segunda', 'tercera']);
    // max en la lectura: solo la mas reciente.
    expect(lessonsForTenant(TENANT_A, 1).map((l) => l.lesson)).toEqual(['tercera']);
  });

  it('buffer aislado por tenant', () => {
    recordLesson(TENANT_A, 'Leccion del tenant A', { source: 'test' });
    expect(lessonsForTenant(TENANT_A)).toHaveLength(1);
    expect(lessonsForTenant(TENANT_B)).toHaveLength(0);
  });

  it('leccion vacia no se guarda; multilinea se normaliza a una linea', () => {
    expect(recordLesson(TENANT_A, '   ', { source: 'test' })).toBeNull();
    expect(recordLesson(TENANT_A, '\n\n ', { source: 'test' })).toBeNull();
    expect(getAppSetting(LESSONS_KEY_A)).toBeUndefined();

    const entry = recordLesson(TENANT_A, 'linea uno\nlinea   dos', { source: 'test' });
    expect(entry!.lesson).toBe('linea uno linea dos');
  });

  it('JSON corrupto en storage: devuelve [] sin explotar', () => {
    db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(LESSONS_KEY_A, '{no es json');
    expect(lessonsForTenant(TENANT_A)).toEqual([]);
    // Y recordLesson recupera el buffer sobre la corrupcion (la pisa).
    const entry = recordLesson(TENANT_A, 'leccion sana', { source: 'test' });
    expect(entry).not.toBeNull();
    expect(lessonsForTenant(TENANT_A)).toHaveLength(1);
  });

  it('maybeLearnFromCycle: no aprende de PASS de entrada', async () => {
    const { llm, prompts } = makeFakeLlm(() => {
      throw new Error('el LLM no deberia llamarse sin correcciones');
    });
    const lesson = await maybeLearnFromCycle(TENANT_A, { verdict: 'PASS', reasons: ['todo ok'], revisionCount: 0 }, { llm });
    expect(lesson).toBeNull();
    expect(prompts).toHaveLength(0);
    expect(lessonsForTenant(TENANT_A)).toHaveLength(0);
  });

  it('maybeLearnFromCycle: no aprende de REVISE parcial ni de FAIL sin razones', async () => {
    const { llm, prompts } = makeFakeLlm(() => {
      throw new Error('el LLM no deberia llamarse sin ciclo cerrado con materia');
    });
    expect(await maybeLearnFromCycle(TENANT_A, { verdict: 'REVISE', reasons: ['falta CTA'], revisionCount: 0 }, { llm })).toBeNull();
    expect(await maybeLearnFromCycle(TENANT_A, { verdict: 'FAIL', reasons: [], revisionCount: 0 }, { llm })).toBeNull();
    expect(prompts).toHaveLength(0);
    expect(lessonsForTenant(TENANT_A)).toHaveLength(0);
  });

  it('maybeLearnFromCycle: aprende de REVISE->PASS y persiste con source del critic', async () => {
    const { llm, prompts } = makeFakeLlm((prompt) => {
      expect(prompt).toContain('Destila UNA leccion breve');
      expect(prompt).toContain('PASS despues de 1 revision(es)');
      expect(prompt).toContain('- ahora tiene CTA');
      return '{"lesson":"Toda pieza necesita un CTA visible"}';
    });
    const lesson = await maybeLearnFromCycle(
      TENANT_A,
      { verdict: 'PASS', reasons: ['ahora tiene CTA'], revisionCount: 1 },
      { llm }
    );
    expect(lesson).not.toBeNull();
    expect(lesson!.lesson).toBe('Toda pieza necesita un CTA visible');
    expect(lesson!.source).toBe(LESSON_SOURCE_CRITIC_CYCLE);
    expect(prompts).toHaveLength(1);
    const stored = lessonsForTenant(TENANT_A);
    expect(stored).toHaveLength(1);
    expect(stored[0].lesson).toBe('Toda pieza necesita un CTA visible');
  });

  it('maybeLearnFromCycle: aprende de FAIL con razones', async () => {
    const { llm } = makeFakeLlm(() => '{"lesson":"El claim de velocidad requiere cita"}');
    const lesson = await maybeLearnFromCycle(
      TENANT_A,
      { verdict: 'FAIL', reasons: ['el claim Z requiere cita'], revisionCount: 0 },
      { llm }
    );
    expect(lesson).not.toBeNull();
    expect(lessonsForTenant(TENANT_A).map((l) => l.lesson)).toEqual(['El claim de velocidad requiere cita']);
  });

  it('maybeLearnFromCycle: LLM roto no explota y no guarda basura', async () => {
    // LLM que tira excepcion.
    const throwing = makeFakeLlm(() => {
      throw new Error('provider caido');
    });
    const lesson = await maybeLearnFromCycle(
      TENANT_A,
      { verdict: 'FAIL', reasons: ['sin CTA'], revisionCount: 0 },
      { llm: throwing.llm }
    );
    expect(lesson).toBeNull();
    expect(lessonsForTenant(TENANT_A)).toHaveLength(0);

    // LLM que devuelve texto sin JSON: chatWithSchema reintenta 1 vez y falla.
    const garbage = makeFakeLlm(() => 'no hay ningun json aca');
    const lesson2 = await maybeLearnFromCycle(
      TENANT_A,
      { verdict: 'PASS', reasons: ['ok'], revisionCount: 1 },
      { llm: garbage.llm }
    );
    expect(lesson2).toBeNull();
    expect(garbage.prompts).toHaveLength(2);
    expect(lessonsForTenant(TENANT_A)).toHaveLength(0);
  });
});

describe('reflexion - integracion con makeCriticExecutor', () => {
  beforeEach(cleanReflexionState);
  afterEach(cleanReflexionState);

  it('flag OFF: prompt exacto al comportamiento previo, sin inyeccion ni aprendizaje', async () => {
    // Leccion precargada: aun asi, con el flag OFF no debe aparecer en el prompt.
    recordLesson(TENANT_A, 'No usar jerga tecnica en Instagram', { source: 'test' });
    const { llm, prompts } = makeFakeLlm((prompt) => {
      if (!prompt.includes('Checklist:')) throw new Error('con el flag OFF el LLM solo recibe la evaluacion');
      return '{"verdict":"PASS","reasons":["ok"]}';
    });
    // iteration 2 = en un ciclo real venimos de un REVISE; si el flag estuviera
    // ON habria aprendizaje. OFF = nada.
    const verdict = await makeCriticExecutor(llm)(criticCtx(TENANT_A, 2));
    expect(verdict.verdict).toBe('PASS');

    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toBe(
      [
        'Artefacto a evaluar (nodo copy, evaluacion 2):',
        JSON.stringify('Borrador de prueba'),
        '',
        'Checklist:',
        '- tiene CTA',
        '- sin datos sensibles',
        '',
        'Responde SOLO con JSON: {"verdict":"PASS"|"REVISE"|"FAIL","reasons":["..."]}',
      ].join('\n')
    );
    expect(prompts[0]).not.toContain('Lecciones aprendidas');
    // No se guardo nada nuevo: sigue solo la leccion precargada.
    expect(lessonsForTenant(TENANT_A)).toHaveLength(1);
  });

  it('flag ON: inyecta las lecciones del tenant en el prompt y PASS de entrada no aprende', async () => {
    setFeatureOverride(REFLEXION_FEATURE, true);
    expect(isReflexionEnabled()).toBe(true);
    recordLesson(TENANT_A, 'No usar jerga tecnica en Instagram', { source: 'test' });
    recordLesson(TENANT_A, 'El claim de velocidad requiere cita', { source: 'test' });

    const { llm, prompts } = makeFakeLlm(() => '{"verdict":"PASS","reasons":["todo ok"]}');
    const verdict = await makeCriticExecutor(llm)(criticCtx(TENANT_A, 1));
    expect(verdict.verdict).toBe('PASS');

    // Una sola llamada (la evaluacion): el PASS de entrada no genera leccion.
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('Lecciones aprendidas en ciclos anteriores (consideralas al evaluar):');
    expect(prompts[0]).toContain('- No usar jerga tecnica en Instagram');
    expect(prompts[0]).toContain('- El claim de velocidad requiere cita');
    expect(lessonsForTenant(TENANT_A)).toHaveLength(2);
  });

  it('flag ON: REVISE->PASS deja una leccion nueva del ciclo', async () => {
    setFeatureOverride(REFLEXION_FEATURE, true);
    const { llm, prompts } = makeFakeLlm((prompt) => {
      if (prompt.includes('Checklist:')) return '{"verdict":"PASS","reasons":["ahora cumple"]}';
      if (prompt.includes('Destila UNA leccion breve')) return '{"lesson":"Revisar el tono antes de evaluar"}';
      throw new Error('prompt inesperado');
    });
    // Evaluacion 2 de 2: el primer borrador recibio REVISE y este PASS cierra el ciclo.
    const verdict = await makeCriticExecutor(llm)(criticCtx(TENANT_A, 2));
    expect(verdict.verdict).toBe('PASS');

    const lessons = lessonsForTenant(TENANT_A);
    expect(lessons).toHaveLength(1);
    expect(lessons[0].lesson).toBe('Revisar el tono antes de evaluar');
    expect(lessons[0].source).toBe(LESSON_SOURCE_CRITIC_CYCLE);

    expect(prompts.filter((p) => p.includes('Checklist:'))).toHaveLength(1);
    expect(prompts.filter((p) => p.includes('Destila UNA leccion breve'))).toHaveLength(1);
  });

  it('flag ON: FAIL con razones deja leccion y el veredicto se devuelve igual', async () => {
    setFeatureOverride(REFLEXION_FEATURE, true);
    const { llm } = makeFakeLlm((prompt) => {
      if (prompt.includes('Checklist:')) return '{"verdict":"FAIL","reasons":["el claim Z requiere cita"]}';
      if (prompt.includes('Destila UNA leccion breve')) return '{"lesson":"Todo claim cuantitativo lleva fuente"}';
      throw new Error('prompt inesperado');
    });
    const verdict = await makeCriticExecutor(llm)(criticCtx(TENANT_A, 1));
    expect(verdict).toEqual({ verdict: 'FAIL', reasons: ['el claim Z requiere cita'] });
    const lessons = lessonsForTenant(TENANT_A);
    expect(lessons).toHaveLength(1);
    expect(lessons[0].lesson).toBe('Todo claim cuantitativo lleva fuente');
  });

  it('flag ON: la generacion de leccion rota no tumba la evaluacion ni guarda basura', async () => {
    setFeatureOverride(REFLEXION_FEATURE, true);
    let lessonCalls = 0;
    const { llm } = makeFakeLlm((prompt) => {
      if (prompt.includes('Checklist:')) return '{"verdict":"PASS","reasons":["ok tras correccion"]}';
      lessonCalls += 1;
      throw new Error('provider caido solo para la leccion');
    });
    const verdict = await makeCriticExecutor(llm)(criticCtx(TENANT_A, 2));
    expect(verdict.verdict).toBe('PASS');
    expect(lessonCalls).toBe(1);
    expect(lessonsForTenant(TENANT_A)).toHaveLength(0);
  });
});
