/*
 * twofa.ts - S9: segundo factor (2FA) para todos los niveles administrativos.
 *
 * Implementa el contrato co-firmado docs/contracts/2fa_all_levels_v1.md:
 * TOTP RFC 6238, códigos backup (se muestran una sola vez al enrolar),
 * lockout temporal por intentos, grace acotado por rol con invariante
 * never-lockout-unenrolled, step-up en acciones sensibles y audit trail.
 *
 * Kill switch: con AUTH_2FA_ENFORCE=off (default) todo el módulo queda
 * inactivo y los paths existentes funcionan exactamente igual que antes.
 *
 * El secreto TOTP se guarda CIFRADO en reposo (enc:... con PANEL_ENCRYPTION_KEY,
 * mismo mecanismo que las API keys en crypto.ts); los códigos backup se guardan
 * hasheados (SHA-256). La verificación es fail-closed: si el secreto no se
 * puede desencriptar o falta la tabla/fila, se deniega.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: auth.ts, crypto.ts, db.ts.
 * License: see the LICENSE file at the project root.
 */
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import speakeasy from 'speakeasy';
import { db, getAppSetting } from './db';
import { encryptSecret, decryptSecret } from './crypto';
import { PENDING_TOTP, verifyAndConsumeTOTP } from './auth';

// --------------------------------------------------------------------------
// Policy (env-driven, defaults del contrato 2fa_all_levels_v1.md)
// --------------------------------------------------------------------------

/**
 * @summary Roles del contrato. El sistema real no tiene partner_admin,
 * supervisor ni operador como tales: se mapea owner→super_admin y
 * usuario con tenant→admin_tenant (ver mapContractRole).
 */
export type TwofaContractRole = 'super_admin' | 'partner_admin' | 'admin_tenant' | 'supervisor' | 'operador';

/**
 * @summary Acciones sensibles del contrato que exigen verificación step-up.
 */
export const STEP_UP_ACTIONS = ['publish', 'tenant_suspend', 'tenant_reactivate', 'mcp_keys_change', 'credentials_view'] as const;
export type StepUpAction = (typeof STEP_UP_ACTIONS)[number];

function envFlag(name: string, defaultValue: string): boolean {
  const v = (process.env[name] || defaultValue).trim().toLowerCase();
  return v === 'on' || v === 'true' || v === '1';
}

function envInt(name: string, defaultValue: number): number {
  const n = parseInt(process.env[name] || '', 10);
  return Number.isFinite(n) && n > 0 ? n : defaultValue;
}

/**
 * @summary Kill switch global del slice S9. OFF por defecto: con enforce off
 * ninguna verificación nueva aplica y el panel funciona como antes de S9.
 */
export function isTwofaEnforced(): boolean {
  // Kill switch por env sigue ganando siempre (fail-closed para ops).
  if (envFlag('AUTH_2FA_ENFORCE', 'off')) return true;
  // Wizard general: el toggle "Requerir 2FA" persiste en app_settings.
  try {
    return getAppSetting('admin_2fa_required') === 'true';
  } catch {
    return false;
  }
}

/** @summary Intentos de código antes del lockout (contrato: 5). */
export function twofaMaxAttempts(): number {
  return envInt('AUTH_2FA_MAX_ATTEMPTS', 5);
}

/** @summary Duración del lockout en minutos (contrato: 10). */
export function twofaLockoutMinutes(): number {
  return envInt('AUTH_2FA_LOCKOUT_MINUTES', 10);
}

/** @summary TTL de la marca de step-up en minutos (contrato: ~10). */
export function twofaStepUpTtlMinutes(): number {
  return envInt('AUTH_2FA_STEPUP_TTL_MINUTES', 10);
}

/**
 * @summary Mapa de roles reales del sistema a roles del contrato.
 *
 * El sistema no tiene un sistema de roles con los nombres del contrato.
 * Mapeo aplicado (documentado en el informe S9):
 * - owner (user id=1, tenant_id NULL) → super_admin
 * - cualquier otro usuario administrativo (tenant_id != NULL) → admin_tenant
 * partner_admin, supervisor y operador no existen como roles reales; quedan
 * mapeados a admin_tenant (grace de 3 días) salvo el owner.
 */
export function mapContractRole(user: { id: number; tenant_id: string | null }): TwofaContractRole {
  if (user.id === 1 || !user.tenant_id) return 'super_admin';
  return 'admin_tenant';
}

// Grace por rol, en milisegundos. super_admin tiene '1_login' (una entrada).
const GRACE_MS_BY_ROLE: Record<TwofaContractRole, number> = {
  super_admin: 0,
  partner_admin: 3 * 24 * 60 * 60 * 1000,
  admin_tenant: 3 * 24 * 60 * 60 * 1000,
  supervisor: 7 * 24 * 60 * 60 * 1000,
  operador: 7 * 24 * 60 * 60 * 1000,
};

const SUPER_ADMIN_GRACE_LOGINS = 1;

// --------------------------------------------------------------------------
// Tipos de filas
// --------------------------------------------------------------------------

export interface TwofaFactor {
  user_id: number;
  secret_encrypted: string;
  enrolled_at: string;
  backup_code_hashes: string; // JSON array de hashes SHA-256 (hex)
  method: string; // 'totp' (reservado: 'email_otp')
}

interface TwofaUserState {
  user_id: number;
  failed_attempts: number;
  locked_until: string | null;
  grace_started_at: string | null;
  grace_logins: number;
}

export type TwofaAuditEvent = '2fa.enroll' | '2fa.verify_ok' | '2fa.verify_fail' | '2fa.lockout' | '2fa.reset' | '2fa.stepup';

// --------------------------------------------------------------------------
// Audit trail (schema del contrato: actor_id, tenant_id, role, ts ISO, result)
// --------------------------------------------------------------------------

/**
 * @summary Persiste un evento de audit 2FA en twofa_audit_log.
 *
 * ts se guarda siempre en ISO 8601. Nunca lanza: un error de audit no debe
 * romper el flujo de autenticación (los eventos de verificación fallida ya
 * fueron negados antes de llegar acá).
 */
export function auditTwofa(
  event: TwofaAuditEvent,
  opts: {
    actorId: number | null;
    actorUsername?: string | null;
    tenantId: string | null;
    role: TwofaContractRole | string | null;
    result: 'ok' | 'fail' | 'deny';
    details?: string;
    ip?: string | null;
    atMs?: number;
  }
): void {
  try {
    const ts = new Date(opts.atMs ?? Date.now()).toISOString();
    db.prepare(`
      INSERT INTO twofa_audit_log (event, actor_id, actor_username, tenant_id, role, result, details, ip, ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      event,
      opts.actorId,
      opts.actorUsername ?? null,
      opts.tenantId,
      opts.role,
      opts.result,
      opts.details ?? null,
      opts.ip ?? null,
      ts
    );
  } catch {
    // Audit best-effort: nunca romper el flujo de login.
  }
}

/**
 * @summary Devuelve eventos de audit 2FA (más recientes primero).
 */
export function getTwofaAuditLogs(limit = 200): Array<Record<string, unknown>> {
  return db.prepare('SELECT * FROM twofa_audit_log ORDER BY ts DESC, id DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
}

// --------------------------------------------------------------------------
// TOTP RFC 6238 (speakeasy ya es dependencia del proyecto)
// --------------------------------------------------------------------------

/**
 * @summary Genera el código TOTP de 6 dígitos para un timestamp dado.
 *
 * Expuesta para tests (vector conocido RFC 6238).
 */
export function generateTOTPCode(secretBase32: string, atMs = Date.now()): string {
  return speakeasy.totp({ secret: secretBase32, encoding: 'base32', time: Math.floor(atMs / 1000) });
}

/**
 * @summary Verifica un código TOTP con ventana de tolerancia de ±1 paso (30s).
 *
 * Fail-closed: formato inválido o error interno = false.
 */
export function verifyTOTPCode(secretBase32: string, token: string, atMs = Date.now()): boolean {
  // Trim defensivo: un espacio al pegar el código no debe rechazarlo.
  const clean = (token ?? '').trim();
  if (!/^\d{6}$/.test(clean)) return false;
  try {
    return speakeasy.totp.verify({
      secret: secretBase32,
      encoding: 'base32',
      token: clean,
      time: Math.floor(atMs / 1000),
      window: 1,
    });
  } catch {
    return false;
  }
}

// --------------------------------------------------------------------------
// Factores TOTP (secreto cifrado + códigos backup hasheados)
// --------------------------------------------------------------------------

/**
 * @summary Devuelve el factor enrolado del usuario, o null si no tiene.
 */
export function getFactor(userId: number): TwofaFactor | null {
  const row = db.prepare('SELECT * FROM twofa_factors WHERE user_id = ?').get(userId) as TwofaFactor | undefined;
  return row ?? null;
}

/**
 * @summary Indica si el usuario tiene un factor TOTP enrolado.
 */
export function hasFactor(userId: number): boolean {
  return getFactor(userId) !== null;
}

/**
 * @summary Desencripta el secreto TOTP del factor. Fail-closed: null si no
 * existe el factor o el secreto no se puede desencriptar.
 */
export function getFactorSecret(factor: TwofaFactor): string | null {
  const secret = decryptSecret(factor.secret_encrypted);
  if (!secret || secret === PENDING_TOTP) return null;
  return secret;
}

/**
 * @summary Obtiene el factor del usuario, importando lazy el secreto legacy
 * (users.totp_secret en claro) a la tabla cifrada si hace falta.
 *
 * Los usuarios enrolados antes de S9 no tienen fila en twofa_factors; para
 * que lockout, backup codes y step-up funcionen uniformemente se importa el
 * secreto existente cifrándolo en reposo. Los códigos backup quedan vacíos
 * (se generan al re-enrolar después de un reset).
 */
export function getOrImportFactor(user: { id: number; totp_secret: string }): TwofaFactor | null {
  const existing = getFactor(user.id);
  if (existing) return existing;
  if (!user.totp_secret || user.totp_secret === PENDING_TOTP) return null;
  const encrypted = encryptSecret(user.totp_secret);
  if (!encrypted) return null; // fail-closed: sin cifrado no se importa
  db.prepare(`
    INSERT INTO twofa_factors (user_id, secret_encrypted, enrolled_at, backup_code_hashes, method)
    VALUES (?, ?, ?, '[]', 'totp')
  `).run(user.id, encrypted, new Date().toISOString());
  return getFactor(user.id);
}

/**
 * @summary Genera 8 códigos backup en formato XXXX-XXXX (alfabeto sin
 * caracteres ambiguos). Se devuelven en claro UNA sola vez al enrolar.
 */
export function generateBackupCodes(count = 8): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    let code = '';
    for (let j = 0; j < 8; j++) {
      code += alphabet[randomInt(0, alphabet.length)];
      if (j === 3) code += '-';
    }
    codes.push(code);
  }
  return codes;
}

function hashBackupCode(code: string): string {
  return createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

function parseBackupHashes(json: string): string[] {
  try {
    const parsed = JSON.parse(json || '[]');
    return Array.isArray(parsed) ? parsed.filter((h): h is string => typeof h === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * @summary Enrola (o re-enrola) el factor TOTP de un usuario.
 *
 * Guarda el secreto cifrado y los hashes de los códigos backup. Devuelve los
 * códigos backup en claro para mostrarlos UNA sola vez. Fail-closed: lanza si
 * no se pudo cifrar el secreto (no se persiste nada).
 */
export function enrollFactor(userId: number, secretBase32: string): string[] {
  const encrypted = encryptSecret(secretBase32);
  if (!encrypted) {
    throw new Error('No se pudo proteger el secreto TOTP. Revisá PANEL_ENCRYPTION_KEY.');
  }
  const backupCodes = generateBackupCodes();
  const hashes = backupCodes.map(hashBackupCode);
  db.prepare(`
    INSERT INTO twofa_factors (user_id, secret_encrypted, enrolled_at, backup_code_hashes, method)
    VALUES (?, ?, ?, ?, 'totp')
    ON CONFLICT(user_id) DO UPDATE SET
      secret_encrypted = excluded.secret_encrypted,
      enrolled_at = excluded.enrolled_at,
      backup_code_hashes = excluded.backup_code_hashes,
      method = excluded.method
  `).run(userId, encrypted, new Date().toISOString(), JSON.stringify(hashes));
  return backupCodes;
}

/**
 * @summary Verifica y consume un código backup (una sola vez cada uno).
 *
 * Comparación en tiempo constante contra los hashes guardados.
 */
export function verifyBackupCode(userId: number, code: string): boolean {
  const factor = getFactor(userId);
  if (!factor) return false;
  const hashes = parseBackupHashes(factor.backup_code_hashes);
  if (hashes.length === 0) return false;
  const given = hashBackupCode(code);
  const index = hashes.findIndex((h) => {
    try {
      return timingSafeEqual(Buffer.from(h, 'utf8'), Buffer.from(given, 'utf8'));
    } catch {
      return false;
    }
  });
  if (index === -1) return false;
  hashes.splice(index, 1);
  db.prepare('UPDATE twofa_factors SET backup_code_hashes = ? WHERE user_id = ?').run(JSON.stringify(hashes), userId);
  return true;
}

/**
 * @summary Devuelve cuántos códigos backup le quedan al usuario.
 */
export function countBackupCodes(userId: number): number {
  const factor = getFactor(userId);
  if (!factor) return 0;
  return parseBackupHashes(factor.backup_code_hashes).length;
}

/**
 * @summary Reset administrado del factor (admin-reset con doble confirm en la
 * UI). Borra factor, estado de intentos/grace y marcas de step-up.
 */
export function resetFactor(userId: number): void {
  db.prepare('DELETE FROM twofa_factors WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM twofa_user_state WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM twofa_stepups WHERE user_id = ?').run(userId);
}

// --------------------------------------------------------------------------
// Lockout por intentos (max_attempts → lockout temporal, mensaje humano)
// --------------------------------------------------------------------------

function getUserState(userId: number): TwofaUserState {
  const row = db.prepare('SELECT * FROM twofa_user_state WHERE user_id = ?').get(userId) as TwofaUserState | undefined;
  if (row) return row;
  db.prepare('INSERT OR IGNORE INTO twofa_user_state (user_id) VALUES (?)').run(userId);
  return (db.prepare('SELECT * FROM twofa_user_state WHERE user_id = ?').get(userId) as TwofaUserState) || {
    user_id: userId,
    failed_attempts: 0,
    locked_until: null,
    grace_started_at: null,
    grace_logins: 0,
  };
}

/**
 * @summary Estado de lockout del usuario.
 */
export function getLockout(userId: number, atMs = Date.now()): { locked: boolean; remainingMs: number; remainingMinutes: number } {
  const state = getUserState(userId);
  if (!state.locked_until) return { locked: false, remainingMs: 0, remainingMinutes: 0 };
  const remainingMs = new Date(state.locked_until).getTime() - atMs;
  if (remainingMs <= 0) {
    db.prepare('UPDATE twofa_user_state SET locked_until = NULL, failed_attempts = 0 WHERE user_id = ?').run(userId);
    return { locked: false, remainingMs: 0, remainingMinutes: 0 };
  }
  return { locked: true, remainingMs, remainingMinutes: Math.ceil(remainingMs / 60000) };
}

/**
 * @summary Mensaje humano de lockout con el tiempo que falta y cómo recuperarse.
 */
export function lockoutMessage(remainingMinutes: number): string {
  const mins = Math.max(1, remainingMinutes);
  return `Demasiados intentos con el código. Probá de nuevo en ${mins} minuto${mins === 1 ? '' : 's'}. Si no tenés acceso a tu app autenticadora, pedile a un administrador que resetee tu 2FA.`;
}

/**
 * @summary Registra un intento fallido de código; activa el lockout al llegar
 * al máximo. Devuelve el estado de lockout resultante.
 */
export function recordFailedAttempt(userId: number, atMs = Date.now()): { locked: boolean; remainingMinutes: number } {
  const state = getUserState(userId);
  const attempts = state.failed_attempts + 1;
  if (attempts >= twofaMaxAttempts()) {
    const lockedUntil = new Date(atMs + twofaLockoutMinutes() * 60000).toISOString();
    db.prepare('UPDATE twofa_user_state SET failed_attempts = 0, locked_until = ? WHERE user_id = ?').run(lockedUntil, userId);
    return { locked: true, remainingMinutes: twofaLockoutMinutes() };
  }
  db.prepare('UPDATE twofa_user_state SET failed_attempts = ? WHERE user_id = ?').run(attempts, userId);
  return { locked: false, remainingMinutes: 0 };
}

/**
 * @summary Limpia los intentos fallidos (verificación exitosa).
 */
export function clearFailedAttempts(userId: number): void {
  db.prepare('UPDATE twofa_user_state SET failed_attempts = 0, locked_until = NULL WHERE user_id = ?').run(userId);
}

// --------------------------------------------------------------------------
// Grace acotado por rol (invariante: never-lockout-unenrolled)
// --------------------------------------------------------------------------

export type GracePhase = 'not-required' | 'within' | 'expired';

export interface GraceStatus {
  phase: GracePhase;
  role: TwofaContractRole;
  /** Solo para phase 'within' y roles con ventana temporal. */
  remainingMs: number;
  /** Entradas restantes para el grace de super_admin (1_login). */
  loginsRemaining: number;
}

/**
 * @summary Evalúa el grace del usuario no enrolado cuando el enforce está on.
 *
 * Registra el inicio del grace en el primer login con la policy aplicada y
 * cuenta las entradas. NUNCA bloquea: durante el grace entra con warning y,
 * vencido, se lo redirige a enrolar (que es el comportamiento preexistente
 * del panel para usuarios sin 2FA).
 */
export function evaluateGraceOnLogin(
  user: { id: number; tenant_id: string | null },
  atMs = Date.now()
): GraceStatus {
  const role = mapContractRole(user);
  if (!isTwofaEnforced()) {
    return { phase: 'not-required', role, remainingMs: 0, loginsRemaining: 0 };
  }
  const state = getUserState(user.id);
  const graceMs = GRACE_MS_BY_ROLE[role];

  if (role === 'super_admin') {
    // Grace de 1_login: solo la primera entrada con la policy aplicada.
    if (state.grace_logins >= SUPER_ADMIN_GRACE_LOGINS) {
      return { phase: 'expired', role, remainingMs: 0, loginsRemaining: 0 };
    }
    db.prepare('UPDATE twofa_user_state SET grace_logins = grace_logins + 1 WHERE user_id = ?').run(user.id);
    return { phase: 'within', role, remainingMs: 0, loginsRemaining: 0 };
  }

  if (!state.grace_started_at) {
    db.prepare('UPDATE twofa_user_state SET grace_started_at = ? WHERE user_id = ?').run(new Date(atMs).toISOString(), user.id);
    return { phase: 'within', role, remainingMs: graceMs, loginsRemaining: 0 };
  }
  const elapsed = atMs - new Date(state.grace_started_at).getTime();
  if (elapsed >= graceMs) {
    return { phase: 'expired', role, remainingMs: 0, loginsRemaining: 0 };
  }
  return { phase: 'within', role, remainingMs: graceMs - elapsed, loginsRemaining: 0 };
}

/**
 * @summary Mensaje humano para el banner de grace en la pantalla de enrolamiento.
 */
export function graceWarningMessage(status: GraceStatus): string {
  if (status.phase === 'within') {
    if (status.role === 'super_admin') {
      return 'Esta fue tu última entrada sin el segundo factor: configuralo ahora para seguir usando el panel.';
    }
    const days = Math.max(1, Math.ceil(status.remainingMs / (24 * 60 * 60 * 1000)));
    return `Tenés ${days} día${days === 1 ? '' : 's'} para configurar tu segundo factor. Después de eso vas a tener que configurarlo antes de entrar.`;
  }
  if (status.phase === 'expired') {
    return 'Se venció tu plazo para configurar el segundo factor: configuralo ahora para seguir usando el panel.';
  }
  return '';
}

// --------------------------------------------------------------------------
// Clasificación de fallos de código (mensajes útiles, no genéricos)
// --------------------------------------------------------------------------

const TOTP_FORMAT_RE = /^\d{6}$/;
const BACKUP_FORMAT_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}$/i;

type CodeFailureKind = 'format' | 'expired' | 'incorrect';

/**
 * @summary Clasifica por qué falló un código, para dar un mensaje útil.
 *
 * - format: no tiene forma de código TOTP (6 dígitos) ni de backup
 *   (XXXX-XXXX). Suele ser un pegado truncado o con caracteres de más.
 * - expired: es un TOTP que fue válido recientemente pero ya salió de la
 *   ventana de tolerancia (±1 paso). Se detecta verificando con una ventana
 *   mayor (±3 pasos) y descartando la ventana del contrato.
 * - incorrect: tiene formato válido pero no corresponde a este secreto.
 */
function classifyCodeFailure(secret: string | null, code: string, atMs: number): CodeFailureKind {
  if (TOTP_FORMAT_RE.test(code)) {
    if (secret && isExpiredTotp(secret, code, atMs)) return 'expired';
    return 'incorrect';
  }
  // Un código con forma de backup (XXXX-XXXX) pero que no matcheó es un
  // backup incorrecto, no un error de formato.
  if (BACKUP_FORMAT_RE.test(code)) return 'incorrect';
  return 'format';
}

/**
 * @summary Indica si un código TOTP de 6 dígitos fue válido hace 1-3 pasos
 * (30-90s) pero ya no entra en la ventana del contrato (±1 paso).
 */
function isExpiredTotp(secret: string, code: string, atMs: number): boolean {
  try {
    const time = Math.floor(atMs / 1000);
    const wide = speakeasy.totp.verify({ secret, encoding: 'base32', token: code, time, window: 3 });
    if (!wide) return false;
    return !speakeasy.totp.verify({ secret, encoding: 'base32', token: code, time, window: 1 });
  } catch {
    return false;
  }
}

/**
 * @summary Mensaje humano según la causa del fallo, en español rioplatense.
 */
function codeFailureMessage(kind: CodeFailureKind, isBackupShape: boolean, left: number | null): string {
  if (kind === 'format') {
    return 'El código tiene que tener 6 dígitos, sin espacios ni letras. Copialo de nuevo de tu app autenticadora.';
  }
  if (kind === 'expired') {
    return 'Ese código ya venció. Esperá a que la app muestre uno nuevo e intentá de nuevo.';
  }
  const base = isBackupShape
    ? 'Código incorrecto. Verificá que lo copiaste completo e intentá de nuevo.'
    : 'Código incorrecto. Verificá el código de tu app autenticadora e intentá de nuevo.';
  if (left !== null && left > 0 && left <= 2) {
    return `${base} Te quedan ${left} intento${left === 1 ? '' : 's'}.`;
  }
  return base;
}

// --------------------------------------------------------------------------
// Verificación unificada de código (login y step-up). NUNCA fail-open.
// --------------------------------------------------------------------------

export type VerifyCodeResult =
  | { ok: true; method: 'totp' | 'backup' }
  | { ok: false; error: string; locked: boolean; remainingMinutes: number };

/**
 * @summary Verifica un código (TOTP o backup) para un usuario enrolado.
 *
 * Solo se llama cuando el enforce está ON. Fail-closed: si el secreto no se
 * puede desencriptar o falta, se deniega. Registra intentos fallidos,
 * activa lockout y escribe audit (verify_ok / verify_fail / lockout).
 */
export function verifyUserCode(
  user: { id: number; username: string; tenant_id: string | null; totp_secret: string },
  rawCode: string,
  kind: 'login' | 'stepup',
  ip?: string | null,
  atMs = Date.now()
): VerifyCodeResult {
  const role = mapContractRole(user);
  const lock = getLockout(user.id, atMs);
  if (lock.locked) {
    return { ok: false, error: lockoutMessage(lock.remainingMinutes), locked: true, remainingMinutes: lock.remainingMinutes };
  }

  const factor = getOrImportFactor(user);
  if (!factor) {
    // Sin factor no se puede verificar: denegar (fail-closed).
    auditTwofa('2fa.verify_fail', { actorId: user.id, actorUsername: user.username, tenantId: user.tenant_id, role, result: 'deny', details: `${kind}: sin factor enrolado`, ip, atMs });
    return { ok: false, error: 'Tu segundo factor no está configurado. Configuralo para poder entrar.', locked: false, remainingMinutes: 0 };
  }

  let method: 'totp' | 'backup' | null = null;
  const code = (rawCode ?? '').trim();
  const secret = getFactorSecret(factor);
  // Single-use per user (1013 MED): a replayed step is rejected.
  if (secret && /^\d{6}$/.test(code) && verifyAndConsumeTOTP(user.id, code, secret, atMs)) {
    method = 'totp';
  } else if (verifyBackupCode(user.id, code)) {
    method = 'backup';
  }

  if (!method) {
    const after = recordFailedAttempt(user.id, atMs);
    auditTwofa('2fa.verify_fail', { actorId: user.id, actorUsername: user.username, tenantId: user.tenant_id, role, result: 'fail', details: `${kind}: código incorrecto`, ip, atMs });
    if (after.locked) {
      auditTwofa('2fa.lockout', { actorId: user.id, actorUsername: user.username, tenantId: user.tenant_id, role, result: 'deny', details: `${kind}: lockout tras ${twofaMaxAttempts()} intentos`, ip, atMs });
      return { ok: false, error: lockoutMessage(after.remainingMinutes), locked: true, remainingMinutes: after.remainingMinutes };
    }
    const left = twofaMaxAttempts() - (getUserState(user.id).failed_attempts || 0);
    const kindFail = classifyCodeFailure(secret, code, atMs);
    const isBackupShape = BACKUP_FORMAT_RE.test(code);
    return {
      ok: false,
      error: codeFailureMessage(kindFail, isBackupShape, left),
      locked: false,
      remainingMinutes: 0,
    };
  }

  clearFailedAttempts(user.id);
  auditTwofa('2fa.verify_ok', { actorId: user.id, actorUsername: user.username, tenantId: user.tenant_id, role, result: 'ok', details: `${kind}: ${method === 'backup' ? 'código backup' : 'TOTP'}`, ip, atMs });
  if (kind === 'stepup') {
    auditTwofa('2fa.stepup', { actorId: user.id, actorUsername: user.username, tenantId: user.tenant_id, role, result: 'ok', details: `método ${method}`, ip, atMs });
  }
  return { ok: true, method };
}

// --------------------------------------------------------------------------
// Step-up: verificación re-forzada en la sesión para acciones sensibles
// --------------------------------------------------------------------------

function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * @summary Indica si la sesión tiene una marca de step-up válida para la
 * acción (TTL corto, AUTH_2FA_STEPUP_TTL_MINUTES). Fail-closed: sin sesión
 * no hay marca válida.
 */
export function hasValidStepUp(userId: number, action: StepUpAction, sessionToken: string, atMs = Date.now()): boolean {
  if (!sessionToken) return false;
  const hash = hashSessionToken(sessionToken);
  const row = db.prepare(`
    SELECT expires_at FROM twofa_stepups
    WHERE user_id = ? AND action = ? AND session_hash = ?
    ORDER BY expires_at DESC LIMIT 1
  `).get(userId, action, hash) as { expires_at: string } | undefined;
  if (!row) return false;
  if (new Date(row.expires_at).getTime() <= atMs) return false;
  return true;
}

/**
 * @summary Otorga la marca de step-up a la sesión para la acción dada.
 */
export function grantStepUp(userId: number, action: StepUpAction, sessionToken: string, atMs = Date.now()): void {
  if (!sessionToken) return;
  const expiresAt = new Date(atMs + twofaStepUpTtlMinutes() * 60000).toISOString();
  db.prepare('DELETE FROM twofa_stepups WHERE user_id = ? AND action = ? AND session_hash = ?').run(userId, action, hashSessionToken(sessionToken));
  db.prepare('INSERT INTO twofa_stepups (user_id, action, session_hash, verified_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(userId, action, hashSessionToken(sessionToken), new Date(atMs).toISOString(), expiresAt);
}

/**
 * @summary Limpia marcas de step-up expiradas ( housekeeping lazy ).
 */
export function cleanupExpiredStepUps(atMs = Date.now()): void {
  db.prepare('DELETE FROM twofa_stepups WHERE expires_at <= ?').run(new Date(atMs).toISOString());
}

/**
 * @summary ¿La acción sensible exige step-up para este usuario ahora?
 *
 * Solo aplica con enforce ON y usuario con factor enrolado (sin factor no hay
 * con qué re-forzar; el login ya lo maneja). Kill switch off = nunca exige.
 */
export function requiresStepUp(userId: number, action: StepUpAction, sessionToken: string): boolean {
  if (!isTwofaEnforced()) return false;
  if (!hasFactor(userId)) return false;
  return !hasValidStepUp(userId, action, sessionToken);
}

// --------------------------------------------------------------------------
// Email-OTP fallback (hook del contrato, deshabilitado por defecto)
// --------------------------------------------------------------------------

/**
 * @summary Hook reservado por el contrato (allow_email_otp).
 *
 * El sistema tiene envío de email vía proveedores configurados en la base
 * (email_configs, ver email-sender.ts) pero no hay flujo OTP por email
 * implementado todavía: requiere definir el proveedor, la plantilla y el
 * almacenamiento del código. Se deja el hook documentado y deshabilitado;
 * activarlo sin ese trabajo sería fail-open. Pendiente de co-implementación
 * en lockstep con SgChat.
 */
export function isEmailOtpEnabled(): boolean {
  return false;
}
