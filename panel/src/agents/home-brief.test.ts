/**
 * home-brief.test.ts - Test suite del brief proactivo del home (CW-138, H4).
 *
 * Cubre: settings fail-closed (OFF por default, hora configurable con default
 * 8), generación determinística (sin LLM) con líneas y acciones por dimensión,
 * cache por día (el segundo tick del mismo día NO regenera), regeneración a
 * pedido (invalida y regenera), candidatos (solo tenants con flag
 * home_agentico ON) e independencia del flag agentic_runtime.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, afterEach } from 'bun:test';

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

import { randomUUID } from 'node:crypto';
import { db, setFeatureOverride, deleteFeatureOverride } from '../db';
import { HOME_AGENTIC_FEATURE } from './home-feature';
import {
  homeBriefSettings,
  homeBriefLocalParts,
  generateHomeBrief,
  getHomeBrief,
  regenerateHomeBrief,
  homeBriefCandidateTenants,
  processDueHomeBriefs,
} from './home-brief';

const BRIEF_KEYS = ['home_brief_enabled', 'home_brief_hour'];

function tenant(): string {
  return `t-${randomUUID()}`;
}

const usedTenants: string[] = [];
const touchedOverrides: Array<{ feature: string; tenant: string }> = [];

function track(id: string): string {
  usedTenants.push(id);
  return id;
}

function setOverride(feature: string, enabled: boolean, tenantId?: string): void {
  setFeatureOverride(feature, enabled, tenantId);
  touchedOverrides.push({ feature, tenant: tenantId ?? '' });
}

function setSetting(key: string, value: string): void {
  db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  BRIEF_KEYS.push(key);
}

afterEach(() => {
  while (touchedOverrides.length) {
    const o = touchedOverrides.pop()!;
    deleteFeatureOverride(o.feature, o.tenant || undefined);
  }
  while (usedTenants.length) {
    const id = usedTenants.pop()!;
    db.prepare('DELETE FROM agent_audit_log WHERE tenant_id = ?').run(id);
    db.prepare('DELETE FROM blackboard_entries WHERE tenant_id = ?').run(id);
    db.prepare('DELETE FROM agent_runs WHERE tenant_id = ?').run(id);
    db.prepare(`DELETE FROM app_settings WHERE key LIKE 'home_brief:${id}:%'`).run(id);
  }
  while (BRIEF_KEYS.length) {
    const key = BRIEF_KEYS.pop()!;
    db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
  }
});

/** Instantánea fija a las 9 AM en Buenos Aires (pasada la hora default). */
function atNineAm(): number {
  // 2026-09-27T09:00:00-03:00 — hora local del tenant ya pasada.
  return new Date('2026-09-27T09:00:00-03:00').getTime();
}

describe('home-brief settings (fail-closed)', () => {
  it('OFF por default: sin setting, no está habilitado', () => {
    expect(homeBriefSettings().enabled).toBe(false);
  });

  it('hour default 8 y configurable entre 0 y 23', () => {
    expect(homeBriefSettings().hour).toBe(8);
    setSetting('home_brief_hour', '6');
    expect(homeBriefSettings().hour).toBe(6);
    setSetting('home_brief_hour', '99');
    expect(homeBriefSettings().hour).toBe(8);
  });

  it('home_brief_enabled acepta true y 1', () => {
    setSetting('home_brief_enabled', 'true');
    expect(homeBriefSettings().enabled).toBe(true);
    setSetting('home_brief_enabled', '1');
    expect(homeBriefSettings().enabled).toBe(true);
  });
});

describe('homeBriefLocalParts', () => {
  it('devuelve fecha yyyy-mm-dd y hora en la zona del tenant', () => {
    const parts = homeBriefLocalParts(new Date('2026-09-27T09:30:00-03:00').getTime(), 'America/Argentina/Buenos_Aires');
    expect(parts.date).toBe('2026-09-27');
    expect(parts.hour).toBe(9);
  });

  it('caé a hora local del proceso con zona inválida (nunca tira)', () => {
    const parts = homeBriefLocalParts(Date.now(), 'Zona/Inexistente');
    expect(parts.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(parts.hour).toBeGreaterThanOrEqual(0);
    expect(parts.hour).toBeLessThanOrEqual(23);
  });
});

describe('generateHomeBrief (determinístico, sin LLM)', () => {
  it('genera líneas y al menos una acción, con copy genérico', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const brief = generateHomeBrief(t, atNineAm());
    expect(brief.date).toBe('2026-09-27');
    expect(brief.lines.length).toBeGreaterThan(0);
    expect(brief.actions.length).toBeGreaterThanOrEqual(1);
    expect(brief.actions.length).toBeLessThanOrEqual(3);
    const serialized = JSON.stringify(brief);
    expect(serialized).not.toContain('Comway');
    expect(serialized).not.toContain('ISP');
  });

  it('es estable: dos generaciones iguales dan el mismo contenido', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const a = generateHomeBrief(t, atNineAm());
    const b = generateHomeBrief(t, atNineAm());
    expect(a.lines).toEqual(b.lines);
    expect(a.actions).toEqual(b.actions);
  });

  it('con todo en orden avisa que no hay pendientes y sugiere preguntarle al asistente', () => {
    const t = track(tenant());
    // Inbox rows left by other test files would show as pending: start from an empty inbox (test DB).
    db.prepare('DELETE FROM social_inbox_items').run();
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const brief = generateHomeBrief(t, atNineAm());
    expect(brief.lines.some((l) => l.includes('Todo en orden') || l.includes('todo al día') || l.includes('publicación'))).toBe(true);
  });
});

describe('cache por día y regeneración', () => {
  it('getHomeBrief devuelve undefined sin brief y el cacheado después', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    expect(getHomeBrief(t, atNineAm())).toBeUndefined();
    const brief = regenerateHomeBrief(t, atNineAm());
    const cached = getHomeBrief(t, atNineAm());
    expect(cached).not.toBeUndefined();
    expect(cached!.lines).toEqual(brief.lines);
  });

  it('regenerate invalida el del día y genera uno nuevo', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const first = regenerateHomeBrief(t, atNineAm());
    const second = regenerateHomeBrief(t, atNineAm() + 60 * 1000);
    expect(second.generated_at).not.toBe(first.generated_at);
    expect(getHomeBrief(t, atNineAm())!.generated_at).toBe(second.generated_at);
  });

  it('el tick genera una sola vez al día (el segundo no regenera)', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    setSetting('home_brief_enabled', 'true');
    const generated1 = processDueHomeBriefs(atNineAm());
    expect(generated1).toContain(t);
    const cached = getHomeBrief(t, atNineAm());
    const generated2 = processDueHomeBriefs(atNineAm() + 60 * 1000);
    expect(generated2).not.toContain(t);
    expect(getHomeBrief(t, atNineAm())!.generated_at).toBe(cached!.generated_at);
  });

  it('respeta la hora configurada: antes de la hora no genera', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    setSetting('home_brief_enabled', 'true');
    setSetting('home_brief_hour', '10');
    // 9 AM local: todavía no es la hora.
    expect(processDueHomeBriefs(atNineAm())).not.toContain(t);
    // 10:30 AM local: corresponde.
    const later = new Date('2026-09-27T10:30:00-03:00').getTime();
    expect(processDueHomeBriefs(later)).toContain(t);
  });
});

describe('processDueHomeBriefs (fail-closed y candidatos)', () => {
  it('con el setting OFF no genera nada aunque el flag del tenant esté ON', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    expect(processDueHomeBriefs(atNineAm())).not.toContain(t);
    expect(getHomeBrief(t, atNineAm())).toBeUndefined();
  });

  it('sin flag home_agentico ON no es candidato (independiente del runtime)', () => {
    const t = track(tenant());
    setSetting('home_brief_enabled', 'true');
    expect(homeBriefCandidateTenants()).not.toContain(t);
    expect(processDueHomeBriefs(atNineAm())).not.toContain(t);
  });

  it('el flag del tenant lo vuelve candidato sin necesidad de agentic_runtime', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    setSetting('home_brief_enabled', 'true');
    expect(homeBriefCandidateTenants()).toContain(t);
  });
});
