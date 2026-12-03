/**
 * reflexion.ts - Reflexion: buffer episodico de lecciones entre corridas (SOTA fase 3).
 *
 * El critic aprende entre corridas del mismo tenant: cuando un ciclo
 * evaluator-optimizer cierra con correcciones (REVISE->PASS) o con un FAIL
 * motivado, se genera una leccion breve y verbal ("no usar tono X para canal
 * Y", "el claim Z requiere cita") que se persiste y se inyecta como contexto
 * en las proximas evaluaciones del mismo tenant (patron Reflexion, clase 4).
 *
 * Storage: `app_settings` con clave por tenant `reflexion_lessons:<tenantId>`.
 * Se eligio app_settings sobre `approval_memory` porque esa tabla es especifica
 * de decisiones humanas (run_id + decision approved/rejected/edited, con
 * assertRunTenantForWrite) y no generaliza a lecciones sin migrar db.ts.
 * Defensivo de punta a punta: parseo tolerante del JSON guardado, recorte a
 * las N lecciones mas recientes, leccion normalizada a una linea acotada y
 * cero excepciones hacia el caller (el aprendizaje es oportunistico).
 *
 * Flag `reflexion` OFF default (fail-closed, misma semantica que rag_hybrid):
 * solo un override local enabled=1 lo prende; OFF = el prompt del critic y el
 * ciclo quedan byte a byte como antes (sin lecturas, sin aprendizaje).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getAppSetting, setAppSetting, getFeatureOverride } from './db';
import { logger } from './logger';

/** Flag de feature: OFF por defecto, opt-in explicito (fail-closed). */
export const REFLEXION_FEATURE = 'reflexion';

/** Maximo de lecciones persistidas por tenant (buffer episodico corto). */
export const REFLEXION_MAX_LESSONS = 5;

/** Tope de caracteres de una leccion (anti prompt-stuffing). */
const LESSON_MAX_CHARS = 500;

/** Prefijo de la clave app_settings por tenant. */
const LESSONS_KEY_PREFIX = 'reflexion_lessons:';

/** Source con el que se marca una leccion generada desde un ciclo del critic. */
export const LESSON_SOURCE_CRITIC_CYCLE = 'critic_cycle';

/** Schema corto de la leccion generada por el LLM (salida estructurada CW-195). */
const LESSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['lesson'],
  properties: { lesson: { type: 'string' } },
};

/** Firma minima del LLM inyectable (mismo criterio que GoalLlmFn). */
export type ReflexionLlmFn = (prompt: string, system: string) => Promise<string>;

/** Leccion episodica persistida. */
export interface ReflexionLesson {
  lesson: string;
  source: string;
  created_at: string;
}

/** Datos del ciclo que cerro el critic (veredicto final + correcciones). */
export interface ReflexionCycle {
  verdict: 'PASS' | 'REVISE' | 'FAIL';
  reasons?: string[];
  /** Cantidad de reescrituras previas a este veredicto (0 = PASS de entrada). */
  revisionCount: number;
}

/**
 * @summary Opt-in estricto del flag reflexion (misma semantica que rag_hybrid).
 * @description Solo un override local explicito `enabled = 1` lo prende; sin
 * fila o con enabled=0 queda apagado (fail-closed).
 */
export function isReflexionEnabled(): boolean {
  return getFeatureOverride(REFLEXION_FEATURE) === true;
}

/**
 * @summary Clave app_settings del buffer de un tenant.
 */
function lessonsKey(tenantId: string): string {
  return `${LESSONS_KEY_PREFIX}${tenantId}`;
}

/**
 * @summary Parseo tolerante del buffer guardado: cualquier corrupcion o forma
 * inesperada devuelve [] (nunca tira).
 */
function parseLessons(raw: string | undefined): ReflexionLesson[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ReflexionLesson =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as ReflexionLesson).lesson === 'string' &&
        typeof (item as ReflexionLesson).source === 'string' &&
        typeof (item as ReflexionLesson).created_at === 'string'
    );
  } catch {
    return [];
  }
}

/**
 * @summary Lee las lecciones del tenant (cronologicas, mas reciente al final).
 * @param tenantId - Tenant dueño del buffer.
 * @param max - Maximo de lecciones devueltas (las mas recientes).
 */
export function lessonsForTenant(tenantId: string, max = REFLEXION_MAX_LESSONS): ReflexionLesson[] {
  const lessons = parseLessons(getAppSetting(lessonsKey(tenantId)));
  return lessons.slice(-Math.max(1, max));
}

/**
 * @summary Normaliza el texto de una leccion: una sola linea, sin espacios de
 * mas (las lineas se inyectan como bullets del prompt del critic).
 */
function normalizeLesson(lesson: string): string {
  return lesson.replace(/\s+/g, ' ').trim();
}

/**
 * @summary Guarda una leccion verbal breve en el buffer del tenant.
 * @description Recorta a las `maxLessons` mas recientes (descarta las viejas).
 * Defensivo: tenant vacio o leccion sin texto util -> null y no escribe nada.
 * @returns La leccion persistida (con timestamp) o null si no era guardable.
 */
export function recordLesson(
  tenantId: string,
  lesson: string,
  opts: { source: string; maxLessons?: number }
): ReflexionLesson | null {
  if (!tenantId || typeof lesson !== 'string') return null;
  const text = normalizeLesson(lesson).slice(0, LESSON_MAX_CHARS);
  if (!text) return null;
  const entry: ReflexionLesson = {
    lesson: text,
    source: opts.source || 'unknown',
    created_at: new Date().toISOString(),
  };
  const maxLessons = Math.max(1, opts.maxLessons ?? REFLEXION_MAX_LESSONS);
  const next = [...parseLessons(getAppSetting(lessonsKey(tenantId))), entry].slice(-maxLessons);
  setAppSetting(lessonsKey(tenantId), JSON.stringify(next));
  return entry;
}

/**
 * @summary Prompt corto para destilar la leccion del ciclo cerrado.
 * @description Las razones del veredicto son la materia prima de la leccion;
 * sin ellas (PASS tras revision sin razones) el prompt pide una regla generica
 * de criterio a partir de lo corregido.
 */
function buildLessonPrompt(cycle: ReflexionCycle): string {
  const outcome =
    cycle.verdict === 'PASS'
      ? `PASS despues de ${cycle.revisionCount} revision(es) (el primer borrador recibio REVISE)`
      : `FAIL con escalacion a humano`;
  const reasons = (cycle.reasons ?? []).map((reason) => `- ${reason}`).join('\n') || '(sin razones)';
  return [
    `Ciclo de evaluacion de un artefacto de marketing cerrado: ${outcome}.`,
    '',
    'Razones del veredicto final:',
    reasons,
    '',
    'Destila UNA leccion breve (maximo 20 palabras) y accionable para evaluar mejor la proxima vez:',
    'que conviene hacer o evitar en el artefacto segun lo que se corrigio o fallo.',
    'No menciones el veredicto ni este ciclo: escribila como regla de criterio',
    '(ej: "el claim Z requiere cita", "no usar tono X para canal Y").',
    '',
    'Responde SOLO con JSON: {"lesson":"..."}',
  ].join('\n');
}

/**
 * @summary Aprende del ciclo del critic cuando aporta (Reflexion, fase 3).
 * @description Solo aprende cuando hubo algo que corregir: PASS tras
 * revisiones (revisionCount > 0) o FAIL con razones. Un PASS de entrada no
 * genera leccion (nada que corregir) y un REVISE parcial no cierra ciclo. La
 * leccion sale por salida estructurada (chatWithSchema con schema corto,
 * transporte inyectable para tests) y ante cualquier fallo del LLM o del
 * storage no hace nada: fail-silently con log, jamas tumba al caller ni
 * guarda texto basura.
 * @returns La leccion persistida o null.
 */
export async function maybeLearnFromCycle(
  tenantId: string,
  cycle: ReflexionCycle,
  opts?: { llm?: ReflexionLlmFn }
): Promise<ReflexionLesson | null> {
  const reasons = Array.isArray(cycle.reasons) ? cycle.reasons.map(String) : [];
  const learnable =
    (cycle.verdict === 'PASS' && cycle.revisionCount > 0) ||
    (cycle.verdict === 'FAIL' && reasons.length > 0);
  if (!tenantId || !learnable) return null;
  try {
    const { chatWithSchema } = await import('./llm');
    const result = await chatWithSchema({
      prompt: buildLessonPrompt({ ...cycle, reasons }),
      system: 'Sos el critic de una plataforma de marketing. Respondes solo con el JSON pedido, sin prosa.',
      temperature: 0.2,
      maxTokens: 200,
      schema: LESSON_SCHEMA,
      ...(opts?.llm
        ? {
            generate: async (genOpts: { prompt: string; system?: string }) => ({
              success: true,
              text: await opts.llm!(genOpts.prompt, genOpts.system || ''),
              provider: 'injected',
              model: 'injected',
            }),
          }
        : {}),
    });
    const lesson = (result.data as { lesson?: unknown }).lesson;
    if (typeof lesson !== 'string' || !normalizeLesson(lesson)) return null;
    return recordLesson(tenantId, lesson, { source: LESSON_SOURCE_CRITIC_CYCLE });
  } catch (err) {
    logger.warn('[reflexion] no se pudo generar la leccion del ciclo:', err instanceof Error ? err.message : err);
    return null;
  }
}
