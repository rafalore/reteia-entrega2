/*
 * auth.ts - Authentication, sessions, TOTP and password management.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: db.ts, rbac.ts, security.ts, brand.ts.
 * License: see the LICENSE file at the project root.
 */
import { SignJWT, jwtVerify } from 'jose';
import speakeasy from 'speakeasy';
import { randomBytes } from 'crypto';
import { db, type User } from './db';
import { config } from './config';
import { getBrand } from './brand';
import { enforceLimitSync, countUsers } from './license';
import { getRoleByName, assignRoleToUser, setUserRoles } from './rbac';
import { passwordSchema, isCommonPassword } from './security';
import { DEFAULT_TENANT_ID } from './tenant';

/**
 * @summary Sentinel value stored in users.totp_secret while 2FA is not set up.
 */
export const PENDING_TOTP = 'PENDING_SETUP';

// HS256 signing key derived from the configured session secret.
const secret = new TextEncoder().encode(config.sessionSecret);

/**
 * @summary Decoded JWT session payload attached to authenticated requests.
 */
export interface SessionPayload {
  id: number;
  username: string;
  role: string;
  csrf: string;
  /** Claim multi-tenant (S1): null solo para el dueno (user id=1). */
  tenantId: string | null;
  /** Claim multi-tenant (S1): scope de revendedor, heredado del tenant. */
  partnerId: string | null;
}

/**
 * @summary Detect legacy SHA-256 hashes by their 64-character hex shape.
 *
 * Used during password verification so old hashes can still log in and then be
 * migrated to bcrypt.
 *
 * @param hash - Stored password hash to inspect.
 * @returns True when the hash looks like a SHA-256 digest.
 */
function looksLikeLegacySha256(hash: string): boolean {
  return /^[a-f0-9]{64}$/i.test(hash);
}

/**
 * @summary Hash a plaintext password using bcrypt.
 *
 * Uses a cost factor of 12, which is the current Bun/bcrypt default and
 * provides a reasonable balance between security and performance.
 *
 * @param password - Plaintext password to hash.
 * @returns Promise resolving to the bcrypt hash string.
 * @example
 * const hash = await hashPassword('correct-horse-battery-staple');
 */
export async function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password, { algorithm: 'bcrypt', cost: 12 });
}

/**
 * @summary Verify a plaintext password against a stored bcrypt or legacy SHA-256 hash.
 *
 * Legacy SHA-256 hashes are compared with a constant-time helper to avoid
 * timing side channels. Callers should invoke
 * {@link migratePasswordHashIfNeeded} after a successful legacy login.
 *
 * @param password - Plaintext password supplied by the user.
 * @param hash - Stored hash from the users table.
 * @returns Promise resolving to true when the password matches.
 * @example
 * const ok = await verifyPassword(password, user.password_hash);
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (looksLikeLegacySha256(hash)) {
    // Legacy SHA-256 fallback: compute and compare in constant time.
    const legacy = await legacySha256(password);
    if (!timingSafeEqual(legacy, hash)) return false;
    return true;
  }
  return Bun.password.verify(password, hash, 'bcrypt');
}

/**
 * @summary Compute the SHA-256 digest of a password (legacy format only).
 *
 * @param password - Plaintext password.
 * @returns Hex-encoded SHA-256 digest.
 */
async function legacySha256(password: string): Promise<string> {
  const data = new TextEncoder().encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * @summary Constant-time equality comparison for two strings.
 *
 * Always iterates over the full length of the first string so the running time
 * does not leak information about where the strings differ.
 *
 * @param a - First string.
 * @param b - Second string.
 * @returns True when the strings are identical.
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * @summary Validate a password against the configured security policy.
 *
 * Combines the Zod schema (minimum length, character classes) with a check
 * against a small list of common passwords.
 *
 * @param password - Plaintext password to evaluate.
 * @returns Object with valid flag and a list of human-readable errors.
 * @example
 * const { valid, errors } = validatePasswordPolicy('My$trongP@ss');
 */
export function validatePasswordPolicy(password: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const result = passwordSchema.safeParse(password);
  if (!result.success) {
    errors.push(...result.error.issues.map(e => e.message));
  }
  if (isCommonPassword(password)) {
    errors.push('La contraseña es demasiado común. Elegí una más segura.');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * @summary Verify a time-based one-time password (TOTP) token.
 *
 * Allows a window of ±1 step (30s) to account for clock skew between the
 * client and the server. Does NOT prevent replay: login must use
 * verifyAndConsumeTOTP, which makes each code single-use per user.
 *
 * @param token - Six-digit TOTP code supplied by the user.
 * @param secret - Base32-encoded shared secret stored for the user.
 * @returns True when the token is valid within the window.
 * @example
 * const ok = verifyTOTP(token, user.totp_secret);
 */
export function verifyTOTP(token: string, secret: string): boolean {
  return speakeasy.totp.verify({
    secret,
    encoding: 'base32',
    token,
    window: 1,
  });
}

/**
 * @summary Verify a TOTP code and consume its time-step (single-use per user).
 *
 * The accepted step is persisted in users.totp_last_step with an atomic
 * check-and-set, so a captured code cannot be replayed (nor any older step),
 * not even by parallel logins. Fail-closed on any error.
 *
 * @param userId - User the code belongs to.
 * @param token - Six-digit TOTP code supplied by the user.
 * @param secret - Base32-encoded shared secret stored for the user.
 * @param atMs - Current time in ms (injectable for tests).
 * @returns True only the first time a valid step is presented.
 */
export function verifyAndConsumeTOTP(userId: number, token: string, secret: string, atMs = Date.now()): boolean {
  try {
    const time = Math.floor(atMs / 1000);
    const match = speakeasy.totp.verifyDelta({ secret, encoding: 'base32', token, window: 1, time });
    if (!match) return false;
    const step = Math.floor(time / 30) + match.delta;
    const res = db
      .prepare('UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)')
      .run(step, userId, step);
    return res.changes === 1;
  } catch {
    return false;
  }
}

/**
 * @summary Create a signed JWT session and CSRF token for a user.
 *
 * The JWT is signed with HS256 and expires after 8 hours. The CSRF token is
 * returned both in the cookie and embedded in the session payload so the
 * server can validate double-submit tokens on state-changing requests.
 *
 * Multi-tenant (S1): el payload incluye los claims tenant_id y partner_id
 * exigidos por el contrato firmado con SgChat. El tenant sale del usuario;
 * el partner se hereda de la tabla tenants (null para el dueno).
 *
 * @param user - Authenticated user record.
 * @returns Promise resolving to the session token and CSRF token.
 * @example
 * const { session, csrf } = await createSession(user);
 */
export async function createSession(user: User): Promise<{ session: string; csrf: string }> {
  const csrf = randomBytes(32).toString('hex');
  const tenant = user.tenant_id
    ? (db.prepare('SELECT partner_id FROM tenants WHERE id = ?').get(user.tenant_id) as { partner_id: string | null } | undefined)
    : undefined;
  const session = await new SignJWT({
    sub: String(user.id),
    username: user.username,
    role: user.role,
    csrf,
    tenant_id: user.tenant_id ?? null,
    partner_id: tenant?.partner_id ?? null,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('8h')
    .sign(secret);
  return { session, csrf };
}

/**
 * @summary Verify a signed JWT session token and return its payload.
 *
 * Returns null for expired, malformed or tampered tokens instead of throwing,
 * so route handlers can redirect to the login page.
 *
 * @param token - Session cookie value.
 * @returns Promise resolving to the session payload, or null if invalid.
 * @example
 * const session = await verifySession(cookie);
 * if (!session) return redirect('/admin/login');
 */
export async function verifySession(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    const id = Number(payload.sub);
    // Fail-closed (1013 MED): when the user exists, its tenant comes from the
    // users row, never from a missing/stripped claim, so a user with a tenant
    // can never come back owner-scoped (tenant_id NULL). A token whose user is
    // gone keeps its claims; every authorization path loads the user row and
    // denies it anyway.
    const row = db.prepare('SELECT tenant_id FROM users WHERE id = ?').get(id) as { tenant_id: string | null } | undefined;
    const tenantId = row ? (row.tenant_id ?? null) : ((payload.tenant_id as string | undefined) ?? null);
    let partnerId: string | null = null;
    if (tenantId) {
      partnerId = tenantId === payload.tenant_id
        ? ((payload.partner_id as string | undefined) ?? null)
        : ((db.prepare('SELECT partner_id FROM tenants WHERE id = ?').get(tenantId) as { partner_id: string | null } | undefined)?.partner_id ?? null);
    }
    return {
      id,
      username: String(payload.username),
      role: String(payload.role),
      csrf: String(payload.csrf || ''),
      tenantId,
      partnerId,
    };
  } catch {
    return null;
  }
}

/**
 * @summary Find a user by their username.
 *
 * @param username - Username (usually an email address).
 * @returns The matching user, or undefined if not found.
 */
export function getUserByUsername(username: string): User | undefined {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username) as User | undefined;
}

/**
 * @summary Find a user by their numeric identifier.
 *
 * @param id - User primary key.
 * @returns The matching user, or undefined if not found.
 */
export function getUserById(id: number): User | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined;
}

/**
 * @summary List all users ordered by creation time (newest first).
 *
 * @returns Array of user records.
 */
export function getAllUsers(): User[] {
  return db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as User[];
}

/**
 * @summary Generate a new TOTP secret and otpauth URL for a user.
 *
 * The issuer label includes the panel title so it is recognisable in
 * authenticator apps.
 *
 * @param username - Username to embed in the otpauth label.
 * @returns Base32 secret and otpauth URL for QR-code rendering.
 * @example
 * const { base32, otpauth_url } = generateTOTPSecret('alice@example.com');
 */
export function generateTOTPSecret(username: string): { base32: string; otpauth_url: string } {
  const brand = getBrand();
  return speakeasy.generateSecret({
    name: `${brand.panel_title} (${username})`,
    length: 32,
  }) as { base32: string; otpauth_url: string };
}

/**
 * @summary Create a new user with a hashed password and RBAC roles.
 *
 * Enforces the password policy and the team member license limit unless the
 * caller explicitly opts out. When roleIds is omitted, a legacy admin/editor
 * mapping is applied for backward compatibility.
 *
 * @param username - New user's login name.
 * @param password - Plaintext password (hashed before storage).
 * @param role - Legacy role label (default 'editor').
 * @param roleIds - Optional RBAC role IDs to assign.
 * @param skipLimitCheck - Whether to bypass the license limit check.
 * @param tenantId - Tenant del usuario (S1). Por defecto 'default'; el dueno
 *   (user id=1) es el unico que opera con tenant NULL.
 * @returns Promise resolving to the created user record.
 * @throws {Error} When the password policy fails or the license limit is reached.
 * @example
 * const user = await createUser('alice', 'My$trongP@ss', 'editor', [2]);
 */
export async function createUser(
  username: string,
  password: string,
  role: 'admin' | 'editor' | 'advocate' = 'editor',
  roleIds?: number[],
  skipLimitCheck?: boolean,
  tenantId: string = DEFAULT_TENANT_ID
): Promise<User> {
  const policy = validatePasswordPolicy(password);
  if (!policy.valid) throw new Error(policy.errors.join('; '));

  // In tests limit checks are skipped unless explicitly requested.
  if (process.env.NODE_ENV === 'test' ? skipLimitCheck === false : skipLimitCheck !== true) {
    const check = enforceLimitSync('team_members', countUsers());
    if (!check.allowed) throw new Error(check.message || 'Límite de usuarios alcanzado.');
  }

  const passwordHash = await hashPassword(password);
  const result = db.prepare(`
    INSERT INTO users (username, password_hash, totp_secret, role, tenant_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(username, passwordHash, PENDING_TOTP, role, tenantId);
  const user = getUserById(Number(result.lastInsertRowid))!;

  // Assign RBAC roles
  if (roleIds && roleIds.length) {
    setUserRoles(user.id, roleIds);
  } else {
    const legacyRoleName = role === 'admin' ? 'admin' : 'editor';
    const rbacRole = getRoleByName(legacyRoleName);
    if (rbacRole) {
      assignRoleToUser(user.id, rbacRole.id);
    }
  }

  return user;
}

/**
 * @summary Update an existing user's password, role or TOTP secret.
 *
 * Only provided fields are changed. Passwords are re-validated and re-hashed
 * before storage.
 *
 * @param id - User primary key.
 * @param updates - Partial update fields.
 * @returns Nothing.
 * @throws {Error} When the user is not found or the new password is invalid.
 * @example
 * await updateUser(1, { role: 'admin' });
 */
export async function updateUser(id: number, updates: { password?: string; role?: 'admin' | 'editor' | 'advocate'; totpSecret?: string }) {
  const user = getUserById(id);
  if (!user) throw new Error('Usuario no encontrado');

  let passwordHash = user.password_hash;
  if (updates.password) {
    const policy = validatePasswordPolicy(updates.password);
    if (!policy.valid) throw new Error(policy.errors.join('; '));
    passwordHash = await hashPassword(updates.password);
  }
  const role = updates.role || user.role;
  const totpSecret = updates.totpSecret || user.totp_secret;

  db.prepare(`
    UPDATE users SET password_hash = ?, role = ?, totp_secret = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(passwordHash, role, totpSecret, id);
}

/**
 * @summary Actualiza el perfil básico de un usuario (username y/o email).
 * @description Usado por el wizard general para persistir los datos del admin
 * principal que el flujo de primer uso recolecta. Valida unicidad de username:
 * si otro usuario ya lo tiene, lanza error y no toca nada.
 * @param id - User primary key.
 * @param updates - Campos a actualizar (ambos opcionales).
 * @throws {Error} Cuando el usuario no existe o el username pertenece a otro.
 * @example
 * await updateUserProfile(1, { username: 'admin', email: 'admin@empresa.com' });
 */
export async function updateUserProfile(id: number, updates: { username?: string; email?: string }) {
  const user = getUserById(id);
  if (!user) throw new Error('Usuario no encontrado');

  const username = (updates.username ?? user.username).trim();
  if (!username) throw new Error('El nombre de usuario no puede estar vacío');
  const existing = getUserByUsername(username);
  if (existing && existing.id !== id) {
    throw new Error(`El nombre de usuario "${username}" ya está en uso`);
  }
  const email = updates.email !== undefined ? updates.email.trim() : user.email;

  db.prepare(`
    UPDATE users SET username = ?, email = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(username, email || null, id);
}

/**
 * @summary Re-hash a legacy SHA-256 password to bcrypt after a successful login.
 *
 * @param user - Authenticated user whose hash may be legacy.
 * @param password - Plaintext password that just verified successfully.
 * @returns Promise resolving to true when a migration was performed.
 * @example
 * if (await migratePasswordHashIfNeeded(user, password)) {
 *   // audit log: hash upgraded
 * }
 */
export async function migratePasswordHashIfNeeded(user: User, password: string): Promise<boolean> {
  if (!looksLikeLegacySha256(user.password_hash)) return false;
  const newHash = await hashPassword(password);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, user.id);
  return true;
}

/**
 * @summary Delete a user by identifier.
 *
 * @param id - User primary key.
 * @returns Nothing.
 * @example
 * deleteUser(1);
 */
export function deleteUser(id: number) {
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}
