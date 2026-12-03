/**
 * cron.ts - Parser minimal de expresiones cron de 5 campos (CW-93, slice 2).
 *
 * Soporta: asterisco (cualquier valor), pasos cada N, valores sueltos,
 * listas separadas por coma y rangos con o sin paso, en los campos minuto
 * (0-59), hora (0-23), dia del mes (1-31), mes (1-12)
 * y dia de la semana (0-6, 0 = domingo).
 *
 * Semantica dom/dow: si AMBOS estan restringidos, vale la convencion Vixie
 * (dispara si cualquiera de los dos coincide); si uno es `*`, manda el otro.
 *
 * Sin dependencias externas: el panel no tiene parser de cron y no vale
 * agregar una solo para esto. El computo del proximo disparo avanza dia a
 * dia (no minuto a minuto), asi que expresiones raras como `0 0 29 2 *`
 * no cuelgan el tick.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

export interface CronSchedule {
  minute: Set<number>;
  hour: Set<number>;
  dom: Set<number> | null; // null = '*'
  month: Set<number>;
  dow: Set<number> | null; // null = '*', 0 = domingo
}

type ParsedField = { ok: true; any: boolean; set: Set<number> } | { ok: false };

const BOUNDS: Array<{ min: number; max: number; name: string }> = [
  { min: 0, max: 59, name: 'minuto' },
  { min: 0, max: 23, name: 'hora' },
  { min: 1, max: 31, name: 'dia del mes' },
  { min: 1, max: 12, name: 'mes' },
  { min: 0, max: 6, name: 'dia de la semana' },
];

function parseField(raw: string, bound: { min: number; max: number; name: string }): ParsedField {
  const field = raw.trim();
  if (field === '*') return { ok: true, any: true, set: new Set() };
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const p = part.trim();
    if (!p) return { ok: false };
    const stepMatch = p.match(/^(.+)\/(\d+)$/);
    const step = stepMatch ? Number(stepMatch[2]) : 1;
    if (!Number.isInteger(step) || step < 1) return { ok: false };
    const rangeRaw = stepMatch ? stepMatch[1] : p;
    let lo: number;
    let hi: number;
    if (rangeRaw === '*') {
      lo = bound.min;
      hi = bound.max;
    } else {
      const range = rangeRaw.split('-');
      lo = Number(range[0]);
      hi = range.length === 2 ? Number(range[1]) : stepMatch ? bound.max : lo;
      if (!Number.isInteger(lo) || !Number.isInteger(hi)) return { ok: false };
    }
    if (lo < bound.min || hi > bound.max || lo > hi) return { ok: false };
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  return out.size > 0 ? { ok: true, any: false, set: out } : { ok: false };
}

/**
 * @summary Parsea una expresion cron de 5 campos.
 * @returns La agenda o null si la expresion es invalida.
 */
export function parseCron(expression: string): CronSchedule | null {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const parsed = fields.map((f, i) => parseField(f, BOUNDS[i]));
  if (parsed.some((p) => !p.ok)) return null;
  const [m, h, d, mo, w] = parsed as Array<{ ok: true; any: boolean; set: Set<number> }>;
  return {
    minute: m.any ? new Set(Array.from({ length: 60 }, (_, i) => i)) : m.set,
    hour: h.any ? new Set(Array.from({ length: 24 }, (_, i) => i)) : h.set,
    dom: d.any ? null : d.set,
    month: mo.any ? new Set(Array.from({ length: 12 }, (_, i) => i + 1)) : mo.set,
    dow: w.any ? null : w.set,
  };
}

/**
 * @summary true si un instante (UTC) coincide con la agenda.
 */
export function cronMatches(schedule: CronSchedule, date: Date): boolean {
  if (!schedule.minute.has(date.getUTCMinutes())) return false;
  if (!schedule.hour.has(date.getUTCHours())) return false;
  if (!schedule.month.has(date.getUTCMonth() + 1)) return false;
  const domMatch = schedule.dom === null || schedule.dom.has(date.getUTCDate());
  const dowMatch = schedule.dow === null || schedule.dow.has(date.getUTCDay());
  // Ambos restringidos: convencion Vixie (OR). Uno solo restringido: ese manda.
  if (schedule.dom !== null && schedule.dow !== null) return domMatch || dowMatch;
  return domMatch && dowMatch;
}

/**
 * @summary Proximo instante (ms epoch UTC) en que la agenda dispara, estrictamente
 * despues de `fromMs`. Avanza dia a dia dentro del mes/anyo que correspondan;
 * da null si en ~5 anyos no hay coincidencia (expresion imposible).
 */
export function nextCronTime(schedule: CronSchedule, fromMs: number): number | null {
  const cursor = new Date(fromMs + 60 * 1000); // estrictamente despues
  cursor.setUTCSeconds(0, 0);
  const limit = fromMs + 5 * 366 * 24 * 60 * 60 * 1000;
  while (cursor.getTime() <= limit) {
    if (!schedule.month.has(cursor.getUTCMonth() + 1)) {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }
    const domMatch = schedule.dom === null || schedule.dom.has(cursor.getUTCDate());
    const dowMatch = schedule.dow === null || schedule.dow.has(cursor.getUTCDay());
    const dayOk =
      schedule.dom !== null && schedule.dow !== null ? domMatch || dowMatch : domMatch && dowMatch;
    if (!dayOk) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }
    for (const hour of [...schedule.hour].sort((a, b) => a - b)) {
      if (hour < cursor.getUTCHours()) continue;
      for (const minute of [...schedule.minute].sort((a, b) => a - b)) {
        const candidate = new Date(cursor);
        candidate.setUTCHours(hour, minute, 0, 0);
        // "Estrictamente despues" lo decide este chequeo contra fromMs: asi un
        // candidato igual al instante de partida se descarta sin pisar
        // candidatos validos de otro dia que caen a la misma hora/minuto.
        if (candidate.getTime() <= fromMs) continue;
        if (cronMatches(schedule, candidate)) return candidate.getTime();
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    cursor.setUTCHours(0, 0, 0, 0);
  }
  return null;
}

/**
 * @summary Proximo disparo de una expresion cron a partir de una fecha.
 * @returns Date o null si la expresion es invalida o no dispara en 5 anyos.
 */
export function cronNext(expression: string, from: Date): Date | null {
  const schedule = parseCron(expression);
  if (!schedule) return null;
  const ms = nextCronTime(schedule, from.getTime());
  return ms === null ? null : new Date(ms);
}
