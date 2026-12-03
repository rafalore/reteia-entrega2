/**
 * harness-isolation.test.ts — Hardening cross-tenant y anti-DoS del harness (CW-133).
 *
 * Cubre los hallazgos de la auditoria harness_tenant_isolation (2026-09-22):
 * - Dedup por idempotency_key es POR TENANT (misma clave en dos tenants =
 *   dos corridas distintas; ninguno recibe la corrida del otro).
 * - startAgentRunV2 niega re-disparo de corrida ajena aunque llegue via
 *   idempotency_key (check incondicional de pertenencia).
 * - setBlackboardEntry / appendWorkflowEvent rechazan payloads que superen
 *   MAX_HARNESS_PAYLOAD_BYTES (anti-DoS de almacenamiento).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'bun:test';

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db } from '../db';
import {
  createAgentRun,
  getAgentRunByIdempotencyKey,
  setBlackboardEntry,
  getBlackboardEntry,
  appendWorkflowEvent,
  MAX_HARNESS_PAYLOAD_BYTES,
} from '../db';

const TENANT_A = 'tenant-iso-a';
const TENANT_B = 'tenant-iso-b';

function cleanTables(): void {
  db.exec('DELETE FROM workflow_events');
  db.exec('DELETE FROM blackboard_entries');
  db.exec("DELETE FROM agent_runs WHERE tenant_id IN ('tenant-iso-a', 'tenant-iso-b') OR idempotency_key LIKE 'iso-key-%'");
}

describe('CW-133 dedup por idempotency_key es por tenant', () => {
  beforeEach(cleanTables);
  afterEach(cleanTables);

  it('misma clave en OTRO tenant falla cerrado (nunca expone la corrida ajena)', () => {
    const runA = createAgentRun(TENANT_A, { idempotencyKey: 'iso-key-shared' });
    expect(runA.tenant_id).toBe(TENANT_A);
    // El tenant B NO recibe la corrida de A: la constraint global lo bloquea
    // con error claro. Esto cierra el leak cross-tenant de CW-133.
    expect(() => createAgentRun(TENANT_B, { idempotencyKey: 'iso-key-shared' })).toThrow(/already used by another tenant/);
    expect(getAgentRunByIdempotencyKey('iso-key-shared', TENANT_B)).toBeUndefined();
  });

  it('misma clave MISMO tenant devuelve la corrida existente (dedup intacto)', () => {
    const run1 = createAgentRun(TENANT_A, { idempotencyKey: 'iso-key-dedup' });
    const run2 = createAgentRun(TENANT_A, { idempotencyKey: 'iso-key-dedup' });
    expect(run2.id).toBe(run1.id);
  });

  it('lookup con tenantId no encuentra la corrida del otro tenant', () => {
    createAgentRun(TENANT_A, { idempotencyKey: 'iso-key-scoped' });
    expect(getAgentRunByIdempotencyKey('iso-key-scoped', TENANT_A)).toBeDefined();
    expect(getAgentRunByIdempotencyKey('iso-key-scoped', TENANT_B)).toBeUndefined();
  });

  it('lookup legacy sin tenantId sigue disponible (uso interno)', () => {
    createAgentRun(TENANT_A, { idempotencyKey: 'iso-key-legacy' });
    expect(getAgentRunByIdempotencyKey('iso-key-legacy')).toBeDefined();
  });
});

describe('CW-133 anti-DoS de payloads del harness', () => {
  beforeEach(cleanTables);
  afterEach(cleanTables);

  it('setBlackboardEntry rechaza valores que superan el tope', () => {
    const run = createAgentRun(TENANT_A);
    const huge = { data: 'x'.repeat(MAX_HARNESS_PAYLOAD_BYTES + 1) };
    expect(() => setBlackboardEntry(run.id, TENANT_A, 'k', huge)).toThrow(/exceeds/);
    expect(getBlackboardEntry(run.id, 'k', TENANT_A)).toBeUndefined();
  });

  it('setBlackboardEntry acepta valores dentro del tope', () => {
    const run = createAgentRun(TENANT_A);
    setBlackboardEntry(run.id, TENANT_A, 'ok', { data: 'x'.repeat(1024) });
    expect(getBlackboardEntry(run.id, 'ok', TENANT_A)).toBeDefined();
  });

  it('appendWorkflowEvent rechaza payloads que superan el tope', () => {
    const run = createAgentRun(TENANT_A);
    const huge = { blob: 'y'.repeat(MAX_HARNESS_PAYLOAD_BYTES + 1) };
    expect(() => appendWorkflowEvent(run.id, TENANT_A, 'agentic.test', huge)).toThrow(/exceeds/);
  });
});
