/*
 * time-context.test.ts - Tests de la inyeccion del contexto temporal del tenant
 * en los system prompts de los LLM.
 *
 * Cubre: construccion del bloque (marcador + fecha/hora + zona horaria),
 * fallback a UTC sin zona configurada o con zona invalida, lectura de la zona
 * desde app_settings, sistema vacio (el bloque va como system completo),
 * append al system existente, idempotencia (no duplica el bloque) y user
 * prompt nunca modificado. Ningun test hace llamadas de red ni usa el
 * panel real.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll } from 'bun:test';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

type TimeContextModule = typeof import('./time-context');
type DbModule = typeof import('./db');
let tc: TimeContextModule;
let dbMod: DbModule;

describe('time-context (contexto temporal del tenant en LLM)', () => {
  beforeAll(async () => {
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    const dir = mkdtempSync(join(tmpdir(), 'time-context-test-'));
    process.env.DATABASE_PATH = join(dir, 'test.db');
    dbMod = await import(`./db?tc-test=${Date.now()}`);
    dbMod.db.exec(`CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    tc = await import(`./time-context?tc-test=${Date.now()}`);
  });

  it('el bloque contiene el marcador, la fecha/hora y la zona horaria explicita', () => {
    const fixed = new Date('2026-09-23T20:30:45Z');
    const block = tc.buildTimeContext(fixed, 'America/Argentina/Buenos_Aires');
    expect(block).toContain(tc.TIME_CONTEXT_MARKER);
    expect(block).toContain('zona horaria: America/Argentina/Buenos_Aires');
    expect(block).toMatch(/Fecha y hora actual del tenant:/);
    // 20:30 UTC == 17:30 en Buenos Aires (UTC-3).
    expect(block).toContain('17:30:45');
  });

  it('sin zona configurada usa UTC como fallback', () => {
    expect(tc.getTenantTimezone()).toBe('UTC');
    const fixed = new Date('2026-09-23T20:30:45Z');
    const block = tc.buildTimeContext(fixed);
    expect(block).toContain('zona horaria: UTC');
    expect(block).toContain('20:30:45');
  });

  it('lee la zona del tenant desde app_settings, con fallback ante zona invalida', () => {
    dbMod.setAppSetting('panel_timezone', 'America/Mexico_City');
    expect(tc.getTenantTimezone()).toBe('America/Mexico_City');
    dbMod.setAppSetting('panel_timezone', 'Zona/Invalida');
    expect(tc.getTenantTimezone()).toBe('UTC');
    dbMod.setAppSetting('panel_timezone', '');
    expect(tc.getTenantTimezone()).toBe('UTC');
  });

  it('con system vacio el bloque completo va como system y el prompt no se toca', () => {
    const { system, prompt } = tc.withTimeContext(undefined, 'Escribí un post.');
    expect(system).toContain(tc.TIME_CONTEXT_MARKER);
    expect(prompt).toBe('Escribí un post.');
  });

  it('con system existente appendea el bloque al final', () => {
    const { system, prompt } = tc.withTimeContext('Sos el asistente del panel.', 'Hola');
    expect(system.startsWith('Sos el asistente del panel.')).toBe(true);
    expect(system).toContain(tc.TIME_CONTEXT_MARKER);
    expect(system.indexOf(tc.TIME_CONTEXT_MARKER)).toBeGreaterThan('Sos el asistente del panel.'.length);
    expect(prompt).toBe('Hola');
  });

  it('es idempotente: aplicar dos veces no duplica el bloque', () => {
    const once = tc.withTimeContext('Sistema base.', 'P');
    const twice = tc.withTimeContext(once.system, 'P');
    const occurrences = twice.system.split(tc.TIME_CONTEXT_MARKER).length - 1;
    expect(occurrences).toBe(1);
    expect(twice.system).toBe(once.system);
  });

  it('system con espacios vacios se trata como ausente', () => {
    const { system } = tc.withTimeContext('   ', 'P');
    expect(system.trim().startsWith(tc.TIME_CONTEXT_MARKER)).toBe(true);
  });

  it('nunca lanza con zona invalida explicita', () => {
    const block = tc.buildTimeContext(new Date(), 'Not/AZone');
    expect(block).toContain('zona horaria: UTC');
  });

  it('sin idioma configurado el locale del tenant es es-AR', () => {
    dbMod.setAppSetting('panel_language', '');
    expect(tc.getTenantLocale()).toBe('es-AR');
  });

  it('lee el idioma del tenant desde app_settings (es/en/pt, con fallback)', () => {
    dbMod.setAppSetting('panel_language', 'en');
    expect(tc.getTenantLocale()).toBe('en-US');
    dbMod.setAppSetting('panel_language', 'PT');
    expect(tc.getTenantLocale()).toBe('pt-BR');
    dbMod.setAppSetting('panel_language', 'fr');
    expect(tc.getTenantLocale()).toBe('es-AR');
    dbMod.setAppSetting('panel_language', 'es');
    expect(tc.getTenantLocale()).toBe('es-AR');
  });

  it('el idioma configurado cambia el formato de fecha y se anuncia en el bloque', () => {
    dbMod.setAppSetting('panel_language', 'en');
    const fixed = new Date('2026-09-23T20:30:45Z');
    const block = tc.buildTimeContext(fixed, 'UTC');
    // Con locale en-US el mes va en ingles.
    expect(block).toContain('September');
    expect(block).toContain('Idioma configurado del panel: en-US.');
    dbMod.setAppSetting('panel_language', 'es');
  });
});
