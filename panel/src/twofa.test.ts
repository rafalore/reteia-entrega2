/**
 * twofa.test.ts - Unit tests del slice S9 (2FA all levels)
 *
 * Cubre las primitivas de src/twofa.ts contra la DB de test: vector RFC 6238,
 * códigos backup de un solo uso, lockout por intentos, grace por rol con
 * invariante never-lockout-unenrolled, step-up con TTL y audit trail con el
 * schema del contrato (docs/contracts/2fa_all_levels_v1.md).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { db } from './db';
import { PENDING_TOTP } from './auth';
import * as twofa from './twofa';

// Vector conocido RFC 6238 (SHA-1, 30s paso). Con 6 dígitos: 287082.
const RFC_SECRET = ('GEZDGNBVGY3TQOJQ' + 'GEZDGNBVGY3TQOJQ');
const RFC_T59_MS = 59000;

let seq = 0;

interface TestUser {
  id: number;
  username: string;
  tenant_id: string | null;
  totp_secret: string;
}

/**
 * Inserta un usuario de prueba directo en la tabla users (mismo patrón que
 * tenant.test.ts). Los usuarios con tenant_id NULL se mapean a super_admin.
 */
function makeUser(prefix: string, tenantId: string | null, totpSecret = 'JBSWY3DPEHPK3PXP'): TestUser {
  const username = `twofa-${prefix}-${process.pid}-${++seq}`;
  const info = db
    .prepare("INSERT INTO users (username, password_hash, totp_secret, role, tenant_id) VALUES (?, 'hash', ?, 'admin', ?)")
    .run(username, totpSecret, tenantId);
  return { id: Number(info.lastInsertRowid), username, tenant_id: tenantId, totp_secret: totpSecret };
}

function cleanTwofaTables() {
  db.prepare('DELETE FROM twofa_factors').run();
  db.prepare('DELETE FROM twofa_user_state').run();
  db.prepare('DELETE FROM twofa_stepups').run();
  db.prepare('DELETE FROM twofa_audit_log').run();
}

describe('S9 2FA all levels', () => {
  beforeEach(() => {
    cleanTwofaTables();
    delete process.env.AUTH_2FA_ENFORCE;
  });

  it('respeta el vector RFC 6238 y la ventana de tolerancia', () => {
    expect(twofa.generateTOTPCode(RFC_SECRET, RFC_T59_MS)).toBe('287082');
    expect(twofa.verifyTOTPCode(RFC_SECRET, '287082', RFC_T59_MS)).toBe(true);
    // ±1 paso (30s) acepta el paso anterior y el siguiente.
    expect(twofa.verifyTOTPCode(RFC_SECRET, twofa.generateTOTPCode(RFC_SECRET, RFC_T59_MS + 30000), RFC_T59_MS)).toBe(true);
    // A ±2 pasos (60s) ya no verifica con la ventana del contrato.
    expect(twofa.verifyTOTPCode(RFC_SECRET, twofa.generateTOTPCode(RFC_SECRET, RFC_T59_MS + 60000), RFC_T59_MS)).toBe(false);
    // Formato inválido = fail-closed.
    expect(twofa.verifyTOTPCode(RFC_SECRET, 'abcdef', RFC_T59_MS)).toBe(false);
    expect(twofa.verifyTOTPCode(RFC_SECRET, '12345', RFC_T59_MS)).toBe(false);
  });

  it('genera códigos backup en formato XXXX-XXXX que se consumen una sola vez', () => {
    const user = makeUser('backup', 't-backup');
    const codes = twofa.enrollFactor(user.id, RFC_SECRET);
    expect(codes.length).toBe(8);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(twofa.countBackupCodes(user.id)).toBe(8);

    expect(twofa.verifyBackupCode(user.id, codes[0])).toBe(true);
    expect(twofa.verifyBackupCode(user.id, codes[0])).toBe(false); // un solo uso
    expect(twofa.countBackupCodes(user.id)).toBe(7);
    expect(twofa.verifyBackupCode(user.id, 'ZZZZ-ZZZZ')).toBe(false);
  });

  it('activa lockout tras 5 intentos fallidos con mensaje de minutos', () => {
    const user = makeUser('lock', 't-lock');
    twofa.enrollFactor(user.id, RFC_SECRET);
    const atMs = Date.now();

    let last: twofa.VerifyCodeResult | null = null;
    for (let i = 0; i < 5; i++) {
      last = twofa.verifyUserCode(user, '000000', 'login', '127.0.0.1', atMs);
    }
    const lastFail = last as Extract<twofa.VerifyCodeResult, { ok: false }>;
    expect(lastFail.ok).toBe(false);
    expect(lastFail.locked).toBe(true);
    expect(lastFail.remainingMinutes).toBe(10);
    expect(lastFail.error).toContain('10 minutos');

    const lock = twofa.getLockout(user.id, atMs);
    expect(lock.locked).toBe(true);
    // Mientras está lockeado, ni siquiera un código correcto pasa.
    const goodCode = twofa.generateTOTPCode(RFC_SECRET, atMs);
    const duringLock = twofa.verifyUserCode(user, goodCode, 'login', '127.0.0.1', atMs) as Extract<twofa.VerifyCodeResult, { ok: false }>;
    expect(duringLock.ok).toBe(false);
    expect(duringLock.locked).toBe(true);
  });

  it('grace: super_admin tiene 1 login y nunca lockea al no enrolado', () => {
    process.env.AUTH_2FA_ENFORCE = 'on';
    const owner = makeUser('owner', null, PENDING_TOTP);
    expect(twofa.hasFactor(owner.id)).toBe(false);

    const first = twofa.evaluateGraceOnLogin(owner);
    expect(first.phase).toBe('within');
    expect(first.role).toBe('super_admin');
    const second = twofa.evaluateGraceOnLogin(owner);
    expect(second.phase).toBe('expired');
    // Invariante never-lockout-unenrolled: el grace nunca bloquea.
    expect(twofa.getLockout(owner.id).locked).toBe(false);
  });

  it('grace: admin_tenant tiene 3 días desde el primer login', () => {
    process.env.AUTH_2FA_ENFORCE = 'on';
    const user = makeUser('grace', 't-grace', PENDING_TOTP);
    const t0 = Date.now();
    const first = twofa.evaluateGraceOnLogin(user, t0);
    expect(first.phase).toBe('within');
    expect(first.role).toBe('admin_tenant');
    expect(first.remainingMs).toBe(3 * 24 * 60 * 60 * 1000);

    // A mitad del plazo sigue dentro, con ~1.5 días restantes.
    const mid = twofa.evaluateGraceOnLogin(user, t0 + 36 * 60 * 60 * 1000);
    expect(mid.phase).toBe('within');
    expect(mid.remainingMs).toBeLessThanOrEqual(36 * 60 * 60 * 1000 + 1);
    // Vencido: se lo redirige a enrolar, pero no se lo lockea.
    const expired = twofa.evaluateGraceOnLogin(user, t0 + 4 * 24 * 60 * 60 * 1000);
    expect(expired.phase).toBe('expired');
    expect(twofa.getLockout(user.id).locked).toBe(false);
  });

  it('step-up: marca por acción con TTL de 10 minutos', () => {
    process.env.AUTH_2FA_ENFORCE = 'on';
    const user = makeUser('stepup', 't-stepup');
    twofa.enrollFactor(user.id, RFC_SECRET);
    const atMs = Date.now();

    // Con enforce on y factor enrolado, la acción sensible exige step-up.
    expect(twofa.requiresStepUp(user.id, 'publish', 'sess-1')).toBe(true);

    twofa.grantStepUp(user.id, 'publish', 'sess-1', atMs);
    expect(twofa.hasValidStepUp(user.id, 'publish', 'sess-1', atMs)).toBe(true);
    expect(twofa.requiresStepUp(user.id, 'publish', 'sess-1')).toBe(false);
    // La marca es por sesión y por acción.
    expect(twofa.hasValidStepUp(user.id, 'publish', 'otra-sesion', atMs)).toBe(false);
    expect(twofa.hasValidStepUp(user.id, 'tenant_suspend', 'sess-1', atMs)).toBe(false);
    // Expirada después del TTL.
    expect(twofa.hasValidStepUp(user.id, 'publish', 'sess-1', atMs + 11 * 60 * 1000)).toBe(false);
    twofa.cleanupExpiredStepUps(atMs + 11 * 60 * 1000);
    const remaining = db.prepare('SELECT COUNT(*) AS n FROM twofa_stepups').get() as { n: number };
    expect(remaining.n).toBe(0);
  });

  it('kill switch off: requiresStepUp nunca exige y la policy queda inactiva', () => {
    delete process.env.AUTH_2FA_ENFORCE;
    const user = makeUser('off', 't-off');
    twofa.enrollFactor(user.id, RFC_SECRET);
    expect(twofa.isTwofaEnforced()).toBe(false);
    expect(twofa.requiresStepUp(user.id, 'publish', 'sess-off')).toBe(false);
    // Con enforce off el grace no aplica.
    const status = twofa.evaluateGraceOnLogin(user);
    expect(status.phase).toBe('not-required');
  });

  it('verificación unificada acepta TOTP y backup, y audita ok/fail con el schema del contrato', () => {
    const user = makeUser('audit', 't-audit');
    twofa.enrollFactor(user.id, RFC_SECRET);
    const atMs = Date.now();

    const bad = twofa.verifyUserCode(user, '000000', 'login', '10.0.0.1', atMs);
    expect(bad.ok).toBe(false);
    const good = twofa.verifyUserCode(user, twofa.generateTOTPCode(RFC_SECRET, atMs), 'stepup', '10.0.0.1', atMs) as Extract<twofa.VerifyCodeResult, { ok: true }>;
    expect(good.ok).toBe(true);
    expect(good.method).toBe('totp');

    const rows = db.prepare('SELECT * FROM twofa_audit_log ORDER BY id').all() as Array<Record<string, unknown>>;
    expect(rows.length).toBeGreaterThanOrEqual(3); // verify_fail, verify_ok, stepup
    for (const row of rows) {
      expect(row.event).toBeString();
      expect(row.actor_id).toBe(user.id);
      expect(row.actor_username).toBe(user.username);
      expect(row.tenant_id).toBe('t-audit');
      expect(row.role).toBe('admin_tenant');
      expect(['ok', 'fail', 'deny']).toContain(row.result as string);
      expect(String(row.ts)).toMatch(/^\d{4}-\d{2}-\d{2}T/); // ISO 8601
    }
    const failRow = rows.find((r) => r.event === '2fa.verify_fail');
    expect(String(failRow?.result)).toBe('fail');
    const okRow = rows.find((r) => r.event === '2fa.verify_ok');
    expect(String(okRow?.result)).toBe('ok');
    const stepupRow = rows.find((r) => r.event === '2fa.stepup');
    expect(String(stepupRow?.result)).toBe('ok');
  });

  it('importa lazy el secreto legacy en claro a la tabla cifrada', () => {
    const user = makeUser('legacy', 't-legacy');
    expect(twofa.hasFactor(user.id)).toBe(false);
    const factor = twofa.getOrImportFactor(user);
    expect(factor).not.toBeNull();
    expect(factor?.secret_encrypted.startsWith('enc:')).toBe(true);
    expect(twofa.hasFactor(user.id)).toBe(true);
    // El secreto desencriptado coincide con el legacy.
    expect(twofa.getFactorSecret(factor!)).toBe(user.totp_secret);
    // Un usuario PENDING no importa nada (fail-closed).
    const pending = makeUser('pending', 't-pending', PENDING_TOTP);
    expect(twofa.getOrImportFactor(pending)).toBeNull();
  });

  it('resetFactor borra factor, estado y marcas de step-up', () => {
    const user = makeUser('reset', 't-reset');
    twofa.enrollFactor(user.id, RFC_SECRET);
    twofa.recordFailedAttempt(user.id);
    twofa.grantStepUp(user.id, 'publish', 'sess-r');
    twofa.resetFactor(user.id);
    expect(twofa.hasFactor(user.id)).toBe(false);
    const state = db.prepare('SELECT COUNT(*) AS n FROM twofa_user_state WHERE user_id = ?').get(user.id) as { n: number };
    expect(state.n).toBe(0);
    const stepups = db.prepare('SELECT COUNT(*) AS n FROM twofa_stepups WHERE user_id = ?').get(user.id) as { n: number };
    expect(stepups.n).toBe(0);
  });
});
