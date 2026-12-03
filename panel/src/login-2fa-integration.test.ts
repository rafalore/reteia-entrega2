/**
 * login-2fa-integration.test.ts - Brecha A1: flujo de login con 2FA.
 *
 * Cubre la verificación de código a nivel verifyUserCode (mismo contrato que
 * usa POST /admin/login en src/index.ts) más el parseo del body con
 * loginSchema: trim defensivo del código, y mensajes de error diferenciados
 * según la causa real del fallo (formato inválido, código incorrecto, código
 * expirado) en español rioplatense.
 *
 * El test HTTP end-to-end de POST /admin/login queda pendiente (requiere
 * montar la app desde src/index.ts, dominio de otro agente).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { db } from './db';
import * as twofa from './twofa';
import { loginSchema } from './security';

// Vector conocido RFC 6238 (SHA-1, 30s paso).
const RFC_SECRET = ('GEZDGNBVGY3TQOJQ' + 'GEZDGNBVGY3TQOJQ');

let seq = 0;

interface TestUser {
  id: number;
  username: string;
  tenant_id: string | null;
  totp_secret: string;
}

function makeUser(prefix: string, tenantId: string | null): TestUser {
  const username = `login2fa-${prefix}-${process.pid}-${++seq}`;
  const info = db
    .prepare("INSERT INTO users (username, password_hash, totp_secret, role, tenant_id) VALUES (?, 'hash', ?, 'admin', ?)")
    .run(username, RFC_SECRET, tenantId);
  return { id: Number(info.lastInsertRowid), username, tenant_id: tenantId, totp_secret: RFC_SECRET };
}

function cleanTwofaTables() {
  db.prepare('DELETE FROM twofa_factors').run();
  db.prepare('DELETE FROM twofa_user_state').run();
  db.prepare('DELETE FROM twofa_stepups').run();
  db.prepare('DELETE FROM twofa_audit_log').run();
}

type Fail = Extract<twofa.VerifyCodeResult, { ok: false }>;

describe('A1 login con 2FA: trim y mensajes diferenciados', () => {
  beforeEach(() => {
    cleanTwofaTables();
  });

  it('flujo completo de login: usuario enrolado + código TOTP válido = ok', () => {
    const user = makeUser('ok', 't-ok');
    twofa.enrollFactor(user.id, RFC_SECRET);
    const atMs = Date.now();

    const result = twofa.verifyUserCode(user, twofa.generateTOTPCode(RFC_SECRET, atMs), 'login', '127.0.0.1', atMs);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.method).toBe('totp');
    expect(twofa.getLockout(user.id).locked).toBe(false);
  });

  it('acepta el código pegado con espacios alrededor (trim defensivo)', () => {
    const user = makeUser('trim', 't-trim');
    twofa.enrollFactor(user.id, RFC_SECRET);
    const atMs = Date.now();

    const goodCode = twofa.generateTOTPCode(RFC_SECRET, atMs);
    const result = twofa.verifyUserCode(user, `  ${goodCode} `, 'login', '127.0.0.1', atMs);
    expect(result.ok).toBe(true);
  });

  it('verifyTOTPCode también acepta espacios y sigue siendo fail-closed con formato inválido', () => {
    const atMs = Date.now();
    const goodCode = twofa.generateTOTPCode(RFC_SECRET, atMs);
    expect(twofa.verifyTOTPCode(RFC_SECRET, ` ${goodCode}\n`, atMs)).toBe(true);
    expect(twofa.verifyTOTPCode(RFC_SECRET, '12 345', atMs)).toBe(false);
    expect(twofa.verifyTOTPCode(RFC_SECRET, '1234567', atMs)).toBe(false);
  });

  it('loginSchema recorta el token con espacios', () => {
    const parsed = loginSchema.parse({ username: 'admin', password: 'x', token: '  123456  ' });
    expect(parsed.token).toBe('123456');
  });

  it('formato inválido: mensaje específico, sin hablar de expiración', () => {
    const user = makeUser('format', 't-format');
    twofa.enrollFactor(user.id, RFC_SECRET);
    const atMs = Date.now();

    const fail = twofa.verifyUserCode(user, '12 345', 'login', '127.0.0.1', atMs) as Fail;
    expect(fail.ok).toBe(false);
    expect(fail.error).toContain('6 dígitos');
    expect(fail.error).not.toContain('venció');
    expect(fail.error).not.toContain('Código incorrecto');
  });

  it('código incorrecto: mensaje que indica desincronización/mal tipeo, no expiración', () => {
    const user = makeUser('wrong', 't-wrong');
    twofa.enrollFactor(user.id, RFC_SECRET);
    const atMs = Date.now();

    const fail = twofa.verifyUserCode(user, '000000', 'login', '127.0.0.1', atMs) as Fail;
    expect(fail.ok).toBe(false);
    expect(fail.error).toContain('Código incorrecto');
    expect(fail.error).not.toContain('venció');
  });

  it('código expirado: mensaje que pide esperar el siguiente código', () => {
    const user = makeUser('expired', 't-expired');
    twofa.enrollFactor(user.id, RFC_SECRET);
    // Paso TOTP alineado: el código de hace 60s salió de la ventana ±1
    // (30s) pero entra en la ventana amplia ±3 (90s) usada para detectar
    // códigos vencidos.
    const atMs = Math.floor(1_800_000_000_000 / 30000) * 30000;
    const staleCode = twofa.generateTOTPCode(RFC_SECRET, atMs - 60000);
    // Sanity: con la ventana del contrato no verifica, con la amplia sí.
    expect(twofa.verifyTOTPCode(RFC_SECRET, staleCode, atMs)).toBe(false);

    const fail = twofa.verifyUserCode(user, staleCode, 'login', '127.0.0.1', atMs) as Fail;
    expect(fail.ok).toBe(false);
    expect(fail.error).toContain('venció');
    expect(fail.error).not.toContain('Código incorrecto');
  });

  it('código backup con formato válido pero desconocido: mensaje de incorrecto, no de formato', () => {
    const user = makeUser('backup', 't-backup');
    twofa.enrollFactor(user.id, RFC_SECRET);
    const atMs = Date.now();

    const fail = twofa.verifyUserCode(user, 'ZZZZ-ZZZZ', 'login', '127.0.0.1', atMs) as Fail;
    expect(fail.ok).toBe(false);
    expect(fail.error).toContain('Código incorrecto');
    expect(fail.error).not.toContain('6 dígitos');
  });

  it('simulación del handler de login: body parseado con loginSchema + verifyUserCode', () => {
    // Réplica del flujo de POST /admin/login (src/index.ts): validar el body
    // con loginSchema y verificar el token resultante con verifyUserCode.
    const user = makeUser('flow', 't-flow');
    twofa.enrollFactor(user.id, RFC_SECRET);
    const atMs = Date.now();

    const body = { username: user.username, password: 'secret', token: ` ${twofa.generateTOTPCode(RFC_SECRET, atMs)} ` };
    const parsed = loginSchema.parse(body);
    expect(parsed.token).toBe(twofa.generateTOTPCode(RFC_SECRET, atMs));

    const result = twofa.verifyUserCode(user, parsed.token || '', 'login', '127.0.0.1', atMs);
    expect(result.ok).toBe(true);
  });
});
