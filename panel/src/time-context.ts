/**
 * @file time-context.ts
 * @brief Inyección de la fecha/hora del tenant en los system prompts de los LLM.
 *
 * @description
 * Los LLM (sobre todo modelos locales vía Ollama) no conocen la fecha/hora actual,
 * lo que provoca respuestas des-sincronizadas ("hoy", "mañana", planificación de
 * publicaciones, etc.). Este módulo construye un bloque de contexto temporal usando
 * la zona horaria configurada por el tenant (`panel_timezone`, definida en el wizard
 * general) y lo adjunta al system prompt de cada llamada, sin importar el proveedor.
 *
 * Reglas:
 *   - Idempotente: si el system ya contiene el marcador, no se duplica.
 *   - Si no hay system, el bloque completo se envía como system.
 *   - El user prompt nunca se modifica.
 *   - Fallback: si `panel_timezone` no está configurada o es inválida, se usa UTC.
 *
 * Related files:
 *   - `db.ts`: `getAppSetting` (lee `app_settings`).
 *   - `llm.ts` / `byok.ts`: consumidores de `withTimeContext`.
 */

import { getAppSetting } from './db';

/** Marcador de inicio del bloque; usado para evitar duplicados. */
export const TIME_CONTEXT_MARKER = '--- CONTEXTO TEMPORAL DEL TENANT ---';

/**
 * @summary Zona horaria configurada por el tenant.
 * @description Lee `panel_timezone` desde `app_settings` (campo del wizard general).
 * Fallback a UTC si no está definida o no es soportada por Intl.
 */
export function getTenantTimezone(): string {
  let tz = '';
  try {
    tz = (getAppSetting('panel_timezone') || '').trim();
  } catch {
    tz = '';
  }
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('es-AR', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

/** Mapa de los idiomas soportados por el wizard general a locales BCP-47. */
const PANEL_LOCALES: Record<string, string> = { es: 'es-AR', en: 'en-US', pt: 'pt-BR' };

/**
 * @summary Locale del panel configurado por el tenant.
 * @description Lee `panel_language` desde `app_settings` (campo del wizard general,
 * valores `es`/`en`/`pt`). Devuelve un locale BCP-47 válido para Intl, con
 * fallback a `es-AR` cuando no está configurado o no está soportado.
 */
export function getTenantLocale(): string {
  let lang = '';
  try {
    lang = (getAppSetting('panel_language') || '').trim().toLowerCase();
  } catch {
    lang = '';
  }
  return PANEL_LOCALES[lang] || 'es-AR';
}

/**
 * @summary Bloque de texto con la fecha/hora actual del tenant.
 * @description Formateada para que el LLM la use como referencia de "ahora",
 * incluyendo la zona horaria explícita e instrucciones de uso.
 * @param now - Fecha de referencia (default: ahora real).
 * @param timezone - Zona horaria (default: la configurada por el tenant).
 */
export function buildTimeContext(now: Date = new Date(), timezone?: string): string {
  const requested = (timezone || '').trim();
  let tz: string;
  if (requested) {
    try {
      new Intl.DateTimeFormat('es-AR', { timeZone: requested });
      tz = requested;
    } catch {
      tz = 'UTC';
    }
  } else {
    tz = getTenantTimezone();
  }
  let dateTime: string;
  const locale = getTenantLocale();
  try {
    dateTime = new Intl.DateTimeFormat(locale, {
      dateStyle: 'full',
      timeStyle: 'long',
      timeZone: tz,
      hour12: false,
    }).format(now);
  } catch {
    dateTime = now.toString();
  }

  return [
    TIME_CONTEXT_MARKER,
    `Fecha y hora actual del tenant: ${dateTime} (zona horaria: ${tz}).`,
    'Usá siempre esta fecha y hora como referencia de "ahora": interpretá fechas relativas ("hoy", "mañana", "la próxima semana"), planificá publicaciones y ordená eventos respecto a este momento.',
    'No la confundas con fechas del contexto.',
    `Idioma configurado del panel: ${locale}. Respondé en ese idioma salvo que el usuario pida explícitamente otro.`,
  ].join('\n');
}

/**
 * @summary Devuelve system+prompt garantizando que el contexto temporal llegue al LLM.
 * @param system - System prompt original (puede ser vacío/undefined).
 * @param prompt - User prompt (nunca se modifica).
 * @returns System (original + bloque temporal, o solo el bloque si no había system) y prompt intacto.
 */
export function withTimeContext(
  system: string | undefined,
  prompt: string
): { system: string; prompt: string } {
  const block = buildTimeContext();
  const sys = (system || '').trim();

  if (!sys) {
    return { system: block, prompt };
  }
  if (sys.includes(TIME_CONTEXT_MARKER)) {
    return { system: sys, prompt };
  }
  return { system: `${sys}\n\n${block}`, prompt };
}
