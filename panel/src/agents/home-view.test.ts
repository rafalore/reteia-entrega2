/**
 * home-view.test.ts - Test suite de la vista del home agéntico (CW-138, H3).
 *
 * Cubre: cards filtradas por el catálogo del tenant (CRM/inbox OFF = card
 * ausente; core siempre presentes), página con flag OFF (200 con CTA al
 * wizard de activación, sin chat — fail-closed coherente con el 404 del
 * POST), página con flag ON (chat embebido con aria-live, sección de brief,
 * botones "Preguntar al asistente" con data-home-question), brief cacheado
 * renderizado y escape de HTML del usuario.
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
import { CRM_GENERIC_FEATURE } from '../crm/service';
import { HOME_AGENTIC_FEATURE } from './home-feature';
import { regenerateHomeBrief } from './home-brief';
import { __setHomeToolFaultForTest } from './home-tools';
import { homeCards, renderHomePage } from './home-view';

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
});

describe('homeCards (filtradas por módulos del tenant)', () => {
  it('core siempre presentes con el flag ON; CRM ausente por default', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const keys = homeCards(t).map((c) => c.key);
    expect(keys).toContain('resumen_hoy');
    expect(keys).toContain('estado_cuentas_redes');
    expect(keys).toContain('proximas_publicaciones');
    // social_inbox es default-ON en el panel (no está en DEFAULT_OFF_FEATURES).
    expect(keys).toContain('inbox_pendientes');
    expect(keys).not.toContain('leads_nuevos');
  });

  it('inbox_pendientes desaparece con social_inbox OFF explícito del tenant', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    setOverride('social_inbox', false, t);
    const keys = homeCards(t).map((c) => c.key);
    expect(keys).not.toContain('inbox_pendientes');
  });

  it('inbox_pendientes aparece solo con social_inbox ON del tenant', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    setOverride('social_inbox', true, t);
    const keys = homeCards(t).map((c) => c.key);
    expect(keys).toContain('inbox_pendientes');
  });

  it('leads_nuevos aparece solo con el CRM genérico ON del tenant', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    setOverride(CRM_GENERIC_FEATURE, true, t);
    const keys = homeCards(t).map((c) => c.key);
    expect(keys).toContain('leads_nuevos');
  });

  it('crear_borrador (write) no tiene card: es acción, no dimensión', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const keys = homeCards(t).map((c) => c.key);
    expect(keys).not.toContain('crear_borrador');
  });

  it('cada card tiene link al módulo y pregunta para el chat', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    for (const card of homeCards(t)) {
      // resumen_hoy vive en el dashboard raíz (/admin); el resto en subrutas.
      expect(card.link === '/admin' || card.link.startsWith('/admin/')).toBe(true);
      expect(card.question.trim().length).toBeGreaterThan(0);
      expect(card.metric.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('renderHomePage con flag OFF (fail-closed)', () => {
  it('responde página con CTA al wizard y sin chat', () => {
    const t = track(tenant());
    const html = renderHomePage(t, { user: { username: 'admin', role: 'admin' } });
    expect(html).toContain('/admin/wizard/home-agentico');
    expect(html).not.toContain('home-chat-form');
    expect(html).not.toContain('data-home-question');
  });
});

describe('renderHomePage con flag ON', () => {
  it('renderiza saludo con contexto temporal, brief, cards y chat embebido', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const html = renderHomePage(t, { user: { username: 'admin', role: 'admin' }, nowMs: new Date('2026-09-27T09:00:00-03:00').getTime() });
    expect(html).toContain('Brief de hoy');
    expect(html).toContain('home-chat-form');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('data-home-question');
    expect(html).toContain('/admin/home/chat');
    // Saludo por hora local (9 AM -> "Buen día") + fecha capitalizada.
    expect(html).toContain('Buen día');
    // Sin CTA de activación: el módulo ya está ON.
    expect(html).not.toContain('/admin/wizard/home-agentico');
  });

  it('renderiza el brief cacheado con sus acciones', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    regenerateHomeBrief(t, new Date('2026-09-27T09:00:00-03:00').getTime());
    const html = renderHomePage(t, { user: { username: 'admin', role: 'admin' }, nowMs: new Date('2026-09-27T09:30:00-03:00').getTime() });
    expect(html).toContain('Regenerar brief');
    expect(html).toContain('home-brief-lines');
    // Al menos una acción sugerida con link interno.
    expect(html).toMatch(/home-brief-actions/);
  });

  it('sin brief del día muestra estado vacío educativo con acción', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const html = renderHomePage(t, { user: { username: 'admin', role: 'admin' }, nowMs: Date.now() });
    expect(html).toContain('Generar brief');
    expect(html).toContain('home_brief_enabled');
  });

  it('escapa el nombre de usuario (sin XSS por el saludo)', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    const html = renderHomePage(t, { user: { username: '<script>alert(1)</script>', role: 'admin' } });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('homeCards determinista ante fallo de resumen_hoy (regresión visual)', () => {
  const FIXED_NOW = new Date('2026-09-27T09:00:00-03:00').getTime();

  // Limpieza defensiva: la fault injection es estado de módulo compartido por
  // el proceso de test; siempre volver a null (producción) entre tests.
  afterEach(() => {
    __setHomeToolFaultForTest(null);
  });

  it('ok:false: la card no se omite y conserva el primer lugar del grid', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    __setHomeToolFaultForTest('resumen_hoy', 'error');
    const cards = homeCards(t);
    expect(cards.length).toBeGreaterThan(0);
    expect(cards[0].key).toBe('resumen_hoy');
    expect(cards[0].metric).toBe('No disponible');
    expect(cards.map((c) => c.key)).toContain('estado_cuentas_redes');
    expect(cards.map((c) => c.key)).toContain('inbox_pendientes');
  });

  it('ok:false: renderHomePage es estable (mismo HTML en 2 invocaciones)', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    __setHomeToolFaultForTest('resumen_hoy', 'error');
    const opts = { user: { username: 'admin', role: 'admin' }, nowMs: FIXED_NOW };
    const html1 = renderHomePage(t, opts);
    const html2 = renderHomePage(t, opts);
    expect(html1).toBe(html2);
    expect(html1).toContain('Resumen de hoy');
    expect(html1).toContain('No disponible');
    expect(html1).toContain('Cuentas conectadas');
  });

  it('excepción: la card no se omite y renderHomePage es estable', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, t);
    __setHomeToolFaultForTest('resumen_hoy', 'throw');
    const opts = { user: { username: 'admin', role: 'admin' }, nowMs: FIXED_NOW };
    const html1 = renderHomePage(t, opts);
    const html2 = renderHomePage(t, opts);
    expect(html1).toBe(html2);
    expect(html1).toContain('Resumen de hoy');
    expect(html1).toContain('No disponible');
    expect(html1).toContain('Cuentas conectadas');
  });
});
