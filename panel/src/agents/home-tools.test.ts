/**
 * home-tools.test.ts - Test suite de las tools agénticas del home (CW-138, H1).
 *
 * Cubre: catálogo dinámico por módulos activos (inbox_pendientes exige
 * social_inbox ON; leads_nuevos exige CRM genérico ON; las core siempre están),
 * flag home_agentico (default OFF real, override por tenant y global,
 * fail-closed), guardrail write de crear_borrador (propuesta con
 * requires 'human_approval', SIN efecto real en drafts), aplicación con actor
 * humano (applyHomeProposal crea el draft en status 'pending'), sanitizer
 * recursivo de credenciales (token/secret/password/api_key/credential) y
 * aislamiento por tenant (el catálogo de uno no filtra al otro).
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
import { db, createAgentRun, setBlackboardEntry, setFeatureOverride, deleteFeatureOverride } from '../db';
import { CRM_GENERIC_FEATURE } from '../crm/service';
import { HOME_AGENTIC_FEATURE, isHomeAgenticEnabled } from './home-feature';
import {
  HOME_TOOL_NAMES,
  HOME_PROPOSAL_KIND,
  isHomeTool,
  sanitizeHomeValue,
  homeToolCatalog,
  runHomeTool,
  applyHomeProposal,
} from './home-tools';

function tenant(): string {
  return `t-${randomUUID()}`;
}

/** Tenantes y claves de override/settings tocados, para limpiar tras cada test. */
const usedTenants: string[] = [];
const touchedOverrides: Array<{ feature: string; tenant: string }> = [];

function track(id: string): string {
  usedTenants.push(id);
  return id;
}

function setOverride(feature: string, enabled: boolean, tenantId?: string): void {
  // OBLIGATORIO vía setFeatureOverride: getFeatureOverride lee una caché
  // cargada una sola vez por proceso; un INSERT directo quedaría invisible.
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
  }
});

function catalogNames(tenantId?: string): string[] {
  return homeToolCatalog(tenantId).map((t) => t.name);
}

describe('home_agentico flag (opt-in estricto, fail-closed)', () => {
  it('default OFF real: sin override, el flag está apagado', () => {
    const t = track(tenant());
    // Sin ninguna fila para este tenant ni feature nueva, falla cerrado.
    expect(isHomeAgenticEnabled(t)).toBe(false);
  });

  it('override del tenant lo prende solo para ese tenant', () => {
    const on = track(tenant());
    const off = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true, on);
    expect(isHomeAgenticEnabled(on)).toBe(true);
    expect(isHomeAgenticEnabled(off)).toBe(false);
  });

  it('override global prende el flag para tenants sin fila propia', () => {
    const t = track(tenant());
    setOverride(HOME_AGENTIC_FEATURE, true);
    try {
      expect(isHomeAgenticEnabled(t)).toBe(true);
    } finally {
      db.prepare(`DELETE FROM feature_overrides WHERE tenant_id = '' AND feature = ?`).run(HOME_AGENTIC_FEATURE);
    }
  });
});

describe('homeToolCatalog (dinámico por módulos activos)', () => {
  it('las tools core siempre están y crear_borrador es la única write', () => {
    const t = track(tenant());
    const names = catalogNames(t);
    expect(names).toContain('resumen_hoy');
    expect(names).toContain('estado_cuentas_redes');
    expect(names).toContain('proximas_publicaciones');
    expect(names).toContain('crear_borrador');
    const writes = homeToolCatalog(t).filter((x) => x.write).map((x) => x.name);
    expect(writes).toEqual(['crear_borrador']);
  });

  it('inbox_pendientes exige social_inbox ON (mismo override que el toggle manual)', () => {
    const on = track(tenant());
    const off = track(tenant());
    setOverride('social_inbox', true, on);
    setOverride('social_inbox', false, off);
    expect(catalogNames(on)).toContain('inbox_pendientes');
    expect(catalogNames(off)).not.toContain('inbox_pendientes');
  });

  it('leads_nuevos exige CRM genérico ON y devuelve solo campos seguros', () => {
    const on = track(tenant());
    const off = track(tenant());
    setOverride(CRM_GENERIC_FEATURE, true, on);
    setOverride(CRM_GENERIC_FEATURE, false, off);
    expect(catalogNames(on)).toContain('leads_nuevos');
    expect(catalogNames(off)).not.toContain('leads_nuevos');

    const out = runHomeTool('leads_nuevos', {}, { tenantId: on });
    expect(out.ok).toBe(true);
    if (!out.ok) throw new Error('leads_nuevos debería funcionar con CRM ON');
    // Sin filas en crm_sync_queue: lista vacía, no error.
    expect((out.value as { leads: unknown[] }).leads).toEqual([]);

    // Tool apagada para el tenant: el dispatch también la rechaza.
    const denied = runHomeTool('leads_nuevos', {}, { tenantId: off });
    expect(denied.ok).toBe(false);
  });

  it('aislamiento: el catálogo de un tenant no filtra al de otro', () => {
    const a = track(tenant());
    const b = track(tenant());
    setOverride('social_inbox', true, a);
    setOverride('social_inbox', false, b);
    setOverride(CRM_GENERIC_FEATURE, false, a);
    setOverride(CRM_GENERIC_FEATURE, true, b);
    expect(catalogNames(a)).toContain('inbox_pendientes');
    expect(catalogNames(a)).not.toContain('leads_nuevos');
    expect(catalogNames(b)).not.toContain('inbox_pendientes');
    expect(catalogNames(b)).toContain('leads_nuevos');
  });

  it('isHomeTool reconoce solo la allowlist del home', () => {
    for (const n of HOME_TOOL_NAMES) expect(isHomeTool(n)).toBe(true);
    expect(isHomeTool('crm.lead.list')).toBe(false);
    expect(isHomeTool('delete_drafts')).toBe(false);
    expect(isHomeTool(undefined)).toBe(false);
  });
});

describe('sanitizeHomeValue (nunca exponer credenciales)', () => {
  it('elimina claves token/secret/password/api_key/credential en cualquier nivel', () => {
    const dirty = {
      metrics: { posts: 3 },
      account: { access_token: 'abc', profile: { password: 'x', api_key: 'k', name: 'ok' } },
      items: [{ credential: 'c', value: 1 }, { token: 't' }],
      client_secret: 's',
    };
    const clean = sanitizeHomeValue(dirty) as Record<string, any>;
    expect(clean.client_secret).toBeUndefined();
    expect(clean.metrics).toEqual({ posts: 3 });
    expect(clean.account.access_token).toBeUndefined();
    expect(clean.account.profile.password).toBeUndefined();
    expect(clean.account.profile.api_key).toBeUndefined();
    expect(clean.account.profile.name).toBe('ok');
    // El item que queda vacío tras sanear sigue presente ({}); el que conserva
    // datos no sensibles se mantiene íntegro.
    expect(clean.items).toEqual([{ value: 1 }, {}]);
  });
});

describe('crear_borrador (write HITL: propone, nunca aplica)', () => {
  it('devuelve la propuesta con requires human_approval y NO crea el draft', () => {
    const t = track(tenant());
    const before = (db.prepare(`SELECT COUNT(*) AS c FROM drafts`).get() as { c: number }).c;
    const out = runHomeTool('crear_borrador', { title: 'Hola', content: 'Contenido del post' }, { tenantId: t });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.guardrail).toBe('home_write_requires_human_approval');
    const proposal = (out.value as { proposal: Record<string, unknown> }).proposal;
    expect(proposal.__kind).toBe(HOME_PROPOSAL_KIND);
    expect(proposal.requires).toBe('human_approval');
    expect(proposal.applied).toBe(false);
    const after = (db.prepare(`SELECT COUNT(*) AS c FROM drafts`).get() as { c: number }).c;
    expect(after).toBe(before); // sin efecto real
  });

  it('exige title y content no vacíos', () => {
    const t = track(tenant());
    expect(runHomeTool('crear_borrador', { title: '', content: 'x' }, { tenantId: t }).ok).toBe(false);
    expect(runHomeTool('crear_borrador', { title: 'x', content: '' }, { tenantId: t }).ok).toBe(false);
  });
});

describe('applyHomeProposal (efecto real solo con actor humano)', () => {
  it('crea el draft en status pending al aprobar el artefacto del nodo tools', () => {
    const t = track(tenant());
    const run = createAgentRun(t);
    const runId = run.id;
    const proposal = {
      __kind: HOME_PROPOSAL_KIND,
      action: 'crear_borrador',
      draft: {
        title: 'Propuesta de test',
        content: 'Cuerpo',
        content_type: 'post',
        category: 'general',
        country: 'both',
        keywords: 'test',
        network: null,
      },
      requires: 'human_approval',
      applied: false,
    };
    // Mismo shape que persiste el executor: { tool_results: [{ tool, ok, value }] }.
    setBlackboardEntry(runId, t, 'tools', { tool_results: [{ tool: 'crear_borrador', ok: true, value: { proposal } }] });

    const before = (db.prepare(`SELECT COUNT(*) AS c FROM drafts`).get() as { c: number }).c;
    const applied = applyHomeProposal(runId, 'tools', t, 'tester');
    expect(applied).not.toBeNull();
    if (!applied || !applied.ok) throw new Error('applyHomeProposal debería aplicar la propuesta');
    const after = (db.prepare(`SELECT COUNT(*) AS c FROM drafts`).get() as { c: number }).c;
    expect(after).toBe(before + 1);
    const draftId = (applied.value as { draftId: number }).draftId;
    const draft = db.prepare(`SELECT title, status FROM drafts WHERE id = ?`).get(draftId) as { title: string; status: string };
    expect(draft.title).toBe('Propuesta de test');
    expect(draft.status).toBe('pending');
    db.prepare('DELETE FROM drafts WHERE id = ?').run(draftId);
  });

  it('devuelve null para nodos sin propuesta home (no hace nada)', () => {
    const t = track(tenant());
    const run = createAgentRun(t);
    const runId = run.id;
    setBlackboardEntry(runId, t, 'tools', { tool_results: [{ tool: 'resumen_hoy', ok: true, value: { metrics: {} } }] });
    expect(applyHomeProposal(runId, 'tools', t, 'tester')).toBeNull();
    expect(applyHomeProposal(`run-${randomUUID()}`, 'tools', t, 'tester')).toBeNull();
  });
});
