/**
 * cron.test.ts - Test suite del parser cron de 5 campos (CW-93, slice 1).
 *
 * Cubre: parseo de campos (asterisco, pasos cada N, valores, listas, rangos
 * con y sin paso),
 * expresiones invalidas (null, no excepciones), semantica dom/dow Vixie
 * (OR si ambos restringidos), coincidencia de instantes y computo del
 * proximo disparo (dia a dia, estrictamente despues, imposibles dan null).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { parseCron, cronMatches, nextCronTime, cronNext } from './cron';

describe('parseCron', () => {
  it('acepta el formato basico de 5 campos', () => {
    expect(parseCron('* * * * *')).not.toBeNull();
    expect(parseCron('0 9 * * *')).not.toBeNull();
    expect(parseCron('30 14 1 1 0')).not.toBeNull();
  });

  it('rechaza expresiones con cantidad de campos distinta de 5', () => {
    expect(parseCron('* * * *')).toBeNull();
    expect(parseCron('* * * * * *')).toBeNull();
    expect(parseCron('')).toBeNull();
  });

  it('rechaza valores fuera de rango', () => {
    expect(parseCron('60 * * * *')).toBeNull(); // minuto 0-59
    expect(parseCron('* 24 * * *')).toBeNull(); // hora 0-23
    expect(parseCron('* * 0 * *')).toBeNull(); // dom 1-31
    expect(parseCron('* * * 13 *')).toBeNull(); // mes 1-12
    expect(parseCron('* * * * 7')).toBeNull(); // dow 0-6
  });

  it('rechaza rangos invertidos y pasos invalidos', () => {
    expect(parseCron('30-10 * * * *')).toBeNull();
    expect(parseCron('*/0 * * * *')).toBeNull();
    expect(parseCron('a * * * *')).toBeNull();
    expect(parseCron('1,,2 * * * *')).toBeNull();
  });

  it('parsea pasos, listas y rangos con paso', () => {
    const every15 = parseCron('*/15 * * * *')!;
    expect(every15.minute.has(0)).toBe(true);
    expect(every15.minute.has(15)).toBe(true);
    expect(every15.minute.has(45)).toBe(true);
    expect(every15.minute.has(16)).toBe(false);

    const list = parseCron('0,30 9 * * *')!;
    expect(list.minute.has(0)).toBe(true);
    expect(list.minute.has(30)).toBe(true);
    expect(list.minute.has(15)).toBe(false);

    const range = parseCron('0 9-17/4 * * *')!;
    expect(range.hour.has(9)).toBe(true);
    expect(range.hour.has(13)).toBe(true);
    expect(range.hour.has(17)).toBe(true);
    expect(range.hour.has(10)).toBe(false);
  });
});

describe('cronMatches / semantica dom-dow', () => {
  it('dom y dow restringidos: convencion Vixie (OR)', () => {
    // '0 0 1 * 0': domingo (dow 0) O dia 1 del mes.
    const s = parseCron('0 0 1 * 0')!;
    const aSunday = new Date(Date.UTC(2026, 8, 6, 0, 0)); // 2026-09-06 es domingo
    const firstOfMonth = new Date(Date.UTC(2026, 8, 1, 0, 0)); // 2026-09-01 es martes
    const aTuesday = new Date(Date.UTC(2026, 8, 8, 0, 0));
    expect(s.dow!.has(0)).toBe(true);
    expect(s.dom!.has(1)).toBe(true);
    expect(cronMatches(s, aSunday)).toBe(true);
    expect(cronMatches(s, firstOfMonth)).toBe(true);
    expect(cronMatches(s, aTuesday)).toBe(false);
  });

  it('solo dom restringido: manda el dom', () => {
    const s = parseCron('0 0 15 * *')!;
    expect(cronMatches(s, new Date(Date.UTC(2026, 8, 15, 0, 0)))).toBe(true);
    expect(cronMatches(s, new Date(Date.UTC(2026, 8, 14, 0, 0)))).toBe(false);
  });

  it('wildcards en dom/dow: cualquier dia', () => {
    const s = parseCron('0 12 * * *')!;
    expect(cronMatches(s, new Date(Date.UTC(2026, 8, 16, 12, 0)))).toBe(true);
    expect(cronMatches(s, new Date(Date.UTC(2026, 8, 16, 12, 1)))).toBe(false);
    expect(cronMatches(s, new Date(Date.UTC(2026, 8, 16, 13, 0)))).toBe(false);
  });
});

describe('nextCronTime', () => {
  it('devuelve el proximo disparo estrictamente despues de "from"', () => {
    const s = parseCron('0 9 * * *')!;
    const from = Date.UTC(2026, 8, 16, 9, 0); // justo en el disparo
    const next = nextCronTime(s, from)!;
    expect(new Date(next).toISOString()).toBe(new Date(Date.UTC(2026, 8, 17, 9, 0)).toISOString());
  });

  it('dentro del mismo dia toma la hora/minuto siguiente', () => {
    const s = parseCron('30 9 * * *')!;
    const from = Date.UTC(2026, 8, 16, 8, 0);
    const next = nextCronTime(s, from)!;
    expect(new Date(next).toISOString()).toBe(new Date(Date.UTC(2026, 8, 16, 9, 30)).toISOString());
  });

  it('salta meses que no estan en la agenda', () => {
    const s = parseCron('0 0 1 1 *')!; // 1 de enero
    const from = Date.UTC(2026, 8, 16, 0, 0);
    const next = nextCronTime(s, from)!;
    expect(new Date(next).toISOString()).toBe(new Date(Date.UTC(2027, 0, 1, 0, 0)).toISOString());
  });

  it('expresion imposible (30 de febrero) devuelve null en vez de colgar', () => {
    const s = parseCron('0 0 30 2 *')!;
    expect(nextCronTime(s, Date.UTC(2026, 0, 1))).toBeNull();
  });

  it('cronNext devuelve null para expresiones invalidas', () => {
    expect(cronNext('no es cron', new Date())).toBeNull();
  });
});
