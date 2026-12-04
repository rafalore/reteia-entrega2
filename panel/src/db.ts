/*
 * db.ts - SQLite database layer: schema bootstrap, migrations and CRUD helpers.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: config.ts, crypto.ts, license.ts.
 * License: see the LICENSE file at the project root.
 */
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'fs';
import { dirname, resolve } from 'path';
import { config } from './config';
import { logger } from './logger';
import { getCurrentTenantId, markCrossTenantDenied } from './tenant-scope';

/**
 * Request tenant for by-id reads: cross-tenant rows read as not found (GNORM N35, IDOR fix).
 * null = owner / no request. ON by default (security fix, fail-closed); emergency opt-out
 * PANEL_TENANT_STRICT_READS=0. Safe because inserts are stamped with the request tenant (phase 2 below) and
 * production data measured 2026-11-28 has only owner/'default' users, so no backfill is needed.
 */
// 1013 residual 3: the emergency opt-out is ignored in production (read scoping cannot be switched off by config there).
const scopeTid = (): string | null => (process.env.PANEL_TENANT_STRICT_READS === '0' && process.env.NODE_ENV !== 'production' ? null : getCurrentTenantId());
import { encryptSecret, decryptSecret } from './crypto';
import {
  enforceLimit,
  enforceLimitSync,
  countSocialAccounts,
  countUsers,
  countPostsThisMonth,
  countImageGenerationsThisMonth,
  countVideoRendersThisMonth,
  setFeatureOverrideProvider,
} from './license';
import { EventEmitter } from 'events';

/**
 * Determines whether a limit check should run for a creation function.
 * In test mode checks are skipped unless the caller explicitly requests them
 * by passing skipLimitCheck=false.
 */
function shouldEnforceLimit(skipLimitCheck?: boolean): boolean {
  if (process.env.NODE_ENV === 'test') {
    return skipLimitCheck === false;
  }
  return skipLimitCheck !== true;
}

/**
 * Throws a clear error when the social account plan limit is exceeded.
 */
function checkSocialAccountLimit(skipLimitCheck?: boolean) {
  if (shouldEnforceLimit(skipLimitCheck)) {
    const result = enforceLimitSync('social_accounts', countSocialAccounts());
    if (!result.allowed) throw new Error(result.message || 'Límite de cuentas sociales alcanzado.');
  }
}
import type { BulkScheduleRow } from './bulk-schedule';

mkdirSync(dirname(config.databasePath), { recursive: true });

/**
 * @summary Shared SQLite database instance.
 *
 * Opened once at module load. WAL mode and foreign keys are enabled.
 * All CRUD functions in this file use this singleton.
 */
export const db = new Database(config.databasePath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

// GNORM N35 phase 2: tenant_id defaults to the request tenant (SQLite emulation of a Postgres column
// `DEFAULT current_setting('app.tenant_id')`). An INSERT on a table that has tenant_id but whose column
// list omits it gets the new row stamped with the request tenant in the same synchronous call.
// Outside a request, or for the owner (scope null), the column default ('default') is kept.
const tenantColumnTables = new Set<string>();
function hasTenantColumn(name: string): boolean {
  const table = name.toLowerCase();
  if (tenantColumnTables.has(table)) return true;
  const cols = rawPrepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  const has = cols.some((c) => c.name === 'tenant_id');
  if (has) tenantColumnTables.add(table); // only positives are cached (migrations may add the column later)
  return has;
}
// GNORM N35/N36: by-id statements (SELECT / UPDATE / DELETE ... WHERE id = ? [AND ...] [ORDER BY|LIMIT ...])
// on tenant tables only see/touch the request tenant's rows. Parsed once per prepare; anything ambiguous
// (top-level OR, JOIN, subquery, tenant_id already in WHERE) is left unchanged and audited apart.
const BY_ID_RE = /^\s*(?:SELECT\s+[\s\S]+?\s+FROM|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+"?(?:main\.)?"?([A-Za-z_][A-Za-z0-9_]*)"?\b[\s\S]*?\sWHERE\s+(id\s*=\s*\?(?:\s+AND\s+[\s\S]*?)?)\s*((?:\b(?:GROUP\s+BY|ORDER\s+BY|LIMIT|RETURNING)\b[\s\S]*?)?)\s*;?\s*$/id;
type Stmt = ReturnType<typeof db.prepare>;
function scopeById(sql: string, rest: unknown[], stmt: Stmt): Stmt | null {
  const m = BY_ID_RE.exec(sql) as (RegExpExecArray & { indices: Array<[number, number]> }) | null;
  if (!m) return null;
  const [, table, where, tail] = m;
  if (/\bOR\b|\btenant_id\b/i.test(where) || /\bJOIN\b|\(\s*SELECT\b/i.test(sql) || !hasTenantColumn(table)) return null;
  const cut = tail ? m.indices[3][0] : m.indices[2][1];
  const scopedSql = `${sql.slice(0, cut)} AND (? IS NULL OR tenant_id = ?) ${sql.slice(cut).replace(/;?\s*$/, '')}`;
  const scoped = (rawPrepare as (...a: unknown[]) => Stmt)(scopedSql, ...rest);
  const tailParams = (tail.match(/\?/g) ?? []).length;
  for (const method of ['get', 'all', 'run', 'values', 'iterate'] as const) {
    const plain = (stmt[method] as unknown as (...a: unknown[]) => unknown).bind(stmt);
    (stmt as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      const tid = scopeTid();
      if (tid === null) return plain(...args);
      const named = args.length === 1 && args[0] !== null && typeof args[0] === 'object' && !ArrayBuffer.isView(args[0]);
      if (named) throw new Error('tenant-scoped by-id statement needs positional params (GNORM N36, fail-closed)');
      const head = args.slice(0, args.length - tailParams);
      const after = args.slice(args.length - tailParams);
      const res = (scoped[method] as unknown as (...a: unknown[]) => unknown)(...head, tid, tid, ...after);
      // GNORM N54: a by-id UPDATE/DELETE that changed nothing and whose id does NOT exist in the request tenant
      // (other tenant's row OR no row at all: same answer, no existence oracle) -> mark the request; requireAuth
      // answers 404. A row of the own tenant that failed an extra condition keeps the handler's response.
      // head holds every param before the tail (SET params, then `id`): idIdx = number of `?` before `id = ?`.
      if (method === 'run' && (res as { changes?: number }).changes === 0 && !/^\s*SELECT/i.test(sql)) {
        const idIdx = (sql.slice(0, m.indices[2][0]).match(/\?/g) ?? []).length;
        if (!rawPrepare(`SELECT 1 FROM "${table}" WHERE id = ? AND tenant_id = ?`).get(head[idIdx] as never, tid as never)) markCrossTenantDenied();
      }
      return res;
    };
  }
  return stmt;
}
// GNORM N39 (A268 BOLA self-test): list/bulk statements (single-table SELECT / UPDATE / DELETE, with or
// without WHERE) on tenant tables are also scoped: `WHERE tenant_id = ? AND (<where>)`. Decisions run on a
// lexer-masked copy of the SQL (string literals and comments blanked, identifier quotes removed, same length)
// so keywords, `?` and `tenant_id` inside literals never steer the rewrite. Shapes it does not rewrite
// (JOIN, subquery, compound, CTE, comma-FROM, numbered/named placeholders, WHERE already on tenant_id) are
// recorded in `unscopedTenantStatements` and ratcheted by scripts/tenant-scope-audit.ts.
export const unscopedTenantStatements = new Map<string, string>();
/** Blank literals/comments, strip identifier quotes; output has the same length as the input. */
export function maskSql(sql: string): string {
  let out = '';
  for (let i = 0; i < sql.length;) {
    const ch = sql[i];
    const two = sql.slice(i, i + 2);
    if (ch === "'") { // string literal ('' escapes)
      let j = i + 1;
      while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1;
      out += ' '.repeat(Math.min(j + 1, sql.length) - i); i = j + 1; continue;
    }
    if (two === '--') { const j = sql.indexOf('\n', i); const e = j < 0 ? sql.length : j; out += ' '.repeat(e - i); i = e; continue; }
    if (two === '/*') { const j = sql.indexOf('*/', i + 2); const e = j < 0 ? sql.length : j + 2; out += ' '.repeat(e - i); i = e; continue; }
    if (ch === '"' || ch === '`' || ch === '[') { // quoted identifier: keep its text, blank the quotes
      const close = ch === '[' ? ']' : ch;
      const j = sql.indexOf(close, i + 1); const e = j < 0 ? sql.length : j;
      out += ` ${sql.slice(i + 1, e).replace(/[^\w.]/g, '_')}${e < sql.length ? ' ' : ''}`; i = e + 1; continue;
    }
    out += ch; i++;
  }
  return out;
}
/** Blank the inside of every parenthesized sub-SELECT (depth-aware, same length) so keyword search sees the outer statement only. */
function flattenSubqueries(masked: string): string {
  const out = masked.split('');
  const re = /\(\s*SELECT\b/gi;
  for (const m of masked.matchAll(re)) { // nested sub-SELECTs re-blank an already blank span: harmless
    let depth = 0; let j = m.index;
    for (; j < masked.length; j++) { if (masked[j] === '(') depth++; else if (masked[j] === ')' && --depth === 0) break; }
    for (let k = m.index + 1; k < j; k++) out[k] = ' ';
  }
  return out.join('');
}
const LIST_RE = /^\s*(?:SELECT\s[\s\S]*?\bFROM|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+(?:main\s*\.\s*)?([A-Za-z_][A-Za-z0-9_]*)\b/i;
const TAIL_RE = /\b(?:GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|RETURNING|WINDOW)\b/i;
// JOIN on SELECT is supported: the driving (first FROM) table is scoped through its alias; joined rows are
// reached from it by key. Note: the joined tables are not filtered on their own tenant_id.
const FROM_ALIAS_RE = /\bFROM\s+(?:main\s*\.\s*)?(\w+)(?:\s+(?:AS\s+)?(?!(?:LEFT|RIGHT|FULL|INNER|OUTER|CROSS|NATURAL|JOIN|WHERE|GROUP|ORDER|LIMIT|HAVING|WINDOW)\b)(\w+))?/i;
const UNSUPPORTED_RE = /\bNATURAL\b|\bUSING\s*\(|\bFROM\s*\(|\b(?:UNION|INTERSECT|EXCEPT)\b|^\s*WITH\b|\bFROM\s+(?:main\s*\.\s*)?\w+(?:\s+(?:AS\s+)?\w+)?\s*,|\?\d|[:@$][A-Za-z_]/i;
function scopeList(sql: string, rest: unknown[], stmt: Stmt): Stmt | null {
  const qmasked = maskSql(sql).replace(/;\s*$/, ''); // for ? counting (sub-SELECT params included)
  const masked = flattenSubqueries(qmasked); // outer statement only, for keyword positions
  const m = LIST_RE.exec(masked);
  // 1013 R19 #3: quoted identifiers are unquoted by maskSql ("drafts" -> drafts), so LIST_RE still parses and scopes them.
  if (!m) return null;
  if (!hasTenantColumn(m[1])) return null;
  const w = /\bWHERE\b/i.exec(masked);
  const whereStart = w ? w.index + w[0].length : -1;
  const tailFrom = w ? whereStart : m[0].length;
  const t = TAIL_RE.exec(masked.slice(tailFrom));
  const end = t ? tailFrom + t.index : masked.length;
  if (w && /\btenant_id\b/i.test(masked.slice(whereStart, end))) {
    // Caller-scoped. 1013 R19 #2: a top-level OR next to the tenant predicate ('id = ? OR tenant_id IS NULL') can widen it:
    // record it so prepareScoped fails closed for tenant requests (exact allowlist TENANT_SAFE_UNSCOPED still applies).
    const whereNoCanon = masked.slice(whereStart, end).replace(/\(\s*\?\s+IS\s+NULL\s+OR\s+(?:\w+\.)?tenant_id\s*(?:=|IS)\s*\?\s*\)/gi, ' ').replace(/\(\s*(?:\w+\.)?tenant_id\s*(?:=|IS)\s*\?\s+OR\s+\?\s+IS\s+NULL\s*\)/gi, ' ');
    let topLevel = whereNoCanon; // only a TOP-LEVEL OR can widen the caller's tenant predicate (kimi): drop parenthesized groups
    while (/\([^()]*\)/.test(topLevel)) topLevel = topLevel.replace(/\([^()]*\)/g, ' ');
    if (/\bOR\b/i.test(topLevel)) unscopedTenantStatements.set(sql.replace(/\s+/g, ' ').trim(), m[1].toLowerCase());
    return null; // already scoped by the caller
  }
  const isJoin = /\bJOIN\b/i.test(masked);
  const fa = isJoin ? FROM_ALIAS_RE.exec(masked) : null;
  const col = fa ? `${fa[2] ?? fa[1]}.tenant_id` : 'tenant_id';
  if (isJoin && (!/^\s*SELECT\b/i.test(masked) || !fa || fa[1].toLowerCase() !== m[1].toLowerCase())) {
    unscopedTenantStatements.set(sql.replace(/\s+/g, ' ').trim(), m[1].toLowerCase()); return null;
  }
  if (UNSUPPORTED_RE.test(masked) || /\?\d|[:@$][A-Za-z_]/.test(qmasked) || (/^\s*UPDATE\b/i.test(masked) && /\bSET\b[\s\S]*?\bFROM\b/i.test(masked))) { unscopedTenantStatements.set(sql.replace(/\s+/g, ' ').trim(), m[1].toLowerCase()); return null; }
  const at = w ? whereStart : end;
  const body = sql.slice(0, masked.length);
  const scopedSql = w
    ? `${body.slice(0, at)} ${col} = ? AND (${body.slice(at, end)}) ${body.slice(end)}`
    : `${body.slice(0, at)} WHERE ${col} = ? ${body.slice(end)}`;
  const before = (qmasked.slice(0, at).match(/\?/g) ?? []).length;
  const scoped = (rawPrepare as (...a: unknown[]) => Stmt)(scopedSql, ...rest);
  const parity = scoped.paramsCount === stmt.paramsCount + 1;
  for (const method of ['get', 'all', 'run', 'values', 'iterate'] as const) {
    const plain = (stmt[method] as unknown as (...a: unknown[]) => unknown).bind(stmt);
    (stmt as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      const tid = scopeTid();
      if (tid === null) return plain(...args);
      const named = args.length === 1 && args[0] !== null && typeof args[0] === 'object' && !ArrayBuffer.isView(args[0]);
      if (named || !parity) throw new Error('tenant-scoped statement cannot be rewritten safely (GNORM N39, fail-closed)');
      return (scoped[method] as unknown as (...a: unknown[]) => unknown)(...args.slice(0, before), tid, ...args.slice(before));
    };
  }
  return stmt;
}
const INSERT_RE = /^\s*INSERT\s+(?:OR\s+\w+\s+)?INTO\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/i;
const rawPrepare = db.prepare.bind(db);

// GNORM CW1 (exam rehearsal): agent kill-switch at the DATA layer. While the agent is off, no business
// write can complete, whatever route, method (GET included) or background job issues it. Only system
// tables needed to log in, audit and switch the agent back on stay writable. The guard is registered by
// src/agent-killswitch.ts (no import cycle): it throws AgentDisabledError when the agent is off.
const WRITE_RE = /^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*(?:WITH\b[\s\S]*?\)\s*)?(?:INSERT|REPLACE|UPDATE|DELETE)\s+(?:OR\s+\w+\s+)?(?:INTO\s+|FROM\s+)?["`]?([A-Za-z_][A-Za-z0-9_]*)/i;
export const KILLSWITCH_SYSTEM_TABLES = new Set([
  'sessions', 'user_sessions', 'users', 'login_attempts', 'rate_limits', 'rate_limit_buckets', 'security_events',
  'audit_log', 'audit_logs', 'agent_audit_log', 'cowork_trace', 'cowork_proposals', 'app_settings', 'notifications',
  'csrf_tokens', 'twofa_backup_codes', 'backups', 'job_locks', 'sqlite_sequence',
]);
let writeGuard: ((table: string) => void) | null = null;
export function setWriteGuard(fn: ((table: string) => void) | null): void { writeGuard = fn; }
function guardWrites<T extends ReturnType<typeof db.prepare>>(sql: string, stmt: T): T {
  const w = WRITE_RE.exec(sql);
  if (!w || KILLSWITCH_SYSTEM_TABLES.has(w[1]!.toLowerCase())) return stmt;
  const table = w[1]!;
  for (const method of ['run', 'get', 'all', 'values', 'iterate'] as const) {
    const orig = (stmt as unknown as Record<string, (...a: unknown[]) => unknown>)[method];
    if (typeof orig !== 'function') continue;
    (stmt as unknown as Record<string, unknown>)[method] = (...a: unknown[]) => { writeGuard?.(table); return orig.apply(stmt, a); };
  }
  return stmt;
}

(db as unknown as { prepare: typeof db.prepare }).prepare = ((sql: string, ...rest: unknown[]) => guardWrites(sql, prepareScoped(sql, ...rest))) as typeof db.prepare;
// db.exec too: any business INSERT/UPDATE/DELETE statement in a multi-statement script is guarded (schema DDL is not).
const rawExec = db.exec.bind(db);
(db as unknown as { exec: (sql: string) => unknown }).exec = (sql: string) => {
  if (writeGuard) for (const stmt of String(sql).split(';')) {
    const w = WRITE_RE.exec(stmt);
    if (w && !KILLSWITCH_SYSTEM_TABLES.has(w[1]!.toLowerCase())) writeGuard(w[1]!);
  }
  return rawExec(sql);
};
// Recorded-but-tenant-safe statements (explicit tenant predicate bound to scopeTid()), exact normalized SQL only (kimi).
export const TENANT_SAFE_UNSCOPED = new Set<string>([
  'SELECT * FROM video_jobs WHERE id = ? AND (? IS NULL OR tenant_id = ?)',
  // Tenant's own workflow definitions plus the global (tenant_id NULL) built-ins: read-only, intended sharing.
  'SELECT * FROM workflow_definitions WHERE tenant_id = ? OR tenant_id IS NULL ORDER BY name ASC, version DESC',
]);
function prepareScoped(sql: string, ...rest: unknown[]): ReturnType<typeof db.prepare> {
  const stmt = (rawPrepare as (...a: unknown[]) => ReturnType<typeof db.prepare>)(sql, ...rest);
  if (scopeById(sql, rest, stmt) || scopeList(sql, rest, stmt)) return stmt;
  // 1013 residual 1: a tenant-table statement the rewriter could not scope (UNION, UPDATE..FROM, ...) and that
  // carries no explicit tenant_id predicate is fail-CLOSED inside a tenant request (owner/background unchanged).
  const norm = sql.replace(/\s+/g, ' ').trim();
  if (unscopedTenantStatements.has(norm) && !TENANT_SAFE_UNSCOPED.has(norm)) {
    for (const k of ['all', 'get', 'run', 'values', 'iterate'] as const) {
      const f = (stmt as unknown as Record<string, ((...a: unknown[]) => unknown) | undefined>)[k];
      if (typeof f !== 'function') continue;
      (stmt as unknown as Record<string, unknown>)[k] = (...args: unknown[]) => {
        if (scopeTid() !== null) throw new Error('tenant scope: statement shape cannot be tenant-scoped (fail-closed)');
        return f.apply(stmt, args);
      };
    }
    return stmt;
  }
  const m = INSERT_RE.exec(sql);
  if (!m || /\btenant_id\b/i.test(m[2]) || !hasTenantColumn(m[1])) return stmt;
  const table = m[1];
  const run = stmt.run.bind(stmt);
  (stmt as unknown as { run: typeof stmt.run }).run = ((...args: Parameters<typeof stmt.run>) => {
    const res = run(...args);
    const tid = getCurrentTenantId();
    if (tid && res.changes > 0) rawPrepare(`UPDATE ${table} SET tenant_id = ? WHERE rowid = ?`).run(tid, res.lastInsertRowid);
    return res;
  }) as typeof stmt.run;
  return stmt;
}

// Migración ligera en arranque: asegurar columnas nuevas de linkedin_accounts.
// Solo se ejecuta si la tabla ya existe (puede no existir en DB de test o primera instalación).
const linkedinTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='linkedin_accounts'")
  .get();
if (linkedinTableExists) {
  try {
    db.exec('ALTER TABLE linkedin_accounts ADD COLUMN organization_urn TEXT;');
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      logger.warn('[db] No se pudo agregar organization_urn a linkedin_accounts:', e.message);
    }
  }
  // S4: las cuentas de LinkedIn se crean desde un callback OAuth autenticado;
  // sin tenant_id la fila queda huérfana del tenant del usuario que conectó.
  try {
    db.exec("ALTER TABLE linkedin_accounts ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';");
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      logger.warn('[db] No se pudo agregar tenant_id a linkedin_accounts:', e.message);
    }
  }
}

// CW-172/S1: video_path por variante en publications (mismo criterio que
// image_path). Sin consumidor todavía: el pipeline lo persiste y el publisher
// lo tomará cuando soporte video por variante.
const publicationsTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='publications'")
  .get();
if (publicationsTableExists) {
  try {
    db.exec('ALTER TABLE publications ADD COLUMN video_path TEXT;');
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      logger.warn('[db] No se pudo agregar video_path a publications:', e.message);
    }
  }
}

// CW-188: términos slop por tenant en brand_voice_profiles. Se suman a la
// lista base del linter de captions y se inyectan en el prompt de voz de
// marca (mismo criterio que las migraciones ligeras de arriba).
const brandVoiceProfilesTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='brand_voice_profiles'")
  .get();
if (brandVoiceProfilesTableExists) {
  try {
    db.exec("ALTER TABLE brand_voice_profiles ADD COLUMN slop_terms TEXT NOT NULL DEFAULT '[]';");
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      logger.warn('[db] No se pudo agregar slop_terms a brand_voice_profiles:', e.message);
    }
  }
}

// G-idx: secreto TOTP generado en GET /admin/setup-2fa que todavía no se
// enroló. Reutilizarlo en cargas sucesivas evita invalidar el QR que el
// usuario ya escaneó. Expira a la hora para no arrastrar secretos viejos.
db.exec(`
  CREATE TABLE IF NOT EXISTS twofa_pending_enrollment (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    secret TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const TWOFa_PENDING_TTL_MS = 60 * 60 * 1000;

/**
 * @summary Guarda (o reemplaza) el secreto TOTP pendiente de enrolar de un usuario.
 */
export function savePendingTwofaSecret(userId: number, secret: string): void {
  db.prepare(`
    INSERT INTO twofa_pending_enrollment (user_id, secret, created_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id) DO UPDATE SET secret = excluded.secret, created_at = excluded.created_at
  `).run(userId, secret);
}

/**
 * @summary Secreto TOTP pendiente de enrolar, o null si no existe o expiró.
 */
export function getPendingTwofaSecret(userId: number): string | null {
  const row = db.prepare('SELECT secret, created_at FROM twofa_pending_enrollment WHERE user_id = ?').get(userId) as
    | { secret: string; created_at: string }
    | undefined;
  if (!row) return null;
  const created = new Date(row.created_at.replace(' ', 'T') + 'Z').getTime();
  if (isNaN(created) || Date.now() - created > TWOFa_PENDING_TTL_MS) {
    clearPendingTwofaSecret(userId);
    return null;
  }
  return row.secret;
}

/**
 * @summary Descarta el secreto TOTP pendiente (llamar al enrolar con éxito).
 */
export function clearPendingTwofaSecret(userId: number): void {
  db.prepare('DELETE FROM twofa_pending_enrollment WHERE user_id = ?').run(userId);
}

// Asegurar columna de score de sentimiento en social_inbox_items.
const socialInboxTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='social_inbox_items'")
  .get();
if (socialInboxTableExists) {
  try {
    db.exec('ALTER TABLE social_inbox_items ADD COLUMN sentiment_score REAL;');
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      logger.warn('[db] No se pudo agregar sentiment_score a social_inbox_items:', e.message);
    }
  }
}

// Asegurar columnas del router LLM (cloud-first) en llm_configs.
const llmConfigsTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='llm_configs'")
  .get();
if (llmConfigsTableExists) {
  const addLlmConfigColumn = (column: string) => {
    try {
      db.exec(`ALTER TABLE llm_configs ADD COLUMN ${column};`);
    } catch (e: any) {
      if (!e.message?.includes('duplicate column')) {
        logger.warn(`[db] No se pudo agregar ${column} a llm_configs:`, e.message);
      }
    }
  };
  addLlmConfigColumn('is_local INTEGER DEFAULT 0');
  addLlmConfigColumn('cost_cap_usd REAL');
  addLlmConfigColumn('timeout_ms INTEGER DEFAULT 30000');
  addLlmConfigColumn('retries INTEGER DEFAULT 1');
  // Carrusel de proveedores (CW-195): cooldown tras 429/cuota. Default 5 min.
  addLlmConfigColumn('cooldown_ms INTEGER DEFAULT 300000');
  // CAG / contexto estable (fase 3): prefijo de marca reutilizable entre
  // llamadas + keep_alive de Ollama (segundos; -1 = permanente). Nullable.
  addLlmConfigColumn('stable_prefix TEXT');
  addLlmConfigColumn('keep_alive INTEGER');
}

// Asegurar columna de email en users (recolectada por el wizard general para
// el admin principal). La tabla users la crea scripts/migrate.ts; en DB de
// test puede no existir todavía, por eso se guarda la existencia primero.
const usersTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'")
  .get();
if (usersTableExists) {
  try {
    db.exec('ALTER TABLE users ADD COLUMN email TEXT;');
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      logger.warn('[db] No se pudo agregar email a users:', e.message);
    }
  }
}

// TOTP single-use (1013 MED): last accepted time-step per user; same statement
// as scripts/migrate.ts, kept here for installs that already ran migrate.
if (usersTableExists) {
  try {
    db.exec('ALTER TABLE users ADD COLUMN totp_last_step INTEGER;');
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      logger.warn('[db] No se pudo agregar totp_last_step a users:', e.message);
    }
  }
}

// Asegurar valores extendidos de status e item_type en social_inbox_items.
function socialInboxSchemaContains(fragment: string): boolean {
  const info = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='social_inbox_items'").get() as { sql: string } | undefined;
  return !!info?.sql?.includes(fragment);
}
if (socialInboxTableExists && (!socialInboxSchemaContains("'pending'") || !socialInboxSchemaContains("'auto'") || !socialInboxSchemaContains("'review'"))) {
  logger.info('[db] Expandiendo social_inbox_items para estados pending/auto y tipo review...');
  try {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      CREATE TABLE social_inbox_items_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel TEXT NOT NULL,
        account_id INTEGER NOT NULL,
        external_item_id TEXT NOT NULL,
        item_type TEXT NOT NULL CHECK(item_type IN ('comment','mention','dm','review')),
        author_name TEXT,
        author_handle TEXT,
        content TEXT,
        url TEXT,
        status TEXT DEFAULT 'unread' CHECK(status IN ('unread','read','replied','archived','pending_approval','pending','auto')),
        replied_with_publication_id INTEGER REFERENCES publications(id),
        raw_json TEXT,
        sentiment TEXT,
        sentiment_score REAL,
        priority TEXT,
        suggested_reply TEXT,
        fetched_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);
    db.exec(`
      INSERT INTO social_inbox_items_new (
        id, channel, account_id, external_item_id, item_type, author_name, author_handle,
        content, url, status, replied_with_publication_id, raw_json, sentiment, sentiment_score,
        priority, suggested_reply, fetched_at
      )
      SELECT
        id, channel, account_id, external_item_id, item_type, author_name, author_handle,
        content, url, status, replied_with_publication_id, raw_json, sentiment, sentiment_score,
        priority, suggested_reply, fetched_at
      FROM social_inbox_items;
    `);
    db.exec('DROP TABLE social_inbox_items;');
    db.exec('ALTER TABLE social_inbox_items_new RENAME TO social_inbox_items;');
    db.exec('CREATE INDEX IF NOT EXISTS idx_social_inbox_items_channel ON social_inbox_items(channel);');
    db.exec('CREATE INDEX IF NOT EXISTS idx_social_inbox_items_status ON social_inbox_items(status);');
    db.exec('CREATE INDEX IF NOT EXISTS idx_social_inbox_items_fetched ON social_inbox_items(fetched_at DESC);');
    db.exec('PRAGMA foreign_keys = ON;');
  } catch (e: any) {
    logger.warn('[db] No se pudo expandir social_inbox_items:', e.message);
  }
}

// Asegurar tabla de historial de respuestas del inbox unificado.
db.exec(`
  CREATE TABLE IF NOT EXISTS social_inbox_replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inbox_item_id INTEGER NOT NULL REFERENCES social_inbox_items(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    sent_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status TEXT NOT NULL DEFAULT 'sending' CHECK(status IN ('sending','sent','pending_manual','failed','auto_queued')),
    external_id TEXT,
    error_message TEXT,
    source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','sgchat','system'))
  );
  CREATE INDEX IF NOT EXISTS idx_social_inbox_replies_item ON social_inbox_replies(inbox_item_id);
  CREATE INDEX IF NOT EXISTS idx_social_inbox_replies_status ON social_inbox_replies(status);
  CREATE INDEX IF NOT EXISTS idx_social_inbox_replies_sent_at ON social_inbox_replies(sent_at DESC);
`);

// Asegurar tabla de cuentas de Reddit para instalaciones existentes y DBs de test.
db.exec(`
  CREATE TABLE IF NOT EXISTS reddit_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    username TEXT,
    client_id TEXT NOT NULL,
    access_token TEXT,
    refresh_token TEXT,
    expires_at TEXT,
    scopes TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
    profile_url TEXT,
    metadata TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_reddit_accounts_status ON reddit_accounts(status);
`);

// Asegurar tabla de relaciones entre assets y entidades (posts, videos, etc.)
db.exec(`
  CREATE TABLE IF NOT EXISTS asset_relations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_type TEXT NOT NULL,
    source_id INTEGER NOT NULL,
    target_type TEXT NOT NULL,
    target_id INTEGER NOT NULL,
    relation_type TEXT NOT NULL DEFAULT 'generated_from',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(source_type, source_id, target_type, target_id, relation_type)
  );
  CREATE INDEX IF NOT EXISTS idx_asset_relations_source ON asset_relations(source_type, source_id);
  CREATE INDEX IF NOT EXISTS idx_asset_relations_target ON asset_relations(target_type, target_id);
`);

// Asegurar tabla de locks de edición colaborativa de borradores.
db.exec(`
  CREATE TABLE IF NOT EXISTS draft_edit_locks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER NOT NULL UNIQUE REFERENCES drafts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    locked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_draft_edit_locks_draft_id ON draft_edit_locks(draft_id);
  CREATE INDEX IF NOT EXISTS idx_draft_edit_locks_expires_at ON draft_edit_locks(expires_at);
`);

// Asegurar tablas de seguridad (login attempts y security events).
db.exec(`
  CREATE TABLE IF NOT EXISTS login_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    username TEXT,
    attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    success INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_login_attempts_ip_at ON login_attempts(ip_address, attempted_at);
  CREATE INDEX IF NOT EXISTS idx_login_attempts_at ON login_attempts(attempted_at);

  CREATE TABLE IF NOT EXISTS security_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info', 'warning', 'medium', 'high', 'critical')),
    ip_address TEXT,
    path TEXT,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_security_events_type ON security_events(event_type);
  CREATE INDEX IF NOT EXISTS idx_security_events_ip ON security_events(ip_address);
  CREATE INDEX IF NOT EXISTS idx_security_events_created_at ON security_events(created_at DESC);
`);

// S9: tablas del segundo factor (2FA all-levels, contrato 2fa_all_levels_v1.md).
// El secreto TOTP se guarda cifrado (enc:...) y los códigos backup hasheados.
db.exec(`
  CREATE TABLE IF NOT EXISTS twofa_factors (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    secret_encrypted TEXT NOT NULL,
    enrolled_at TEXT NOT NULL,
    backup_code_hashes TEXT NOT NULL DEFAULT '[]',
    method TEXT NOT NULL DEFAULT 'totp'
  );

  CREATE TABLE IF NOT EXISTS twofa_user_state (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    grace_started_at TEXT,
    grace_logins INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS twofa_stepups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    session_hash TEXT NOT NULL,
    verified_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_twofa_stepups_user_action ON twofa_stepups(user_id, action, session_hash);
  CREATE INDEX IF NOT EXISTS idx_twofa_stepups_expires_at ON twofa_stepups(expires_at);

  CREATE TABLE IF NOT EXISTS twofa_audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event TEXT NOT NULL,
    actor_id INTEGER,
    actor_username TEXT,
    tenant_id TEXT,
    role TEXT,
    result TEXT NOT NULL DEFAULT 'ok',
    details TEXT,
    ip TEXT,
    ts TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_twofa_audit_event ON twofa_audit_log(event);
  CREATE INDEX IF NOT EXISTS idx_twofa_audit_ts ON twofa_audit_log(ts);
`);

// Asegurar tabla genérica de locks de colisión para edición colaborativa.
db.exec(`
  CREATE TABLE IF NOT EXISTS collision_locks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    locked_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    locked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    session_id TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_collision_locks_resource ON collision_locks(resource_type, resource_id);
  CREATE INDEX IF NOT EXISTS idx_collision_locks_expires_at ON collision_locks(expires_at);
  CREATE INDEX IF NOT EXISTS idx_collision_locks_session_id ON collision_locks(session_id);
`);

// Nota: SQLite no permite índices parciales con funciones no determinísticas como datetime('now').
// Eliminamos el índice parcial si existía en versiones anteriores y lo reemplazamos por un índice regular.
try {
  db.exec('DROP INDEX IF EXISTS idx_collision_locks_active_unique;');
} catch {
  // ignore
}

// La unicidad de locks activos se garantiza a nivel de aplicación en acquireLock:
// se limpian locks expirados y se verifica que no exista un lock vigente de otro usuario
// antes de insertar o actualizar.

// Asegurar tablas de co-edición en tiempo real para borradores.
// draft_cursor_positions guarda la última posición del cursor de cada usuario.
// draft_field_edits guarda la última edición por campo para reconciliar cambios remotos.
db.exec(`
  CREATE TABLE IF NOT EXISTS draft_cursor_positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    cursor_range TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(draft_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_draft_cursor_positions_draft_id ON draft_cursor_positions(draft_id);
  CREATE INDEX IF NOT EXISTS idx_draft_cursor_positions_updated_at ON draft_cursor_positions(updated_at);

  CREATE TABLE IF NOT EXISTS draft_field_edits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    field_name TEXT NOT NULL,
    value TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(draft_id, user_id, field_name)
  );
  CREATE INDEX IF NOT EXISTS idx_draft_field_edits_draft_id ON draft_field_edits(draft_id);
  CREATE INDEX IF NOT EXISTS idx_draft_field_edits_applied_at ON draft_field_edits(applied_at);
`);

// Asegurar tabla de vectores de memoria para RAG / brand voice.
// La columna tenant_id sigue la convencion S1 de scripts/migrate.ts
// (TENANT_DATA_TABLES): NOT NULL DEFAULT 'default' — el dueno/background
// escribe en el tenant 'default'. migrate.ts es quien posee esa migracion;
// aca se repite solo para DBs abiertas sin correr migrate.
db.exec(`
  CREATE TABLE IF NOT EXISTS memory_vectors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    content TEXT NOT NULL,
    embedding TEXT NOT NULL,
    metadata TEXT NOT NULL DEFAULT '{}',
    tenant_id TEXT NOT NULL DEFAULT 'default',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_memory_vectors_source ON memory_vectors(source);
  CREATE INDEX IF NOT EXISTS idx_memory_vectors_created_at ON memory_vectors(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_memory_vectors_tenant_id ON memory_vectors(tenant_id);
`);

// Asegurar tabla de respuestas guardadas (templates) por red social.
db.exec(`
  CREATE TABLE IF NOT EXISTS saved_replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    network TEXT NOT NULL DEFAULT 'all',
    content TEXT NOT NULL,
    placeholders TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    usage_count INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_saved_replies_network ON saved_replies(network);
  CREATE INDEX IF NOT EXISTS idx_saved_replies_name ON saved_replies(name);
`);

// Asegurar tabla de frases a evitar en contenido generado por IA.
db.exec(`
  CREATE TABLE IF NOT EXISTS phrases_to_avoid (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phrase TEXT UNIQUE NOT NULL,
    category TEXT DEFAULT 'generic_ai',
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_phrases_to_avoid_active ON phrases_to_avoid(is_active);
  CREATE INDEX IF NOT EXISTS idx_phrases_to_avoid_category ON phrases_to_avoid(category);
`);

// Asegurar tabla unificada de reseñas (multi-red).
// Si existe la tabla legacy google_business_reviews, migrate.ts la migra a reviews.
db.exec(`
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL DEFAULT 'google_business',
    account_id INTEGER NOT NULL,
    external_review_id TEXT NOT NULL,
    author_name TEXT,
    author_photo_url TEXT,
    rating INTEGER,
    comment TEXT,
    reply_text TEXT,
    replied_at TEXT,
    review_date TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'replied', 'ignored', 'archived')),
    raw_json TEXT NOT NULL DEFAULT '{}',
    fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(channel, account_id, external_review_id)
  );
  CREATE INDEX IF NOT EXISTS idx_reviews_channel ON reviews(channel);
  CREATE INDEX IF NOT EXISTS idx_reviews_account_id ON reviews(account_id);
  CREATE INDEX IF NOT EXISTS idx_reviews_status ON reviews(status);
  CREATE INDEX IF NOT EXISTS idx_reviews_rating ON reviews(rating);
  CREATE INDEX IF NOT EXISTS idx_reviews_review_date ON reviews(review_date DESC);
  CREATE INDEX IF NOT EXISTS idx_reviews_fetched_at ON reviews(fetched_at);
`);

// Asegurar tabla de trabajos de carga masiva de publicaciones.
db.exec(`
  CREATE TABLE IF NOT EXISTS bulk_upload_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    total_rows INTEGER NOT NULL DEFAULT 0,
    success_rows INTEGER NOT NULL DEFAULT 0,
    error_rows INTEGER NOT NULL DEFAULT 0,
    errors_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'completed', 'error')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_bulk_upload_jobs_status ON bulk_upload_jobs(status);
  CREATE INDEX IF NOT EXISTS idx_bulk_upload_jobs_created_at ON bulk_upload_jobs(created_at DESC);
`);

// Asegurar tabla de evergreen content recycling queue.
db.exec(`
  CREATE TABLE IF NOT EXISTS recycling_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
    original_publication_id INTEGER REFERENCES publications(id) ON DELETE SET NULL,
    channel TEXT NOT NULL,
    account_id INTEGER,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'scheduled', 'published', 'paused')),
    interval_days INTEGER NOT NULL DEFAULT 30,
    next_run_at TEXT,
    variation_prompt TEXT,
    max_repeats INTEGER NOT NULL DEFAULT 5,
    repeat_count INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_recycling_queue_status ON recycling_queue(status);
  CREATE INDEX IF NOT EXISTS idx_recycling_queue_next_run_at ON recycling_queue(next_run_at);
  CREATE INDEX IF NOT EXISTS idx_recycling_queue_draft_id ON recycling_queue(draft_id);
  CREATE INDEX IF NOT EXISTS idx_recycling_queue_created_by ON recycling_queue(created_by);
`);

// Asegurar tablas de RSS auto-posting / content curation.
db.exec(`
  CREATE TABLE IF NOT EXISTS rss_feeds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    keywords_filter TEXT NOT NULL DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    check_interval_minutes INTEGER NOT NULL DEFAULT 60,
    last_checked_at TEXT,
    default_channel TEXT NOT NULL DEFAULT 'blog',
    default_tone TEXT NOT NULL DEFAULT 'professional',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_rss_feeds_active ON rss_feeds(is_active);
  CREATE INDEX IF NOT EXISTS idx_rss_feeds_last_checked ON rss_feeds(last_checked_at);
  CREATE INDEX IF NOT EXISTS idx_rss_feeds_created_by ON rss_feeds(created_by);

  CREATE TABLE IF NOT EXISTS rss_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feed_id INTEGER NOT NULL REFERENCES rss_feeds(id) ON DELETE CASCADE,
    guid TEXT NOT NULL,
    title TEXT NOT NULL,
    link TEXT NOT NULL,
    description TEXT,
    published_at TEXT,
    processed_at TEXT,
    draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'processed', 'ignored', 'error')),
    raw_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(feed_id, guid)
  );
  CREATE INDEX IF NOT EXISTS idx_rss_items_feed_id ON rss_items(feed_id);
  CREATE INDEX IF NOT EXISTS idx_rss_items_status ON rss_items(status);
  CREATE INDEX IF NOT EXISTS idx_rss_items_guid ON rss_items(guid);
`);

// Asegurar tabla de páginas Link in Bio / microsite.
db.exec(`
  CREATE TABLE IF NOT EXISTS linkinbio_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT,
    avatar_url TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    theme TEXT NOT NULL DEFAULT '{}',
    links TEXT NOT NULL DEFAULT '[]',
    social_links TEXT NOT NULL DEFAULT '[]',
    show_social_icons INTEGER NOT NULL DEFAULT 1,
    show_recent_posts INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_linkinbio_pages_slug ON linkinbio_pages(slug);
  CREATE INDEX IF NOT EXISTS idx_linkinbio_pages_active ON linkinbio_pages(is_active);
`);

// Asegurar tablas de UTM builder y ROI tracking.
db.exec(`
  CREATE TABLE IF NOT EXISTS utm_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    base_url TEXT NOT NULL,
    utm_source TEXT NOT NULL,
    utm_medium TEXT NOT NULL,
    utm_campaign TEXT NOT NULL,
    utm_term TEXT,
    utm_content TEXT,
    full_url TEXT NOT NULL,
    campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
    draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
    channel TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_utm_links_campaign_id ON utm_links(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_utm_links_draft_id ON utm_links(draft_id);
  CREATE INDEX IF NOT EXISTS idx_utm_links_created_by ON utm_links(created_by);

  CREATE TABLE IF NOT EXISTS utm_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    utm_link_id INTEGER NOT NULL REFERENCES utm_links(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    clicks INTEGER NOT NULL DEFAULT 0,
    impressions INTEGER NOT NULL DEFAULT 0,
    conversions INTEGER NOT NULL DEFAULT 0,
    cost REAL NOT NULL DEFAULT 0,
    revenue REAL NOT NULL DEFAULT 0,
    raw_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(utm_link_id, date)
  );
  CREATE INDEX IF NOT EXISTS idx_utm_metrics_link_id ON utm_metrics(utm_link_id);
  CREATE INDEX IF NOT EXISTS idx_utm_metrics_date ON utm_metrics(date);
`);

// Asegurar tablas de Employee Advocacy.
db.exec(`
  CREATE TABLE IF NOT EXISTS advocacy_campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused', 'archived')),
    instructions TEXT,
    scheduled_window_start TEXT,
    scheduled_window_end TEXT,
    rewards TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_advocacy_campaigns_status ON advocacy_campaigns(status);
  CREATE INDEX IF NOT EXISTS idx_advocacy_campaigns_draft_id ON advocacy_campaigns(draft_id);
  CREATE INDEX IF NOT EXISTS idx_advocacy_campaigns_created_by ON advocacy_campaigns(created_by);

  CREATE TABLE IF NOT EXISTS advocacy_shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL REFERENCES advocacy_campaigns(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_channel TEXT NOT NULL,
    account_id INTEGER NOT NULL,
    variant_content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'shared', 'scheduled', 'error')),
    scheduled_at TEXT,
    external_url TEXT,
    engagement_estimate INTEGER NOT NULL DEFAULT 0,
    publication_id INTEGER REFERENCES publications(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_advocacy_shares_campaign_id ON advocacy_shares(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_advocacy_shares_user_id ON advocacy_shares(user_id);
  CREATE INDEX IF NOT EXISTS idx_advocacy_shares_status ON advocacy_shares(status);
  CREATE INDEX IF NOT EXISTS idx_advocacy_shares_scheduled_at ON advocacy_shares(scheduled_at);
`);

// Asegurar tablas de Influencer CRM.
db.exec(`
  CREATE TABLE IF NOT EXISTS influencers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    niche TEXT,
    location TEXT,
    followers_estimate INTEGER NOT NULL DEFAULT 0,
    engagement_estimate REAL NOT NULL DEFAULT 0,
    notes TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'prospect' CHECK(status IN ('prospect', 'contacted', 'negotiating', 'active', 'inactive')),
    social_handles TEXT NOT NULL DEFAULT '{}',
    rate_currency TEXT,
    rate_amount REAL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_influencers_status ON influencers(status);
  CREATE INDEX IF NOT EXISTS idx_influencers_niche ON influencers(niche);
  CREATE INDEX IF NOT EXISTS idx_influencers_tags ON influencers(tags);
  CREATE INDEX IF NOT EXISTS idx_influencers_created_by ON influencers(created_by);

  CREATE TABLE IF NOT EXISTS influencer_collaborations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    influencer_id INTEGER NOT NULL REFERENCES influencers(id) ON DELETE CASCADE,
    campaign_name TEXT,
    draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'in_progress', 'completed', 'cancelled', 'paused')),
    deliverables TEXT,
    due_date TEXT,
    cost REAL,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_influencer_collaborations_influencer_id ON influencer_collaborations(influencer_id);
  CREATE INDEX IF NOT EXISTS idx_influencer_collaborations_status ON influencer_collaborations(status);
  CREATE INDEX IF NOT EXISTS idx_influencer_collaborations_draft_id ON influencer_collaborations(draft_id);
`);

// Asegurar tablas de sincronización de comentarios de publicidades (Ad Comments Sync).
db.exec(`
  CREATE TABLE IF NOT EXISTS ad_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL,
    network_account_id TEXT,
    ad_account_id TEXT NOT NULL,
    access_token TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'error')),
    metadata TEXT NOT NULL DEFAULT '{}',
    last_error TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_ad_accounts_channel ON ad_accounts(channel);
  CREATE INDEX IF NOT EXISTS idx_ad_accounts_status ON ad_accounts(status);
  CREATE INDEX IF NOT EXISTS idx_ad_accounts_ad_account_id ON ad_accounts(ad_account_id);

  CREATE TABLE IF NOT EXISTS ad_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ad_account_id INTEGER NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE,
    external_comment_id TEXT NOT NULL,
    ad_id TEXT,
    post_id TEXT,
    author_name TEXT,
    author_id TEXT,
    message TEXT,
    parent_id TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'replied', 'hidden', 'archived')),
    replied_text TEXT,
    replied_at TEXT,
    raw_json TEXT NOT NULL DEFAULT '{}',
    fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(ad_account_id, external_comment_id)
  );
  CREATE INDEX IF NOT EXISTS idx_ad_comments_ad_account_id ON ad_comments(ad_account_id);
  CREATE INDEX IF NOT EXISTS idx_ad_comments_status ON ad_comments(status);
  CREATE INDEX IF NOT EXISTS idx_ad_comments_external_comment_id ON ad_comments(external_comment_id);
  CREATE INDEX IF NOT EXISTS idx_ad_comments_fetched_at ON ad_comments(fetched_at DESC);
`);

// Asegurar columnas nuevas en media_assets (subidas manuales).
const mediaAssetsTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='media_assets'")
  .get();
if (mediaAssetsTableExists) {
  const addMediaAssetColumn = (column: string) => {
    try {
      db.exec(`ALTER TABLE media_assets ADD COLUMN ${column};`);
    } catch (e: any) {
      if (!e.message?.includes('duplicate column')) {
        logger.warn(`[db] No se pudo agregar ${column} a media_assets:`, e.message);
      }
    }
  };
  addMediaAssetColumn('mime_type TEXT');
  addMediaAssetColumn('size_bytes INTEGER');
  addMediaAssetColumn('created_by INTEGER');
}

// Asegurar columnas de contenido HTML enriquecido en borradores y revisiones.
const draftsTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='drafts'")
  .get();
if (draftsTableExists) {
  try {
    db.exec('ALTER TABLE drafts ADD COLUMN content_html TEXT;');
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      logger.warn('[db] No se pudo agregar content_html a drafts:', e.message);
    }
  }
}
const draftRevisionsTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='draft_revisions'")
  .get();
if (draftRevisionsTableExists) {
  try {
    db.exec('ALTER TABLE draft_revisions ADD COLUMN content_html TEXT;');
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      logger.warn('[db] No se pudo agregar content_html a draft_revisions:', e.message);
    }
  }
}

// Asegurar tabla de casos de éxito para el marketing de Reteia.
db.exec(`
  CREATE TABLE IF NOT EXISTS case_studies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    client_name TEXT NOT NULL,
    industry TEXT,
    challenge TEXT NOT NULL DEFAULT '',
    solution TEXT NOT NULL DEFAULT '',
    results_json TEXT NOT NULL DEFAULT '[]',
    quote TEXT,
    author TEXT,
    role TEXT,
    logo_url TEXT,
    featured INTEGER NOT NULL DEFAULT 0,
    country TEXT DEFAULT 'both' CHECK(country IN ('ar', 'py', 'both')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_case_studies_featured ON case_studies(featured);
  CREATE INDEX IF NOT EXISTS idx_case_studies_country ON case_studies(country);
  CREATE INDEX IF NOT EXISTS idx_case_studies_created_at ON case_studies(created_at DESC);
`);

// Asegurar tablas de tutoriales en video y progreso por usuario.
db.exec(`
  CREATE TABLE IF NOT EXISTS video_tutorials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    video_url TEXT NOT NULL,
    thumbnail_url TEXT,
    category TEXT NOT NULL DEFAULT 'general',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_video_tutorials_category ON video_tutorials(category);
  CREATE INDEX IF NOT EXISTS idx_video_tutorials_active ON video_tutorials(is_active);
  CREATE INDEX IF NOT EXISTS idx_video_tutorials_sort ON video_tutorials(sort_order);

  CREATE TABLE IF NOT EXISTS tutorial_progress (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tutorial_id INTEGER NOT NULL REFERENCES video_tutorials(id) ON DELETE CASCADE,
    progress_pct INTEGER NOT NULL DEFAULT 0 CHECK(progress_pct BETWEEN 0 AND 100),
    completed_at TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, tutorial_id)
  );
  CREATE INDEX IF NOT EXISTS idx_tutorial_progress_user ON tutorial_progress(user_id);
  CREATE INDEX IF NOT EXISTS idx_tutorial_progress_completed ON tutorial_progress(completed_at);
`);

/**
 * @summary Panel user record.
 *
 * password_hash is bcrypt (or legacy SHA-256 pending migration). totp_secret
 * contains the base32 TOTP secret or {@link PENDING_TOTP} while 2FA is not set up.
 */
export interface User {
  id: number;
  username: string;
  email: string | null;
  password_hash: string;
  totp_secret: string;
  role: 'admin' | 'editor' | 'advocate';
  tenant_id: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a LlmConfig record or payload.
 */
export interface LlmConfig {
  id: number;
  provider: string;
  name: string;
  endpoint: string;
  api_key: string;
  model: string;
  temperature: number | null;
  max_tokens: number | null;
  sort_order: number;
  is_default: number;
  is_active: number;
  is_local: number;
  cost_cap_usd: number | null;
  timeout_ms: number | null;
  retries: number | null;
  cooldown_ms: number | null;
  stable_prefix: string | null;
  keep_alive: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a ImageConfig record or payload.
 */
export interface ImageConfig {
  id: number;
  provider: string;
  name: string;
  api_key: string | null;
  endpoint: string | null;
  model: string | null;
  size: string | null;
  steps: number | null;
  sort_order: number;
  is_default: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a VideoConfig record or payload.
 */
export interface VideoConfig {
  id: number;
  provider: string;
  name: string;
  api_key: string | null;
  endpoint: string | null;
  model: string | null;
  sort_order: number;
  is_default: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a ImageComposition record or payload.
 */
export interface ImageComposition {
  id: number;
  name: string;
  base_image_path: string;
  width: number;
  height: number;
  layers: string;
  output_path: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a ImageVariant record or payload.
 */
export interface ImageVariant {
  id: number;
  master_path: string;
  network: string;
  variant_path: string;
  created_at: string;
}

/**
 * @summary Shape of a VideoJob record or payload.
 */
export interface VideoJob {
  id: number;
  user_id: number;
  status: 'pending' | 'running' | 'completed' | 'error';
  params: string;
  result_url: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary LinkedIn OAuth account record.
 *
 * Tokens are stored encrypted and only decrypted when read through the getters
 * in this file.
 */
export interface LinkedInAccount {
  id: number;
  account_type: 'personal' | 'page' | 'community';
  name: string;
  linkedin_id: string;
  organization_urn: string | null;
  profile_url: string;
  access_token: string;
  refresh_token: string;
  expires_at: string | null;
  scopes: string;
  status: 'active' | 'inactive' | 'expired';
  created_at: string;
  updated_at: string;
  tenant_id: string;
}

/**
 * @summary Update the organization URN for a LinkedIn account.
 *
 * @param id - LinkedIn account primary key.
 * @param organizationUrn - LinkedIn organization URN, or null for personal accounts.
 * @returns Nothing.
 */
export function updateLinkedInAccountOrganizationUrn(id: number, organizationUrn: string | null) {
  db.prepare(`
    UPDATE linkedin_accounts
    SET organization_urn = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(organizationUrn ?? null, id);
}

function decryptLinkedInAccount<T extends LinkedInAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    access_token: decryptSecret(row.access_token) as string,
    refresh_token: decryptSecret(row.refresh_token),
  } as T;
}

/**
 * @summary List all LinkedIn accounts ordered by name.
 *
 * Access and refresh tokens are decrypted before returning.
 *
 * @returns Array of LinkedIn account records.
 */
export function getAllLinkedInAccounts(): LinkedInAccount[] {
  return (db.prepare('SELECT * FROM linkedin_accounts ORDER BY name').all() as LinkedInAccount[]).map(decryptLinkedInAccount);
}

/**
 * @summary Find a LinkedIn account by identifier.
 *
 * @param id - LinkedIn account primary key.
 * @returns The matching account with decrypted tokens, or undefined if not found.
 */
export function getLinkedInAccountById(id: number): LinkedInAccount | undefined {
  return decryptLinkedInAccount(db.prepare('SELECT * FROM linkedin_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as LinkedInAccount | undefined);
}

/**
 * @summary Create a new LinkedIn account, encrypting its tokens.
 *
 * @param name - Display name for the account.
 * @param accountType - Type of LinkedIn account.
 * @param linkedinId - LinkedIn internal identifier.
 * @param profileUrl - Public profile URL.
 * @param accessToken - OAuth access token (encrypted at rest).
 * @param refreshToken - OAuth refresh token (encrypted at rest).
 * @param expiresAt - Token expiration ISO timestamp.
 * @param scopes - Granted OAuth scopes.
 * @param organizationUrn - Organization URN for company pages.
 * @param status - Account status.
 * @param skipLimitCheck - Whether to bypass the social account license limit.
 * @param tenantId - Tenant propietario (S4). Default 'default' cuando no se
 *   indica (llamadas de tests/jobs); los callbacks OAuth pasan el del usuario.
 * @returns The created LinkedIn account record.
 * @throws {Error} When the license limit is reached or the insert fails.
 */
export function createLinkedInAccount(
  name: string,
  accountType: LinkedInAccount['account_type'] = 'personal',
  linkedinId?: string,
  profileUrl?: string,
  accessToken?: string,
  refreshToken?: string,
  expiresAt?: string,
  scopes?: string,
  organizationUrn?: string | null,
  status: LinkedInAccount['status'] = 'active',
  skipLimitCheck?: boolean,
  tenantId?: string
): LinkedInAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO linkedin_accounts (account_type, name, linkedin_id, organization_urn, profile_url, access_token, refresh_token, expires_at, scopes, status, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    accountType,
    name,
    linkedinId || null,
    organizationUrn ?? null,
    profileUrl || null,
    encryptSecret(accessToken),
    encryptSecret(refreshToken),
    expiresAt || null,
    scopes || null,
    status,
    tenantId || 'default'
  );
  return getLinkedInAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update fields of an existing LinkedIn account.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateLinkedInAccount(
  id: number,
  fields: {
    name?: string;
    accountType?: LinkedInAccount['account_type'];
    linkedinId?: string;
    organizationUrn?: string | null;
    profileUrl?: string;
    accessToken?: string;
    refreshToken?: string | null;
    expiresAt?: string | null;
    scopes?: string;
    status?: LinkedInAccount['status'];
  }
) {
  const existing = getLinkedInAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE linkedin_accounts SET
      account_type = COALESCE(?, account_type),
      name = COALESCE(?, name),
      linkedin_id = COALESCE(?, linkedin_id),
      organization_urn = COALESCE(?, organization_urn),
      profile_url = COALESCE(?, profile_url),
      access_token = COALESCE(?, access_token),
      refresh_token = COALESCE(?, refresh_token),
      expires_at = COALESCE(?, expires_at),
      scopes = COALESCE(?, scopes),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.accountType ?? null,
    fields.name ?? null,
    fields.linkedinId ?? null,
    fields.organizationUrn !== undefined ? fields.organizationUrn : null,
    fields.profileUrl ?? null,
    fields.accessToken !== undefined ? encryptSecret(fields.accessToken) : null,
    fields.refreshToken !== undefined ? encryptSecret(fields.refreshToken) : null,
    fields.expiresAt ?? null,
    fields.scopes ?? null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Shape of a Campaign record or payload.
 */
export interface Campaign {
  id: number;
  name: string;
  description: string | null;
  objective: string | null;
  target_audience: string | null;
  keywords: string | null;
  status: 'active' | 'paused' | 'completed' | 'archived';
  desired_posts: number;
  posts_created: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a Draft record or payload.
 */
export interface Draft {
  id: number;
  title: string;
  content: string;
  content_html: string | null;
  content_type: 'post' | 'article';
  tone: string;
  keywords: string;
  target: string;
  hero_image: string | null;
  hero_alt: string | null;
  category: string;
  country: 'ar' | 'py' | 'both';
  status: 'pending' | 'approved' | 'rejected' | 'published';
  ab_test_id: string | null;
  ab_variant: number;
  reference_image: string | null;
  edit_instruction: string | null;
  network: string | null;
  campaign_id: number | null;
  campaign_order: number;
  is_thread_post: number;
  thread_parent_id: number | null;
  thread_order: number;
  approved_by: string | null;
  tenant_id?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a AbTest record or payload.
 */
export interface AbTest {
  id: string;
  name: string;
  hypothesis: string | null;
  status: 'draft' | 'active' | 'paused' | 'completed' | 'canceled';
  metric: 'clicks' | 'engagement' | 'reach' | 'conversions';
  winner_draft_id: number | null;
  winner_ad_id: number | null;
  subject_type: 'draft' | 'ad' | null;
  subject_id: string | number | null;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a DraftRevision record or payload.
 */
export interface DraftRevision {
  id: number;
  draft_id: number;
  title: string;
  content: string;
  content_html: string | null;
  hero_image: string | null;
  hero_alt: string | null;
  category: string;
  country: string;
  changed_by: string;
  created_at: string;
}

/**
 * @summary Shape of a PublicationFeedback record or payload.
 */
export interface PublicationFeedback {
  id: number;
  draft_id: number;
  rating: number;
  comment: string | null;
  created_by: string;
  created_at: string;
}

/**
 * @summary Shape of a LinkedInAnalytic record or payload.
 */
export interface LinkedInAnalytic {
  id: number;
  publication_id: number;
  likes: number;
  comments: number;
  shares: number;
  impressions: number | null;
  clicks: number | null;
  raw_json: string | null;
  fetched_at: string;
}

/**
 * @summary Shape of a LinkedInApiProduct record or payload.
 */
export interface LinkedInApiProduct {
  id: number;
  product_name: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  requested_at: string | null;
  approved_at: string | null;
  expires_at: string | null;
  renewal_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a Notification record or payload.
 */
export interface Notification {
  id: number;
  type: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message: string;
  link: string | null;
  is_read: number;
  created_at: string;
}

/**
 * @summary Shape of a PublicationChannel record or payload.
 */
export type PublicationChannel =
  | 'blog'
  | 'linkedin_personal'
  | 'linkedin_page'
  | 'linkedin_community'
  | 'twitter'
  | 'facebook_page'
  | 'instagram'
  | 'bluesky'
  | 'tiktok'
  | 'pinterest'
  | 'google_business'
  | 'youtube'
  | 'threads'
  | 'whatsapp'
  | 'mastodon';

/**
 * @summary Shape of a Publication record or payload.
 */
export interface Publication {
  id: number;
  draft_id: number;
  channel: PublicationChannel;
  account_id: number | null;
  video_project_id: number | null;
  external_id: string | null;
  published_at: string | null;
  scheduled_at: string | null;
  status: 'pending' | 'success' | 'error';
  url: string | null;
  error_message: string | null;
  view_count: number;
  image_path: string | null;
  video_path: string | null;
  created_at: string;
}

/**
 * @summary Shape of a RecyclingQueueStatus record or payload.
 */
export type RecyclingQueueStatus = 'pending' | 'approved' | 'scheduled' | 'published' | 'paused';

/**
 * @summary Shape of a RecyclingQueueItem record or payload.
 */
export interface RecyclingQueueItem {
  id: number;
  draft_id: number;
  original_publication_id: number | null;
  channel: PublicationChannel;
  account_id: number | null;
  status: RecyclingQueueStatus;
  interval_days: number;
  next_run_at: string | null;
  variation_prompt: string | null;
  max_repeats: number;
  repeat_count: number;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a BulkUploadJob record or payload.
 */
export interface BulkUploadJob {
  id: number;
  filename: string;
  total_rows: number;
  success_rows: number;
  error_rows: number;
  errors_json: string;
  status: 'pending' | 'processing' | 'completed' | 'error';
  created_by: number | null;
  created_at: string;
}

/**
 * @summary Shape of a PromptType record or payload.
 */
export type PromptType =
  | 'text'
  | 'system_master'
  | 'community_master'
  | 'image_master'
  | 'image_edit_master'
  | 'video_master'
  | 'audio_master'
  | 'socialcore_kit_master';

/**
 * @summary Shape of a Prompt record or payload.
 */
export interface Prompt {
  id: number;
  name: string;
  content: string;
  category: string;
  type: PromptType;
  is_default: number;
  is_active: number;
  quality_options: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a AgentTask record or payload.
 */
export interface AgentTask {
  id: number;
  user_id: number;
  task_type: 'research' | 'generate_content' | 'refresh_site_context' | 'run_tests' | 'custom' | 'plan';
  title: string;
  prompt: string;
  params: string;
  status: 'pending' | 'running' | 'completed' | 'error' | 'cancelled';
  result: string | null;
  logs: string | null;
  approved: number;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a ResearchJob record or payload.
 */
export interface ResearchJob {
  id: number;
  user_id: number;
  topic: string;
  objective: string | null;
  status: 'running' | 'completed' | 'error';
  report: string | null;
  plan: string | null;
  approved: number;
  file_path: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a ResearchRequest record or payload.
 */
export interface ResearchRequest {
  id: number;
  topic: string;
  scope: string | null;
  status: 'pending' | 'researching' | 'completed' | 'rejected';
  report: string | null;
  proposed_actions: string;
  approved_actions: string;
  created_by: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a ProposedAction record or payload.
 */
export interface ProposedAction {
  title: string;
  description: string;
  priority: 'high' | 'medium' | 'low';
  risk: 'high' | 'medium' | 'low';
  files?: string[];
}

/**
 * @summary Shape of a ApprovedAction record or payload.
 */
export interface ApprovedAction extends ProposedAction {
  approved_at: string;
}

/**
 * @summary Shape of a ResearchReport record or payload.
 */
export interface ResearchReport {
  summary: string;
  sources: { title: string; url?: string; year?: string; note?: string }[];
  proposed_actions: ProposedAction[];
}

/**
 * @summary Shape of a GenerationJob record or payload.
 */
export interface GenerationJob {
  id: number;
  user_id: number;
  topic: string;
  format: 'post' | 'article' | 'pack';
  status: 'running' | 'completed' | 'error';
  params: string;
  post_result: string | null;
  article_result: string | null;
  image_result: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

function decryptLlmConfig<T extends LlmConfig | undefined>(row: T): T {
  if (!row) return row;
  return { ...row, api_key: decryptSecret(row.api_key) as string } as T;
}

function decryptImageConfig<T extends ImageConfig | undefined>(row: T): T {
  if (!row) return row;
  return { ...row, api_key: decryptSecret(row.api_key) } as T;
}

function decryptVideoConfig<T extends VideoConfig | undefined>(row: T): T {
  if (!row) return row;
  return { ...row, api_key: decryptSecret(row.api_key) } as T;
}

function decryptAudioConfig<T extends AudioConfig | undefined>(row: T): T {
  if (!row) return row;
  return { ...row, api_key: decryptSecret(row.api_key) } as T;
}

function decryptEmailSettings<T extends EmailSettings | undefined>(row: T): T {
  if (!row) return row;
  return { ...row, smtp_pass: decryptSecret(row.smtp_pass) as string } as T;
}

function decryptBackupConfig<T extends BackupConfig | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    password: decryptSecret(row.password),
    private_key: decryptSecret(row.private_key),
  } as T;
}

function decryptTwitterAccount<T extends TwitterAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    access_token: decryptSecret(row.access_token) as string,
    refresh_token: decryptSecret(row.refresh_token),
  } as T;
}

function decryptFacebookAccount<T extends FacebookAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    page_access_token: decryptSecret(row.page_access_token),
    user_access_token: decryptSecret(row.user_access_token),
    refresh_token: decryptSecret(row.refresh_token),
  } as T;
}

function decryptInstagramAccount<T extends InstagramAccount | undefined>(row: T): T {
  if (!row) return row;
  return { ...row, access_token: decryptSecret(row.access_token) } as T;
}

function decryptBlueskyAccount<T extends BlueskyAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    app_password: decryptSecret(row.app_password),
    access_token: decryptSecret(row.access_token),
  } as T;
}

function decryptTiktokAccount<T extends TiktokAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    access_token: decryptSecret(row.access_token),
    refresh_token: decryptSecret(row.refresh_token),
  } as T;
}

function decryptPinterestAccount<T extends PinterestAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    access_token: decryptSecret(row.access_token),
    refresh_token: decryptSecret(row.refresh_token),
  } as T;
}

function decryptGoogleBusinessAccount<T extends GoogleBusinessAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    access_token: decryptSecret(row.access_token),
    refresh_token: decryptSecret(row.refresh_token),
  } as T;
}

function decryptYouTubeAccount<T extends YouTubeAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    access_token: decryptSecret(row.access_token),
    refresh_token: decryptSecret(row.refresh_token),
  } as T;
}

function decryptThreadsAccount<T extends ThreadsAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    access_token: decryptSecret(row.access_token),
    refresh_token: decryptSecret(row.refresh_token),
  } as T;
}

function decryptMastodonAccount<T extends MastodonAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    access_token: decryptSecret(row.access_token),
    client_secret: decryptSecret(row.client_secret),
  } as T;
}

function decryptRedditAccount<T extends RedditAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    access_token: decryptSecret(row.access_token),
    refresh_token: decryptSecret(row.refresh_token),
  } as T;
}

function decryptTwitchAccount<T extends TwitchAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    client_secret: decryptSecret(row.client_secret),
    access_token: decryptSecret(row.access_token),
    refresh_token: decryptSecret(row.refresh_token),
  } as T;
}

function decryptWhatsAppAccount<T extends WhatsAppAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    access_token: decryptSecret(row.access_token) as string,
  } as T;
}

function decryptTelegramAccount<T extends TelegramAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    bot_token: decryptSecret(row.bot_token),
  } as T;
}

/**
 * @summary Retrieve a LlmConfig record by identifier.

 * @param provider - Entity identifier.
 * @returns The requested LlmConfig record, or undefined if not found.
 */
export function getLlmConfig(provider: string): LlmConfig | undefined {
  return decryptLlmConfig(db.prepare("SELECT * FROM llm_configs WHERE provider = ? AND is_active = 1 ORDER BY sort_order ASC, is_default DESC, id DESC LIMIT 1").get(provider) as LlmConfig | undefined);
}

/**
 * @summary List all LlmConfigs records.

 * @returns Array of AllLlmConfigs records.
 */
export function getAllLlmConfigs(): LlmConfig[] {
  return (db.prepare('SELECT * FROM llm_configs ORDER BY sort_order ASC, updated_at DESC').all() as LlmConfig[]).map(decryptLlmConfig);
}

/**
 * @summary Retrieve a ActiveLlmConfigs record by identifier.

 * @returns Array of ActiveLlmConfigs records.
 */
export function getActiveLlmConfigs(): LlmConfig[] {
  return (db.prepare('SELECT * FROM llm_configs WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all() as LlmConfig[]).map(decryptLlmConfig);
}

/**
 * @summary Retrieve a LlmConfigById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested LlmConfigById record, or undefined if not found.
 */
export function getLlmConfigById(id: number): LlmConfig | undefined {
  return decryptLlmConfig(db.prepare('SELECT * FROM llm_configs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as LlmConfig | undefined);
}

/**
 * @summary Retrieve a DefaultLlmConfig record by identifier.

 * @returns The requested DefaultLlmConfig record, or undefined if not found.
 */
export function getDefaultLlmConfig(): LlmConfig | undefined {
  return decryptLlmConfig(db.prepare('SELECT * FROM llm_configs WHERE is_active = 1 AND is_default = 1 ORDER BY sort_order ASC, id DESC LIMIT 1').get() as LlmConfig | undefined);
}

function getNextSortOrder(): number {
  const row = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 as next FROM llm_configs').get() as any;
  return row.next || 1;
}

/**
 * @summary Create a new LlmConfig record.

 * @param provider - Entity identifier.
 * @param name - Parameter.
 * @param model - Parameter.
 * @param endpoint - Parameter.
 * @param apiKey - Parameter.
 * @param temperature - Parameter.
 * @param maxTokens - Parameter.
 * @param isDefault = false - Parameter.
 * @param isActive = true - Parameter.
 * @param isLocal = false - Parameter.
 * @param costCapUsd - Parameter.
 * @param timeoutMs - Parameter.
 * @param retries - Parameter.
 * @param cooldownMs - Cooldown del carrusel tras 429/cuota (default 5 min).
 * @param stablePrefix - Contexto estable (CAG): prefijo de marca antepuesto al system prompt.
 * @param keepAlive - Ollama: segundos que el modelo queda en memoria (-1 = permanente).
 * @returns The created LlmConfig record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createLlmConfig(
  provider: string,
  name: string,
  model: string,
  endpoint?: string,
  apiKey?: string,
  temperature?: number,
  maxTokens?: number,
  isDefault = false,
  isActive = true,
  isLocal = false,
  costCapUsd?: number | null,
  timeoutMs?: number,
  retries?: number,
  cooldownMs?: number,
  stablePrefix?: string,
  keepAlive?: number
): LlmConfig {
  if (isDefault) {
    db.prepare('UPDATE llm_configs SET is_default = 0').run();
  }
  const sortOrder = getNextSortOrder();
  const result = db.prepare(`
    INSERT INTO llm_configs (provider, name, endpoint, api_key, model, temperature, max_tokens, sort_order, is_default, is_active, is_local, cost_cap_usd, timeout_ms, retries, cooldown_ms, stable_prefix, keep_alive)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    provider,
    name,
    endpoint || null,
    encryptSecret(apiKey),
    model,
    temperature ?? 0.7,
    maxTokens ?? 2000,
    sortOrder,
    isDefault ? 1 : 0,
    isActive ? 1 : 0,
    isLocal ? 1 : 0,
    costCapUsd ?? null,
    timeoutMs ?? 30000,
    retries ?? 1,
    cooldownMs ?? 300000,
    stablePrefix ?? null,
    keepAlive ?? null
  );
  return getLlmConfigById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing LlmConfig record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateLlmConfig(
  id: number,
  fields: {
    provider?: string;
    name?: string;
    model?: string;
    endpoint?: string;
    apiKey?: string;
    temperature?: number;
    maxTokens?: number;
    sortOrder?: number;
    isDefault?: boolean;
    isActive?: boolean;
    isLocal?: boolean;
    costCapUsd?: number | null;
    timeoutMs?: number;
    retries?: number;
    cooldownMs?: number;
    stablePrefix?: string | null;
    keepAlive?: number | null;
  }
) {
  const existing = getLlmConfigById(id);
  if (!existing) return;
  if (fields.isDefault) {
    db.prepare('UPDATE llm_configs SET is_default = 0').run();
  }
  db.prepare(`
    UPDATE llm_configs SET
      provider = COALESCE(?, provider),
      name = COALESCE(?, name),
      model = COALESCE(?, model),
      endpoint = COALESCE(?, endpoint),
      api_key = COALESCE(?, api_key),
      temperature = COALESCE(?, temperature),
      max_tokens = COALESCE(?, max_tokens),
      sort_order = COALESCE(?, sort_order),
      is_default = COALESCE(?, is_default),
      is_active = COALESCE(?, is_active),
      is_local = COALESCE(?, is_local),
      cost_cap_usd = COALESCE(?, cost_cap_usd),
      timeout_ms = COALESCE(?, timeout_ms),
      retries = COALESCE(?, retries),
      cooldown_ms = COALESCE(?, cooldown_ms),
      stable_prefix = COALESCE(?, stable_prefix),
      keep_alive = COALESCE(?, keep_alive),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.provider ?? null,
    fields.name ?? null,
    fields.model ?? null,
    fields.endpoint ?? null,
    fields.apiKey !== undefined ? encryptSecret(fields.apiKey) : null,
    fields.temperature ?? null,
    fields.maxTokens ?? null,
    fields.sortOrder ?? null,
    fields.isDefault !== undefined ? (fields.isDefault ? 1 : 0) : null,
    fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : null,
    fields.isLocal !== undefined ? (fields.isLocal ? 1 : 0) : null,
    fields.costCapUsd !== undefined ? fields.costCapUsd : null,
    fields.timeoutMs ?? null,
    fields.retries ?? null,
    fields.cooldownMs ?? null,
    fields.stablePrefix ?? null,
    fields.keepAlive ?? null,
    id
  );
}

/**
 * @summary Update an existing LlmConfigSortOrder record.

 * @param id - Entity identifier.
 * @param sortOrder - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateLlmConfigSortOrder(id: number, sortOrder: number) {
  db.prepare('UPDATE llm_configs SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(sortOrder, id);
}

/**
 * @summary Delete a LlmConfig record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteLlmConfig(id: number) {
  db.prepare('DELETE FROM llm_configs WHERE id = ?').run(id);
}

/**
 * @summary Shape of a EmailProvider record or payload.
 */
export interface EmailProvider {
  id: number;
  provider: string;
  name: string;
  api_key: string;
  endpoint: string | null;
  region: string | null;
  from_address: string;
  from_name: string;
  sort_order: number;
  is_default: number;
  is_active: number;
  metadata: string;
  created_at: string;
  updated_at: string;
}

function decryptEmailProvider<T extends EmailProvider | undefined>(row: T): T {
  if (!row) return row;
  return { ...row, api_key: decryptSecret(row.api_key) } as T;
}

/**
 * @summary Retrieve a EmailProvider record by identifier.

 * @param provider - Entity identifier.
 * @returns The requested EmailProvider record, or undefined if not found.
 */
export function getEmailProvider(provider: string): EmailProvider | undefined {
  return decryptEmailProvider(
    db.prepare(
      "SELECT * FROM email_providers WHERE provider = ? AND is_active = 1 ORDER BY sort_order ASC, is_default DESC, id DESC LIMIT 1"
    ).get(provider) as EmailProvider | undefined
  );
}

/**
 * @summary List all EmailProviders records.

 * @returns Array of AllEmailProviders records.
 */
export function getAllEmailProviders(): EmailProvider[] {
  return (
    db.prepare("SELECT * FROM email_providers ORDER BY sort_order ASC, updated_at DESC").all() as EmailProvider[]
  ).map(decryptEmailProvider);
}

/**
 * @summary Retrieve a ActiveEmailProviders record by identifier.

 * @returns Array of ActiveEmailProviders records.
 */
export function getActiveEmailProviders(): EmailProvider[] {
  return (
    db.prepare("SELECT * FROM email_providers WHERE is_active = 1 ORDER BY sort_order ASC, id DESC").all() as EmailProvider[]
  ).map(decryptEmailProvider);
}

/**
 * @summary Retrieve a EmailProviderById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested EmailProviderById record, or undefined if not found.
 */
export function getEmailProviderById(id: number): EmailProvider | undefined {
  return decryptEmailProvider(db.prepare("SELECT * FROM email_providers WHERE id = ? AND (? IS NULL OR tenant_id = ?)").get(id, scopeTid(), scopeTid()) as EmailProvider | undefined);
}

/**
 * @summary Retrieve a DefaultEmailProvider record by identifier.

 * @returns The requested DefaultEmailProvider record, or undefined if not found.
 */
export function getDefaultEmailProvider(): EmailProvider | undefined {
  return decryptEmailProvider(
    db.prepare(
      "SELECT * FROM email_providers WHERE is_active = 1 AND is_default = 1 ORDER BY sort_order ASC, id DESC LIMIT 1"
    ).get() as EmailProvider | undefined
  );
}

function getNextEmailProviderSortOrder(): number {
  const row = db.prepare("SELECT COALESCE(MAX(sort_order), 0) + 1 as next FROM email_providers").get() as {
    next: number;
  };
  return row.next || 1;
}

/**
 * Creates a new email provider configuration and optionally sets it as default.
 *
 * @param provider - Provider key (e.g. 'sendgrid', 'mailgun').
 * @param name - Display name for the provider.
 * @param fromAddress - Sender email address.
 * @param fromName - Sender display name.
 * @param apiKey - API key for the provider.
 * @param endpoint - Optional provider endpoint.
 * @param region - Optional provider region.
 * @param metadata - Optional extra metadata.
 * @param isDefault - Whether this provider should be the default.
 * @param isActive - Whether the provider is active.
 * @returns The created EmailProvider record.
 */
export function createEmailProvider(
  provider: string,
  name: string,
  fromAddress: string,
  fromName: string,
  apiKey: string,
  endpoint?: string,
  region?: string,
  metadata?: Record<string, unknown>,
  isDefault = false,
  isActive = true
): EmailProvider {
  if (isDefault) {
    db.prepare("UPDATE email_providers SET is_default = 0").run();
  }
  const sortOrder = getNextEmailProviderSortOrder();
  const result = db.prepare(
    `
    INSERT INTO email_providers (provider, name, api_key, endpoint, region, from_address, from_name, sort_order, is_default, is_active, metadata)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `
  ).run(
    provider,
    name,
    encryptSecret(apiKey),
    endpoint || null,
    region || null,
    fromAddress,
    fromName,
    sortOrder,
    isDefault ? 1 : 0,
    isActive ? 1 : 0,
    JSON.stringify(metadata ?? {})
  );
  return getEmailProviderById(Number(result.lastInsertRowid))!;
}

/**
 * Updates an existing email provider configuration.
 *
 * @param id - The email provider ID.
 * @param fields - Fields to update.
 * @returns void
 */
export function updateEmailProvider(
  id: number,
  fields: {
    provider?: string;
    name?: string;
    apiKey?: string;
    endpoint?: string;
    region?: string;
    fromAddress?: string;
    fromName?: string;
    sortOrder?: number;
    isDefault?: boolean;
    isActive?: boolean;
    metadata?: Record<string, unknown>;
  }
): void {
  const existing = getEmailProviderById(id);
  if (!existing) return;
  if (fields.isDefault) {
    db.prepare("UPDATE email_providers SET is_default = 0").run();
  }
  db.prepare(
    `
    UPDATE email_providers SET
      provider = COALESCE(?, provider),
      name = COALESCE(?, name),
      api_key = COALESCE(?, api_key),
      endpoint = COALESCE(?, endpoint),
      region = COALESCE(?, region),
      from_address = COALESCE(?, from_address),
      from_name = COALESCE(?, from_name),
      sort_order = COALESCE(?, sort_order),
      is_default = COALESCE(?, is_default),
      is_active = COALESCE(?, is_active),
      metadata = COALESCE(?, metadata),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `
  ).run(
    fields.provider ?? null,
    fields.name ?? null,
    fields.apiKey !== undefined ? encryptSecret(fields.apiKey) : null,
    fields.endpoint ?? null,
    fields.region ?? null,
    fields.fromAddress ?? null,
    fields.fromName ?? null,
    fields.sortOrder ?? null,
    fields.isDefault !== undefined ? (fields.isDefault ? 1 : 0) : null,
    fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    id
  );
}

/**
 * @summary Update an existing EmailProviderSortOrder record.

 * @param id - Entity identifier.
 * @param sortOrder - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateEmailProviderSortOrder(id: number, sortOrder: number): void {
  db.prepare("UPDATE email_providers SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(sortOrder, id);
}

/**
 * @summary Delete a EmailProvider record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteEmailProvider(id: number): void {
  db.prepare("DELETE FROM email_providers WHERE id = ?").run(id);
}

// === Email channel configs (v2) ===

/**
 * @summary Shape of a EmailConfig record or payload.
 */
export interface EmailConfig {
  id: number;
  name: string;
  provider: 'brevo' | 'resend' | 'mailchimp' | 'smtp' | 'reteiamailing';
  api_key_encrypted: string;
  endpoint: string | null;
  from_name: string;
  from_email: string;
  is_default: number;
  enabled: number;
  test_sent_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a EmailCampaign record or payload.
 */
export interface EmailCampaign {
  id: number;
  draft_id: number;
  subject: string;
  subject_variants: string;
  audience_json: string;
  provider_id: number;
  status: 'draft' | 'scheduled' | 'sending' | 'sent' | 'error';
  scheduled_at: string | null;
  sent_at: string | null;
  header_image: string | null;
  metrics: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a EmailAudienceSegment record or payload.
 */
export interface EmailAudienceSegment {
  email: string;
  name?: string;
  tags?: string[];
}

function decryptEmailConfig<T extends EmailConfig | undefined>(row: T): T {
  if (!row) return row;
  return { ...row, api_key_encrypted: decryptSecret(row.api_key_encrypted) as string } as T;
}

/**
 * @summary List all EmailConfigs records.

 * @returns Array of AllEmailConfigs records.
 */
export function getAllEmailConfigs(): EmailConfig[] {
  return (db.prepare('SELECT * FROM email_configs ORDER BY is_default DESC, updated_at DESC').all() as EmailConfig[]).map(decryptEmailConfig);
}

/**
 * @summary Retrieve a EmailConfigById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested EmailConfigById record, or undefined if not found.
 */
export function getEmailConfigById(id: number): EmailConfig | undefined {
  return decryptEmailConfig(db.prepare('SELECT * FROM email_configs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as EmailConfig | undefined);
}

/**
 * @summary Retrieve a DefaultEmailConfig record by identifier.

 * @returns The requested DefaultEmailConfig record, or undefined if not found.
 */
export function getDefaultEmailConfig(): EmailConfig | undefined {
  return decryptEmailConfig(
    db.prepare('SELECT * FROM email_configs WHERE enabled = 1 AND is_default = 1 ORDER BY id DESC LIMIT 1').get() as EmailConfig | undefined
  );
}

/**
 * @summary Create a new EmailConfig record.

 * @param fields - Partial fields to update.
 * @returns The created EmailConfig record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createEmailConfig(fields: {
  name: string;
  provider: string;
  apiKey: string;
  endpoint?: string;
  fromName: string;
  fromEmail: string;
  isDefault?: boolean;
  enabled?: boolean;
}): EmailConfig {
  if (fields.isDefault) {
    db.prepare('UPDATE email_configs SET is_default = 0').run();
  }
  const result = db.prepare(`
    INSERT INTO email_configs (name, provider, api_key_encrypted, endpoint, from_name, from_email, is_default, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.provider,
    encryptSecret(fields.apiKey),
    fields.endpoint ?? null,
    fields.fromName,
    fields.fromEmail,
    fields.isDefault ? 1 : 0,
    fields.enabled !== false ? 1 : 0
  );
  return getEmailConfigById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing EmailConfig record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateEmailConfig(
  id: number,
  fields: {
    name?: string;
    provider?: string;
    apiKey?: string;
    endpoint?: string;
    fromName?: string;
    fromEmail?: string;
    isDefault?: boolean;
    enabled?: boolean;
    testSentAt?: string | null;
  }
): void {
  const existing = getEmailConfigById(id);
  if (!existing) return;
  if (fields.isDefault) {
    db.prepare('UPDATE email_configs SET is_default = 0').run();
  }
  db.prepare(`
    UPDATE email_configs SET
      name = COALESCE(?, name),
      provider = COALESCE(?, provider),
      api_key_encrypted = COALESCE(?, api_key_encrypted),
      endpoint = COALESCE(?, endpoint),
      from_name = COALESCE(?, from_name),
      from_email = COALESCE(?, from_email),
      is_default = COALESCE(?, is_default),
      enabled = COALESCE(?, enabled),
      test_sent_at = COALESCE(?, test_sent_at),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.provider ?? null,
    fields.apiKey !== undefined ? encryptSecret(fields.apiKey) : null,
    fields.endpoint ?? null,
    fields.fromName ?? null,
    fields.fromEmail ?? null,
    fields.isDefault !== undefined ? (fields.isDefault ? 1 : 0) : null,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : null,
    fields.testSentAt !== undefined ? fields.testSentAt : null,
    id
  );
}

/**
 * @summary Delete a EmailConfig record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteEmailConfig(id: number): void {
  db.prepare('DELETE FROM email_configs WHERE id = ?').run(id);
}

// === Email campaigns ===

/**
 * @summary Retrieve a EmailCampaignById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested EmailCampaignById record, or undefined if not found.
 */
export function getEmailCampaignById(id: number): EmailCampaign | undefined {
  return db.prepare('SELECT * FROM email_campaigns WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as EmailCampaign | undefined;
}

/**
 * @summary Retrieve a EmailCampaignsByDraft record by identifier.

 * @param draftId - Entity identifier.
 * @returns Array of EmailCampaignsByDraft records.
 */
export function getEmailCampaignsByDraft(draftId: number): EmailCampaign[] {
  return db.prepare('SELECT * FROM email_campaigns WHERE draft_id = ? ORDER BY created_at DESC').all(draftId) as EmailCampaign[];
}

/**
 * @summary Create a new EmailCampaign record.

 * @param fields - Partial fields to update.
 * @returns The created EmailCampaign record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createEmailCampaign(fields: {
  draftId: number;
  subject: string;
  subjectVariants?: string[];
  audience: EmailAudienceSegment[];
  providerId: number;
  status?: 'draft' | 'scheduled' | 'sending' | 'sent' | 'error';
  scheduledAt?: string | null;
  headerImage?: string | null;
}): EmailCampaign {
  const result = db.prepare(`
    INSERT INTO email_campaigns (draft_id, subject, subject_variants, audience_json, provider_id, status, scheduled_at, header_image)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.draftId,
    fields.subject,
    JSON.stringify(fields.subjectVariants ?? []),
    JSON.stringify(fields.audience),
    fields.providerId,
    fields.status ?? 'draft',
    fields.scheduledAt ?? null,
    fields.headerImage ?? null
  );
  return getEmailCampaignById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing EmailCampaignStatus record.

 * @param id - Entity identifier.
 * @param status - Parameter.
 * @param extra - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateEmailCampaignStatus(
  id: number,
  status: EmailCampaign['status'],
  extra?: { sentAt?: string | null; metrics?: Record<string, unknown> }
): void {
  db.prepare(`
    UPDATE email_campaigns SET
      status = ?,
      sent_at = COALESCE(?, sent_at),
      metrics = COALESCE(?, metrics),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    status,
    extra?.sentAt !== undefined ? extra.sentAt : null,
    extra?.metrics !== undefined ? JSON.stringify(extra.metrics) : null,
    id
  );
}

/**
 * @summary Update an existing EmailCampaignMetrics record.

 * @param id - Entity identifier.
 * @param metrics - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateEmailCampaignMetrics(id: number, metrics: Record<string, unknown>): void {
  db.prepare('UPDATE email_campaigns SET metrics = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(JSON.stringify(metrics), id);
}

/**
 * @summary Delete a EmailCampaign record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteEmailCampaign(id: number): void {
  db.prepare('DELETE FROM email_campaigns WHERE id = ?').run(id);
}

// === WordPress sites ===

/**
 * @summary Shape of a WordPressSite record or payload.
 */
export interface WordPressSite {
  id: number;
  name: string;
  url: string;
  username: string;
  app_password_encrypted: string;
  default_category: number | null;
  default_tags: string;
  enabled: number;
  last_tested_at: string | null;
  created_at: string;
  updated_at: string;
}

// === CRM connector records ===

/**
 * @summary Common status values for CRM/connector integrations.
 */
export type CrmConnectionStatus = 'pending' | 'connected' | 'error' | 'disabled';

/**
 * @summary Shape of a HubSpot connection record.
 */
export interface HubspotConnection {
  id: number;
  name: string;
  client_id: string;
  client_secret_encrypted: string;
  access_token_encrypted: string | null;
  refresh_token_encrypted: string | null;
  portal_id: string | null;
  scopes: string;
  redirect_uri: string | null;
  webhook_secret_encrypted: string | null;
  enabled: number;
  status: CrmConnectionStatus;
  last_tested_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a Salesforce connection record.
 */
export interface SalesforceConnection {
  id: number;
  name: string;
  client_id: string;
  client_secret_encrypted: string;
  access_token_encrypted: string | null;
  refresh_token_encrypted: string | null;
  instance_url: string | null;
  username: string | null;
  login_url: string;
  scopes: string;
  redirect_uri: string | null;
  webhook_secret_encrypted: string | null;
  enabled: number;
  status: CrmConnectionStatus;
  last_tested_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a Slack (workspace/bot) connection record.
 */
export interface SlackConnection {
  id: number;
  name: string;
  app_id: string | null;
  client_id: string;
  client_secret_encrypted: string;
  bot_token_encrypted: string | null;
  user_token_encrypted: string | null;
  signing_secret_encrypted: string | null;
  webhook_url_encrypted: string | null;
  team_id: string | null;
  team_name: string | null;
  channel_id: string | null;
  scopes: string;
  redirect_uri: string | null;
  enabled: number;
  status: CrmConnectionStatus;
  last_tested_at: string | null;
  created_at: string;
  updated_at: string;
}

function decryptWordPressSite<T extends WordPressSite | undefined>(row: T): T {
  if (!row) return row;
  return { ...row, app_password_encrypted: decryptSecret(row.app_password_encrypted) as string } as T;
}

/**
 * @summary List all WordPressSites records.

 * @returns Array of AllWordPressSites records.
 */
export function getAllWordPressSites(): WordPressSite[] {
  return (db.prepare('SELECT * FROM wordpress_sites ORDER BY updated_at DESC').all() as WordPressSite[]).map(decryptWordPressSite);
}

/**
 * @summary Retrieve a WordPressSiteById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested WordPressSiteById record, or undefined if not found.
 */
export function getWordPressSiteById(id: number): WordPressSite | undefined {
  return decryptWordPressSite(db.prepare('SELECT * FROM wordpress_sites WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as WordPressSite | undefined);
}

/**
 * @summary Create a new WordPressSite record.

 * @param fields - Partial fields to update.
 * @returns The created WordPressSite record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createWordPressSite(fields: {
  name: string;
  url: string;
  username: string;
  appPassword: string;
  defaultCategory?: number | null;
  defaultTags?: string[];
  enabled?: boolean;
}): WordPressSite {
  const normalizedUrl = fields.url.replace(/\/$/, '');
  const result = db.prepare(`
    INSERT INTO wordpress_sites (name, url, username, app_password_encrypted, default_category, default_tags, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    normalizedUrl,
    fields.username,
    encryptSecret(fields.appPassword),
    fields.defaultCategory ?? null,
    JSON.stringify(fields.defaultTags ?? []),
    fields.enabled !== false ? 1 : 0
  );
  return getWordPressSiteById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing WordPressSite record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateWordPressSite(
  id: number,
  fields: {
    name?: string;
    url?: string;
    username?: string;
    appPassword?: string;
    defaultCategory?: number | null;
    defaultTags?: string[];
    enabled?: boolean;
    lastTestedAt?: string | null;
  }
): void {
  const existing = getWordPressSiteById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE wordpress_sites SET
      name = COALESCE(?, name),
      url = COALESCE(?, url),
      username = COALESCE(?, username),
      app_password_encrypted = COALESCE(?, app_password_encrypted),
      default_category = COALESCE(?, default_category),
      default_tags = COALESCE(?, default_tags),
      enabled = COALESCE(?, enabled),
      last_tested_at = COALESCE(?, last_tested_at),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.url !== undefined ? fields.url.replace(/\/$/, '') : null,
    fields.username ?? null,
    fields.appPassword !== undefined ? encryptSecret(fields.appPassword) : null,
    fields.defaultCategory ?? null,
    fields.defaultTags !== undefined ? JSON.stringify(fields.defaultTags) : null,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : null,
    fields.lastTestedAt !== undefined ? fields.lastTestedAt : null,
    id
  );
}

/**
 * @summary Delete a WordPressSite record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteWordPressSite(id: number): void {
  db.prepare('DELETE FROM wordpress_sites WHERE id = ?').run(id);
}

// === HubSpot connections ===

function decryptHubspotConnection<T extends HubspotConnection | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    client_secret_encrypted: decryptSecret(row.client_secret_encrypted) as string,
    access_token_encrypted: row.access_token_encrypted ? decryptSecret(row.access_token_encrypted) : null,
    refresh_token_encrypted: row.refresh_token_encrypted ? decryptSecret(row.refresh_token_encrypted) : null,
    webhook_secret_encrypted: row.webhook_secret_encrypted ? decryptSecret(row.webhook_secret_encrypted) : null,
  } as T;
}

/**
 * @summary List all HubspotConnection records.
 * @returns Array of HubspotConnection records.
 */
export function getAllHubspotConnections(): HubspotConnection[] {
  return (db.prepare('SELECT * FROM hubspot_connections ORDER BY updated_at DESC').all() as HubspotConnection[]).map(decryptHubspotConnection);
}

/**
 * @summary Retrieve a HubspotConnection record by identifier.
 * @param id - Entity identifier.
 * @returns The requested record, or undefined if not found.
 */
export function getHubspotConnectionById(id: number): HubspotConnection | undefined {
  return decryptHubspotConnection(db.prepare('SELECT * FROM hubspot_connections WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as HubspotConnection | undefined);
}

/**
 * @summary Create a new HubspotConnection record.
 * @param fields - Connection fields.
 * @returns The created record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createHubspotConnection(fields: {
  name: string;
  clientId: string;
  clientSecret: string;
  accessToken?: string | null;
  refreshToken?: string | null;
  portalId?: string | null;
  scopes?: string;
  redirectUri?: string | null;
  webhookSecret?: string | null;
  enabled?: boolean;
  status?: CrmConnectionStatus;
}): HubspotConnection {
  const result = db.prepare(`
    INSERT INTO hubspot_connections
      (name, client_id, client_secret_encrypted, access_token_encrypted, refresh_token_encrypted, portal_id, scopes, redirect_uri, webhook_secret_encrypted, enabled, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.clientId,
    encryptSecret(fields.clientSecret),
    fields.accessToken !== undefined && fields.accessToken !== null ? encryptSecret(fields.accessToken) : null,
    fields.refreshToken !== undefined && fields.refreshToken !== null ? encryptSecret(fields.refreshToken) : null,
    fields.portalId ?? null,
    fields.scopes ?? 'oauth crm.objects.contacts.read crm.objects.contacts.write',
    fields.redirectUri ?? null,
    fields.webhookSecret !== undefined && fields.webhookSecret !== null ? encryptSecret(fields.webhookSecret) : null,
    fields.enabled !== false ? 1 : 0,
    fields.status ?? 'pending'
  );
  return getHubspotConnectionById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing HubspotConnection record.
 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateHubspotConnection(
  id: number,
  fields: {
    name?: string;
    clientId?: string;
    clientSecret?: string;
    accessToken?: string | null;
    refreshToken?: string | null;
    portalId?: string | null;
    scopes?: string;
    redirectUri?: string | null;
    webhookSecret?: string | null;
    enabled?: boolean;
    status?: CrmConnectionStatus;
    lastTestedAt?: string | null;
  }
): void {
  const existing = getHubspotConnectionById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE hubspot_connections SET
      name = COALESCE(?, name),
      client_id = COALESCE(?, client_id),
      client_secret_encrypted = COALESCE(?, client_secret_encrypted),
      access_token_encrypted = COALESCE(?, access_token_encrypted),
      refresh_token_encrypted = COALESCE(?, refresh_token_encrypted),
      portal_id = COALESCE(?, portal_id),
      scopes = COALESCE(?, scopes),
      redirect_uri = COALESCE(?, redirect_uri),
      webhook_secret_encrypted = COALESCE(?, webhook_secret_encrypted),
      enabled = COALESCE(?, enabled),
      status = COALESCE(?, status),
      last_tested_at = COALESCE(?, last_tested_at),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.clientId ?? null,
    fields.clientSecret !== undefined ? encryptSecret(fields.clientSecret) : null,
    fields.accessToken !== undefined ? (fields.accessToken !== null ? encryptSecret(fields.accessToken) : null) : null,
    fields.refreshToken !== undefined ? (fields.refreshToken !== null ? encryptSecret(fields.refreshToken) : null) : null,
    fields.portalId !== undefined ? fields.portalId : null,
    fields.scopes ?? null,
    fields.redirectUri !== undefined ? fields.redirectUri : null,
    fields.webhookSecret !== undefined ? (fields.webhookSecret !== null ? encryptSecret(fields.webhookSecret) : null) : null,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : null,
    fields.status ?? null,
    fields.lastTestedAt !== undefined ? fields.lastTestedAt : null,
    id
  );
}

/**
 * @summary Delete a HubspotConnection record.
 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteHubspotConnection(id: number): void {
  db.prepare('DELETE FROM hubspot_connections WHERE id = ?').run(id);
}

// === Salesforce connections ===

function decryptSalesforceConnection<T extends SalesforceConnection | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    client_secret_encrypted: decryptSecret(row.client_secret_encrypted) as string,
    access_token_encrypted: row.access_token_encrypted ? decryptSecret(row.access_token_encrypted) : null,
    refresh_token_encrypted: row.refresh_token_encrypted ? decryptSecret(row.refresh_token_encrypted) : null,
    webhook_secret_encrypted: row.webhook_secret_encrypted ? decryptSecret(row.webhook_secret_encrypted) : null,
  } as T;
}

/**
 * @summary List all SalesforceConnection records.
 * @returns Array of SalesforceConnection records.
 */
export function getAllSalesforceConnections(): SalesforceConnection[] {
  return (db.prepare('SELECT * FROM salesforce_connections ORDER BY updated_at DESC').all() as SalesforceConnection[]).map(decryptSalesforceConnection);
}

/**
 * @summary Retrieve a SalesforceConnection record by identifier.
 * @param id - Entity identifier.
 * @returns The requested record, or undefined if not found.
 */
export function getSalesforceConnectionById(id: number): SalesforceConnection | undefined {
  return decryptSalesforceConnection(db.prepare('SELECT * FROM salesforce_connections WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as SalesforceConnection | undefined);
}

/**
 * @summary Create a new SalesforceConnection record.
 * @param fields - Connection fields.
 * @returns The created record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSalesforceConnection(fields: {
  name: string;
  clientId: string;
  clientSecret: string;
  accessToken?: string | null;
  refreshToken?: string | null;
  instanceUrl?: string | null;
  username?: string | null;
  loginUrl?: string;
  scopes?: string;
  redirectUri?: string | null;
  webhookSecret?: string | null;
  enabled?: boolean;
  status?: CrmConnectionStatus;
}): SalesforceConnection {
  const result = db.prepare(`
    INSERT INTO salesforce_connections
      (name, client_id, client_secret_encrypted, access_token_encrypted, refresh_token_encrypted, instance_url, username, login_url, scopes, redirect_uri, webhook_secret_encrypted, enabled, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.clientId,
    encryptSecret(fields.clientSecret),
    fields.accessToken !== undefined && fields.accessToken !== null ? encryptSecret(fields.accessToken) : null,
    fields.refreshToken !== undefined && fields.refreshToken !== null ? encryptSecret(fields.refreshToken) : null,
    fields.instanceUrl ?? null,
    fields.username ?? null,
    fields.loginUrl ?? 'https://login.salesforce.com',
    fields.scopes ?? 'api refresh_token',
    fields.redirectUri ?? null,
    fields.webhookSecret !== undefined && fields.webhookSecret !== null ? encryptSecret(fields.webhookSecret) : null,
    fields.enabled !== false ? 1 : 0,
    fields.status ?? 'pending'
  );
  return getSalesforceConnectionById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing SalesforceConnection record.
 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateSalesforceConnection(
  id: number,
  fields: {
    name?: string;
    clientId?: string;
    clientSecret?: string;
    accessToken?: string | null;
    refreshToken?: string | null;
    instanceUrl?: string | null;
    username?: string | null;
    loginUrl?: string;
    scopes?: string;
    redirectUri?: string | null;
    webhookSecret?: string | null;
    enabled?: boolean;
    status?: CrmConnectionStatus;
    lastTestedAt?: string | null;
  }
): void {
  const existing = getSalesforceConnectionById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE salesforce_connections SET
      name = COALESCE(?, name),
      client_id = COALESCE(?, client_id),
      client_secret_encrypted = COALESCE(?, client_secret_encrypted),
      access_token_encrypted = COALESCE(?, access_token_encrypted),
      refresh_token_encrypted = COALESCE(?, refresh_token_encrypted),
      instance_url = COALESCE(?, instance_url),
      username = COALESCE(?, username),
      login_url = COALESCE(?, login_url),
      scopes = COALESCE(?, scopes),
      redirect_uri = COALESCE(?, redirect_uri),
      webhook_secret_encrypted = COALESCE(?, webhook_secret_encrypted),
      enabled = COALESCE(?, enabled),
      status = COALESCE(?, status),
      last_tested_at = COALESCE(?, last_tested_at),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.clientId ?? null,
    fields.clientSecret !== undefined ? encryptSecret(fields.clientSecret) : null,
    fields.accessToken !== undefined ? (fields.accessToken !== null ? encryptSecret(fields.accessToken) : null) : null,
    fields.refreshToken !== undefined ? (fields.refreshToken !== null ? encryptSecret(fields.refreshToken) : null) : null,
    fields.instanceUrl !== undefined ? fields.instanceUrl : null,
    fields.username !== undefined ? fields.username : null,
    fields.loginUrl ?? null,
    fields.scopes ?? null,
    fields.redirectUri !== undefined ? fields.redirectUri : null,
    fields.webhookSecret !== undefined ? (fields.webhookSecret !== null ? encryptSecret(fields.webhookSecret) : null) : null,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : null,
    fields.status ?? null,
    fields.lastTestedAt !== undefined ? fields.lastTestedAt : null,
    id
  );
}

/**
 * @summary Delete a SalesforceConnection record.
 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteSalesforceConnection(id: number): void {
  db.prepare('DELETE FROM salesforce_connections WHERE id = ?').run(id);
}

// === Slack connections ===

function decryptSlackConnection<T extends SlackConnection | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    client_secret_encrypted: decryptSecret(row.client_secret_encrypted) as string,
    bot_token_encrypted: row.bot_token_encrypted ? decryptSecret(row.bot_token_encrypted) : null,
    user_token_encrypted: row.user_token_encrypted ? decryptSecret(row.user_token_encrypted) : null,
    signing_secret_encrypted: row.signing_secret_encrypted ? decryptSecret(row.signing_secret_encrypted) : null,
    webhook_url_encrypted: row.webhook_url_encrypted ? decryptSecret(row.webhook_url_encrypted) : null,
  } as T;
}

/**
 * @summary List all SlackConnection records.
 * @returns Array of SlackConnection records.
 */
export function getAllSlackConnections(): SlackConnection[] {
  return (db.prepare('SELECT * FROM slack_connections ORDER BY updated_at DESC').all() as SlackConnection[]).map(decryptSlackConnection);
}

/**
 * @summary Retrieve a SlackConnection record by identifier.
 * @param id - Entity identifier.
 * @returns The requested record, or undefined if not found.
 */
export function getSlackConnectionById(id: number): SlackConnection | undefined {
  return decryptSlackConnection(db.prepare('SELECT * FROM slack_connections WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as SlackConnection | undefined);
}

/**
 * @summary Create a new SlackConnection record.
 * @param fields - Connection fields.
 * @returns The created record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSlackConnection(fields: {
  name: string;
  clientId: string;
  clientSecret: string;
  appId?: string | null;
  botToken?: string | null;
  userToken?: string | null;
  signingSecret?: string | null;
  webhookUrl?: string | null;
  teamId?: string | null;
  teamName?: string | null;
  channelId?: string | null;
  scopes?: string;
  redirectUri?: string | null;
  enabled?: boolean;
  status?: CrmConnectionStatus;
}): SlackConnection {
  const result = db.prepare(`
    INSERT INTO slack_connections
      (name, app_id, client_id, client_secret_encrypted, bot_token_encrypted, user_token_encrypted, signing_secret_encrypted, webhook_url_encrypted, team_id, team_name, channel_id, scopes, redirect_uri, enabled, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.appId ?? null,
    fields.clientId,
    encryptSecret(fields.clientSecret),
    fields.botToken !== undefined && fields.botToken !== null ? encryptSecret(fields.botToken) : null,
    fields.userToken !== undefined && fields.userToken !== null ? encryptSecret(fields.userToken) : null,
    fields.signingSecret !== undefined && fields.signingSecret !== null ? encryptSecret(fields.signingSecret) : null,
    fields.webhookUrl !== undefined && fields.webhookUrl !== null ? encryptSecret(fields.webhookUrl) : null,
    fields.teamId ?? null,
    fields.teamName ?? null,
    fields.channelId ?? null,
    fields.scopes ?? 'chat:write,channels:read,team:read',
    fields.redirectUri ?? null,
    fields.enabled !== false ? 1 : 0,
    fields.status ?? 'pending'
  );
  return getSlackConnectionById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing SlackConnection record.
 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateSlackConnection(
  id: number,
  fields: {
    name?: string;
    appId?: string | null;
    clientId?: string;
    clientSecret?: string;
    botToken?: string | null;
    userToken?: string | null;
    signingSecret?: string | null;
    webhookUrl?: string | null;
    teamId?: string | null;
    teamName?: string | null;
    channelId?: string | null;
    scopes?: string;
    redirectUri?: string | null;
    enabled?: boolean;
    status?: CrmConnectionStatus;
    lastTestedAt?: string | null;
  }
): void {
  const existing = getSlackConnectionById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE slack_connections SET
      name = COALESCE(?, name),
      app_id = COALESCE(?, app_id),
      client_id = COALESCE(?, client_id),
      client_secret_encrypted = COALESCE(?, client_secret_encrypted),
      bot_token_encrypted = COALESCE(?, bot_token_encrypted),
      user_token_encrypted = COALESCE(?, user_token_encrypted),
      signing_secret_encrypted = COALESCE(?, signing_secret_encrypted),
      webhook_url_encrypted = COALESCE(?, webhook_url_encrypted),
      team_id = COALESCE(?, team_id),
      team_name = COALESCE(?, team_name),
      channel_id = COALESCE(?, channel_id),
      scopes = COALESCE(?, scopes),
      redirect_uri = COALESCE(?, redirect_uri),
      enabled = COALESCE(?, enabled),
      status = COALESCE(?, status),
      last_tested_at = COALESCE(?, last_tested_at),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.appId !== undefined ? fields.appId : null,
    fields.clientId ?? null,
    fields.clientSecret !== undefined ? encryptSecret(fields.clientSecret) : null,
    fields.botToken !== undefined ? (fields.botToken !== null ? encryptSecret(fields.botToken) : null) : null,
    fields.userToken !== undefined ? (fields.userToken !== null ? encryptSecret(fields.userToken) : null) : null,
    fields.signingSecret !== undefined ? (fields.signingSecret !== null ? encryptSecret(fields.signingSecret) : null) : null,
    fields.webhookUrl !== undefined ? (fields.webhookUrl !== null ? encryptSecret(fields.webhookUrl) : null) : null,
    fields.teamId !== undefined ? fields.teamId : null,
    fields.teamName !== undefined ? fields.teamName : null,
    fields.channelId !== undefined ? fields.channelId : null,
    fields.scopes ?? null,
    fields.redirectUri !== undefined ? fields.redirectUri : null,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : null,
    fields.status ?? null,
    fields.lastTestedAt !== undefined ? fields.lastTestedAt : null,
    id
  );
}

/**
 * @summary Delete a SlackConnection record.
 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteSlackConnection(id: number): void {
  db.prepare('DELETE FROM slack_connections WHERE id = ?').run(id);
}

// === Image generation configs ===

/**
 * @summary Retrieve a ImageConfig record by identifier.

 * @param provider - Entity identifier.
 * @returns The requested ImageConfig record, or undefined if not found.
 */
export function getImageConfig(provider: string): ImageConfig | undefined {
  return decryptImageConfig(db.prepare("SELECT * FROM image_configs WHERE provider = ? AND is_active = 1 ORDER BY sort_order ASC, is_default DESC, id DESC LIMIT 1").get(provider) as ImageConfig | undefined);
}

/**
 * @summary List all ImageConfigs records.

 * @returns Array of AllImageConfigs records.
 */
export function getAllImageConfigs(): ImageConfig[] {
  return (db.prepare('SELECT * FROM image_configs ORDER BY sort_order ASC, updated_at DESC').all() as ImageConfig[]).map(decryptImageConfig);
}

/**
 * @summary Retrieve a ActiveImageConfigs record by identifier.

 * @returns Array of ActiveImageConfigs records.
 */
export function getActiveImageConfigs(): ImageConfig[] {
  return (db.prepare('SELECT * FROM image_configs WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all() as ImageConfig[]).map(decryptImageConfig);
}

/**
 * @summary Retrieve a ImageConfigById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ImageConfigById record, or undefined if not found.
 */
export function getImageConfigById(id: number): ImageConfig | undefined {
  return decryptImageConfig(db.prepare('SELECT * FROM image_configs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ImageConfig | undefined);
}

/**
 * @summary Retrieve a DefaultImageConfig record by identifier.

 * @returns The requested DefaultImageConfig record, or undefined if not found.
 */
export function getDefaultImageConfig(): ImageConfig | undefined {
  return decryptImageConfig(db.prepare('SELECT * FROM image_configs WHERE is_active = 1 AND is_default = 1 ORDER BY sort_order ASC, id DESC LIMIT 1').get() as ImageConfig | undefined);
}

function getNextImageSortOrder(): number {
  const row = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 as next FROM image_configs').get() as any;
  return row.next || 1;
}

/**
 * @summary Create a new ImageConfig record.

 * @param provider - Entity identifier.
 * @param name - Parameter.
 * @param model - Parameter.
 * @param endpoint - Parameter.
 * @param apiKey - Parameter.
 * @param size - Parameter.
 * @param steps - Parameter.
 * @param isDefault = false - Parameter.
 * @param isActive = true - Parameter.
 * @returns The created ImageConfig record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createImageConfig(
  provider: string,
  name: string,
  model: string,
  endpoint?: string,
  apiKey?: string,
  size?: string,
  steps?: number,
  isDefault = false,
  isActive = true
): ImageConfig {
  if (isDefault) {
    db.prepare('UPDATE image_configs SET is_default = 0').run();
  }
  const sortOrder = getNextImageSortOrder();
  const result = db.prepare(`
    INSERT INTO image_configs (provider, name, endpoint, api_key, model, size, steps, sort_order, is_default, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(provider, name, endpoint || null, encryptSecret(apiKey), model, size || null, steps ?? null, sortOrder, isDefault ? 1 : 0, isActive ? 1 : 0);
  return getImageConfigById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing ImageConfig record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateImageConfig(
  id: number,
  fields: {
    provider?: string;
    name?: string;
    model?: string;
    endpoint?: string;
    apiKey?: string;
    size?: string;
    steps?: number;
    sortOrder?: number;
    isDefault?: boolean;
    isActive?: boolean;
  }
) {
  const existing = getImageConfigById(id);
  if (!existing) return;
  if (fields.isDefault) {
    db.prepare('UPDATE image_configs SET is_default = 0').run();
  }
  db.prepare(`
    UPDATE image_configs SET
      provider = COALESCE(?, provider),
      name = COALESCE(?, name),
      endpoint = COALESCE(?, endpoint),
      api_key = COALESCE(?, api_key),
      model = COALESCE(?, model),
      size = COALESCE(?, size),
      steps = COALESCE(?, steps),
      sort_order = COALESCE(?, sort_order),
      is_default = COALESCE(?, is_default),
      is_active = COALESCE(?, is_active),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.provider ?? null,
    fields.name ?? null,
    fields.endpoint ?? null,
    fields.apiKey !== undefined ? encryptSecret(fields.apiKey) : null,
    fields.model ?? null,
    fields.size ?? null,
    fields.steps ?? null,
    fields.sortOrder ?? null,
    fields.isDefault !== undefined ? (fields.isDefault ? 1 : 0) : null,
    fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : null,
    id
  );
}

/**
 * @summary Update an existing ImageConfigSortOrder record.

 * @param id - Entity identifier.
 * @param sortOrder - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateImageConfigSortOrder(id: number, sortOrder: number) {
  db.prepare('UPDATE image_configs SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(sortOrder, id);
}

/**
 * @summary Delete a ImageConfig record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteImageConfig(id: number) {
  db.prepare('DELETE FROM image_configs WHERE id = ?').run(id);
}

// === Image compositions ===

/**
 * @summary List ImageCompositions records.

 * @returns ImageComposition[].
 */
export function listImageCompositions(): ImageComposition[] {
  return db.prepare('SELECT * FROM image_compositions ORDER BY updated_at DESC, id DESC').all() as ImageComposition[];
}

/**
 * @summary Retrieve a ImageComposition record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ImageComposition record, or undefined if not found.
 */
export function getImageComposition(id: number): ImageComposition | undefined {
  return db.prepare('SELECT * FROM image_compositions WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ImageComposition | undefined;
}

/**
 * @summary Create a new ImageComposition record.

 * @param fields - Partial fields to update.
 * @returns The created ImageComposition record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createImageComposition(fields: {
  name: string;
  base_image_path: string;
  width: number;
  height: number;
  layers?: unknown[];
  output_path?: string | null;
}): ImageComposition {
  const result = db.prepare(`
    INSERT INTO image_compositions (name, base_image_path, width, height, layers, output_path)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.base_image_path,
    fields.width,
    fields.height,
    JSON.stringify(fields.layers || []),
    fields.output_path ?? null
  );
  return getImageComposition(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing ImageComposition record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateImageComposition(
  id: number,
  fields: Partial<Pick<ImageComposition, 'name' | 'base_image_path' | 'width' | 'height' | 'output_path'>> & { layers?: unknown[] }
) {
  db.prepare(`
    UPDATE image_compositions SET
      name = COALESCE(?, name),
      base_image_path = COALESCE(?, base_image_path),
      width = COALESCE(?, width),
      height = COALESCE(?, height),
      layers = COALESCE(?, layers),
      output_path = COALESCE(?, output_path),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.base_image_path ?? null,
    fields.width ?? null,
    fields.height ?? null,
    fields.layers !== undefined ? JSON.stringify(fields.layers) : null,
    fields.output_path !== undefined ? fields.output_path : null,
    id
  );
}

/**
 * @summary Delete a ImageComposition record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteImageComposition(id: number) {
  db.prepare('DELETE FROM image_compositions WHERE id = ?').run(id);
}

// === Image variants ===

/**
 * @summary Create a new ImageVariant record.

 * @param masterPath - Parameter.
 * @param network - Parameter.
 * @param variantPath - Parameter.
 * @returns The created ImageVariant record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createImageVariant(masterPath: string, network: string, variantPath: string): ImageVariant {
  const result = db.prepare(`
    INSERT INTO image_variants (master_path, network, variant_path)
    VALUES (?, ?, ?)
  `).run(masterPath, network, variantPath);
  return db.prepare('SELECT * FROM image_variants WHERE id = ?').get(Number(result.lastInsertRowid)) as ImageVariant;
}

/**
 * @summary Retrieve a ImageVariantsByMaster record by identifier.

 * @param masterPath - Parameter.
 * @returns Array of ImageVariantsByMaster records.
 */
export function getImageVariantsByMaster(masterPath: string): ImageVariant[] {
  return db.prepare('SELECT * FROM image_variants WHERE master_path = ? ORDER BY network ASC, created_at DESC').all(masterPath) as ImageVariant[];
}

/**
 * @summary Retrieve a ImageVariantForNetwork record by identifier.

 * @param masterPath - Parameter.
 * @param network - Parameter.
 * @returns The requested ImageVariantForNetwork record, or undefined if not found.
 */
export function getImageVariantForNetwork(masterPath: string, network: string): ImageVariant | undefined {
  return db.prepare('SELECT * FROM image_variants WHERE master_path = ? AND network = ? ORDER BY created_at DESC LIMIT 1').get(masterPath, network) as ImageVariant | undefined;
}

/**
 * @summary Delete a ImageVariants record.

 * @param masterPath - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteImageVariants(masterPath: string) {
  db.prepare('DELETE FROM image_variants WHERE master_path = ?').run(masterPath);
}

// === Video generation configs ===

/**
 * @summary Retrieve a VideoConfig record by identifier.

 * @param provider - Entity identifier.
 * @returns The requested VideoConfig record, or undefined if not found.
 */
export function getVideoConfig(provider: string): VideoConfig | undefined {
  return decryptVideoConfig(db.prepare("SELECT * FROM video_configs WHERE provider = ? AND is_active = 1 ORDER BY sort_order ASC, is_default DESC, id DESC LIMIT 1").get(provider) as VideoConfig | undefined);
}

/**
 * @summary List all VideoConfigs records.

 * @returns Array of AllVideoConfigs records.
 */
export function getAllVideoConfigs(): VideoConfig[] {
  return (db.prepare('SELECT * FROM video_configs ORDER BY sort_order ASC, updated_at DESC').all() as VideoConfig[]).map(decryptVideoConfig);
}

/**
 * @summary Retrieve a ActiveVideoConfigs record by identifier.

 * @returns Array of ActiveVideoConfigs records.
 */
export function getActiveVideoConfigs(): VideoConfig[] {
  return (db.prepare('SELECT * FROM video_configs WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all() as VideoConfig[]).map(decryptVideoConfig);
}

/**
 * @summary Retrieve a VideoConfigById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested VideoConfigById record, or undefined if not found.
 */
export function getVideoConfigById(id: number): VideoConfig | undefined {
  return decryptVideoConfig(db.prepare('SELECT * FROM video_configs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as VideoConfig | undefined);
}

/**
 * @summary Retrieve a DefaultVideoConfig record by identifier.

 * @returns The requested DefaultVideoConfig record, or undefined if not found.
 */
export function getDefaultVideoConfig(): VideoConfig | undefined {
  return decryptVideoConfig(db.prepare('SELECT * FROM video_configs WHERE is_active = 1 AND is_default = 1 ORDER BY sort_order ASC, id DESC LIMIT 1').get() as VideoConfig | undefined);
}

function getNextVideoSortOrder(): number {
  const row = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 as next FROM video_configs').get() as any;
  return row.next || 1;
}

/**
 * @summary Create a new VideoConfig record.

 * @param provider - Entity identifier.
 * @param name - Parameter.
 * @param model - Parameter.
 * @param endpoint - Parameter.
 * @param apiKey - Parameter.
 * @param isDefault = false - Parameter.
 * @param isActive = true - Parameter.
 * @returns The created VideoConfig record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createVideoConfig(
  provider: string,
  name: string,
  model: string,
  endpoint?: string,
  apiKey?: string,
  isDefault = false,
  isActive = true
): VideoConfig {
  if (isDefault) {
    db.prepare('UPDATE video_configs SET is_default = 0').run();
  }
  const sortOrder = getNextVideoSortOrder();
  const result = db.prepare(`
    INSERT INTO video_configs (provider, name, endpoint, api_key, model, sort_order, is_default, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(provider, name, endpoint || null, encryptSecret(apiKey), model, sortOrder, isDefault ? 1 : 0, isActive ? 1 : 0);
  return getVideoConfigById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing VideoConfig record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateVideoConfig(
  id: number,
  fields: {
    provider?: string;
    name?: string;
    model?: string;
    endpoint?: string;
    apiKey?: string;
    sortOrder?: number;
    isDefault?: boolean;
    isActive?: boolean;
  }
) {
  const existing = getVideoConfigById(id);
  if (!existing) return;
  if (fields.isDefault) {
    db.prepare('UPDATE video_configs SET is_default = 0').run();
  }
  db.prepare(`
    UPDATE video_configs SET
      provider = COALESCE(?, provider),
      name = COALESCE(?, name),
      endpoint = COALESCE(?, endpoint),
      api_key = COALESCE(?, api_key),
      model = COALESCE(?, model),
      sort_order = COALESCE(?, sort_order),
      is_default = COALESCE(?, is_default),
      is_active = COALESCE(?, is_active),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.provider ?? null,
    fields.name ?? null,
    fields.endpoint ?? null,
    fields.apiKey !== undefined ? encryptSecret(fields.apiKey) : null,
    fields.model ?? null,
    fields.sortOrder ?? null,
    fields.isDefault !== undefined ? (fields.isDefault ? 1 : 0) : null,
    fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : null,
    id
  );
}

/**
 * @summary Update an existing VideoConfigSortOrder record.

 * @param id - Entity identifier.
 * @param sortOrder - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateVideoConfigSortOrder(id: number, sortOrder: number) {
  db.prepare('UPDATE video_configs SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(sortOrder, id);
}

/**
 * @summary Delete a VideoConfig record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteVideoConfig(id: number) {
  db.prepare('DELETE FROM video_configs WHERE id = ?').run(id);
}

// === Video jobs ===

/**
 * @summary Create a new VideoJob record.

 * @param userId - Entity identifier.
 * @param params - Parameter.
 * @param duration - Parameter.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created VideoJob record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createVideoJob(
  userId: number,
  params: Record<string, any>,
  duration?: number,
  skipLimitCheck?: boolean
): VideoJob {
  if (shouldEnforceLimit(skipLimitCheck)) {
    const check = enforceLimitSync('video_renders_per_month', countVideoRendersThisMonth());
    if (!check.allowed) throw new Error(check.message || 'Límite de videos generados por mes alcanzado.');
  }
  const result = db.prepare(`
    INSERT INTO video_jobs (user_id, status, params, duration)
    VALUES (?, 'pending', ?, ?)
  `).run(userId, JSON.stringify(params), duration ?? null);
  return getVideoJob(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a VideoJob record by identifier.

 * @param id - Entity identifier.
 * @returns The requested VideoJob record, or undefined if not found.
 */
export function getVideoJob(id: number): VideoJob | undefined {
  return db.prepare('SELECT * FROM video_jobs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as VideoJob | undefined;
}

/**
 * @summary Shape of a ImageGeneration record or payload.
 */
export interface ImageGeneration {
  id: number;
  user_id: number | null;
  prompt: string | null;
  result_path: string | null;
  status: 'pending' | 'completed' | 'error';
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Retrieve a ImageGenerationById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ImageGenerationById record, or undefined if not found.
 */
export function getImageGenerationById(id: number): ImageGeneration | undefined {
  return db.prepare('SELECT * FROM image_generations WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ImageGeneration | undefined;
}

/**
 * @summary Create a new ImageGeneration record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created ImageGeneration record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createImageGeneration(
  fields: {
    userId?: number | null;
    prompt?: string | null;
    resultPath?: string | null;
    status?: ImageGeneration['status'];
    errorMessage?: string | null;
  },
  skipLimitCheck?: boolean
): ImageGeneration {
  if (shouldEnforceLimit(skipLimitCheck)) {
    const check = enforceLimitSync('image_generations_per_month', countImageGenerationsThisMonth());
    if (!check.allowed) throw new Error(check.message || 'Límite de imágenes generadas por mes alcanzado.');
  }
  const result = db.prepare(`
    INSERT INTO image_generations (user_id, prompt, result_path, status, error_message)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    fields.userId ?? null,
    fields.prompt ?? null,
    fields.resultPath ?? null,
    fields.status || 'completed',
    fields.errorMessage ?? null
  );
  return getImageGenerationById(Number(result.lastInsertRowid))!;
}

/**
 * @summary List VideoJobs records.

 * @param userId - Entity identifier.
 * @param limit = 20 - Maximum number of records.
 * @returns VideoJob[].
 */
export function listVideoJobs(userId: number, limit = 20): VideoJob[] {
  return db.prepare('SELECT * FROM video_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(userId, limit) as VideoJob[];
}

/**
 * @summary Update an existing VideoJob record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateVideoJob(
  id: number,
  fields: {
    status?: VideoJob['status'];
    resultUrl?: string | null;
    errorMessage?: string | null;
  }
) {
  db.prepare(`
    UPDATE video_jobs SET
      status = COALESCE(?, status),
      result_url = COALESCE(?, result_url),
      error_message = COALESCE(?, error_message),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.status ?? null,
    fields.resultUrl ?? null,
    fields.errorMessage ?? null,
    id
  );
}

/**
 * @summary Delete a VideoJob record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteVideoJob(id: number) {
  db.prepare('DELETE FROM video_jobs WHERE id = ?').run(id);
}

// === Video projects ===

/**
 * @summary Shape of a TextOverlay record or payload.
 */
export interface TextOverlay {
  text: string;
  startTime: number;
  duration: number;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  animation: 'fade' | 'slide-up' | 'typewriter' | 'none';
  fontFamily: string;
}

/**
 * @summary Shape of a VideoProject record or payload.
 */
export interface VideoProject {
  id: number;
  name: string;
  video_job_id: number;
  initial_image_path: string | null;
  final_image_path: string | null;
  text_overlays: string;
  audio_job_id: number | null;
  branding_enabled: number;
  output_path: string | null;
  status: 'draft' | 'rendering' | 'completed' | 'error';
  created_at: string;
  updated_at: string;
}

/**
 * @summary parseTextOverlays handler.

 * @param project - Parameter.
 * @returns TextOverlay[].
 */
export function parseTextOverlays(project: VideoProject): TextOverlay[] {
  try {
    const parsed = JSON.parse(project.text_overlays || '[]');
    if (Array.isArray(parsed)) return parsed as TextOverlay[];
  } catch (e: any) {
    logger.warn('[db] text_overlays inválido para video_project', e.message);
  }
  return [];
}

/**
 * @summary Create a new VideoProject record.

 * @param fields - Partial fields to update.
 * @returns The created VideoProject record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createVideoProject(fields: {
  name: string;
  videoJobId: number;
  initialImagePath?: string | null;
  finalImagePath?: string | null;
  textOverlays?: TextOverlay[];
  audioJobId?: number | null;
  brandingEnabled?: boolean;
  outputPath?: string | null;
  status?: VideoProject['status'];
}): VideoProject {
  const result = db.prepare(`
    INSERT INTO video_projects (name, video_job_id, initial_image_path, final_image_path, text_overlays, audio_job_id, branding_enabled, output_path, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.videoJobId,
    fields.initialImagePath ?? null,
    fields.finalImagePath ?? null,
    JSON.stringify(fields.textOverlays || []),
    fields.audioJobId ?? null,
    fields.brandingEnabled ? 1 : 0,
    fields.outputPath ?? null,
    fields.status || 'draft'
  );
  return getVideoProject(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a VideoProject record by identifier.

 * @param id - Entity identifier.
 * @returns The requested VideoProject record, or undefined if not found.
 */
export function getVideoProject(id: number): VideoProject | undefined {
  return db.prepare('SELECT * FROM video_projects WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as VideoProject | undefined;
}

/**
 * @summary List VideoProjects records.

 * @param limit = 100 - Maximum number of records.
 * @returns VideoProject[].
 */
export function listVideoProjects(limit = 100): VideoProject[] {
  return db.prepare('SELECT * FROM video_projects ORDER BY updated_at DESC LIMIT ?').all(limit) as VideoProject[];
}

/**
 * @summary List VideoProjectsByVideoJob records.

 * @param videoJobId - Entity identifier.
 * @returns VideoProject[].
 */
export function listVideoProjectsByVideoJob(videoJobId: number): VideoProject[] {
  return db.prepare('SELECT * FROM video_projects WHERE video_job_id = ? ORDER BY updated_at DESC').all(videoJobId) as VideoProject[];
}

/**
 * @summary Update an existing VideoProject record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateVideoProject(
  id: number,
  fields: {
    name?: string;
    videoJobId?: number;
    initialImagePath?: string | null;
    finalImagePath?: string | null;
    textOverlays?: TextOverlay[];
    audioJobId?: number | null;
    brandingEnabled?: boolean;
    outputPath?: string | null;
    status?: VideoProject['status'];
  }
) {
  db.prepare(`
    UPDATE video_projects SET
      name = COALESCE(?, name),
      video_job_id = COALESCE(?, video_job_id),
      initial_image_path = COALESCE(?, initial_image_path),
      final_image_path = COALESCE(?, final_image_path),
      text_overlays = COALESCE(?, text_overlays),
      audio_job_id = COALESCE(?, audio_job_id),
      branding_enabled = COALESCE(?, branding_enabled),
      output_path = COALESCE(?, output_path),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.videoJobId ?? null,
    fields.initialImagePath !== undefined ? fields.initialImagePath : null,
    fields.finalImagePath !== undefined ? fields.finalImagePath : null,
    fields.textOverlays !== undefined ? JSON.stringify(fields.textOverlays) : null,
    fields.audioJobId !== undefined ? fields.audioJobId : null,
    fields.brandingEnabled !== undefined ? (fields.brandingEnabled ? 1 : 0) : null,
    fields.outputPath !== undefined ? fields.outputPath : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a VideoProject record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteVideoProject(id: number) {
  db.prepare('DELETE FROM video_projects WHERE id = ?').run(id);
}

/**
 * @summary upsertLlmConfig handler.

 * @param provider - Entity identifier.
 * @param name - Parameter.
 * @param model - Parameter.
 * @param endpoint - Parameter.
 * @param apiKey - Parameter.
 * @returns Nothing.
 */
export function upsertLlmConfig(provider: string, name: string, model: string, endpoint?: string, apiKey?: string) {
  const existing = db.prepare('SELECT id FROM llm_configs WHERE provider = ?').get(provider) as { id: number } | undefined;
  if (existing) {
    db.prepare(`
      UPDATE llm_configs SET name = ?, model = ?, endpoint = ?, api_key = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(name, model, endpoint || null, encryptSecret(apiKey), existing.id);
  } else {
    createLlmConfig(provider, name, model, endpoint, apiKey);
  }
}

/**
 * @summary List all Prompts records.

 * @returns Array of AllPrompts records.
 */
export function getAllPrompts(): Prompt[] {
  return db.prepare('SELECT * FROM prompts ORDER BY is_default DESC, updated_at DESC').all() as Prompt[];
}

/**
 * @summary Retrieve a PromptById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested PromptById record, or undefined if not found.
 */
export function getPromptById(id: number): Prompt | undefined {
  return db.prepare('SELECT * FROM prompts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as Prompt | undefined;
}

/**
 * @summary Retrieve a DefaultPrompt record by identifier.

 * @returns The requested DefaultPrompt record, or undefined if not found.
 */
export function getDefaultPrompt(): Prompt | undefined {
  return db.prepare('SELECT * FROM prompts WHERE is_active = 1 AND is_default = 1 LIMIT 1').get() as Prompt | undefined;
}

/**
 * @summary Retrieve a PromptByName record by identifier.

 * @param name - Parameter.
 * @returns The requested PromptByName record, or undefined if not found.
 */
export function getPromptByName(name: string): Prompt | undefined {
  return db.prepare('SELECT * FROM prompts WHERE name = ? AND is_active = 1 LIMIT 1').get(name) as Prompt | undefined;
}

/**
 * @summary Retrieve a PromptByType record by identifier.

 * @param type - Parameter.
 * @returns The requested PromptByType record, or undefined if not found.
 */
export function getPromptByType(type: PromptType): Prompt | undefined {
  return db.prepare('SELECT * FROM prompts WHERE type = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1').get(type) as Prompt | undefined;
}

/**
 * @summary Create a new Prompt record.

 * @param name - Parameter.
 * @param content - Parameter.
 * @param isDefault = false - Parameter.
 * @param category = 'system' - Parameter.
 * @param type - Parameter.
 * @returns The created Prompt record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createPrompt(
  name: string,
  content: string,
  isDefault = false,
  category = 'system',
  type: PromptType = 'text',
  qualityOptions = '{}'
): Prompt {
  if (isDefault) {
    db.prepare('UPDATE prompts SET is_default = 0').run();
  }
  const result = db.prepare(`
    INSERT INTO prompts (name, content, category, type, is_default, is_active, quality_options)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `).run(name, content, category, type, isDefault ? 1 : 0, qualityOptions);
  return getPromptById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Shape of a PhraseToAvoid record.
 */
export interface PhraseToAvoid {
  id: number;
  phrase: string;
  category: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Create a new phrase to avoid.
 * @param phrase - The phrase text.
 * @param category - Optional category (defaults to 'generic_ai').
 * @param isActive - Whether the phrase is active (defaults to true).
 * @returns The created record.
 */
export function createPhraseToAvoid(
  phrase: string,
  category = 'generic_ai',
  isActive = true
): PhraseToAvoid {
  const result = db.prepare(`
    INSERT INTO phrases_to_avoid (phrase, category, is_active)
    VALUES (?, ?, ?)
  `).run(phrase, category, isActive ? 1 : 0);
  return db.prepare('SELECT * FROM phrases_to_avoid WHERE id = ?').get(Number(result.lastInsertRowid)) as PhraseToAvoid;
}

/**
 * @summary List all phrases to avoid.
 * @returns Array of phrase records.
 */
export function getAllPhrasesToAvoid(): PhraseToAvoid[] {
  return db.prepare('SELECT * FROM phrases_to_avoid ORDER BY updated_at DESC, id DESC').all() as PhraseToAvoid[];
}

/**
 * @summary List active phrase strings.
 * @returns Array of active phrase texts.
 */
export function getActivePhrasesToAvoid(): string[] {
  const rows = db.prepare('SELECT phrase FROM phrases_to_avoid WHERE is_active = 1 ORDER BY id').all() as { phrase: string }[];
  return rows.map((r) => r.phrase);
}

/**
 * @summary Update a phrase to avoid.
 * @param id - Record identifier.
 * @param fields - Partial fields to update.
 */
export function updatePhraseToAvoid(
  id: number,
  fields: {
    phrase?: string;
    category?: string;
    isActive?: boolean;
  }
) {
  db.prepare(`
    UPDATE phrases_to_avoid SET
      phrase = COALESCE(?, phrase),
      category = COALESCE(?, category),
      is_active = COALESCE(?, is_active),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.phrase ?? null,
    fields.category ?? null,
    fields.isActive !== undefined ? (fields.isActive ? 1 : 0) : null,
    id
  );
}

/**
 * @summary Delete a phrase to avoid.
 * @param id - Record identifier.
 */
export function deletePhraseToAvoid(id: number) {
  db.prepare('DELETE FROM phrases_to_avoid WHERE id = ?').run(id);
}

/**
 * @summary Update an existing Prompt record.

 * @param id - Entity identifier.
 * @param name - Parameter.
 * @param content - Parameter.
 * @param isDefault = false - Parameter.
 * @param isActive = true - Parameter.
 * @param category - Parameter.
 * @param type - Parameter.
 * @param qualityOptions = '{}' - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updatePrompt(
  id: number,
  name: string,
  content: string,
  isDefault = false,
  isActive = true,
  category?: string,
  type?: PromptType,
  qualityOptions = '{}'
) {
  if (isDefault) {
    db.prepare('UPDATE prompts SET is_default = 0').run();
  }
  db.prepare(`
    UPDATE prompts SET
      name = ?,
      content = ?,
      category = COALESCE(?, category),
      type = COALESCE(?, type),
      is_default = ?,
      is_active = ?,
      quality_options = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(name, content, category ?? null, type ?? null, isDefault ? 1 : 0, isActive ? 1 : 0, qualityOptions, id);
}

/**
 * @summary Delete a Prompt record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deletePrompt(id: number) {
  db.prepare('DELETE FROM prompts WHERE id = ?').run(id);
}

/**
 * @summary Create a new GenerationJob record.

 * @param userId - Entity identifier.
 * @param topic - Parameter.
 * @param format - Parameter.
 * @param params - Parameter.
 * @returns The created GenerationJob record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createGenerationJob(
  userId: number,
  topic: string,
  format: 'post' | 'article' | 'pack',
  params: Record<string, any>
): GenerationJob {
  const result = db.prepare(`
    INSERT INTO generation_jobs (user_id, topic, format, status, params)
    VALUES (?, ?, ?, 'running', ?)
  `).run(userId, topic, format, JSON.stringify(params));
  return getGenerationJob(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a GenerationJob record by identifier.

 * @param id - Entity identifier.
 * @returns The requested GenerationJob record, or undefined if not found.
 */
export function getGenerationJob(id: number): GenerationJob | undefined {
  return db.prepare('SELECT * FROM generation_jobs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as GenerationJob | undefined;
}

/**
 * @summary List GenerationJobs records.

 * @param userId - Entity identifier.
 * @param limit = 20 - Maximum number of records.
 * @returns GenerationJob[].
 */
export function listGenerationJobs(userId: number, limit = 20): GenerationJob[] {
  return db.prepare('SELECT * FROM generation_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(userId, limit) as GenerationJob[];
}

/**
 * @summary Update an existing GenerationJob record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateGenerationJob(
  id: number,
  fields: {
    status?: 'running' | 'completed' | 'error';
    postResult?: string;
    articleResult?: string;
    imageResult?: string;
    errorMessage?: string;
  }
) {
  // Marcador para no tocar error_message cuando no se provee
  const keepError = '__PANEL_KEEP_ERROR__';
  const errorValue = fields.errorMessage === undefined ? keepError : (fields.errorMessage || null);
  db.prepare(`
    UPDATE generation_jobs SET
      status = COALESCE(?, status),
      post_result = COALESCE(?, post_result),
      article_result = COALESCE(?, article_result),
      image_result = COALESCE(?, image_result),
      error_message = CASE WHEN ? = ? THEN error_message ELSE ? END,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.status ?? null,
    fields.postResult ?? null,
    fields.articleResult ?? null,
    fields.imageResult ?? null,
    keepError,
    keepError,
    errorValue,
    id
  );
}

/**
 * @summary Create a new ResearchJob record.

 * @param userId - Entity identifier.
 * @param topic - Parameter.
 * @param objective - Parameter.
 * @returns The created ResearchJob record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createResearchJob(userId: number, topic: string, objective?: string): ResearchJob {
  const result = db.prepare(`
    INSERT INTO research_jobs (user_id, topic, objective, status)
    VALUES (?, ?, ?, 'running')
  `).run(userId, topic, objective || null);
  return getResearchJob(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a ResearchJob record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ResearchJob record, or undefined if not found.
 */
export function getResearchJob(id: number): ResearchJob | undefined {
  return db.prepare('SELECT * FROM research_jobs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ResearchJob | undefined;
}

/**
 * @summary List ResearchJobs records.

 * @param userId - Entity identifier.
 * @param limit = 20 - Maximum number of records.
 * @returns ResearchJob[].
 */
export function listResearchJobs(userId: number, limit = 20): ResearchJob[] {
  return db.prepare('SELECT * FROM research_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(userId, limit) as ResearchJob[];
}

/**
 * @summary Update an existing ResearchJob record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateResearchJob(
  id: number,
  fields: {
    status?: 'running' | 'completed' | 'error';
    report?: string;
    plan?: string;
    filePath?: string;
    approved?: boolean;
    errorMessage?: string | null;
  }
) {
  // Si se completa correctamente, limpiar error_message
  const errorMessage = fields.status === 'completed' ? null : (fields.errorMessage ?? undefined);
  db.prepare(`
    UPDATE research_jobs SET
      status = COALESCE(?, status),
      report = COALESCE(?, report),
      plan = COALESCE(?, plan),
      file_path = COALESCE(?, file_path),
      approved = COALESCE(?, approved),
      error_message = COALESCE(?, error_message),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.status ?? null,
    fields.report ?? null,
    fields.plan ?? null,
    fields.filePath ?? null,
    fields.approved !== undefined ? (fields.approved ? 1 : 0) : null,
    errorMessage ?? null,
    id
  );
}

/**
 * @summary Update an existing DraftReferenceImage record.

 * @param draftId - Entity identifier.
 * @param referenceImage - Parameter.
 * @param editInstruction - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateDraftReferenceImage(
  draftId: number,
  referenceImage: string | null,
  editInstruction: string | null
) {
  db.prepare(`
    UPDATE drafts SET reference_image = ?, edit_instruction = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(referenceImage, editInstruction, draftId);
}

// === AI Research Advisor ===

/**
 * @summary Create a new ResearchRequest record.

 * @param topic - Parameter.
 * @param scope - Parameter.
 * @param createdBy - Parameter.
 * @returns The created ResearchRequest record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createResearchRequest(
  topic: string,
  scope: string | undefined,
  createdBy: number
): ResearchRequest {
  const result = db.prepare(`
    INSERT INTO research_requests (topic, scope, status, created_by)
    VALUES (?, ?, 'pending', ?)
  `).run(topic, scope || null, createdBy);
  return getResearchRequest(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a ResearchRequest record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ResearchRequest record, or undefined if not found.
 */
export function getResearchRequest(id: number): ResearchRequest | undefined {
  return db.prepare('SELECT * FROM research_requests WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ResearchRequest | undefined;
}

/**
 * @summary List ResearchRequests records.

 * @param createdBy - Parameter.
 * @param limit = 50 - Maximum number of records.
 * @returns ResearchRequest[].
 */
export function listResearchRequests(createdBy?: number, limit = 50): ResearchRequest[] {
  if (createdBy !== undefined) {
    return db.prepare('SELECT * FROM research_requests WHERE created_by = ? ORDER BY created_at DESC LIMIT ?').all(createdBy, limit) as ResearchRequest[];
  }
  return db.prepare('SELECT * FROM research_requests ORDER BY created_at DESC LIMIT ?').all(limit) as ResearchRequest[];
}

/**
 * @summary Update an existing ResearchRequest record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateResearchRequest(
  id: number,
  fields: {
    topic?: string;
    scope?: string | null;
    status?: ResearchRequest['status'];
    report?: string | null;
    proposedActions?: ProposedAction[];
    approvedActions?: ApprovedAction[];
  }
) {
  db.prepare(`
    UPDATE research_requests SET
      topic = COALESCE(?, topic),
      scope = COALESCE(?, scope),
      status = COALESCE(?, status),
      report = COALESCE(?, report),
      proposed_actions = COALESCE(?, proposed_actions),
      approved_actions = COALESCE(?, approved_actions),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.topic ?? null,
    fields.scope !== undefined ? fields.scope : null,
    fields.status ?? null,
    fields.report ?? null,
    fields.proposedActions !== undefined ? JSON.stringify(fields.proposedActions) : null,
    fields.approvedActions !== undefined ? JSON.stringify(fields.approvedActions) : null,
    id
  );
}

/**
 * @summary Delete a ResearchRequest record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteResearchRequest(id: number) {
  db.prepare('DELETE FROM research_requests WHERE id = ?').run(id);
}

/**
 * @summary parseProposedActions handler.

 * @param request - Parameter.
 * @returns ProposedAction[].
 */
export function parseProposedActions(request: ResearchRequest): ProposedAction[] {
  try {
    const parsed = JSON.parse(request.proposed_actions || '[]');
    if (Array.isArray(parsed)) return parsed as ProposedAction[];
  } catch (e: any) {
    logger.warn('[db] proposed_actions inválido para research_request', e.message);
  }
  return [];
}

/**
 * @summary parseApprovedActions handler.

 * @param request - Parameter.
 * @returns ApprovedAction[].
 */
export function parseApprovedActions(request: ResearchRequest): ApprovedAction[] {
  try {
    const parsed = JSON.parse(request.approved_actions || '[]');
    if (Array.isArray(parsed)) return parsed as ApprovedAction[];
  } catch (e: any) {
    logger.warn('[db] approved_actions inválido para research_request', e.message);
  }
  return [];
}

// === A/B testing ===

/**
 * Creates a new A/B test.
 *
 * @param fields - A/B test fields.
 * @returns The created AbTest record.
 */
export function createAbTest(fields: {
  id?: string;
  name: string;
  hypothesis?: string;
  status?: AbTest['status'];
  metric?: AbTest['metric'];
  winnerDraftId?: number | null;
  winnerAdId?: number | null;
  subjectType?: 'draft' | 'ad';
  subjectId?: string | number | null;
  startedAt?: string | null;
  endedAt?: string | null;
}): AbTest {
  const id = fields.id || crypto.randomUUID();
  db.prepare(`
    INSERT INTO ab_tests (id, name, hypothesis, status, metric, winner_draft_id, winner_ad_id, subject_type, subject_id, started_at, ended_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    fields.name,
    fields.hypothesis || null,
    fields.status || 'draft',
    fields.metric || 'engagement',
    fields.winnerDraftId ?? null,
    fields.winnerAdId ?? null,
    fields.subjectType ?? null,
    fields.subjectId ?? null,
    fields.startedAt ?? null,
    fields.endedAt ?? null
  );
  return getAbTest(id)!;
}

/**
 * @summary Retrieve a AbTest record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AbTest record, or undefined if not found.
 */
export function getAbTest(id: string, tenantId?: string): AbTest | undefined {
  // CW-163: optional tenant scope (IDOR hardening). No tenantId = legacy/global behavior.
  const row = (tenantId
    ? db.prepare('SELECT * FROM ab_tests WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM ab_tests WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid())) as AbTest | undefined;
  return row ?? undefined;
}

/**
 * @summary List AbTests records.

 * @param status - Parameter.
 * @returns AbTest[].
 */
export function listAbTests(status?: AbTest['status']): AbTest[] {
  if (status) {
    return db.prepare('SELECT * FROM ab_tests WHERE status = ? ORDER BY created_at DESC').all(status) as AbTest[];
  }
  return db.prepare('SELECT * FROM ab_tests ORDER BY created_at DESC').all() as AbTest[];
}

/**
 * Updates an existing A/B test.
 *
 * @param id - The A/B test ID.
 * @param fields - Fields to update.
 * @returns void
 */
export function updateAbTest(
  id: string,
  fields: {
    name?: string;
    hypothesis?: string;
    status?: AbTest['status'];
    metric?: AbTest['metric'];
    winnerDraftId?: number | null;
    winnerAdId?: number | null;
    subjectType?: 'draft' | 'ad';
    subjectId?: string | number | null;
    startedAt?: string | null;
    endedAt?: string | null;
  }
) {
  db.prepare(`
    UPDATE ab_tests SET
      name = COALESCE(?, name),
      hypothesis = COALESCE(?, hypothesis),
      status = COALESCE(?, status),
      metric = COALESCE(?, metric),
      winner_draft_id = COALESCE(?, winner_draft_id),
      winner_ad_id = COALESCE(?, winner_ad_id),
      subject_type = COALESCE(?, subject_type),
      subject_id = COALESCE(?, subject_id),
      started_at = COALESCE(?, started_at),
      ended_at = COALESCE(?, ended_at),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.hypothesis ?? null,
    fields.status ?? null,
    fields.metric ?? null,
    fields.winnerDraftId !== undefined ? fields.winnerDraftId : null,
    fields.winnerAdId !== undefined ? fields.winnerAdId : null,
    fields.subjectType !== undefined ? fields.subjectType : null,
    fields.subjectId !== undefined ? fields.subjectId : null,
    fields.startedAt !== undefined ? fields.startedAt : null,
    fields.endedAt !== undefined ? fields.endedAt : null,
    id
  );
}

/**
 * @summary Delete a AbTest record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAbTest(id: string) {
  db.prepare('UPDATE drafts SET ab_test_id = NULL, ab_variant = 1 WHERE ab_test_id = ?').run(id);
  db.prepare('DELETE FROM ab_tests WHERE id = ?').run(id);
}

/**
 * @summary Retrieve a AbTestVariants record by identifier.

 * @param testId - Entity identifier.
 * @returns Array of AbTestVariants records.
 */
export function getAbTestVariants(testId: string): Draft[] {
  return db.prepare('SELECT * FROM drafts WHERE ab_test_id = ? ORDER BY ab_variant ASC, id ASC').all(testId) as Draft[];
}

// === Campaigns ===

/**
 * @summary Create a new Campaign record.

 * @param fields - Partial fields to update.
 * @returns The created Campaign record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createCampaign(fields: {
  name: string;
  description?: string;
  objective?: string;
  targetAudience?: string;
  keywords?: string;
  desiredPosts?: number;
  status?: Campaign['status'];
  tenantId?: string;
}): Campaign {
  const result = db.prepare(`
    INSERT INTO campaigns (name, description, objective, target_audience, keywords, desired_posts, status, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.description || null,
    fields.objective || null,
    fields.targetAudience || null,
    fields.keywords || null,
    fields.desiredPosts ?? 5,
    fields.status || 'active',
    fields.tenantId || 'default'
  );
  return getCampaignById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a CampaignById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested CampaignById record, or undefined if not found.
 */
export function getCampaignById(id: number, tenantId?: string): Campaign | undefined {
  const row = (tenantId
    ? db.prepare('SELECT * FROM campaigns WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM campaigns WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid())) as Campaign | undefined;
  return row ?? undefined;
}

/**
 * @summary List all Campaigns records.

 * @param status - Parameter.
 * @param tenantId - Optional tenant scope: when set, only rows of that tenant are returned.
 * @returns Array of AllCampaigns records.
 */
export function getAllCampaigns(status?: Campaign['status'], tenantId?: string): Campaign[] {
  tenantId ??= scopeTid() ?? undefined; // GNORM N39: request tenant when the caller passes none (BOLA list leak)
  if (status && tenantId) {
    return db.prepare('SELECT * FROM campaigns WHERE status = ? AND tenant_id = ? ORDER BY updated_at DESC').all(status, tenantId) as Campaign[];
  }
  if (status) {
    return db.prepare('SELECT * FROM campaigns WHERE status = ? ORDER BY updated_at DESC').all(status) as Campaign[];
  }
  if (tenantId) {
    return db.prepare('SELECT * FROM campaigns WHERE tenant_id = ? ORDER BY updated_at DESC').all(tenantId) as Campaign[];
  }
  return db.prepare('SELECT * FROM campaigns ORDER BY updated_at DESC').all() as Campaign[];
}

/**
 * @summary Update an existing Campaign record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateCampaign(
  id: number,
  fields: {
    name?: string;
    description?: string;
    objective?: string;
    targetAudience?: string;
    keywords?: string;
    desiredPosts?: number;
    postsCreated?: number;
    status?: Campaign['status'];
  },
  tenantId?: string
) {
  const result = (tenantId
    ? db.prepare(`
    UPDATE campaigns SET
      name = COALESCE(?, name),
      description = COALESCE(?, description),
      objective = COALESCE(?, objective),
      target_audience = COALESCE(?, target_audience),
      keywords = COALESCE(?, keywords),
      desired_posts = COALESCE(?, desired_posts),
      posts_created = COALESCE(?, posts_created),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ?
  `).run(
    fields.name ?? null,
    fields.description ?? null,
    fields.objective ?? null,
    fields.targetAudience ?? null,
    fields.keywords ?? null,
    fields.desiredPosts ?? null,
    fields.postsCreated ?? null,
    fields.status ?? null,
    id,
    tenantId
  )
    : db.prepare(`
    UPDATE campaigns SET
      name = COALESCE(?, name),
      description = COALESCE(?, description),
      objective = COALESCE(?, objective),
      target_audience = COALESCE(?, target_audience),
      keywords = COALESCE(?, keywords),
      desired_posts = COALESCE(?, desired_posts),
      posts_created = COALESCE(?, posts_created),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.description ?? null,
    fields.objective ?? null,
    fields.targetAudience ?? null,
    fields.keywords ?? null,
    fields.desiredPosts ?? null,
    fields.postsCreated ?? null,
    fields.status ?? null,
    id
  ));
  return result;
}

/**
 * @summary Delete a Campaign record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteCampaign(id: number, tenantId?: string) {
  const result = tenantId
    ? db.prepare('DELETE FROM campaigns WHERE id = ? AND tenant_id = ?').run(id, tenantId)
    : db.prepare('DELETE FROM campaigns WHERE id = ?').run(id);
  // Solo se desvinculan borradores si la campaña se eliminó de verdad (changes > 0).
  if (result.changes > 0) {
    db.prepare('UPDATE drafts SET campaign_id = NULL, campaign_order = 0, updated_at = CURRENT_TIMESTAMP WHERE campaign_id = ?').run(id);
  }
}

/**
 * @summary Retrieve a CampaignsWithStats record by identifier.

 * @returns The requested CampaignsWithStats record, or undefined if not found.
 */
export function getCampaignsWithStats(tenantId?: string): (Campaign & { posts_created_count: number; progress_percent: number })[] {
  const campaigns = getAllCampaigns(undefined, tenantId);
  return campaigns.map(c => {
    const count = (db.prepare('SELECT COUNT(*) as c FROM drafts WHERE campaign_id = ?').get(c.id) as { c: number }).c;
    const desired = Math.max(1, c.desired_posts || 5);
    return {
      ...c,
      posts_created_count: count,
      progress_percent: Math.min(100, Math.round((count / desired) * 100)),
    };
  });
}

/**
 * @summary Retrieve a DraftsByCampaign record by identifier.

 * @param campaignId - Entity identifier.
 * @returns Array of DraftsByCampaign records.
 */
export function getDraftsByCampaign(campaignId: number): Draft[] {
  return db.prepare(`
    SELECT * FROM drafts
    WHERE campaign_id = ?
    ORDER BY campaign_order ASC, created_at ASC
  `).all(campaignId) as Draft[];
}

/**
 * @summary Count DraftsByCampaign records.

 * @param campaignId - Entity identifier.
 * @returns number.
 */
export function countDraftsByCampaign(campaignId: number): number {
  return (db.prepare('SELECT COUNT(*) as c FROM drafts WHERE campaign_id = ?').get(campaignId) as { c: number }).c;
}

/**
 * @summary Retrieve a CampaignByDraftId record by identifier.

 * @param draftId - Entity identifier.
 * @returns The requested CampaignByDraftId record, or undefined if not found.
 */
export function getCampaignByDraftId(draftId: number): Campaign | undefined {
  const row = db.prepare('SELECT campaign_id FROM drafts WHERE id = ?').get(draftId) as { campaign_id: number | null } | undefined;
  if (!row?.campaign_id) return undefined;
  return getCampaignById(row.campaign_id);
}

/**
 * @summary Retrieve a ThreadPosts record by identifier.

 * @param parentId - Entity identifier.
 * @returns Array of ThreadPosts records.
 */
export function getThreadPosts(parentId: number): Draft[] {
  return db.prepare(`
    SELECT * FROM drafts
    WHERE thread_parent_id = ? OR id = ?
    ORDER BY thread_order ASC, created_at ASC
  `).all(parentId, parentId) as Draft[];
}

/**
 * @summary Retrieve a DraftsByThreadParent record by identifier.

 * @param parentId - Entity identifier.
 * @returns Array of DraftsByThreadParent records.
 */
export function getDraftsByThreadParent(parentId: number): Draft[] {
  return db.prepare(`
    SELECT * FROM drafts
    WHERE thread_parent_id = ?
    ORDER BY thread_order ASC, created_at ASC
  `).all(parentId) as Draft[];
}

/**
 * @summary incrementCampaignPostsCreated handler.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function incrementCampaignPostsCreated(id: number) {
  db.prepare('UPDATE campaigns SET posts_created = posts_created + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
}

// === Reteia launch kit ===

/**
 * @summary Shape of a SocialcoreKitCampaign record or payload.
 */
export interface SocialcoreKitCampaign {
  id: number;
  theme: string;
  networks: string;
  status: 'draft' | 'generating' | 'completed' | 'error';
  created_by: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a SocialcoreKitAsset record or payload.
 */
export interface SocialcoreKitAsset {
  id: number;
  campaign_id: number;
  network: string;
  asset_type: 'copy' | 'hashtags' | 'cta' | 'image';
  content: string;
  media_asset_id: number | null;
  created_at: string;
}

/**
 * @summary Create a new SocialcoreKitCampaign record.

 * @param fields - Partial fields to update.
 * @returns The created SocialcoreKitCampaign record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSocialcoreKitCampaign(fields: {
  theme: string;
  networks: string[];
  status?: SocialcoreKitCampaign['status'];
  createdBy: number;
}): SocialcoreKitCampaign {
  const result = db.prepare(`
    INSERT INTO socialcore_kit_campaigns (theme, networks, status, created_by)
    VALUES (?, ?, ?, ?)
  `).run(fields.theme, JSON.stringify(fields.networks), fields.status || 'draft', fields.createdBy);
  return getSocialcoreKitCampaignById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a SocialcoreKitCampaignById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested SocialcoreKitCampaignById record, or undefined if not found.
 */
export function getSocialcoreKitCampaignById(id: number): SocialcoreKitCampaign | undefined {
  const row = db.prepare('SELECT * FROM socialcore_kit_campaigns WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as SocialcoreKitCampaign | undefined;
  return row ?? undefined;
}

/**
 * @summary List SocialcoreKitCampaigns records.

 * @param limit = 50 - Maximum number of records.
 * @returns SocialcoreKitCampaign[].
 */
export function listSocialcoreKitCampaigns(limit = 50): SocialcoreKitCampaign[] {
  return db.prepare('SELECT * FROM socialcore_kit_campaigns ORDER BY created_at DESC LIMIT ?').all(limit) as SocialcoreKitCampaign[];
}

/**
 * @summary Update an existing SocialcoreKitCampaign record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateSocialcoreKitCampaign(
  id: number,
  fields: Partial<Pick<SocialcoreKitCampaign, 'theme' | 'networks' | 'status'>>
) {
  db.prepare(`
    UPDATE socialcore_kit_campaigns SET
      theme = COALESCE(?, theme),
      networks = COALESCE(?, networks),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.theme ?? null,
    fields.networks !== undefined ? JSON.stringify(fields.networks) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a SocialcoreKitCampaign record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteSocialcoreKitCampaign(id: number) {
  db.prepare('DELETE FROM socialcore_kit_assets WHERE campaign_id = ?').run(id);
  db.prepare('DELETE FROM socialcore_kit_campaigns WHERE id = ?').run(id);
}

/**
 * @summary Create a new SocialcoreKitAsset record.

 * @param fields - Partial fields to update.
 * @returns The created SocialcoreKitAsset record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSocialcoreKitAsset(fields: {
  campaignId: number;
  network: string;
  assetType: SocialcoreKitAsset['asset_type'];
  content: string;
  mediaAssetId?: number | null;
}): SocialcoreKitAsset {
  const result = db.prepare(`
    INSERT INTO socialcore_kit_assets (campaign_id, network, asset_type, content, media_asset_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(fields.campaignId, fields.network, fields.assetType, fields.content, fields.mediaAssetId ?? null);
  return db.prepare('SELECT * FROM socialcore_kit_assets WHERE id = ?').get(Number(result.lastInsertRowid)) as SocialcoreKitAsset;
}

/**
 * @summary List SocialcoreKitAssetsByCampaign records.

 * @param campaignId - Entity identifier.
 * @returns SocialcoreKitAsset[].
 */
export function listSocialcoreKitAssetsByCampaign(campaignId: number): SocialcoreKitAsset[] {
  return db.prepare(`
    SELECT * FROM socialcore_kit_assets
    WHERE campaign_id = ?
    ORDER BY network ASC, asset_type ASC, created_at ASC
  `).all(campaignId) as SocialcoreKitAsset[];
}

/**
 * @summary Retrieve a SocialcoreKitAssetById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested SocialcoreKitAssetById record, or undefined if not found.
 */
export function getSocialcoreKitAssetById(id: number): SocialcoreKitAsset | undefined {
  const row = db.prepare('SELECT * FROM socialcore_kit_assets WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as SocialcoreKitAsset | undefined;
  return row ?? undefined;
}

/**
 * @summary Delete a SocialcoreKitAsset record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteSocialcoreKitAsset(id: number) {
  db.prepare('DELETE FROM socialcore_kit_assets WHERE id = ?').run(id);
}

/**
 * @summary Retrieve a AbTestMetrics record by identifier.

 * @param testId - Entity identifier.
 * @returns The requested AbTestMetrics record, or undefined if not found.
 */
export function getAbTestMetrics(testId: string): Record<string, number> {
  const variants = getAbTestVariants(testId);
  const result: Record<string, number> = {};
  for (const draft of variants) {
    const pubs = db.prepare("SELECT COUNT(*) as c FROM publications WHERE draft_id = ? AND status = 'success'").get(draft.id) as { c: number };
    const metrics = db.prepare(`
      SELECT
        COALESCE(SUM(impressions), 0) as impressions,
        COALESCE(SUM(reach), 0) as reach,
        COALESCE(SUM(reactions), 0) as reactions,
        COALESCE(SUM(comments), 0) as comments,
        COALESCE(SUM(shares), 0) as shares,
        COALESCE(SUM(clicks), 0) as clicks
      FROM social_metrics
      WHERE publication_id IN (SELECT id FROM publications WHERE draft_id = ?)
    `).get(draft.id) as any;
    result[`variant_${draft.ab_variant}_publications`] = pubs.c;
    result[`variant_${draft.ab_variant}_impressions`] = Number(metrics.impressions) || 0;
    result[`variant_${draft.ab_variant}_reach`] = Number(metrics.reach) || 0;
    result[`variant_${draft.ab_variant}_reactions`] = Number(metrics.reactions) || 0;
    result[`variant_${draft.ab_variant}_comments`] = Number(metrics.comments) || 0;
    result[`variant_${draft.ab_variant}_shares`] = Number(metrics.shares) || 0;
    result[`variant_${draft.ab_variant}_clicks`] = Number(metrics.clicks) || 0;
  }
  return result;
}

/**
 * @summary setAbTestWinner handler.

 * @param testId - Entity identifier.
 * @param draftId - Entity identifier.
 * @returns Nothing.
 */
export function setAbTestWinner(testId: string, draftId: number) {
  db.prepare('UPDATE ab_tests SET winner_draft_id = ?, status = ?, ended_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(draftId, 'completed', testId);
}

/**
 * @summary assignDraftsToAbTest handler.

 * @param testId - Entity identifier.
 * @param draftIds - Entity identifier.
 * @returns Nothing.
 */
export function assignDraftsToAbTest(testId: string, draftIds: number[]) {
  for (let i = 0; i < draftIds.length; i++) {
    db.prepare('UPDATE drafts SET ab_test_id = ?, ab_variant = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(testId, i + 1, draftIds[i]);
  }
}

/**
 * @summary Retrieve a DraftsWithoutAbTest record by identifier.

 * @param limit = 100 - Maximum number of records.
 * @returns Array of DraftsWithoutAbTest records.
 */
export function getDraftsWithoutAbTest(limit = 100): Draft[] {
  return db.prepare(`
    SELECT * FROM drafts
    WHERE ab_test_id IS NULL
    ORDER BY created_at DESC
    LIMIT ?
  `).all(limit) as Draft[];
}

/**
 * @summary Shape of a SelectableDeployItem record or payload.
 */
export interface SelectableDeployItem {
  type: 'draft' | 'publication';
  id: number;
  draft_id: number;
  title: string;
  hero_image?: string | null;
  content_type: 'post' | 'article';
  status_label: string;
  published_at?: string | null;
}

/**
 * @summary List SelectableDeployItems records.

 * @returns SelectableDeployItem[].
 */
export function listSelectableDeployItems(): SelectableDeployItem[] {
  type Raw = SelectableDeployItem & { sort_date: string | null };

  const drafts = db.prepare(`
    SELECT
      'draft' AS type,
      id,
      id AS draft_id,
      title,
      hero_image,
      content_type,
      'Aprobado' AS status_label,
      updated_at AS sort_date,
      NULL AS published_at
    FROM drafts
    WHERE status = 'approved'
  `).all() as Raw[];

  const publications = db.prepare(`
    SELECT
      'publication' AS type,
      p.id,
      p.draft_id,
      COALESCE(d.title, 'Publicación #' || p.id) AS title,
      d.hero_image,
      d.content_type,
      'Publicado' AS status_label,
      COALESCE(p.published_at, p.created_at) AS sort_date,
      p.published_at
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    WHERE p.status = 'success'
  `).all() as Raw[];

  return [...drafts, ...publications]
    .sort((a, b) => new Date(b.sort_date || 0).getTime() - new Date(a.sort_date || 0).getTime())
    .map(({ sort_date, ...item }) => item);
}

/**
 * @summary Retrieve a AbTestByDraftId record by identifier.

 * @param draftId - Entity identifier.
 * @returns The requested AbTestByDraftId record, or undefined if not found.
 */
export function getAbTestByDraftId(draftId: number): AbTest | undefined {
  const row = db.prepare('SELECT ab_test_id FROM drafts WHERE id = ?').get(draftId) as { ab_test_id: string | null } | undefined;
  if (!row?.ab_test_id) return undefined;
  return getAbTest(row.ab_test_id);
}

/**
 * @summary Shape of a AdAbTestVariantResult record or payload.
 */
export type AdAbTestVariantResult = {
  adId: number;
  variant: number;
  name: string;
  status: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  ctr: number;
  score: number;
};

/**
 * Creates an A/B test tied to an existing ad.
 *
 * @param fields - A/B test fields including the source ad ID.
 * @returns The created AbTest record.
 */
export function createAdAbTest(fields: {
  name: string;
  hypothesis?: string;
  metric?: AbTest['metric'];
  adId: number;
  status?: AbTest['status'];
}): AbTest {
  const test = createAbTest({
    name: fields.name,
    hypothesis: fields.hypothesis,
    metric: fields.metric,
    subjectType: 'ad',
    subjectId: fields.adId,
    status: fields.status || 'draft',
  });
  db.prepare(
    "UPDATE ads SET ab_test_id = ?, ab_variant = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(test.id, fields.adId);
  return test;
}

/**
 * @summary Retrieve a AdAbTestById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AdAbTestById record, or undefined if not found.
 */
export function getAdAbTestById(id: string): AbTest | undefined {
  const test = getAbTest(id);
  return test?.subject_type === 'ad' ? test : undefined;
}

/**
 * @summary List AdAbTests records.

 * @param status - Parameter.
 * @returns AbTest[].
 */
export function listAdAbTests(status?: AbTest['status']): AbTest[] {
  let sql = "SELECT * FROM ab_tests WHERE subject_type = 'ad'";
  const params: any[] = [];
  if (status) {
    sql += ' AND status = ?';
    params.push(status);
  }
  sql += ' ORDER BY created_at DESC';
  return db.prepare(sql).all(...params) as AbTest[];
}

/**
 * @summary Retrieve a AbTestAdVariants record by identifier.

 * @param testId - Entity identifier.
 * @returns Array of AbTestAdVariants records.
 */
export function getAbTestAdVariants(testId: string): Ad[] {
  return db.prepare("SELECT * FROM ads WHERE ab_test_id = ? ORDER BY ab_variant ASC, id ASC").all(testId) as Ad[];
}

/**
 * @summary assignAdsToAbTest handler.

 * @param testId - Entity identifier.
 * @param adIds - Entity identifier.
 * @returns Nothing.
 */
export function assignAdsToAbTest(testId: string, adIds: number[]): void {
  for (let i = 0; i < adIds.length; i++) {
    db.prepare(
      "UPDATE ads SET ab_test_id = ?, ab_variant = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
    ).run(testId, i + 1, adIds[i]);
  }
}

/**
 * Computes aggregated metric results for each variant of an ad A/B test.
 *
 * @param testId - The A/B test ID.
 * @param sinceDays - Number of days to look back for metrics.
 * @returns Array of variant result objects.
 */
export function getAdAbTestResults(testId: string, sinceDays = 30): AdAbTestVariantResult[] {
  const test = getAdAbTestById(testId);
  const metric = test?.metric || 'engagement';
  const variants = getAbTestAdVariants(testId);
  const since = new Date();
  since.setDate(since.getDate() - sinceDays);
  const sinceStr = since.toISOString().split('T')[0];
  return variants.map((ad) => {
    const m = db
      .prepare(
        `
        SELECT
          COALESCE(SUM(impressions), 0) as impressions,
          COALESCE(SUM(clicks), 0) as clicks,
          COALESCE(SUM(spend), 0) as spend,
          COALESCE(SUM(conversions), 0) as conversions,
          COALESCE(SUM(reach), 0) as reach,
          COALESCE(SUM(engagement), 0) as engagement
        FROM ad_metrics
        WHERE ad_id = ? AND metric_date >= ?
      `
      )
      .get(ad.id, sinceStr) as {
      impressions: number;
      clicks: number;
      spend: number;
      conversions: number;
      reach: number;
      engagement: number;
    };
    const impressions = Number(m.impressions) || 0;
    const clicks = Number(m.clicks) || 0;
    const spend = Number(m.spend) || 0;
    const conversions = Number(m.conversions) || 0;
    const reach = Number(m.reach) || 0;
    const engagement = Number(m.engagement) || 0;
    const ctr = impressions > 0 ? clicks / impressions : 0;
    let score = 0;
    if (metric === 'clicks') score = clicks;
    else if (metric === 'engagement') score = engagement;
    else if (metric === 'reach') score = reach || impressions;
    else if (metric === 'conversions') score = conversions;
    return {
      adId: ad.id,
      variant: ad.ab_variant,
      name: ad.name,
      status: ad.status,
      impressions,
      clicks,
      spend,
      conversions,
      ctr,
      score,
    };
  });
}

/**
 * Marks a winning ad for an A/B test and completes the test.
 *
 * @param testId - The A/B test ID.
 * @param adId - The winning ad ID.
 * @returns void
 */
export function pickAdAbTestWinner(testId: string, adId: number): void {
  db.prepare(
    `
    UPDATE ab_tests SET
      winner_ad_id = ?,
      status = ?,
      ended_at = CURRENT_TIMESTAMP,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `
  ).run(adId, 'completed', testId);
}

/**
 * @summary Retrieve a DraftRevisions record by identifier.

 * @param draftId - Entity identifier.
 * @returns Array of DraftRevisions records.
 */
export function getDraftRevisions(draftId: number): DraftRevision[] {
  return db.prepare(
    'SELECT * FROM draft_revisions WHERE draft_id = ? ORDER BY created_at DESC LIMIT 50'
  ).all(draftId) as DraftRevision[];
}

/**
 * @summary Create a new DraftRevision record.

 * @param draftId - Entity identifier.
 * @param title - Parameter.
 * @param content - Parameter.
 * @param changedBy - Parameter.
 * @param heroImage - Parameter.
 * @param heroAlt - Parameter.
 * @param category - Parameter.
 * @param country - Parameter.
 * @param contentHtml - Parameter.
 * @returns The created DraftRevision record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createDraftRevision(
  draftId: number,
  title: string,
  content: string,
  changedBy: string,
  heroImage?: string,
  heroAlt?: string,
  category?: string,
  country?: string,
  contentHtml?: string | null
): DraftRevision {
  const result = db.prepare(`
    INSERT INTO draft_revisions (draft_id, title, content, content_html, hero_image, hero_alt, category, country, changed_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(draftId, title, content, contentHtml ?? null, heroImage || null, heroAlt || null, category || null, country || null, changedBy);
  return db.prepare('SELECT * FROM draft_revisions WHERE id = ?').get(Number(result.lastInsertRowid)) as DraftRevision;
}

/**
 * @summary Retrieve a DraftById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested DraftById record, or undefined if not found.
 */
export function getDraftById(id: number, tenantId?: string): Draft | undefined {
  const row = (tenantId
    ? db.prepare('SELECT * FROM drafts WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM drafts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid())) as Draft | undefined;
  return row ?? undefined;
}

/**
 * @summary Create a new ManualDraft record.

 * @param fields - Partial fields to update.
 * @returns The created ManualDraft record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createManualDraft(fields: {
  title: string;
  content: string;
  content_type: 'post' | 'article';
  content_html?: string | null;
  category?: string;
  country?: 'ar' | 'py' | 'both';
  tone?: string;
  keywords?: string;
  target?: string;
  hero_image?: string | null;
  hero_alt?: string | null;
  network?: string | null;
  status?: 'pending' | 'approved';
  tenantId?: string;
}): Draft {
  const insert = db.prepare(`
    INSERT INTO drafts (title, content, content_html, content_type, tone, keywords, target, hero_image, hero_alt, category, country, status, network, reference_image, edit_instruction, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const result = insert.run(
    fields.title,
    fields.content,
    fields.content_html ?? null,
    fields.content_type,
    fields.tone || 'professional',
    fields.keywords || '',
    fields.target || '',
    fields.hero_image || null,
    fields.hero_alt || null,
    fields.category || 'general',
    fields.country || 'both',
    fields.status || 'pending',
    fields.network || null,
    null,
    null,
    fields.tenantId || 'default'
  );
  return getDraftById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Shape of a DraftEditLock record or payload.
 */
export interface DraftEditLock {
  id: number;
  draft_id: number;
  user_id: number;
  username: string;
  locked_at: string;
  expires_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a DraftLockEvent record or payload.
 */
export interface DraftLockEvent {
  type: 'lock-acquired' | 'lock-released';
  draftId: number;
  username: string;
  expiresAt?: string;
}

const draftLockEmitter = new EventEmitter();

/**
 * Registers a listener for draft lock events.
 *
 * @param listener - Callback invoked on lock acquisition or release.
 * @returns A function to unsubscribe the listener.
 */
export function onDraftLockEvent(listener: (event: DraftLockEvent) => void): () => void {
  draftLockEmitter.on('change', listener as any);
  return () => draftLockEmitter.off('change', listener as any);
}

/**
 * @summary Shape of a CollisionLockEvent record or payload.
 */
export interface LockAcquiredEvent {
  type: 'lock-acquired';
  resourceType: string;
  resourceId: string;
  userId: number;
  username: string;
  expiresAt?: string;
  sessionId?: string;
}

export interface LockReleasedEvent {
  type: 'lock-released';
  resourceType: string;
  resourceId: string;
  userId: number;
  username: string;
  expiresAt?: string;
  sessionId?: string;
}

/**
 * @summary Shape of a real-time cursor position event for draft co-editing.
 */
export interface CursorMovedEvent {
  type: 'cursor-moved';
  resourceType: string;
  resourceId: string;
  userId: number;
  username: string;
  draftId: number;
  cursorRange: { start?: number; end?: number; field?: string };
}

/**
 * @summary Shape of a real-time field edit event for draft co-editing.
 */
export interface FieldEditedEvent {
  type: 'field-edited';
  resourceType: string;
  resourceId: string;
  userId: number;
  username: string;
  draftId: number;
  fieldName: string;
  value: string;
}

export type CollisionLockEvent = LockAcquiredEvent | LockReleasedEvent | CursorMovedEvent | FieldEditedEvent;

const collisionLockEmitter = new EventEmitter();

/**
 * Registers a listener for generic collision lock events and co-editing events.
 *
 * @param listener - Callback invoked on lock acquisition, release, cursor move, or field edit.
 * @returns A function to unsubscribe the listener.
 */
export function onCollisionLockEvent(listener: (event: CollisionLockEvent) => void): () => void {
  collisionLockEmitter.on('change', listener as any);
  return () => collisionLockEmitter.off('change', listener as any);
}

export function emitCollisionLockEvent(event: CollisionLockEvent) {
  collisionLockEmitter.emit('change', event);
}

const LOCK_DURATION_MINUTES = 15;

function lockExpiresAt(): string {
  return new Date(Date.now() + LOCK_DURATION_MINUTES * 60 * 1000).toISOString();
}

/**
 * @summary Retrieve a DraftEditLock record by identifier.

 * @param draftId - Entity identifier.
 * @returns The requested DraftEditLock record, or undefined if not found.
 */
export function getDraftEditLock(draftId: number): DraftEditLock | undefined {
  cleanupExpiredDraftLocks();
  return db.prepare('SELECT * FROM draft_edit_locks WHERE draft_id = ?').get(draftId) as DraftEditLock | undefined;
}

/**
 * Acquires or refreshes an edit lock for a draft, preventing concurrent edits.
 *
 * @param draftId - The draft ID.
 * @param userId - The user acquiring the lock.
 * @param username - The username acquiring the lock.
 * @returns Result indicating success, the lock, or an error message.
 */
export function acquireDraftEditLock(
  draftId: number,
  userId: number,
  username: string
): { success: boolean; lock?: DraftEditLock; error?: string } {
  cleanupExpiredDraftLocks();
  const existing = db.prepare('SELECT * FROM draft_edit_locks WHERE draft_id = ?').get(draftId) as DraftEditLock | undefined;
  if (existing && existing.user_id !== userId) {
    return {
      success: false,
      error: `Borrador bloqueado por ${existing.username}. Esperá a que libere la edición o vuelva a intentar en unos minutos.`,
    };
  }

  const expiresAt = lockExpiresAt();
  if (existing) {
    db.prepare(`
      UPDATE draft_edit_locks
      SET user_id = ?, username = ?, expires_at = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(userId, username, expiresAt, existing.id);
  } else {
    db.prepare(`
      INSERT INTO draft_edit_locks (draft_id, user_id, username, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(draftId, userId, username, expiresAt);
  }

  const lock = db.prepare('SELECT * FROM draft_edit_locks WHERE draft_id = ?').get(draftId) as DraftEditLock;
  draftLockEmitter.emit('change', {
    type: 'lock-acquired',
    draftId,
    username,
    expiresAt: lock.expires_at,
  });
  return { success: true, lock };
}

/**
 * Releases an existing draft edit lock if owned by the user.
 *
 * @param draftId - The draft ID.
 * @param userId - The user releasing the lock.
 * @returns Result indicating success or an error message.
 */
export function releaseDraftEditLock(draftId: number, userId: number): { success: boolean; error?: string } {
  const existing = db.prepare('SELECT * FROM draft_edit_locks WHERE draft_id = ?').get(draftId) as DraftEditLock | undefined;
  if (!existing) return { success: true };
  if (existing.user_id !== userId) {
    return { success: false, error: 'No podés liberar un lock de otro usuario.' };
  }
  const username = existing.username;
  db.prepare('DELETE FROM draft_edit_locks WHERE id = ?').run(existing.id);
  draftLockEmitter.emit('change', {
    type: 'lock-released',
    draftId,
    username,
  });
  return { success: true };
}

/**
 * Refreshes the expiration time of an existing draft edit lock.
 *
 * @param draftId - The draft ID.
 * @param userId - The user refreshing the lock.
 * @returns Result indicating success or an error message.
 */
export function refreshDraftEditLock(draftId: number, userId: number): { success: boolean; error?: string } {
  const existing = db.prepare('SELECT * FROM draft_edit_locks WHERE draft_id = ?').get(draftId) as DraftEditLock | undefined;
  if (!existing || existing.user_id !== userId) {
    return { success: false, error: 'No tenés un lock activo para este borrador.' };
  }
  db.prepare(`
    UPDATE draft_edit_locks
    SET expires_at = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(lockExpiresAt(), existing.id);
  return { success: true };
}

/**
 * @summary cleanupExpiredDraftLocks handler.

 * @returns number.
 */
export function cleanupExpiredDraftLocks(): number {
  const result = db.prepare(`
    DELETE FROM draft_edit_locks WHERE expires_at < datetime('now')
  `).run();
  return result.changes || 0;
}

/**
 * @summary Shape of a CollisionLock record or payload.
 */
export interface CollisionLock {
  id: number;
  resource_type: string;
  resource_id: string;
  locked_by: number;
  locked_at: string;
  expires_at: string;
  session_id: string;
  username?: string;
}

function collisionLockExpiresAt(ttlSeconds: number): string {
  return new Date(Date.now() + Math.max(1, ttlSeconds) * 1000).toISOString();
}

function cleanupExpiredCollisionLocks(): number {
  const result = db.prepare(`
    DELETE FROM collision_locks WHERE expires_at < datetime('now')
  `).run();
  return result.changes || 0;
}

/**
 * Acquires a generic collision lock for a resource.
 *
 * @param resourceType - Resource type (e.g. 'inbox_item', 'draft', 'campaign').
 * @param resourceId - Resource identifier.
 * @param userId - User acquiring the lock.
 * @param sessionId - Session identifier for heartbeat-based refresh.
 * @param ttlSeconds - Lock TTL in seconds.
 * @returns Result indicating success, the lock, or an error message.
 */
export function acquireLock(
  resourceType: string,
  resourceId: string,
  userId: number,
  sessionId: string,
  ttlSeconds: number
): { success: boolean; lock?: CollisionLock; error?: string } {
  cleanupExpiredCollisionLocks();
  const resourceTypeNorm = String(resourceType || '').trim();
  const resourceIdNorm = String(resourceId || '').trim();
  if (!resourceTypeNorm || !resourceIdNorm) {
    return { success: false, error: 'El tipo e id de recurso son obligatorios.' };
  }

  const existing = db.prepare(`
    SELECT l.*, u.username
    FROM collision_locks l
    JOIN users u ON u.id = l.locked_by
    WHERE l.resource_type = ? AND l.resource_id = ? AND l.expires_at > datetime('now')
  `).get(resourceTypeNorm, resourceIdNorm) as CollisionLock | undefined;

  if (existing && existing.locked_by !== userId) {
    return {
      success: false,
      error: `Recurso bloqueado por ${existing.username || 'otro usuario'}.`,
    };
  }

  const expiresAt = collisionLockExpiresAt(ttlSeconds);
  if (existing) {
    db.prepare(`
      UPDATE collision_locks
      SET locked_by = ?, session_id = ?, expires_at = ?, locked_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(userId, sessionId, expiresAt, existing.id);
  } else {
    db.prepare(`
      INSERT INTO collision_locks (resource_type, resource_id, locked_by, session_id, expires_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(resourceTypeNorm, resourceIdNorm, userId, sessionId, expiresAt);
  }

  const lock = db.prepare(`
    SELECT l.*, u.username
    FROM collision_locks l
    JOIN users u ON u.id = l.locked_by
    WHERE l.resource_type = ? AND l.resource_id = ?
  `).get(resourceTypeNorm, resourceIdNorm) as CollisionLock;
  emitCollisionLockEvent({
    type: 'lock-acquired',
    resourceType: resourceTypeNorm,
    resourceId: resourceIdNorm,
    userId: lock.locked_by,
    username: lock.username || '',
    expiresAt: lock.expires_at,
    sessionId,
  });
  return { success: true, lock };
}

/**
 * Releases a collision lock if owned by the user.
 *
 * @param resourceType - Resource type.
 * @param resourceId - Resource identifier.
 * @param userId - User releasing the lock.
 * @returns Result indicating success or an error message.
 */
export function releaseLock(
  resourceType: string,
  resourceId: string,
  userId: number
): { success: boolean; error?: string } {
  const resourceTypeNorm = String(resourceType || '').trim();
  const resourceIdNorm = String(resourceId || '').trim();
  const existing = db.prepare(`
    SELECT l.*, u.username
    FROM collision_locks l
    JOIN users u ON u.id = l.locked_by
    WHERE l.resource_type = ? AND l.resource_id = ? AND l.expires_at > datetime('now')
  `).get(resourceTypeNorm, resourceIdNorm) as CollisionLock | undefined;

  if (!existing) return { success: true };
  if (existing.locked_by !== userId) {
    return { success: false, error: 'No podés liberar un lock de otro usuario.' };
  }
  db.prepare('DELETE FROM collision_locks WHERE id = ?').run(existing.id);
  emitCollisionLockEvent({
    type: 'lock-released',
    resourceType: resourceTypeNorm,
    resourceId: resourceIdNorm,
    userId: existing.locked_by,
    username: existing.username || '',
  });
  return { success: true };
}

/**
 * Refreshes the expiration time of an existing collision lock.
 *
 * @param resourceType - Resource type.
 * @param resourceId - Resource identifier.
 * @param userId - User refreshing the lock.
 * @param ttlSeconds - Lock TTL in seconds.
 * @returns Result indicating success or an error message.
 */
export function refreshLock(
  resourceType: string,
  resourceId: string,
  userId: number,
  ttlSeconds: number
): { success: boolean; error?: string } {
  const resourceTypeNorm = String(resourceType || '').trim();
  const resourceIdNorm = String(resourceId || '').trim();
  const existing = db.prepare(`
    SELECT l.*, u.username
    FROM collision_locks l
    JOIN users u ON u.id = l.locked_by
    WHERE l.resource_type = ? AND l.resource_id = ? AND l.expires_at > datetime('now')
  `).get(resourceTypeNorm, resourceIdNorm) as CollisionLock | undefined;

  if (!existing || existing.locked_by !== userId) {
    return { success: false, error: 'No tenés un lock activo para este recurso.' };
  }
  const expiresAt = collisionLockExpiresAt(ttlSeconds);
  db.prepare(`
    UPDATE collision_locks
    SET expires_at = ?
    WHERE id = ?
  `).run(expiresAt, existing.id);
  emitCollisionLockEvent({
    type: 'lock-acquired',
    resourceType: resourceTypeNorm,
    resourceId: resourceIdNorm,
    userId: existing.locked_by,
    username: existing.username || '',
    expiresAt,
    sessionId: existing.session_id,
  });
  return { success: true };
}

/**
 * Refreshes all active collision locks held by a session.
 *
 * @param sessionId - Session identifier.
 * @param ttlSeconds - Lock TTL in seconds.
 * @returns Number of refreshed locks.
 */
export function refreshLocksBySession(sessionId: string, ttlSeconds: number): number {
  if (!sessionId) return 0;
  cleanupExpiredCollisionLocks();
  const expiresAt = collisionLockExpiresAt(ttlSeconds);
  const result = db.prepare(`
    UPDATE collision_locks
    SET expires_at = ?
    WHERE session_id = ? AND expires_at > datetime('now')
  `).run(expiresAt, sessionId);
  return result.changes || 0;
}

/**
 * Returns active collision locks, optionally filtered by resource types.
 *
 * @param resourceTypes - Optional array of resource types to filter.
 * @returns Array of active locks with usernames.
 */
export function getActiveLocks(resourceTypes?: string[]): CollisionLock[] {
  cleanupExpiredCollisionLocks();
  if (resourceTypes && resourceTypes.length > 0) {
    const placeholders = resourceTypes.map(() => '?').join(',');
    return db.prepare(`
      SELECT l.*, u.username
      FROM collision_locks l
      JOIN users u ON u.id = l.locked_by
      WHERE l.resource_type IN (${placeholders}) AND l.expires_at > datetime('now')
      ORDER BY l.locked_at DESC
    `).all(...resourceTypes) as CollisionLock[];
  }
  return db.prepare(`
    SELECT l.*, u.username
    FROM collision_locks l
    JOIN users u ON u.id = l.locked_by
    WHERE l.expires_at > datetime('now')
    ORDER BY l.locked_at DESC
  `).all() as CollisionLock[];
}

/**
 * Checks whether a resource is currently locked by any active user.
 *
 * @param resourceType - Resource type.
 * @param resourceId - Resource identifier.
 * @returns The active lock if present, otherwise undefined.
 */
export function isLocked(
  resourceType: string,
  resourceId: string
): CollisionLock | undefined {
  cleanupExpiredCollisionLocks();
  const row = db.prepare(`
    SELECT l.*, u.username
    FROM collision_locks l
    JOIN users u ON u.id = l.locked_by
    WHERE l.resource_type = ? AND l.resource_id = ? AND l.expires_at > datetime('now')
  `).get(String(resourceType || '').trim(), String(resourceId || '').trim()) as CollisionLock | undefined | null;
  return row || undefined;
}

/**
 * @summary Shape of a DraftCursorPosition record.
 */
export interface DraftCursorPosition {
  id: number;
  draft_id: number;
  user_id: number;
  username: string;
  cursor_range: string;
  updated_at: string;
}

/**
 * @summary Shape of a DraftFieldEdit record.
 */
export interface DraftFieldEdit {
  id: number;
  draft_id: number;
  user_id: number;
  username: string;
  field_name: string;
  value: string;
  applied_at: string;
}

const COEDITING_CURSOR_TTL_MINUTES = 60;

/**
 * Updates or inserts the cursor position for a user on a draft.
 *
 * @param draftId - Draft identifier.
 * @param userId - User identifier.
 * @param username - Username for display.
 * @param cursorRange - JSON-serializable cursor range.
 * @returns The persisted cursor position row.
 */
export function upsertCursorPosition(
  draftId: number,
  userId: number,
  username: string,
  cursorRange: { start?: number; end?: number; field?: string }
): DraftCursorPosition {
  const existing = db.prepare('SELECT * FROM draft_cursor_positions WHERE draft_id = ? AND user_id = ?').get(draftId, userId) as DraftCursorPosition | undefined;
  const rangeJson = JSON.stringify(cursorRange ?? {});
  if (existing) {
    db.prepare(`
      UPDATE draft_cursor_positions
      SET cursor_range = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(rangeJson, existing.id);
  } else {
    db.prepare(`
      INSERT INTO draft_cursor_positions (draft_id, user_id, username, cursor_range)
      VALUES (?, ?, ?, ?)
    `).run(draftId, userId, username, rangeJson);
  }
  cleanupStaleCursorPositions();
  return db.prepare('SELECT * FROM draft_cursor_positions WHERE draft_id = ? AND user_id = ?').get(draftId, userId) as DraftCursorPosition;
}

/**
 * Lists cursor positions for a draft, excluding stale entries.
 *
 * @param draftId - Draft identifier.
 * @returns Array of cursor positions with parsed cursor_range.
 */
export function listCursorPositions(draftId: number): DraftCursorPosition[] {
  cleanupStaleCursorPositions();
  return db.prepare(`
    SELECT * FROM draft_cursor_positions
    WHERE draft_id = ?
    ORDER BY updated_at DESC
  `).all(draftId) as DraftCursorPosition[];
}

/**
 * Removes cursor positions older than the configured TTL.
 *
 * @returns Number of deleted rows.
 */
export function cleanupStaleCursorPositions(): number {
  const result = db.prepare(`
    DELETE FROM draft_cursor_positions
    WHERE updated_at < datetime('now', '-${COEDITING_CURSOR_TTL_MINUTES} minutes')
  `).run();
  return result.changes || 0;
}

/**
 * Saves or updates the latest field edit for a user on a draft.
 *
 * @param draftId - Draft identifier.
 * @param userId - User identifier.
 * @param username - Username for attribution.
 * @param fieldName - Field being edited (e.g. 'content', 'title').
 * @param value - Current field value.
 * @returns The persisted field edit row.
 */
export function upsertFieldEdit(
  draftId: number,
  userId: number,
  username: string,
  fieldName: string,
  value: string
): DraftFieldEdit {
  const normalizedField = String(fieldName || '').trim();
  const existing = db.prepare('SELECT * FROM draft_field_edits WHERE draft_id = ? AND user_id = ? AND field_name = ?')
    .get(draftId, userId, normalizedField) as DraftFieldEdit | undefined;
  if (existing) {
    db.prepare(`
      UPDATE draft_field_edits
      SET value = ?, applied_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(String(value ?? ''), existing.id);
  } else {
    db.prepare(`
      INSERT INTO draft_field_edits (draft_id, user_id, username, field_name, value)
      VALUES (?, ?, ?, ?, ?)
    `).run(draftId, userId, username, normalizedField, String(value ?? ''));
  }
  cleanupStaleFieldEdits();
  return db.prepare('SELECT * FROM draft_field_edits WHERE draft_id = ? AND user_id = ? AND field_name = ?')
    .get(draftId, userId, normalizedField) as DraftFieldEdit;
}

/**
 * Returns the latest field edit per (draft, field) pair.
 *
 * @param draftId - Draft identifier.
 * @returns Array of latest field edits.
 */
export function getLatestFieldEdits(draftId: number): DraftFieldEdit[] {
  cleanupStaleFieldEdits();
  return db.prepare(`
    SELECT * FROM draft_field_edits
    WHERE draft_id = ?
    ORDER BY applied_at DESC
  `).all(draftId) as DraftFieldEdit[];
}

/**
 * Returns the latest edit for a specific draft field.
 *
 * @param draftId - Draft identifier.
 * @param fieldName - Field name.
 * @returns The latest field edit, or undefined.
 */
export function getLatestFieldEditByName(draftId: number, fieldName: string): DraftFieldEdit | undefined {
  cleanupStaleFieldEdits();
  return db.prepare(`
    SELECT * FROM draft_field_edits
    WHERE draft_id = ? AND field_name = ?
    ORDER BY applied_at DESC
    LIMIT 1
  `).get(draftId, String(fieldName || '').trim()) as DraftFieldEdit | undefined;
}

/**
 * Removes field edits older than the configured TTL.
 *
 * @returns Number of deleted rows.
 */
export function cleanupStaleFieldEdits(): number {
  const result = db.prepare(`
    DELETE FROM draft_field_edits
    WHERE applied_at < datetime('now', '-${COEDITING_CURSOR_TTL_MINUTES} minutes')
  `).run();
  return result.changes || 0;
}

/**
 * @summary Retrieve a PublicationFeedback record by identifier.

 * @param draftId - Entity identifier.
 * @returns Array of PublicationFeedback records.
 */
export function getPublicationFeedback(draftId: number): PublicationFeedback[] {
  return db.prepare(
    'SELECT * FROM publication_feedback WHERE draft_id = ? ORDER BY created_at DESC'
  ).all(draftId) as PublicationFeedback[];
}

/**
 * @summary Retrieve a AverageFeedback record by identifier.

 * @param draftId - Entity identifier.
 * @returns The requested AverageFeedback record, or undefined if not found.
 */
export function getAverageFeedback(draftId: number): number | null {
  const row = db.prepare(
    'SELECT AVG(rating) as avg FROM publication_feedback WHERE draft_id = ?'
  ).get(draftId) as { avg: number } | undefined;
  return row && row.avg !== null ? Math.round(row.avg * 10) / 10 : null;
}

/**
 * @summary Create a new PublicationFeedback record.

 * @param draftId - Entity identifier.
 * @param rating - Parameter.
 * @param comment - Parameter.
 * @param createdBy - Parameter.
 * @returns The created PublicationFeedback record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createPublicationFeedback(
  draftId: number,
  rating: number,
  comment: string,
  createdBy: string
): PublicationFeedback {
  const result = db.prepare(`
    INSERT INTO publication_feedback (draft_id, rating, comment, created_by)
    VALUES (?, ?, ?, ?)
  `).run(draftId, rating, comment || null, createdBy);
  return db.prepare('SELECT * FROM publication_feedback WHERE id = ?').get(Number(result.lastInsertRowid)) as PublicationFeedback;
}

/**
 * @summary Retrieve a LinkedInAnalytics record by identifier.

 * @param publicationId - Entity identifier.
 * @returns The requested LinkedInAnalytics record, or undefined if not found.
 */
export function getLinkedInAnalytics(publicationId: number): LinkedInAnalytic | undefined {
  return db.prepare(
    'SELECT * FROM linkedin_analytics WHERE publication_id = ? ORDER BY fetched_at DESC LIMIT 1'
  ).get(publicationId) as LinkedInAnalytic | undefined;
}

/**
 * @summary Create a new LinkedInAnalytics record.

 * @param publicationId - Entity identifier.
 * @param metrics - Parameter.
 * @returns The created LinkedInAnalytics record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createLinkedInAnalytics(
  publicationId: number,
  metrics: { likes?: number; comments?: number; shares?: number; impressions?: number; clicks?: number; rawJson?: string }
): LinkedInAnalytic {
  const result = db.prepare(`
    INSERT INTO linkedin_analytics (publication_id, likes, comments, shares, impressions, clicks, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    publicationId,
    metrics.likes ?? 0,
    metrics.comments ?? 0,
    metrics.shares ?? 0,
    metrics.impressions ?? null,
    metrics.clicks ?? null,
    metrics.rawJson ?? null
  );
  return db.prepare('SELECT * FROM linkedin_analytics WHERE id = ?').get(Number(result.lastInsertRowid)) as LinkedInAnalytic;
}

/**
 * @summary List all LinkedInApiProducts records.

 * @returns Array of AllLinkedInApiProducts records.
 */
export function getAllLinkedInApiProducts(): LinkedInApiProduct[] {
  return db.prepare('SELECT * FROM linkedin_api_products ORDER BY status, updated_at DESC').all() as LinkedInApiProduct[];
}

/**
 * @summary Retrieve a LinkedInApiProduct record by identifier.

 * @param id - Entity identifier.
 * @returns The requested LinkedInApiProduct record, or undefined if not found.
 */
export function getLinkedInApiProduct(id: number): LinkedInApiProduct | undefined {
  return db.prepare('SELECT * FROM linkedin_api_products WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as LinkedInApiProduct | undefined;
}

/**
 * @summary Create a new LinkedInApiProduct record.

 * @param productName - Parameter.
 * @param status - Parameter.
 * @param requestedAt - Parameter.
 * @param approvedAt - Parameter.
 * @param expiresAt - Parameter.
 * @param renewalUrl - Parameter.
 * @param notes - Parameter.
 * @returns The created LinkedInApiProduct record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createLinkedInApiProduct(
  productName: string,
  status: LinkedInApiProduct['status'] = 'pending',
  requestedAt?: string,
  approvedAt?: string,
  expiresAt?: string,
  renewalUrl?: string,
  notes?: string
): LinkedInApiProduct {
  const result = db.prepare(`
    INSERT INTO linkedin_api_products (product_name, status, requested_at, approved_at, expires_at, renewal_url, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(productName, status, requestedAt || null, approvedAt || null, expiresAt || null, renewalUrl || null, notes || null);
  return getLinkedInApiProduct(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing LinkedInApiProduct record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateLinkedInApiProduct(
  id: number,
  fields: {
    productName?: string;
    status?: LinkedInApiProduct['status'];
    requestedAt?: string;
    approvedAt?: string;
    expiresAt?: string;
    renewalUrl?: string;
    notes?: string;
  }
) {
  db.prepare(`
    UPDATE linkedin_api_products SET
      product_name = COALESCE(?, product_name),
      status = COALESCE(?, status),
      requested_at = COALESCE(?, requested_at),
      approved_at = COALESCE(?, approved_at),
      expires_at = COALESCE(?, expires_at),
      renewal_url = COALESCE(?, renewal_url),
      notes = COALESCE(?, notes),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.productName ?? null,
    fields.status ?? null,
    fields.requestedAt ?? null,
    fields.approvedAt ?? null,
    fields.expiresAt ?? null,
    fields.renewalUrl ?? null,
    fields.notes ?? null,
    id
  );
}

/**
 * @summary Delete a LinkedInApiProduct record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteLinkedInApiProduct(id: number) {
  db.prepare('DELETE FROM linkedin_api_products WHERE id = ?').run(id);
}

/**
 * @summary Create a new Notification record.

 * @param type - Parameter.
 * @param title - Parameter.
 * @param message - Parameter.
 * @param link - Parameter.
 * @returns The created Notification record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createNotification(type: Notification['type'], title: string, message: string, link?: string): Notification {
  // Deduplicación: si ya existe una notificación no leída idéntica en los últimos 15 min,
  // actualizamos su timestamp en lugar de crear otra.
  const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const existing = db.prepare(`
    SELECT id FROM notifications
    WHERE type = ? AND title = ? AND message = ? AND is_read = 0 AND datetime(created_at) >= datetime(?)
    ORDER BY created_at DESC LIMIT 1
  `).get(type, title, message, cutoff) as { id: number } | undefined;

  if (existing) {
    db.prepare(`
      UPDATE notifications SET created_at = CURRENT_TIMESTAMP, link = COALESCE(?, link)
      WHERE id = ?
    `).run(link || null, existing.id);
    return db.prepare('SELECT * FROM notifications WHERE id = ?').get(existing.id) as Notification;
  }

  const result = db.prepare(`
    INSERT INTO notifications (type, title, message, link)
    VALUES (?, ?, ?, ?)
  `).run(type, title, message, link || null);
  return db.prepare('SELECT * FROM notifications WHERE id = ?').get(Number(result.lastInsertRowid)) as Notification;
}

/**
 * @summary Retrieve a UnreadNotifications record by identifier.

 * @returns Array of UnreadNotifications records.
 */
export function getUnreadNotifications(): Notification[] {
  return db.prepare('SELECT * FROM notifications WHERE is_read = 0 ORDER BY created_at DESC LIMIT 20').all() as Notification[];
}

/**
 * @summary List all Notifications records.

 * @returns Array of AllNotifications records.
 */
export function getAllNotifications(): Notification[] {
  return db.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50').all() as Notification[];
}

/**
 * @summary markNotificationRead handler.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function markNotificationRead(id: number) {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(id);
}

/**
 * @summary markAllNotificationsRead handler.

 * @returns Nothing.
 */
export function markAllNotificationsRead() {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE is_read = 0').run();
}

/**
 * @summary Delete a Notification record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteNotification(id: number) {
  db.prepare('DELETE FROM notifications WHERE id = ?').run(id);
}

// === Dashboard KPIs ===

/**
 * @summary Shape of a DashboardMetrics record or payload.
 */
export interface DashboardMetrics {
  draftsTotal: number;
  draftsPending: number;
  draftsApproved: number;
  draftsPublished: number;
  draftsRejected: number;
  publicationsTotal: number;
  publicationsThisMonth: number;
  publicationsPending: number;
  publicationsSuccess: number;
  publicationsError: number;
  blogPostsTotal: number;
  linkedinAccountsActive: number;
  linkedinAccountsExpired: number;
  linkedinAccountsTotal: number;
  twitterAccountsActive: number;
  twitterAccountsExpired: number;
  twitterAccountsTotal: number;
  facebookAccountsActive: number;
  facebookAccountsExpired: number;
  facebookAccountsTotal: number;
  instagramAccountsActive: number;
  instagramAccountsExpired: number;
  instagramAccountsTotal: number;
  blueskyAccountsActive: number;
  blueskyAccountsExpired: number;
  blueskyAccountsTotal: number;
  tiktokAccountsActive: number;
  tiktokAccountsExpired: number;
  tiktokAccountsTotal: number;
  pinterestAccountsActive: number;
  pinterestAccountsExpired: number;
  pinterestAccountsTotal: number;
  googleBusinessAccountsActive: number;
  googleBusinessAccountsExpired: number;
  googleBusinessAccountsTotal: number;
  youtubeAccountsActive: number;
  youtubeAccountsExpired: number;
  youtubeAccountsTotal: number;
  whatsappAccountsActive: number;
  whatsappAccountsExpired: number;
  whatsappAccountsTotal: number;
  notificationsUnread: number;
  avgFeedbackRating: number | null;
  scheduledPending: number;
  publicationsWithMetrics: number;
  publicationsByChannel: Record<string, number>;
  recent7DaysSuccess: number;
  recent7DaysError: number;
  lastPublications: any[];
  upcomingPublications: any[];
  linkedinLikes: number;
  linkedinComments: number;
  linkedinShares: number;
  linkedinImpressions: number;
  linkedinClicks: number;
}

/**
 * Aggregates dashboard metrics across drafts, publications, and social accounts.
 *
 * @returns DashboardMetrics object with counts and recent activity.
 */
export function getDashboardMetrics(): DashboardMetrics {
  const draftsRow = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as approved,
      SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) as published,
      SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected
    FROM drafts
  `).get() as any;
  const draftsTotal = draftsRow.total;
  const draftsPending = draftsRow.pending;
  const draftsApproved = draftsRow.approved;
  const draftsPublished = draftsRow.published;
  const draftsRejected = draftsRow.rejected;

  const publicationsRow = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'success' AND strftime('%Y-%m', published_at) = strftime('%Y-%m', 'now') THEN 1 ELSE 0 END) as this_month,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success,
      SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as error,
      SUM(CASE WHEN channel = 'blog' AND status = 'success' THEN 1 ELSE 0 END) as blog_posts
    FROM publications
  `).get() as any;
  const publicationsTotal = publicationsRow.total;
  const publicationsThisMonth = publicationsRow.this_month;
  const publicationsPending = publicationsRow.pending;
  const publicationsSuccess = publicationsRow.success;
  const publicationsError = publicationsRow.error;
  const blogPostsTotal = publicationsRow.blog_posts;

  function accountCounts(table: string) {
    const row = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END) as expired
      FROM ${table}
    `).get() as any;
    return { active: row.active, expired: row.expired, total: row.total };
  }
  const linkedin = accountCounts('linkedin_accounts');
  const linkedinAccountsActive = linkedin.active;
  const linkedinAccountsExpired = linkedin.expired;
  const linkedinAccountsTotal = linkedin.total;
  const twitter = accountCounts('twitter_accounts');
  const twitterAccountsActive = twitter.active;
  const twitterAccountsExpired = twitter.expired;
  const twitterAccountsTotal = twitter.total;
  const facebook = accountCounts('facebook_accounts');
  const facebookAccountsActive = facebook.active;
  const facebookAccountsExpired = facebook.expired;
  const facebookAccountsTotal = facebook.total;
  const instagram = accountCounts('instagram_accounts');
  const instagramAccountsActive = instagram.active;
  const instagramAccountsExpired = instagram.expired;
  const instagramAccountsTotal = instagram.total;
  const bluesky = accountCounts('bluesky_accounts');
  const blueskyAccountsActive = bluesky.active;
  const blueskyAccountsExpired = bluesky.expired;
  const blueskyAccountsTotal = bluesky.total;
  const tiktok = accountCounts('tiktok_accounts');
  const tiktokAccountsActive = tiktok.active;
  const tiktokAccountsExpired = tiktok.expired;
  const tiktokAccountsTotal = tiktok.total;
  const pinterest = accountCounts('pinterest_accounts');
  const pinterestAccountsActive = pinterest.active;
  const pinterestAccountsExpired = pinterest.expired;
  const pinterestAccountsTotal = pinterest.total;
  const googleBusiness = accountCounts('google_business_accounts');
  const googleBusinessAccountsActive = googleBusiness.active;
  const googleBusinessAccountsExpired = googleBusiness.expired;
  const googleBusinessAccountsTotal = googleBusiness.total;
  const youtube = accountCounts('youtube_accounts');
  const youtubeAccountsActive = youtube.active;
  const youtubeAccountsExpired = youtube.expired;
  const youtubeAccountsTotal = youtube.total;
  const whatsapp = accountCounts('whatsapp_accounts');
  const whatsappAccountsActive = whatsapp.active;
  const whatsappAccountsExpired = whatsapp.expired;
  const whatsappAccountsTotal = whatsapp.total;

  const notificationsUnread = (db.prepare('SELECT COUNT(*) as c FROM notifications WHERE is_read = 0').get() as any).c;

  const avgRow = db.prepare('SELECT AVG(rating) as avg FROM publication_feedback').get() as any;
  const avgFeedbackRating = avgRow.avg ? Math.round(Number(avgRow.avg) * 10) / 10 : null;

  const scheduledPending = (db.prepare("SELECT COUNT(*) as c FROM publications WHERE status = 'pending' AND scheduled_at IS NOT NULL AND scheduled_at > datetime('now')").get() as any).c;
  const publicationsWithMetrics = (db.prepare(`
    SELECT COUNT(DISTINCT publication_id) as c
    FROM linkedin_analytics
    WHERE publication_id IN (SELECT id FROM publications WHERE channel != 'blog' AND status = 'success')
  `).get() as any).c;

  const publicationsByChannelRows = db.prepare(`
    SELECT channel, COUNT(*) as c
    FROM publications
    WHERE status = 'success'
    GROUP BY channel
  `).all() as any[];
  const publicationsByChannel: Record<string, number> = {};
  for (const row of publicationsByChannelRows) {
    publicationsByChannel[row.channel] = row.c;
  }

  const recent7DaysRow = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success,
      SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as error
    FROM publications
    WHERE published_at >= datetime('now', '-7 days')
  `).get() as any;
  const recent7DaysSuccess = recent7DaysRow.success;
  const recent7DaysError = recent7DaysRow.error;

  const linkedinMetricsRow = db.prepare(`
    SELECT
      COALESCE(SUM(likes), 0) as likes,
      COALESCE(SUM(comments), 0) as comments,
      COALESCE(SUM(shares), 0) as shares,
      COALESCE(SUM(impressions), 0) as impressions,
      COALESCE(SUM(clicks), 0) as clicks
    FROM linkedin_analytics
    WHERE publication_id IN (
      SELECT id FROM publications
      WHERE channel IN ('linkedin_personal', 'linkedin_page', 'linkedin_community')
        AND status = 'success'
        AND strftime('%Y-%m', published_at) = strftime('%Y-%m', 'now')
    )
  `).get() as any;

  const lastPublications = db.prepare(`
    SELECT p.*, d.title as draft_title
    FROM publications p
    LEFT JOIN drafts d ON p.draft_id = d.id
    ORDER BY p.created_at DESC
    LIMIT 5
  `).all();

  const upcomingPublications = db.prepare(`
    SELECT p.*, d.title as draft_title
    FROM publications p
    LEFT JOIN drafts d ON p.draft_id = d.id
    WHERE p.status = 'pending' AND p.scheduled_at IS NOT NULL AND p.scheduled_at > datetime('now')
    ORDER BY p.scheduled_at ASC
    LIMIT 5
  `).all();

  return {
    draftsTotal,
    draftsPending,
    draftsApproved,
    draftsPublished,
    draftsRejected,
    publicationsTotal,
    publicationsThisMonth,
    publicationsPending,
    publicationsSuccess,
    publicationsError,
    blogPostsTotal,
    linkedinAccountsActive,
    linkedinAccountsExpired,
    linkedinAccountsTotal,
    twitterAccountsActive,
    twitterAccountsExpired,
    twitterAccountsTotal,
    facebookAccountsActive,
    facebookAccountsExpired,
    facebookAccountsTotal,
    instagramAccountsActive,
    instagramAccountsExpired,
    instagramAccountsTotal,
    blueskyAccountsActive,
    blueskyAccountsExpired,
    blueskyAccountsTotal,
    tiktokAccountsActive,
    tiktokAccountsExpired,
    tiktokAccountsTotal,
    pinterestAccountsActive,
    pinterestAccountsExpired,
    pinterestAccountsTotal,
    googleBusinessAccountsActive,
    googleBusinessAccountsExpired,
    googleBusinessAccountsTotal,
    youtubeAccountsActive,
    youtubeAccountsExpired,
    youtubeAccountsTotal,
    whatsappAccountsActive,
    whatsappAccountsExpired,
    whatsappAccountsTotal,
    notificationsUnread,
    avgFeedbackRating,
    scheduledPending,
    publicationsWithMetrics,
    publicationsByChannel,
    recent7DaysSuccess,
    recent7DaysError,
    lastPublications,
    upcomingPublications,
    linkedinLikes: Number(linkedinMetricsRow?.likes || 0),
    linkedinComments: Number(linkedinMetricsRow?.comments || 0),
    linkedinShares: Number(linkedinMetricsRow?.shares || 0),
    linkedinImpressions: Number(linkedinMetricsRow?.impressions || 0),
    linkedinClicks: Number(linkedinMetricsRow?.clicks || 0),
  };
}

// === Email settings & subscriptions ===

/**
 * @summary Shape of a EmailSettings record or payload.
 */
export interface EmailSettings {
  id: number;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_pass: string;
  smtp_secure: number;
  from_address: string;
  from_name: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a EmailSubscription record or payload.
 */
export interface EmailSubscription {
  id: number;
  email: string;
  name: string | null;
  events: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a ScheduledReport record or payload.
 */
export interface ScheduledReport {
  id: number;
  report_type: 'daily' | 'weekly' | 'narrative';
  enabled: number;
  hour: number;
  day_of_week: number | null;
  subject: string;
  last_sent_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Constant/value definition for EMAIL_EVENTS.
 */
export const EMAIL_EVENTS = [
  { value: 'generation_completed', label: 'Generación completada' },
  { value: 'generation_failed', label: 'Generación fallida' },
  { value: 'scheduled_publish_success', label: 'Publicación agendada exitosa' },
  { value: 'scheduled_publish_failed', label: 'Publicación agendada fallida' },
  { value: 'daily_digest', label: 'Resumen diario' },
  { value: 'weekly_report', label: 'Reporte semanal' },
  { value: 'client_approval', label: 'Aprobación / feedback de cliente' },
];

/**
 * @summary Retrieve a EmailSettings record by identifier.

 * @returns The requested EmailSettings record, or undefined if not found.
 */
export function getEmailSettings(): EmailSettings | undefined {
  return decryptEmailSettings(db.prepare('SELECT * FROM email_settings ORDER BY id DESC LIMIT 1').get() as EmailSettings | undefined);
}

/**
 * @summary saveEmailSettings handler.

 * @param fields - Partial fields to update.
 * @returns EmailSettings.
 */
export function saveEmailSettings(fields: {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpSecure: boolean;
  fromAddress: string;
  fromName: string;
  enabled: boolean;
}): EmailSettings {
  const existing = getEmailSettings();
  if (existing) {
    db.prepare(`
      UPDATE email_settings SET
        smtp_host = ?, smtp_port = ?, smtp_user = ?, smtp_pass = ?,
        smtp_secure = ?, from_address = ?, from_name = ?, enabled = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      fields.smtpHost, fields.smtpPort, fields.smtpUser, encryptSecret(fields.smtpPass),
      fields.smtpSecure ? 1 : 0, fields.fromAddress, fields.fromName, fields.enabled ? 1 : 0, existing.id
    );
    return getEmailSettings()!;
  }
  const result = db.prepare(`
    INSERT INTO email_settings (smtp_host, smtp_port, smtp_user, smtp_pass, smtp_secure, from_address, from_name, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.smtpHost, fields.smtpPort, fields.smtpUser, encryptSecret(fields.smtpPass),
    fields.smtpSecure ? 1 : 0, fields.fromAddress, fields.fromName, fields.enabled ? 1 : 0
  );
  return getEmailSettingsById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a EmailSettingsById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested EmailSettingsById record, or undefined if not found.
 */
export function getEmailSettingsById(id: number): EmailSettings | undefined {
  return decryptEmailSettings(db.prepare('SELECT * FROM email_settings WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as EmailSettings | undefined);
}

/**
 * @summary List all EmailSubscriptions records.

 * @returns Array of AllEmailSubscriptions records.
 */
export function getAllEmailSubscriptions(): EmailSubscription[] {
  return db.prepare('SELECT * FROM email_subscriptions ORDER BY created_at DESC').all() as EmailSubscription[];
}

/**
 * @summary Retrieve a EmailSubscriptionsForEvent record by identifier.

 * @param event - Parameter.
 * @returns Array of EmailSubscriptionsForEvent records.
 */
export function getEmailSubscriptionsForEvent(event: string): EmailSubscription[] {
  return db.prepare("SELECT * FROM email_subscriptions WHERE enabled = 1 AND (events = '[]' OR events LIKE ?)").all(`%"${event}"%`) as EmailSubscription[];
}

/**
 * @summary Retrieve a EmailSubscriptionById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested EmailSubscriptionById record, or undefined if not found.
 */
export function getEmailSubscriptionById(id: number): EmailSubscription | undefined {
  return db.prepare('SELECT * FROM email_subscriptions WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as EmailSubscription | undefined;
}

/**
 * @summary Create a new EmailSubscription record.

 * @param email - Email value.
 * @param name - Parameter.
 * @param events - Parameter.
 * @returns The created EmailSubscription record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createEmailSubscription(email: string, name: string, events: string[]): EmailSubscription {
  const result = db.prepare(`
    INSERT INTO email_subscriptions (email, name, events, enabled)
    VALUES (?, ?, ?, 1)
  `).run(email, name || null, JSON.stringify(events));
  return getEmailSubscriptionById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing EmailSubscription record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateEmailSubscription(id: number, fields: { email?: string; name?: string; events?: string[]; enabled?: boolean }) {
  db.prepare(`
    UPDATE email_subscriptions SET
      email = COALESCE(?, email),
      name = COALESCE(?, name),
      events = COALESCE(?, events),
      enabled = COALESCE(?, enabled),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.email ?? null,
    fields.name ?? null,
    fields.events !== undefined ? JSON.stringify(fields.events) : null,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : null,
    id
  );
}

/**
 * @summary Delete a EmailSubscription record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteEmailSubscription(id: number) {
  db.prepare('DELETE FROM email_subscriptions WHERE id = ?').run(id);
}

// ---------------------------------------------------------------------------
// CW-144: ABM de responsables por area de lead (tabla lead_responsibles).
// `areas` es un JSON array de ids de LEAD_AREAS (src/crm/canonical.ts).
// ---------------------------------------------------------------------------

/** @summary Shape of a LeadResponsible record. */
export interface LeadResponsible {
  id: number;
  tenant_id: string;
  name: string;
  email: string;
  /** JSON array string of area ids (see LEAD_AREAS in crm/canonical.ts). */
  areas: string;
  active: number;
  created_at: string;
  updated_at: string;
}

/** @summary Input for creating/updating a LeadResponsible. */
export interface LeadResponsibleInput {
  name: string;
  email: string;
  areas: string[];
  active?: boolean;
}

/** Parsed areas of a record (never throws: invalid JSON -> []). */
export function leadResponsibleAreas(row: LeadResponsible): string[] {
  try {
    const parsed = JSON.parse(row.areas || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * @summary Lista los responsables de un tenant (todos, activos e inactivos).
 * @param tenantId - Tenant scope; default '' (row global / owner).
 */
export function getAllLeadResponsibles(tenantId = ''): LeadResponsible[] {
  return db.prepare('SELECT * FROM lead_responsibles WHERE tenant_id = ? ORDER BY created_at DESC').all(tenantId) as LeadResponsible[];
}

/**
 * @summary Retrieve a LeadResponsible record by identifier.
 * @param id - Entity identifier.
 * @returns The requested record, or undefined if not found.
 */
export function getLeadResponsibleById(id: number): LeadResponsible | undefined {
  return db.prepare('SELECT * FROM lead_responsibles WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as LeadResponsible | undefined;
}

/**
 * @summary Create a new LeadResponsible record.
 * @param tenantId - Tenant scope; default ''.
 * @param input - name/email/areas/active.
 * @returns The created record.
 */
export function createLeadResponsible(tenantId: string, input: LeadResponsibleInput): LeadResponsible {
  const result = db.prepare(`
    INSERT INTO lead_responsibles (tenant_id, name, email, areas, active)
    VALUES (?, ?, ?, ?, ?)
  `).run(tenantId, input.name, input.email, JSON.stringify(input.areas), input.active === false ? 0 : 1);
  return getLeadResponsibleById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing LeadResponsible record.
 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 */
export function updateLeadResponsible(id: number, fields: Partial<LeadResponsibleInput>) {
  db.prepare(`
    UPDATE lead_responsibles SET
      name = COALESCE(?, name),
      email = COALESCE(?, email),
      areas = COALESCE(?, areas),
      active = COALESCE(?, active),
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.email ?? null,
    fields.areas !== undefined ? JSON.stringify(fields.areas) : null,
    fields.active !== undefined ? (fields.active ? 1 : 0) : null,
    id
  );
}

/**
 * @summary Delete a LeadResponsible record.
 * @param id - Entity identifier.
 */
export function deleteLeadResponsible(id: number) {
  db.prepare('DELETE FROM lead_responsibles WHERE id = ?').run(id);
}

/**
 * @summary Responsables ACTIVOS de un tenant que cubren el area dada.
 * @description Filtra en memoria el JSON array de areas: solo responsables
 * con active = 1 cuya lista de areas contiene `area`. Base del enrutado
 * CW-144 (sin responsables del area, el caller cae en la cadena global).
 * @param area - Area id (LEAD_AREAS).
 * @param tenantId - Tenant scope; default ''.
 */
export function getActiveLeadResponsiblesForArea(area: string, tenantId = ''): LeadResponsible[] {
  const rows = db.prepare('SELECT * FROM lead_responsibles WHERE tenant_id = ? AND active = 1').all(tenantId) as LeadResponsible[];
  return rows.filter((r) => leadResponsibleAreas(r).includes(area));
}

/**
 * @summary List all ScheduledReports records.

 * @returns Array of AllScheduledReports records.
 */
export function getAllScheduledReports(): ScheduledReport[] {
  return db.prepare('SELECT * FROM scheduled_reports ORDER BY report_type').all() as ScheduledReport[];
}

/**
 * @summary Retrieve a ScheduledReportById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ScheduledReportById record, or undefined if not found.
 */
export function getScheduledReportById(id: number): ScheduledReport | undefined {
  return db.prepare('SELECT * FROM scheduled_reports WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ScheduledReport | undefined;
}

/**
 * @summary upsertScheduledReport handler.

 * @param fields - Partial fields to update.
 * @returns ScheduledReport.
 */
export function upsertScheduledReport(fields: { reportType: 'daily' | 'weekly' | 'narrative'; enabled: boolean; hour: number; dayOfWeek?: number; subject: string }): ScheduledReport {
  const existing = db.prepare('SELECT id FROM scheduled_reports WHERE report_type = ?').get(fields.reportType) as { id: number } | undefined;
  if (existing) {
    db.prepare(`
      UPDATE scheduled_reports SET enabled = ?, hour = ?, day_of_week = ?, subject = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(fields.enabled ? 1 : 0, fields.hour, fields.dayOfWeek ?? null, fields.subject, existing.id);
    return getScheduledReportById(existing.id)!;
  }
  const result = db.prepare(`
    INSERT INTO scheduled_reports (report_type, enabled, hour, day_of_week, subject)
    VALUES (?, ?, ?, ?, ?)
  `).run(fields.reportType, fields.enabled ? 1 : 0, fields.hour, fields.dayOfWeek ?? null, fields.subject);
  return getScheduledReportById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing ScheduledReportLastSent record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateScheduledReportLastSent(id: number) {
  db.prepare('UPDATE scheduled_reports SET last_sent_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
}

// === Agent tasks ===

/**
 * @summary Create a new AgentTask record.

 * @param userId - Entity identifier.
 * @param taskType - Parameter.
 * @param title - Parameter.
 * @param prompt - Parameter.
 * @param params - Parameter.
 * @returns The created AgentTask record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createAgentTask(
  userId: number,
  taskType: AgentTask['task_type'],
  title: string,
  prompt: string,
  params: Record<string, any> = {}
): AgentTask {
  const result = db.prepare(`
    INSERT INTO agent_tasks (user_id, task_type, title, prompt, params, status)
    VALUES (?, ?, ?, ?, ?, 'pending')
  `).run(userId, taskType, title, prompt, JSON.stringify(params));
  return getAgentTask(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AgentTask record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AgentTask record, or undefined if not found.
 */
export function getAgentTask(id: number): AgentTask | undefined {
  return db.prepare('SELECT * FROM agent_tasks WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as AgentTask | undefined;
}

/**
 * @summary List AgentTasks records.

 * @param userId - Entity identifier.
 * @param limit = 50 - Maximum number of records.
 * @returns AgentTask[].
 */
export function listAgentTasks(userId?: number, limit = 50): AgentTask[] {
  if (userId !== undefined) {
    return db.prepare('SELECT * FROM agent_tasks WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(userId, limit) as AgentTask[];
  }
  return db.prepare('SELECT * FROM agent_tasks ORDER BY created_at DESC LIMIT ?').all(limit) as AgentTask[];
}

/**
 * @summary Update an existing AgentTask record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAgentTask(
  id: number,
  fields: {
    status?: AgentTask['status'];
    result?: string;
    logs?: string;
    approved?: boolean;
    errorMessage?: string | null;
  }
) {
  const errorMessage = fields.status === 'completed' ? null : (fields.errorMessage ?? undefined);
  db.prepare(`
    UPDATE agent_tasks SET
      status = COALESCE(?, status),
      result = COALESCE(?, result),
      logs = COALESCE(?, logs),
      approved = COALESCE(?, approved),
      error_message = COALESCE(?, error_message),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.status ?? null,
    fields.result ?? null,
    fields.logs ?? null,
    fields.approved !== undefined ? (fields.approved ? 1 : 0) : null,
    errorMessage ?? null,
    id
  );
}

/**
 * @summary Delete a AgentTask record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAgentTask(id: number) {
  db.prepare('DELETE FROM agent_tasks WHERE id = ?').run(id);
}

// === Memoria vectorial ===

/**
 * @summary Shape of a TwitterAccount record or payload.
 */
export interface TwitterAccount {
  id: number;
  account_type: 'personal';
  name: string;
  username: string | null;
  access_token: string;
  refresh_token: string | null;
  expires_at: string | null;
  status: 'active' | 'inactive' | 'expired';
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a FacebookAccount record or payload.
 */
export interface FacebookAccount {
  id: number;
  name: string;
  page_id: string | null;
  page_access_token: string | null;
  user_access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  scopes: string | null;
  metadata: string;
  status: 'active' | 'inactive' | 'expired';
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a InstagramAccount record or payload.
 */
export interface InstagramAccount {
  id: number;
  name: string;
  instagram_id: string | null;
  page_id: string | null;
  access_token: string | null;
  metadata: string;
  status: 'active' | 'inactive' | 'expired';
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a BlueskyAccount record or payload.
 */
export interface BlueskyAccount {
  id: number;
  handle: string;
  app_password: string | null;
  access_token: string | null;
  did: string | null;
  service: string;
  status: 'active' | 'inactive' | 'expired';
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a TiktokAccount record or payload.
 */
export interface TiktokAccount {
  id: number;
  name: string;
  open_id: string | null;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  scopes: string | null;
  metadata: string;
  status: 'active' | 'inactive' | 'expired';
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a PinterestAccount record or payload.
 */
export interface PinterestAccount {
  id: number;
  name: string;
  board_id: string | null;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  scopes: string | null;
  metadata: string;
  status: 'active' | 'inactive' | 'expired';
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a GoogleBusinessAccount record or payload.
 */
export interface GoogleBusinessAccount {
  id: number;
  name: string;
  location_id: string | null;
  account_email: string | null;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  scopes: string | null;
  metadata: string;
  status: 'active' | 'inactive' | 'expired';
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a YouTubeAccount record or payload.
 */
export interface YouTubeAccount {
  id: number;
  name: string;
  channel_id: string | null;
  channel_title: string | null;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  scopes: string | null;
  status: 'active' | 'inactive' | 'expired';
  profile_url: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a ThreadsAccount record or payload.
 */
export interface ThreadsAccount {
  id: number;
  name: string;
  username: string | null;
  threads_id: string | null;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  scopes: string | null;
  status: 'active' | 'inactive' | 'expired';
  profile_url: string | null;
  metadata: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a MastodonAccount record or payload.
 */
export interface MastodonAccount {
  id: number;
  name: string;
  username: string | null;
  instance_url: string;
  access_token: string | null;
  client_id: string | null;
  client_secret: string | null;
  scopes: string | null;
  status: 'active' | 'inactive' | 'expired';
  profile_url: string | null;
  metadata: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a RedditAccount record or payload.
 */
export interface RedditAccount {
  id: number;
  name: string;
  username: string | null;
  client_id: string;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  scopes: string | null;
  status: 'active' | 'inactive' | 'expired';
  profile_url: string | null;
  metadata: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a TwitchAccount record or payload.
 */
export interface TwitchAccount {
  id: number;
  name: string;
  client_id: string | null;
  client_secret: string | null;
  access_token: string | null;
  refresh_token: string | null;
  broadcaster_id: string | null;
  login: string | null;
  scopes: string | null;
  status: 'active' | 'inactive' | 'expired';
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a WhatsAppAccount record or payload.
 */
export interface WhatsAppAccount {
  id: number;
  name: string;
  phone_number_id: string;
  business_account_id: string | null;
  access_token: string;
  status: 'active' | 'inactive' | 'expired';
  profile_url: string | null;
  metadata: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a TelegramAccount record or payload.
 */
export interface TelegramAccount {
  id: number;
  name: string;
  bot_token: string | null;
  chat_id: string;
  username: string | null;
  status: 'active' | 'inactive' | 'expired';
  metadata: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a GoogleBusinessReview record or payload.
 */
export interface GoogleBusinessReview {
  id: number;
  account_id: number;
  external_review_id: string;
  author_name: string | null;
  author_photo_url: string | null;
  rating: number | null;
  comment: string | null;
  reply_text: string | null;
  replied_at: string | null;
  review_date: string | null;
  status: 'active' | 'archived';
  raw_json: string;
  fetched_at: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a ReviewStatus record or payload.
 */
export type ReviewStatus = 'active' | 'replied' | 'ignored' | 'archived';

/**
 * @summary Shape of a ReviewFilters record or payload.
 */
export interface ReviewFilters {
  channel?: string;
  accountId?: number;
  status?: ReviewStatus | ReviewStatus[];
  rating?: number | number[];
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

/**
 * @summary Shape of a Review record or payload.
 */
export interface Review {
  id: number;
  channel: string;
  account_id: number;
  external_review_id: string;
  author_name: string | null;
  author_photo_url: string | null;
  rating: number | null;
  comment: string | null;
  reply_text: string | null;
  replied_at: string | null;
  review_date: string | null;
  status: ReviewStatus;
  raw_json: string;
  fetched_at: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a MemoryVector record or payload.
 */
export interface MemoryVector {
  id: number;
  source: string;
  content: string;
  embedding: string;
  metadata: string;
  tenant_id: string | null;
  created_at: string;
}

/**
 * @summary Create a new MemoryVector record.

 * @param source - Parameter.
 * @param content - Parameter.
 * @param embedding - Parameter.
 * @param metadata - Parameter.
 * @param tenantId - Tenant scope of the entry (null = owner/background scope,
 *   stored as the 'default' tenant per the S1 migration convention).
 * @returns The created MemoryVector record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createMemoryVector(source: string, content: string, embedding: number[], metadata: Record<string, any> = {}, tenantId: string | null = null): MemoryVector {
  const result = db.prepare(`
    INSERT INTO memory_vectors (source, content, embedding, metadata, tenant_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(source, content, JSON.stringify(embedding), JSON.stringify(metadata), tenantId ?? 'default');
  return getMemoryVector(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a MemoryVector record by identifier.

 * @param id - Entity identifier.
 * @returns The requested MemoryVector record, or undefined if not found.
 */
export function getMemoryVector(id: number): MemoryVector | undefined {
  return db.prepare('SELECT * FROM memory_vectors WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as MemoryVector | undefined;
}

// === Twitter accounts ===

/**
 * @summary List all TwitterAccounts records.

 * @returns Array of AllTwitterAccounts records.
 */
export function getAllTwitterAccounts(): TwitterAccount[] {
  return (db.prepare('SELECT * FROM twitter_accounts ORDER BY name').all() as TwitterAccount[]).map(decryptTwitterAccount);
}

/**
 * @summary Retrieve a TwitterAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested TwitterAccountById record, or undefined if not found.
 */
export function getTwitterAccountById(id: number): TwitterAccount | undefined {
  return decryptTwitterAccount(db.prepare('SELECT * FROM twitter_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as TwitterAccount | undefined);
}

/**
 * @summary Create a new TwitterAccount record.

 * @param name - Parameter.
 * @param username - Username value.
 * @param accessToken - Parameter.
 * @param refreshToken - Parameter.
 * @param expiresAt - Parameter.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created TwitterAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createTwitterAccount(
  name: string,
  username: string,
  accessToken: string,
  refreshToken?: string,
  expiresAt?: string,
  skipLimitCheck?: boolean
): TwitterAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO twitter_accounts (name, username, access_token, refresh_token, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(name, username, encryptSecret(accessToken), encryptSecret(refreshToken), expiresAt || null);
  return getTwitterAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing TwitterAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateTwitterAccount(id: number, fields: { name?: string; username?: string; accessToken?: string; refreshToken?: string | null; expiresAt?: string | null; status?: TwitterAccount['status'] }) {
  db.prepare(`
    UPDATE twitter_accounts SET
      name = COALESCE(?, name),
      username = COALESCE(?, username),
      access_token = COALESCE(?, access_token),
      refresh_token = COALESCE(?, refresh_token),
      expires_at = COALESCE(?, expires_at),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.username ?? null,
    fields.accessToken !== undefined ? encryptSecret(fields.accessToken) : null,
    fields.refreshToken !== undefined ? encryptSecret(fields.refreshToken) : null,
    fields.expiresAt ?? null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a TwitterAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteTwitterAccount(id: number) {
  db.prepare('DELETE FROM twitter_accounts WHERE id = ?').run(id);
}

/**
 * @summary List MemoryVectors records.

 * @param source - Parameter.
 * @param limit = 100 - Maximum number of records.
 * @returns MemoryVector[].
 */
export function listMemoryVectors(source?: string, limit = 100, tenantId?: string | null): MemoryVector[] {
  if (tenantId) {
    if (source) {
      return db.prepare('SELECT * FROM memory_vectors WHERE source = ? AND tenant_id = ? ORDER BY created_at DESC LIMIT ?').all(source, tenantId, limit) as MemoryVector[];
    }
    return db.prepare('SELECT * FROM memory_vectors WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?').all(tenantId, limit) as MemoryVector[];
  }
  if (source) {
    return db.prepare('SELECT * FROM memory_vectors WHERE source = ? ORDER BY created_at DESC LIMIT ?').all(source, limit) as MemoryVector[];
  }
  return db.prepare('SELECT * FROM memory_vectors ORDER BY created_at DESC LIMIT ?').all(limit) as MemoryVector[];
}

/**
 * @summary Delete a MemoryVector record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteMemoryVector(id: number) {
  db.prepare('DELETE FROM memory_vectors WHERE id = ?').run(id);
}

// === Facebook accounts ===

/**
 * @summary List all FacebookAccounts records.

 * @returns Array of AllFacebookAccounts records.
 */
export function getAllFacebookAccounts(): FacebookAccount[] {
  return (db.prepare('SELECT * FROM facebook_accounts ORDER BY name').all() as FacebookAccount[]).map(decryptFacebookAccount);
}

/**
 * @summary Retrieve a FacebookAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested FacebookAccountById record, or undefined if not found.
 */
export function getFacebookAccountById(id: number): FacebookAccount | undefined {
  return decryptFacebookAccount(db.prepare('SELECT * FROM facebook_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as FacebookAccount | undefined);
}

/**
 * @summary Create a new FacebookAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created FacebookAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createFacebookAccount(
  fields: {
    name: string;
    pageId?: string;
    pageAccessToken?: string;
    userAccessToken?: string;
    refreshToken?: string;
    expiresAt?: string;
    scopes?: string;
    metadata?: Record<string, any>;
    status?: FacebookAccount['status'];
  },
  skipLimitCheck?: boolean
): FacebookAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO facebook_accounts (name, page_id, page_access_token, user_access_token, refresh_token, expires_at, scopes, metadata, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.pageId || null,
    encryptSecret(fields.pageAccessToken),
    encryptSecret(fields.userAccessToken),
    encryptSecret(fields.refreshToken),
    fields.expiresAt || null,
    fields.scopes || null,
    JSON.stringify(fields.metadata || {}),
    fields.status || 'active'
  );
  return getFacebookAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing FacebookAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateFacebookAccount(id: number, fields: Partial<Omit<FacebookAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getFacebookAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE facebook_accounts SET
      name = COALESCE(?, name),
      page_id = COALESCE(?, page_id),
      page_access_token = COALESCE(?, page_access_token),
      user_access_token = COALESCE(?, user_access_token),
      refresh_token = COALESCE(?, refresh_token),
      expires_at = COALESCE(?, expires_at),
      scopes = COALESCE(?, scopes),
      metadata = COALESCE(?, metadata),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.page_id ?? null,
    fields.page_access_token !== undefined ? encryptSecret(fields.page_access_token) : null,
    fields.user_access_token !== undefined ? encryptSecret(fields.user_access_token) : null,
    fields.refresh_token !== undefined ? encryptSecret(fields.refresh_token) : null,
    fields.expires_at ?? null,
    fields.scopes ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a FacebookAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteFacebookAccount(id: number) {
  db.prepare('DELETE FROM facebook_accounts WHERE id = ?').run(id);
}

// === Instagram accounts ===

/**
 * @summary List all InstagramAccounts records.

 * @returns Array of AllInstagramAccounts records.
 */
export function getAllInstagramAccounts(): InstagramAccount[] {
  return (db.prepare('SELECT * FROM instagram_accounts ORDER BY name').all() as InstagramAccount[]).map(decryptInstagramAccount);
}

/**
 * @summary Retrieve a InstagramAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested InstagramAccountById record, or undefined if not found.
 */
export function getInstagramAccountById(id: number): InstagramAccount | undefined {
  return decryptInstagramAccount(db.prepare('SELECT * FROM instagram_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as InstagramAccount | undefined);
}

/**
 * @summary Create a new InstagramAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created InstagramAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createInstagramAccount(
  fields: {
    name: string;
    instagramId?: string;
    pageId?: string;
    accessToken?: string;
    metadata?: Record<string, any>;
    status?: InstagramAccount['status'];
  },
  skipLimitCheck?: boolean
): InstagramAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO instagram_accounts (name, instagram_id, page_id, access_token, metadata, status)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.instagramId || null,
    fields.pageId || null,
    encryptSecret(fields.accessToken),
    JSON.stringify(fields.metadata || {}),
    fields.status || 'active'
  );
  return getInstagramAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing InstagramAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateInstagramAccount(id: number, fields: Partial<Omit<InstagramAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getInstagramAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE instagram_accounts SET
      name = COALESCE(?, name),
      instagram_id = COALESCE(?, instagram_id),
      page_id = COALESCE(?, page_id),
      access_token = COALESCE(?, access_token),
      metadata = COALESCE(?, metadata),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.instagram_id ?? null,
    fields.page_id ?? null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a InstagramAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteInstagramAccount(id: number) {
  db.prepare('DELETE FROM instagram_accounts WHERE id = ?').run(id);
}

// === Bluesky accounts ===

/**
 * @summary List all BlueskyAccounts records.

 * @returns Array of AllBlueskyAccounts records.
 */
export function getAllBlueskyAccounts(): BlueskyAccount[] {
  return (db.prepare('SELECT * FROM bluesky_accounts ORDER BY handle').all() as BlueskyAccount[]).map(decryptBlueskyAccount);
}

/**
 * @summary Retrieve a BlueskyAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested BlueskyAccountById record, or undefined if not found.
 */
export function getBlueskyAccountById(id: number): BlueskyAccount | undefined {
  return decryptBlueskyAccount(db.prepare('SELECT * FROM bluesky_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as BlueskyAccount | undefined);
}

/**
 * @summary Create a new BlueskyAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created BlueskyAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createBlueskyAccount(
  fields: {
    handle: string;
    appPassword?: string;
    accessToken?: string;
    did?: string;
    service?: string;
    status?: BlueskyAccount['status'];
  },
  skipLimitCheck?: boolean
): BlueskyAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO bluesky_accounts (handle, app_password, access_token, did, service, status)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    fields.handle,
    encryptSecret(fields.appPassword),
    encryptSecret(fields.accessToken),
    fields.did || null,
    fields.service || 'bsky.social',
    fields.status || 'active'
  );
  return getBlueskyAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing BlueskyAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateBlueskyAccount(id: number, fields: Partial<Omit<BlueskyAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getBlueskyAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE bluesky_accounts SET
      handle = COALESCE(?, handle),
      app_password = COALESCE(?, app_password),
      access_token = COALESCE(?, access_token),
      did = COALESCE(?, did),
      service = COALESCE(?, service),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.handle ?? null,
    fields.app_password !== undefined ? encryptSecret(fields.app_password) : null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.did ?? null,
    fields.service ?? null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a BlueskyAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteBlueskyAccount(id: number) {
  db.prepare('DELETE FROM bluesky_accounts WHERE id = ?').run(id);
}

// === TikTok accounts ===

/**
 * @summary List all TiktokAccounts records.

 * @returns Array of AllTiktokAccounts records.
 */
export function getAllTiktokAccounts(): TiktokAccount[] {
  return (db.prepare('SELECT * FROM tiktok_accounts ORDER BY name').all() as TiktokAccount[]).map(decryptTiktokAccount);
}

/**
 * @summary Retrieve a TiktokAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested TiktokAccountById record, or undefined if not found.
 */
export function getTiktokAccountById(id: number): TiktokAccount | undefined {
  return decryptTiktokAccount(db.prepare('SELECT * FROM tiktok_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as TiktokAccount | undefined);
}

/**
 * @summary Create a new TiktokAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created TiktokAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createTiktokAccount(
  fields: {
    name: string;
    openId?: string;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: string;
    scopes?: string;
    metadata?: Record<string, any>;
    status?: TiktokAccount['status'];
  },
  skipLimitCheck?: boolean
): TiktokAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO tiktok_accounts (name, open_id, access_token, refresh_token, expires_at, scopes, metadata, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.openId || null,
    encryptSecret(fields.accessToken),
    encryptSecret(fields.refreshToken),
    fields.expiresAt || null,
    fields.scopes || null,
    JSON.stringify(fields.metadata || {}),
    fields.status || 'active'
  );
  return getTiktokAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing TiktokAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateTiktokAccount(id: number, fields: Partial<Omit<TiktokAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getTiktokAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE tiktok_accounts SET
      name = COALESCE(?, name),
      open_id = COALESCE(?, open_id),
      access_token = COALESCE(?, access_token),
      refresh_token = COALESCE(?, refresh_token),
      expires_at = COALESCE(?, expires_at),
      scopes = COALESCE(?, scopes),
      metadata = COALESCE(?, metadata),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.open_id ?? null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.refresh_token !== undefined ? encryptSecret(fields.refresh_token) : null,
    fields.expires_at ?? null,
    fields.scopes ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a TiktokAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteTiktokAccount(id: number) {
  db.prepare('DELETE FROM tiktok_accounts WHERE id = ?').run(id);
}

// === Pinterest accounts ===

/**
 * @summary List all PinterestAccounts records.

 * @returns Array of AllPinterestAccounts records.
 */
export function getAllPinterestAccounts(): PinterestAccount[] {
  return (db.prepare('SELECT * FROM pinterest_accounts ORDER BY name').all() as PinterestAccount[]).map(decryptPinterestAccount);
}

/**
 * @summary Retrieve a PinterestAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested PinterestAccountById record, or undefined if not found.
 */
export function getPinterestAccountById(id: number): PinterestAccount | undefined {
  return decryptPinterestAccount(db.prepare('SELECT * FROM pinterest_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as PinterestAccount | undefined);
}

/**
 * @summary Create a new PinterestAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created PinterestAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createPinterestAccount(
  fields: {
    name: string;
    boardId?: string;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: string;
    scopes?: string;
    metadata?: Record<string, any>;
    status?: PinterestAccount['status'];
  },
  skipLimitCheck?: boolean
): PinterestAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO pinterest_accounts (name, board_id, access_token, refresh_token, expires_at, scopes, metadata, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.boardId || null,
    encryptSecret(fields.accessToken),
    encryptSecret(fields.refreshToken),
    fields.expiresAt || null,
    fields.scopes || null,
    JSON.stringify(fields.metadata || {}),
    fields.status || 'active'
  );
  return getPinterestAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing PinterestAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updatePinterestAccount(id: number, fields: Partial<Omit<PinterestAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getPinterestAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE pinterest_accounts SET
      name = COALESCE(?, name),
      board_id = COALESCE(?, board_id),
      access_token = COALESCE(?, access_token),
      refresh_token = COALESCE(?, refresh_token),
      expires_at = COALESCE(?, expires_at),
      scopes = COALESCE(?, scopes),
      metadata = COALESCE(?, metadata),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.board_id ?? null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.refresh_token !== undefined ? encryptSecret(fields.refresh_token) : null,
    fields.expires_at ?? null,
    fields.scopes ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a PinterestAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deletePinterestAccount(id: number) {
  db.prepare('DELETE FROM pinterest_accounts WHERE id = ?').run(id);
}

// === Google Business Profile accounts ===

/**
 * @summary List all GoogleBusinessAccounts records.

 * @returns Array of AllGoogleBusinessAccounts records.
 */
export function getAllGoogleBusinessAccounts(): GoogleBusinessAccount[] {
  return (db.prepare('SELECT * FROM google_business_accounts ORDER BY name').all() as GoogleBusinessAccount[]).map(decryptGoogleBusinessAccount);
}

/**
 * @summary Retrieve a GoogleBusinessAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested GoogleBusinessAccountById record, or undefined if not found.
 */
export function getGoogleBusinessAccountById(id: number): GoogleBusinessAccount | undefined {
  return decryptGoogleBusinessAccount(db.prepare('SELECT * FROM google_business_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as GoogleBusinessAccount | undefined);
}

/**
 * @summary Create a new GoogleBusinessAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created GoogleBusinessAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createGoogleBusinessAccount(
  fields: {
    name: string;
    locationId?: string;
    accountEmail?: string;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: string;
    scopes?: string;
    metadata?: Record<string, any>;
    status?: GoogleBusinessAccount['status'];
  },
  skipLimitCheck?: boolean
): GoogleBusinessAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO google_business_accounts (name, location_id, account_email, access_token, refresh_token, expires_at, scopes, metadata, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.locationId || null,
    fields.accountEmail || null,
    encryptSecret(fields.accessToken),
    encryptSecret(fields.refreshToken),
    fields.expiresAt || null,
    fields.scopes || null,
    JSON.stringify(fields.metadata || {}),
    fields.status || 'active'
  );
  return getGoogleBusinessAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing GoogleBusinessAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateGoogleBusinessAccount(id: number, fields: Partial<Omit<GoogleBusinessAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getGoogleBusinessAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE google_business_accounts SET
      name = COALESCE(?, name),
      location_id = COALESCE(?, location_id),
      account_email = COALESCE(?, account_email),
      access_token = COALESCE(?, access_token),
      refresh_token = COALESCE(?, refresh_token),
      expires_at = COALESCE(?, expires_at),
      scopes = COALESCE(?, scopes),
      metadata = COALESCE(?, metadata),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.location_id ?? null,
    fields.account_email ?? null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.refresh_token !== undefined ? encryptSecret(fields.refresh_token) : null,
    fields.expires_at ?? null,
    fields.scopes ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a GoogleBusinessAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteGoogleBusinessAccount(id: number) {
  db.prepare('DELETE FROM google_business_accounts WHERE id = ?').run(id);
}

// === YouTube accounts ===

/**
 * @summary List all YoutubeAccounts records.

 * @returns Array of AllYoutubeAccounts records.
 */
export function getAllYoutubeAccounts(): YouTubeAccount[] {
  return (db.prepare('SELECT * FROM youtube_accounts ORDER BY name').all() as YouTubeAccount[]).map(decryptYouTubeAccount);
}

/**
 * @summary Retrieve a YoutubeAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested YoutubeAccountById record, or undefined if not found.
 */
export function getYoutubeAccountById(id: number): YouTubeAccount | undefined {
  return decryptYouTubeAccount(db.prepare('SELECT * FROM youtube_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as YouTubeAccount | undefined);
}

/**
 * @summary Create a new YoutubeAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created YoutubeAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createYoutubeAccount(
  fields: {
    name: string;
    channelId?: string;
    channelTitle?: string;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: string;
    scopes?: string;
    profileUrl?: string;
    status?: YouTubeAccount['status'];
  },
  skipLimitCheck?: boolean
): YouTubeAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO youtube_accounts (name, channel_id, channel_title, access_token, refresh_token, expires_at, scopes, profile_url, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.channelId || null,
    fields.channelTitle || null,
    encryptSecret(fields.accessToken),
    encryptSecret(fields.refreshToken),
    fields.expiresAt || null,
    fields.scopes || null,
    fields.profileUrl || null,
    fields.status || 'active'
  );
  return getYoutubeAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing YoutubeAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateYoutubeAccount(id: number, fields: Partial<Omit<YouTubeAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getYoutubeAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE youtube_accounts SET
      name = COALESCE(?, name),
      channel_id = COALESCE(?, channel_id),
      channel_title = COALESCE(?, channel_title),
      access_token = COALESCE(?, access_token),
      refresh_token = COALESCE(?, refresh_token),
      expires_at = COALESCE(?, expires_at),
      scopes = COALESCE(?, scopes),
      profile_url = COALESCE(?, profile_url),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.channel_id ?? null,
    fields.channel_title ?? null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.refresh_token !== undefined ? encryptSecret(fields.refresh_token) : null,
    fields.expires_at ?? null,
    fields.scopes ?? null,
    fields.profile_url ?? null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a YoutubeAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteYoutubeAccount(id: number) {
  db.prepare('DELETE FROM youtube_accounts WHERE id = ?').run(id);
}

// === Threads accounts ===

/**
 * @summary List all ThreadsAccounts records.

 * @returns Array of AllThreadsAccounts records.
 */
export function getAllThreadsAccounts(): ThreadsAccount[] {
  return (db.prepare('SELECT * FROM threads_accounts ORDER BY name').all() as ThreadsAccount[]).map(decryptThreadsAccount);
}

/**
 * @summary Retrieve a ThreadsAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ThreadsAccountById record, or undefined if not found.
 */
export function getThreadsAccountById(id: number): ThreadsAccount | undefined {
  return decryptThreadsAccount(db.prepare('SELECT * FROM threads_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ThreadsAccount | undefined);
}

/**
 * @summary Create a new ThreadsAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created ThreadsAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createThreadsAccount(
  fields: {
    name: string;
    username?: string;
    threadsId?: string;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: string;
    scopes?: string;
    profileUrl?: string;
    metadata?: Record<string, any>;
    status?: ThreadsAccount['status'];
  },
  skipLimitCheck?: boolean
): ThreadsAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO threads_accounts (name, username, threads_id, access_token, refresh_token, expires_at, scopes, profile_url, metadata, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.username || null,
    fields.threadsId || null,
    encryptSecret(fields.accessToken),
    encryptSecret(fields.refreshToken),
    fields.expiresAt || null,
    fields.scopes || null,
    fields.profileUrl || null,
    JSON.stringify(fields.metadata || {}),
    fields.status || 'active'
  );
  return getThreadsAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing ThreadsAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateThreadsAccount(id: number, fields: Partial<Omit<ThreadsAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getThreadsAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE threads_accounts SET
      name = COALESCE(?, name),
      username = COALESCE(?, username),
      threads_id = COALESCE(?, threads_id),
      access_token = COALESCE(?, access_token),
      refresh_token = COALESCE(?, refresh_token),
      expires_at = COALESCE(?, expires_at),
      scopes = COALESCE(?, scopes),
      profile_url = COALESCE(?, profile_url),
      metadata = COALESCE(?, metadata),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.username ?? null,
    fields.threads_id ?? null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.refresh_token !== undefined ? encryptSecret(fields.refresh_token) : null,
    fields.expires_at ?? null,
    fields.scopes ?? null,
    fields.profile_url ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a ThreadsAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteThreadsAccount(id: number) {
  db.prepare('DELETE FROM threads_accounts WHERE id = ?').run(id);
}

// === Mastodon accounts ===

/**
 * @summary List all MastodonAccounts records.

 * @returns Array of AllMastodonAccounts records.
 */
export function getAllMastodonAccounts(): MastodonAccount[] {
  return (db.prepare('SELECT * FROM mastodon_accounts ORDER BY name').all() as MastodonAccount[]).map(decryptMastodonAccount);
}

/**
 * @summary Retrieve a MastodonAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested MastodonAccountById record, or undefined if not found.
 */
export function getMastodonAccountById(id: number): MastodonAccount | undefined {
  return decryptMastodonAccount(db.prepare('SELECT * FROM mastodon_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as MastodonAccount | undefined);
}

/**
 * @summary Create a new MastodonAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created MastodonAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createMastodonAccount(
  fields: {
    name: string;
    username?: string;
    instanceUrl: string;
    accessToken?: string;
    clientId?: string;
    clientSecret?: string;
    scopes?: string;
    profileUrl?: string;
    metadata?: Record<string, any>;
    status?: MastodonAccount['status'];
  },
  skipLimitCheck?: boolean
): MastodonAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO mastodon_accounts (name, username, instance_url, access_token, client_id, client_secret, scopes, profile_url, metadata, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.username || null,
    fields.instanceUrl.replace(/\/$/, ''),
    encryptSecret(fields.accessToken),
    encryptSecret(fields.clientId),
    encryptSecret(fields.clientSecret),
    fields.scopes || null,
    fields.profileUrl || null,
    JSON.stringify(fields.metadata || {}),
    fields.status || 'active'
  );
  return getMastodonAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing MastodonAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateMastodonAccount(id: number, fields: Partial<Omit<MastodonAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getMastodonAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE mastodon_accounts SET
      name = COALESCE(?, name),
      username = COALESCE(?, username),
      instance_url = COALESCE(?, instance_url),
      access_token = COALESCE(?, access_token),
      client_id = COALESCE(?, client_id),
      client_secret = COALESCE(?, client_secret),
      scopes = COALESCE(?, scopes),
      profile_url = COALESCE(?, profile_url),
      metadata = COALESCE(?, metadata),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.username ?? null,
    fields.instance_url !== undefined ? fields.instance_url.replace(/\/$/, '') : null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.client_id !== undefined ? encryptSecret(fields.client_id) : null,
    fields.client_secret !== undefined ? encryptSecret(fields.client_secret) : null,
    fields.scopes ?? null,
    fields.profile_url ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a MastodonAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteMastodonAccount(id: number) {
  db.prepare('DELETE FROM mastodon_accounts WHERE id = ?').run(id);
}

// === Reddit accounts ===

/**
 * @summary List all RedditAccount records.

 * @returns Array of AllRedditAccounts records.
 */
export function getAllRedditAccounts(): RedditAccount[] {
  return (db.prepare('SELECT * FROM reddit_accounts ORDER BY name').all() as RedditAccount[]).map(decryptRedditAccount);
}

/**
 * @summary Retrieve a RedditAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested RedditAccountById record, or undefined if not found.
 */
export function getRedditAccountById(id: number): RedditAccount | undefined {
  return decryptRedditAccount(db.prepare('SELECT * FROM reddit_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as RedditAccount | undefined);
}

/**
 * @summary Create a new RedditAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created RedditAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createRedditAccount(
  fields: {
    name: string;
    username?: string;
    clientId: string;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: string;
    scopes?: string;
    profileUrl?: string;
    metadata?: Record<string, any>;
    status?: RedditAccount['status'];
  },
  skipLimitCheck?: boolean
): RedditAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO reddit_accounts (name, username, client_id, access_token, refresh_token, expires_at, scopes, profile_url, metadata, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.username || null,
    fields.clientId,
    encryptSecret(fields.accessToken),
    encryptSecret(fields.refreshToken),
    fields.expiresAt || null,
    fields.scopes || null,
    fields.profileUrl || null,
    JSON.stringify(fields.metadata || {}),
    fields.status || 'active'
  );
  return getRedditAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing RedditAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateRedditAccount(id: number, fields: Partial<Omit<RedditAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getRedditAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE reddit_accounts SET
      name = COALESCE(?, name),
      username = COALESCE(?, username),
      client_id = COALESCE(?, client_id),
      access_token = COALESCE(?, access_token),
      refresh_token = COALESCE(?, refresh_token),
      expires_at = COALESCE(?, expires_at),
      scopes = COALESCE(?, scopes),
      profile_url = COALESCE(?, profile_url),
      metadata = COALESCE(?, metadata),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.username ?? null,
    fields.client_id ?? null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.refresh_token !== undefined ? encryptSecret(fields.refresh_token) : null,
    fields.expires_at ?? null,
    fields.scopes ?? null,
    fields.profile_url ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a RedditAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteRedditAccount(id: number) {
  db.prepare('DELETE FROM reddit_accounts WHERE id = ?').run(id);
}

// === Twitch accounts ===

/**
 * @summary List all TwitchAccounts records.

 * @returns Array of AllTwitchAccounts records.
 */
export function getAllTwitchAccounts(): TwitchAccount[] {
  return (db.prepare('SELECT * FROM twitch_accounts ORDER BY name').all() as TwitchAccount[]).map(decryptTwitchAccount);
}

/**
 * @summary Retrieve a TwitchAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested TwitchAccountById record, or undefined if not found.
 */
export function getTwitchAccountById(id: number): TwitchAccount | undefined {
  return decryptTwitchAccount(db.prepare('SELECT * FROM twitch_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as TwitchAccount | undefined);
}

/**
 * @summary Create a new TwitchAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created TwitchAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createTwitchAccount(
  fields: {
    name: string;
    clientId?: string;
    clientSecret?: string;
    accessToken?: string;
    refreshToken?: string;
    broadcasterId?: string;
    login?: string;
    scopes?: string;
    status?: TwitchAccount['status'];
  },
  skipLimitCheck?: boolean
): TwitchAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO twitch_accounts (name, client_id, client_secret, access_token, refresh_token, broadcaster_id, login, scopes, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.clientId || null,
    encryptSecret(fields.clientSecret),
    encryptSecret(fields.accessToken),
    encryptSecret(fields.refreshToken),
    fields.broadcasterId || null,
    fields.login || null,
    fields.scopes || null,
    fields.status || 'active'
  );
  return getTwitchAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing TwitchAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateTwitchAccount(id: number, fields: Partial<Omit<TwitchAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getTwitchAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE twitch_accounts SET
      name = COALESCE(?, name),
      client_id = COALESCE(?, client_id),
      client_secret = COALESCE(?, client_secret),
      access_token = COALESCE(?, access_token),
      refresh_token = COALESCE(?, refresh_token),
      broadcaster_id = COALESCE(?, broadcaster_id),
      login = COALESCE(?, login),
      scopes = COALESCE(?, scopes),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.client_id ?? null,
    fields.client_secret !== undefined ? encryptSecret(fields.client_secret) : null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.refresh_token !== undefined ? encryptSecret(fields.refresh_token) : null,
    fields.broadcaster_id ?? null,
    fields.login ?? null,
    fields.scopes ?? null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a TwitchAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteTwitchAccount(id: number) {
  db.prepare('DELETE FROM twitch_accounts WHERE id = ?').run(id);
}

// === WhatsApp Business accounts ===

/**
 * @summary List all WhatsAppAccounts records.

 * @returns Array of AllWhatsAppAccounts records.
 */
export function getAllWhatsAppAccounts(): WhatsAppAccount[] {
  return (db.prepare('SELECT * FROM whatsapp_accounts ORDER BY name').all() as WhatsAppAccount[]).map(decryptWhatsAppAccount);
}

/**
 * @summary Retrieve a WhatsAppAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested WhatsAppAccountById record, or undefined if not found.
 */
export function getWhatsAppAccountById(id: number): WhatsAppAccount | undefined {
  return decryptWhatsAppAccount(db.prepare('SELECT * FROM whatsapp_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as WhatsAppAccount | undefined);
}

/**
 * @summary Create a new WhatsAppAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created WhatsAppAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createWhatsAppAccount(
  fields: {
    name: string;
    phoneNumberId: string;
    businessAccountId?: string;
    accessToken?: string;
    profileUrl?: string;
    metadata?: Record<string, any>;
    status?: WhatsAppAccount['status'];
  },
  skipLimitCheck?: boolean
): WhatsAppAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO whatsapp_accounts (name, phone_number_id, business_account_id, access_token, profile_url, metadata, status)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.phoneNumberId,
    fields.businessAccountId || null,
    encryptSecret(fields.accessToken),
    fields.profileUrl || null,
    JSON.stringify(fields.metadata || {}),
    fields.status || 'active'
  );
  return getWhatsAppAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing WhatsAppAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateWhatsAppAccount(id: number, fields: Partial<Omit<WhatsAppAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getWhatsAppAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE whatsapp_accounts SET
      name = COALESCE(?, name),
      phone_number_id = COALESCE(?, phone_number_id),
      business_account_id = COALESCE(?, business_account_id),
      access_token = COALESCE(?, access_token),
      profile_url = COALESCE(?, profile_url),
      metadata = COALESCE(?, metadata),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.phone_number_id ?? null,
    fields.business_account_id !== undefined ? fields.business_account_id : null,
    fields.access_token !== undefined ? encryptSecret(fields.access_token) : null,
    fields.profile_url !== undefined ? fields.profile_url : null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a WhatsAppAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteWhatsAppAccount(id: number) {
  db.prepare('DELETE FROM whatsapp_accounts WHERE id = ?').run(id);
}

// === Telegram accounts ===

/**
 * @summary List all TelegramAccounts records.

 * @returns Array of AllTelegramAccounts records.
 */
export function getAllTelegramAccounts(): TelegramAccount[] {
  return (db.prepare('SELECT * FROM telegram_accounts ORDER BY name').all() as TelegramAccount[]).map(decryptTelegramAccount);
}

/**
 * @summary Retrieve a TelegramAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested TelegramAccountById record, or undefined if not found.
 */
export function getTelegramAccountById(id: number): TelegramAccount | undefined {
  return decryptTelegramAccount(db.prepare('SELECT * FROM telegram_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as TelegramAccount | undefined);
}

/**
 * @summary Create a new TelegramAccount record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created TelegramAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createTelegramAccount(
  fields: {
    name: string;
    botToken?: string;
    chatId: string;
    username?: string;
    metadata?: Record<string, any>;
    status?: TelegramAccount['status'];
  },
  skipLimitCheck?: boolean
): TelegramAccount {
  checkSocialAccountLimit(skipLimitCheck);
  const result = db.prepare(`
    INSERT INTO telegram_accounts (name, bot_token, chat_id, username, metadata, status)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    encryptSecret(fields.botToken),
    fields.chatId,
    fields.username || null,
    JSON.stringify(fields.metadata || {}),
    fields.status || 'active'
  );
  return getTelegramAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing TelegramAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateTelegramAccount(id: number, fields: Partial<Omit<TelegramAccount, 'id' | 'created_at' | 'updated_at'>>) {
  const existing = getTelegramAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE telegram_accounts SET
      name = COALESCE(?, name),
      bot_token = COALESCE(?, bot_token),
      chat_id = COALESCE(?, chat_id),
      username = COALESCE(?, username),
      metadata = COALESCE(?, metadata),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.bot_token !== undefined ? encryptSecret(fields.bot_token) : null,
    fields.chat_id ?? null,
    fields.username !== undefined ? fields.username : null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a TelegramAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteTelegramAccount(id: number) {
  db.prepare('DELETE FROM telegram_accounts WHERE id = ?').run(id);
}

/**
 * @summary Create a new GoogleBusinessReview record.

 * @param fields - Partial fields to update.
 * @returns The created GoogleBusinessReview record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createGoogleBusinessReview(fields: {
  accountId: number;
  externalReviewId: string;
  authorName?: string;
  authorPhotoUrl?: string;
  rating?: number | null;
  comment?: string;
  replyText?: string;
  repliedAt?: string;
  reviewDate?: string;
  status?: GoogleBusinessReview['status'];
  rawJson?: Record<string, any>;
}): GoogleBusinessReview {
  const result = db.prepare(`
    INSERT INTO google_business_reviews (account_id, external_review_id, author_name, author_photo_url, rating, comment, reply_text, replied_at, review_date, status, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.accountId,
    fields.externalReviewId,
    fields.authorName || null,
    fields.authorPhotoUrl || null,
    fields.rating ?? null,
    fields.comment || null,
    fields.replyText || null,
    fields.repliedAt || null,
    fields.reviewDate || null,
    fields.status || 'active',
    JSON.stringify(fields.rawJson || {})
  );
  return getGoogleBusinessReviewById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a GoogleBusinessReviewById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested GoogleBusinessReviewById record, or undefined if not found.
 */
export function getGoogleBusinessReviewById(id: number): GoogleBusinessReview | undefined {
  return db.prepare('SELECT * FROM google_business_reviews WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as GoogleBusinessReview | undefined;
}

/**
 * @summary Retrieve a GoogleBusinessReviews record by identifier.

 * @param accountId - Entity identifier.
 * @param limit = 200 - Maximum number of records.
 * @returns Array of GoogleBusinessReviews records.
 */
export function getGoogleBusinessReviews(accountId?: number, limit = 200): GoogleBusinessReview[] {
  if (accountId) {
    return db.prepare('SELECT * FROM google_business_reviews WHERE account_id = ? ORDER BY review_date DESC, created_at DESC LIMIT ?').all(accountId, limit) as GoogleBusinessReview[];
  }
  return db.prepare('SELECT * FROM google_business_reviews ORDER BY review_date DESC, created_at DESC LIMIT ?').all(limit) as GoogleBusinessReview[];
}

/**
 * @summary Retrieve a GoogleBusinessReviewByExternalId record by identifier.

 * @param accountId - Entity identifier.
 * @param externalReviewId - Entity identifier.
 * @returns The requested GoogleBusinessReviewByExternalId record, or undefined if not found.
 */
export function getGoogleBusinessReviewByExternalId(accountId: number, externalReviewId: string): GoogleBusinessReview | undefined {
  return db.prepare('SELECT * FROM google_business_reviews WHERE account_id = ? AND external_review_id = ?').get(accountId, externalReviewId) as GoogleBusinessReview | undefined;
}

/**
 * @summary Update an existing GoogleBusinessReviewReply record.

 * @param id - Entity identifier.
 * @param replyText - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateGoogleBusinessReviewReply(id: number, replyText: string) {
  db.prepare(`
    UPDATE google_business_reviews SET
      reply_text = ?,
      replied_at = CURRENT_TIMESTAMP,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(replyText, id);
}

/**
 * @summary Update an existing GoogleBusinessReviewStatus record.

 * @param id - Entity identifier.
 * @param status - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateGoogleBusinessReviewStatus(id: number, status: GoogleBusinessReview['status']) {
  db.prepare(`
    UPDATE google_business_reviews SET
      status = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(status, id);
}

// === Unified reviews ===

/**
 * @summary Create a new Review record.

 * @param fields - Partial fields to update.
 * @returns The created Review record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createReview(fields: {
  channel: string;
  accountId: number;
  externalReviewId: string;
  authorName?: string;
  authorPhotoUrl?: string;
  rating?: number | null;
  comment?: string;
  replyText?: string;
  repliedAt?: string;
  reviewDate?: string;
  status?: ReviewStatus;
  rawJson?: Record<string, any>;
  fetchedAt?: string;
}): Review {
  const result = db.prepare(`
    INSERT INTO reviews (channel, account_id, external_review_id, author_name, author_photo_url, rating, comment, reply_text, replied_at, review_date, status, raw_json, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.channel || 'google_business',
    fields.accountId,
    fields.externalReviewId,
    fields.authorName || null,
    fields.authorPhotoUrl || null,
    fields.rating ?? null,
    fields.comment || null,
    fields.replyText || null,
    fields.repliedAt || null,
    fields.reviewDate || null,
    fields.status || 'active',
    JSON.stringify(fields.rawJson || {}),
    fields.fetchedAt || new Date().toISOString()
  );
  return getReviewById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a ReviewById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ReviewById record, or undefined if not found.
 */
export function getReviewById(id: number): Review | undefined {
  return db.prepare('SELECT * FROM reviews WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as Review | undefined;
}

/**
 * @summary List Reviews records.

 * @param filters - Parameter.
 * @returns Review[].
 */
export function listReviews(filters?: ReviewFilters): Review[] {
  const conditions: string[] = ['1=1'];
  const params: any[] = [];
  if (filters?.channel) {
    conditions.push('channel = ?');
    params.push(filters.channel);
  }
  if (filters?.accountId !== undefined) {
    conditions.push('account_id = ?');
    params.push(filters.accountId);
  }
  if (filters?.status !== undefined) {
    const statuses = Array.isArray(filters.status) ? filters.status : [filters.status];
    conditions.push(`status IN (${statuses.map(() => '?').join(',')})`);
    params.push(...statuses);
  }
  if (filters?.rating !== undefined) {
    const ratings = Array.isArray(filters.rating) ? filters.rating : [filters.rating];
    conditions.push(`rating IN (${ratings.map(() => '?').join(',')})`);
    params.push(...ratings);
  }
  if (filters?.search) {
    conditions.push('(author_name LIKE ? OR comment LIKE ? OR reply_text LIKE ? OR external_review_id LIKE ?)');
    const like = `%${filters.search}%`;
    params.push(like, like, like, like);
  }
  if (filters?.dateFrom) {
    conditions.push('review_date >= ?');
    params.push(filters.dateFrom);
  }
  if (filters?.dateTo) {
    conditions.push('review_date <= ?');
    params.push(filters.dateTo);
  }
  const where = conditions.join(' AND ');
  const limitSql = filters?.limit !== undefined ? 'LIMIT ? OFFSET ?' : '';
  const offset = filters?.offset ?? 0;
  if (filters?.limit !== undefined) {
    params.push(filters.limit, offset);
  }
  return db.prepare(`SELECT * FROM reviews WHERE ${where} ORDER BY review_date DESC, created_at DESC ${limitSql}`).all(...params) as Review[];
}

/**
 * @summary Count Reviews records.

 * @param filters - Parameter.
 * @returns number.
 */
export function countReviews(filters?: Omit<ReviewFilters, 'limit' | 'offset'>): number {
  const conditions: string[] = ['1=1'];
  const params: any[] = [];
  if (filters?.channel) {
    conditions.push('channel = ?');
    params.push(filters.channel);
  }
  if (filters?.accountId !== undefined) {
    conditions.push('account_id = ?');
    params.push(filters.accountId);
  }
  if (filters?.status !== undefined) {
    const statuses = Array.isArray(filters.status) ? filters.status : [filters.status];
    conditions.push(`status IN (${statuses.map(() => '?').join(',')})`);
    params.push(...statuses);
  }
  if (filters?.rating !== undefined) {
    const ratings = Array.isArray(filters.rating) ? filters.rating : [filters.rating];
    conditions.push(`rating IN (${ratings.map(() => '?').join(',')})`);
    params.push(...ratings);
  }
  if (filters?.search) {
    conditions.push('(author_name LIKE ? OR comment LIKE ? OR reply_text LIKE ? OR external_review_id LIKE ?)');
    const like = `%${filters.search}%`;
    params.push(like, like, like, like);
  }
  if (filters?.dateFrom) {
    conditions.push('review_date >= ?');
    params.push(filters.dateFrom);
  }
  if (filters?.dateTo) {
    conditions.push('review_date <= ?');
    params.push(filters.dateTo);
  }
  const row = db.prepare(`SELECT COUNT(*) as c FROM reviews WHERE ${conditions.join(' AND ')}`).get(...params) as any;
  return row?.c || 0;
}

/**
 * @summary Retrieve a ReviewByExternalId record by identifier.

 * @param channel - Parameter.
 * @param accountId - Entity identifier.
 * @param externalReviewId - Entity identifier.
 * @returns The requested ReviewByExternalId record, or undefined if not found.
 */
export function getReviewByExternalId(channel: string, accountId: number, externalReviewId: string): Review | undefined {
  return db.prepare('SELECT * FROM reviews WHERE channel = ? AND account_id = ? AND external_review_id = ?').get(channel, accountId, externalReviewId) as Review | undefined;
}

/**
 * @summary Update an existing ReviewReply record.

 * @param id - Entity identifier.
 * @param replyText - Parameter.
 * @param setStatus - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateReviewReply(id: number, replyText: string, setStatus: ReviewStatus = 'replied') {
  db.prepare(`
    UPDATE reviews SET
      reply_text = ?,
      replied_at = CURRENT_TIMESTAMP,
      status = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(replyText, setStatus, id);
}

/**
 * @summary Update an existing ReviewStatus record.

 * @param id - Entity identifier.
 * @param status - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateReviewStatus(id: number, status: ReviewStatus) {
  db.prepare(`
    UPDATE reviews SET
      status = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(status, id);
}

/**
 * Synchronizes Google Business reviews into the local reviews table.
 *
 * @param accountId - The local account ID to associate reviews with.
 * @param reviews - Array of review objects from Google Business.
 * @returns Counts of created and updated reviews.
 */
export function syncReviewsFromGoogleBusiness(
  accountId: number,
  reviews: {
    externalReviewId: string;
    authorName?: string;
    authorPhotoUrl?: string;
    rating?: number | null;
    comment?: string;
    replyText?: string;
    repliedAt?: string;
    reviewDate?: string;
    rawJson?: Record<string, any>;
  }[]
): { created: number; updated: number } {
  let created = 0;
  let updated = 0;
  const now = new Date().toISOString();
  for (const r of reviews) {
    const existing = getReviewByExternalId('google_business', accountId, r.externalReviewId);
    if (existing) {
      db.prepare(`
        UPDATE reviews SET
          author_name = COALESCE(?, author_name),
          author_photo_url = COALESCE(?, author_photo_url),
          rating = ?,
          comment = COALESCE(?, comment),
          reply_text = COALESCE(?, reply_text),
          replied_at = COALESCE(?, replied_at),
          review_date = COALESCE(?, review_date),
          raw_json = ?,
          fetched_at = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        r.authorName ?? null,
        r.authorPhotoUrl ?? null,
        r.rating ?? existing.rating,
        r.comment ?? existing.comment,
        r.replyText ?? existing.reply_text,
        r.repliedAt ?? existing.replied_at,
        r.reviewDate ?? existing.review_date,
        JSON.stringify(r.rawJson || {}),
        now,
        existing.id
      );
      updated++;
    } else {
      createReview({
        channel: 'google_business',
        accountId,
        externalReviewId: r.externalReviewId,
        authorName: r.authorName,
        authorPhotoUrl: r.authorPhotoUrl,
        rating: r.rating,
        comment: r.comment,
        replyText: r.replyText,
        repliedAt: r.repliedAt,
        reviewDate: r.reviewDate,
        rawJson: r.rawJson,
        fetchedAt: now,
      });
      created++;
    }
  }
  return { created, updated };
}

// === Account credentials export for MCP ===

/**
 * @summary Shape of a AccountCredential record or payload.
 */
export interface AccountCredential {
  platform: string;
  account_id: number;
  account_name: string;
  auth_type: string; // 'oauth2', 'api_key', 'app_password'
  token: string | null;
  refresh_token: string | null;
  scopes: string | null;
  expires_at: string | null;
  status: string;
  metadata?: Record<string, any>;
}

/**
 * @summary Retrieve a AccountCredentials record by identifier.

 * @param platform - Parameter.
 * @param accountId - Entity identifier.
 * @returns Array of AccountCredentials records.
 */
export function getAccountCredentials(platform?: string, accountId?: number): AccountCredential[] {
  const credentials: AccountCredential[] = [];

  function pushIfMatches(credential: AccountCredential) {
    if (credential.status === 'inactive') return;
    if (platform && credential.platform !== platform) return;
    if (accountId !== undefined && credential.account_id !== accountId) return;
    credentials.push(credential);
  }

  for (const account of getAllLinkedInAccounts()) {
    pushIfMatches({
      platform: 'linkedin',
      account_id: account.id,
      account_name: account.name,
      auth_type: 'oauth2',
      token: account.access_token,
      refresh_token: account.refresh_token,
      scopes: account.scopes,
      expires_at: account.expires_at,
      status: account.status,
      metadata: {
        account_type: account.account_type,
        linkedin_id: account.linkedin_id,
        organization_urn: account.organization_urn,
      },
    });
  }

  for (const account of getAllTwitterAccounts()) {
    pushIfMatches({
      platform: 'twitter',
      account_id: account.id,
      account_name: account.name,
      auth_type: 'oauth2',
      token: account.access_token,
      refresh_token: account.refresh_token,
      scopes: null,
      expires_at: account.expires_at,
      status: account.status,
    });
  }

  for (const account of getAllFacebookAccounts()) {
    pushIfMatches({
      platform: 'facebook_page',
      account_id: account.id,
      account_name: account.name,
      auth_type: 'oauth2',
      token: account.page_access_token,
      refresh_token: account.refresh_token,
      scopes: account.scopes,
      expires_at: account.expires_at,
      status: account.status,
      metadata: {
        page_id: account.page_id,
      },
    });
  }

  for (const account of getAllInstagramAccounts()) {
    pushIfMatches({
      platform: 'instagram',
      account_id: account.id,
      account_name: account.name,
      auth_type: 'oauth2',
      token: account.access_token,
      refresh_token: null,
      scopes: null,
      expires_at: null,
      status: account.status,
      metadata: {
        instagram_id: account.instagram_id,
        page_id: account.page_id,
      },
    });
  }

  for (const account of getAllBlueskyAccounts()) {
    pushIfMatches({
      platform: 'bluesky',
      account_id: account.id,
      account_name: account.handle,
      auth_type: 'app_password',
      token: account.app_password,
      refresh_token: account.access_token,
      scopes: null,
      expires_at: null,
      status: account.status,
      metadata: {
        did: account.did,
        service: account.service,
      },
    });
  }

  for (const account of getAllTiktokAccounts()) {
    pushIfMatches({
      platform: 'tiktok',
      account_id: account.id,
      account_name: account.name,
      auth_type: 'oauth2',
      token: account.access_token,
      refresh_token: account.refresh_token,
      scopes: account.scopes,
      expires_at: account.expires_at,
      status: account.status,
      metadata: {
        open_id: account.open_id,
      },
    });
  }

  for (const account of getAllPinterestAccounts()) {
    pushIfMatches({
      platform: 'pinterest',
      account_id: account.id,
      account_name: account.name,
      auth_type: 'oauth2',
      token: account.access_token,
      refresh_token: account.refresh_token,
      scopes: account.scopes,
      expires_at: account.expires_at,
      status: account.status,
      metadata: {
        board_id: account.board_id,
      },
    });
  }

  for (const account of getAllGoogleBusinessAccounts()) {
    pushIfMatches({
      platform: 'google_business',
      account_id: account.id,
      account_name: account.name,
      auth_type: 'oauth2',
      token: account.access_token,
      refresh_token: account.refresh_token,
      scopes: account.scopes,
      expires_at: account.expires_at,
      status: account.status,
      metadata: {
        location_id: account.location_id,
        account_email: account.account_email,
      },
    });
  }

  for (const account of getAllYoutubeAccounts()) {
    pushIfMatches({
      platform: 'youtube',
      account_id: account.id,
      account_name: account.name,
      auth_type: 'oauth2',
      token: account.access_token,
      refresh_token: account.refresh_token,
      scopes: account.scopes,
      expires_at: account.expires_at,
      status: account.status,
      metadata: {
        channel_id: account.channel_id,
        channel_title: account.channel_title,
      },
    });
  }

  return credentials;
}

// === Link in Bio / microsite ===

/**
 * @summary Shape of a LinkInBioLink record or payload.
 */
export interface LinkInBioLink {
  text: string;
  url: string;
  icon?: string;
  order?: number;
  active?: boolean;
}

/**
 * @summary Shape of a LinkInBioSocialLink record or payload.
 */
export interface LinkInBioSocialLink {
  network: string;
  url: string;
  icon?: string;
}

/**
 * @summary Shape of a LinkInBioTheme record or payload.
 */
export interface LinkInBioTheme {
  mode?: 'dark' | 'light' | 'auto';
  background?: string;
  foreground?: string;
  accent?: string;
  card?: string;
  border?: string;
  buttonRadius?: string;
  avatarRadius?: string;
  font?: string;
}

/**
 * @summary Shape of a LinkInBioPage record or payload.
 */
export interface LinkInBioPage {
  id: number;
  slug: string;
  title: string;
  subtitle: string | null;
  avatar_url: string | null;
  is_active: number;
  theme: LinkInBioTheme;
  links: LinkInBioLink[];
  social_links: LinkInBioSocialLink[];
  show_social_icons: number;
  show_recent_posts: number;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

function safeJsonParse<T>(value: string | T, fallback: T): T {
  if (typeof value !== 'string') return value ?? fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function parseLinkInBioPage(row: LinkInBioPage | undefined | null): LinkInBioPage | undefined {
  if (!row) return undefined;
  return {
    ...row,
    theme: safeJsonParse(row.theme, {} as LinkInBioTheme),
    links: safeJsonParse(row.links, [] as LinkInBioLink[]),
    social_links: safeJsonParse(row.social_links, [] as LinkInBioSocialLink[]),
  };
}

/**
 * @summary Create a new LinkInBioPage record.

 * @param fields - Partial fields to update.
 * @returns The created LinkInBioPage record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createLinkInBioPage(fields: {
  slug: string;
  title: string;
  subtitle?: string | null;
  avatar_url?: string | null;
  is_active?: boolean | number;
  theme?: LinkInBioTheme;
  links?: LinkInBioLink[];
  social_links?: LinkInBioSocialLink[];
  show_social_icons?: boolean | number;
  show_recent_posts?: boolean | number;
  created_by?: number | null;
}): LinkInBioPage {
  const result = db.prepare(`
    INSERT INTO linkinbio_pages (
      slug, title, subtitle, avatar_url, is_active, theme, links, social_links,
      show_social_icons, show_recent_posts, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.slug,
    fields.title,
    fields.subtitle ?? null,
    fields.avatar_url ?? null,
    fields.is_active === undefined ? 1 : (fields.is_active ? 1 : 0),
    JSON.stringify(fields.theme ?? {}),
    JSON.stringify(fields.links ?? []),
    JSON.stringify(fields.social_links ?? []),
    fields.show_social_icons === undefined ? 1 : (fields.show_social_icons ? 1 : 0),
    fields.show_recent_posts === undefined ? 0 : (fields.show_recent_posts ? 1 : 0),
    fields.created_by ?? null
  );
  return getLinkInBioPage(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a LinkInBioPage record by identifier.

 * @param id - Entity identifier.
 * @returns The requested LinkInBioPage record, or undefined if not found.
 */
export function getLinkInBioPage(id: number): LinkInBioPage | undefined {
  return parseLinkInBioPage(db.prepare('SELECT * FROM linkinbio_pages WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as LinkInBioPage | undefined);
}

/**
 * @summary Retrieve a LinkInBioPageBySlug record by identifier.

 * @param slug - Parameter.
 * @returns The requested LinkInBioPageBySlug record, or undefined if not found.
 */
export function getLinkInBioPageBySlug(slug: string): LinkInBioPage | undefined {
  return parseLinkInBioPage(db.prepare('SELECT * FROM linkinbio_pages WHERE slug = ?').get(slug) as LinkInBioPage | undefined);
}

/**
 * @summary List LinkInBioPages records.

 * @returns LinkInBioPage[].
 */
export function listLinkInBioPages(): LinkInBioPage[] {
  return (db.prepare('SELECT * FROM linkinbio_pages ORDER BY updated_at DESC, id DESC').all() as LinkInBioPage[])
    .map(parseLinkInBioPage)
    .filter((p): p is LinkInBioPage => p !== undefined);
}

/**
 * @summary Update an existing LinkInBioPage record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateLinkInBioPage(
  id: number,
  fields: {
    slug?: string;
    title?: string;
    subtitle?: string | null;
    avatar_url?: string | null;
    is_active?: boolean | number;
    theme?: LinkInBioTheme;
    links?: LinkInBioLink[];
    social_links?: LinkInBioSocialLink[];
    show_social_icons?: boolean | number;
    show_recent_posts?: boolean | number;
  }
) {
  const existing = getLinkInBioPage(id);
  if (!existing) return;
  db.prepare(`
    UPDATE linkinbio_pages SET
      slug = COALESCE(?, slug),
      title = COALESCE(?, title),
      subtitle = COALESCE(?, subtitle),
      avatar_url = COALESCE(?, avatar_url),
      is_active = COALESCE(?, is_active),
      theme = COALESCE(?, theme),
      links = COALESCE(?, links),
      social_links = COALESCE(?, social_links),
      show_social_icons = COALESCE(?, show_social_icons),
      show_recent_posts = COALESCE(?, show_recent_posts),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.slug ?? null,
    fields.title ?? null,
    fields.subtitle !== undefined ? fields.subtitle : null,
    fields.avatar_url !== undefined ? fields.avatar_url : null,
    fields.is_active !== undefined ? (fields.is_active ? 1 : 0) : null,
    fields.theme !== undefined ? JSON.stringify(fields.theme) : null,
    fields.links !== undefined ? JSON.stringify(fields.links) : null,
    fields.social_links !== undefined ? JSON.stringify(fields.social_links) : null,
    fields.show_social_icons !== undefined ? (fields.show_social_icons ? 1 : 0) : null,
    fields.show_recent_posts !== undefined ? (fields.show_recent_posts ? 1 : 0) : null,
    id
  );
}

/**
 * @summary Delete a LinkInBioPage record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteLinkInBioPage(id: number) {
  db.prepare('DELETE FROM linkinbio_pages WHERE id = ?').run(id);
}

// === Brand settings ===

/**
 * @summary Shape of a BrandSetting record or payload.
 */
export interface BrandSetting {
  id: number;
  key: string;
  value: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Retrieve a BrandSetting record by identifier.

 * @param key - Parameter.
 * @returns The requested BrandSetting record, or undefined if not found.
 */
export function getBrandSetting(key: string): BrandSetting | undefined {
  return db.prepare('SELECT * FROM brand_settings WHERE key = ?').get(key) as BrandSetting | undefined;
}

/**
 * @summary List all BrandSettings records.

 * @returns Array of AllBrandSettings records.
 */
export function getAllBrandSettings(): BrandSetting[] {
  return db.prepare('SELECT * FROM brand_settings ORDER BY key ASC').all() as BrandSetting[];
}

/**
 * @summary Persist a single brand setting and refresh the cache.

 * @param key - Parameter.
 * @param value - Parameter.
 * @returns Nothing.
 */
export function setBrandSetting(key: string, value: string) {
  db.prepare(`
    INSERT INTO brand_settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = CURRENT_TIMESTAMP
  `).run(key, value);
}

/**
 * @summary Ensure default brand settings exist in the database.

 * @returns Nothing.
 */
export function ensureDefaultBrandSettings() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS brand_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT UNIQUE NOT NULL,
      value TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_brand_settings_key ON brand_settings(key);

    CREATE TABLE IF NOT EXISTS image_prompt_references (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      prompt_name TEXT NOT NULL DEFAULT 'image_master',
      filename TEXT NOT NULL,
      original_name TEXT,
      description TEXT,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_image_prompt_references_prompt ON image_prompt_references(prompt_name);

    CREATE TABLE IF NOT EXISTS brand_voice_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand_id INTEGER NOT NULL DEFAULT 1 REFERENCES brand_settings(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      tone_words TEXT NOT NULL DEFAULT '[]',
      forbidden_words TEXT NOT NULL DEFAULT '[]',
      slop_terms TEXT NOT NULL DEFAULT '[]',
      example_phrases TEXT NOT NULL DEFAULT '[]',
      example_drafts TEXT NOT NULL DEFAULT '[]',
      generated_rules TEXT,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      tenant_id TEXT NOT NULL DEFAULT 'default'
    );
    CREATE INDEX IF NOT EXISTS idx_brand_voice_profiles_brand_id ON brand_voice_profiles(brand_id);
    CREATE INDEX IF NOT EXISTS idx_brand_voice_profiles_active ON brand_voice_profiles(brand_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_brand_voice_profiles_tenant_id ON brand_voice_profiles(tenant_id);
  `);

  const defaults: Record<string, string> = {
    company_name: 'Mi Empresa',
    slogan: 'Tu slogan corporativo',
    company_data: 'Mi Empresa · Sector · www.ejemplo.com',
    logo_path: 'public/brand/logo-blanco.webp',
    favicon_path: '/static/favicon.svg',
    primary_color: '#00081A',
    secondary_color: '#00152B',
    accent_color: '#00f0ff',
    text_color: '#f8fafc',
    muted_color: '#94a3b8',
    panel_title: 'Panel IA',
    email_from_name: 'Panel IA',
    default_blog_author: 'Equipo Editorial',
    website_url: 'https://www.ejemplo.com',
    website_name: 'Mi Empresa',
    pwa_theme_color: '',
    pwa_background_color: '',
  };

  const existing = (db.prepare('SELECT COUNT(*) as c FROM brand_settings').get() as any).c;
  if (existing === 0) {
    const insert = db.prepare('INSERT INTO brand_settings (key, value) VALUES (?, ?)');
    for (const [key, value] of Object.entries(defaults)) {
      insert.run(key, value);
    }
  }
}

// === Brand voice profiles ===

/**
 * @summary Shape of a BrandVoiceProfile record or payload.
 */
export interface BrandVoiceProfile {
  id: number;
  brand_id: number;
  name: string;
  description: string | null;
  tone_words: string;
  forbidden_words: string;
  slop_terms: string;
  example_phrases: string;
  example_drafts: string;
  generated_rules: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a BrandVoiceProfileInput record or payload.
 */
export interface BrandVoiceProfileInput {
  brand_id?: number;
  name: string;
  description?: string | null;
  tone_words?: string[];
  forbidden_words?: string[];
  slop_terms?: string[];
  example_phrases?: string[];
  example_drafts?: number[];
  generated_rules?: string | null;
  is_active?: boolean;
  tenant_id?: string;
}

function stringifyJsonArray(value: string[] | undefined): string {
  return JSON.stringify(Array.isArray(value) ? value : []);
}

function optionalBrandId(brandId?: number): number {
  if (brandId) return brandId;
  const first = db.prepare('SELECT id FROM brand_settings ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
  return first?.id ?? 1;
}

/**
 * @summary Create a new BrandVoiceProfile record.

 * @param fields - Partial fields to update.
 * @returns The created BrandVoiceProfile record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createBrandVoiceProfile(fields: BrandVoiceProfileInput): BrandVoiceProfile {
  const brandId = optionalBrandId(fields.brand_id);
  const result = db.prepare(`
    INSERT INTO brand_voice_profiles
      (brand_id, name, description, tone_words, forbidden_words, slop_terms, example_phrases, example_drafts, generated_rules, is_active, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    brandId,
    fields.name,
    fields.description ?? null,
    stringifyJsonArray(fields.tone_words),
    stringifyJsonArray(fields.forbidden_words),
    stringifyJsonArray(fields.slop_terms),
    stringifyJsonArray(fields.example_phrases),
    stringifyJsonArray(fields.example_drafts?.map(String)),
    fields.generated_rules ?? null,
    fields.is_active ? 1 : 0,
    fields.tenant_id || 'default',
  );
  return getBrandVoiceProfile(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a BrandVoiceProfile record by identifier.

 * @param id - Entity identifier.
 * @param tenantId - Optional tenant scope: when set, only rows of that tenant are returned.
 * @returns The requested BrandVoiceProfile record, or undefined if not found.
 */
export function getBrandVoiceProfile(id: number, tenantId?: string): BrandVoiceProfile | undefined {
  const row = (tenantId
    ? db.prepare('SELECT * FROM brand_voice_profiles WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM brand_voice_profiles WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid())) as BrandVoiceProfile | undefined;
  return row ?? undefined;
}

/**
 * @summary List BrandVoiceProfiles records.

 * @param brandId - Entity identifier.
 * @param tenantId - Optional tenant scope: when set, only rows of that tenant are returned.
 * @returns BrandVoiceProfile[].
 */
export function listBrandVoiceProfiles(brandId?: number, tenantId?: string): BrandVoiceProfile[] {
  if (brandId && tenantId) {
    return db.prepare('SELECT * FROM brand_voice_profiles WHERE brand_id = ? AND tenant_id = ? ORDER BY updated_at DESC, id DESC').all(brandId, tenantId) as BrandVoiceProfile[];
  }
  if (brandId) {
    return db.prepare('SELECT * FROM brand_voice_profiles WHERE brand_id = ? ORDER BY updated_at DESC, id DESC').all(brandId) as BrandVoiceProfile[];
  }
  if (tenantId) {
    return db.prepare('SELECT * FROM brand_voice_profiles WHERE tenant_id = ? ORDER BY updated_at DESC, id DESC').all(tenantId) as BrandVoiceProfile[];
  }
  return db.prepare('SELECT * FROM brand_voice_profiles ORDER BY updated_at DESC, id DESC').all() as BrandVoiceProfile[];
}

/**
 * @summary Update an existing BrandVoiceProfile record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns The updated record, or void.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateBrandVoiceProfile(id: number, fields: Partial<BrandVoiceProfileInput>, tenantId?: string): BrandVoiceProfile | undefined {
  const existing = getBrandVoiceProfile(id, tenantId);
  if (!existing) return undefined;

  const brandId = fields.brand_id !== undefined ? optionalBrandId(fields.brand_id) : existing.brand_id;
  const name = fields.name !== undefined ? fields.name : existing.name;
  const description = fields.description !== undefined ? fields.description : existing.description;
  const toneWords = fields.tone_words !== undefined ? stringifyJsonArray(fields.tone_words) : existing.tone_words;
  const forbiddenWords = fields.forbidden_words !== undefined ? stringifyJsonArray(fields.forbidden_words) : existing.forbidden_words;
  const slopTerms = fields.slop_terms !== undefined ? stringifyJsonArray(fields.slop_terms) : existing.slop_terms;
  const examplePhrases = fields.example_phrases !== undefined ? stringifyJsonArray(fields.example_phrases) : existing.example_phrases;
  const exampleDrafts = fields.example_drafts !== undefined ? stringifyJsonArray(fields.example_drafts.map(String)) : existing.example_drafts;
  const generatedRules = fields.generated_rules !== undefined ? fields.generated_rules : existing.generated_rules;
  const isActive = fields.is_active !== undefined ? (fields.is_active ? 1 : 0) : existing.is_active;

  if (tenantId) {
    db.prepare(`
    UPDATE brand_voice_profiles SET
      brand_id = ?,
      name = ?,
      description = ?,
      tone_words = ?,
      forbidden_words = ?,
      slop_terms = ?,
      example_phrases = ?,
      example_drafts = ?,
      generated_rules = ?,
      is_active = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ?
  `).run(brandId, name, description, toneWords, forbiddenWords, slopTerms, examplePhrases, exampleDrafts, generatedRules, isActive, id, tenantId);
  } else {
    db.prepare(`
    UPDATE brand_voice_profiles SET
      brand_id = ?,
      name = ?,
      description = ?,
      tone_words = ?,
      forbidden_words = ?,
      slop_terms = ?,
      example_phrases = ?,
      example_drafts = ?,
      generated_rules = ?,
      is_active = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(brandId, name, description, toneWords, forbiddenWords, slopTerms, examplePhrases, exampleDrafts, generatedRules, isActive, id);
  }

  return getBrandVoiceProfile(id);
}

/**
 * @summary Delete a BrandVoiceProfile record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteBrandVoiceProfile(id: number, tenantId?: string): boolean {
  const result = tenantId
    ? db.prepare('DELETE FROM brand_voice_profiles WHERE id = ? AND tenant_id = ?').run(id, tenantId)
    : db.prepare('DELETE FROM brand_voice_profiles WHERE id = ?').run(id);
  return result.changes > 0;
}

/**
 * @summary setActiveBrandVoiceProfile handler.

 * @param id - Entity identifier.
 * @param brandId - Entity identifier.
 * @returns BrandVoiceProfile | undefined.
 */
export function setActiveBrandVoiceProfile(id: number, brandId?: number): BrandVoiceProfile | undefined {
  const profile = getBrandVoiceProfile(id);
  if (!profile) return undefined;
  const targetBrandId = brandId ?? profile.brand_id;
  db.prepare('UPDATE brand_voice_profiles SET is_active = 0 WHERE brand_id = ?').run(targetBrandId);
  db.prepare('UPDATE brand_voice_profiles SET is_active = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
  return getBrandVoiceProfile(id);
}

/**
 * @summary deactivateBrandVoiceProfile handler.

 * @param id - Entity identifier.
 * @returns BrandVoiceProfile | undefined.
 */
export function deactivateBrandVoiceProfile(id: number): BrandVoiceProfile | undefined {
  db.prepare('UPDATE brand_voice_profiles SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
  return getBrandVoiceProfile(id);
}

/**
 * @summary Retrieve a ActiveBrandVoiceProfile record by identifier.

 * @param brandId - Entity identifier.
 * @returns The requested ActiveBrandVoiceProfile record, or undefined if not found.
 */
export function getActiveBrandVoiceProfile(brandId?: number): BrandVoiceProfile | undefined {
  const targetBrandId = brandId ?? optionalBrandId();
  return db.prepare('SELECT * FROM brand_voice_profiles WHERE brand_id = ? AND is_active = 1 LIMIT 1').get(targetBrandId) as BrandVoiceProfile | undefined;
}

/**
 * @summary List ApprovedExampleDrafts records.

 * @param limit = 100 - Maximum number of records.
 * @returns Draft[].
 */
export function listApprovedExampleDrafts(limit = 100): Draft[] {
  return db.prepare(`
    SELECT * FROM drafts
    WHERE status IN ('approved', 'published')
    ORDER BY updated_at DESC
    LIMIT ?
  `).all(limit) as Draft[];
}

// === App settings ===

/**
 * @summary Shape of a AppSetting record or payload.
 */
export interface AppSetting {
  key: string;
  value: string;
  updated_at: string;
}

/**
 * @summary Retrieve a AppSetting record by identifier.

 * @param key - Parameter.
 * @returns The requested AppSetting record, or undefined if not found.
 */
export function getAppSetting(key: string): string | undefined {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value;
}

/**
 * @summary List all AppSettings records.

 * @returns Array of AllAppSettings records.
 */
export function getAllAppSettings(): AppSetting[] {
  return db.prepare('SELECT * FROM app_settings ORDER BY key ASC').all() as AppSetting[];
}

/**
 * @summary setAppSetting handler.

 * @param key - Parameter.
 * @param value - Parameter.
 * @returns Nothing.
 */
export function setAppSetting(key: string, value: string) {
  db.prepare(`
    INSERT INTO app_settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = CURRENT_TIMESTAMP
  `).run(key, value);
}

/**
 * @summary deleteAppSetting handler.

 * @param key - Parameter.
 * @returns Nothing.
 */
export function deleteAppSetting(key: string) {
  db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
}

// === Security hardening helpers ===

/**
 * @summary Shape of a LoginAttempt record or payload.
 */
export interface LoginAttempt {
  id: number;
  ip_address: string;
  username: string | null;
  attempted_at: string;
  success: number;
}

/**
 * @summary Shape of a SecurityEvent record or payload.
 */
export interface SecurityEvent {
  id: number;
  event_type: string;
  severity: 'info' | 'warning' | 'medium' | 'high' | 'critical';
  ip_address: string | null;
  path: string | null;
  details: string | null;
  created_at: string;
}

/**
 * @summary Create a new LoginAttempt record.

 * @param ip - Parameter.
 * @param username - Username value.
 * @param success - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createLoginAttempt(ip: string, username: string | null, success: boolean) {
  db.prepare(`
    INSERT INTO login_attempts (ip_address, username, success)
    VALUES (?, ?, ?)
  `).run(ip, username ?? null, success ? 1 : 0);
}

/**
 * @summary Count FailedLoginAttempts records.

 * @param ip - Parameter.
 * @param sinceMinutes - Parameter.
 * @returns number.
 */
export function countFailedLoginAttempts(ip: string, sinceMinutes: number): number {
  const row = db.prepare(`
    SELECT COUNT(*) as c FROM login_attempts
    WHERE ip_address = ? AND success = 0 AND datetime(attempted_at) > datetime('now', '-${sinceMinutes} minutes')
  `).get(ip) as { c: number } | undefined;
  return Number(row?.c || 0);
}

/**
 * @summary Count failed login attempts for a single account (per-username lockout).
 *
 * Rotating the client IP does not help an attacker: failures accumulate per
 * username within the window regardless of the source address. Anonymous
 * attempts (username NULL) are not counted here.
 *
 * @param username - Username that attempted to log in.
 * @param sinceMinutes - Lookback window in minutes.
 * @returns Number of failed attempts in the window.
 */
export function countFailedLoginAttemptsByUsername(username: string, sinceMinutes: number): number {
  const row = db.prepare(`
    SELECT COUNT(*) as c FROM login_attempts
    WHERE username = ? AND success = 0 AND datetime(attempted_at) > datetime('now', '-${sinceMinutes} minutes')
  `).get(username) as { c: number } | undefined;
  return Number(row?.c || 0);
}

/**
 * @summary Recent failed attempt timestamps for an IP, newest first (UTC).
 *
 * Used by brute-force blocking to compute the exact instant the sliding
 * window lets the client back in, instead of a fixed-duration guess.
 *
 * @param ip - Client IP address.
 * @param sinceMinutes - Lookback window in minutes.
 * @returns attempted_at strings ("YYYY-MM-DD HH:MM:SS" UTC), newest first.
 */
export function getRecentFailedLoginAttemptTimes(ip: string, sinceMinutes: number): string[] {
  const rows = db.prepare(`
    SELECT attempted_at FROM login_attempts
    WHERE ip_address = ? AND success = 0 AND datetime(attempted_at) > datetime('now', '-${sinceMinutes} minutes')
    ORDER BY attempted_at DESC
  `).all(ip) as { attempted_at: string }[];
  return rows.map((r) => r.attempted_at);
}

/**
 * @summary Recent failed attempt timestamps for an account, newest first (UTC).
 *
 * @param username - Username that attempted to log in.
 * @param sinceMinutes - Lookback window in minutes.
 * @returns attempted_at strings ("YYYY-MM-DD HH:MM:SS" UTC), newest first.
 */
export function getRecentFailedLoginAttemptTimesByUsername(username: string, sinceMinutes: number): string[] {
  const rows = db.prepare(`
    SELECT attempted_at FROM login_attempts
    WHERE username = ? AND success = 0 AND datetime(attempted_at) > datetime('now', '-${sinceMinutes} minutes')
    ORDER BY attempted_at DESC
  `).all(username) as { attempted_at: string }[];
  return rows.map((r) => r.attempted_at);
}

/**
 * @summary Delete a OldLoginAttempts record.

 * @param olderThanMinutes - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteOldLoginAttempts(olderThanMinutes: number) {
  db.prepare(`DELETE FROM login_attempts WHERE datetime(attempted_at) < datetime('now', '-${olderThanMinutes} minutes')`).run();
}

/**
 * @summary Create a new SecurityEvent record.

 * @param event - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSecurityEvent(event: Omit<SecurityEvent, 'id' | 'created_at'>) {
  db.prepare(`
    INSERT INTO security_events (event_type, severity, ip_address, path, details)
    VALUES (?, ?, ?, ?, ?)
  `).run(event.event_type, event.severity, event.ip_address ?? null, event.path ?? null, event.details ?? null);
}

/**
 * @summary Retrieve a SecurityEvents record by identifier.

 * @param limit = 200 - Maximum number of records.
 * @param offset = 0 - Parameter.
 * @returns Array of SecurityEvents records.
 */
export function getSecurityEvents(limit = 200, offset = 0): SecurityEvent[] {
  return db.prepare(`
    SELECT * FROM security_events
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).all(limit, offset) as SecurityEvent[];
}

/**
 * @summary Count SecurityEvents records.

 * @returns number.
 */
export function countSecurityEvents(): number {
  const row = db.prepare('SELECT COUNT(*) as c FROM security_events').get() as { c: number } | undefined;
  return Number(row?.c || 0);
}

// === Backup configs ===

/**
 * @summary Shape of a BackupConfig record or payload.
 */
export interface BackupConfig {
  id: number;
  provider: 'sftp' | 's3';
  name: string;
  host: string | null;
  port: number | null;
  username: string | null;
  password: string | null;
  private_key: string | null;
  bucket: string | null;
  path: string | null;
  region: string | null;
  enabled: number;
  last_backup_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary List all BackupConfigs records.

 * @returns Array of AllBackupConfigs records.
 */
export function getAllBackupConfigs(): BackupConfig[] {
  return (db.prepare('SELECT * FROM backup_configs ORDER BY created_at DESC').all() as BackupConfig[]).map(decryptBackupConfig);
}

/**
 * @summary Retrieve a BackupConfigById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested BackupConfigById record, or undefined if not found.
 */
export function getBackupConfigById(id: number): BackupConfig | undefined {
  return decryptBackupConfig(db.prepare('SELECT * FROM backup_configs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as BackupConfig | undefined);
}

/**
 * @summary Retrieve a EnabledBackupConfigs record by identifier.

 * @returns Array of EnabledBackupConfigs records.
 */
export function getEnabledBackupConfigs(): BackupConfig[] {
  return (db.prepare('SELECT * FROM backup_configs WHERE enabled = 1 ORDER BY created_at DESC').all() as BackupConfig[]).map(decryptBackupConfig);
}

/**
 * @summary Create a new BackupConfig record.

 * @param fields - Partial fields to update.
 * @returns The created BackupConfig record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createBackupConfig(fields: {
  provider: 'sftp' | 's3';
  name: string;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  bucket?: string;
  path?: string;
  region?: string;
  enabled?: boolean;
}): BackupConfig {
  const result = db.prepare(`
    INSERT INTO backup_configs (provider, name, host, port, username, password, private_key, bucket, path, region, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.provider,
    fields.name,
    fields.host || null,
    fields.port ?? null,
    fields.username || null,
    encryptSecret(fields.password),
    encryptSecret(fields.privateKey),
    fields.bucket || null,
    fields.path || null,
    fields.region || null,
    fields.enabled !== false ? 1 : 0
  );
  return getBackupConfigById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing BackupConfig record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateBackupConfig(
  id: number,
  fields: Partial<Omit<BackupConfig, 'id' | 'created_at' | 'updated_at'>>
) {
  const existing = getBackupConfigById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE backup_configs SET
      provider = COALESCE(?, provider),
      name = COALESCE(?, name),
      host = COALESCE(?, host),
      port = COALESCE(?, port),
      username = COALESCE(?, username),
      password = COALESCE(?, password),
      private_key = COALESCE(?, private_key),
      bucket = COALESCE(?, bucket),
      path = COALESCE(?, path),
      region = COALESCE(?, region),
      enabled = COALESCE(?, enabled),
      last_backup_at = COALESCE(?, last_backup_at),
      last_error = COALESCE(?, last_error),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.provider ?? null,
    fields.name ?? null,
    fields.host ?? null,
    fields.port ?? null,
    fields.username ?? null,
    fields.password !== undefined ? encryptSecret(fields.password) : null,
    fields.private_key !== undefined ? encryptSecret(fields.private_key) : null,
    fields.bucket ?? null,
    fields.path ?? null,
    fields.region ?? null,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : null,
    fields.last_backup_at ?? null,
    fields.last_error ?? null,
    id
  );
}

/**
 * @summary Delete a BackupConfig record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteBackupConfig(id: number) {
  db.prepare('DELETE FROM backup_configs WHERE id = ?').run(id);
}

// === Image prompt references ===

/**
 * @summary Shape of a ImagePromptReference record or payload.
 */
export interface ImagePromptReference {
  id: number;
  prompt_name: string;
  filename: string;
  original_name: string | null;
  description: string | null;
  sort_order: number;
  created_at: string;
}

/**
 * @summary Retrieve a ImagePromptReferences record by identifier.

 * @param promptName - Parameter.
 * @returns Array of ImagePromptReferences records.
 */
export function getImagePromptReferences(promptName: string = 'image_master'): ImagePromptReference[] {
  return db.prepare('SELECT * FROM image_prompt_references WHERE prompt_name = ? ORDER BY sort_order ASC, id ASC').all(promptName) as ImagePromptReference[];
}

/**
 * @summary Retrieve a ImagePromptReferenceById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ImagePromptReferenceById record, or undefined if not found.
 */
export function getImagePromptReferenceById(id: number): ImagePromptReference | undefined {
  return db.prepare('SELECT * FROM image_prompt_references WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ImagePromptReference | undefined;
}

/**
 * @summary Create a new ImagePromptReference record.

 * @param filename - Parameter.
 * @param originalName - Parameter.
 * @param description - Parameter.
 * @param sortOrder = 0 - Parameter.
 * @param promptName = 'image_master' - Parameter.
 * @returns The created ImagePromptReference record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createImagePromptReference(
  filename: string,
  originalName?: string,
  description?: string,
  sortOrder = 0,
  promptName = 'image_master'
): ImagePromptReference {
  const result = db.prepare(`
    INSERT INTO image_prompt_references (prompt_name, filename, original_name, description, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `).run(promptName, filename, originalName || null, description || null, sortOrder);
  return getImagePromptReferenceById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Delete a ImagePromptReference record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteImagePromptReference(id: number) {
  db.prepare('DELETE FROM image_prompt_references WHERE id = ?').run(id);
}

/**
 * @summary ensureImagePromptReferencesDir handler.

 * @returns string.
 */
export function ensureImagePromptReferencesDir(): string {
  const dir = resolve(config.siteRoot, 'public/brand/references');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * @summary Retrieve a SocialAccountStatus record by identifier.

 * @returns The requested SocialAccountStatus record, or undefined if not found.
 */
export function getSocialAccountStatus(): Record<string, boolean> {
  const networks = [
    'linkedin',
    'twitter',
    'facebook',
    'instagram',
    'bluesky',
    'tiktok',
    'pinterest',
    'google_business',
    'youtube',
    'threads',
  ];
  const status: Record<string, boolean> = {};
  for (const network of networks) {
    const table = `${network}_accounts`;
    const row = db.prepare(`SELECT COUNT(*) as c FROM ${table} WHERE status = 'active'`).get() as any;
    status[network] = (row?.c || 0) > 0;
  }
  return status;
}

// === Resolución de nombre de cuenta para publicaciones ===

/**
 * @summary Retrieve a AccountNameByChannelAndId record by identifier.

 * @param channel - Parameter.
 * @param accountId - Entity identifier.
 * @returns The requested AccountNameByChannelAndId record, or undefined if not found.
 */
export function getAccountNameByChannelAndId(channel: string, accountId: number | null): string | null {
  if (!accountId) return null;
  let table = '';
  switch (channel) {
    case 'linkedin_personal':
    case 'linkedin_page':
    case 'linkedin_community':
      table = 'linkedin_accounts';
      break;
    case 'twitter':
      table = 'twitter_accounts';
      break;
    case 'facebook_page':
      table = 'facebook_accounts';
      break;
    case 'instagram':
      table = 'instagram_accounts';
      break;
    case 'bluesky':
      table = 'bluesky_accounts';
      break;
    case 'tiktok':
      table = 'tiktok_accounts';
      break;
    case 'pinterest':
      table = 'pinterest_accounts';
      break;
    case 'google_business':
      table = 'google_business_accounts';
      break;
    case 'youtube':
      table = 'youtube_accounts';
      break;
    case 'threads':
      table = 'threads_accounts';
      break;
  }
  if (!table) return null;
  const row = db.prepare(`SELECT name FROM ${table} WHERE id = ?`).get(accountId) as any;
  return row?.name || null;
}

// === Asset library ===

/**
 * @summary Shape of a MediaAsset record or payload.
 */
export interface MediaAsset {
  id: number;
  name: string;
  type: 'image' | 'logo' | 'font' | 'sound' | 'video';
  filename: string;
  original_name: string | null;
  folder: string;
  tags: string;
  description: string | null;
  sort_order: number;
  mime_type: string | null;
  size_bytes: number | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary List all MediaAssets records.

 * @param type - Parameter.
 * @param folder - Parameter.
 * @param search - Parameter.
 * @returns Array of AllMediaAssets records.
 */
export function getAllMediaAssets(type?: string, folder?: string, search?: string): MediaAsset[] {
  let sql = 'SELECT * FROM media_assets WHERE 1=1';
  const params: any[] = [];
  if (type) {
    sql += ' AND type = ?';
    params.push(type);
  }
  if (folder) {
    sql += ' AND folder = ?';
    params.push(folder);
  }
  if (search) {
    sql += ' AND (name LIKE ? OR description LIKE ? OR tags LIKE ?)';
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  sql += ' ORDER BY sort_order ASC, created_at DESC';
  return db.prepare(sql).all(...params) as MediaAsset[];
}

/**
 * @summary Retrieve a MediaAssetById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested MediaAssetById record, or undefined if not found.
 */
export function getMediaAssetById(id: number): MediaAsset | undefined {
  return db.prepare('SELECT * FROM media_assets WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as MediaAsset | undefined;
}

/**
 * @summary Create a new MediaAsset record.

 * @param fields - Partial fields to update.
 * @returns The created MediaAsset record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createMediaAsset(fields: {
  name: string;
  type: MediaAsset['type'];
  filename: string;
  originalName?: string;
  folder?: string;
  tags?: string[];
  description?: string;
  sortOrder?: number;
  mimeType?: string;
  sizeBytes?: number;
  createdBy?: number;
}): MediaAsset {
  const result = db.prepare(`
    INSERT INTO media_assets (name, type, filename, original_name, folder, tags, description, sort_order, mime_type, size_bytes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.type,
    fields.filename,
    fields.originalName || null,
    fields.folder || 'general',
    JSON.stringify(fields.tags || []),
    fields.description || null,
    fields.sortOrder ?? 0,
    fields.mimeType || null,
    fields.sizeBytes ?? null,
    fields.createdBy ?? null
  );
  return getMediaAssetById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing MediaAsset record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateMediaAsset(
  id: number,
  fields: Partial<Omit<MediaAsset, 'id' | 'created_at' | 'updated_at'>>
) {
  db.prepare(`
    UPDATE media_assets SET
      name = COALESCE(?, name),
      type = COALESCE(?, type),
      filename = COALESCE(?, filename),
      original_name = COALESCE(?, original_name),
      folder = COALESCE(?, folder),
      tags = COALESCE(?, tags),
      description = COALESCE(?, description),
      sort_order = COALESCE(?, sort_order),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.type ?? null,
    fields.filename ?? null,
    fields.original_name ?? null,
    fields.folder ?? null,
    fields.tags !== undefined ? fields.tags : null,
    fields.description ?? null,
    fields.sort_order ?? null,
    id
  );
}

/**
 * @summary Delete a MediaAsset record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteMediaAsset(id: number) {
  db.prepare('DELETE FROM media_assets WHERE id = ?').run(id);
}

/**
 * @summary Retrieve a MediaAssetFolders record by identifier.

 * @returns Array of MediaAssetFolders records.
 */
export function getMediaAssetFolders(): string[] {
  const rows = db.prepare('SELECT DISTINCT folder FROM media_assets ORDER BY folder').all() as { folder: string }[];
  return rows.map(r => r.folder);
}

/**
 * @summary resolveMediaAssetUrl handler.

 * @param asset - Parameter.
 * @returns string | null.
 */
export function resolveMediaAssetUrl(asset?: MediaAsset): string | null {
  if (!asset || !asset.filename) return null;
  return `/static/generated/${asset.filename}`;
}

// === Asset relations ===

/**
 * @summary Shape of a AssetRelationType record or payload.
 */
export type AssetRelationType = 'generated_from' | 'used_in' | 'variant_of' | 'repurposed_from';
/**
 * @summary Shape of a AssetEntityType record or payload.
 */
export type AssetEntityType =
  | 'draft'
  | 'publication'
  | 'image_composition'
  | 'video_job'
  | 'audio_job'
  | 'video_project'
  | 'media_asset';

/**
 * @summary Shape of a AssetRelation record or payload.
 */
export interface AssetRelation {
  id: number;
  source_type: AssetEntityType;
  source_id: number;
  target_type: AssetEntityType;
  target_id: number;
  relation_type: AssetRelationType;
  created_at: string;
}

/**
 * Creates or updates a relation between two asset entities.
 *
 * @param sourceType - Type of the source entity.
 * @param sourceId - ID of the source entity.
 * @param targetType - Type of the target entity.
 * @param targetId - ID of the target entity.
 * @param relationType - Relation type.
 * @returns The created or updated AssetRelation record.
 */
export function createAssetRelation(
  sourceType: AssetEntityType,
  sourceId: number,
  targetType: AssetEntityType,
  targetId: number,
  relationType: AssetRelationType = 'generated_from'
): AssetRelation {
  const result = db.prepare(`
    INSERT INTO asset_relations (source_type, source_id, target_type, target_id, relation_type)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(source_type, source_id, target_type, target_id, relation_type) DO UPDATE SET
      created_at = CURRENT_TIMESTAMP
  `).run(sourceType, sourceId, targetType, targetId, relationType);
  return db.prepare('SELECT * FROM asset_relations WHERE id = ?').get(Number(result.lastInsertRowid)) as AssetRelation;
}

/**
 * @summary Retrieve a RelatedAssets record by identifier.

 * @param sourceType - Parameter.
 * @param sourceId - Entity identifier.
 * @returns Array of RelatedAssets records.
 */
export function getRelatedAssets(sourceType: AssetEntityType, sourceId: number): AssetRelation[] {
  return db.prepare(`
    SELECT * FROM asset_relations
    WHERE source_type = ? AND source_id = ?
    ORDER BY created_at DESC
  `).all(sourceType, sourceId) as AssetRelation[];
}

/**
 * @summary Retrieve a RelatedSources record by identifier.

 * @param targetType - Parameter.
 * @param targetId - Entity identifier.
 * @returns Array of RelatedSources records.
 */
export function getRelatedSources(targetType: AssetEntityType, targetId: number): AssetRelation[] {
  return db.prepare(`
    SELECT * FROM asset_relations
    WHERE target_type = ? AND target_id = ?
    ORDER BY created_at DESC
  `).all(targetType, targetId) as AssetRelation[];
}

/**
 * @summary Delete a AssetRelation record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAssetRelation(id: number) {
  db.prepare('DELETE FROM asset_relations WHERE id = ?').run(id);
}

/**
 * @summary findMediaAssetByFilename handler.

 * @param filename - Parameter.
 * @returns MediaAsset | undefined.
 */
export function findMediaAssetByFilename(filename: string): MediaAsset | undefined {
  const basename = filename.split('/').pop() || filename;
  return db.prepare("SELECT * FROM media_assets WHERE filename = ? OR filename LIKE ? ORDER BY created_at DESC LIMIT 1")
    .get(basename, `%/${basename}`) as MediaAsset | undefined;
}

/**
 * Registers a generated media asset from a public path, reusing an existing asset if found.
 *
 * @param publicPath - Public URL or path of the generated asset.
 * @param type - Media asset type.
 * @param name - Optional asset name.
 * @param folder - Folder to store the asset under.
 * @returns The registered MediaAsset, or undefined if no path is provided.
 */
export function registerGeneratedMediaAsset(
  publicPath: string,
  type: MediaAsset['type'],
  name?: string,
  folder = 'generated'
): MediaAsset | undefined {
  if (!publicPath) return undefined;
  const basename = publicPath.split('/').pop() || publicPath;
  const existing = findMediaAssetByFilename(basename);
  if (existing) return existing;
  return createMediaAsset({
    name: name || basename,
    type,
    filename: basename,
    originalName: basename,
    folder,
    tags: ['generated'],
    description: `Generado automáticamente desde ${publicPath}`,
  });
}

/**
 * @summary Shape of a RelatedAssetDetail record or payload.
 */
export interface RelatedAssetDetail {
  relationId: number;
  relationType: AssetRelationType;
  targetType: AssetEntityType;
  targetId: number;
  targetName: string;
  targetUrl: string;
  previewUrl?: string;
}

function targetUrl(type: AssetEntityType, id: number): string {
  switch (type) {
    case 'draft': return `/admin/review/${id}`;
    case 'publication': return `/admin/publications`;
    case 'video_project': return `/admin/video-projects/${id}`;
    case 'video_job': return `/admin/video`;
    case 'audio_job': return `/admin/audio-jobs`;
    case 'image_composition': return `/admin/image-editor/${id}`;
    case 'media_asset': return `/admin/assets/${id}`;
    default: return '#';
  }
}

/**
 * Resolves detailed information about assets related to a source entity.
 *
 * @param sourceType - Type of the source entity.
 * @param sourceId - ID of the source entity.
 * @returns Array of related asset details.
 */
export function getRelatedAssetDetails(sourceType: AssetEntityType, sourceId: number): RelatedAssetDetail[] {
  const relations = getRelatedAssets(sourceType, sourceId);
  const results: RelatedAssetDetail[] = [];
  for (const r of relations) {
    let name = `#${r.target_id}`;
    let preview: string | undefined;
    try {
      if (r.target_type === 'draft') {
        const row = db.prepare('SELECT title, hero_image FROM drafts WHERE id = ?').get(r.target_id) as { title: string; hero_image: string | null } | undefined;
        name = row?.title || name;
        preview = row?.hero_image || undefined;
      } else if (r.target_type === 'publication') {
        const row = db.prepare('SELECT COALESCE(d.title, "Publicación #" || p.id) as title FROM publications p LEFT JOIN drafts d ON d.id = p.draft_id WHERE p.id = ?').get(r.target_id) as { title: string } | undefined;
        name = row?.title || name;
      } else if (r.target_type === 'video_project') {
        const row = db.prepare('SELECT name, output_path FROM video_projects WHERE id = ?').get(r.target_id) as { name: string; output_path: string | null } | undefined;
        name = row?.name || name;
        preview = row?.output_path || undefined;
      } else if (r.target_type === 'video_job') {
        const row = db.prepare('SELECT result_url FROM video_jobs WHERE id = ?').get(r.target_id) as { result_url: string | null } | undefined;
        name = `Video job #${r.target_id}`;
        preview = row?.result_url || undefined;
      } else if (r.target_type === 'audio_job') {
        const row = db.prepare('SELECT audio_url FROM audio_jobs WHERE id = ?').get(r.target_id) as { audio_url: string | null } | undefined;
        name = `Audio job #${r.target_id}`;
        preview = row?.audio_url || undefined;
      } else if (r.target_type === 'image_composition') {
        const row = db.prepare('SELECT name, output_path FROM image_compositions WHERE id = ?').get(r.target_id) as { name: string; output_path: string | null } | undefined;
        name = row?.name || name;
        preview = row?.output_path || undefined;
      } else if (r.target_type === 'media_asset') {
        const row = db.prepare('SELECT name, filename, type FROM media_assets WHERE id = ?').get(r.target_id) as { name: string; filename: string; type: string } | undefined;
        name = row?.name || name;
        preview = row?.filename ? `/static/generated/${row.filename}` : undefined;
      }
    } catch (err: any) {
      logger.warn('[db] Error resolviendo relación:', err.message);
    }
    results.push({
      relationId: r.id,
      relationType: r.relation_type,
      targetType: r.target_type,
      targetId: r.target_id,
      targetName: name,
      targetUrl: targetUrl(r.target_type, r.target_id),
      previewUrl: preview,
    });
  }
  return results;
}

/**
 * Resolves detailed information about source assets related to a target entity.
 *
 * @param targetType - Type of the target entity.
 * @param targetId - ID of the target entity.
 * @returns Array of related source details.
 */
export function getRelatedSourceDetails(targetType: AssetEntityType, targetId: number): RelatedAssetDetail[] {
  const relations = getRelatedSources(targetType, targetId);
  const results: RelatedAssetDetail[] = [];
  for (const r of relations) {
    let name = `#${r.source_id}`;
    let preview: string | undefined;
    try {
      if (r.source_type === 'draft') {
        const row = db.prepare('SELECT title, hero_image FROM drafts WHERE id = ?').get(r.source_id) as { title: string; hero_image: string | null } | undefined;
        name = row?.title || name;
        preview = row?.hero_image || undefined;
      } else if (r.source_type === 'publication') {
        const row = db.prepare('SELECT COALESCE(d.title, "Publicación #" || p.id) as title FROM publications p LEFT JOIN drafts d ON d.id = p.draft_id WHERE p.id = ?').get(r.source_id) as { title: string } | undefined;
        name = row?.title || name;
      } else if (r.source_type === 'video_project') {
        const row = db.prepare('SELECT name, output_path FROM video_projects WHERE id = ?').get(r.source_id) as { name: string; output_path: string | null } | undefined;
        name = row?.name || name;
        preview = row?.output_path || undefined;
      } else if (r.source_type === 'video_job') {
        const row = db.prepare('SELECT result_url FROM video_jobs WHERE id = ?').get(r.source_id) as { result_url: string | null } | undefined;
        name = `Video job #${r.source_id}`;
        preview = row?.result_url || undefined;
      } else if (r.source_type === 'audio_job') {
        const row = db.prepare('SELECT audio_url FROM audio_jobs WHERE id = ?').get(r.source_id) as { audio_url: string | null } | undefined;
        name = `Audio job #${r.source_id}`;
        preview = row?.audio_url || undefined;
      } else if (r.source_type === 'image_composition') {
        const row = db.prepare('SELECT name, output_path FROM image_compositions WHERE id = ?').get(r.source_id) as { name: string; output_path: string | null } | undefined;
        name = row?.name || name;
        preview = row?.output_path || undefined;
      } else if (r.source_type === 'media_asset') {
        const row = db.prepare('SELECT name, filename, type FROM media_assets WHERE id = ?').get(r.source_id) as { name: string; filename: string; type: string } | undefined;
        name = row?.name || name;
        preview = row?.filename ? `/static/generated/${row.filename}` : undefined;
      }
    } catch (err: any) {
      logger.warn('[db] Error resolviendo relación:', err.message);
    }
    results.push({
      relationId: r.id,
      relationType: r.relation_type,
      targetType: r.source_type,
      targetId: r.source_id,
      targetName: name,
      targetUrl: targetUrl(r.source_type, r.source_id),
      previewUrl: preview,
    });
  }
  return results;
}

// === Analytics KPIs ===

/**
 * @summary Shape of a KpiGoal record or payload.
 */
export interface KpiGoal {
  id: number;
  kpi_key: string;
  goal_value: number | null;
  goal_type: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a AnalyticsAlert record or payload.
 */
export interface AnalyticsAlert {
  id: number;
  kpi_key: string;
  condition: 'below' | 'above' | 'drop' | 'spike';
  threshold: number;
  enabled: number;
  is_read: number;
  last_triggered_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a SocialMetric record or payload.
 */
export interface SocialMetric {
  id: number;
  publication_id: number | null;
  channel: string;
  metric_date: string;
  impressions: number | null;
  reach: number | null;
  reactions: number | null;
  comments: number | null;
  shares: number | null;
  clicks: number | null;
  saves: number | null;
  followers: number | null;
  raw_json: string | null;
  created_at: string;
}

/**
 * @summary List all KpiGoals records.

 * @returns Array of AllKpiGoals records.
 */
export function getAllKpiGoals(): KpiGoal[] {
  return db.prepare('SELECT * FROM kpi_goals ORDER BY kpi_key').all() as KpiGoal[];
}

/**
 * @summary Retrieve a KpiGoalByKey record by identifier.

 * @param key - Parameter.
 * @returns The requested KpiGoalByKey record, or undefined if not found.
 */
export function getKpiGoalByKey(key: string): KpiGoal | undefined {
  return db.prepare('SELECT * FROM kpi_goals WHERE kpi_key = ?').get(key) as KpiGoal | undefined;
}

/**
 * @summary Retrieve a KpiGoalById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested KpiGoalById record, or undefined if not found.
 */
export function getKpiGoalById(id: number): KpiGoal | undefined {
  return db.prepare('SELECT * FROM kpi_goals WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as KpiGoal | undefined;
}

/**
 * @summary Create a new KpiGoal record.

 * @param key - Parameter.
 * @param value - Parameter.
 * @param goalType = 'fixed' - Parameter.
 * @param enabled = true - Parameter.
 * @returns The created KpiGoal record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createKpiGoal(key: string, value: number | null, goalType = 'fixed', enabled = true): KpiGoal {
  const result = db.prepare(`
    INSERT INTO kpi_goals (kpi_key, goal_value, goal_type, enabled)
    VALUES (?, ?, ?, ?)
  `).run(key, value ?? null, goalType, enabled ? 1 : 0);
  return db.prepare('SELECT * FROM kpi_goals WHERE id = ?').get(Number(result.lastInsertRowid)) as KpiGoal;
}

/**
 * @summary Update an existing KpiGoal record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateKpiGoal(
  id: number,
  fields: { kpi_key?: string; goal_value?: number | null; goal_type?: string; enabled?: boolean }
) {
  db.prepare(`
    UPDATE kpi_goals SET
      kpi_key = COALESCE(?, kpi_key),
      goal_value = COALESCE(?, goal_value),
      goal_type = COALESCE(?, goal_type),
      enabled = COALESCE(?, enabled),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.kpi_key ?? null,
    fields.goal_value !== undefined ? (fields.goal_value ?? null) : null,
    fields.goal_type ?? null,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : null,
    id
  );
}

/**
 * @summary Delete a KpiGoal record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteKpiGoal(id: number) {
  db.prepare('DELETE FROM kpi_goals WHERE id = ?').run(id);
}

/**
 * @summary upsertKpiGoal handler.

 * @param key - Parameter.
 * @param value - Parameter.
 * @param goalType = 'fixed' - Parameter.
 * @param enabled = true - Parameter.
 * @returns Nothing.
 */
export function upsertKpiGoal(key: string, value: number | null, goalType = 'fixed', enabled = true) {
  db.prepare(`
    INSERT INTO kpi_goals (kpi_key, goal_value, goal_type, enabled)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(kpi_key) DO UPDATE SET
      goal_value = excluded.goal_value,
      goal_type = excluded.goal_type,
      enabled = excluded.enabled,
      updated_at = CURRENT_TIMESTAMP
  `).run(key, value ?? null, goalType, enabled ? 1 : 0);
}

/**
 * @summary List all AnalyticsAlerts records.

 * @returns Array of AllAnalyticsAlerts records.
 */
export function getAllAnalyticsAlerts(): AnalyticsAlert[] {
  return db.prepare('SELECT * FROM analytics_alerts ORDER BY kpi_key').all() as AnalyticsAlert[];
}

/**
 * @summary Create a new AnalyticsAlert record.

 * @param fields - Partial fields to update.
 * @returns The created AnalyticsAlert record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createAnalyticsAlert(fields: { kpiKey: string; condition: AnalyticsAlert['condition']; threshold: number; enabled?: boolean }): AnalyticsAlert {
  const result = db.prepare(`
    INSERT INTO analytics_alerts (kpi_key, condition, threshold, enabled)
    VALUES (?, ?, ?, ?)
  `).run(fields.kpiKey, fields.condition, fields.threshold, fields.enabled !== false ? 1 : 0);
  return db.prepare('SELECT * FROM analytics_alerts WHERE id = ?').get(Number(result.lastInsertRowid)) as AnalyticsAlert;
}

/**
 * @summary Update an existing AnalyticsAlert record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAnalyticsAlert(id: number, fields: Partial<Omit<AnalyticsAlert, 'id' | 'created_at' | 'updated_at'>>) {
  db.prepare(`
    UPDATE analytics_alerts SET
      kpi_key = COALESCE(?, kpi_key),
      condition = COALESCE(?, condition),
      threshold = COALESCE(?, threshold),
      enabled = COALESCE(?, enabled),
      is_read = COALESCE(?, is_read),
      last_triggered_at = COALESCE(?, last_triggered_at),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.kpi_key ?? null,
    fields.condition ?? null,
    fields.threshold ?? null,
    fields.enabled !== undefined ? (fields.enabled ? 1 : 0) : null,
    fields.is_read !== undefined ? (fields.is_read ? 1 : 0) : null,
    fields.last_triggered_at ?? null,
    id
  );
}

/**
 * @summary markAnalyticsAlertRead handler.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function markAnalyticsAlertRead(id: number) {
  db.prepare('UPDATE analytics_alerts SET is_read = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
}

/**
 * @summary Delete a AnalyticsAlert record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAnalyticsAlert(id: number) {
  db.prepare('DELETE FROM analytics_alerts WHERE id = ?').run(id);
}

/**
 * @summary Create a new SocialMetric record.

 * @param fields - Partial fields to update.
 * @returns The created SocialMetric record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSocialMetric(fields: Omit<SocialMetric, 'id' | 'created_at'>): SocialMetric {
  const result = db.prepare(`
    INSERT INTO social_metrics (publication_id, channel, metric_date, impressions, reach, reactions, comments, shares, clicks, saves, followers, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.publication_id ?? null,
    fields.channel,
    fields.metric_date || new Date().toISOString(),
    fields.impressions ?? null,
    fields.reach ?? null,
    fields.reactions ?? null,
    fields.comments ?? null,
    fields.shares ?? null,
    fields.clicks ?? null,
    fields.saves ?? null,
    fields.followers ?? null,
    fields.raw_json ?? null
  );
  return db.prepare('SELECT * FROM social_metrics WHERE id = ?').get(Number(result.lastInsertRowid)) as SocialMetric;
}

/**
 * @summary Retrieve a SocialMetrics record by identifier.

 * @param channel - Parameter.
 * @param days = 30 - Parameter.
 * @returns Array of SocialMetrics records.
 */
export function getSocialMetrics(channel?: string, days = 30): SocialMetric[] {
  if (channel) {
    return db.prepare(`
      SELECT * FROM social_metrics
      WHERE channel = ? AND metric_date >= datetime('now', '-${days} days')
      ORDER BY metric_date DESC
    `).all(channel) as SocialMetric[];
  }
  return db.prepare(`
    SELECT * FROM social_metrics
    WHERE metric_date >= datetime('now', '-${days} days')
    ORDER BY metric_date DESC
  `).all() as SocialMetric[];
}

/**
 * @summary Retrieve a LatestSocialMetric record by identifier.

 * @param publicationId - Entity identifier.
 * @returns The requested LatestSocialMetric record, or undefined if not found.
 */
export function getLatestSocialMetric(publicationId: number): SocialMetric | undefined {
  return db.prepare(
    'SELECT * FROM social_metrics WHERE publication_id = ? ORDER BY metric_date DESC, id DESC LIMIT 1'
  ).get(publicationId) as SocialMetric | undefined;
}

// === Blog views ===

/**
 * @summary Shape of a BlogView record or payload.
 */
export interface BlogView {
  id: number;
  article_slug: string;
  view_date: string;
  referrer: string | null;
  ip_hash: string;
  created_at: string;
}

/**
 * @summary Create a new BlogView record.

 * @param slug - Parameter.
 * @param ipHash - Parameter.
 * @param referrer - Parameter.
 * @returns The created BlogView record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createBlogView(slug: string, ipHash: string, referrer?: string): BlogView {
  const result = db.prepare(`
    INSERT INTO blog_views (article_slug, ip_hash, referrer)
    VALUES (?, ?, ?)
  `).run(slug, ipHash, referrer || null);
  return db.prepare('SELECT * FROM blog_views WHERE id = ?').get(Number(result.lastInsertRowid)) as BlogView;
}

/**
 * @summary Count BlogViewsToday records.

 * @param slug - Parameter.
 * @param ipHash - Parameter.
 * @returns number.
 */
export function countBlogViewsToday(slug: string, ipHash: string): number {
  const row = db.prepare(`
    SELECT COUNT(*) as c FROM blog_views
    WHERE article_slug = ? AND ip_hash = ? AND view_date >= date('now')
  `).get(slug, ipHash) as { c: number } | undefined;
  return row?.c ?? 0;
}

/**
 * @summary Retrieve a BlogViewsSummary record by identifier.

 * @param days = 30 - Parameter.
 * @returns Nothing.
 */
export function getBlogViewsSummary(days = 30): { article_slug: string; views: number }[] {
  return db.prepare(`
    SELECT article_slug, COUNT(*) as views
    FROM blog_views
    WHERE view_date >= datetime('now', '-${days} days')
    GROUP BY article_slug
    ORDER BY views DESC
  `).all() as { article_slug: string; views: number }[];
}

/**
 * @summary Retrieve a BlogViewsDaily record by identifier.

 * @param days = 30 - Parameter.
 * @returns Nothing.
 */
export function getBlogViewsDaily(days = 30): { date: string; views: number }[] {
  return db.prepare(`
    SELECT date(view_date) as date, COUNT(*) as views
    FROM blog_views
    WHERE view_date >= datetime('now', '-${days} days')
    GROUP BY date(view_date)
    ORDER BY date ASC
  `).all() as { date: string; views: number }[];
}

/**
 * @summary Retrieve a BlogPublicationBySlug record by identifier.

 * @param slug - Parameter.
 * @returns The requested BlogPublicationBySlug record, or undefined if not found.
 */
export function getBlogPublicationBySlug(slug: string): Publication | undefined {
  return db.prepare(`
    SELECT * FROM publications
    WHERE channel = 'blog' AND (external_id = ? OR url LIKE ?)
    ORDER BY published_at DESC
    LIMIT 1
  `).get(slug, `%${slug}%`) as Publication | undefined;
}

/**
 * @summary incrementPublicationViewCount handler.

 * @param publicationId - Entity identifier.
 * @returns Nothing.
 */
export function incrementPublicationViewCount(publicationId: number) {
  db.prepare('UPDATE publications SET view_count = view_count + 1 WHERE id = ?').run(publicationId);
}

// === Help progress ===

/**
 * @summary Shape of a HelpProgress record or payload.
 */
export interface HelpProgress {
  id: number;
  user_id: number;
  checklist_key: string;
  completed: number;
  updated_at: string;
}

/**
 * @summary Retrieve a HelpProgress record by identifier.

 * @param userId - Entity identifier.
 * @returns The requested HelpProgress record, or undefined if not found.
 */
export function getHelpProgress(userId: number): Record<string, boolean> {
  const rows = db.prepare('SELECT checklist_key, completed FROM help_progress WHERE user_id = ?').all(userId) as { checklist_key: string; completed: number }[];
  const result: Record<string, boolean> = {};
  for (const row of rows) {
    result[row.checklist_key] = row.completed === 1;
  }
  return result;
}

/**
 * @summary setHelpProgress handler.

 * @param userId - Entity identifier.
 * @param checklistKey - Parameter.
 * @param completed - Parameter.
 * @returns Nothing.
 */
export function setHelpProgress(userId: number, checklistKey: string, completed: boolean) {
  db.prepare(`
    INSERT INTO help_progress (user_id, checklist_key, completed)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id, checklist_key) DO UPDATE SET
      completed = excluded.completed,
      updated_at = CURRENT_TIMESTAMP
  `).run(userId, checklistKey, completed ? 1 : 0);
}

// === Audio configs ===

/**
 * @summary Shape of a AudioConfig record or payload.
 */
export interface AudioConfig {
  id: number;
  provider: string;
  name: string;
  api_key: string | null;
  endpoint: string | null;
  model: string | null;
  sort_order: number;
  is_default: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary List all AudioConfigs records.

 * @returns Array of AllAudioConfigs records.
 */
export function getAllAudioConfigs(): AudioConfig[] {
  return (db.prepare('SELECT * FROM audio_configs ORDER BY sort_order ASC, updated_at DESC').all() as AudioConfig[]).map(decryptAudioConfig);
}

/**
 * @summary Retrieve a AudioConfigById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AudioConfigById record, or undefined if not found.
 */
export function getAudioConfigById(id: number): AudioConfig | undefined {
  return decryptAudioConfig(db.prepare('SELECT * FROM audio_configs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as AudioConfig | undefined);
}

/**
 * @summary Retrieve a DefaultAudioConfig record by identifier.

 * @returns The requested DefaultAudioConfig record, or undefined if not found.
 */
export function getDefaultAudioConfig(): AudioConfig | undefined {
  return decryptAudioConfig(db.prepare('SELECT * FROM audio_configs WHERE is_active = 1 AND is_default = 1 ORDER BY sort_order ASC, id DESC LIMIT 1').get() as AudioConfig | undefined);
}

/**
 * @summary Create a new AudioConfig record.

 * @param provider - Entity identifier.
 * @param name - Parameter.
 * @param model - Parameter.
 * @param endpoint - Parameter.
 * @param apiKey - Parameter.
 * @param isDefault = false - Parameter.
 * @param isActive = true - Parameter.
 * @returns The created AudioConfig record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createAudioConfig(
  provider: string,
  name: string,
  model: string,
  endpoint?: string,
  apiKey?: string,
  isDefault = false,
  isActive = true
): AudioConfig {
  if (isDefault) {
    db.prepare('UPDATE audio_configs SET is_default = 0').run();
  }
  const maxRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 as next FROM audio_configs').get() as { next: number };
  const result = db.prepare(`
    INSERT INTO audio_configs (provider, name, endpoint, api_key, model, sort_order, is_default, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(provider, name, endpoint || null, encryptSecret(apiKey), model, maxRow.next, isDefault ? 1 : 0, isActive ? 1 : 0);
  return getAudioConfigById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update an existing AudioConfig record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAudioConfig(
  id: number,
  fields: Partial<Omit<AudioConfig, 'id' | 'created_at' | 'updated_at'>>
) {
  const existing = getAudioConfigById(id);
  if (!existing) return;
  if (fields.is_default) {
    db.prepare('UPDATE audio_configs SET is_default = 0').run();
  }
  db.prepare(`
    UPDATE audio_configs SET
      provider = COALESCE(?, provider),
      name = COALESCE(?, name),
      endpoint = COALESCE(?, endpoint),
      api_key = COALESCE(?, api_key),
      model = COALESCE(?, model),
      sort_order = COALESCE(?, sort_order),
      is_default = COALESCE(?, is_default),
      is_active = COALESCE(?, is_active),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.provider ?? null,
    fields.name ?? null,
    fields.endpoint ?? null,
    fields.api_key !== undefined ? encryptSecret(fields.api_key) : null,
    fields.model ?? null,
    fields.sort_order ?? null,
    fields.is_default !== undefined ? (fields.is_default ? 1 : 0) : null,
    fields.is_active !== undefined ? (fields.is_active ? 1 : 0) : null,
    id
  );
}

/**
 * @summary Update an existing AudioConfigSortOrder record.

 * @param id - Entity identifier.
 * @param sortOrder - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAudioConfigSortOrder(id: number, sortOrder: number) {
  db.prepare('UPDATE audio_configs SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(sortOrder, id);
}

/**
 * @summary Delete a AudioConfig record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAudioConfig(id: number) {
  db.prepare('DELETE FROM audio_configs WHERE id = ?').run(id);
}

// === Audio jobs ===

/**
 * @summary Shape of a AudioJob record or payload.
 */
export interface AudioJob {
  id: number;
  draft_id: number | null;
  post_id: number | null;
  video_project_id: number | null;
  config_id: number;
  provider: string;
  status: 'pending' | 'processing' | 'succeeded' | 'failed' | 'canceled';
  prompt: string;
  audio_url: string | null;
  local_path: string | null;
  duration: number | null;
  error: string | null;
  created_at: string;
  updated_at: string;
  metadata: string;
}

/**
 * @summary Create a new AudioJob record.

 * @param draftId - Entity identifier.
 * @param postId - Entity identifier.
 * @param videoProjectId - Entity identifier.
 * @param configId - Entity identifier.
 * @param provider - Entity identifier.
 * @param prompt - Parameter.
 * @param metadata - Parameter.
 * @returns The created AudioJob record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createAudioJob(
  draftId: number | null,
  postId: number | null,
  videoProjectId: number | null,
  configId: number,
  provider: string,
  prompt: string,
  metadata: Record<string, any> = {}
): AudioJob {
  const result = db.prepare(`
    INSERT INTO audio_jobs (draft_id, post_id, video_project_id, config_id, provider, status, prompt, metadata)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(draftId ?? null, postId ?? null, videoProjectId ?? null, configId, provider, prompt, JSON.stringify(metadata));
  return getAudioJob(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AudioJob record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AudioJob record, or undefined if not found.
 */
export function getAudioJob(id: number): AudioJob | undefined {
  return db.prepare('SELECT * FROM audio_jobs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as AudioJob | undefined;
}

/**
 * @summary List AudioJobs records.

 * @param limit = 50 - Maximum number of records.
 * @returns AudioJob[].
 */
export function listAudioJobs(limit = 50): AudioJob[] {
  return db.prepare('SELECT * FROM audio_jobs ORDER BY created_at DESC LIMIT ?').all(limit) as AudioJob[];
}

/**
 * @summary Retrieve a AudioJobsByDraft record by identifier.

 * @param draftId - Entity identifier.
 * @returns Array of AudioJobsByDraft records.
 */
export function getAudioJobsByDraft(draftId: number): AudioJob[] {
  return db.prepare('SELECT * FROM audio_jobs WHERE draft_id = ? ORDER BY created_at DESC').all(draftId) as AudioJob[];
}

/**
 * @summary Retrieve a AudioJobsByPost record by identifier.

 * @param postId - Entity identifier.
 * @returns Array of AudioJobsByPost records.
 */
export function getAudioJobsByPost(postId: number): AudioJob[] {
  return db.prepare('SELECT * FROM audio_jobs WHERE post_id = ? ORDER BY created_at DESC').all(postId) as AudioJob[];
}

/**
 * @summary Retrieve a AudioJobsByVideoProject record by identifier.

 * @param videoProjectId - Entity identifier.
 * @returns Array of AudioJobsByVideoProject records.
 */
export function getAudioJobsByVideoProject(videoProjectId: number): AudioJob[] {
  return db.prepare('SELECT * FROM audio_jobs WHERE video_project_id = ? ORDER BY created_at DESC').all(videoProjectId) as AudioJob[];
}

/**
 * @summary Update an existing AudioJob record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAudioJob(
  id: number,
  fields: {
    status?: AudioJob['status'];
    audioUrl?: string | null;
    localPath?: string | null;
    duration?: number | null;
    error?: string | null;
    metadata?: Record<string, any>;
    videoProjectId?: number | null;
  }
) {
  const metadataJson = fields.metadata !== undefined ? JSON.stringify(fields.metadata) : undefined;
  db.prepare(`
    UPDATE audio_jobs SET
      status = COALESCE(?, status),
      audio_url = COALESCE(?, audio_url),
      local_path = COALESCE(?, local_path),
      duration = COALESCE(?, duration),
      error = COALESCE(?, error),
      metadata = COALESCE(?, metadata),
      video_project_id = COALESCE(?, video_project_id),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.status ?? null,
    fields.audioUrl ?? null,
    fields.localPath ?? null,
    fields.duration ?? null,
    fields.error ?? null,
    metadataJson ?? null,
    fields.videoProjectId !== undefined ? fields.videoProjectId : null,
    id
  );
}

/**
 * @summary Delete a AudioJob record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAudioJob(id: number) {
  db.prepare('DELETE FROM audio_jobs WHERE id = ?').run(id);
}

// === Social intelligence ===

/**
 * @summary Shape of a SocialInsight record or payload.
 */
export interface SocialInsight {
  id: number;
  insight_type: 'trend' | 'recommendation' | 'prediction' | 'creative_rank' | 'weekly_summary';
  channel: string | null;
  title: string;
  description: string;
  data_json: string | null;
  generated_by: string;
  dismissed: number;
  created_at: string;
}

/**
 * @summary Shape of a SocialContentScore record or payload.
 */
export interface SocialContentScore {
  id: number;
  publication_id: number | null;
  channel: string;
  score: number;
  factors_json: string | null;
  created_at: string;
}

/**
 * @summary Create a new SocialInsight record.

 * @param fields - Partial fields to update.
 * @returns The created SocialInsight record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSocialInsight(fields: {
  insightType: SocialInsight['insight_type'];
  channel?: string | null;
  title: string;
  description: string;
  dataJson?: Record<string, any>;
  generatedBy?: string;
}): SocialInsight {
  const result = db.prepare(`
    INSERT INTO social_insights (insight_type, channel, title, description, data_json, generated_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    fields.insightType,
    fields.channel ?? null,
    fields.title,
    fields.description,
    fields.dataJson ? JSON.stringify(fields.dataJson) : null,
    fields.generatedBy ?? 'ai'
  );
  return getSocialInsightById(Number(result.lastInsertRowid))!;
}

/**
 * @summary List SocialInsights records.

 * @param filters - Parameter.
 * @returns SocialInsight[].
 */
export function listSocialInsights(filters?: { channel?: string; type?: string; dismissed?: boolean; limit?: number }): SocialInsight[] {
  let sql = 'SELECT * FROM social_insights WHERE 1=1';
  const params: any[] = [];
  if (filters?.channel) {
    sql += ' AND channel = ?';
    params.push(filters.channel);
  }
  if (filters?.type) {
    sql += ' AND insight_type = ?';
    params.push(filters.type);
  }
  if (filters?.dismissed !== undefined) {
    sql += ' AND dismissed = ?';
    params.push(filters.dismissed ? 1 : 0);
  } else {
    sql += ' AND dismissed = 0';
  }
  sql += ' ORDER BY created_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as SocialInsight[];
}

/**
 * @summary Retrieve a SocialInsightById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested SocialInsightById record, or undefined if not found.
 */
export function getSocialInsightById(id: number): SocialInsight | undefined {
  return db.prepare('SELECT * FROM social_insights WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as SocialInsight | undefined;
}

/**
 * @summary dismissSocialInsight handler.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function dismissSocialInsight(id: number) {
  db.prepare('UPDATE social_insights SET dismissed = 1 WHERE id = ?').run(id);
}

/**
 * @summary Delete a SocialInsight record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteSocialInsight(id: number) {
  db.prepare('DELETE FROM social_insights WHERE id = ?').run(id);
}

/**
 * @summary Create a new SocialContentScore record.

 * @param fields - Partial fields to update.
 * @returns The created SocialContentScore record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSocialContentScore(fields: {
  publicationId?: number | null;
  channel: string;
  score: number;
  factors?: Record<string, any>;
}): SocialContentScore {
  const result = db.prepare(`
    INSERT INTO social_content_scores (publication_id, channel, score, factors_json)
    VALUES (?, ?, ?, ?)
  `).run(
    fields.publicationId ?? null,
    fields.channel,
    fields.score,
    fields.factors ? JSON.stringify(fields.factors) : null
  );
  return getSocialContentScoreById(Number(result.lastInsertRowid))!;
}

function getSocialContentScoreById(id: number): SocialContentScore | undefined {
  return db.prepare('SELECT * FROM social_content_scores WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as SocialContentScore | undefined;
}

/**
 * @summary Retrieve a SocialContentScores record by identifier.

 * @param publicationId - Entity identifier.
 * @returns Array of SocialContentScores records.
 */
export function getSocialContentScores(publicationId: number): SocialContentScore[] {
  return db.prepare('SELECT * FROM social_content_scores WHERE publication_id = ? ORDER BY created_at DESC').all(publicationId) as SocialContentScore[];
}

/**
 * @summary Retrieve a LatestSocialContentScore record by identifier.

 * @param publicationId - Entity identifier.
 * @param channel - Parameter.
 * @returns The requested LatestSocialContentScore record, or undefined if not found.
 */
export function getLatestSocialContentScore(publicationId: number, channel?: string): SocialContentScore | undefined {
  if (channel) {
    return db.prepare('SELECT * FROM social_content_scores WHERE publication_id = ? AND channel = ? ORDER BY created_at DESC LIMIT 1').get(publicationId, channel) as SocialContentScore | undefined;
  }
  return db.prepare('SELECT * FROM social_content_scores WHERE publication_id = ? ORDER BY created_at DESC LIMIT 1').get(publicationId) as SocialContentScore | undefined;
}

// === Account health logs ===

/**
 * @summary Shape of a AccountHealthLog record or payload.
 */
export interface AccountHealthLog {
  id: number;
  channel: string;
  account_id: number;
  status: string;
  scopes_json: string | null;
  expires_at: string | null;
  error_message: string | null;
  checked_at: string;
}

/**
 * @summary Create a new AccountHealthLog record.

 * @param fields - Partial fields to update.
 * @returns The created AccountHealthLog record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createAccountHealthLog(fields: {
  channel: string;
  accountId: number;
  status: string;
  scopes?: string[];
  expiresAt?: string | null;
  errorMessage?: string | null;
}): AccountHealthLog {
  const result = db.prepare(`
    INSERT INTO account_health_logs (channel, account_id, status, scopes_json, expires_at, error_message)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    fields.channel,
    fields.accountId,
    fields.status,
    fields.scopes ? JSON.stringify(fields.scopes) : null,
    fields.expiresAt ?? null,
    fields.errorMessage ?? null
  );
  return getAccountHealthLogById(Number(result.lastInsertRowid))!;
}

function getAccountHealthLogById(id: number): AccountHealthLog | undefined {
  return db.prepare('SELECT * FROM account_health_logs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as AccountHealthLog | undefined;
}

/**
 * @summary Retrieve a LatestAccountHealthLog record by identifier.

 * @param channel - Parameter.
 * @param accountId - Entity identifier.
 * @returns The requested LatestAccountHealthLog record, or undefined if not found.
 */
export function getLatestAccountHealthLog(channel: string, accountId: number): AccountHealthLog | undefined {
  return db.prepare('SELECT * FROM account_health_logs WHERE channel = ? AND account_id = ? ORDER BY checked_at DESC LIMIT 1')
    .get(channel, accountId) as AccountHealthLog | undefined;
}

/**
 * @summary Retrieve a AccountHealthLogs record by identifier.

 * @param channel - Parameter.
 * @param accountId - Entity identifier.
 * @param limit = 100 - Maximum number of records.
 * @returns Array of AccountHealthLogs records.
 */
export function getAccountHealthLogs(channel?: string, accountId?: number, limit = 100): AccountHealthLog[] {
  let sql = 'SELECT * FROM account_health_logs WHERE 1=1';
  const params: any[] = [];
  if (channel) {
    sql += ' AND channel = ?';
    params.push(channel);
  }
  if (accountId !== undefined) {
    sql += ' AND account_id = ?';
    params.push(accountId);
  }
  sql += ' ORDER BY checked_at DESC LIMIT ?';
  params.push(limit);
  return db.prepare(sql).all(...params) as AccountHealthLog[];
}

// === Social inbox items ===

/**
 * @summary Shape of a SocialInboxItem record or payload.
 */
export interface SocialInboxItem {
  id: number;
  channel: string;
  account_id: number;
  external_item_id: string;
  item_type: 'comment' | 'mention' | 'dm' | 'review';
  author_name: string | null;
  author_handle: string | null;
  content: string | null;
  url: string | null;
  status: 'unread' | 'read' | 'replied' | 'archived' | 'pending_approval' | 'pending' | 'auto';
  replied_with_publication_id: number | null;
  raw_json: string | null;
  sentiment: string | null;
  sentiment_score?: number | null;
  priority: string | null;
  suggested_reply: string | null;
  fetched_at: string;
}

/**
 * @summary Shape of a SocialInboxReply record or payload.
 */
export interface SocialInboxReply {
  id: number;
  inbox_item_id: number;
  content: string;
  sent_by: number | null;
  sent_at: string;
  status: 'sending' | 'sent' | 'pending_manual' | 'failed' | 'auto_queued';
  external_id: string | null;
  error_message: string | null;
  source: 'manual' | 'sgchat' | 'system';
}

/**
 * @summary Shape of a SocialReply record or payload.
 */
export interface SocialReply {
  id: number;
  inbox_item_id: number;
  platform: string;
  text: string;
  status: 'pending_approval' | 'approved' | 'rejected' | 'posted' | 'failed';
  error_message: string | null;
  remote_post_id: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a SavedReply record or payload.
 */
export interface SavedReply {
  id: number;
  name: string;
  network: string;
  content: string;
  placeholders: string;
  tags: string;
  usage_count: number;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Create a new SocialInboxItem record.

 * @param fields - Partial fields to update.
 * @returns The created SocialInboxItem record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSocialInboxItem(fields: Omit<SocialInboxItem, 'id' | 'fetched_at'>): SocialInboxItem {
  const existing = db.prepare('SELECT id FROM social_inbox_items WHERE channel = ? AND account_id = ? AND external_item_id = ?')
    .get(fields.channel, fields.account_id, fields.external_item_id) as { id: number } | undefined;
  if (existing) {
    db.prepare(`
      UPDATE social_inbox_items SET
        item_type = COALESCE(?, item_type),
        author_name = COALESCE(?, author_name),
        author_handle = COALESCE(?, author_handle),
        content = COALESCE(?, content),
        url = COALESCE(?, url),
        raw_json = COALESCE(?, raw_json),
        sentiment = COALESCE(?, sentiment),
        sentiment_score = COALESCE(?, sentiment_score),
        fetched_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      fields.item_type,
      fields.author_name ?? null,
      fields.author_handle ?? null,
      fields.content ?? null,
      fields.url ?? null,
      fields.raw_json ?? null,
      fields.sentiment ?? null,
      fields.sentiment_score ?? null,
      existing.id
    );
    return getSocialInboxItemById(existing.id)!;
  }

  const result = db.prepare(`
    INSERT INTO social_inbox_items (channel, account_id, external_item_id, item_type, author_name, author_handle, content, url, status, replied_with_publication_id, raw_json, sentiment, sentiment_score)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.channel,
    fields.account_id,
    fields.external_item_id,
    fields.item_type,
    fields.author_name ?? null,
    fields.author_handle ?? null,
    fields.content ?? null,
    fields.url ?? null,
    fields.status ?? 'unread',
    fields.replied_with_publication_id ?? null,
    fields.raw_json ?? null,
    fields.sentiment ?? null,
    fields.sentiment_score ?? null
  );
  return getSocialInboxItemById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a SocialInboxItemById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested SocialInboxItemById record, or undefined if not found.
 */
export function getSocialInboxItemById(id: number): SocialInboxItem | undefined {
  return db.prepare('SELECT * FROM social_inbox_items WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as SocialInboxItem | undefined;
}

/**
 * @summary Retrieve a SocialInboxItem by its external identity.
 * @description Mirrors the existence SELECT of {@link createSocialInboxItem}
 * (UNIQUE channel + account_id + external_item_id). Lets callers detect
 * first-seen vs. reprocessed inbox items (idempotency, CW-140).
 * @param channel - Channel the item came from.
 * @param accountId - Internal account id.
 * @param externalItemId - Id assigned by the channel/platform.
 * @returns The matching record, or undefined if not found.
 */
export function getSocialInboxItemByExternalId(
  channel: string,
  accountId: number,
  externalItemId: string
): SocialInboxItem | undefined {
  return db.prepare('SELECT * FROM social_inbox_items WHERE channel = ? AND account_id = ? AND external_item_id = ?')
    .get(channel, accountId, externalItemId) as SocialInboxItem | undefined;
}

/**
 * @summary Shape of a SocialInboxFilters record or payload.
 */
export interface SocialInboxFilters {
  status?: string;
  channel?: string;
  accountId?: number;
  itemType?: string;
  since?: string;
  until?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

/**
 * @summary Retrieve a SocialInboxItems record by identifier.

 * @param filters - Parameter.
 * @returns Array of SocialInboxItems records.
 */
export function getSocialInboxItems(filters?: SocialInboxFilters): SocialInboxItem[] {
  let sql = 'SELECT * FROM social_inbox_items WHERE 1=1';
  const params: any[] = [];
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.channel) {
    sql += ' AND channel = ?';
    params.push(filters.channel);
  }
  if (filters?.accountId !== undefined) {
    sql += ' AND account_id = ?';
    params.push(filters.accountId);
  }
  if (filters?.itemType) {
    sql += ' AND item_type = ?';
    params.push(filters.itemType);
  }
  if (filters?.since) {
    sql += ' AND fetched_at >= ?';
    params.push(filters.since);
  }
  if (filters?.until) {
    sql += ' AND fetched_at <= ?';
    params.push(filters.until);
  }
  if (filters?.search) {
    sql += " AND (content LIKE ? OR author_name LIKE ? OR author_handle LIKE ?)";
    const like = `%${filters.search}%`;
    params.push(like, like, like);
  }
  sql += ' ORDER BY fetched_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  if (filters?.offset) {
    sql += ' OFFSET ?';
    params.push(filters.offset);
  }
  return db.prepare(sql).all(...params) as SocialInboxItem[];
}

/**
 * @summary Count SocialInboxItems records.

 * @param filters - Parameter.
 * @returns number.
 */
export function countSocialInboxItems(filters?: Omit<SocialInboxFilters, 'limit' | 'offset'>): number {
  let sql = 'SELECT COUNT(*) as c FROM social_inbox_items WHERE 1=1';
  const params: any[] = [];
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.channel) {
    sql += ' AND channel = ?';
    params.push(filters.channel);
  }
  if (filters?.accountId !== undefined) {
    sql += ' AND account_id = ?';
    params.push(filters.accountId);
  }
  if (filters?.itemType) {
    sql += ' AND item_type = ?';
    params.push(filters.itemType);
  }
  if (filters?.since) {
    sql += ' AND fetched_at >= ?';
    params.push(filters.since);
  }
  if (filters?.until) {
    sql += ' AND fetched_at <= ?';
    params.push(filters.until);
  }
  if (filters?.search) {
    sql += " AND (content LIKE ? OR author_name LIKE ? OR author_handle LIKE ?)";
    const like = `%${filters.search}%`;
    params.push(like, like, like);
  }
  const row = db.prepare(sql).get(...params) as { c: number } | undefined;
  return row?.c || 0;
}

/**
 * @summary markSocialInboxItemStatus handler.

 * @param id - Entity identifier.
 * @param status - Parameter.
 * @param repliedWithPublicationId - Entity identifier.
 * @returns Nothing.
 */
export function markSocialInboxItemStatus(id: number, status: SocialInboxItem['status'], repliedWithPublicationId?: number | null) {
  db.prepare(`
    UPDATE social_inbox_items SET
      status = ?,
      replied_with_publication_id = COALESCE(?, replied_with_publication_id),
      fetched_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(status, repliedWithPublicationId ?? null, id);
}

/**
 * @summary archiveSocialInboxItem handler.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function archiveSocialInboxItem(id: number) {
  markSocialInboxItemStatus(id, 'archived');
}

/**
 * @summary Count UnreadSocialInboxItems records.

 * @param channel - Parameter.
 * @returns number.
 */
export function countUnreadSocialInboxItems(channel?: string): number {
  if (channel) {
    const row = db.prepare('SELECT COUNT(*) as c FROM social_inbox_items WHERE status = \'unread\' AND channel = ?').get(channel) as any;
    return row?.c || 0;
  }
  const row = db.prepare('SELECT COUNT(*) as c FROM social_inbox_items WHERE status = \'unread\'').get() as any;
  return row?.c || 0;
}

/**
 * @summary Update an existing SocialInboxItem record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateSocialInboxItem(
  id: number,
  fields: Partial<Pick<SocialInboxItem, 'sentiment' | 'sentiment_score' | 'priority' | 'suggested_reply' | 'status'>>
) {
  db.prepare(`
    UPDATE social_inbox_items SET
      sentiment = COALESCE(?, sentiment),
      sentiment_score = COALESCE(?, sentiment_score),
      priority = COALESCE(?, priority),
      suggested_reply = COALESCE(?, suggested_reply),
      status = COALESCE(?, status),
      fetched_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.sentiment ?? null,
    fields.sentiment_score ?? null,
    fields.priority ?? null,
    fields.suggested_reply ?? null,
    fields.status ?? null,
    id
  );
}

// === Social replies (HITL) ===

/**
 * @summary Create a new SocialReply record.

 * @param fields - Partial fields to update.
 * @returns The created SocialReply record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSocialReply(fields: {
  inbox_item_id: number;
  platform: string;
  text: string;
  status?: SocialReply['status'];
  error_message?: string | null;
  remote_post_id?: string | null;
}): SocialReply {
  const result = db.prepare(`
    INSERT INTO social_replies (inbox_item_id, platform, text, status, error_message, remote_post_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    fields.inbox_item_id,
    fields.platform,
    fields.text,
    fields.status ?? 'pending_approval',
    fields.error_message ?? null,
    fields.remote_post_id ?? null
  );
  return getSocialReplyById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a SocialReplyById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested SocialReplyById record, or undefined if not found.
 */
export function getSocialReplyById(id: number): SocialReply | undefined {
  return db.prepare('SELECT * FROM social_replies WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as SocialReply | undefined;
}

/**
 * @summary List SocialReplies records.

 * @param filters - Parameter.
 * @returns SocialReply[].
 */
export function listSocialReplies(filters?: { inbox_item_id?: number; platform?: string; status?: string; limit?: number }): SocialReply[] {
  let sql = 'SELECT * FROM social_replies WHERE 1=1';
  const params: any[] = [];
  if (filters?.inbox_item_id !== undefined) {
    sql += ' AND inbox_item_id = ?';
    params.push(filters.inbox_item_id);
  }
  if (filters?.platform) {
    sql += ' AND platform = ?';
    params.push(filters.platform);
  }
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  sql += ' ORDER BY created_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as SocialReply[];
}

/**
 * @summary Update an existing SocialReplyStatus record.

 * @param id - Entity identifier.
 * @param status - Parameter.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateSocialReplyStatus(
  id: number,
  status: SocialReply['status'],
  fields?: Partial<Pick<SocialReply, 'error_message' | 'remote_post_id'>>
) {
  db.prepare(`
    UPDATE social_replies SET
      status = ?,
      error_message = COALESCE(?, error_message),
      remote_post_id = COALESCE(?, remote_post_id),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(status, fields?.error_message ?? null, fields?.remote_post_id ?? null, id);
}

// === Unified inbox replies history ===

/**
 * @summary Create a new SocialInboxReply record.

 * @param fields - Partial fields to update.
 * @returns The created SocialInboxReply record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSocialInboxReply(fields: {
  inbox_item_id: number;
  content: string;
  sent_by?: number | null;
  status?: SocialInboxReply['status'];
  external_id?: string | null;
  error_message?: string | null;
  source?: SocialInboxReply['source'];
}): SocialInboxReply {
  const result = db.prepare(`
    INSERT INTO social_inbox_replies (inbox_item_id, content, sent_by, status, external_id, error_message, source)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.inbox_item_id,
    fields.content,
    fields.sent_by ?? null,
    fields.status ?? 'sending',
    fields.external_id ?? null,
    fields.error_message ?? null,
    fields.source ?? 'manual'
  );
  return getSocialInboxReplyById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a SocialInboxReplyById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested SocialInboxReplyById record, or undefined if not found.
 */
export function getSocialInboxReplyById(id: number): SocialInboxReply | undefined {
  return db.prepare('SELECT * FROM social_inbox_replies WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as SocialInboxReply | undefined;
}

/**
 * @summary List SocialInboxReplies records.

 * @param filters - Parameter.
 * @returns SocialInboxReply[].
 */
export function listSocialInboxReplies(filters?: { inbox_item_id?: number; status?: string; source?: string; limit?: number }): SocialInboxReply[] {
  let sql = 'SELECT * FROM social_inbox_replies WHERE 1=1';
  const params: any[] = [];
  if (filters?.inbox_item_id !== undefined) {
    sql += ' AND inbox_item_id = ?';
    params.push(filters.inbox_item_id);
  }
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.source) {
    sql += ' AND source = ?';
    params.push(filters.source);
  }
  sql += ' ORDER BY sent_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as SocialInboxReply[];
}

/**
 * @summary Update an existing SocialInboxReplyStatus record.

 * @param id - Entity identifier.
 * @param status - Parameter.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateSocialInboxReplyStatus(
  id: number,
  status: SocialInboxReply['status'],
  fields?: Partial<Pick<SocialInboxReply, 'external_id' | 'error_message'>>
) {
  db.prepare(`
    UPDATE social_inbox_replies SET
      status = ?,
      external_id = COALESCE(?, external_id),
      error_message = COALESCE(?, error_message)
    WHERE id = ?
  `).run(status, fields?.external_id ?? null, fields?.error_message ?? null, id);
}

// === SgChat automation toggles per network ===

const SGCHAT_AUTO_CHANNELS = [
  'linkedin',
  'twitter',
  'facebook_page',
  'instagram',
  'bluesky',
  'tiktok',
  'pinterest',
  'google_business',
  'youtube',
  'threads',
  'mastodon',
  'whatsapp',
];

/**
 * @summary sgChatAutoReplyKey handler.

 * @param channel - Parameter.
 * @returns string.
 */
export function sgChatAutoReplyKey(channel: string): string {
  return `sgchat_auto_reply_${channel}`;
}

/**
 * @summary Retrieve a SgChatAutoReply record by identifier.

 * @param channel - Parameter.
 * @returns The requested SgChatAutoReply record, or undefined if not found.
 */
export function getSgChatAutoReply(channel: string): boolean {
  const value = getAppSetting(sgChatAutoReplyKey(channel));
  return value === 'true' || value === '1';
}

/**
 * @summary setSgChatAutoReply handler.

 * @param channel - Parameter.
 * @param enabled - Parameter.
 * @returns Nothing.
 */
export function setSgChatAutoReply(channel: string, enabled: boolean) {
  setAppSetting(sgChatAutoReplyKey(channel), enabled ? 'true' : 'false');
}

function normalizeAutoReplyChannel(channel: string): string {
  if (channel.startsWith('linkedin')) return 'linkedin';
  return channel;
}

/**
 * @summary isSgChatAutoReplyEnabled handler.

 * @param channel - Parameter.
 * @returns boolean.
 */
export function isSgChatAutoReplyEnabled(channel: string): boolean {
  return getSgChatAutoReply(normalizeAutoReplyChannel(channel));
}

/**
 * @summary List all SgChatAutoReplySettings records.

 * @returns Nothing.
 */
export function getAllSgChatAutoReplySettings(): { channel: string; label: string; enabled: boolean }[] {
  const labels: Record<string, string> = {
    linkedin: 'LinkedIn',
    twitter: 'X / Twitter',
    facebook_page: 'Facebook',
    instagram: 'Instagram',
    bluesky: 'Bluesky',
    tiktok: 'TikTok',
    pinterest: 'Pinterest',
    google_business: 'Google Business',
    youtube: 'YouTube',
    threads: 'Threads',
    mastodon: 'Mastodon',
    whatsapp: 'WhatsApp',
  };
  return SGCHAT_AUTO_CHANNELS.map(channel => ({
    channel,
    label: labels[channel] || channel,
    enabled: getSgChatAutoReply(channel),
  }));
}

// === Saved replies (response templates) ===

/**
 * @summary Create a new SavedReply record.

 * @param fields - Partial fields to update.
 * @returns The created SavedReply record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createSavedReply(fields: {
  name: string;
  network: string;
  content: string;
  placeholders?: string[];
  tags?: string[];
  createdBy?: number | null;
}): SavedReply {
  const placeholdersJson = JSON.stringify(fields.placeholders || []);
  const tagsJson = JSON.stringify(fields.tags || []);
  const result = db.prepare(`
    INSERT INTO saved_replies (name, network, content, placeholders, tags, usage_count, created_by)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `).run(
    fields.name,
    fields.network,
    fields.content,
    placeholdersJson,
    tagsJson,
    fields.createdBy ?? null
  );
  return getSavedReplyById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a SavedReplyById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested SavedReplyById record, or undefined if not found.
 */
export function getSavedReplyById(id: number): SavedReply | undefined {
  return db.prepare('SELECT * FROM saved_replies WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as SavedReply | undefined;
}

/**
 * @summary Retrieve a SavedReplies record by identifier.

 * @param filters - Parameter.
 * @returns Array of SavedReplies records.
 */
export function getSavedReplies(filters?: { network?: string; search?: string; limit?: number }): SavedReply[] {
  let sql = 'SELECT * FROM saved_replies WHERE 1=1';
  const params: any[] = [];
  if (filters?.network && filters.network !== 'all') {
    sql += ' AND (network = ? OR network = \'all\')';
    params.push(filters.network);
  }
  if (filters?.search) {
    sql += ' AND (name LIKE ? OR content LIKE ? OR tags LIKE ?)';
    const like = `%${filters.search}%`;
    params.push(like, like, like);
  }
  sql += ' ORDER BY usage_count DESC, name ASC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as SavedReply[];
}

/**
 * @summary Update an existing SavedReply record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateSavedReply(
  id: number,
  fields: Partial<Pick<SavedReply, 'name' | 'network' | 'content'>> & { placeholders?: string[]; tags?: string[] }
) {
  const existing = getSavedReplyById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE saved_replies SET
      name = COALESCE(?, name),
      network = COALESCE(?, network),
      content = COALESCE(?, content),
      placeholders = COALESCE(?, placeholders),
      tags = COALESCE(?, tags),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.network ?? null,
    fields.content ?? null,
    fields.placeholders !== undefined ? JSON.stringify(fields.placeholders) : null,
    fields.tags !== undefined ? JSON.stringify(fields.tags) : null,
    id
  );
}

/**
 * @summary Delete a SavedReply record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteSavedReply(id: number) {
  db.prepare('DELETE FROM saved_replies WHERE id = ?').run(id);
}

/**
 * @summary incrementSavedReplyUsage handler.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function incrementSavedReplyUsage(id: number) {
  db.prepare(`
    UPDATE saved_replies
    SET usage_count = usage_count + 1,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(id);
}

// === Recycling queue (evergreen content) ===

/**
 * @summary Create a new RecyclingQueueItem record.

 * @param fields - Partial fields to update.
 * @returns The created RecyclingQueueItem record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createRecyclingQueueItem(fields: {
  draftId: number;
  originalPublicationId?: number | null;
  channel: PublicationChannel;
  accountId?: number | null;
  status?: RecyclingQueueStatus;
  intervalDays?: number;
  nextRunAt?: string | null;
  variationPrompt?: string | null;
  maxRepeats?: number;
  repeatCount?: number;
  createdBy?: number | null;
}): RecyclingQueueItem {
  const result = db.prepare(`
    INSERT INTO recycling_queue (
      draft_id, original_publication_id, channel, account_id, status,
      interval_days, next_run_at, variation_prompt, max_repeats, repeat_count, created_by
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.draftId,
    fields.originalPublicationId ?? null,
    fields.channel,
    fields.accountId ?? null,
    fields.status || 'pending',
    fields.intervalDays ?? 30,
    fields.nextRunAt ?? null,
    fields.variationPrompt ?? null,
    fields.maxRepeats ?? 5,
    fields.repeatCount ?? 0,
    fields.createdBy ?? null
  );
  return getRecyclingQueueItemById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a RecyclingQueueItemById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested RecyclingQueueItemById record, or undefined if not found.
 */
export function getRecyclingQueueItemById(id: number): RecyclingQueueItem | undefined {
  return db.prepare('SELECT * FROM recycling_queue WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as RecyclingQueueItem | undefined;
}

/**
 * @summary List RecyclingQueueItems records.

 * @param filters - Parameter.
 * @returns RecyclingQueueItem[].
 */
export function listRecyclingQueueItems(filters?: {
  status?: RecyclingQueueStatus | RecyclingQueueStatus[];
  draftId?: number;
  createdBy?: number;
  dueBefore?: string;
  limit?: number;
  offset?: number;
}): RecyclingQueueItem[] {
  let sql = 'SELECT * FROM recycling_queue WHERE 1=1';
  const params: any[] = [];

  if (filters?.status) {
    if (Array.isArray(filters.status)) {
      sql += ` AND status IN (${filters.status.map(() => '?').join(', ')})`;
      params.push(...filters.status);
    } else {
      sql += ' AND status = ?';
      params.push(filters.status);
    }
  }
  if (filters?.draftId !== undefined) {
    sql += ' AND draft_id = ?';
    params.push(filters.draftId);
  }
  if (filters?.createdBy !== undefined) {
    sql += ' AND created_by = ?';
    params.push(filters.createdBy);
  }
  if (filters?.dueBefore) {
    sql += ' AND next_run_at IS NOT NULL AND next_run_at <= ?';
    params.push(filters.dueBefore);
  }

  sql += ' ORDER BY next_run_at ASC, created_at DESC';

  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  if (filters?.offset) {
    sql += ' OFFSET ?';
    params.push(filters.offset);
  }

  return db.prepare(sql).all(...params) as RecyclingQueueItem[];
}

/**
 * @summary Update an existing RecyclingQueueItem record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateRecyclingQueueItem(
  id: number,
  fields: Partial<Pick<RecyclingQueueItem, 'status' | 'interval_days' | 'next_run_at' | 'variation_prompt' | 'max_repeats' | 'repeat_count' | 'account_id'>>
) {
  const existing = getRecyclingQueueItemById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE recycling_queue SET
      status = COALESCE(?, status),
      interval_days = COALESCE(?, interval_days),
      next_run_at = COALESCE(?, next_run_at),
      variation_prompt = COALESCE(?, variation_prompt),
      max_repeats = COALESCE(?, max_repeats),
      repeat_count = COALESCE(?, repeat_count),
      account_id = COALESCE(?, account_id),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.status ?? null,
    fields.interval_days ?? null,
    fields.next_run_at !== undefined ? fields.next_run_at : null,
    fields.variation_prompt !== undefined ? fields.variation_prompt : null,
    fields.max_repeats ?? null,
    fields.repeat_count ?? null,
    fields.account_id !== undefined ? fields.account_id : null,
    id
  );
}

/**
 * @summary Delete a RecyclingQueueItem record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteRecyclingQueueItem(id: number) {
  db.prepare('DELETE FROM recycling_queue WHERE id = ?').run(id);
}

/**
 * @summary incrementRecyclingRepeatCount handler.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function incrementRecyclingRepeatCount(id: number) {
  db.prepare(`
    UPDATE recycling_queue
    SET repeat_count = repeat_count + 1,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(id);
}

// === Agent workflows ===

/**
 * @summary Shape of a AgentWorkflow record or payload.
 */
export interface AgentWorkflow {
  id: number;
  user_id: number;
  campaign_id: number | null;
  status: 'running' | 'paused' | 'completed' | 'error' | 'cancelled';
  current_step: string;
  steps_json: string;
  result_json: string | null;
  requires_approval: number;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a AgentWorkflowStep record or payload.
 */
export type AgentWorkflowStep = {
  step: string;
  status: 'pending' | 'running' | 'completed' | 'error' | 'approved' | 'rejected';
  result?: any;
  approved_at?: string;
  approved_by?: string;
  error_message?: string;
};

/**
 * @summary Create a new AgentWorkflow record.

 * @param fields - Partial fields to update.
 * @returns The created AgentWorkflow record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createAgentWorkflow(fields: {
  userId: number;
  campaignId?: number | null;
  status?: AgentWorkflow['status'];
  currentStep?: string;
  steps?: AgentWorkflowStep[];
  result?: any;
  requiresApproval?: boolean;
  approvedBy?: string;
}): AgentWorkflow {
  const result = db.prepare(`
    INSERT INTO agent_workflows (user_id, campaign_id, status, current_step, steps_json, result_json, requires_approval, approved_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.userId,
    fields.campaignId ?? null,
    fields.status || 'running',
    fields.currentStep || 'pending_approval_strategy',
    JSON.stringify(fields.steps || []),
    fields.result ? JSON.stringify(fields.result) : null,
    fields.requiresApproval !== false ? 1 : 0,
    fields.approvedBy || null
  );
  return getAgentWorkflow(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AgentWorkflow record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AgentWorkflow record, or undefined if not found.
 */
export function getAgentWorkflow(id: number): AgentWorkflow | undefined {
  return db.prepare('SELECT * FROM agent_workflows WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as AgentWorkflow | undefined;
}

/**
 * @summary List AgentWorkflows records.

 * @param userId - Entity identifier.
 * @param limit = 50 - Maximum number of records.
 * @returns AgentWorkflow[].
 */
export function listAgentWorkflows(userId?: number, limit = 50): AgentWorkflow[] {
  if (userId !== undefined) {
    return db.prepare('SELECT * FROM agent_workflows WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?').all(userId, limit) as AgentWorkflow[];
  }
  return db.prepare('SELECT * FROM agent_workflows ORDER BY updated_at DESC LIMIT ?').all(limit) as AgentWorkflow[];
}

/**
 * @summary Update an existing AgentWorkflow record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAgentWorkflow(
  id: number,
  fields: {
    status?: AgentWorkflow['status'];
    currentStep?: string;
    steps?: AgentWorkflowStep[];
    result?: any;
    requiresApproval?: boolean;
    approvedBy?: string | null;
  }
) {
  db.prepare(`
    UPDATE agent_workflows SET
      status = COALESCE(?, status),
      current_step = COALESCE(?, current_step),
      steps_json = COALESCE(?, steps_json),
      result_json = COALESCE(?, result_json),
      requires_approval = COALESCE(?, requires_approval),
      approved_by = COALESCE(?, approved_by),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.status ?? null,
    fields.currentStep ?? null,
    fields.steps !== undefined ? JSON.stringify(fields.steps) : null,
    fields.result !== undefined ? JSON.stringify(fields.result) : null,
    fields.requiresApproval !== undefined ? (fields.requiresApproval ? 1 : 0) : null,
    fields.approvedBy !== undefined ? fields.approvedBy : null,
    id
  );
}

/**
 * @summary Delete a AgentWorkflow record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAgentWorkflow(id: number) {
  db.prepare('DELETE FROM agent_workflows WHERE id = ?').run(id);
}

// === Competitor intelligence ===

/**
 * @summary Shape of a Competitor record or payload.
 */
export interface Competitor {
  id: number;
  name: string;
  website: string | null;
  rss_url: string | null;
  social_handles: string;
  keywords: string;
  is_active: number;
  notes: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a CompetitorPost record or payload.
 */
export interface CompetitorPost {
  id: number;
  competitor_id: number;
  external_url: string | null;
  title: string | null;
  content: string | null;
  published_at: string | null;
  network: string | null;
  engagement_estimate: number | null;
  hashtags: string;
  raw_json: string | null;
  fetched_at: string;
  created_at: string;
}

/**
 * @summary Create a new Competitor record.

 * @param fields - Partial fields to update.
 * @returns The created Competitor record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createCompetitor(fields: {
  name: string;
  website?: string;
  rssUrl?: string;
  socialHandles?: Record<string, string>;
  keywords?: string;
  notes?: string;
  isActive?: boolean;
  createdBy?: number;
}): Competitor {
  const result = db.prepare(`
    INSERT INTO competitors (name, website, rss_url, social_handles, keywords, notes, is_active, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.website || null,
    fields.rssUrl || null,
    fields.socialHandles ? JSON.stringify(fields.socialHandles) : '{}',
    fields.keywords || '',
    fields.notes || null,
    fields.isActive !== false ? 1 : 0,
    fields.createdBy ?? null
  );
  return getCompetitor(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a Competitor record by identifier.

 * @param id - Entity identifier.
 * @returns The requested Competitor record, or undefined if not found.
 */
export function getCompetitor(id: number): Competitor | undefined {
  return db.prepare('SELECT * FROM competitors WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as Competitor | undefined;
}

/**
 * @summary List Competitors records.

 * @param activeOnly = false - Parameter.
 * @returns Competitor[].
 */
export function listCompetitors(activeOnly = false): Competitor[] {
  if (activeOnly) {
    return db.prepare('SELECT * FROM competitors WHERE is_active = 1 ORDER BY name ASC').all() as Competitor[];
  }
  return db.prepare('SELECT * FROM competitors ORDER BY name ASC').all() as Competitor[];
}

/**
 * @summary Update an existing Competitor record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateCompetitor(
  id: number,
  fields: Partial<Omit<Competitor, 'id' | 'created_at' | 'updated_at'>>
) {
  db.prepare(`
    UPDATE competitors SET
      name = COALESCE(?, name),
      website = COALESCE(?, website),
      rss_url = COALESCE(?, rss_url),
      social_handles = COALESCE(?, social_handles),
      keywords = COALESCE(?, keywords),
      notes = COALESCE(?, notes),
      is_active = COALESCE(?, is_active),
      created_by = COALESCE(?, created_by),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.website ?? null,
    fields.rss_url ?? null,
    fields.social_handles ?? null,
    fields.keywords ?? null,
    fields.notes ?? null,
    fields.is_active !== undefined ? fields.is_active : null,
    fields.created_by ?? null,
    id
  );
}

/**
 * @summary Delete a Competitor record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteCompetitor(id: number) {
  db.prepare('DELETE FROM competitor_posts WHERE competitor_id = ?').run(id);
  db.prepare('DELETE FROM competitors WHERE id = ?').run(id);
}

/**
 * @summary Create a new CompetitorPost record.

 * @param fields - Partial fields to update.
 * @returns The created CompetitorPost record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createCompetitorPost(fields: {
  competitor_id: number;
  external_url?: string | null;
  title?: string | null;
  content?: string | null;
  published_at?: string | null;
  network?: string | null;
  engagement_estimate?: number | null;
  hashtags?: string[];
  raw_json?: any;
}): CompetitorPost {
  const result = db.prepare(`
    INSERT INTO competitor_posts (competitor_id, external_url, title, content, published_at, network, engagement_estimate, hashtags, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.competitor_id,
    fields.external_url ?? null,
    fields.title ?? null,
    fields.content ?? null,
    fields.published_at ?? null,
    fields.network ?? null,
    fields.engagement_estimate ?? null,
    fields.hashtags ? JSON.stringify(fields.hashtags) : '[]',
    fields.raw_json !== undefined ? JSON.stringify(fields.raw_json) : null
  );
  return getCompetitorPost(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a CompetitorPost record by identifier.

 * @param id - Entity identifier.
 * @returns The requested CompetitorPost record, or undefined if not found.
 */
export function getCompetitorPost(id: number): CompetitorPost | undefined {
  return db.prepare('SELECT * FROM competitor_posts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as CompetitorPost | undefined;
}

/**
 * @summary Retrieve a CompetitorPostsByCompetitor record by identifier.

 * @param competitorId - Entity identifier.
 * @param limit = 100 - Maximum number of records.
 * @returns Array of CompetitorPostsByCompetitor records.
 */
export function getCompetitorPostsByCompetitor(competitorId: number, limit = 100): CompetitorPost[] {
  return db.prepare('SELECT * FROM competitor_posts WHERE competitor_id = ? ORDER BY published_at DESC NULLS LAST, fetched_at DESC LIMIT ?')
    .all(competitorId, limit) as CompetitorPost[];
}

/**
 * @summary Retrieve a CompetitorPostCount record by identifier.

 * @param competitorId - Entity identifier.
 * @returns The requested CompetitorPostCount record, or undefined if not found.
 */
export function getCompetitorPostCount(competitorId: number): number {
  const row = db.prepare('SELECT COUNT(*) as c FROM competitor_posts WHERE competitor_id = ?').get(competitorId) as { c: number } | undefined;
  return row?.c ?? 0;
}

/**
 * @summary Delete a CompetitorPostsByCompetitor record.

 * @param competitorId - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteCompetitorPostsByCompetitor(competitorId: number) {
  db.prepare('DELETE FROM competitor_posts WHERE competitor_id = ?').run(competitorId);
}

// === Narrative reports ===

/**
 * @summary Shape of a NarrativeReport record or payload.
 */
export interface NarrativeReport {
  id: number;
  period: string;
  title: string;
  summary: string | null;
  content: string;
  metrics_json: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Create a new NarrativeReport record.

 * @param fields - Partial fields to update.
 * @returns The created NarrativeReport record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createNarrativeReport(fields: {
  period: string;
  title: string;
  summary?: string;
  content: string;
  metrics?: Record<string, any>;
}): NarrativeReport {
  const result = db.prepare(`
    INSERT INTO narrative_reports (period, title, summary, content, metrics_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    fields.period,
    fields.title,
    fields.summary || null,
    fields.content,
    fields.metrics ? JSON.stringify(fields.metrics) : null
  );
  return getNarrativeReport(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a NarrativeReport record by identifier.

 * @param id - Entity identifier.
 * @returns The requested NarrativeReport record, or undefined if not found.
 */
export function getNarrativeReport(id: number): NarrativeReport | undefined {
  return db.prepare('SELECT * FROM narrative_reports WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as NarrativeReport | undefined;
}

/**
 * @summary List NarrativeReports records.

 * @param period - Parameter.
 * @param limit = 50 - Maximum number of records.
 * @returns NarrativeReport[].
 */
export function listNarrativeReports(period?: string, limit = 50): NarrativeReport[] {
  if (period) {
    return db.prepare('SELECT * FROM narrative_reports WHERE period = ? ORDER BY created_at DESC LIMIT ?').all(period, limit) as NarrativeReport[];
  }
  return db.prepare('SELECT * FROM narrative_reports ORDER BY created_at DESC LIMIT ?').all(limit) as NarrativeReport[];
}

/**
 * @summary markNarrativeReportSent handler.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function markNarrativeReportSent(id: number) {
  db.prepare('UPDATE narrative_reports SET sent_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
}

/**
 * @summary Delete a NarrativeReport record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteNarrativeReport(id: number) {
  db.prepare('DELETE FROM narrative_reports WHERE id = ?').run(id);
}

// === Webhooks ===

/**
 * @summary Shape of a Webhook record or payload.
 */
export interface Webhook {
  id: number;
  name: string;
  url: string;
  events: string;
  secret: string | null;
  is_active: number;
  last_triggered_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Create a new Webhook record.

 * @param fields - Partial fields to update.
 * @returns The created Webhook record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createWebhook(fields: {
  name: string;
  url: string;
  events?: string[];
  secret?: string;
  isActive?: boolean;
}): Webhook {
  const result = db.prepare(`
    INSERT INTO webhooks (name, url, events, secret, is_active)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.url,
    JSON.stringify(fields.events || []),
    fields.secret ? encryptSecret(fields.secret) : null,
    fields.isActive !== false ? 1 : 0
  );
  return getWebhook(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a Webhook record by identifier.

 * @param id - Entity identifier.
 * @returns The requested Webhook record, or undefined if not found.
 */
export function getWebhook(id: number): Webhook | undefined {
  return db.prepare('SELECT * FROM webhooks WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as Webhook | undefined;
}

/**
 * @summary List Webhooks records.

 * @param activeOnly = false - Parameter.
 * @returns Webhook[].
 */
export function listWebhooks(activeOnly = false): Webhook[] {
  if (activeOnly) {
    return db.prepare('SELECT * FROM webhooks WHERE is_active = 1 ORDER BY created_at DESC').all() as Webhook[];
  }
  return db.prepare('SELECT * FROM webhooks ORDER BY created_at DESC').all() as Webhook[];
}

/**
 * @summary Update an existing Webhook record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateWebhook(
  id: number,
  fields: Partial<Omit<Webhook, 'id' | 'created_at' | 'updated_at'>>
) {
  db.prepare(`
    UPDATE webhooks SET
      name = COALESCE(?, name),
      url = COALESCE(?, url),
      events = COALESCE(?, events),
      secret = COALESCE(?, secret),
      is_active = COALESCE(?, is_active),
      last_triggered_at = COALESCE(?, last_triggered_at),
      last_error = COALESCE(?, last_error),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.url ?? null,
    fields.events !== undefined ? JSON.stringify(fields.events) : null,
    fields.secret !== undefined ? (fields.secret ? encryptSecret(fields.secret) : null) : null,
    fields.is_active !== undefined ? fields.is_active : null,
    fields.last_triggered_at ?? null,
    fields.last_error ?? null,
    id
  );
}

/**
 * @summary Delete a Webhook record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteWebhook(id: number) {
  db.prepare('DELETE FROM webhooks WHERE id = ?').run(id);
}

/**
 * @summary Update an existing WebhookLastTriggered record.

 * @param id - Entity identifier.
 * @param errorMessage - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateWebhookLastTriggered(id: number, errorMessage?: string | null) {
  db.prepare(`
    UPDATE webhooks SET
      last_triggered_at = CURRENT_TIMESTAMP,
      last_error = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(errorMessage ?? null, id);
}

// === Automation webhooks ===

/**
 * @summary Shape of a WebhookIntegration record or payload.
 */
export interface WebhookIntegration {
  id: number;
  name: string;
  provider: 'zapier' | 'make' | 'n8n' | 'custom';
  direction: 'outbound' | 'inbound' | 'bidirectional';
  webhook_url: string | null;
  secret: string | null;
  signing_secret: string | null;
  events: string;
  payload_template: string | null;
  is_active: number;
  last_triggered_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

/**

 * @summary Create a new WebhookIntegration record.
 *
 * @param fields - Partial fields to update.
 * @returns The created WebhookIntegration record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createWebhookIntegration(fields: {
  name: string;
  provider: WebhookIntegration['provider'];
  direction?: WebhookIntegration['direction'];
  webhookUrl?: string | null;
  secret?: string | null;
  signingSecret?: string | null;
  events?: string[];
  payloadTemplate?: string | null;
  isActive?: boolean;
}): WebhookIntegration {
  const result = db.prepare(`
    INSERT INTO webhook_integrations (name, provider, direction, webhook_url, secret, signing_secret, events, payload_template, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.provider,
    fields.direction ?? 'outbound',
    fields.webhookUrl ?? null,
    encryptSecret(fields.secret ?? null),
    encryptSecret(fields.signingSecret ?? null),
    JSON.stringify(fields.events || []),
    fields.payloadTemplate ?? null,
    fields.isActive !== false ? 1 : 0
  );
  return getWebhookIntegration(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a WebhookIntegration record by identifier.
 *
 * @param id - Entity identifier.
 * @returns The requested WebhookIntegration record, or undefined if not found.
 */
export function getWebhookIntegration(id: number): WebhookIntegration | undefined {
  const row = db.prepare('SELECT * FROM webhook_integrations WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as WebhookIntegration | undefined;
  return row ?? undefined;
}

/**
 * @summary Retrieve the most recent WebhookIntegration record by provider.
 *
 * @param provider - Provider identifier.
 * @returns The requested WebhookIntegration record, or undefined if not found.
 */
export function getWebhookIntegrationByProvider(provider: string): WebhookIntegration | undefined {
  const row = db.prepare('SELECT * FROM webhook_integrations WHERE provider = ? ORDER BY id DESC LIMIT 1').get(provider) as WebhookIntegration | undefined;
  return row ?? undefined;
}

/**
 * @summary List WebhookIntegration records.
 *
 * @param activeOnly = false - Parameter.
 * @returns WebhookIntegration[].
 */
export function listWebhookIntegrations(activeOnly = false): WebhookIntegration[] {
  if (activeOnly) {
    return db.prepare('SELECT * FROM webhook_integrations WHERE is_active = 1 ORDER BY created_at DESC').all() as WebhookIntegration[];
  }
  return db.prepare('SELECT * FROM webhook_integrations ORDER BY created_at DESC').all() as WebhookIntegration[];
}

/**
 * @summary Update an existing WebhookIntegration record.
 *
 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateWebhookIntegration(
  id: number,
  fields: Partial<Omit<WebhookIntegration, 'id' | 'created_at' | 'updated_at' | 'events'>> & {
    events?: string | string[];
  }
) {
  db.prepare(`
    UPDATE webhook_integrations SET
      name = COALESCE(?, name),
      provider = COALESCE(?, provider),
      direction = COALESCE(?, direction),
      webhook_url = COALESCE(?, webhook_url),
      secret = COALESCE(?, secret),
      signing_secret = COALESCE(?, signing_secret),
      events = COALESCE(?, events),
      payload_template = COALESCE(?, payload_template),
      is_active = COALESCE(?, is_active),
      last_triggered_at = COALESCE(?, last_triggered_at),
      last_error = COALESCE(?, last_error),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.provider ?? null,
    fields.direction ?? null,
    fields.webhook_url ?? null,
    fields.secret !== undefined ? encryptSecret(fields.secret) : null,
    fields.signing_secret !== undefined ? encryptSecret(fields.signing_secret) : null,
    fields.events !== undefined ? JSON.stringify(fields.events) : null,
    fields.payload_template ?? null,
    fields.is_active !== undefined ? fields.is_active : null,
    fields.last_triggered_at ?? null,
    fields.last_error ?? null,
    id
  );
}

/**
 * @summary Delete a WebhookIntegration record.
 *
 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteWebhookIntegration(id: number) {
  db.prepare('DELETE FROM webhook_integrations WHERE id = ?').run(id);
}

/**
 * @summary Update the last triggered timestamp for a WebhookIntegration.
 *
 * @param id - Entity identifier.
 * @param errorMessage - Optional error message.
 * @returns Nothing.
 */
export function updateWebhookIntegrationLastTriggered(id: number, errorMessage?: string | null) {
  db.prepare(`
    UPDATE webhook_integrations SET
      last_triggered_at = CURRENT_TIMESTAMP,
      last_error = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(errorMessage ?? null, id);
}

/**
 * @summary Shape of a WebhookLog record or payload.
 */
export interface WebhookLog {
  id: number;
  integration_id: number | null;
  provider: string | null;
  direction: 'inbound' | 'outbound';
  event: string | null;
  status: 'success' | 'error' | 'pending' | 'ignored';
  http_status: number | null;
  request_body: string | null;
  response_body: string | null;
  error_message: string | null;
  signature_valid: number | null;
  created_at: string;
}

/**
 * @summary Create a new WebhookLog record.
 *
 * @param fields - Log fields.
 * @returns The created WebhookLog record.
 */
export function createWebhookLog(fields: {
  integrationId?: number | null;
  provider?: string | null;
  direction: WebhookLog['direction'];
  event?: string | null;
  status: WebhookLog['status'];
  httpStatus?: number | null;
  requestBody?: string | null;
  responseBody?: string | null;
  errorMessage?: string | null;
  signatureValid?: boolean | null;
}): WebhookLog {
  const result = db.prepare(`
    INSERT INTO webhook_logs (integration_id, provider, direction, event, status, http_status, request_body, response_body, error_message, signature_valid)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.integrationId ?? null,
    fields.provider ?? null,
    fields.direction,
    fields.event ?? null,
    fields.status,
    fields.httpStatus ?? null,
    fields.requestBody ?? null,
    fields.responseBody ?? null,
    fields.errorMessage ?? null,
    fields.signatureValid === null || fields.signatureValid === undefined ? null : (fields.signatureValid ? 1 : 0)
  );
  return getWebhookLog(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a WebhookLog record by identifier.
 *
 * @param id - Entity identifier.
 * @returns The requested WebhookLog record, or undefined if not found.
 */
export function getWebhookLog(id: number): WebhookLog | undefined {
  return db.prepare('SELECT * FROM webhook_logs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as WebhookLog | undefined;
}

/**
 * @summary List WebhookLog records.
 *
 * @param limit = 100 - Maximum number of records.
 * @param offset = 0 - Offset for pagination.
 * @returns WebhookLog[].
 */
export function listWebhookLogs(limit = 100, offset = 0): WebhookLog[] {
  return db.prepare('SELECT * FROM webhook_logs ORDER BY created_at DESC LIMIT ? OFFSET ?').all(limit, offset) as WebhookLog[];
}

/**
 * @summary List WebhookLog records for a specific integration.
 *
 * @param integrationId - Entity identifier.
 * @param limit = 100 - Maximum number of records.
 * @returns WebhookLog[].
 */
export function listWebhookLogsByIntegration(integrationId: number, limit = 100): WebhookLog[] {
  return db.prepare('SELECT * FROM webhook_logs WHERE integration_id = ? ORDER BY created_at DESC LIMIT ?').all(integrationId, limit) as WebhookLog[];
}

// === Billing accounts ===

/**
 * @summary Shape of a BillingAccount record or payload.
 */
export interface BillingAccount {
  id: number;
  name: string;
  email: string | null;
  plan_name: string | null;
  monthly_amount: number | null;
  currency: string;
  status: 'active' | 'suspended' | 'closed';
  next_billing_date: string | null;
  external_billing_id: string | null;
  created_at: string;
  updated_at: string;
}

function decryptBillingAccount<T extends BillingAccount | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    email: decryptSecret(row.email),
    external_billing_id: decryptSecret(row.external_billing_id),
  } as T;
}

/**
 * @summary Create a new BillingAccount record.

 * @param fields - Partial fields to update.
 * @returns The created BillingAccount record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createBillingAccount(fields: {
  name: string;
  email?: string | null;
  planName?: string | null;
  monthlyAmount?: number | null;
  currency?: string;
  status?: BillingAccount['status'];
  nextBillingDate?: string | null;
  externalBillingId?: string | null;
}): BillingAccount {
  const result = db.prepare(`
    INSERT INTO billing_accounts (name, email, plan_name, monthly_amount, currency, status, next_billing_date, external_billing_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    encryptSecret(fields.email ?? null),
    fields.planName ?? null,
    fields.monthlyAmount ?? null,
    fields.currency ?? 'USD',
    fields.status ?? 'active',
    fields.nextBillingDate ?? null,
    encryptSecret(fields.externalBillingId ?? null)
  );
  return getBillingAccountById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a BillingAccountById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested BillingAccountById record, or undefined if not found.
 */
export function getBillingAccountById(id: number): BillingAccount | undefined {
  return decryptBillingAccount(db.prepare('SELECT * FROM billing_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as BillingAccount | undefined);
}

/**
 * @summary List all BillingAccounts records.

 * @returns Array of AllBillingAccounts records.
 */
export function getAllBillingAccounts(): BillingAccount[] {
  return (db.prepare('SELECT * FROM billing_accounts ORDER BY created_at DESC').all() as BillingAccount[]).map(decryptBillingAccount);
}

/**
 * @summary Update an existing BillingAccount record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateBillingAccount(
  id: number,
  fields: Partial<Omit<BillingAccount, 'id' | 'created_at' | 'updated_at'>> & {
    planName?: string | null;
    monthlyAmount?: number | null;
    nextBillingDate?: string | null;
    externalBillingId?: string | null;
  }
) {
  db.prepare(`
    UPDATE billing_accounts SET
      name = COALESCE(?, name),
      email = COALESCE(?, email),
      plan_name = COALESCE(?, plan_name),
      monthly_amount = COALESCE(?, monthly_amount),
      currency = COALESCE(?, currency),
      status = COALESCE(?, status),
      next_billing_date = COALESCE(?, next_billing_date),
      external_billing_id = COALESCE(?, external_billing_id),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.email !== undefined ? encryptSecret(fields.email) : null,
    fields.plan_name ?? fields.planName ?? null,
    fields.monthly_amount ?? fields.monthlyAmount ?? null,
    fields.currency ?? null,
    fields.status ?? null,
    fields.next_billing_date ?? fields.nextBillingDate ?? null,
    (fields.external_billing_id !== undefined || fields.externalBillingId !== undefined)
      ? encryptSecret(fields.external_billing_id ?? fields.externalBillingId ?? null)
      : null,
    id
  );
}

/**
 * @summary Delete a BillingAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteBillingAccount(id: number) {
  db.prepare('DELETE FROM billing_accounts WHERE id = ?').run(id);
}

// === Credit packages ===

/**
 * @summary Shape of a CreditPackage record or payload.
 */
export interface CreditPackage {
  id: number;
  name: string;
  credits: number;
  price: number;
  currency: string;
  is_active: number;
  created_at: string;
}

/**
 * @summary Create a new CreditPackage record.

 * @param fields - Partial fields to update.
 * @returns The created CreditPackage record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createCreditPackage(fields: {
  name: string;
  credits: number;
  price: number;
  currency?: string;
  isActive?: boolean;
}): CreditPackage {
  const result = db.prepare(`
    INSERT INTO credit_packages (name, credits, price, currency, is_active)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.credits,
    fields.price,
    fields.currency ?? 'USD',
    fields.isActive !== false ? 1 : 0
  );
  return db.prepare('SELECT * FROM credit_packages WHERE id = ?').get(Number(result.lastInsertRowid)) as CreditPackage;
}

/**
 * @summary List all CreditPackages records.

 * @returns Array of AllCreditPackages records.
 */
export function getAllCreditPackages(): CreditPackage[] {
  return db.prepare('SELECT * FROM credit_packages ORDER BY created_at DESC').all() as CreditPackage[];
}

/**
 * @summary Retrieve a CreditPackageById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested CreditPackageById record, or undefined if not found.
 */
export function getCreditPackageById(id: number): CreditPackage | undefined {
  return db.prepare('SELECT * FROM credit_packages WHERE id = ?').get(id) as CreditPackage | undefined;
}

/**
 * @summary Update an existing CreditPackage record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateCreditPackage(
  id: number,
  fields: Partial<Omit<CreditPackage, 'id' | 'created_at'>>
) {
  db.prepare(`
    UPDATE credit_packages SET
      name = COALESCE(?, name),
      credits = COALESCE(?, credits),
      price = COALESCE(?, price),
      currency = COALESCE(?, currency),
      is_active = COALESCE(?, is_active)
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.credits ?? null,
    fields.price ?? null,
    fields.currency ?? null,
    fields.is_active !== undefined ? fields.is_active : null,
    id
  );
}

/**
 * @summary Delete a CreditPackage record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteCreditPackage(id: number) {
  db.prepare('DELETE FROM credit_packages WHERE id = ?').run(id);
}

// === Credit transactions ===

/**
 * @summary Shape of a CreditTransaction record or payload.
 */
export interface CreditTransaction {
  id: number;
  billing_account_id: number;
  amount: number;
  type: 'credit' | 'debit';
  concept: string;
  related_entity_type: string | null;
  related_entity_id: number | null;
  balance_after: number;
  created_at: string;
}

/**
 * @summary Create a new CreditTransaction record.

 * @param fields - Partial fields to update.
 * @returns The created CreditTransaction record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createCreditTransaction(fields: {
  billingAccountId: number;
  amount: number;
  type: CreditTransaction['type'];
  concept: string;
  relatedEntityType?: string | null;
  relatedEntityId?: number | null;
}): CreditTransaction {
  const balanceBefore = getBalanceForBillingAccount(fields.billingAccountId);
  const delta = fields.type === 'credit' ? fields.amount : -fields.amount;
  const balanceAfter = balanceBefore + delta;
  const result = db.prepare(`
    INSERT INTO credit_transactions (billing_account_id, amount, type, concept, related_entity_type, related_entity_id, balance_after)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.billingAccountId,
    fields.amount,
    fields.type,
    fields.concept,
    fields.relatedEntityType ?? null,
    fields.relatedEntityId ?? null,
    balanceAfter
  );
  return db.prepare('SELECT * FROM credit_transactions WHERE id = ?').get(Number(result.lastInsertRowid)) as CreditTransaction;
}

/**
 * @summary Retrieve a CreditTransactions record by identifier.

 * @param billingAccountId - Entity identifier.
 * @param limit = 100 - Maximum number of records.
 * @returns Array of CreditTransactions records.
 */
export function getCreditTransactions(billingAccountId?: number, limit = 100): CreditTransaction[] {
  if (billingAccountId) {
    return db.prepare('SELECT * FROM credit_transactions WHERE billing_account_id = ? ORDER BY created_at DESC LIMIT ?').all(billingAccountId, limit) as CreditTransaction[];
  }
  return db.prepare('SELECT * FROM credit_transactions ORDER BY created_at DESC LIMIT ?').all(limit) as CreditTransaction[];
}

/**
 * @summary Retrieve a BalanceForBillingAccount record by identifier.

 * @param billingAccountId - Entity identifier.
 * @returns The requested BalanceForBillingAccount record, or undefined if not found.
 */
export function getBalanceForBillingAccount(billingAccountId: number): number {
  const row = db.prepare(`
    SELECT balance_after FROM credit_transactions
    WHERE billing_account_id = ?
    ORDER BY created_at DESC, id DESC LIMIT 1
  `).get(billingAccountId) as { balance_after: number } | undefined;
  return row?.balance_after ?? 0;
}

// === Payments ===

/**
 * @summary Shape of a Payment record or payload.
 */
export interface Payment {
  id: number;
  billing_account_id: number;
  amount: number;
  currency: string;
  provider: 'manual' | 'stripe' | 'mercadopago' | 'bank_transfer' | 'external_api';
  provider_payment_id: string | null;
  status: 'pending' | 'completed' | 'failed' | 'refunded';
  credits_granted: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Create a new Payment record.

 * @param fields - Partial fields to update.
 * @returns The created Payment record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createPayment(fields: {
  billingAccountId: number;
  amount: number;
  currency?: string;
  provider?: Payment['provider'];
  providerPaymentId?: string | null;
  status?: Payment['status'];
  creditsGranted?: number | null;
  notes?: string | null;
}): Payment {
  const result = db.prepare(`
    INSERT INTO payments (billing_account_id, amount, currency, provider, provider_payment_id, status, credits_granted, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.billingAccountId,
    fields.amount,
    fields.currency ?? 'USD',
    fields.provider ?? 'manual',
    fields.providerPaymentId ?? null,
    fields.status ?? 'pending',
    fields.creditsGranted ?? null,
    fields.notes ?? null
  );
  return db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(result.lastInsertRowid)) as Payment;
}

/**
 * @summary Retrieve a Payments record by identifier.

 * @param billingAccountId - Entity identifier.
 * @param limit = 100 - Maximum number of records.
 * @returns Array of Payments records.
 */
export function getPayments(billingAccountId?: number, limit = 100): Payment[] {
  if (billingAccountId) {
    return db.prepare('SELECT * FROM payments WHERE billing_account_id = ? ORDER BY created_at DESC LIMIT ?').all(billingAccountId, limit) as Payment[];
  }
  return db.prepare('SELECT * FROM payments ORDER BY created_at DESC LIMIT ?').all(limit) as Payment[];
}

/**
 * @summary Retrieve a PaymentById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested PaymentById record, or undefined if not found.
 */
export function getPaymentById(id: number): Payment | undefined {
  return db.prepare('SELECT * FROM payments WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as Payment | undefined;
}

/**
 * @summary Update an existing PaymentStatus record.

 * @param id - Entity identifier.
 * @param status - Parameter.
 * @param notes - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updatePaymentStatus(id: number, status: Payment['status'], notes?: string) {
  db.prepare(`
    UPDATE payments SET status = ?, notes = COALESCE(?, notes), updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(status, notes ?? null, id);
}

/**
 * @summary Delete a Payment record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deletePayment(id: number) {
  db.prepare('DELETE FROM payments WHERE id = ?').run(id);
}

// === Billing pricing tiers ===

/**
 * @summary Shape of a BillingPricingTier record or payload.
 */
export interface BillingPricingTier {
  id: number;
  min_accounts: number;
  max_accounts: number | null;
  monthly_price: number;
  currency: string;
  description: string | null;
  is_active: number;
  created_at: string;
}

/**
 * @summary Create a new BillingPricingTier record.

 * @param fields - Partial fields to update.
 * @returns The created BillingPricingTier record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createBillingPricingTier(fields: {
  minAccounts: number;
  maxAccounts?: number | null;
  monthlyPrice: number;
  currency?: string;
  description?: string | null;
  isActive?: boolean;
}): BillingPricingTier {
  const result = db.prepare(`
    INSERT INTO billing_pricing_tiers (min_accounts, max_accounts, monthly_price, currency, description, is_active)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    fields.minAccounts,
    fields.maxAccounts ?? null,
    fields.monthlyPrice,
    fields.currency ?? 'USD',
    fields.description ?? null,
    fields.isActive !== false ? 1 : 0
  );
  return db.prepare('SELECT * FROM billing_pricing_tiers WHERE id = ?').get(Number(result.lastInsertRowid)) as BillingPricingTier;
}

/**
 * @summary List all BillingPricingTiers records.

 * @returns Array of AllBillingPricingTiers records.
 */
export function getAllBillingPricingTiers(): BillingPricingTier[] {
  return db.prepare('SELECT * FROM billing_pricing_tiers ORDER BY min_accounts ASC').all() as BillingPricingTier[];
}

/**
 * @summary Retrieve a BillingPricingTierById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested BillingPricingTierById record, or undefined if not found.
 */
export function getBillingPricingTierById(id: number): BillingPricingTier | undefined {
  return db.prepare('SELECT * FROM billing_pricing_tiers WHERE id = ?').get(id) as BillingPricingTier | undefined;
}

/**
 * @summary Update an existing BillingPricingTier record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateBillingPricingTier(
  id: number,
  fields: Partial<Omit<BillingPricingTier, 'id' | 'created_at'>>
) {
  db.prepare(`
    UPDATE billing_pricing_tiers SET
      min_accounts = COALESCE(?, min_accounts),
      max_accounts = COALESCE(?, max_accounts),
      monthly_price = COALESCE(?, monthly_price),
      currency = COALESCE(?, currency),
      description = COALESCE(?, description),
      is_active = COALESCE(?, is_active)
    WHERE id = ?
  `).run(
    fields.min_accounts ?? null,
    fields.max_accounts !== undefined ? fields.max_accounts : null,
    fields.monthly_price ?? null,
    fields.currency ?? null,
    fields.description ?? null,
    fields.is_active !== undefined ? fields.is_active : null,
    id
  );
}

/**
 * @summary Delete a BillingPricingTier record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteBillingPricingTier(id: number) {
  db.prepare('DELETE FROM billing_pricing_tiers WHERE id = ?').run(id);
}

/**
 * @summary Retrieve a PriceForAccountCount record by identifier.

 * @param n - Parameter.
 * @returns The requested PriceForAccountCount record, or undefined if not found.
 */
export function getPriceForAccountCount(n: number): BillingPricingTier | undefined {
  return db.prepare(`
    SELECT * FROM billing_pricing_tiers
    WHERE is_active = 1 AND min_accounts <= ? AND (max_accounts IS NULL OR max_accounts >= ?)
    ORDER BY min_accounts DESC LIMIT 1
  `).get(n, n) as BillingPricingTier | undefined;
}

// === Provider credit configs ===

/**
 * @summary Shape of a ProviderCreditConfig record or payload.
 */
export interface ProviderCreditConfig {
  id: number;
  provider: string;
  label: string;
  provider_type: 'llm' | 'image' | 'video' | 'audio' | 'social';
  balance_url: string | null;
  recharge_url: string;
  api_endpoint: string | null;
  api_key_reference: string | null;
  is_active: number;
  supports_auto_fetch: number;
  created_at: string;
}

/**
 * @summary Create a new ProviderCreditConfig record.

 * @param fields - Partial fields to update.
 * @returns The created ProviderCreditConfig record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createProviderCreditConfig(fields: {
  provider: string;
  label: string;
  providerType: ProviderCreditConfig['provider_type'];
  balanceUrl?: string | null;
  rechargeUrl: string;
  apiEndpoint?: string | null;
  apiKeyReference?: string | null;
  isActive?: boolean;
  supportsAutoFetch?: boolean;
}): ProviderCreditConfig {
  const result = db.prepare(`
    INSERT INTO provider_credit_configs (provider, label, provider_type, balance_url, recharge_url, api_endpoint, api_key_reference, is_active, supports_auto_fetch)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.provider,
    fields.label,
    fields.providerType,
    fields.balanceUrl ?? null,
    fields.rechargeUrl,
    fields.apiEndpoint ?? null,
    fields.apiKeyReference ?? null,
    fields.isActive !== false ? 1 : 0,
    fields.supportsAutoFetch ? 1 : 0
  );
  return db.prepare('SELECT * FROM provider_credit_configs WHERE id = ?').get(Number(result.lastInsertRowid)) as ProviderCreditConfig;
}

/**
 * @summary List all ProviderCreditConfigs records.

 * @returns Array of AllProviderCreditConfigs records.
 */
export function getAllProviderCreditConfigs(): ProviderCreditConfig[] {
  return db.prepare('SELECT * FROM provider_credit_configs ORDER BY provider_type, provider').all() as ProviderCreditConfig[];
}

/**
 * @summary Retrieve a ActiveProviderCreditConfigs record by identifier.

 * @returns Array of ActiveProviderCreditConfigs records.
 */
export function getActiveProviderCreditConfigs(): ProviderCreditConfig[] {
  return db.prepare('SELECT * FROM provider_credit_configs WHERE is_active = 1 ORDER BY provider_type, provider').all() as ProviderCreditConfig[];
}

/**
 * @summary Retrieve a ProviderCreditConfigByProvider record by identifier.

 * @param provider - Entity identifier.
 * @returns The requested ProviderCreditConfigByProvider record, or undefined if not found.
 */
export function getProviderCreditConfigByProvider(provider: string): ProviderCreditConfig | undefined {
  return db.prepare('SELECT * FROM provider_credit_configs WHERE provider = ?').get(provider) as ProviderCreditConfig | undefined;
}

/**
 * @summary Update an existing ProviderCreditConfig record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateProviderCreditConfig(
  id: number,
  fields: Partial<Omit<ProviderCreditConfig, 'id' | 'created_at'>>
) {
  db.prepare(`
    UPDATE provider_credit_configs SET
      provider = COALESCE(?, provider),
      label = COALESCE(?, label),
      provider_type = COALESCE(?, provider_type),
      balance_url = COALESCE(?, balance_url),
      recharge_url = COALESCE(?, recharge_url),
      api_endpoint = COALESCE(?, api_endpoint),
      api_key_reference = COALESCE(?, api_key_reference),
      is_active = COALESCE(?, is_active),
      supports_auto_fetch = COALESCE(?, supports_auto_fetch)
    WHERE id = ?
  `).run(
    fields.provider ?? null,
    fields.label ?? null,
    fields.provider_type ?? null,
    fields.balance_url ?? null,
    fields.recharge_url ?? null,
    fields.api_endpoint ?? null,
    fields.api_key_reference ?? null,
    fields.is_active !== undefined ? fields.is_active : null,
    fields.supports_auto_fetch !== undefined ? fields.supports_auto_fetch : null,
    id
  );
}

/**
 * @summary Delete a ProviderCreditConfig record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteProviderCreditConfig(id: number) {
  db.prepare('DELETE FROM provider_credit_configs WHERE id = ?').run(id);
}

// === Provider credit balances ===

/**
 * @summary Shape of a ProviderCreditBalance record or payload.
 */
export interface ProviderCreditBalance {
  id: number;
  provider: string;
  balance: number | null;
  balance_currency: string | null;
  usage_today: number | null;
  usage_month: number | null;
  limit_amount: number | null;
  fetched_at: string;
  raw_json: string | null;
  error_message: string | null;
}

/**
 * @summary saveProviderCreditBalance handler.

 * @param fields - Partial fields to update.
 * @returns ProviderCreditBalance.
 */
export function saveProviderCreditBalance(fields: {
  provider: string;
  balance?: number | null;
  balanceCurrency?: string | null;
  usageToday?: number | null;
  usageMonth?: number | null;
  limitAmount?: number | null;
  rawJson?: string | null;
  errorMessage?: string | null;
}): ProviderCreditBalance {
  const result = db.prepare(`
    INSERT INTO provider_credit_balances (provider, balance, balance_currency, usage_today, usage_month, limit_amount, raw_json, error_message)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.provider,
    fields.balance ?? null,
    fields.balanceCurrency ?? null,
    fields.usageToday ?? null,
    fields.usageMonth ?? null,
    fields.limitAmount ?? null,
    fields.rawJson ?? null,
    fields.errorMessage ?? null
  );
  return db.prepare('SELECT * FROM provider_credit_balances WHERE id = ?').get(Number(result.lastInsertRowid)) as ProviderCreditBalance;
}

/**
 * @summary Retrieve a LatestProviderCreditBalance record by identifier.

 * @param provider - Entity identifier.
 * @returns The requested LatestProviderCreditBalance record, or undefined if not found.
 */
export function getLatestProviderCreditBalance(provider: string): ProviderCreditBalance | undefined {
  return db.prepare(`
    SELECT * FROM provider_credit_balances WHERE provider = ?
    ORDER BY fetched_at DESC, id DESC LIMIT 1
  `).get(provider) as ProviderCreditBalance | undefined;
}

/**
 * @summary Retrieve a ProviderCreditBalanceHistory record by identifier.

 * @param provider - Entity identifier.
 * @param limit = 50 - Maximum number of records.
 * @returns Array of ProviderCreditBalanceHistory records.
 */
export function getProviderCreditBalanceHistory(provider: string, limit = 50): ProviderCreditBalance[] {
  return db.prepare(`
    SELECT * FROM provider_credit_balances WHERE provider = ?
    ORDER BY fetched_at DESC, id DESC LIMIT ?
  `).all(provider, limit) as ProviderCreditBalance[];
}

// === Usage logs ===

/**
 * @summary Shape of a UsageLog record or payload.
 */
export interface UsageLog {
  id: number;
  billing_account_id: number | null;
  user_id: number | null;
  action: string;
  credits_debited: number | null;
  details: string | null;
  created_at: string;
}

/**
 * @summary Create a new UsageLog record.

 * @param fields - Partial fields to update.
 * @returns The created UsageLog record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createUsageLog(fields: {
  billingAccountId?: number | null;
  userId?: number | null;
  action: string;
  creditsDebited?: number | null;
  details?: string | null;
}): UsageLog {
  const result = db.prepare(`
    INSERT INTO usage_logs (billing_account_id, user_id, action, credits_debited, details)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    fields.billingAccountId ?? null,
    fields.userId ?? null,
    fields.action,
    fields.creditsDebited ?? null,
    fields.details ?? null
  );
  return db.prepare('SELECT * FROM usage_logs WHERE id = ?').get(Number(result.lastInsertRowid)) as UsageLog;
}

/**
 * @summary Retrieve a UsageLogs record by identifier.

 * @param filters - Parameter.
 * @returns Array of UsageLogs records.
 */
export function getUsageLogs(filters?: { billingAccountId?: number; userId?: number; action?: string; limit?: number }): UsageLog[] {
  let sql = 'SELECT * FROM usage_logs WHERE 1=1';
  const params: any[] = [];
  if (filters?.billingAccountId !== undefined) {
    sql += ' AND billing_account_id = ?';
    params.push(filters.billingAccountId);
  }
  if (filters?.userId !== undefined) {
    sql += ' AND user_id = ?';
    params.push(filters.userId);
  }
  if (filters?.action) {
    sql += ' AND action = ?';
    params.push(filters.action);
  }
  sql += ' ORDER BY created_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as UsageLog[];
}

// === Websites ===

/**
 * @summary Shape of a Website record or payload.
 */
export interface Website {
  id: number;
  name: string;
  slug: string;
  url: string | null;
  is_active: number;
  is_default: number;
  deploy_method: 'ssh_rsync' | 'local' | 'webhook';
  ssh_host: string | null;
  ssh_user: string | null;
  ssh_key_path: string | null;
  ssh_opts_extra: string | null;
  remote_path: string | null;
  local_source_path: string | null;
  verify_url: string | null;
  api_endpoint: string | null;
  api_key: string | null;
  webhook_url: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

function websiteFromRow(row: any): Website | undefined {
  return row ? (row as Website) : undefined;
}

function getNextWebsiteSortOrder(): number {
  const row = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 as next FROM websites').get() as any;
  return row.next || 1;
}

/**
 * @summary Create a new Website record.

 * @param fields - Partial fields to update.
 * @returns The created Website record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createWebsite(fields: {
  name: string;
  slug: string;
  url?: string | null;
  isActive?: boolean;
  isDefault?: boolean;
  deployMethod?: Website['deploy_method'];
  sshHost?: string | null;
  sshUser?: string | null;
  sshKeyPath?: string | null;
  sshOptsExtra?: string | null;
  remotePath?: string | null;
  localSourcePath?: string | null;
  verifyUrl?: string | null;
  apiEndpoint?: string | null;
  apiKey?: string | null;
  webhookUrl?: string | null;
  sortOrder?: number;
}): Website {
  if (fields.isDefault) {
    db.prepare('UPDATE websites SET is_default = 0').run();
  }
  const sortOrder = fields.sortOrder ?? getNextWebsiteSortOrder();
  const result = db.prepare(`
    INSERT INTO websites (
      name, slug, url, is_active, is_default, deploy_method,
      ssh_host, ssh_user, ssh_key_path, ssh_opts_extra, remote_path,
      local_source_path, verify_url, api_endpoint, api_key, webhook_url, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.slug,
    fields.url ?? null,
    fields.isActive !== false ? 1 : 0,
    fields.isDefault ? 1 : 0,
    fields.deployMethod || 'ssh_rsync',
    fields.sshHost ?? null,
    fields.sshUser ?? null,
    fields.sshKeyPath ?? null,
    fields.sshOptsExtra ?? null,
    fields.remotePath ?? null,
    fields.localSourcePath ?? null,
    fields.verifyUrl ?? null,
    fields.apiEndpoint ?? null,
    fields.apiKey ?? null,
    fields.webhookUrl ?? null,
    sortOrder
  );
  return getWebsite(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a Website record by identifier.

 * @param id - Entity identifier.
 * @returns The requested Website record, or undefined if not found.
 */
export function getWebsite(id: number): Website | undefined {
  return websiteFromRow(db.prepare('SELECT * FROM websites WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()));
}

/**
 * @summary Retrieve a WebsiteBySlug record by identifier.

 * @param slug - Parameter.
 * @returns The requested WebsiteBySlug record, or undefined if not found.
 */
export function getWebsiteBySlug(slug: string): Website | undefined {
  return websiteFromRow(db.prepare('SELECT * FROM websites WHERE slug = ?').get(slug));
}

/**
 * @summary List Websites records.

 * @param activeOnly = false - Parameter.
 * @returns Website[].
 */
export function listWebsites(activeOnly = false): Website[] {
  const sql = activeOnly
    ? 'SELECT * FROM websites WHERE is_active = 1 ORDER BY sort_order ASC, id ASC'
    : 'SELECT * FROM websites ORDER BY sort_order ASC, id ASC';
  return (db.prepare(sql).all() as any[]).map(websiteFromRow).filter((w): w is Website => !!w);
}

/**
 * @summary Retrieve a DefaultWebsite record by identifier.

 * @returns The requested DefaultWebsite record, or undefined if not found.
 */
export function getDefaultWebsite(): Website | undefined {
  return websiteFromRow(db.prepare('SELECT * FROM websites WHERE is_active = 1 AND is_default = 1 ORDER BY sort_order ASC, id ASC LIMIT 1').get());
}

/**
 * @summary Update an existing Website record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateWebsite(
  id: number,
  fields: Partial<Omit<Website, 'id' | 'created_at' | 'updated_at'>>
) {
  const existing = getWebsite(id);
  if (!existing) return;
  if (fields.is_default) {
    db.prepare('UPDATE websites SET is_default = 0').run();
  }
  db.prepare(`
    UPDATE websites SET
      name = COALESCE(?, name),
      slug = COALESCE(?, slug),
      url = COALESCE(?, url),
      is_active = COALESCE(?, is_active),
      is_default = COALESCE(?, is_default),
      deploy_method = COALESCE(?, deploy_method),
      ssh_host = COALESCE(?, ssh_host),
      ssh_user = COALESCE(?, ssh_user),
      ssh_key_path = COALESCE(?, ssh_key_path),
      ssh_opts_extra = COALESCE(?, ssh_opts_extra),
      remote_path = COALESCE(?, remote_path),
      local_source_path = COALESCE(?, local_source_path),
      verify_url = COALESCE(?, verify_url),
      api_endpoint = COALESCE(?, api_endpoint),
      api_key = COALESCE(?, api_key),
      webhook_url = COALESCE(?, webhook_url),
      sort_order = COALESCE(?, sort_order),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.slug ?? null,
    fields.url !== undefined ? fields.url : null,
    fields.is_active !== undefined ? fields.is_active : null,
    fields.is_default !== undefined ? fields.is_default : null,
    fields.deploy_method ?? null,
    fields.ssh_host !== undefined ? fields.ssh_host : null,
    fields.ssh_user !== undefined ? fields.ssh_user : null,
    fields.ssh_key_path !== undefined ? fields.ssh_key_path : null,
    fields.ssh_opts_extra !== undefined ? fields.ssh_opts_extra : null,
    fields.remote_path !== undefined ? fields.remote_path : null,
    fields.local_source_path !== undefined ? fields.local_source_path : null,
    fields.verify_url !== undefined ? fields.verify_url : null,
    fields.api_endpoint !== undefined ? fields.api_endpoint : null,
    fields.api_key !== undefined ? fields.api_key : null,
    fields.webhook_url !== undefined ? fields.webhook_url : null,
    fields.sort_order ?? null,
    id
  );
}

/**
 * @summary Delete a Website record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteWebsite(id: number) {
  db.prepare('DELETE FROM websites WHERE id = ?').run(id);
}

/**
 * @summary Update an existing WebsiteSortOrder record.

 * @param id - Entity identifier.
 * @param sortOrder - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateWebsiteSortOrder(id: number, sortOrder: number) {
  db.prepare('UPDATE websites SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(sortOrder, id);
}


// === Social listening ===

/**
 * @summary Shape of a ListeningQuery record or payload.
 */
export interface ListeningQuery {
  id: number;
  name: string;
  query: string;
  networks: string | null;
  status: 'active' | 'paused';
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a ListeningMention record or payload.
 */
export interface ListeningMention {
  id: number;
  query_id: number;
  network: string;
  external_item_id: string;
  author_name: string | null;
  author_handle: string | null;
  content: string | null;
  url: string | null;
  published_at: string | null;
  sentiment: 'positive' | 'neutral' | 'negative' | 'unknown' | null;
  sentiment_score: number | null;
  raw_json: string | null;
  fetched_at: string;
  created_at: string;
}

/**
 * @summary Create a new ListeningQuery record.

 * @param fields - Partial fields to update.
 * @returns The created ListeningQuery record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createListeningQuery(fields: {
  name: string;
  query: string;
  networks?: string[];
  status?: ListeningQuery['status'];
  createdBy?: number;
}): ListeningQuery {
  const result = db.prepare(`
    INSERT INTO listening_queries (name, query, networks, status, created_by)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.query,
    fields.networks ? JSON.stringify(fields.networks) : null,
    fields.status ?? 'paused',
    fields.createdBy ?? null
  );
  return getListeningQueryById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a ListeningQueryById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ListeningQueryById record, or undefined if not found.
 */
export function getListeningQueryById(id: number): ListeningQuery | undefined {
  return db.prepare('SELECT * FROM listening_queries WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ListeningQuery | undefined;
}

/**
 * @summary Retrieve a ListeningQueries record by identifier.

 * @param status - Parameter.
 * @returns Array of ListeningQueries records.
 */
export function getListeningQueries(status?: ListeningQuery['status']): ListeningQuery[] {
  let sql = 'SELECT * FROM listening_queries';
  const params: any[] = [];
  if (status) {
    sql += ' WHERE status = ?';
    params.push(status);
  }
  sql += ' ORDER BY updated_at DESC, id DESC';
  return db.prepare(sql).all(...params) as ListeningQuery[];
}

/**
 * @summary Update an existing ListeningQuery record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateListeningQuery(
  id: number,
  fields: Partial<Pick<ListeningQuery, 'name' | 'query' | 'networks' | 'status'>>
) {
  const existing = getListeningQueryById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE listening_queries SET
      name = COALESCE(?, name),
      query = COALESCE(?, query),
      networks = COALESCE(?, networks),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.query ?? null,
    fields.networks !== undefined ? (fields.networks ? JSON.stringify(fields.networks) : null) : null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a ListeningQuery record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteListeningQuery(id: number) {
  db.prepare('DELETE FROM listening_queries WHERE id = ?').run(id);
}

/**
 * @summary Create a new ListeningMention record.

 * @param fields - Partial fields to update.
 * @returns The created ListeningMention record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createListeningMention(fields: Omit<ListeningMention, 'id' | 'fetched_at' | 'created_at'>): ListeningMention {
  const existing = db.prepare('SELECT id FROM listening_mentions WHERE query_id = ? AND network = ? AND external_item_id = ?')
    .get(fields.query_id, fields.network, fields.external_item_id) as { id: number } | undefined;
  if (existing) {
    db.prepare(`
      UPDATE listening_mentions SET
        author_name = COALESCE(?, author_name),
        author_handle = COALESCE(?, author_handle),
        content = COALESCE(?, content),
        url = COALESCE(?, url),
        published_at = COALESCE(?, published_at),
        sentiment = COALESCE(?, sentiment),
        sentiment_score = COALESCE(?, sentiment_score),
        raw_json = COALESCE(?, raw_json),
        fetched_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      fields.author_name ?? null,
      fields.author_handle ?? null,
      fields.content ?? null,
      fields.url ?? null,
      fields.published_at ?? null,
      fields.sentiment ?? null,
      fields.sentiment_score ?? null,
      fields.raw_json ?? null,
      existing.id
    );
    return getListeningMentionById(existing.id)!;
  }

  const result = db.prepare(`
    INSERT INTO listening_mentions (query_id, network, external_item_id, author_name, author_handle, content, url, published_at, sentiment, sentiment_score, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.query_id,
    fields.network,
    fields.external_item_id,
    fields.author_name ?? null,
    fields.author_handle ?? null,
    fields.content ?? null,
    fields.url ?? null,
    fields.published_at ?? null,
    fields.sentiment ?? null,
    fields.sentiment_score ?? null,
    fields.raw_json ?? null
  );
  return getListeningMentionById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a ListeningMentionById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested ListeningMentionById record, or undefined if not found.
 */
export function getListeningMentionById(id: number): ListeningMention | undefined {
  return db.prepare('SELECT * FROM listening_mentions WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ListeningMention | undefined;
}

/**
 * @summary Retrieve a ListeningMentions record by identifier.

 * @param filters - Parameter.
 * @returns Array of ListeningMentions records.
 */
export function getListeningMentions(filters?: { queryId?: number; network?: string; sentiment?: string; limit?: number }): ListeningMention[] {
  let sql = 'SELECT * FROM listening_mentions WHERE 1=1';
  const params: any[] = [];
  if (filters?.queryId !== undefined) {
    sql += ' AND query_id = ?';
    params.push(filters.queryId);
  }
  if (filters?.network) {
    sql += ' AND network = ?';
    params.push(filters.network);
  }
  if (filters?.sentiment) {
    sql += ' AND sentiment = ?';
    params.push(filters.sentiment);
  }
  sql += ' ORDER BY published_at DESC, fetched_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as ListeningMention[];
}

/**
 * @summary Update an existing ListeningMentionSentiment record.

 * @param id - Entity identifier.
 * @param sentiment - Parameter.
 * @param sentimentScore - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateListeningMentionSentiment(
  id: number,
  sentiment: ListeningMention['sentiment'],
  sentimentScore?: number | null
) {
  db.prepare(`
    UPDATE listening_mentions SET
      sentiment = ?,
      sentiment_score = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(sentiment, sentimentScore ?? null, id);
}

/**
 * @summary Shape of a ListeningSentimentStats record or payload.
 */
export interface ListeningSentimentStats {
  positive: number;
  neutral: number;
  negative: number;
  unknown: number;
  total: number;
  avg_score: number | null;
}

/**
 * @summary Retrieve a ListeningSentimentStats record by identifier.

 * @param queryId - Entity identifier.
 * @returns The requested ListeningSentimentStats record, or undefined if not found.
 */
export function getListeningSentimentStats(queryId?: number): ListeningSentimentStats {
  let sql = `
    SELECT
      COALESCE(SUM(CASE WHEN sentiment = 'positive' THEN 1 ELSE 0 END), 0) AS positive,
      COALESCE(SUM(CASE WHEN sentiment = 'neutral' THEN 1 ELSE 0 END), 0) AS neutral,
      COALESCE(SUM(CASE WHEN sentiment = 'negative' THEN 1 ELSE 0 END), 0) AS negative,
      COALESCE(SUM(CASE WHEN sentiment IS NULL OR sentiment = 'unknown' THEN 1 ELSE 0 END), 0) AS unknown,
      COUNT(*) AS total,
      AVG(sentiment_score) AS avg_score
    FROM listening_mentions
    WHERE 1=1
  `;
  const params: any[] = [];
  if (queryId !== undefined) {
    sql += ' AND query_id = ?';
    params.push(queryId);
  }
  const row = db.prepare(sql).get(...params) as any;
  return {
    positive: row?.positive || 0,
    neutral: row?.neutral || 0,
    negative: row?.negative || 0,
    unknown: row?.unknown || 0,
    total: row?.total || 0,
    avg_score: row?.avg_score ?? null,
  };
}

/**
 * @summary Shape of a ListeningMentionTrendPoint record or payload.
 */
export interface ListeningMentionTrendPoint {
  date: string;
  total: number;
  positive: number;
  neutral: number;
  negative: number;
}

/**
 * @summary Retrieve a ListeningMentionsTrend record by identifier.

 * @param queryId - Entity identifier.
 * @param days = 14 - Parameter.
 * @returns Array of ListeningMentionsTrend records.
 */
export function getListeningMentionsTrend(queryId?: number, days = 14): ListeningMentionTrendPoint[] {
  let sql = `
    SELECT
      date(COALESCE(published_at, fetched_at)) AS date,
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN sentiment = 'positive' THEN 1 ELSE 0 END), 0) AS positive,
      COALESCE(SUM(CASE WHEN sentiment = 'neutral' THEN 1 ELSE 0 END), 0) AS neutral,
      COALESCE(SUM(CASE WHEN sentiment = 'negative' THEN 1 ELSE 0 END), 0) AS negative
    FROM listening_mentions
    WHERE COALESCE(published_at, fetched_at) >= date('now', ?)
  `;
  const params: any[] = [`-${days} days`];
  if (queryId !== undefined) {
    sql += ' AND query_id = ?';
    params.push(queryId);
  }
  sql += ' GROUP BY date ORDER BY date ASC';
  return db.prepare(sql).all(...params) as ListeningMentionTrendPoint[];
}

// === Bulk schedule upload jobs ===

/**
 * @summary Create a new BulkUploadJob record.

 * @param fields - Partial fields to update.
 * @returns The created BulkUploadJob record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createBulkUploadJob(fields: {
  filename: string;
  totalRows: number;
  successRows?: number;
  errorRows?: number;
  errorsJson?: any;
  status?: BulkUploadJob['status'];
  createdBy?: number | null;
}): BulkUploadJob {
  const result = db.prepare(`
    INSERT INTO bulk_upload_jobs (filename, total_rows, success_rows, error_rows, errors_json, status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.filename,
    fields.totalRows,
    fields.successRows ?? 0,
    fields.errorRows ?? 0,
    JSON.stringify(fields.errorsJson ?? []),
    fields.status ?? 'pending',
    fields.createdBy ?? null
  );
  return getBulkUploadJobById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a BulkUploadJobById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested BulkUploadJobById record, or undefined if not found.
 */
export function getBulkUploadJobById(id: number): BulkUploadJob | undefined {
  return db.prepare('SELECT * FROM bulk_upload_jobs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as BulkUploadJob | undefined;
}

/**
 * @summary Update an existing BulkUploadJob record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateBulkUploadJob(
  id: number,
  fields: Partial<Omit<BulkUploadJob, 'id' | 'created_at'>>
) {
  const existing = getBulkUploadJobById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE bulk_upload_jobs SET
      filename = COALESCE(?, filename),
      total_rows = COALESCE(?, total_rows),
      success_rows = COALESCE(?, success_rows),
      error_rows = COALESCE(?, error_rows),
      errors_json = COALESCE(?, errors_json),
      status = COALESCE(?, status),
      created_by = COALESCE(?, created_by)
    WHERE id = ?
  `).run(
    fields.filename ?? null,
    fields.total_rows ?? null,
    fields.success_rows ?? null,
    fields.error_rows ?? null,
    fields.errors_json !== undefined ? JSON.stringify(fields.errors_json) : null,
    fields.status ?? null,
    fields.created_by !== undefined ? fields.created_by : null,
    id
  );
}

/**
 * @summary List BulkUploadJobs records.

 * @param limit = 100 - Maximum number of records.
 * @returns BulkUploadJob[].
 */
export function listBulkUploadJobs(limit = 100): BulkUploadJob[] {
  return db.prepare('SELECT * FROM bulk_upload_jobs ORDER BY created_at DESC LIMIT ?').all(limit) as BulkUploadJob[];
}

/**
 * Creates a draft and a pending publication from a bulk schedule row.
 *
 * @param row - Bulk schedule row containing content and scheduling details.
 * @returns The created draft and publication IDs.
 */
export function createBulkScheduledDraftAndPublication(
  row: BulkScheduleRow
): { draftId: number; publicationId: number } {
  const insertDraft = db.prepare(`
    INSERT INTO drafts (title, content, content_type, hero_image, hero_alt, category, country, status, keywords, network)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPublication = db.prepare(`
    INSERT INTO publications (draft_id, channel, account_id, scheduled_at, status)
    VALUES (?, ?, NULL, ?, 'pending')
  `);

  const tx = db.transaction(() => {
    const draftId = Number(
      insertDraft.run(
        row.title,
        row.content,
        row.content_type,
        row.image_url,
        row.image_url ? 'Imagen de carga masiva' : null,
        'ia',
        'both',
        row.status,
        row.tags ? row.tags.join(', ') : null,
        row.channel
      ).lastInsertRowid
    );

    const publicationId = Number(
      // CW-172: misma normalización naive UTC que createPublication; sin ella
      // la comparación lexicográfica del tick desplaza la publicación.
      insertPublication.run(draftId, row.channel, normalizeScheduledAt(row.scheduled_at)).lastInsertRowid
    );

    return { draftId, publicationId };
  });

  return tx();
}

// === UTM links and ROI metrics ===

/**
 * @summary Shape of a UtmLink record or payload.
 */
export interface UtmLink {
  id: number;
  base_url: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_term: string | null;
  utm_content: string | null;
  full_url: string;
  campaign_id: number | null;
  draft_id: number | null;
  channel: string | null;
  created_by: number | null;
  created_at: string;
}

/**
 * @summary Shape of a UtmMetric record or payload.
 */
export interface UtmMetric {
  id: number;
  utm_link_id: number;
  date: string;
  clicks: number;
  impressions: number;
  conversions: number;
  cost: number;
  revenue: number;
  raw_json: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Create a new UtmLink record.

 * @param fields - Partial fields to update.
 * @returns The created UtmLink record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createUtmLink(fields: {
  baseUrl: string;
  source: string;
  medium: string;
  campaign: string;
  term?: string;
  content?: string;
  fullUrl: string;
  campaignId?: number | null;
  draftId?: number | null;
  channel?: string;
  createdBy?: number | null;
}): UtmLink {
  const result = db.prepare(`
    INSERT INTO utm_links (base_url, utm_source, utm_medium, utm_campaign, utm_term, utm_content, full_url, campaign_id, draft_id, channel, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.baseUrl,
    fields.source,
    fields.medium,
    fields.campaign,
    fields.term || null,
    fields.content || null,
    fields.fullUrl,
    fields.campaignId ?? null,
    fields.draftId ?? null,
    fields.channel || null,
    fields.createdBy ?? null
  );
  return getUtmLinkById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a UtmLinkById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested UtmLinkById record, or undefined if not found.
 */
export function getUtmLinkById(id: number, tenantId?: string): UtmLink | undefined {
  // CW-163: optional tenant scope (IDOR hardening). No tenantId = legacy/global behavior.
  const row = (tenantId
    ? db.prepare('SELECT * FROM utm_links WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM utm_links WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid())) as UtmLink | null | undefined;
  return row ?? undefined;
}

/**
 * @summary Retrieve a UtmLinks record by identifier.

 * @param filters - Parameter.
 * @returns Array of UtmLinks records.
 */
export function getUtmLinks(filters?: {
  campaignId?: number | null;
  draftId?: number | null;
  createdBy?: number | null;
  channel?: string;
  search?: string;
  limit?: number;
}): UtmLink[] {
  const conditions: string[] = [];
  const params: any[] = [];
  if (filters?.campaignId !== undefined) {
    conditions.push('campaign_id = ?');
    params.push(filters.campaignId);
  }
  if (filters?.draftId !== undefined) {
    conditions.push('draft_id = ?');
    params.push(filters.draftId);
  }
  if (filters?.createdBy !== undefined) {
    conditions.push('created_by = ?');
    params.push(filters.createdBy);
  }
  if (filters?.channel) {
    conditions.push('channel = ?');
    params.push(filters.channel);
  }
  if (filters?.search) {
    conditions.push('(utm_campaign LIKE ? OR utm_source LIKE ? OR utm_medium LIKE ? OR base_url LIKE ?)');
    const like = `%${filters.search}%`;
    params.push(like, like, like, like);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = filters?.limit ? 'LIMIT ?' : '';
  if (filters?.limit) params.push(filters.limit);
  return db.prepare(`SELECT * FROM utm_links ${where} ORDER BY created_at DESC ${limit}`).all(...params) as UtmLink[];
}

/**
 * @summary Delete a UtmLink record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteUtmLink(id: number) {
  db.prepare('DELETE FROM utm_links WHERE id = ?').run(id);
}

/**
 * @summary Update an existing UtmLinkDraft record.

 * @param id - Entity identifier.
 * @param draftId - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateUtmLinkDraft(id: number, draftId: number | null) {
  db.prepare('UPDATE utm_links SET draft_id = ? WHERE id = ?').run(draftId ?? null, id);
}

// --------------------------------------------------------------------------
// RSS auto-posting / content curation
// --------------------------------------------------------------------------

/**
 * @summary Shape of a RssFeed record or payload.
 */
export interface RssFeed {
  id: number;
  name: string;
  url: string;
  category: string;
  keywords_filter: string;
  is_active: number;
  check_interval_minutes: number;
  last_checked_at: string | null;
  default_channel: string;
  default_tone: string;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a RssItemStatus record or payload.
 */
export type RssItemStatus = 'new' | 'processed' | 'ignored' | 'error';

/**
 * @summary Shape of a RssItem record or payload.
 */
export interface RssItem {
  id: number;
  feed_id: number;
  guid: string;
  title: string;
  link: string;
  description: string | null;
  published_at: string | null;
  processed_at: string | null;
  draft_id: number | null;
  status: RssItemStatus;
  raw_json: string;
  created_at: string;
}

/**
 * @summary Create a new RssFeed record.

 * @param fields - Partial fields to update.
 * @returns The created RssFeed record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createRssFeed(fields: {
  name: string;
  url: string;
  category?: string;
  keywordsFilter?: string;
  isActive?: boolean | number;
  checkIntervalMinutes?: number;
  defaultChannel?: string;
  defaultTone?: string;
  createdBy?: number | null;
}): RssFeed {
  const result = db.prepare(`
    INSERT INTO rss_feeds (name, url, category, keywords_filter, is_active, check_interval_minutes, default_channel, default_tone, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.url,
    fields.category || 'general',
    fields.keywordsFilter || '',
    fields.isActive === false || fields.isActive === 0 ? 0 : 1,
    fields.checkIntervalMinutes ?? 60,
    fields.defaultChannel || 'blog',
    fields.defaultTone || 'professional',
    fields.createdBy ?? null
  );
  return getRssFeedById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a RssFeedById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested RssFeedById record, or undefined if not found.
 */
export function getRssFeedById(id: number): RssFeed | undefined {
  return db.prepare('SELECT * FROM rss_feeds WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as RssFeed | undefined;
}

/**
 * @summary List RssFeeds records.

 * @param onlyActive = false - Parameter.
 * @returns RssFeed[].
 */
export function listRssFeeds(onlyActive = false): RssFeed[] {
  if (onlyActive) {
    return db.prepare('SELECT * FROM rss_feeds WHERE is_active = 1 ORDER BY name ASC').all() as RssFeed[];
  }
  return db.prepare('SELECT * FROM rss_feeds ORDER BY name ASC').all() as RssFeed[];
}

/**
 * @summary Retrieve a ActiveRssFeedsDue record by identifier.

 * @returns Array of ActiveRssFeedsDue records.
 */
export function getActiveRssFeedsDue(): RssFeed[] {
  return db.prepare(`
    SELECT * FROM rss_feeds
    WHERE is_active = 1
      AND (last_checked_at IS NULL OR datetime(last_checked_at, '+' || check_interval_minutes || ' minutes') <= datetime('now'))
    ORDER BY last_checked_at ASC
  `).all() as RssFeed[];
}

/**
 * @summary Update an existing RssFeed record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateRssFeed(
  id: number,
  fields: {
    name?: string;
    url?: string;
    category?: string;
    keywordsFilter?: string;
    isActive?: boolean | number;
    checkIntervalMinutes?: number;
    defaultChannel?: string;
    defaultTone?: string;
  }
) {
  db.prepare(`
    UPDATE rss_feeds SET
      name = COALESCE(?, name),
      url = COALESCE(?, url),
      category = COALESCE(?, category),
      keywords_filter = COALESCE(?, keywords_filter),
      is_active = COALESCE(?, is_active),
      check_interval_minutes = COALESCE(?, check_interval_minutes),
      default_channel = COALESCE(?, default_channel),
      default_tone = COALESCE(?, default_tone),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.url ?? null,
    fields.category ?? null,
    fields.keywordsFilter ?? null,
    fields.isActive !== undefined ? (fields.isActive === false || fields.isActive === 0 ? 0 : 1) : null,
    fields.checkIntervalMinutes ?? null,
    fields.defaultChannel ?? null,
    fields.defaultTone ?? null,
    id
  );
}

/**
 * @summary Delete a RssFeed record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteRssFeed(id: number) {
  db.prepare('DELETE FROM rss_feeds WHERE id = ?').run(id);
}

/**
 * @summary markRssFeedChecked handler.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function markRssFeedChecked(id: number) {
  db.prepare("UPDATE rss_feeds SET last_checked_at = datetime('now'), updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
}

/**
 * @summary Create a new RssItem record.

 * @param fields - Partial fields to update.
 * @returns The created RssItem record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createRssItem(fields: {
  feedId: number;
  guid: string;
  title: string;
  link: string;
  description?: string | null;
  publishedAt?: string | null;
  rawJson?: any;
  status?: RssItemStatus;
}): RssItem {
  const result = db.prepare(`
    INSERT INTO rss_items (feed_id, guid, title, link, description, published_at, raw_json, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.feedId,
    fields.guid,
    fields.title,
    fields.link,
    fields.description ?? null,
    fields.publishedAt ?? null,
    fields.rawJson !== undefined ? JSON.stringify(fields.rawJson) : '{}',
    fields.status || 'new'
  );
  return getRssItemById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a RssItemById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested RssItemById record, or undefined if not found.
 */
export function getRssItemById(id: number): RssItem | undefined {
  return db.prepare('SELECT * FROM rss_items WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as RssItem | undefined;
}

/**
 * @summary Retrieve a RssItemByGuid record by identifier.

 * @param feedId - Entity identifier.
 * @param guid - Entity identifier.
 * @returns The requested RssItemByGuid record, or undefined if not found.
 */
export function getRssItemByGuid(feedId: number, guid: string): RssItem | undefined {
  return db.prepare('SELECT * FROM rss_items WHERE feed_id = ? AND guid = ?').get(feedId, guid) as RssItem | undefined;
}

/**
 * @summary List RssItemsByFeed records.

 * @param feedId - Entity identifier.
 * @param limit = 200 - Maximum number of records.
 * @returns RssItem[].
 */
export function listRssItemsByFeed(feedId: number, limit = 200): RssItem[] {
  return db.prepare('SELECT * FROM rss_items WHERE feed_id = ? ORDER BY created_at DESC LIMIT ?').all(feedId, limit) as RssItem[];
}

/**
 * @summary List RssItems records.

 * @param filters - Parameter.
 * @returns RssItem[].
 */
export function listRssItems(filters?: {
  feedId?: number;
  status?: RssItemStatus;
  limit?: number;
}): RssItem[] {
  const conditions: string[] = [];
  const params: any[] = [];
  if (filters?.feedId !== undefined) {
    conditions.push('feed_id = ?');
    params.push(filters.feedId);
  }
  if (filters?.status) {
    conditions.push('status = ?');
    params.push(filters.status);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = filters?.limit ? 'LIMIT ?' : '';
  if (filters?.limit) params.push(filters.limit);
  return db.prepare(`SELECT * FROM rss_items ${where} ORDER BY created_at DESC ${limit}`).all(...params) as RssItem[];
}

/**
 * @summary List PendingRssItems records.

 * @param feedId - Entity identifier.
 * @param limit = 50 - Maximum number of records.
 * @returns RssItem[].
 */
export function listPendingRssItems(feedId?: number, limit = 50): RssItem[] {
  const conditions = ['status = ?'];
  const params: any[] = ['new'];
  if (feedId !== undefined) {
    conditions.push('feed_id = ?');
    params.push(feedId);
  }
  return db.prepare(`SELECT * FROM rss_items WHERE ${conditions.join(' AND ')} ORDER BY created_at ASC LIMIT ?`).all(...params, limit) as RssItem[];
}

/**
 * @summary Update an existing RssItemStatus record.

 * @param id - Entity identifier.
 * @param status - Parameter.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateRssItemStatus(
  id: number,
  status: RssItemStatus,
  fields: { draftId?: number | null; processedAt?: string | null; rawJson?: any } = {}
) {
  db.prepare(`
    UPDATE rss_items SET
      status = ?,
      draft_id = COALESCE(?, draft_id),
      processed_at = COALESCE(?, processed_at),
      raw_json = COALESCE(?, raw_json)
    WHERE id = ?
  `).run(
    status,
    fields.draftId !== undefined ? (fields.draftId ?? null) : null,
    fields.processedAt ?? null,
    fields.rawJson !== undefined ? JSON.stringify(fields.rawJson) : null,
    id
  );
}

/**
 * @summary Count RssItemsByStatus records.

 * @param feedId - Entity identifier.
 * @returns Record<RssItemStatus, number>.
 */
export function countRssItemsByStatus(feedId?: number): Record<RssItemStatus, number> {
  const conditions: string[] = [];
  const params: any[] = [];
  if (feedId !== undefined) {
    conditions.push('feed_id = ?');
    params.push(feedId);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT status, COUNT(*) as c FROM rss_items ${where} GROUP BY status`).all(...params) as { status: RssItemStatus; c: number }[];
  const result: Record<RssItemStatus, number> = { new: 0, processed: 0, ignored: 0, error: 0 };
  for (const row of rows) {
    result[row.status] = Number(row.c);
  }
  return result;
}

/**
 * @summary Create a new UtmMetric record.

 * @param fields - Partial fields to update.
 * @returns The created UtmMetric record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createUtmMetric(fields: {
  utmLinkId: number;
  date: string;
  clicks?: number;
  impressions?: number;
  conversions?: number;
  cost?: number;
  revenue?: number;
  rawJson?: any;
}): UtmMetric {
  const result = db.prepare(`
    INSERT INTO utm_metrics (utm_link_id, date, clicks, impressions, conversions, cost, revenue, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(utm_link_id, date) DO UPDATE SET
      clicks = excluded.clicks,
      impressions = excluded.impressions,
      conversions = excluded.conversions,
      cost = excluded.cost,
      revenue = excluded.revenue,
      raw_json = excluded.raw_json,
      updated_at = CURRENT_TIMESTAMP
  `).run(
    fields.utmLinkId,
    fields.date,
    fields.clicks ?? 0,
    fields.impressions ?? 0,
    fields.conversions ?? 0,
    fields.cost ?? 0,
    fields.revenue ?? 0,
    fields.rawJson !== undefined ? JSON.stringify(fields.rawJson) : null
  );
  return getUtmMetricById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a UtmMetricById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested UtmMetricById record, or undefined if not found.
 */
export function getUtmMetricById(id: number): UtmMetric | undefined {
  return db.prepare('SELECT * FROM utm_metrics WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as UtmMetric | undefined;
}

/**
 * @summary Retrieve a UtmMetricsByLinkId record by identifier.

 * @param utmLinkId - Entity identifier.
 * @returns Array of UtmMetricsByLinkId records.
 */
export function getUtmMetricsByLinkId(utmLinkId: number): UtmMetric[] {
  return db.prepare(`
    SELECT * FROM utm_metrics
    WHERE utm_link_id = ?
    ORDER BY date DESC
  `).all(utmLinkId) as UtmMetric[];
}

/**
 * @summary Shape of a UtmAggregate record or payload.
 */
export interface UtmAggregate {
  clicks: number;
  impressions: number;
  conversions: number;
  cost: number;
  revenue: number;
  ctr: number | null;
  cpc: number | null;
  roi: number | null;
}

/**
 * @summary aggregateUtmMetrics handler.

 * @param utmLinkId - Entity identifier.
 * @returns UtmAggregate.
 */
export function aggregateUtmMetrics(utmLinkId: number): UtmAggregate {
  const row = db.prepare(`
    SELECT
      COALESCE(SUM(clicks), 0) AS clicks,
      COALESCE(SUM(impressions), 0) AS impressions,
      COALESCE(SUM(conversions), 0) AS conversions,
      COALESCE(SUM(cost), 0) AS cost,
      COALESCE(SUM(revenue), 0) AS revenue
    FROM utm_metrics
    WHERE utm_link_id = ?
  `).get(utmLinkId) as {
    clicks: number;
    impressions: number;
    conversions: number;
    cost: number;
    revenue: number;
  };
  const clicks = Number(row.clicks);
  const impressions = Number(row.impressions);
  const cost = Number(row.cost);
  const revenue = Number(row.revenue);
  return {
    clicks,
    impressions,
    conversions: Number(row.conversions),
    cost,
    revenue,
    ctr: impressions > 0 ? clicks / impressions : null,
    cpc: clicks > 0 ? cost / clicks : null,
    roi: cost > 0 ? (revenue - cost) / cost : null,
  };
}

/**
 * @summary aggregateUtmMetricsByCampaign handler.

 * @param campaignId - Entity identifier.
 * @returns UtmAggregate &.
 */
export function aggregateUtmMetricsByCampaign(campaignId: number): UtmAggregate & { link_count: number } {
  const row = db.prepare(`
    SELECT
      COUNT(DISTINCT utm_links.id) AS link_count,
      COALESCE(SUM(utm_metrics.clicks), 0) AS clicks,
      COALESCE(SUM(utm_metrics.impressions), 0) AS impressions,
      COALESCE(SUM(utm_metrics.conversions), 0) AS conversions,
      COALESCE(SUM(utm_metrics.cost), 0) AS cost,
      COALESCE(SUM(utm_metrics.revenue), 0) AS revenue
    FROM utm_links
    LEFT JOIN utm_metrics ON utm_metrics.utm_link_id = utm_links.id
    WHERE utm_links.campaign_id = ?
  `).get(campaignId) as {
    link_count: number;
    clicks: number;
    impressions: number;
    conversions: number;
    cost: number;
    revenue: number;
  };
  const clicks = Number(row.clicks);
  const impressions = Number(row.impressions);
  const cost = Number(row.cost);
  const revenue = Number(row.revenue);
  return {
    link_count: Number(row.link_count),
    clicks,
    impressions,
    conversions: Number(row.conversions),
    cost,
    revenue,
    ctr: impressions > 0 ? clicks / impressions : null,
    cpc: clicks > 0 ? cost / clicks : null,
    roi: cost > 0 ? (revenue - cost) / cost : null,
  };
}

// === Hashtag bank ===

/**
 * @summary Shape of a HashtagBank record or payload.
 */
export interface HashtagBank {
  id: number;
  tag: string;
  category: 'branded' | 'niche' | 'trending' | 'location' | 'community';
  network: string;
  country: string;
  usage_count: number;
  score: number;
  is_active: number;
  created_at: string;
  updated_at: string;
  // CW-100: el banco es por tenant (S1 multi-tenant, src/tenant.ts). 'default' =
  // tenant del dueno; las filas pre-S1 quedaron con ese valor.
  tenant_id: string;
}

/**
 * @summary Shape of a HashtagCategory record or payload.
 */
export type HashtagCategory = HashtagBank['category'];

/**
 * @summary Fail-closed para hashtag_bank: exige tenant_id en cada operacion
 * (mismo contrato que src/tenant.ts: claim ausente = deny).
 */
function requireHashtagTenant(tenantId: string | undefined | null): string {
  if (!tenantId) {
    throw new Error('Tenant requerido: hashtag_bank sin tenant_id (fail-closed).');
  }
  return tenantId;
}

/**
 * @summary Hash a ensurehashtagbanktable.

 * @returns Nothing.
 */
export function ensureHashtagBankTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hashtag_bank (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tag TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('branded', 'niche', 'trending', 'location', 'community')),
      network TEXT NOT NULL DEFAULT 'all',
      country TEXT NOT NULL DEFAULT 'both',
      usage_count INTEGER NOT NULL DEFAULT 0,
      score REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      UNIQUE(tenant_id, tag, network, country)
    );
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_category ON hashtag_bank(category);
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_network ON hashtag_bank(network);
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_country ON hashtag_bank(country);
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_active ON hashtag_bank(is_active);
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_score ON hashtag_bank(score DESC);
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_tenant ON hashtag_bank(tenant_id);
  `);
}

/**
 * @summary Create a new Hashtag record.

 * @param fields - Partial fields to update.
 * @returns The created Hashtag record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createHashtag(fields: {
  tag: string;
  category: HashtagCategory;
  network?: string;
  country?: string;
  score?: number;
  isActive?: boolean;
  tenantId: string;
}): HashtagBank {
  ensureHashtagBankTable();
  const tag = fields.tag.trim().toLowerCase().replace(/^#+/, '');
  const network = (fields.network || 'all').toLowerCase();
  const country = (fields.country || 'both').toLowerCase();
  const tenantId = requireHashtagTenant(fields.tenantId);
  const result = db.prepare(`
    INSERT INTO hashtag_bank (tag, category, network, country, score, is_active, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id, tag, network, country) DO UPDATE SET
      category = excluded.category,
      score = excluded.score,
      is_active = excluded.is_active,
      updated_at = CURRENT_TIMESTAMP
  `).run(tag, fields.category, network, country, fields.score ?? 0, fields.isActive ?? true ? 1 : 0, tenantId);
  return db.prepare('SELECT * FROM hashtag_bank WHERE id = ?').get(Number(result.lastInsertRowid)) as HashtagBank;
}

/**
 * @summary Retrieve a HashtagById record by identifier.

 * @param id - Entity identifier.
 * @param tenantId - Tenant dueño del tag (fail-closed: obligatorio).
 * @returns The requested HashtagById record, or undefined if not found.
 */
export function getHashtagById(id: number, tenantId: string): HashtagBank | undefined {
  ensureHashtagBankTable();
  // bun:sqlite devuelve null (no undefined) cuando no hay fila: normalizamos.
  return (db.prepare('SELECT * FROM hashtag_bank WHERE id = ? AND tenant_id = ?').get(id, requireHashtagTenant(tenantId)) ?? undefined) as HashtagBank | undefined;
}

/**
 * @summary List Hashtags records.

 * @param filters - Parameter (tenantId obligatorio, fail-closed).
 * @returns HashtagBank[].
 */
export function listHashtags(filters?: {
  category?: HashtagCategory;
  network?: string;
  country?: string;
  activeOnly?: boolean;
  limit?: number;
  offset?: number;
  tenantId: string;
}): HashtagBank[] {
  ensureHashtagBankTable();
  const conditions: string[] = ['tenant_id = ?'];
  const params: any[] = [requireHashtagTenant(filters?.tenantId)];
  if (filters?.category) {
    conditions.push('category = ?');
    params.push(filters.category);
  }
  if (filters?.network) {
    conditions.push("(network = ? OR network = 'all')");
    params.push(filters.network.toLowerCase());
  }
  if (filters?.country) {
    conditions.push("(country = ? OR country = 'both')");
    params.push(filters.country.toLowerCase());
  }
  if (filters?.activeOnly) {
    conditions.push('is_active = 1');
  }
  const where = `WHERE ${conditions.join(' AND ')}`;
  const limit = filters?.limit ?? 1000;
  const offset = filters?.offset ?? 0;
  return db.prepare(`SELECT * FROM hashtag_bank ${where} ORDER BY score DESC, usage_count DESC, tag ASC LIMIT ? OFFSET ?`).all(...params, limit, offset) as HashtagBank[];
}

/**
 * @summary Hash a searchhashtags.

 * @param query - Parameter.
 * @param filters - Parameter.
 * @returns HashtagBank[].
 */
export function searchHashtags(query: string, filters?: {
  category?: HashtagCategory;
  network?: string;
  country?: string;
  activeOnly?: boolean;
  limit?: number;
  tenantId: string;
}): HashtagBank[] {
  ensureHashtagBankTable();
  const term = `%${query.trim().toLowerCase().replace(/^#+/, '')}%`;
  const conditions: string[] = ['tag LIKE ?', 'tenant_id = ?'];
  const params: any[] = [term, requireHashtagTenant(filters?.tenantId)];
  if (filters?.category) {
    conditions.push('category = ?');
    params.push(filters.category);
  }
  if (filters?.network) {
    conditions.push("(network = ? OR network = 'all')");
    params.push(filters.network.toLowerCase());
  }
  if (filters?.country) {
    conditions.push("(country = ? OR country = 'both')");
    params.push(filters.country.toLowerCase());
  }
  if (filters?.activeOnly) {
    conditions.push('is_active = 1');
  }
  const where = conditions.join(' AND ');
  const limit = filters?.limit ?? 100;
  return db.prepare(`SELECT * FROM hashtag_bank WHERE ${where} ORDER BY score DESC, usage_count DESC, tag ASC LIMIT ?`).all(...params, limit) as HashtagBank[];
}

/**
 * @summary Hash a incrementhashtagusage.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function incrementHashtagUsage(id: number, tenantId: string) {
  ensureHashtagBankTable();
  db.prepare(`
    UPDATE hashtag_bank SET usage_count = usage_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?
  `).run(id, requireHashtagTenant(tenantId));
}

/**
 * @summary Update an existing Hashtag record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateHashtag(id: number, fields: {
  category?: HashtagCategory;
  score?: number;
  isActive?: boolean;
}, tenantId: string) {
  ensureHashtagBankTable();
  const sets: string[] = [];
  const params: any[] = [];
  if (fields.category) {
    sets.push('category = ?');
    params.push(fields.category);
  }
  if (typeof fields.score === 'number') {
    sets.push('score = ?');
    params.push(fields.score);
  }
  if (typeof fields.isActive === 'boolean') {
    sets.push('is_active = ?');
    params.push(fields.isActive ? 1 : 0);
  }
  if (!sets.length) return;
  sets.push('updated_at = CURRENT_TIMESTAMP');
  db.prepare(`UPDATE hashtag_bank SET ${sets.join(', ')} WHERE id = ? AND tenant_id = ?`).run(...params, id, requireHashtagTenant(tenantId));
}

/**
 * @summary Delete a Hashtag record.

 * @param id - Entity identifier.
 * @param tenantId - Tenant dueño del tag (fail-closed: obligatorio).
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteHashtag(id: number, tenantId: string) {
  ensureHashtagBankTable();
  db.prepare('DELETE FROM hashtag_bank WHERE id = ? AND tenant_id = ?').run(id, requireHashtagTenant(tenantId));
}

/**
 * @summary Hash a togglehashtagactive.

 * @param id - Entity identifier.
 * @param tenantId - Tenant dueño del tag (fail-closed: obligatorio).
 * @returns Nothing.
 */
export function toggleHashtagActive(id: number, tenantId: string) {
  ensureHashtagBankTable();
  db.prepare(`
    UPDATE hashtag_bank SET is_active = CASE WHEN is_active = 1 THEN 0 ELSE 1 END, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?
  `).run(id, requireHashtagTenant(tenantId));
}


// === Employee Advocacy ===

/**
 * @summary Shape of a AdvocacyCampaignStatus record or payload.
 */
export type AdvocacyCampaignStatus = 'active' | 'paused' | 'archived';

/**
 * @summary Shape of a AdvocacyCampaign record or payload.
 */
export interface AdvocacyCampaign {
  id: number;
  name: string;
  draft_id: number | null;
  status: AdvocacyCampaignStatus;
  instructions: string | null;
  scheduled_window_start: string | null;
  scheduled_window_end: string | null;
  rewards: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a AdvocacyShareStatus record or payload.
 */
export type AdvocacyShareStatus = 'pending' | 'shared' | 'scheduled' | 'error';

/**
 * @summary Shape of a AdvocacyShare record or payload.
 */
export interface AdvocacyShare {
  id: number;
  campaign_id: number;
  user_id: number;
  account_channel: string;
  account_id: number;
  variant_content: string;
  status: AdvocacyShareStatus;
  scheduled_at: string | null;
  external_url: string | null;
  engagement_estimate: number;
  publication_id: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Create a new AdvocacyCampaign record.

 * @param fields - Partial fields to update.
 * @returns The created AdvocacyCampaign record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createAdvocacyCampaign(fields: {
  name: string;
  draftId?: number | null;
  status?: AdvocacyCampaignStatus;
  instructions?: string;
  scheduledWindowStart?: string | null;
  scheduledWindowEnd?: string | null;
  rewards?: string;
  createdBy?: number | null;
}): AdvocacyCampaign {
  const result = db.prepare(`
    INSERT INTO advocacy_campaigns (name, draft_id, status, instructions, scheduled_window_start, scheduled_window_end, rewards, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.draftId ?? null,
    fields.status || 'active',
    fields.instructions || null,
    fields.scheduledWindowStart ?? null,
    fields.scheduledWindowEnd ?? null,
    fields.rewards || null,
    fields.createdBy ?? null
  );
  return getAdvocacyCampaignById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AdvocacyCampaignById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AdvocacyCampaignById record, or undefined if not found.
 */
export function getAdvocacyCampaignById(id: number, tenantId?: string): AdvocacyCampaign | undefined {
  // CW-163: optional tenant scope (IDOR hardening). No tenantId = legacy/global behavior.
  const row = (tenantId
    ? db.prepare('SELECT * FROM advocacy_campaigns WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM advocacy_campaigns WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid())) as AdvocacyCampaign | undefined;
  return row ?? undefined;
}

/**
 * @summary List AdvocacyCampaigns records.

 * @param filters - Parameter.
 * @returns AdvocacyCampaign[].
 */
export function listAdvocacyCampaigns(filters?: { status?: AdvocacyCampaignStatus; activeWindow?: boolean; createdBy?: number }): AdvocacyCampaign[] {
  const conditions: string[] = [];
  const params: any[] = [];
  if (filters?.status) {
    conditions.push('status = ?');
    params.push(filters.status);
  }
  if (filters?.createdBy !== undefined) {
    conditions.push('created_by = ?');
    params.push(filters.createdBy);
  }
  if (filters?.activeWindow) {
    conditions.push("(scheduled_window_start IS NULL OR scheduled_window_start <= datetime('now'))");
    conditions.push("(scheduled_window_end IS NULL OR scheduled_window_end >= datetime('now'))");
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return db.prepare(`SELECT * FROM advocacy_campaigns ${where} ORDER BY updated_at DESC`).all(...params) as AdvocacyCampaign[];
}

/**
 * @summary Update an existing AdvocacyCampaign record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAdvocacyCampaign(
  id: number,
  fields: {
    name?: string;
    draftId?: number | null;
    status?: AdvocacyCampaignStatus;
    instructions?: string | null;
    scheduledWindowStart?: string | null;
    scheduledWindowEnd?: string | null;
    rewards?: string | null;
  }
) {
  db.prepare(`
    UPDATE advocacy_campaigns SET
      name = COALESCE(?, name),
      draft_id = COALESCE(?, draft_id),
      status = COALESCE(?, status),
      instructions = COALESCE(?, instructions),
      scheduled_window_start = COALESCE(?, scheduled_window_start),
      scheduled_window_end = COALESCE(?, scheduled_window_end),
      rewards = COALESCE(?, rewards),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.draftId !== undefined ? fields.draftId : null,
    fields.status ?? null,
    fields.instructions !== undefined ? fields.instructions : null,
    fields.scheduledWindowStart !== undefined ? fields.scheduledWindowStart : null,
    fields.scheduledWindowEnd !== undefined ? fields.scheduledWindowEnd : null,
    fields.rewards !== undefined ? fields.rewards : null,
    id
  );
}

/**
 * @summary archiveAdvocacyCampaign handler.

 * @param id - Entity identifier.
 * @returns Nothing.
 */
export function archiveAdvocacyCampaign(id: number) {
  updateAdvocacyCampaign(id, { status: 'archived' });
}

/**
 * @summary Count AdvocacySharesByCampaign records.

 * @param campaignId - Entity identifier.
 * @returns number.
 */
export function countAdvocacySharesByCampaign(campaignId: number): number {
  return (db.prepare('SELECT COUNT(*) as c FROM advocacy_shares WHERE campaign_id = ?').get(campaignId) as { c: number }).c;
}

/**
 * @summary Create a new AdvocacyShare record.

 * @param fields - Partial fields to update.
 * @returns The created AdvocacyShare record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createAdvocacyShare(fields: {
  campaignId: number;
  userId: number;
  accountChannel: string;
  accountId: number;
  variantContent: string;
  status?: AdvocacyShareStatus;
  scheduledAt?: string | null;
  engagementEstimate?: number;
  publicationId?: number | null;
}): AdvocacyShare {
  const result = db.prepare(`
    INSERT INTO advocacy_shares (campaign_id, user_id, account_channel, account_id, variant_content, status, scheduled_at, engagement_estimate, publication_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.campaignId,
    fields.userId,
    fields.accountChannel,
    fields.accountId,
    fields.variantContent,
    fields.status || 'pending',
    // CW-172: mismo criterio naive UTC que el filtro `due` de listAdvocacyShares.
    normalizeScheduledAt(fields.scheduledAt),
    fields.engagementEstimate ?? 0,
    fields.publicationId ?? null
  );
  return getAdvocacyShareById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AdvocacyShareById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AdvocacyShareById record, or undefined if not found.
 */
export function getAdvocacyShareById(id: number): AdvocacyShare | undefined {
  return db.prepare('SELECT * FROM advocacy_shares WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as AdvocacyShare | undefined;
}

/**
 * @summary List AdvocacyShares records.

 * @param filters - Parameter.
 * @returns AdvocacyShare[].
 */
export function listAdvocacyShares(filters?: { campaignId?: number; userId?: number; status?: AdvocacyShareStatus | AdvocacyShareStatus[]; due?: boolean; limit?: number }): AdvocacyShare[] {
  const conditions: string[] = [];
  const params: any[] = [];
  if (filters?.campaignId !== undefined) {
    conditions.push('campaign_id = ?');
    params.push(filters.campaignId);
  }
  if (filters?.userId !== undefined) {
    conditions.push('user_id = ?');
    params.push(filters.userId);
  }
  if (filters?.status !== undefined) {
    if (Array.isArray(filters.status)) {
      conditions.push(`status IN (${filters.status.map(() => '?').join(', ')})`);
      params.push(...filters.status);
    } else {
      conditions.push('status = ?');
      params.push(filters.status);
    }
  }
  if (filters?.due) {
    conditions.push("status = 'scheduled'");
    conditions.push("scheduled_at IS NOT NULL AND scheduled_at <= datetime('now')");
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = filters?.limit ?? 1000;
  return db.prepare(`SELECT * FROM advocacy_shares ${where} ORDER BY created_at DESC LIMIT ?`).all(...params, limit) as AdvocacyShare[];
}

/**
 * @summary Update an existing AdvocacyShare record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAdvocacyShare(
  id: number,
  fields: {
    status?: AdvocacyShareStatus;
    scheduledAt?: string | null;
    externalUrl?: string | null;
    engagementEstimate?: number;
    publicationId?: number | null;
  }
) {
  db.prepare(`
    UPDATE advocacy_shares SET
      status = COALESCE(?, status),
      scheduled_at = COALESCE(?, scheduled_at),
      external_url = COALESCE(?, external_url),
      engagement_estimate = COALESCE(?, engagement_estimate),
      publication_id = COALESCE(?, publication_id),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.status ?? null,
    // CW-172: normalizar al mismo formato naive UTC que al crear el share.
    fields.scheduledAt !== undefined ? normalizeScheduledAt(fields.scheduledAt) : null,
    fields.externalUrl !== undefined ? fields.externalUrl : null,
    fields.engagementEstimate ?? null,
    fields.publicationId !== undefined ? fields.publicationId : null,
    id
  );
}

/**
 * @summary Retrieve a PublicationById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested PublicationById record, or undefined if not found.
 */
export function getPublicationById(id: number, tenantId?: string): Publication | undefined {
  // CW-163: optional tenant scope (IDOR hardening). No tenantId = legacy/global behavior.
  const row = (tenantId
    ? db.prepare('SELECT * FROM publications WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM publications WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid())) as Publication | undefined;
  return row ?? undefined;
}

/**
 * @summary Create a new Publication record.

 * @param fields - Partial fields to update.
 * @param skipLimitCheck - Whether to skip a limit check.
 * @returns The created Publication record.
 * @throws {Error} When the operation fails or input is invalid.
 */
/**
 * normalizeScheduledAt - CW-172: normaliza un timestamp de agenda al formato
 * naive UTC que compara SQLite (`YYYY-MM-DD HH:MM:SS`, criterio de
 * `datetime('now')`). Los valores ISO (`T`/`Z`) desplazan la comparación
 * lexicográfica y hacen que el tick tome la fila horas tarde; lo que no
 * parsea como fecha se devuelve sin tocar (compatibilidad con valores legacy).
 *
 * Exportado para que las lecturas que comparan `scheduled_at` (dashboard)
 * usen el mismo criterio que las escrituras.
 */
export function normalizeScheduledAt(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(trimmed)) return trimmed;
  const d = new Date(trimmed.includes('T') && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed) ? trimmed : trimmed);
  if (isNaN(d.getTime())) return trimmed;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function createPublication(
  fields: {
    draftId: number;
    channel: string;
    accountId?: number | null;
    videoProjectId?: number | null;
    scheduledAt?: string | null;
    status?: Publication['status'];
    externalId?: string | null;
    publishedAt?: string | null;
    url?: string | null;
    errorMessage?: string | null;
    imagePath?: string | null;
    videoPath?: string | null;
  },
  skipLimitCheck?: boolean
): Publication {
  if (shouldEnforceLimit(skipLimitCheck)) {
    const check = enforceLimitSync('posts_per_month', countPostsThisMonth());
    if (!check.allowed) throw new Error(check.message || 'Límite de publicaciones mensuales alcanzado.');
  }
  const result = db.prepare(`
    INSERT INTO publications (draft_id, channel, account_id, video_project_id, scheduled_at, status, external_id, published_at, url, error_message, image_path, video_path)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.draftId,
    fields.channel,
    fields.accountId ?? null,
    fields.videoProjectId ?? null,
    normalizeScheduledAt(fields.scheduledAt),
    fields.status || 'pending',
    fields.externalId ?? null,
    fields.publishedAt ?? null,
    fields.url ?? null,
    fields.errorMessage ?? null,
    fields.imagePath ?? null,
    fields.videoPath ?? null
  );
  return getPublicationById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Update the per-variant image of a publication (launch wizard CW-172).

 * @param id - Entity identifier.
 * @param imagePath - New image path, or null to clear it.
 * @returns Nothing.
 */
export function updatePublicationImagePath(id: number, imagePath: string | null): void {
  db.prepare('UPDATE publications SET image_path = ? WHERE id = ?').run(imagePath, id);
}

/**
 * @summary Retrieve a AdvocacyLeaderboard record by identifier.

 * @param limit = 20 - Maximum number of records.
 * @returns Nothing.
 */
export function getAdvocacyLeaderboard(limit = 20): { user_id: number; username: string; shares: number; engagement: number }[] {
  return db.prepare(`
    SELECT s.user_id, u.username, COUNT(s.id) as shares, COALESCE(SUM(s.engagement_estimate), 0) as engagement
    FROM advocacy_shares s
    JOIN users u ON u.id = s.user_id
    WHERE s.status = 'shared'
    GROUP BY s.user_id
    ORDER BY shares DESC, engagement DESC
    LIMIT ?
  `).all(limit) as { user_id: number; username: string; shares: number; engagement: number }[];
}

// --------------------------------------------------------------------------
// Influencer CRM
// --------------------------------------------------------------------------

/**
 * @summary Shape of a InfluencerStatus record or payload.
 */
export type InfluencerStatus = 'prospect' | 'contacted' | 'negotiating' | 'active' | 'inactive';
/**
 * @summary Shape of a InfluencerCollaborationStatus record or payload.
 */
export type InfluencerCollaborationStatus = 'planned' | 'in_progress' | 'completed' | 'cancelled' | 'paused';

/**
 * @summary Shape of a Influencer record or payload.
 */
export interface Influencer {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  niche: string | null;
  location: string | null;
  followers_estimate: number;
  engagement_estimate: number;
  notes: string | null;
  tags: string;
  status: InfluencerStatus;
  social_handles: string;
  rate_currency: string | null;
  rate_amount: number | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a InfluencerCollaboration record or payload.
 */
export interface InfluencerCollaboration {
  id: number;
  influencer_id: number;
  campaign_name: string | null;
  draft_id: number | null;
  status: InfluencerCollaborationStatus;
  deliverables: string | null;
  due_date: string | null;
  cost: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Create a new InfluencerDb record.

 * @param fields - Partial fields to update.
 * @returns The created InfluencerDb record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createInfluencerDb(fields: {
  name: string;
  email?: string | null;
  phone?: string | null;
  niche?: string | null;
  location?: string | null;
  followersEstimate?: number;
  engagementEstimate?: number;
  notes?: string | null;
  tags?: string[];
  status?: InfluencerStatus;
  socialHandles?: Record<string, string>;
  rateCurrency?: string | null;
  rateAmount?: number | null;
  createdBy?: number | null;
}): Influencer {
  const result = db.prepare(`
    INSERT INTO influencers
      (name, email, phone, niche, location, followers_estimate, engagement_estimate, notes, tags, status, social_handles, rate_currency, rate_amount, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.name,
    fields.email ?? null,
    fields.phone ?? null,
    fields.niche ?? null,
    fields.location ?? null,
    fields.followersEstimate ?? 0,
    fields.engagementEstimate ?? 0,
    fields.notes ?? null,
    JSON.stringify(fields.tags ?? []),
    fields.status || 'prospect',
    JSON.stringify(fields.socialHandles ?? {}),
    fields.rateCurrency ?? null,
    fields.rateAmount ?? null,
    fields.createdBy ?? null
  );
  return getInfluencerById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a InfluencerById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested InfluencerById record, or undefined if not found.
 */
export function getInfluencerById(id: number, tenantId?: string): Influencer | undefined {
  // CW-163: optional tenant scope (IDOR hardening). No tenantId = legacy/global behavior.
  const row = (tenantId
    ? db.prepare('SELECT * FROM influencers WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM influencers WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid())) as Influencer | undefined;
  return row ?? undefined;
}

/**
 * @summary List InfluencersDb records.

 * @param filters - Parameter.
 * @returns Influencer[].
 */
export function listInfluencersDb(filters?: {
  status?: InfluencerStatus;
  niche?: string;
  tag?: string;
  search?: string;
  createdBy?: number;
  limit?: number;
  offset?: number;
}): Influencer[] {
  const conditions: string[] = [];
  const params: any[] = [];
  if (filters?.status) {
    conditions.push('status = ?');
    params.push(filters.status);
  }
  if (filters?.niche) {
    conditions.push('niche = ?');
    params.push(filters.niche);
  }
  if (filters?.tag) {
    conditions.push('tags LIKE ?');
    params.push(`%"${filters.tag}"%`);
  }
  if (filters?.search) {
    conditions.push('(name LIKE ? OR email LIKE ? OR niche LIKE ? OR location LIKE ? OR notes LIKE ?)');
    const like = `%${filters.search}%`;
    params.push(like, like, like, like, like);
  }
  if (filters?.createdBy !== undefined) {
    conditions.push('created_by = ?');
    params.push(filters.createdBy);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = filters?.limit ? 'LIMIT ?' : '';
  const offset = filters?.offset ? 'OFFSET ?' : '';
  if (filters?.limit) params.push(filters.limit);
  if (filters?.offset) params.push(filters.offset);
  return db.prepare(`SELECT * FROM influencers ${where} ORDER BY updated_at DESC ${limit} ${offset}`).all(...params) as Influencer[];
}

/**
 * @summary Count InfluencersDb records.

 * @param filters - Parameter.
 * @returns number.
 */
export function countInfluencersDb(filters?: {
  status?: InfluencerStatus;
  niche?: string;
  tag?: string;
  search?: string;
  createdBy?: number;
}): number {
  const conditions: string[] = [];
  const params: any[] = [];
  if (filters?.status) {
    conditions.push('status = ?');
    params.push(filters.status);
  }
  if (filters?.niche) {
    conditions.push('niche = ?');
    params.push(filters.niche);
  }
  if (filters?.tag) {
    conditions.push('tags LIKE ?');
    params.push(`%"${filters.tag}"%`);
  }
  if (filters?.search) {
    conditions.push('(name LIKE ? OR email LIKE ? OR niche LIKE ? OR location LIKE ? OR notes LIKE ?)');
    const like = `%${filters.search}%`;
    params.push(like, like, like, like, like);
  }
  if (filters?.createdBy !== undefined) {
    conditions.push('created_by = ?');
    params.push(filters.createdBy);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const row = db.prepare(`SELECT COUNT(*) as c FROM influencers ${where}`).get(...params) as { c: number } | undefined;
  return row?.c ?? 0;
}

/**
 * @summary Update an existing InfluencerDb record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateInfluencerDb(
  id: number,
  fields: {
    name?: string;
    email?: string | null;
    phone?: string | null;
    niche?: string | null;
    location?: string | null;
    followersEstimate?: number;
    engagementEstimate?: number;
    notes?: string | null;
    tags?: string[];
    status?: InfluencerStatus;
    socialHandles?: Record<string, string>;
    rateCurrency?: string | null;
    rateAmount?: number | null;
  }
) {
  db.prepare(`
    UPDATE influencers SET
      name = COALESCE(?, name),
      email = COALESCE(?, email),
      phone = COALESCE(?, phone),
      niche = COALESCE(?, niche),
      location = COALESCE(?, location),
      followers_estimate = COALESCE(?, followers_estimate),
      engagement_estimate = COALESCE(?, engagement_estimate),
      notes = COALESCE(?, notes),
      tags = COALESCE(?, tags),
      status = COALESCE(?, status),
      social_handles = COALESCE(?, social_handles),
      rate_currency = COALESCE(?, rate_currency),
      rate_amount = COALESCE(?, rate_amount),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.name ?? null,
    fields.email !== undefined ? fields.email : null,
    fields.phone !== undefined ? fields.phone : null,
    fields.niche !== undefined ? fields.niche : null,
    fields.location !== undefined ? fields.location : null,
    fields.followersEstimate ?? null,
    fields.engagementEstimate ?? null,
    fields.notes !== undefined ? fields.notes : null,
    fields.tags !== undefined ? JSON.stringify(fields.tags) : null,
    fields.status ?? null,
    fields.socialHandles !== undefined ? JSON.stringify(fields.socialHandles) : null,
    fields.rateCurrency !== undefined ? fields.rateCurrency : null,
    fields.rateAmount !== undefined ? fields.rateAmount : null,
    id
  );
}

/**
 * @summary Delete a InfluencerDb record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteInfluencerDb(id: number) {
  db.prepare('DELETE FROM influencers WHERE id = ?').run(id);
}

/**
 * @summary Create a new InfluencerCollaborationDb record.

 * @param fields - Partial fields to update.
 * @returns The created InfluencerCollaborationDb record.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function createInfluencerCollaborationDb(fields: {
  influencerId: number;
  campaignName?: string | null;
  draftId?: number | null;
  status?: InfluencerCollaborationStatus;
  deliverables?: string | null;
  dueDate?: string | null;
  cost?: number | null;
  notes?: string | null;
}): InfluencerCollaboration {
  const result = db.prepare(`
    INSERT INTO influencer_collaborations
      (influencer_id, campaign_name, draft_id, status, deliverables, due_date, cost, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.influencerId,
    fields.campaignName ?? null,
    fields.draftId ?? null,
    fields.status || 'planned',
    fields.deliverables ?? null,
    fields.dueDate ?? null,
    fields.cost ?? null,
    fields.notes ?? null
  );
  return getInfluencerCollaborationById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a InfluencerCollaborationById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested InfluencerCollaborationById record, or undefined if not found.
 */
export function getInfluencerCollaborationById(id: number): InfluencerCollaboration | undefined {
  return db.prepare('SELECT * FROM influencer_collaborations WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as InfluencerCollaboration | undefined;
}

/**
 * @summary List InfluencerCollaborationsDb records.

 * @param filters - Parameter.
 * @returns InfluencerCollaboration[].
 */
export function listInfluencerCollaborationsDb(filters?: {
  influencerId?: number;
  status?: InfluencerCollaborationStatus;
  draftId?: number;
  limit?: number;
}): InfluencerCollaboration[] {
  const conditions: string[] = [];
  const params: any[] = [];
  if (filters?.influencerId !== undefined) {
    conditions.push('influencer_id = ?');
    params.push(filters.influencerId);
  }
  if (filters?.status) {
    conditions.push('status = ?');
    params.push(filters.status);
  }
  if (filters?.draftId !== undefined) {
    conditions.push('draft_id = ?');
    params.push(filters.draftId);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = filters?.limit ? 'LIMIT ?' : '';
  if (filters?.limit) params.push(filters.limit);
  return db.prepare(`SELECT * FROM influencer_collaborations ${where} ORDER BY due_date ASC, created_at DESC ${limit}`).all(...params) as InfluencerCollaboration[];
}

/**
 * @summary Update an existing InfluencerCollaborationDb record.

 * @param id - Entity identifier.
 * @param fields - Partial fields to update.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateInfluencerCollaborationDb(
  id: number,
  fields: {
    campaignName?: string | null;
    draftId?: number | null;
    status?: InfluencerCollaborationStatus;
    deliverables?: string | null;
    dueDate?: string | null;
    cost?: number | null;
    notes?: string | null;
  }
) {
  db.prepare(`
    UPDATE influencer_collaborations SET
      campaign_name = COALESCE(?, campaign_name),
      draft_id = COALESCE(?, draft_id),
      status = COALESCE(?, status),
      deliverables = COALESCE(?, deliverables),
      due_date = COALESCE(?, due_date),
      cost = COALESCE(?, cost),
      notes = COALESCE(?, notes),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.campaignName !== undefined ? fields.campaignName : null,
    fields.draftId !== undefined ? fields.draftId : null,
    fields.status ?? null,
    fields.deliverables !== undefined ? fields.deliverables : null,
    fields.dueDate !== undefined ? fields.dueDate : null,
    fields.cost !== undefined ? fields.cost : null,
    fields.notes !== undefined ? fields.notes : null,
    id
  );
}

/**
 * @summary Delete a InfluencerCollaborationDb record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteInfluencerCollaborationDb(id: number) {
  db.prepare('DELETE FROM influencer_collaborations WHERE id = ?').run(id);
}

/**
 * @summary Retrieve a InfluencerDistinctNichesDb record by identifier.

 * @returns Array of InfluencerDistinctNichesDb records.
 */
export function getInfluencerDistinctNichesDb(): string[] {
  const rows = db.prepare("SELECT DISTINCT niche FROM influencers WHERE niche IS NOT NULL AND niche != '' ORDER BY niche").all() as { niche: string }[];
  return rows.map(r => r.niche);
}

/**
 * @summary Retrieve a InfluencerDistinctTagsDb record by identifier.

 * @returns Array of InfluencerDistinctTagsDb records.
 */
export function getInfluencerDistinctTagsDb(): string[] {
  const rows = db.prepare("SELECT tags FROM influencers WHERE tags IS NOT NULL AND tags != '[]'").all() as { tags: string }[];
  const tagSet = new Set<string>();
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.tags);
      if (Array.isArray(parsed)) {
        for (const tag of parsed) {
          if (typeof tag === 'string' && tag.trim()) tagSet.add(tag.trim());
        }
      }
    } catch {}
  }
  return Array.from(tagSet).sort();
}


// === Ad Comments Sync (Meta / LinkedIn Ads) ===

/**
 * @summary Shape of a AdAccountStatus record or payload.
 */
export type AdAccountStatus = 'active' | 'inactive' | 'error';

/**
 * @summary Shape of a AdAccount record or payload.
 */
export interface AdAccount {
  id: number;
  channel: string;
  network_account_id: string | null;
  ad_account_id: string;
  access_token: string | null;
  status: AdAccountStatus;
  metadata: string;
  last_error: string | null;
  created_by: number | null;
  tenant_id?: string;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a AdCommentStatus record or payload.
 */
export type AdCommentStatus = 'active' | 'replied' | 'hidden' | 'archived';

/**
 * @summary Shape of a AdComment record or payload.
 */
export interface AdComment {
  id: number;
  ad_account_id: number;
  external_comment_id: string;
  ad_id: string | null;
  post_id: string | null;
  author_name: string | null;
  author_id: string | null;
  message: string | null;
  parent_id: string | null;
  status: AdCommentStatus;
  replied_text: string | null;
  replied_at: string | null;
  raw_json: string;
  fetched_at: string;
  created_at: string;
  updated_at: string;
  // Campos agregados por JOIN con ad_accounts en getAdComments
  account_channel?: string;
  account_ad_account_id?: string;
}

function decryptAdAccount<T extends AdAccount | undefined>(row: T): T {
  if (!row) return row;
  return { ...row, access_token: decryptSecret(row.access_token) } as T;
}

/**
 * Creates a new advertising account.
 *
 * @param fields - Ad account fields.
 * @returns The created AdAccount record.
 */
export function createAdAccount(fields: {
  channel: string;
  networkAccountId?: string | null;
  adAccountId: string;
  accessToken?: string | null;
  status?: AdAccountStatus;
  metadata?: Record<string, unknown>;
  createdBy?: number | null;
  tenantId?: string;
}): AdAccount {
  const result = db.prepare(`
    INSERT INTO ad_accounts (channel, network_account_id, ad_account_id, access_token, status, metadata, created_by, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.channel,
    fields.networkAccountId ?? null,
    fields.adAccountId,
    encryptSecret(fields.accessToken),
    fields.status ?? 'active',
    JSON.stringify(fields.metadata ?? {}),
    fields.createdBy ?? null,
    fields.tenantId ?? 'default'
  );
  return getAdAccountById(Number(result.lastInsertRowid))!;
}

/**
 * Retrieves an ad account by its local ID.
 *
 * @param id - The ad account ID.
 * @returns The AdAccount record, or undefined if not found.
 */
export function getAdAccountById(id: number, tenantId?: string): AdAccount | undefined {
  const row = tenantId
    ? db.prepare('SELECT * FROM ad_accounts WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM ad_accounts WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid());
  return decryptAdAccount(row as AdAccount | undefined);
}

/**
 * Lists ad accounts with optional filters.
 *
 * @param filters - Optional filters for channel and status.
 * @returns Array of matching AdAccount records.
 */
export function getAdAccounts(filters?: { channel?: string; status?: string; tenantId?: string }): AdAccount[] {
  let sql = 'SELECT * FROM ad_accounts WHERE 1=1';
  const params: any[] = [];
  if (filters?.channel) {
    sql += ' AND channel = ?';
    params.push(filters.channel);
  }
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.tenantId) {
    sql += ' AND tenant_id = ?';
    params.push(filters.tenantId);
  }
  sql += ' ORDER BY created_at DESC';
  return (db.prepare(sql).all(...params) as AdAccount[]).map(decryptAdAccount);
}

/**
 * @summary List all AdAccounts records.

 * @returns Array of AllAdAccounts records.
 */
export function getAllAdAccounts(): AdAccount[] {
  return getAdAccounts();
}

/**
 * Updates an existing ad account.
 *
 * @param id - The ad account ID.
 * @param fields - Fields to update.
 * @returns void
 */
export function updateAdAccount(
  id: number,
  fields: {
    channel?: string;
    networkAccountId?: string | null;
    adAccountId?: string;
    accessToken?: string | null;
    status?: AdAccountStatus;
    metadata?: Record<string, unknown>;
    lastError?: string | null;
  }
) {
  const existing = getAdAccountById(id);
  if (!existing) return;
  db.prepare(`
    UPDATE ad_accounts SET
      channel = COALESCE(?, channel),
      network_account_id = COALESCE(?, network_account_id),
      ad_account_id = COALESCE(?, ad_account_id),
      access_token = COALESCE(?, access_token),
      status = COALESCE(?, status),
      metadata = COALESCE(?, metadata),
      last_error = COALESCE(?, last_error),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    fields.channel ?? null,
    fields.networkAccountId !== undefined ? fields.networkAccountId : null,
    fields.adAccountId ?? null,
    fields.accessToken !== undefined ? encryptSecret(fields.accessToken) : null,
    fields.status ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.lastError !== undefined ? fields.lastError : null,
    id
  );
}

/**
 * @summary setAdAccountError handler.

 * @param id - Entity identifier.
 * @param error - Parameter.
 * @returns Nothing.
 */
export function setAdAccountError(id: number, error: string | null) {
  db.prepare(`
    UPDATE ad_accounts SET status = ?, last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(error ? 'error' : 'active', error, id);
}

/**
 * @summary Delete a AdAccount record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAdAccount(id: number) {
  db.prepare('DELETE FROM ad_accounts WHERE id = ?').run(id);
}

/**
 * Creates a new ad comment or updates it if it already exists.
 *
 * @param fields - Ad comment fields.
 * @returns The created or updated AdComment record.
 */
export function createAdComment(fields: {
  adAccountId: number;
  externalCommentId: string;
  adId?: string | null;
  postId?: string | null;
  authorName?: string | null;
  authorId?: string | null;
  message?: string | null;
  parentId?: string | null;
  status?: AdCommentStatus;
  rawJson?: Record<string, unknown>;
  fetchedAt?: string;
}): AdComment {
  const existing = db.prepare('SELECT id FROM ad_comments WHERE ad_account_id = ? AND external_comment_id = ?')
    .get(fields.adAccountId, fields.externalCommentId) as { id: number } | undefined;
  if (existing) {
    db.prepare(`
      UPDATE ad_comments SET
        ad_id = COALESCE(?, ad_id),
        post_id = COALESCE(?, post_id),
        author_name = COALESCE(?, author_name),
        author_id = COALESCE(?, author_id),
        message = COALESCE(?, message),
        parent_id = COALESCE(?, parent_id),
        status = COALESCE(?, status),
        raw_json = COALESCE(?, raw_json),
        fetched_at = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      fields.adId ?? null,
      fields.postId ?? null,
      fields.authorName ?? null,
      fields.authorId ?? null,
      fields.message ?? null,
      fields.parentId ?? null,
      fields.status ?? null,
      JSON.stringify(fields.rawJson ?? {}),
      fields.fetchedAt ?? new Date().toISOString(),
      existing.id
    );
    return getAdCommentById(existing.id)!;
  }

  const result = db.prepare(`
    INSERT INTO ad_comments (ad_account_id, external_comment_id, ad_id, post_id, author_name, author_id, message, parent_id, status, raw_json, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.adAccountId,
    fields.externalCommentId,
    fields.adId ?? null,
    fields.postId ?? null,
    fields.authorName ?? null,
    fields.authorId ?? null,
    fields.message ?? null,
    fields.parentId ?? null,
    fields.status ?? 'active',
    JSON.stringify(fields.rawJson ?? {}),
    fields.fetchedAt ?? new Date().toISOString()
  );
  return getAdCommentById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AdCommentById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AdCommentById record, or undefined if not found.
 */
export function getAdCommentById(id: number): AdComment | undefined {
  return db.prepare('SELECT * FROM ad_comments WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as AdComment | undefined;
}

/**
 * Lists ad comments with optional filters.
 *
 * @param filters - Optional filters for account, status, channel, search, and limit.
 * @returns Array of matching AdComment records.
 */
export function getAdComments(filters?: {
  adAccountId?: number;
  status?: AdCommentStatus;
  channel?: string;
  search?: string;
  limit?: number;
}): AdComment[] {
  let sql = `
    SELECT c.*, a.channel as account_channel, a.ad_account_id as account_ad_account_id
    FROM ad_comments c
    JOIN ad_accounts a ON a.id = c.ad_account_id
    WHERE 1=1
  `;
  const params: any[] = [];
  if (filters?.adAccountId !== undefined) {
    sql += ' AND c.ad_account_id = ?';
    params.push(filters.adAccountId);
  }
  if (filters?.status) {
    sql += ' AND c.status = ?';
    params.push(filters.status);
  }
  if (filters?.channel) {
    sql += ' AND a.channel = ?';
    params.push(filters.channel);
  }
  if (filters?.search) {
    sql += ' AND (c.message LIKE ? OR c.author_name LIKE ? OR c.ad_id LIKE ? OR c.post_id LIKE ?)';
    const like = `%${filters.search}%`;
    params.push(like, like, like, like);
  }
  sql += ' ORDER BY c.fetched_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as AdComment[];
}

/**
 * @summary Count AdCommentsByStatus records.

 * @param adAccountId - Entity identifier.
 * @returns Record<AdCommentStatus | 'all', number>.
 */
export function countAdCommentsByStatus(adAccountId?: number): Record<AdCommentStatus | 'all', number> {
  let sql = 'SELECT status, COUNT(*) as c FROM ad_comments';
  const params: any[] = [];
  if (adAccountId !== undefined) {
    sql += ' WHERE ad_account_id = ?';
    params.push(adAccountId);
  }
  sql += ' GROUP BY status';
  const rows = db.prepare(sql).all(...params) as { status: AdCommentStatus; c: number }[];
  const counts: Record<AdCommentStatus | 'all', number> = { active: 0, replied: 0, hidden: 0, archived: 0, all: 0 };
  for (const row of rows) {
    counts[row.status] = row.c;
    counts.all += row.c;
  }
  return counts;
}

/**
 * Updates an ad comment's status or reply fields.
 *
 * @param id - The ad comment ID.
 * @param fields - Fields to update.
 * @returns void
 */
export function updateAdComment(
  id: number,
  fields: Partial<Pick<AdComment, 'status' | 'replied_text' | 'replied_at'>>
) {
  db.prepare(`
    UPDATE ad_comments SET
      status = COALESCE(?, status),
      replied_text = COALESCE(?, replied_text),
      replied_at = COALESCE(?, replied_at),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(fields.status ?? null, fields.replied_text ?? null, fields.replied_at ?? null, id);
}

/**
 * @summary markAdCommentReplied handler.

 * @param id - Entity identifier.
 * @param repliedText - Parameter.
 * @returns Nothing.
 */
export function markAdCommentReplied(id: number, repliedText: string) {
  updateAdComment(id, { status: 'replied', replied_text: repliedText, replied_at: new Date().toISOString() });
}

/**
 * @summary markAdCommentStatus handler.

 * @param id - Entity identifier.
 * @param status - Parameter.
 * @returns Nothing.
 */
export function markAdCommentStatus(id: number, status: AdCommentStatus) {
  updateAdComment(id, { status });
}

/**
 * Syncs an ad comment into the social inbox as a comment item.
 *
 * @param comment - The AdComment to sync.
 * @returns void
 */
export function syncAdCommentToSocialInbox(comment: AdComment) {
  const account = getAdAccountById(comment.ad_account_id);
  const channel = account?.channel ?? 'meta_ads';
  const inboxChannel = channel === 'linkedin_ads' ? 'linkedin_ads' : 'meta_ads';
  createSocialInboxItem({
    channel: inboxChannel,
    account_id: comment.ad_account_id,
    external_item_id: comment.external_comment_id,
    item_type: 'comment',
    author_name: comment.author_name,
    author_handle: comment.author_id,
    content: comment.message,
    url: null,
    status: comment.status === 'replied' ? 'replied' : comment.status === 'archived' ? 'archived' : 'unread',
    replied_with_publication_id: null,
    raw_json: JSON.stringify({ ad_comment_id: comment.id, ad_id: comment.ad_id, post_id: comment.post_id }),
    sentiment: null,
    sentiment_score: null,
    priority: null,
    suggested_reply: null,
  });
}
/**
 * @summary Shape of a AdCampaignStatus record or payload.
 */
export type AdCampaignStatus = 'draft' | 'active' | 'paused' | 'archived' | 'error' | 'inactive';
/**
 * @summary Shape of a AdSetStatus record or payload.
 */
export type AdSetStatus = 'draft' | 'active' | 'paused' | 'archived' | 'error' | 'inactive';
/**
 * @summary Shape of a AdCreativeStatus record or payload.
 */
export type AdCreativeStatus = 'draft' | 'active' | 'paused' | 'archived' | 'error' | 'inactive';
/**
 * @summary Shape of a AdStatus record or payload.
 */
export type AdStatus = 'draft' | 'active' | 'paused' | 'archived' | 'error' | 'inactive';

/**
 * @summary Shape of a AdCampaign record or payload.
 */
export interface AdCampaign {
  id: number;
  ad_account_id: number;
  external_campaign_id: string | null;
  name: string;
  objective: string | null;
  status: AdCampaignStatus;
  budget_amount: number | null;
  budget_type: string | null;
  start_date: string | null;
  end_date: string | null;
  bid_strategy: string | null;
  network: string | null;
  metadata: string;
  sync_error: string | null;
  created_by: number | null;
  created_at: string;
  tenant_id?: string;
  updated_at: string;
}

/**
 * @summary Shape of a AdSet record or payload.
 */
export interface AdSet {
  id: number;
  campaign_id: number;
  external_adset_id: string | null;
  name: string;
  status: AdSetStatus;
  targeting_json: string;
  audience_id: number | null;
  budget_amount: number | null;
  bid_amount: number | null;
  optimization_goal: string | null;
  placement_json: string;
  sync_error: string | null;
  created_by: number | null;
  created_at: string;
  tenant_id?: string;
  updated_at: string;
}

/**
 * @summary Shape of a AudienceSegment record or payload.
 */
export interface AudienceSegment {
  id: number;
  ad_account_id: number;
  name: string;
  network: string | null;
  audience_type: string | null;
  source_json: string;
  external_audience_id: string | null;
  size_estimate: number | null;
  status: 'active' | 'paused' | 'archived';
  created_by: number | null;
  created_at: string;
  tenant_id?: string;
  updated_at: string;
}

/**
 * @summary Shape of a AdCreative record or payload.
 */
export interface AdCreative {
  id: number;
  ad_account_id: number;
  name: string;
  network: string | null;
  creative_type: string | null;
  asset_ids_json: string;
  title: string | null;
  body: string | null;
  call_to_action: string | null;
  url: string | null;
  metadata: string;
  external_creative_id: string | null;
  status: AdCreativeStatus;
  created_by: number | null;
  created_at: string;
  tenant_id?: string;
  updated_at: string;
}

/**
 * @summary Shape of a Ad record or payload.
 */
export interface Ad {
  id: number;
  ad_set_id: number;
  creative_id: number | null;
  external_ad_id: string | null;
  name: string;
  status: AdStatus;
  tracking_url: string | null;
  metadata: string;
  ab_test_id: string | null;
  ab_variant: number;
  created_by: number | null;
  created_at: string;
  tenant_id?: string;
  updated_at: string;
}

/**
 * @summary Shape of a AdMetric record or payload.
 */
export interface AdMetric {
  id: number;
  ad_id: number;
  campaign_id: number;
  adset_id: number;
  metric_date: string;
  network: string | null;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  ctr: number | null;
  cpc: number | null;
  cpm: number | null;
  reach: number | null;
  frequency: number | null;
  video_views: number | null;
  engagement: number | null;
  raw_json: string;
  fetched_at: string;
  tenant_id?: string;
}

/**
 * Creates a new ad campaign.
 *
 * @param fields - Ad campaign fields.
 * @returns The created AdCampaign record.
 */
export function createAdCampaign(fields: {
  adAccountId: number;
  externalCampaignId?: string | null;
  name: string;
  objective?: string | null;
  status?: AdCampaignStatus;
  budgetAmount?: number | null;
  budgetType?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  bidStrategy?: string | null;
  network?: string | null;
  metadata?: Record<string, unknown> | string;
  createdBy?: number | null;
  tenantId?: string;
}): AdCampaign {
  const result = db.prepare(
    `
    INSERT INTO ad_campaigns (ad_account_id, external_campaign_id, name, objective, status, budget_amount, budget_type, start_date, end_date, bid_strategy, network, metadata, created_by, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `
  ).run(
    fields.adAccountId,
    fields.externalCampaignId ?? null,
    fields.name,
    fields.objective ?? null,
    fields.status ?? 'draft',
    fields.budgetAmount ?? null,
    fields.budgetType ?? null,
    fields.startDate ?? null,
    fields.endDate ?? null,
    fields.bidStrategy ?? null,
    fields.network ?? null,
    JSON.stringify(fields.metadata ?? {}),
    fields.createdBy ?? null,
    fields.tenantId ?? 'default'
  );
  return getAdCampaignById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AdCampaignById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AdCampaignById record, or undefined if not found.
 */
export function getAdCampaignById(id: number, tenantId?: string): AdCampaign | undefined {
  const row = tenantId
    ? db.prepare('SELECT * FROM ad_campaigns WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM ad_campaigns WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid());
  return row as AdCampaign | undefined;
}

/**
 * Lists ad campaigns with optional filters.
 *
 * @param filters - Optional filters for account, status, network, search, and limit.
 * @returns Array of matching AdCampaign records.
 */
export function listAdCampaigns(filters?: {
  adAccountId?: number;
  status?: AdCampaignStatus;
  network?: string;
  search?: string;
  limit?: number;
  tenantId?: string;
}): AdCampaign[] {
  let sql = 'SELECT * FROM ad_campaigns WHERE 1=1';
  const params: any[] = [];
  if (filters?.tenantId) {
    sql += ' AND tenant_id = ?';
    params.push(filters.tenantId);
  }
  if (filters?.adAccountId !== undefined) {
    sql += ' AND ad_account_id = ?';
    params.push(filters.adAccountId);
  }
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.network) {
    sql += ' AND network = ?';
    params.push(filters.network);
  }
  if (filters?.search) {
    sql += ' AND (name LIKE ? OR objective LIKE ? OR external_campaign_id LIKE ?)';
    const like = `%${filters.search}%`;
    params.push(like, like, like);
  }
  sql += ' ORDER BY created_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as AdCampaign[];
}

/**
 * Updates an existing ad campaign.
 *
 * @param id - The ad campaign ID.
 * @param fields - Fields to update.
 * @returns void
 */
export function updateAdCampaign(
  id: number,
  fields: {
    name?: string;
    objective?: string | null;
    status?: AdCampaignStatus;
    budget_amount?: number | null;
    budget_type?: string | null;
    start_date?: string | null;
    end_date?: string | null;
    bid_strategy?: string | null;
    network?: string | null;
    metadata?: Record<string, unknown> | string;
    sync_error?: string | null;
    external_campaign_id?: string | null;
  }
): void {
  db.prepare(
    `
    UPDATE ad_campaigns SET
      name = COALESCE(?, name),
      objective = COALESCE(?, objective),
      status = COALESCE(?, status),
      budget_amount = COALESCE(?, budget_amount),
      budget_type = COALESCE(?, budget_type),
      start_date = COALESCE(?, start_date),
      end_date = COALESCE(?, end_date),
      bid_strategy = COALESCE(?, bid_strategy),
      network = COALESCE(?, network),
      metadata = COALESCE(?, metadata),
      sync_error = COALESCE(?, sync_error),
      external_campaign_id = COALESCE(?, external_campaign_id),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `
  ).run(
    fields.name ?? null,
    fields.objective ?? null,
    fields.status ?? null,
    fields.budget_amount ?? null,
    fields.budget_type ?? null,
    fields.start_date ?? null,
    fields.end_date ?? null,
    fields.bid_strategy ?? null,
    fields.network ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.sync_error !== undefined ? fields.sync_error : null,
    fields.external_campaign_id ?? null,
    id
  );
}

/**
 * @summary Delete a AdCampaign record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAdCampaign(id: number): void {
  db.prepare('DELETE FROM ad_campaigns WHERE id = ?').run(id);
}

/**
 * Updates only the status of an ad campaign.
 *
 * @param id - The ad campaign ID.
 * @param status - The new status.
 * @returns void
 */
export function updateAdCampaignStatus(id: number, status: AdCampaignStatus): void {
  updateAdCampaign(id, { status });
}

/**
 * @summary Update an existing AdCampaignSyncError record.

 * @param id - Entity identifier.
 * @param error - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAdCampaignSyncError(id: number, error: string | null): void {
  db.prepare(
    "UPDATE ad_campaigns SET sync_error = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(error, error ? 'error' : 'active', id);
}

/**
 * Creates a new ad set.
 *
 * @param fields - Ad set fields.
 * @returns The created AdSet record.
 */
export function createAdSet(fields: {
  campaignId: number;
  externalAdsetId?: string | null;
  name: string;
  status?: AdSetStatus;
  targetingJson?: Record<string, unknown> | string;
  audienceId?: number | null;
  budgetAmount?: number | null;
  bidAmount?: number | null;
  optimizationGoal?: string | null;
  placementJson?: Record<string, unknown> | string;
  createdBy?: number | null;
  tenantId?: string;
}): AdSet {
  const result = db.prepare(
    `
    INSERT INTO ad_sets (campaign_id, external_adset_id, name, status, targeting_json, audience_id, budget_amount, bid_amount, optimization_goal, placement_json, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `
  ).run(
    fields.campaignId,
    fields.externalAdsetId ?? null,
    fields.name,
    fields.status ?? 'draft',
    JSON.stringify(fields.targetingJson ?? {}),
    fields.audienceId ?? null,
    fields.budgetAmount ?? null,
    fields.bidAmount ?? null,
    fields.optimizationGoal ?? null,
    JSON.stringify(fields.placementJson ?? {}),
    fields.tenantId ?? 'default'
  );
  return getAdSetById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AdSetById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AdSetById record, or undefined if not found.
 */
export function getAdSetById(id: number, tenantId?: string): AdSet | undefined {
  const row = tenantId
    ? db.prepare('SELECT * FROM ad_sets WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM ad_sets WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid());
  return row as AdSet | undefined;
}

/**
 * Lists ad sets with optional filters.
 *
 * @param filters - Optional filters for campaign, status, audience, search, and limit.
 * @returns Array of matching AdSet records.
 */
export function listAdSets(filters?: {
  campaignId?: number;
  status?: AdSetStatus;
  audienceId?: number;
  search?: string;
  limit?: number;
  tenantId?: string;
}): AdSet[] {
  let sql = 'SELECT * FROM ad_sets WHERE 1=1';
  const params: any[] = [];
  if (filters?.tenantId) {
    sql += ' AND tenant_id = ?';
    params.push(filters.tenantId);
  }
  if (filters?.campaignId !== undefined) {
    sql += ' AND campaign_id = ?';
    params.push(filters.campaignId);
  }
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.audienceId !== undefined) {
    sql += ' AND audience_id = ?';
    params.push(filters.audienceId);
  }
  if (filters?.search) {
    sql += ' AND (name LIKE ? OR external_adset_id LIKE ?)';
    const like = `%${filters.search}%`;
    params.push(like, like);
  }
  sql += ' ORDER BY created_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as AdSet[];
}

/**
 * Updates an existing ad set.
 *
 * @param id - The ad set ID.
 * @param fields - Fields to update.
 * @returns void
 */
export function updateAdSet(
  id: number,
  fields: {
    name?: string;
    status?: AdSetStatus;
    targeting_json?: Record<string, unknown> | string;
    audience_id?: number | null;
    budget_amount?: number | null;
    bid_amount?: number | null;
    optimization_goal?: string | null;
    placement_json?: Record<string, unknown> | string;
    sync_error?: string | null;
    external_adset_id?: string | null;
  }
): void {
  db.prepare(
    `
    UPDATE ad_sets SET
      name = COALESCE(?, name),
      status = COALESCE(?, status),
      targeting_json = COALESCE(?, targeting_json),
      audience_id = COALESCE(?, audience_id),
      budget_amount = COALESCE(?, budget_amount),
      bid_amount = COALESCE(?, bid_amount),
      optimization_goal = COALESCE(?, optimization_goal),
      placement_json = COALESCE(?, placement_json),
      sync_error = COALESCE(?, sync_error),
      external_adset_id = COALESCE(?, external_adset_id),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `
  ).run(
    fields.name ?? null,
    fields.status ?? null,
    fields.targeting_json !== undefined ? JSON.stringify(fields.targeting_json) : null,
    fields.audience_id !== undefined ? fields.audience_id : null,
    fields.budget_amount ?? null,
    fields.bid_amount ?? null,
    fields.optimization_goal ?? null,
    fields.placement_json !== undefined ? JSON.stringify(fields.placement_json) : null,
    fields.sync_error !== undefined ? fields.sync_error : null,
    fields.external_adset_id ?? null,
    id
  );
}

/**
 * @summary Delete a AdSet record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAdSet(id: number): void {
  db.prepare('DELETE FROM ad_sets WHERE id = ?').run(id);
}

/**
 * @summary Update an existing AdSetStatus record.

 * @param id - Entity identifier.
 * @param status - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAdSetStatus(id: number, status: AdSetStatus): void {
  updateAdSet(id, { status });
}

/**
 * @summary Update an existing AdSetSyncError record.

 * @param id - Entity identifier.
 * @param error - Parameter.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function updateAdSetSyncError(id: number, error: string | null): void {
  db.prepare(
    "UPDATE ad_sets SET sync_error = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(error, error ? 'error' : 'active', id);
}

/**
 * Creates a new audience segment.
 *
 * @param fields - Audience segment fields.
 * @returns The created AudienceSegment record.
 */
export function createAudienceSegment(fields: {
  adAccountId: number;
  name: string;
  network?: string | null;
  audienceType?: string | null;
  sourceJson?: Record<string, unknown> | string;
  externalAudienceId?: string | null;
  sizeEstimate?: number | null;
  status?: 'active' | 'paused' | 'archived' | 'inactive';
  createdBy?: number | null;
  tenantId?: string;
}): AudienceSegment {
  const result = db.prepare(
    `
    INSERT INTO audience_segments (ad_account_id, name, network, audience_type, source_json, external_audience_id, size_estimate, status, created_by, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `
  ).run(
    fields.adAccountId,
    fields.name,
    fields.network ?? null,
    fields.audienceType ?? null,
    JSON.stringify(fields.sourceJson ?? {}),
    fields.externalAudienceId ?? null,
    fields.sizeEstimate ?? null,
    fields.status ?? 'active',
    fields.createdBy ?? null,
    fields.tenantId ?? 'default'
  );
  return getAudienceSegmentById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AudienceSegmentById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AudienceSegmentById record, or undefined if not found.
 */
export function getAudienceSegmentById(id: number, tenantId?: string): AudienceSegment | undefined {
  const row = tenantId
    ? db.prepare('SELECT * FROM audience_segments WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM audience_segments WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid());
  return row as AudienceSegment | undefined;
}

/**
 * Lists audience segments with optional filters.
 *
 * @param filters - Optional filters for account, status, type, search, and limit.
 * @returns Array of matching AudienceSegment records.
 */
export function listAudienceSegments(filters?: {
  adAccountId?: number;
  status?: 'active' | 'paused' | 'archived';
  audienceType?: string;
  search?: string;
  limit?: number;
  tenantId?: string;
}): AudienceSegment[] {
  let sql = 'SELECT * FROM audience_segments WHERE 1=1';
  const params: any[] = [];
  if (filters?.tenantId) {
    sql += ' AND tenant_id = ?';
    params.push(filters.tenantId);
  }
  if (filters?.adAccountId !== undefined) {
    sql += ' AND ad_account_id = ?';
    params.push(filters.adAccountId);
  }
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.audienceType) {
    sql += ' AND audience_type = ?';
    params.push(filters.audienceType);
  }
  if (filters?.search) {
    sql += ' AND (name LIKE ? OR external_audience_id LIKE ?)';
    const like = `%${filters.search}%`;
    params.push(like, like);
  }
  sql += ' ORDER BY created_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as AudienceSegment[];
}

/**
 * Updates an existing audience segment.
 *
 * @param id - The audience segment ID.
 * @param fields - Fields to update.
 * @returns void
 */
export function updateAudienceSegment(
  id: number,
  fields: {
    name?: string;
    network?: string | null;
    audience_type?: string | null;
    source_json?: Record<string, unknown> | string;
    external_audience_id?: string | null;
    size_estimate?: number | null;
    status?: 'active' | 'paused' | 'archived' | 'inactive';
  }
): void {
  db.prepare(
    `
    UPDATE audience_segments SET
      name = COALESCE(?, name),
      network = COALESCE(?, network),
      audience_type = COALESCE(?, audience_type),
      source_json = COALESCE(?, source_json),
      external_audience_id = COALESCE(?, external_audience_id),
      size_estimate = COALESCE(?, size_estimate),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `
  ).run(
    fields.name ?? null,
    fields.network ?? null,
    fields.audience_type ?? null,
    fields.source_json !== undefined ? JSON.stringify(fields.source_json) : null,
    fields.external_audience_id ?? null,
    fields.size_estimate ?? null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a AudienceSegment record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAudienceSegment(id: number): void {
  db.prepare('DELETE FROM audience_segments WHERE id = ?').run(id);
}

/**
 * Creates a new ad creative.
 *
 * @param fields - Ad creative fields.
 * @returns The created AdCreative record.
 */
export function createAdCreative(fields: {
  adAccountId: number;
  name: string;
  network?: string | null;
  creativeType?: string | null;
  assetIdsJson?: (string | number)[] | string;
  title?: string | null;
  body?: string | null;
  callToAction?: string | null;
  url?: string | null;
  metadata?: Record<string, unknown> | string;
  externalCreativeId?: string | null;
  status?: AdCreativeStatus;
  createdBy?: number | null;
  tenantId?: string;
}): AdCreative {
  const result = db.prepare(
    `
    INSERT INTO ad_creatives (ad_account_id, name, network, creative_type, asset_ids_json, title, body, call_to_action, url, metadata, external_creative_id, status, created_by, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `
  ).run(
    fields.adAccountId,
    fields.name,
    fields.network ?? null,
    fields.creativeType ?? null,
    JSON.stringify(fields.assetIdsJson ?? []),
    fields.title ?? null,
    fields.body ?? null,
    fields.callToAction ?? null,
    fields.url ?? null,
    JSON.stringify(fields.metadata ?? {}),
    fields.externalCreativeId ?? null,
    fields.status ?? 'active',
    fields.createdBy ?? null,
    fields.tenantId ?? 'default'
  );
  return getAdCreativeById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AdCreativeById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AdCreativeById record, or undefined if not found.
 */
export function getAdCreativeById(id: number, tenantId?: string): AdCreative | undefined {
  const row = tenantId
    ? db.prepare('SELECT * FROM ad_creatives WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM ad_creatives WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid());
  return row as AdCreative | undefined;
}

/**
 * Lists ad creatives with optional filters.
 *
 * @param filters - Optional filters for account, type, status, search, and limit.
 * @returns Array of matching AdCreative records.
 */
export function listAdCreatives(filters?: {
  adAccountId?: number;
  creativeType?: string;
  status?: AdCreativeStatus;
  search?: string;
  limit?: number;
  tenantId?: string;
}): AdCreative[] {
  let sql = 'SELECT * FROM ad_creatives WHERE 1=1';
  const params: any[] = [];
  if (filters?.tenantId) {
    sql += ' AND tenant_id = ?';
    params.push(filters.tenantId);
  }
  if (filters?.adAccountId !== undefined) {
    sql += ' AND ad_account_id = ?';
    params.push(filters.adAccountId);
  }
  if (filters?.creativeType) {
    sql += ' AND creative_type = ?';
    params.push(filters.creativeType);
  }
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.search) {
    sql += ' AND (name LIKE ? OR title LIKE ? OR external_creative_id LIKE ?)';
    const like = `%${filters.search}%`;
    params.push(like, like, like);
  }
  sql += ' ORDER BY created_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as AdCreative[];
}

/**
 * Updates an existing ad creative.
 *
 * @param id - The ad creative ID.
 * @param fields - Fields to update.
 * @returns void
 */
export function updateAdCreative(
  id: number,
  fields: {
    name?: string;
    network?: string | null;
    creative_type?: string | null;
    asset_ids_json?: (string | number)[] | string;
    title?: string | null;
    body?: string | null;
    call_to_action?: string | null;
    url?: string | null;
    metadata?: Record<string, unknown> | string;
    external_creative_id?: string | null;
    status?: AdCreativeStatus;
  }
): void {
  db.prepare(
    `
    UPDATE ad_creatives SET
      name = COALESCE(?, name),
      network = COALESCE(?, network),
      creative_type = COALESCE(?, creative_type),
      asset_ids_json = COALESCE(?, asset_ids_json),
      title = COALESCE(?, title),
      body = COALESCE(?, body),
      call_to_action = COALESCE(?, call_to_action),
      url = COALESCE(?, url),
      metadata = COALESCE(?, metadata),
      external_creative_id = COALESCE(?, external_creative_id),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `
  ).run(
    fields.name ?? null,
    fields.network ?? null,
    fields.creative_type ?? null,
    fields.asset_ids_json !== undefined ? JSON.stringify(fields.asset_ids_json) : null,
    fields.title ?? null,
    fields.body ?? null,
    fields.call_to_action ?? null,
    fields.url ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.external_creative_id ?? null,
    fields.status ?? null,
    id
  );
}

/**
 * @summary Delete a AdCreative record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAdCreative(id: number): void {
  db.prepare('DELETE FROM ad_creatives WHERE id = ?').run(id);
}

/**
 * Creates a new ad.
 *
 * @param fields - Ad fields.
 * @returns The created Ad record.
 */
export function createAd(fields: {
  adSetId: number;
  creativeId?: number | null;
  externalAdId?: string | null;
  name: string;
  status?: AdStatus;
  trackingUrl?: string | null;
  metadata?: Record<string, unknown> | string;
  createdBy?: number | null;
  tenantId?: string;
}): Ad {
  const result = db.prepare(
    `
    INSERT INTO ads (ad_set_id, creative_id, external_ad_id, name, status, tracking_url, metadata, created_by, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `
  ).run(
    fields.adSetId,
    fields.creativeId ?? null,
    fields.externalAdId ?? null,
    fields.name,
    fields.status ?? 'draft',
    fields.trackingUrl ?? null,
    JSON.stringify(fields.metadata ?? {}),
    fields.createdBy ?? null,
    fields.tenantId ?? 'default'
  );
  return getAdById(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a AdById record by identifier.

 * @param id - Entity identifier.
 * @returns The requested AdById record, or undefined if not found.
 */
export function getAdById(id: number, tenantId?: string): Ad | undefined {
  const row = tenantId
    ? db.prepare('SELECT * FROM ads WHERE id = ? AND tenant_id = ?').get(id, tenantId)
    : db.prepare('SELECT * FROM ads WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid());
  return row as Ad | undefined;
}

/**
 * Lists ads with optional filters.
 *
 * @param filters - Optional filters for ad set, creative, status, search, and limit.
 * @returns Array of matching Ad records.
 */
export function listAds(filters?: {
  adSetId?: number;
  creativeId?: number;
  status?: AdStatus;
  search?: string;
  limit?: number;
  tenantId?: string;
}): Ad[] {
  let sql = 'SELECT * FROM ads WHERE 1=1';
  const params: any[] = [];
  if (filters?.tenantId) {
    sql += ' AND tenant_id = ?';
    params.push(filters.tenantId);
  }
  if (filters?.adSetId !== undefined) {
    sql += ' AND ad_set_id = ?';
    params.push(filters.adSetId);
  }
  if (filters?.creativeId !== undefined) {
    sql += ' AND creative_id = ?';
    params.push(filters.creativeId);
  }
  if (filters?.status) {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.search) {
    sql += ' AND (name LIKE ? OR external_ad_id LIKE ?)';
    const like = `%${filters.search}%`;
    params.push(like, like);
  }
  sql += ' ORDER BY created_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as Ad[];
}

/**
 * Updates an existing ad.
 *
 * @param id - The ad ID.
 * @param fields - Fields to update.
 * @returns void
 */
export function updateAd(
  id: number,
  fields: {
    ad_set_id?: number;
    creative_id?: number | null;
    external_ad_id?: string | null;
    name?: string;
    status?: AdStatus;
    tracking_url?: string | null;
    metadata?: Record<string, unknown> | string;
    ab_test_id?: string | null;
    ab_variant?: number | null;
  }
): void {
  db.prepare(
    `
    UPDATE ads SET
      ad_set_id = COALESCE(?, ad_set_id),
      creative_id = COALESCE(?, creative_id),
      external_ad_id = COALESCE(?, external_ad_id),
      name = COALESCE(?, name),
      status = COALESCE(?, status),
      tracking_url = COALESCE(?, tracking_url),
      metadata = COALESCE(?, metadata),
      ab_test_id = COALESCE(?, ab_test_id),
      ab_variant = COALESCE(?, ab_variant),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `
  ).run(
    fields.ad_set_id !== undefined ? fields.ad_set_id : null,
    fields.creative_id !== undefined ? fields.creative_id : null,
    fields.external_ad_id ?? null,
    fields.name ?? null,
    fields.status ?? null,
    fields.tracking_url ?? null,
    fields.metadata !== undefined ? JSON.stringify(fields.metadata) : null,
    fields.ab_test_id !== undefined ? fields.ab_test_id : null,
    fields.ab_variant !== undefined ? fields.ab_variant : null,
    id
  );
}

/**
 * @summary Delete a Ad record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAd(id: number): void {
  db.prepare('DELETE FROM ads WHERE id = ?').run(id);
}

/**
 * Updates only the status of an ad.
 *
 * @param id - The ad ID.
 * @param status - The new status.
 * @returns void
 */
export function updateAdStatus(id: number, status: AdStatus): void {
  updateAd(id, { status });
}

/**
 * Creates a new ad metric row.
 *
 * @param fields - Ad metric fields.
 * @returns The created AdMetric record.
 */
export function createAdMetric(fields: {
  adId: number;
  campaignId: number;
  adsetId: number;
  metricDate: string;
  network?: string | null;
  impressions?: number;
  clicks?: number;
  spend?: number;
  conversions?: number;
  ctr?: number | null;
  cpc?: number | null;
  cpm?: number | null;
  reach?: number | null;
  frequency?: number | null;
  videoViews?: number | null;
  engagement?: number | null;
  rawJson?: Record<string, unknown> | string;
  fetchedAt?: string;
  tenantId?: string;
}): AdMetric {
  const result = db.prepare(
    `
    INSERT INTO ad_metrics (ad_id, campaign_id, adset_id, metric_date, network, impressions, clicks, spend, conversions, ctr, cpc, cpm, reach, frequency, video_views, engagement, raw_json, fetched_at, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `
  ).run(
    fields.adId,
    fields.campaignId,
    fields.adsetId,
    fields.metricDate,
    fields.network ?? null,
    fields.impressions ?? 0,
    fields.clicks ?? 0,
    fields.spend ?? 0,
    fields.conversions ?? 0,
    fields.ctr ?? null,
    fields.cpc ?? null,
    fields.cpm ?? null,
    fields.reach ?? null,
    fields.frequency ?? null,
    fields.videoViews ?? null,
    fields.engagement ?? null,
    JSON.stringify(fields.rawJson ?? {}),
    fields.fetchedAt ?? new Date().toISOString(),
    fields.tenantId ?? 'default'
  );
  return getAdMetrics({ id: Number(result.lastInsertRowid) })[0];
}

/**
 * Lists ad metrics with optional filters.
 *
 * @param filters - Optional filters for id, ad, campaign, ad set, date, network, and limit.
 * @returns Array of matching AdMetric records.
 */
export function getAdMetrics(filters?: {
  id?: number;
  adId?: number;
  campaignId?: number;
  adsetId?: number;
  metricDate?: string;
  network?: string;
  limit?: number;
  tenantId?: string;
}): AdMetric[] {
  let sql = 'SELECT * FROM ad_metrics WHERE 1=1';
  const params: any[] = [];
  if (filters?.tenantId) {
    sql += ' AND tenant_id = ?';
    params.push(filters.tenantId);
  }
  if (filters?.id !== undefined) {
    sql += ' AND id = ?';
    params.push(filters.id);
  }
  if (filters?.adId !== undefined) {
    sql += ' AND ad_id = ?';
    params.push(filters.adId);
  }
  if (filters?.campaignId !== undefined) {
    sql += ' AND campaign_id = ?';
    params.push(filters.campaignId);
  }
  if (filters?.adsetId !== undefined) {
    sql += ' AND adset_id = ?';
    params.push(filters.adsetId);
  }
  if (filters?.metricDate) {
    sql += ' AND metric_date = ?';
    params.push(filters.metricDate);
  }
  if (filters?.network) {
    sql += ' AND network = ?';
    params.push(filters.network);
  }
  sql += ' ORDER BY metric_date DESC, fetched_at DESC';
  if (filters?.limit) {
    sql += ' LIMIT ?';
    params.push(filters.limit);
  }
  return db.prepare(sql).all(...params) as AdMetric[];
}

/**
 * Creates or updates an ad metric row based on date and dimensions.
 *
 * @param fields - Ad metric fields.
 * @returns The upserted AdMetric record.
 */
export function upsertAdMetric(fields: {
  adId: number;
  campaignId: number;
  adsetId: number;
  metricDate: string;
  network?: string | null;
  impressions?: number;
  clicks?: number;
  spend?: number;
  conversions?: number;
  ctr?: number | null;
  cpc?: number | null;
  cpm?: number | null;
  reach?: number | null;
  frequency?: number | null;
  videoViews?: number | null;
  engagement?: number | null;
  rawJson?: Record<string, unknown> | string;
  fetchedAt?: string;
  tenantId?: string;
}): AdMetric {
  const existing = db
    .prepare(
      "SELECT id FROM ad_metrics WHERE ad_id = ? AND campaign_id = ? AND adset_id = ? AND metric_date = ? AND (network = ? OR (network IS NULL AND ? IS NULL))"
    )
    .get(fields.adId, fields.campaignId, fields.adsetId, fields.metricDate, fields.network ?? null, fields.network ?? null) as
    | { id: number }
    | undefined;
  if (existing) {
    db.prepare(
      `
      UPDATE ad_metrics SET
        network = COALESCE(?, network),
        impressions = COALESCE(?, impressions),
        clicks = COALESCE(?, clicks),
        spend = COALESCE(?, spend),
        conversions = COALESCE(?, conversions),
        ctr = COALESCE(?, ctr),
        cpc = COALESCE(?, cpc),
        cpm = COALESCE(?, cpm),
        reach = COALESCE(?, reach),
        frequency = COALESCE(?, frequency),
        video_views = COALESCE(?, video_views),
        engagement = COALESCE(?, engagement),
        raw_json = COALESCE(?, raw_json),
        fetched_at = ?
      WHERE id = ?
    `
    ).run(
      fields.network ?? null,
      fields.impressions ?? null,
      fields.clicks ?? null,
      fields.spend ?? null,
      fields.conversions ?? null,
      fields.ctr ?? null,
      fields.cpc ?? null,
      fields.cpm ?? null,
      fields.reach ?? null,
      fields.frequency ?? null,
      fields.videoViews ?? null,
      fields.engagement ?? null,
      fields.rawJson !== undefined ? JSON.stringify(fields.rawJson) : null,
      fields.fetchedAt ?? new Date().toISOString(),
      existing.id
    );
    return getAdMetrics({ id: existing.id })[0];
  }
  return createAdMetric(fields);
}

/**
 * @summary Delete a AdMetric record.

 * @param id - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteAdMetric(id: number): void {
  db.prepare('DELETE FROM ad_metrics WHERE id = ?').run(id);
}

/**
 * Retrieves persisted progress data for a wizard.
 *
 * @param userId - The user ID.
 * @param wizardId - The wizard identifier.
 * @returns Parsed wizard data, or an empty object if none exists.
 */
export function getWizardProgress(userId: number, wizardId: string): Record<string, unknown> {
  const row = db.prepare('SELECT data_json FROM wizard_progress WHERE user_id = ? AND wizard_id = ?').get(userId, wizardId) as
    | { data_json: string }
    | undefined;
  if (!row?.data_json) return {};
  try {
    return JSON.parse(row.data_json);
  } catch {
    return {};
  }
}

/**
 * @summary Retrieve a WizardStep record by identifier.

 * @param userId - Entity identifier.
 * @param wizardId - Entity identifier.
 * @returns The requested WizardStep record, or undefined if not found.
 */
export function getWizardStep(userId: number, wizardId: string): number {
  const row = db.prepare('SELECT step, completed FROM wizard_progress WHERE user_id = ? AND wizard_id = ?').get(userId, wizardId) as
    | { step: number; completed: number }
    | undefined;
  return row && !row.completed ? row.step : 0;
}

/**
 * @summary CW-130: raw wizard_progress row (step index + completed flag).
 * Unlike getWizardStep, keeps the persisted step even when the wizard is
 * completed — the First-Run plan endpoint reports the real cursor.
 *
 * @param userId - The user ID.
 * @param wizardId - The wizard identifier.
 * @returns Persisted step index (0 when never saved) and completed flag.
 */
export function getWizardState(userId: number, wizardId: string): { step: number; completed: boolean } {
  const row = db.prepare('SELECT step, completed FROM wizard_progress WHERE user_id = ? AND wizard_id = ?').get(userId, wizardId) as
    | { step: number; completed: number }
    | undefined;
  return { step: row?.step ?? 0, completed: Boolean(row?.completed) };
}

/**
 * Check whether the user has any saved progress row for a wizard.
 *
 * Unlike getWizardState (which defaults a missing row to step 0), this
 * distinguishes "never started" (no row) from "started at step 0".
 *
 * @param userId - The user ID.
 * @param wizardId - The wizard identifier.
 * @returns True when a wizard_progress row exists for the user and wizard.
 */
export function hasWizardProgress(userId: number, wizardId: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM wizard_progress WHERE user_id = ? AND wizard_id = ?').get(userId, wizardId));
}

/**
 * Saves or updates progress data for a wizard.
 *
 * @param userId - The user ID.
 * @param wizardId - The wizard identifier.
 * @param step - Current step index.
 * @param data - Wizard data to persist.
 * @param completed - Whether the wizard is completed.
 * @returns void
 */
export function saveWizardProgress(
  userId: number,
  wizardId: string,
  step: number,
  data: Record<string, unknown>,
  completed = false
): void {
  const dataJson = JSON.stringify(data);
  db.prepare(
    `
    INSERT INTO wizard_progress (user_id, wizard_id, step, data_json, completed, updated_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id, wizard_id) DO UPDATE SET
      step = excluded.step,
      data_json = excluded.data_json,
      completed = excluded.completed,
      updated_at = CURRENT_TIMESTAMP
  `
  ).run(userId, wizardId, step, dataJson, completed ? 1 : 0);
}

/**
 * @summary markWizardCompleted handler.

 * @param userId - Entity identifier.
 * @param wizardId - Entity identifier.
 * @param data - Parameter.
 * @returns Nothing.
 */
export function markWizardCompleted(userId: number, wizardId: string, data: Record<string, unknown>): void {
  saveWizardProgress(userId, wizardId, 0, data, true);
}

/**
 * @summary Delete a WizardProgress record.

 * @param userId - Entity identifier.
 * @param wizardId - Entity identifier.
 * @returns Nothing.
 * @throws {Error} When the operation fails or input is invalid.
 */
export function deleteWizardProgress(userId: number, wizardId: string): void {
  db.prepare('DELETE FROM wizard_progress WHERE user_id = ? AND wizard_id = ?').run(userId, wizardId);
}

/**
 * @summary List WizardProgress records.

 * @param userId - Entity identifier.
 * @returns Array<.
 */
export function listWizardProgress(userId: number): Array<{
  id: number;
  user_id: number;
  wizard_id: string;
  step: number;
  data_json: string;
  completed: number;
  updated_at: string;
}> {
  return db.prepare('SELECT * FROM wizard_progress WHERE user_id = ? ORDER BY updated_at DESC').all(userId) as Array<{
    id: number;
    user_id: number;
    wizard_id: string;
    step: number;
    data_json: string;
    completed: number;
    updated_at: string;
  }>;
}

db.exec(`
  CREATE TABLE IF NOT EXISTS pending_heartbeats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instance_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_pending_heartbeats_instance_id ON pending_heartbeats(instance_id);
  CREATE INDEX IF NOT EXISTS idx_pending_heartbeats_attempts ON pending_heartbeats(attempts);

  CREATE TABLE IF NOT EXISTS sla_policies (
    tier TEXT PRIMARY KEY CHECK(tier IN ('standard', 'priority', 'enterprise')),
    response_hours INTEGER NOT NULL DEFAULT 24,
    resolution_hours INTEGER NOT NULL DEFAULT 72,
    availability_target REAL NOT NULL DEFAULT 99.0,
    description TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  INSERT OR IGNORE INTO sla_policies (tier, response_hours, resolution_hours, availability_target, description) VALUES
    ('standard', 24, 72, 99.0, 'Email support on business days.'),
    ('priority', 8, 24, 99.5, 'Priority queue with extended coverage.'),
    ('enterprise', 1, 8, 99.9, 'Dedicated engineer and 24/7 critical support.');

  CREATE TABLE IF NOT EXISTS email_configs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    provider TEXT NOT NULL CHECK(provider IN ('brevo', 'resend', 'mailchimp', 'smtp', 'reteiamailing')),
    api_key_encrypted TEXT NOT NULL,
    endpoint TEXT,
    from_name TEXT NOT NULL DEFAULT 'Reteia',
    from_email TEXT NOT NULL DEFAULT 'noreply@example.com',
    is_default INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    test_sent_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_email_configs_enabled ON email_configs(enabled);
  CREATE INDEX IF NOT EXISTS idx_email_configs_default ON email_configs(is_default);

  CREATE TABLE IF NOT EXISTS email_campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    subject_variants TEXT NOT NULL DEFAULT '[]',
    audience_json TEXT NOT NULL DEFAULT '[]',
    provider_id INTEGER NOT NULL REFERENCES email_configs(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'scheduled', 'sending', 'sent', 'error')),
    scheduled_at TEXT,
    sent_at TEXT,
    header_image TEXT,
    metrics TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_email_campaigns_draft_id ON email_campaigns(draft_id);
  CREATE INDEX IF NOT EXISTS idx_email_campaigns_status ON email_campaigns(status);
  CREATE INDEX IF NOT EXISTS idx_email_campaigns_scheduled_at ON email_campaigns(scheduled_at);

  CREATE TABLE IF NOT EXISTS wordpress_sites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    username TEXT NOT NULL,
    app_password_encrypted TEXT NOT NULL,
    default_category INTEGER,
    default_tags TEXT NOT NULL DEFAULT '[]',
    enabled INTEGER NOT NULL DEFAULT 1,
    last_tested_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_wordpress_sites_enabled ON wordpress_sites(enabled);
`);

// Grammar / style checker history
db.exec(`
  CREATE TABLE IF NOT EXISTS grammar_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
    issues_json TEXT NOT NULL DEFAULT '[]',
    provider TEXT NOT NULL DEFAULT 'none',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_grammar_checks_draft_id ON grammar_checks(draft_id);
  CREATE INDEX IF NOT EXISTS idx_grammar_checks_created_at ON grammar_checks(created_at DESC);
`);

// Expanded content templates library
db.exec(`
  CREATE TABLE IF NOT EXISTS content_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    network TEXT NOT NULL DEFAULT 'all',
    industry TEXT NOT NULL DEFAULT 'General',
    objective TEXT NOT NULL DEFAULT 'awareness',
    tone TEXT NOT NULL DEFAULT 'profesional',
    prompt_template TEXT NOT NULL,
    variables_json TEXT NOT NULL DEFAULT '{}',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    usage_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_content_templates_network ON content_templates(network);
  CREATE INDEX IF NOT EXISTS idx_content_templates_industry ON content_templates(industry);
  CREATE INDEX IF NOT EXISTS idx_content_templates_objective ON content_templates(objective);
  CREATE INDEX IF NOT EXISTS idx_content_templates_usage ON content_templates(usage_count DESC);
`);

// Test reports and coverage history
db.exec(`
  CREATE TABLE IF NOT EXISTS test_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    status TEXT NOT NULL DEFAULT 'success',
    passed INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0,
    skipped INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    coverage_percent REAL,
    coverage_functions_percent REAL,
    coverage_lines_percent REAL,
    files_tested INTEGER,
    files_total INTEGER,
    summary_json TEXT NOT NULL DEFAULT '{}',
    files_json TEXT NOT NULL DEFAULT '[]',
    tests_json TEXT NOT NULL DEFAULT '[]',
    flaky_tests_json TEXT NOT NULL DEFAULT '[]',
    html_report TEXT,
    lcov_report TEXT,
    raw_stdout TEXT,
    raw_stderr TEXT,
    started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    finished_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_test_reports_started_at ON test_reports(started_at DESC);
  CREATE INDEX IF NOT EXISTS idx_test_reports_status ON test_reports(status);
`);

// Migración: asegurar columna tests_json en test_reports para bases creadas antes del campo.
const testReportsTableExists = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='test_reports'")
  .get();
if (testReportsTableExists) {
  try {
    db.exec("ALTER TABLE test_reports ADD COLUMN tests_json TEXT NOT NULL DEFAULT '[]';");
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      logger.warn('[db] No se pudo agregar tests_json a test_reports:', e.message);
    }
  }
}

// GDPR / LGPD compliance tables: retention policies, data exports, deletion requests and cookie consent.
db.exec(`
  CREATE TABLE IF NOT EXISTS data_retention_policies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_name TEXT UNIQUE NOT NULL,
    retention_days INTEGER NOT NULL DEFAULT 365,
    purpose TEXT NOT NULL DEFAULT '',
    legal_basis TEXT NOT NULL DEFAULT 'legitimate_interest',
    automatic_deletion INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_data_retention_policies_table ON data_retention_policies(table_name);

  CREATE TABLE IF NOT EXISTS user_data_exports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    requested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'ready', 'error')),
    result_json TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_user_data_exports_user_id ON user_data_exports(user_id);
  CREATE INDEX IF NOT EXISTS idx_user_data_exports_status ON user_data_exports(status);

  CREATE TABLE IF NOT EXISTS gdpr_deletion_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'completed')),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TEXT,
    completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_gdpr_deletion_requests_user_id ON gdpr_deletion_requests(user_id);
  CREATE INDEX IF NOT EXISTS idx_gdpr_deletion_requests_status ON gdpr_deletion_requests(status);

  CREATE TABLE IF NOT EXISTS cookie_consent (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    consent_id TEXT UNIQUE NOT NULL,
    preferences_json TEXT NOT NULL DEFAULT '{}',
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_cookie_consent_consent_id ON cookie_consent(consent_id);
`);

// Google Search Console / Bing domain verification records.
db.exec(`
  CREATE TABLE IF NOT EXISTS search_verifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    domain TEXT NOT NULL,
    provider TEXT NOT NULL CHECK(provider IN ('google', 'bing')) DEFAULT 'google',
    method TEXT NOT NULL CHECK(method IN ('dns', 'html')) DEFAULT 'dns',
    token_encrypted TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending', 'verified', 'failed')) DEFAULT 'pending',
    html_filename TEXT,
    notes TEXT,
    verified_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_search_verifications_domain ON search_verifications(domain);
  CREATE INDEX IF NOT EXISTS idx_search_verifications_provider ON search_verifications(provider);
  CREATE INDEX IF NOT EXISTS idx_search_verifications_status ON search_verifications(status);
`);

// Asegurar columna tenant_id en tablas de conectores (CW-169 A2): las bases
// creadas antes del scoping multi-tenant no la tienen y el CREATE INDEX fallaría.
for (const connectorTable of ['looker_studio_connections', 'hubspot_connections', 'salesforce_connections', 'slack_connections']) {
  const connectorTableExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
    .get(connectorTable);
  if (connectorTableExists) {
    try {
      db.exec(`ALTER TABLE ${connectorTable} ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';`);
    } catch (e: any) {
      if (!e.message?.includes('duplicate column')) {
        logger.warn(`[db] No se pudo agregar tenant_id a ${connectorTable}:`, e.message);
      }
    }
  }
}

// Looker Studio connection configuration (skeleton; OAuth/API calls blocked by missing credentials).
db.exec(`
  CREATE TABLE IF NOT EXISTS looker_studio_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    project_id TEXT NOT NULL,
    report_id TEXT,
    data_source_id TEXT,
    embed_url TEXT,
    client_id_encrypted TEXT,
    client_secret_encrypted TEXT,
    redirect_uri TEXT NOT NULL DEFAULT '',
    refresh_token_encrypted TEXT,
    access_token_encrypted TEXT,
    token_expires_at TEXT,
    scopes TEXT NOT NULL DEFAULT 'https://www.googleapis.com/auth/datastudio',
    status TEXT NOT NULL CHECK(status IN ('draft', 'connected', 'error')) DEFAULT 'draft',
    last_error TEXT,
    last_tested_at TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_looker_studio_connections_status ON looker_studio_connections(status);
  CREATE INDEX IF NOT EXISTS idx_looker_studio_connections_enabled ON looker_studio_connections(enabled);
  CREATE INDEX IF NOT EXISTS idx_looker_studio_connections_tenant_id ON looker_studio_connections(tenant_id);
`);

// CRM / connector integration tables (skeleton; OAuth/API calls blocked by missing credentials).
db.exec(`
  CREATE TABLE IF NOT EXISTS hubspot_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    client_id TEXT NOT NULL,
    client_secret_encrypted TEXT NOT NULL,
    access_token_encrypted TEXT,
    refresh_token_encrypted TEXT,
    portal_id TEXT,
    scopes TEXT NOT NULL DEFAULT 'oauth crm.objects.contacts.read crm.objects.contacts.write',
    redirect_uri TEXT,
    webhook_secret_encrypted TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL CHECK(status IN ('pending', 'connected', 'error', 'disabled')) DEFAULT 'pending',
    last_tested_at TEXT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_hubspot_connections_status ON hubspot_connections(status);
  CREATE INDEX IF NOT EXISTS idx_hubspot_connections_enabled ON hubspot_connections(enabled);
  CREATE INDEX IF NOT EXISTS idx_hubspot_connections_tenant_id ON hubspot_connections(tenant_id);

  CREATE TABLE IF NOT EXISTS salesforce_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    client_id TEXT NOT NULL,
    client_secret_encrypted TEXT NOT NULL,
    access_token_encrypted TEXT,
    refresh_token_encrypted TEXT,
    instance_url TEXT,
    username TEXT,
    login_url TEXT NOT NULL DEFAULT 'https://login.salesforce.com',
    scopes TEXT NOT NULL DEFAULT 'api refresh_token',
    redirect_uri TEXT,
    webhook_secret_encrypted TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL CHECK(status IN ('pending', 'connected', 'error', 'disabled')) DEFAULT 'pending',
    last_tested_at TEXT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_salesforce_connections_status ON salesforce_connections(status);
  CREATE INDEX IF NOT EXISTS idx_salesforce_connections_enabled ON salesforce_connections(enabled);
  CREATE INDEX IF NOT EXISTS idx_salesforce_connections_tenant_id ON salesforce_connections(tenant_id);

  CREATE TABLE IF NOT EXISTS slack_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    app_id TEXT,
    client_id TEXT NOT NULL,
    client_secret_encrypted TEXT NOT NULL,
    bot_token_encrypted TEXT,
    user_token_encrypted TEXT,
    signing_secret_encrypted TEXT,
    webhook_url_encrypted TEXT,
    team_id TEXT,
    team_name TEXT,
    channel_id TEXT,
    scopes TEXT NOT NULL DEFAULT 'chat:write,channels:read,team:read',
    redirect_uri TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL CHECK(status IN ('pending', 'connected', 'error', 'disabled')) DEFAULT 'pending',
    last_tested_at TEXT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_slack_connections_status ON slack_connections(status);
  CREATE INDEX IF NOT EXISTS idx_slack_connections_enabled ON slack_connections(enabled);
  CREATE INDEX IF NOT EXISTS idx_slack_connections_tenant_id ON slack_connections(tenant_id);
`);

// Conectores CRM genéricos vía MCP (capa nueva, ver src/crm/).
db.exec(`
  CREATE TABLE IF NOT EXISTS crm_mcp_connectors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    name TEXT NOT NULL,
    transport TEXT NOT NULL DEFAULT 'http' CHECK(transport IN ('http', 'stdio', 'sse')),
    base_url TEXT,
    auth_type TEXT NOT NULL DEFAULT 'none' CHECK(auth_type IN ('none', 'bearer', 'x-api-key')),
    auth_token_encrypted TEXT,
    tool_call_path TEXT,
    tool_call_body TEXT NOT NULL DEFAULT 'jsonrpc' CHECK(tool_call_body IN ('jsonrpc', 'args-only', 'arguments-only')),
    enabled INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK(status IN ('pending', 'connected', 'error')) DEFAULT 'pending',
    last_error TEXT,
    protocol_version TEXT,
    tools_summary TEXT,
    mapping_status TEXT NOT NULL CHECK(mapping_status IN ('none', 'proposed', 'confirmed')) DEFAULT 'none',
    mapping_json TEXT,
    push_enabled INTEGER NOT NULL DEFAULT 0,
    pull_enabled INTEGER NOT NULL DEFAULT 0,
    pull_interval_min INTEGER NOT NULL DEFAULT 60,
    last_pull_at TEXT,
    last_tested_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_crm_mcp_connectors_tenant ON crm_mcp_connectors(tenant_id);
  CREATE INDEX IF NOT EXISTS idx_crm_mcp_connectors_status ON crm_mcp_connectors(status);
  CREATE TABLE IF NOT EXISTS crm_sync_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    connector_id INTEGER NOT NULL REFERENCES crm_mcp_connectors(id) ON DELETE CASCADE,
    direction TEXT NOT NULL CHECK(direction IN ('push', 'pull')) DEFAULT 'push',
    entity TEXT NOT NULL DEFAULT 'lead',
    idempotency_key TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL CHECK(status IN ('pending', 'done', 'error')) DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    next_retry_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(tenant_id, idempotency_key)
  );
  CREATE INDEX IF NOT EXISTS idx_crm_sync_queue_connector ON crm_sync_queue(connector_id, status);
  CREATE TABLE IF NOT EXISTS crm_client_linkage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    sgchat_conversation_id TEXT,
    ispcube_id INTEGER,
    display_label TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_crm_client_linkage_tenant ON crm_client_linkage(tenant_id);
  CREATE INDEX IF NOT EXISTS idx_crm_client_linkage_ispcube ON crm_client_linkage(tenant_id, ispcube_id);
  CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_client_linkage_sgchat ON crm_client_linkage(tenant_id, sgchat_conversation_id) WHERE sgchat_conversation_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS crm_ingest_api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    name TEXT NOT NULL DEFAULT 'M2M ingest',
    key_encrypted TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    last_used_at TEXT,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_crm_ingest_api_keys_tenant ON crm_ingest_api_keys(tenant_id);
  CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_ingest_api_keys_active ON crm_ingest_api_keys(tenant_id) WHERE is_active = 1;
`);

// Automation webhook integrations and audit logs (Zapier / Make / n8n / custom).
db.exec(`
  CREATE TABLE IF NOT EXISTS webhook_integrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    provider TEXT NOT NULL CHECK(provider IN ('zapier', 'make', 'n8n', 'custom')),
    direction TEXT NOT NULL CHECK(direction IN ('outbound', 'inbound', 'bidirectional')) DEFAULT 'outbound',
    webhook_url TEXT,
    secret TEXT,
    signing_secret TEXT,
    events TEXT NOT NULL DEFAULT '[]',
    payload_template TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    last_triggered_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_webhook_integrations_provider ON webhook_integrations(provider);
  CREATE INDEX IF NOT EXISTS idx_webhook_integrations_active ON webhook_integrations(is_active);
  CREATE INDEX IF NOT EXISTS idx_webhook_integrations_direction ON webhook_integrations(direction);

  CREATE TABLE IF NOT EXISTS webhook_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    integration_id INTEGER REFERENCES webhook_integrations(id) ON DELETE SET NULL,
    provider TEXT,
    direction TEXT NOT NULL CHECK(direction IN ('inbound', 'outbound')),
    event TEXT,
    status TEXT NOT NULL CHECK(status IN ('success', 'error', 'pending', 'ignored')),
    http_status INTEGER,
    request_body TEXT,
    response_body TEXT,
    error_message TEXT,
    signature_valid INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_webhook_logs_integration_id ON webhook_logs(integration_id);
  CREATE INDEX IF NOT EXISTS idx_webhook_logs_status ON webhook_logs(status);
  CREATE INDEX IF NOT EXISTS idx_webhook_logs_created_at ON webhook_logs(created_at DESC);
`);

// Knowledge base tables for the brand knowledge + prompt factory module.
db.exec(`
  CREATE TABLE IF NOT EXISTS knowledge_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL DEFAULT 1,
    type TEXT NOT NULL CHECK(type IN ('website', 'pdf', 'docx', 'xlsx', 'qa', 'social', 'text', 'database', 'gdrive', 'mcp')),
    uri TEXT,
    extracted_text TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'ready', 'error')),
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_knowledge_sources_company ON knowledge_sources(company_id);
  CREATE INDEX IF NOT EXISTS idx_knowledge_sources_status ON knowledge_sources(status);

  CREATE TABLE IF NOT EXISTS brand_knowledge_base (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL UNIQUE DEFAULT 1,
    identity TEXT,
    audience TEXT,
    tone TEXT,
    differentiators TEXT,
    glossary TEXT,
    forbidden_phrases TEXT,
    claims TEXT,
    visual_style TEXT,
    sources_summary TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'active')),
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS prompt_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL DEFAULT 1,
    scope TEXT NOT NULL,
    version INTEGER NOT NULL,
    content TEXT NOT NULL,
    kb_checksum TEXT,
    test_score REAL,
    test_report TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'active', 'archived')),
    created_at TEXT DEFAULT (datetime('now')),
    created_by TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_prompt_versions_scope ON prompt_versions(company_id, scope, version);
  CREATE INDEX IF NOT EXISTS idx_prompt_versions_status ON prompt_versions(status);
  CREATE TABLE IF NOT EXISTS feature_overrides (
    tenant_id TEXT NOT NULL DEFAULT '',
    feature TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    updated_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (tenant_id, feature)
  );
  CREATE TABLE IF NOT EXISTS youtube_quota_usage (
    day TEXT PRIMARY KEY,
    units INTEGER NOT NULL DEFAULT 0,
    alerted INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS knowledge_connectors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL DEFAULT 1,
    type TEXT NOT NULL CHECK(type IN ('database', 'gdrive', 'mcp')),
    name TEXT NOT NULL,
    config TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'ready', 'error')),
    last_sync_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_knowledge_connectors_company ON knowledge_connectors(company_id);
`);

// Ampliar el CHECK de tipos de knowledge_sources. SQLite no permite modificar un
// CHECK con ALTER, así que hay que recrear la tabla; esto corre cuando la
// tabla existe sin 'xlsx' en la lista de tipos (instalaciones previas, con o
// sin la migración de conectores). En DBs nuevas el template de arriba ya crea
// la tabla con el CHECK nuevo y esto no hace nada. Los datos se copian tal
// cual (INSERT SELECT), sin pérdida.
const knowledgeSourcesSchema = db
  .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='knowledge_sources'")
  .get() as { sql: string } | undefined;
if (knowledgeSourcesSchema && !knowledgeSourcesSchema.sql.includes("'xlsx'")) {
  logger.info('[db] Ampliando tipos de knowledge_sources (xlsx)...');
  try {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      CREATE TABLE knowledge_sources_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_id INTEGER NOT NULL DEFAULT 1,
        type TEXT NOT NULL CHECK(type IN ('website', 'pdf', 'docx', 'xlsx', 'qa', 'social', 'text', 'database', 'gdrive', 'mcp')),
        uri TEXT,
        extracted_text TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'ready', 'error')),
        created_at TEXT DEFAULT (datetime('now'))
      );
      INSERT INTO knowledge_sources_new (id, company_id, type, uri, extracted_text, status, created_at)
        SELECT id, company_id, type, uri, extracted_text, status, created_at FROM knowledge_sources;
      DROP TABLE knowledge_sources;
      ALTER TABLE knowledge_sources_new RENAME TO knowledge_sources;
      CREATE INDEX IF NOT EXISTS idx_knowledge_sources_company ON knowledge_sources(company_id);
      CREATE INDEX IF NOT EXISTS idx_knowledge_sources_status ON knowledge_sources(status);
    `);
    db.exec('PRAGMA foreign_keys = ON;');
  } catch (e: any) {
    logger.warn('[db] No se pudo ampliar knowledge_sources:', e.message);
  }
}

// Ampliar el CHECK de proveedores de email_configs con 'reteiamailing' (Reteia
// mailing). SQLite no permite modificar un CHECK con ALTER, asi que se recrea
// la tabla; esto solo corre cuando la tabla existe con la lista vieja de
// proveedores (instalaciones previas). En DBs nuevas el template de arriba ya
// crea la tabla con el CHECK nuevo y esto no hace nada. Los datos se copian tal
// cual (INSERT SELECT), sin perdida.
const emailConfigsSchema = db
  .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='email_configs'")
  .get() as { sql: string } | undefined;
if (emailConfigsSchema && !emailConfigsSchema.sql.includes('reteiamailing')) {
  logger.info('[db] Ampliando proveedores de email_configs (Reteia mailing)...');
  try {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      CREATE TABLE email_configs_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        provider TEXT NOT NULL CHECK(provider IN ('brevo', 'resend', 'mailchimp', 'smtp', 'reteiamailing')),
        api_key_encrypted TEXT NOT NULL,
        endpoint TEXT,
        from_name TEXT NOT NULL DEFAULT 'Reteia',
        from_email TEXT NOT NULL DEFAULT 'noreply@example.com',
        is_default INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1,
        test_sent_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO email_configs_new (id, name, provider, api_key_encrypted, endpoint, from_name, from_email, is_default, enabled, test_sent_at, created_at, updated_at)
        SELECT id, name, provider, api_key_encrypted, endpoint, from_name, from_email, is_default, enabled, test_sent_at, created_at, updated_at FROM email_configs;
      DROP TABLE email_configs;
      ALTER TABLE email_configs_new RENAME TO email_configs;
      CREATE INDEX IF NOT EXISTS idx_email_configs_enabled ON email_configs(enabled);
      CREATE INDEX IF NOT EXISTS idx_email_configs_default ON email_configs(is_default);
    `);
    db.exec('PRAGMA foreign_keys = ON;');
  } catch (e: any) {
    logger.warn('[db] No se pudo ampliar email_configs:', e.message);
  }
}

// Migrar feature_overrides a overrides por tenant (CW-131.1): la tabla vieja
// tenia PK simple en `feature` (override global). La nueva agrega tenant_id
// ('' = override global, heredado por todos los tenants) y PK compuesta.
// SQLite no permite ALTER de una PK, asi que se recrea la tabla: las filas
// viejas se copian como globales y el cache en memoria se refresca solo
// (invalidacion write-through). En DBs nuevas el template de arriba ya crea
// la tabla nueva y esto no hace nada.
const featureOverridesSchema = db
  .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='feature_overrides'")
  .get() as { sql: string } | undefined;
if (featureOverridesSchema && !featureOverridesSchema.sql.includes('tenant_id')) {
  logger.info('[db] Migrando feature_overrides a overrides por tenant (CW-131.1)...');
  try {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      CREATE TABLE feature_overrides_new (
        tenant_id TEXT NOT NULL DEFAULT '',
        feature TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        updated_at TEXT DEFAULT (datetime('now')),
        PRIMARY KEY (tenant_id, feature)
      );
      INSERT INTO feature_overrides_new (tenant_id, feature, enabled, updated_at)
        SELECT '', feature, enabled, updated_at FROM feature_overrides;
      DROP TABLE feature_overrides;
      ALTER TABLE feature_overrides_new RENAME TO feature_overrides;
    `);
    db.exec('PRAGMA foreign_keys = ON;');
  } catch (e: any) {
    logger.warn('[db] No se pudo migrar feature_overrides:', e.message);
  }
}

// ============================================================================
// Runtime agentico (CW-90) — schema congelado en /mnt/mail/shared/contracts/
// (workflow_events_v1.sql + glossary.md + agentic_events_v1.json). Additive-only:
// no renombrar ni tocar columnas; la tabla vieja `agent_workflows` es otro dominio.
// ============================================================================

db.exec(`
  CREATE TABLE IF NOT EXISTS workflow_events (
    id              TEXT PRIMARY KEY,
    run_id          TEXT NOT NULL,
    tenant_id       TEXT NOT NULL,
    seq             INTEGER NOT NULL,
    type            TEXT NOT NULL,
    payload_json    TEXT NOT NULL DEFAULT '{}',
    idempotency_key TEXT UNIQUE,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_we_run_seq ON workflow_events (run_id, seq);
  CREATE INDEX IF NOT EXISTS idx_we_tenant  ON workflow_events (tenant_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_we_idem    ON workflow_events (idempotency_key);

  CREATE TABLE IF NOT EXISTS agent_runs (
    id              TEXT PRIMARY KEY,
    tenant_id       TEXT NOT NULL,
    goal_id         TEXT,
    status          TEXT NOT NULL DEFAULT 'pending',
    preset          TEXT NOT NULL DEFAULT 'equilibrado',
    budget_json     TEXT NOT NULL,
    idempotency_key TEXT UNIQUE,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_runs_tenant_status ON agent_runs (tenant_id, status);

  CREATE TABLE IF NOT EXISTS llm_calls (
    id              TEXT PRIMARY KEY,
    run_id          TEXT NOT NULL,
    tenant_id       TEXT NOT NULL,
    agent_role      TEXT NOT NULL,
    provider        TEXT NOT NULL,
    model           TEXT NOT NULL,
    tokens_in       INTEGER NOT NULL DEFAULT 0,
    tokens_out      INTEGER NOT NULL DEFAULT 0,
    latency_ms      INTEGER NOT NULL DEFAULT 0,
    cost_usd        REAL NOT NULL DEFAULT 0,
    idempotency_key TEXT UNIQUE,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_llm_run ON llm_calls (run_id);

  CREATE TABLE IF NOT EXISTS agent_roles (
    tenant_id  TEXT NOT NULL,
    role       TEXT NOT NULL,
    config_json TEXT NOT NULL DEFAULT '{}',
    enabled    INTEGER NOT NULL DEFAULT 1,
    preset     TEXT NOT NULL DEFAULT 'equilibrado',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (tenant_id, role)
  );

  CREATE TABLE IF NOT EXISTS workflow_definitions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    tenant_id   TEXT,
    graph_json  TEXT NOT NULL,
    version     INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_wfdefs_name ON workflow_definitions (name, tenant_id);

  CREATE TABLE IF NOT EXISTS blackboard_entries (
    run_id         TEXT NOT NULL,
    tenant_id      TEXT NOT NULL,
    key            TEXT NOT NULL,
    value_json     TEXT NOT NULL,
    ttl_expires_at TEXT,
    created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (run_id, key)
  );
  CREATE INDEX IF NOT EXISTS idx_bb_tenant ON blackboard_entries (tenant_id);

  CREATE TABLE IF NOT EXISTS tenant_budgets (
    tenant_id   TEXT NOT NULL,
    period      TEXT NOT NULL,
    tokens_limit INTEGER NOT NULL DEFAULT 0,
    tokens_used  INTEGER NOT NULL DEFAULT 0,
    usd_limit    REAL NOT NULL DEFAULT 0,
    usd_used     REAL NOT NULL DEFAULT 0,
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (tenant_id, period)
  );

  CREATE TABLE IF NOT EXISTS approval_memory (
    id         TEXT PRIMARY KEY,
    tenant_id  TEXT NOT NULL,
    run_id     TEXT NOT NULL,
    node_id    TEXT NOT NULL,
    decision   TEXT NOT NULL,
    reason     TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_am_tenant ON approval_memory (tenant_id, created_at);

  -- Goals con wizard guiado (CW-92, slice 1). Aditivo: la cola de concurrencia
  -- reusa status='queued' sin migraciones.
  CREATE TABLE IF NOT EXISTS agent_goals (
    id               TEXT PRIMARY KEY,
    tenant_id        TEXT NOT NULL,
    title            TEXT NOT NULL,
    description      TEXT NOT NULL DEFAULT '',
    objective        TEXT NOT NULL DEFAULT '',
    channels_json    TEXT NOT NULL DEFAULT '[]',
    constraints_json TEXT NOT NULL DEFAULT '{}',
    tone             TEXT,
    brand_context_ref TEXT,
    preset           TEXT NOT NULL DEFAULT 'equilibrado',
    status           TEXT NOT NULL DEFAULT 'draft',
    plan_json        TEXT,
    dialogue_json    TEXT NOT NULL DEFAULT '[]',
    created_by       TEXT,
    created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_goals_tenant_status ON agent_goals (tenant_id, status);

  -- Triggers que disparan goals (CW-93): webhook entrante, schedule cron,
  -- inbox (mensaje entrante) y RSS. Cada tipo tiene feature flag propia
  -- OFF-by-default (agentic_trigger_<tipo>). Aditivo.
  CREATE TABLE IF NOT EXISTS trigger_definitions (
    id                  TEXT PRIMARY KEY,
    tenant_id           TEXT NOT NULL,
    name                TEXT NOT NULL,
    type                TEXT NOT NULL,
    enabled             INTEGER NOT NULL DEFAULT 0,
    goal_id             TEXT NOT NULL,
    autonomy_level      INTEGER NOT NULL DEFAULT 1,
    config_json         TEXT NOT NULL DEFAULT '{}',
    denied_actions_json TEXT NOT NULL DEFAULT '[]',
    webhook_token       TEXT,
    last_fired_at       TEXT,
    next_fire_at        TEXT,
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_triggers_tenant ON trigger_definitions (tenant_id, type);
  CREATE INDEX IF NOT EXISTS idx_triggers_webhook_token ON trigger_definitions (webhook_token);

  -- Auditoria de disparos: que evento llego, que decidio el motor (fired,
  -- awaiting_confirmation, denied, blocked_budget, error) y que corrida genero.
  CREATE TABLE IF NOT EXISTS trigger_events (
    id          TEXT PRIMARY KEY,
    tenant_id   TEXT NOT NULL,
    trigger_id  TEXT,
    type        TEXT NOT NULL,
    status      TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    goal_id     TEXT,
    run_id      TEXT,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_trigger_events_tenant ON trigger_events (tenant_id, created_at);
`);

// SOTA fase 4.4 (AgentDojo): intencion declarada de la corrida para la guarda
// de allowlist por intencion. Nullable a proposito: las corridas que no declaran
// intencion quedan NULL y el resume defaultea a 'generar' (resolveRunIntent).
// La tabla la crea el bloque de arriba (CREATE IF NOT EXISTS), asi que este
// ALTER cubre installs existentes y nuevas; 'duplicate column' = ya migrada.
try {
  db.exec('ALTER TABLE agent_runs ADD COLUMN intent TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    logger.warn('[db] No se pudo agregar intent a agent_runs:', e.message);
  }
}

// CW-84 BYOK: override de proveedor LLM por tenant (key cifrada, máscara
// ••••••••), auditoría de eventos y contador de llamadas por proveedor. Las
// mismas sentencias viven en scripts/migrate.ts (installs nuevas/test DB);
// este bloque garantiza installs existentes que ya corrieron migrate. Aditivo.
db.exec(`
  CREATE TABLE IF NOT EXISTS tenant_llm_overrides (
    tenant_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK(provider IN ('openrouter', 'openai', 'anthropic', 'gemini', 'ollama', 'custom')),
    api_key_encrypted TEXT NOT NULL DEFAULT '',
    base_url TEXT NOT NULL DEFAULT '',
    model_default TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 0,
    verified_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS byok_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,
    event TEXT NOT NULL CHECK(event IN ('enabled', 'disabled', 'auth_failed', 'verified', 'verification_failed', 'cleared')),
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_byok_events_tenant ON byok_events(tenant_id, created_at);

  CREATE TABLE IF NOT EXISTS llm_provider_usage (
    tenant_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    calls INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (tenant_id, provider)
  );

  CREATE TABLE IF NOT EXISTS llm_cost_usage (
    provider TEXT NOT NULL,
    month TEXT NOT NULL,
    cost_usd REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (provider, month)
  );
`);

// Acumulador mensual de costo LLM por proveedor (mes en clave UTC,
// formato YYYY-MM). Alimenta el cost_cap_usd del router: el tope es mensual,
// no solo intra-request. Aditivo y sin PII.
export function recordLlmCost(provider: string, month: string, costUsd: number): void {
  if (!provider || !month || !(costUsd > 0)) return;
  db.prepare(`
    INSERT INTO llm_cost_usage (provider, month, cost_usd, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT (provider, month) DO UPDATE SET
      cost_usd = cost_usd + excluded.cost_usd,
      updated_at = datetime('now')
  `).run(provider, month, costUsd);
}

// Costo acumulado del proveedor en el mes dado (0 si no hay registros).
export function getMonthlyLlmCost(provider: string, month: string): number {
  const row = db
    .prepare('SELECT COALESCE(SUM(cost_usd), 0) AS total FROM llm_cost_usage WHERE provider = ? AND month = ?')
    .get(provider, month) as { total: number } | undefined;
  return row?.total ?? 0;
}

// CW-82 onboarding wizard end-to-end (slice S6): estado por corrida de alta
// de cliente para que el asistente sea re-ejecutable sin duplicar trabajo.
// Mismas sentencias que scripts/migrate.ts; garantiza installs existentes.
db.exec(`
  CREATE TABLE IF NOT EXISTS onboarding_runs (
    id TEXT PRIMARY KEY,
    tenant_slug TEXT NOT NULL UNIQUE,
    customer_name TEXT NOT NULL,
    plan TEXT NOT NULL,
    admin_email TEXT NOT NULL,
    steps_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress', 'pending_action', 'completed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// CW-83 agent scope sobre Odoo + audit log append-only: cada ejecucion de
// tool Odoo (agente o humano, exito o error, ejecucion o abstencion) queda
// en una fila de solo-escritura-agregada. La app solo inserta y lista; no
// hay update/delete en codigo.
// Mismas sentencias que scripts/migrate.ts; garantiza installs existentes.
db.exec(`
  CREATE TABLE IF NOT EXISTS agent_audit_log (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    run_id TEXT,
    goal_id TEXT,
    tool TEXT NOT NULL,
    scope TEXT NOT NULL CHECK(scope IN ('crm', 'ventas', 'suscripciones', 'out_of_scope', 'home')),
    kind TEXT NOT NULL CHECK(kind IN ('read', 'write', 'abstain')),
    args_json TEXT NOT NULL DEFAULT '{}',
    result_json TEXT NOT NULL DEFAULT '{}',
    result TEXT NOT NULL CHECK(result IN ('success', 'error', 'abstained', 'pending_approval')),
    actor TEXT NOT NULL CHECK(actor IN ('agent', 'human')),
    actor_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_agent_audit_tenant_time ON agent_audit_log(tenant_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_agent_audit_scope ON agent_audit_log(scope);
  CREATE INDEX IF NOT EXISTS idx_agent_audit_actor ON agent_audit_log(actor);
`);

// CW-144 ABM de responsables por area de lead: cuando SgChat no esta
// integrado, los avisos lead_captured / inbound_message se mandan por email
// a los responsables activos del area del lead (fallback: cadena global del
// notifier). Mismas sentencias que scripts/migrate.ts; garantiza installs
// existentes.
db.exec(`
  CREATE TABLE IF NOT EXISTS lead_responsibles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    areas TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_lead_responsibles_tenant ON lead_responsibles(tenant_id);
`);

/**
 * @summary Shape of a KnowledgeSource record.
 */
export interface KnowledgeSource {
  id: number;
  company_id: number;
  type: 'website' | 'pdf' | 'docx' | 'xlsx' | 'qa' | 'social' | 'text' | 'database' | 'gdrive' | 'mcp';
  uri: string | null;
  extracted_text: string | null;
  status: 'pending' | 'ready' | 'error';
  created_at: string;
}

/**
 * @summary Shape of a KnowledgeConnector record (external source feeding the KB).
 */
export interface KnowledgeConnector {
  id: number;
  company_id: number;
  type: 'database' | 'gdrive' | 'mcp';
  name: string;
  config: string;
  status: 'pending' | 'ready' | 'error';
  last_sync_at: string | null;
  last_error: string | null;
  created_at: string;
}

/**
 * @summary Shape of a BrandKnowledgeBase record.
 */
export interface BrandKnowledgeBase {
  id: number;
  company_id: number;
  identity: string | null;
  audience: string | null;
  tone: string | null;
  differentiators: string | null;
  glossary: string | null;
  forbidden_phrases: string | null;
  claims: string | null;
  visual_style: string | null;
  sources_summary: string | null;
  status: 'draft' | 'active';
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a PromptVersion record.
 */
export interface PromptVersion {
  id: number;
  company_id: number;
  scope: string;
  version: number;
  content: string;
  kb_checksum: string | null;
  test_score: number | null;
  test_report: string | null;
  status: 'draft' | 'active' | 'archived';
  created_at: string;
  created_by: string | null;
}

/**
 * @summary Create a new knowledge source record.
 * @param type - Source kind (website, pdf, docx, qa, social).
 * @param uri - Source locator (URL, filename or question).
 * @param extractedText - Plain text extracted from the source.
 * @param status - Extraction status (pending, ready, error).
 * @param companyId - Owning company (defaults to 1).
 * @returns The created KnowledgeSource record.
 */
export function createKnowledgeSource(
  type: KnowledgeSource['type'],
  uri: string,
  extractedText: string,
  status: KnowledgeSource['status'] = 'ready',
  companyId = 1
): KnowledgeSource {
  const result = db.prepare(`
    INSERT INTO knowledge_sources (company_id, type, uri, extracted_text, status)
    VALUES (?, ?, ?, ?, ?)
  `).run(companyId, type, uri, extractedText, status);
  return getKnowledgeSource(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a KnowledgeSource record by identifier.
 * @param id - Entity identifier.
 * @returns The requested record, or undefined if not found.
 */
export function getKnowledgeSource(id: number): KnowledgeSource | undefined {
  return (db.prepare('SELECT * FROM knowledge_sources WHERE id = ?').get(id) ?? undefined) as KnowledgeSource | undefined;
}

/**
 * @summary List knowledge sources for a company.
 * @param companyId - Owning company (defaults to 1).
 * @returns Array of KnowledgeSource records.
 */
export function listKnowledgeSources(companyId = 1): KnowledgeSource[] {
  return db.prepare('SELECT * FROM knowledge_sources WHERE company_id = ? ORDER BY id DESC').all(companyId) as KnowledgeSource[];
}

/**
 * @summary Delete a knowledge source record.
 * @param id - Entity identifier.
 */
export function deleteKnowledgeSource(id: number) {
  db.prepare('DELETE FROM knowledge_sources WHERE id = ?').run(id);
}

/**
 * @summary Update the extraction status (and optionally text) of a source.
 * @param id - Entity identifier.
 * @param status - New status.
 * @param extractedText - Optional replacement text.
 */
export function updateKnowledgeSource(id: number, status: KnowledgeSource['status'], extractedText?: string) {
  db.prepare(`
    UPDATE knowledge_sources SET
      status = ?,
      extracted_text = COALESCE(?, extracted_text)
    WHERE id = ?
  `).run(status, extractedText ?? null, id);
}

/**
 * @summary Create a new knowledge connector record.
 * @param type - Connector kind (database, gdrive, mcp).
 * @param name - Friendly display name chosen by the user.
 * @param config - Connector configuration as a JSON string.
 * @param companyId - Owning company (defaults to 1).
 * @returns The created KnowledgeConnector record.
 */
export function createKnowledgeConnector(
  type: KnowledgeConnector['type'],
  name: string,
  config: string,
  companyId = 1
): KnowledgeConnector {
  const result = db.prepare(`
    INSERT INTO knowledge_connectors (company_id, type, name, config)
    VALUES (?, ?, ?, ?)
  `).run(companyId, type, name, config);
  return getKnowledgeConnector(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a KnowledgeConnector record by identifier.
 * @param id - Entity identifier.
 * @returns The requested record, or undefined if not found.
 */
export function getKnowledgeConnector(id: number): KnowledgeConnector | undefined {
  return (db.prepare('SELECT * FROM knowledge_connectors WHERE id = ?').get(id) ?? undefined) as KnowledgeConnector | undefined;
}

/**
 * @summary List knowledge connectors for a company.
 * @param companyId - Owning company (defaults to 1).
 * @returns Array of KnowledgeConnector records.
 */
export function listKnowledgeConnectors(companyId = 1): KnowledgeConnector[] {
  return db.prepare('SELECT * FROM knowledge_connectors WHERE company_id = ? ORDER BY id DESC').all(companyId) as KnowledgeConnector[];
}

/**
 * @summary Delete a knowledge connector record.
 * @description Does NOT delete the knowledge sources it produced; callers that
 * want a full cleanup must delete sources with uri LIKE 'connector:{id}:%' first.
 * @param id - Entity identifier.
 */
export function deleteKnowledgeConnector(id: number) {
  db.prepare('DELETE FROM knowledge_connectors WHERE id = ?').run(id);
}

/**
 * @summary Update the sync status of a connector.
 * @param id - Entity identifier.
 * @param status - New status (pending, ready, error).
 * @param lastError - Optional error message; null/undefined clears the field on
 *   success so stale errors do not linger after a good sync.
 * @param lastSyncAt - Optional sync timestamp (ISO string); kept when omitted.
 */
export function updateKnowledgeConnectorStatus(
  id: number,
  status: KnowledgeConnector['status'],
  lastError?: string | null,
  lastSyncAt?: string
) {
  db.prepare(`
    UPDATE knowledge_connectors SET
      status = ?,
      last_error = ?,
      last_sync_at = COALESCE(?, last_sync_at)
    WHERE id = ?
  `).run(status, lastError ?? null, lastSyncAt ?? null, id);
}

/**
 * @summary Retrieve the BrandKnowledgeBase record for a company.
 * @param companyId - Owning company (defaults to 1).
 * @returns The KB record, or undefined if not built yet.
 */
export function getBrandKnowledgeBase(companyId = 1): BrandKnowledgeBase | undefined {
  return (db.prepare('SELECT * FROM brand_knowledge_base WHERE company_id = ?').get(companyId) ?? undefined) as BrandKnowledgeBase | undefined;
}

/**
 * @summary Upsert the BrandKnowledgeBase record for a company.
 * @param companyId - Owning company (defaults to 1).
 * @param fields - KB fields to write (all optional except as provided).
 * @returns The upserted BrandKnowledgeBase record.
 */
export function upsertBrandKnowledgeBase(
  companyId: number,
  fields: {
    identity?: string;
    audience?: string;
    tone?: string;
    differentiators?: string;
    glossary?: string;
    forbidden_phrases?: string;
    claims?: string;
    visual_style?: string;
    sources_summary?: string;
    status?: 'draft' | 'active';
  }
): BrandKnowledgeBase {
  const existing = getBrandKnowledgeBase(companyId);
  if (existing) {
    db.prepare(`
      UPDATE brand_knowledge_base SET
        identity = COALESCE(?, identity),
        audience = COALESCE(?, audience),
        tone = COALESCE(?, tone),
        differentiators = COALESCE(?, differentiators),
        glossary = COALESCE(?, glossary),
        forbidden_phrases = COALESCE(?, forbidden_phrases),
        claims = COALESCE(?, claims),
        visual_style = COALESCE(?, visual_style),
        sources_summary = COALESCE(?, sources_summary),
        status = COALESCE(?, status),
        updated_at = datetime('now')
      WHERE company_id = ?
    `).run(
      fields.identity ?? null,
      fields.audience ?? null,
      fields.tone ?? null,
      fields.differentiators ?? null,
      fields.glossary ?? null,
      fields.forbidden_phrases ?? null,
      fields.claims ?? null,
      fields.visual_style ?? null,
      fields.sources_summary ?? null,
      fields.status ?? null,
      companyId
    );
  } else {
    db.prepare(`
      INSERT INTO brand_knowledge_base
        (company_id, identity, audience, tone, differentiators, glossary, forbidden_phrases, claims, visual_style, sources_summary, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      companyId,
      fields.identity ?? null,
      fields.audience ?? null,
      fields.tone ?? null,
      fields.differentiators ?? null,
      fields.glossary ?? null,
      fields.forbidden_phrases ?? null,
      fields.claims ?? null,
      fields.visual_style ?? null,
      fields.sources_summary ?? null,
      fields.status ?? 'draft'
    );
  }
  return getBrandKnowledgeBase(companyId)!;
}

/**
 * @summary Create a new PromptVersion record.
 * @param companyId - Owning company (defaults to 1).
 * @param scope - Prompt scope (see SCOPES in prompt-factory).
 * @param version - Monotonic version number for the scope.
 * @param content - Full prompt text.
 * @param kbChecksum - Checksum of the KB used to build the prompt.
 * @param createdBy - Username that created the version.
 * @param status - Version status (draft, active, archived).
 * @returns The created PromptVersion record.
 */
export function createPromptVersion(
  companyId: number,
  scope: string,
  version: number,
  content: string,
  kbChecksum?: string,
  createdBy?: string,
  status: PromptVersion['status'] = 'draft'
): PromptVersion {
  const result = db.prepare(`
    INSERT INTO prompt_versions (company_id, scope, version, content, kb_checksum, created_by, status)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(companyId, scope, version, content, kbChecksum ?? null, createdBy ?? null, status);
  return getPromptVersion(Number(result.lastInsertRowid))!;
}

/**
 * @summary Retrieve a PromptVersion record by identifier.
 * @param id - Entity identifier.
 * @returns The requested record, or undefined if not found.
 */
export function getPromptVersion(id: number): PromptVersion | undefined {
  return (db.prepare('SELECT * FROM prompt_versions WHERE id = ?').get(id) ?? undefined) as PromptVersion | undefined;
}

/**
 * @summary List prompt versions, optionally filtered by scope.
 * @param companyId - Owning company (defaults to 1).
 * @param scope - Optional scope filter.
 * @returns Array of PromptVersion records (newest first).
 */
export function listPromptVersions(companyId = 1, scope?: string): PromptVersion[] {
  if (scope) {
    return db.prepare('SELECT * FROM prompt_versions WHERE company_id = ? AND scope = ? ORDER BY version DESC').all(companyId, scope) as PromptVersion[];
  }
  return db.prepare('SELECT * FROM prompt_versions WHERE company_id = ? ORDER BY scope, version DESC').all(companyId) as PromptVersion[];
}

/**
 * @summary Retrieve the currently active version for a scope.
 * @param companyId - Owning company (defaults to 1).
 * @param scope - Prompt scope.
 * @returns The active PromptVersion record, or undefined.
 */
export function getActivePromptVersion(companyId: number, scope: string): PromptVersion | undefined {
  return (db.prepare(
    "SELECT * FROM prompt_versions WHERE company_id = ? AND scope = ? AND status = 'active' ORDER BY version DESC LIMIT 1"
  ).get(companyId, scope) ?? undefined) as PromptVersion | undefined;
}

/**
 * @summary Update the status of a PromptVersion record.
 * @param id - Entity identifier.
 * @param status - New status.
 */
export function updatePromptVersionStatus(id: number, status: PromptVersion['status']) {
  db.prepare('UPDATE prompt_versions SET status = ? WHERE id = ?').run(status, id);
}

/**
 * @summary Shape of a FeatureOverride record (local on/off switch per feature).
 * tenant_id '' means the override is global (applies to every tenant unless
 * the tenant has its own row for the same feature).
 */
export interface FeatureOverride {
  tenant_id: string;
  feature: string;
  enabled: number;
  updated_at: string;
}

/**
 * In-memory cache of feature overrides, keyed by `${tenantId}:${feature}`.
 * Lazily loaded from the DB and invalidated on every write so resolution
 * stays synchronous and cheap for middleware hot paths.
 */
let featureOverridesCache: Map<string, boolean> | null = null;

function featureOverrideCacheKey(tenantId: string, feature: string): string {
  return `${tenantId}:${feature}`;
}

function loadFeatureOverridesCache(): Map<string, boolean> {
  if (!featureOverridesCache) {
    featureOverridesCache = new Map();
    try {
      const rows = db
        .prepare('SELECT tenant_id, feature, enabled FROM feature_overrides')
        .all() as Array<{ tenant_id: string; feature: string; enabled: number }>;
      for (const row of rows) {
        featureOverridesCache.set(featureOverrideCacheKey(row.tenant_id, row.feature), row.enabled !== 0);
      }
    } catch {
      // Table may not exist yet on a stale DB file; treat as "no overrides".
    }
  }
  return featureOverridesCache;
}

/**
 * @summary Local on/off override for a feature, if one was persisted.
 * Resolution order: the tenant-specific row wins; if the tenant has no row,
 * the global row (tenant_id '') applies; if neither exists, undefined
 * (default behavior).
 * @param feature - Feature identifier.
 * @param tenantId - Tenant scope; undefined/'' resolves the global row only
 *   (back-compat with callers that predate per-tenant overrides).
 */
export function getFeatureOverride(feature: string, tenantId?: string): boolean | undefined {
  const cache = loadFeatureOverridesCache();
  if (tenantId) {
    const scoped = cache.get(featureOverrideCacheKey(tenantId, feature));
    if (scoped !== undefined) return scoped;
  }
  return cache.get(featureOverrideCacheKey('', feature));
}

/**
 * @summary Persist a local on/off override for a feature.
 * @param feature - Feature identifier.
 * @param enabled - Desired state.
 * @param tenantId - Tenant scope; omit or pass '' for a global override.
 */
export function setFeatureOverride(feature: string, enabled: boolean, tenantId?: string): void {
  const tenant = tenantId ?? '';
  db.prepare(
    `INSERT INTO feature_overrides (tenant_id, feature, enabled, updated_at) VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(tenant_id, feature) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`
  ).run(tenant, feature, enabled ? 1 : 0);
  loadFeatureOverridesCache().set(featureOverrideCacheKey(tenant, feature), enabled);
  // CW-131.2: prender el runtime agentico garantiza caps de wallet para el
  // tenant que lo recibe (fail-closed). Un override global cubre al owner:
  // las corridas del owner usan el tenant simbolico 'default' (convencion de
  // tenant.ts, no se importa aca para evitar el ciclo de modulos).
  if (enabled && feature === 'agentic_runtime') {
    ensureTenantBudgetDefaults(tenant === '' ? 'default' : tenant);
  }
}

/**
 * @summary List all persisted feature overrides, ordered by feature name.
 */
export function listFeatureOverrides(): FeatureOverride[] {
  return db.prepare('SELECT * FROM feature_overrides ORDER BY tenant_id, feature').all() as FeatureOverride[];
}

/**
 * @summary Remove the override for a single feature (back to default behavior).
 * @param feature - Feature identifier.
 * @param tenantId - Tenant scope; omit or pass '' to clear the global row.
 */
export function deleteFeatureOverride(feature: string, tenantId?: string): void {
  const tenant = tenantId ?? '';
  db.prepare('DELETE FROM feature_overrides WHERE tenant_id = ? AND feature = ?').run(tenant, feature);
  loadFeatureOverridesCache().delete(featureOverrideCacheKey(tenant, feature));
}

/**
 * @summary Remove all feature overrides (used by tests and "restaurar defaults").
 */
export function clearFeatureOverrides(): void {
  db.prepare('DELETE FROM feature_overrides').run();
  featureOverridesCache = new Map();
}

// ============================================================================
// Runtime agentico (CW-90, slice 1) — capa de datos
// Contrato congelado: /mnt/mail/shared/contracts/ (workflow_events_v1.sql,
// glossary.md, agentic_events_v1.json). Sin logica de orquestacion (slice 2+).
// ============================================================================

/**
 * @summary Estados validos de un agent_run (cache; la fuente de verdad es workflow_events).
 */
export type AgentRunStatus =
  | 'pending'
  | 'running'
  | 'paused'
  | 'awaiting_human'
  | 'limit_exceeded'
  | 'completed'
  | 'failed'
  | 'aborted';

/**
 * @summary Presets de guardrails co-congelados (agentic_events_v1.json).
 */
export type AgentPreset = 'conservador' | 'equilibrado' | 'maxima';

/**
 * @summary Roles logicos de agente, mismos nombres en ambos runtimes (glossary).
 */
export type AgentRoleName = 'supervisor' | 'planner' | 'critic' | 'executor' | 'synthesizer';

/**
 * @summary Presupuesto de una corrida: contadores + hard caps (agentic_events_v1.json).
 */
export interface AgentRunBudget {
  llm_calls: number;
  tool_calls: number;
  tokens: number;
  steps: number;
  caps: {
    llm_calls: number;
    tool_calls: number;
    tokens: number;
    steps: number;
    latency_s: number;
  };
}

/**
 * @summary Hard caps por defecto, co-congelados en agentic_events_v1.json.
 * @returns Presupuesto nuevo con contadores en cero y caps por defecto.
 */
export function defaultRunBudget(): AgentRunBudget {
  return {
    llm_calls: 0,
    tool_calls: 0,
    tokens: 0,
    steps: 0,
    caps: { llm_calls: 12, tool_calls: 20, tokens: 60000, steps: 16, latency_s: 45 },
  };
}

/**
 * @summary Shape of a WorkflowEvent record (append-only, orden por (run_id, seq)).
 */
export interface WorkflowEvent {
  id: string;
  run_id: string;
  tenant_id: string;
  seq: number;
  type: string;
  payload_json: string;
  idempotency_key: string | null;
  created_at: string;
}

/**
 * @summary Shape of an AgentRun record.
 */
export interface AgentRun {
  id: string;
  tenant_id: string;
  goal_id: string | null;
  /** Intencion declarada de la corrida para la guarda por intencion (fase 4.4);
   * NULL = corrida sin declarar (el runtime defaultea a 'generar'). */
  intent: string | null;
  status: AgentRunStatus;
  preset: AgentPreset;
  budget_json: string;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of an LlmCall record.
 */
export interface LlmCall {
  id: string;
  run_id: string;
  tenant_id: string;
  agent_role: AgentRoleName;
  provider: string;
  model: string;
  tokens_in: number;
  tokens_out: number;
  latency_ms: number;
  cost_usd: number;
  idempotency_key: string | null;
  created_at: string;
}

/**
 * @summary Shape of an AgentRole record (registry por tenant).
 */
export interface AgentRoleRecord {
  tenant_id: string;
  role: AgentRoleName;
  config_json: string;
  enabled: number;
  preset: AgentPreset;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a WorkflowDefinition record (grafo declarativo).
 */
export interface WorkflowDefinition {
  id: number;
  name: string;
  tenant_id: string | null;
  graph_json: string;
  version: number;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Shape of a BlackboardEntry record (scratchpad por run, namespaced por tenant).
 */
export interface BlackboardEntry {
  run_id: string;
  tenant_id: string;
  key: string;
  value_json: string;
  ttl_expires_at: string | null;
  created_at: string;
}

/**
 * @summary Shape of a TenantBudget record (guardrails por tenant y dia).
 */
export interface TenantBudget {
  tenant_id: string;
  period: string;
  tokens_limit: number;
  tokens_used: number;
  usd_limit: number;
  usd_used: number;
  updated_at: string;
}

/**
 * @summary Devuelve el presupuesto de una corrida parseado.
 */
export function getRunBudget(run: AgentRun): AgentRunBudget {
  try {
    return JSON.parse(run.budget_json) as AgentRunBudget;
  } catch {
    return defaultRunBudget();
  }
}

/**
 * @summary Crea un agent_run. Idempotente: si la idempotency_key ya existe,
 * devuelve la fila existente sin duplicar.
 * @param tenantId - Tenant dueño de la corrida.
 * @param fields - goal_id, preset, presupuesto inicial y clave de idempotencia (opcionales).
 * @returns El AgentRun creado (o el existente en caso de dedup).
 */
export function createAgentRun(
  tenantId: string,
  fields: {
    goalId?: string | null;
    preset?: AgentPreset;
    budget?: AgentRunBudget;
    idempotencyKey?: string;
    /** Intencion de la corrida para la guarda por intencion (fase 4.4);
     * null/omitida = la corrida no declara intencion. */
    intent?: string | null;
  } = {}
): AgentRun {
  if (fields.idempotencyKey) {
    // CW-133: el dedup por idempotencia es POR TENANT. Sin este filtro, un
    // caller que conociera la clave de otro tenant recibiria su corrida.
    const existing = getAgentRunByIdempotencyKey(fields.idempotencyKey, tenantId);
    if (existing) return existing;
  }
  const id = crypto.randomUUID();
  try {
    db.prepare(`
      INSERT INTO agent_runs (id, tenant_id, goal_id, status, preset, budget_json, idempotency_key, intent)
      VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)
    `).run(
      id,
      tenantId,
      fields.goalId ?? null,
      fields.preset ?? 'equilibrado',
      JSON.stringify(fields.budget ?? defaultRunBudget()),
      fields.idempotencyKey ?? null,
      fields.intent ?? null
    );
  } catch (err) {
    // CW-133: la constraint UNIQUE de idempotency_key es global. Si colisiona
    // con una clave de OTRO tenant, fallar cerrado con mensaje claro en vez
    // de filtrar el error crudo de SQLite (nunca se expone la corrida ajena:
    // el lookup scoped por tenant de arriba ya la habria devuelto si fuera suya).
    if (fields.idempotencyKey && err instanceof Error && err.message.includes('idempotency_key')) {
      throw new Error(`idempotency_key '${fields.idempotencyKey}' already used by another tenant.`);
    }
    throw err;
  }
  return getAgentRun(id)!;
}

/**
 * @summary Busca un agent_run por su idempotency_key.
 * @param tenantId - Si se informa, la busqueda se acota a ese tenant (dedup
 *   por tenant, CW-133). Sin tenantId la clave es global (uso interno legacy).
 */
export function getAgentRunByIdempotencyKey(key: string, tenantId?: string): AgentRun | undefined {
  const row = tenantId
    ? db.prepare('SELECT * FROM agent_runs WHERE idempotency_key = ? AND tenant_id = ?').get(key, tenantId)
    : db.prepare('SELECT * FROM agent_runs WHERE idempotency_key = ?').get(key);
  return (row ?? undefined) as AgentRun | undefined;
}

/**
 * @summary Recupera un agent_run por id.
 */
export function getAgentRun(id: string): AgentRun | undefined {
  return (db.prepare('SELECT * FROM agent_runs WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) ?? undefined) as AgentRun | undefined;
}

/**
 * @summary Lista agent_runs de un tenant, opcionalmente filtrados por status.
 */
export function listAgentRuns(tenantId: string, status?: AgentRunStatus): AgentRun[] {
  if (status) {
    return db
      .prepare('SELECT * FROM agent_runs WHERE tenant_id = ? AND status = ? ORDER BY created_at DESC')
      .all(tenantId, status) as AgentRun[];
  }
  return db.prepare('SELECT * FROM agent_runs WHERE tenant_id = ? ORDER BY created_at DESC').all(tenantId) as AgentRun[];
}

/**
 * @summary Actualiza status (y updated_at) de un agent_run.
 */
export function updateAgentRunStatus(id: string, status: AgentRunStatus): void {
  db.prepare(
    "UPDATE agent_runs SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
  ).run(status, id);
}

/**
 * @summary Persiste el presupuesto de una corrida y toca updated_at.
 */
export function updateAgentRunBudget(id: string, budget: AgentRunBudget): void {
  db.prepare(
    "UPDATE agent_runs SET budget_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
  ).run(JSON.stringify(budget), id);
}

/**
 * @summary Agrega un evento al log append-only de una corrida.
 * La secuencia (seq) se asigna dentro de una transaccion como MAX(seq)+1 por run,
 * nunca se reutiliza. Idempotente: si la idempotency_key ya existe devuelve la
 * fila existente sin consumir seq nueva.
 * @param runId - Corrida dueña del evento.
 * @param tenantId - Tenant dueño del evento.
 * @param type - Tipo de evento (AG-UI base o agentic.* aditivo).
 * @param payload - Payload del evento (se serializa a JSON).
 * @param idempotencyKey - Clave de dedup opcional.
 * @returns El WorkflowEvent insertado (o el existente en caso de dedup).
 */
export function appendWorkflowEvent(
  runId: string,
  tenantId: string,
  type: string,
  payload: Record<string, unknown> = {},
  idempotencyKey?: string
): WorkflowEvent {
  assertRunTenantForWrite(runId, tenantId);
  const payloadJson = JSON.stringify(payload);
  assertHarnessPayloadSize(payloadJson);
  if (idempotencyKey) {
    const existing = db
      .prepare('SELECT * FROM workflow_events WHERE idempotency_key = ?')
      .get(idempotencyKey) as WorkflowEvent | undefined;
    if (existing) return existing;
  }
  const insert = db.transaction((): WorkflowEvent => {
    const { next } = db
      .prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM workflow_events WHERE run_id = ?')
      .get(runId) as { next: number };
    const id = crypto.randomUUID();
    db.prepare(
      'INSERT INTO workflow_events (id, run_id, tenant_id, seq, type, payload_json, idempotency_key) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, runId, tenantId, next, type, payloadJson, idempotencyKey ?? null);
    return db.prepare('SELECT * FROM workflow_events WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as WorkflowEvent;
  });
  return insert();
}

/**
 * @summary Verifica que una corrida pertenece a un tenant (chequeo fail-closed).
 * @description Hardening de aislamiento cross-tenant (CW-94): los getters
 * run-scoped del blackboard y del log de eventos no tomaban tenant, asi que
 * cualquier caller con un runId ajeno leia la memoria de ese run (seguridad
 * por oscuridad del UUID). Con tenantId, la lectura se niega si la corrida
 * no pertenece a ese tenant (y tambien si la corrida no existe).
 */
function runBelongsToTenant(runId: string, tenantId: string): boolean {
  const row = db.prepare('SELECT tenant_id FROM agent_runs WHERE id = ?').get(runId) as
    | { tenant_id: string }
    | undefined;
  return row !== undefined && row.tenant_id === tenantId;
}

/**
 * @summary Niego de escritura cross-tenant (CW-132, red-team): los writers
 * run-scoped reciben (runId, tenantId); si la corrida EXISTE y pertenece a
 * OTRO tenant, la escritura se rechaza (confused deputy: sin este guard, un
 * caller con el runId ajeno envenenaba el replay, la memoria o el presupuesto
 * de la victima). Corrida inexistente = fila huerfana: ilegible para
 * cualquier tenant (los getters run-scoped exigen corrida existente y
 * coincidente), asi que se permite y no rompe fixtures con ids sinteticos.
 */
function assertRunTenantForWrite(runId: string, tenantId: string): void {
  const row = db.prepare('SELECT tenant_id FROM agent_runs WHERE id = ?').get(runId) as
    | { tenant_id: string }
    | undefined;
  if (row && row.tenant_id !== tenantId) {
    throw new Error(
      `Cross-tenant write denied: corrida ${runId} pertenece al tenant '${row.tenant_id}', no a '${tenantId}'.`
    );
  }
}

/**
 * @summary Lista los eventos de una corrida ordenados por seq (replay/resume).
 * @param tenantId - Si se informa, la lista se niega ([]) cuando la corrida
 *   no pertenece a ese tenant (aislamiento cross-tenant, CW-94).
 */
export function listWorkflowEvents(runId: string, tenantId?: string): WorkflowEvent[] {
  if (tenantId && !runBelongsToTenant(runId, tenantId)) return [];
  return db.prepare('SELECT * FROM workflow_events WHERE run_id = ? ORDER BY seq ASC').all(runId) as WorkflowEvent[];
}

/**
 * @summary Recupera un WorkflowEvent por id.
 */
export function getWorkflowEvent(id: string): WorkflowEvent | undefined {
  return (db.prepare('SELECT * FROM workflow_events WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) ?? undefined) as
    | WorkflowEvent
    | undefined;
}

/**
 * @summary Registra una llamada LLM y actualiza los contadores del presupuesto
 * de la corrida en la misma transaccion. Idempotente por idempotency_key: si la
 * clave ya existe devuelve la fila existente sin volver a contar.
 * @param fields - Datos de la llamada (run, tenant, rol, provider, modelo, tokens, etc).
 * @returns El LlmCall insertado (o el existente en caso de dedup).
 */
export function recordLlmCall(fields: {
  runId: string;
  tenantId: string;
  agentRole: AgentRoleName;
  provider: string;
  model: string;
  tokensIn?: number;
  tokensOut?: number;
  latencyMs?: number;
  costUsd?: number;
  idempotencyKey?: string;
}): LlmCall {
  assertRunTenantForWrite(fields.runId, fields.tenantId);
  if (fields.idempotencyKey) {
    const existing = db
      .prepare('SELECT * FROM llm_calls WHERE idempotency_key = ?')
      .get(fields.idempotencyKey) as LlmCall | undefined;
    if (existing) return existing;
  }
  const insert = db.transaction((): LlmCall => {
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO llm_calls (id, run_id, tenant_id, agent_role, provider, model, tokens_in, tokens_out, latency_ms, cost_usd, idempotency_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      fields.runId,
      fields.tenantId,
      fields.agentRole,
      fields.provider,
      fields.model,
      fields.tokensIn ?? 0,
      fields.tokensOut ?? 0,
      fields.latencyMs ?? 0,
      fields.costUsd ?? 0,
      fields.idempotencyKey ?? null
    );
    const run = getAgentRun(fields.runId);
    if (run) {
      const budget = getRunBudget(run);
      budget.llm_calls += 1;
      budget.tokens += (fields.tokensIn ?? 0) + (fields.tokensOut ?? 0);
      db.prepare(
        "UPDATE agent_runs SET budget_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
      ).run(JSON.stringify(budget), fields.runId);
    }
    return db.prepare('SELECT * FROM llm_calls WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as LlmCall;
  });
  return insert();
}

/**
 * @summary Lista las llamadas LLM de una corrida (mas recientes al final).
 */
export function listLlmCalls(runId: string): LlmCall[] {
  return db.prepare('SELECT * FROM llm_calls WHERE run_id = ? ORDER BY created_at ASC, rowid ASC').all(runId) as LlmCall[];
}

/**
 * @summary Da de alta (o reemplaza la config de) un rol agentico para un tenant.
 */
export function upsertAgentRole(
  tenantId: string,
  role: AgentRoleName,
  config: Record<string, unknown> = {},
  fields: { preset?: AgentPreset; enabled?: boolean } = {}
): AgentRoleRecord {
  db.prepare(`
    INSERT INTO agent_roles (tenant_id, role, config_json, enabled, preset)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id, role) DO UPDATE SET
      config_json = excluded.config_json,
      enabled = excluded.enabled,
      preset = excluded.preset,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  `).run(tenantId, role, JSON.stringify(config), fields.enabled === false ? 0 : 1, fields.preset ?? 'equilibrado');
  return getAgentRole(tenantId, role)!;
}

/**
 * @summary Recupera la config de un rol para un tenant.
 */
export function getAgentRole(tenantId: string, role: AgentRoleName): AgentRoleRecord | undefined {
  return (
    (db.prepare('SELECT * FROM agent_roles WHERE tenant_id = ? AND role = ?').get(tenantId, role) ?? undefined) as
      | AgentRoleRecord
      | undefined
  );
}

/**
 * @summary Lista los roles agenticos de un tenant.
 */
export function listAgentRoles(tenantId: string): AgentRoleRecord[] {
  return db.prepare('SELECT * FROM agent_roles WHERE tenant_id = ? ORDER BY role ASC').all(tenantId) as AgentRoleRecord[];
}

/**
 * @summary Habilita o deshabilita un rol de un tenant.
 */
export function setAgentRoleEnabled(tenantId: string, role: AgentRoleName, enabled: boolean): void {
  db.prepare(
    "UPDATE agent_roles SET enabled = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id = ? AND role = ?"
  ).run(enabled ? 1 : 0, tenantId, role);
}

/**
 * @summary Elimina un rol de un tenant.
 */
export function deleteAgentRole(tenantId: string, role: AgentRoleName): void {
  db.prepare('DELETE FROM agent_roles WHERE tenant_id = ? AND role = ?').run(tenantId, role);
}

/**
 * @summary Crea una definicion declarativa de workflow (grafo).
 * @param fields - Nombre, tenant (NULL = default del sistema), grafo y version.
 * @returns La WorkflowDefinition creada.
 */
export function createWorkflowDefinition(fields: {
  name: string;
  tenantId?: string | null;
  graph: Record<string, unknown>;
  version?: number;
}): WorkflowDefinition {
  const result = db
    .prepare('INSERT INTO workflow_definitions (name, tenant_id, graph_json, version) VALUES (?, ?, ?, ?)')
    .run(fields.name, fields.tenantId ?? null, JSON.stringify(fields.graph), fields.version ?? 1);
  return getWorkflowDefinition(Number(result.lastInsertRowid))!;
}

/**
 * @summary Recupera una WorkflowDefinition por id.
 */
export function getWorkflowDefinition(id: number): WorkflowDefinition | undefined {
  return (db.prepare('SELECT * FROM workflow_definitions WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) ?? undefined) as
    | WorkflowDefinition
    | undefined;
}

/**
 * @summary Recupera la definicion vigente de un nombre: la del tenant si existe,
 * si no la default del sistema (tenant_id NULL).
 */
export function getWorkflowDefinitionByName(name: string, tenantId?: string | null): WorkflowDefinition | undefined {
  if (tenantId) {
    const tenantDef = (
      db
        .prepare(
          'SELECT * FROM workflow_definitions WHERE name = ? AND tenant_id = ? ORDER BY version DESC LIMIT 1'
        )
        .get(name, tenantId) ?? undefined
    ) as WorkflowDefinition | undefined;
    if (tenantDef) return tenantDef;
  }
  return (
    (db
      .prepare('SELECT * FROM workflow_definitions WHERE name = ? AND tenant_id IS NULL ORDER BY version DESC LIMIT 1')
      .get(name) ?? undefined) as WorkflowDefinition | undefined
  );
}

/**
 * @summary Lista definiciones de workflows (las de un tenant + las defaults del sistema).
 */
export function listWorkflowDefinitions(tenantId?: string | null): WorkflowDefinition[] {
  if (tenantId) {
    return db
      .prepare(
        'SELECT * FROM workflow_definitions WHERE tenant_id = ? OR tenant_id IS NULL ORDER BY name ASC, version DESC'
      )
      .all(tenantId) as WorkflowDefinition[];
  }
  return db.prepare('SELECT * FROM workflow_definitions ORDER BY name ASC, version DESC').all() as WorkflowDefinition[];
}

/**
 * @summary Actualiza el grafo y/o la version de una definicion.
 */
export function updateWorkflowDefinition(
  id: number,
  fields: { graph?: Record<string, unknown>; version?: number }
): void {
  db.prepare(
    "UPDATE workflow_definitions SET graph_json = COALESCE(?, graph_json), version = COALESCE(?, version), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
  ).run(fields.graph ? JSON.stringify(fields.graph) : null, fields.version ?? null, id);
}

/**
 * @summary Devuelve true si la entrada del blackboard no expiro (TTL).
 */
function blackboardEntryAlive(entry: BlackboardEntry): boolean {
  if (!entry.ttl_expires_at) return true;
  return entry.ttl_expires_at > new Date().toISOString();
}

/**
 * @summary Tope de bytes por payload serializado en el harness (anti-DoS,
 * CW-133). Cubre blackboard, workflow events y artefactos de nodo.
 */
export const MAX_HARNESS_PAYLOAD_BYTES = 256 * 1024;

function assertHarnessPayloadSize(serialized: string): void {
  if (serialized.length > MAX_HARNESS_PAYLOAD_BYTES) {
    throw new Error(
      `Harness payload exceeds ${MAX_HARNESS_PAYLOAD_BYTES} bytes (${serialized.length}); rechazado (anti-DoS).`
    );
  }
}

/**
 * @summary Escribe (o pisa) una entrada del blackboard de una corrida.
 * @param runId - Corrida dueña de la entrada.
 * @param tenantId - Tenant dueño (namespace).
 * @param key - Clave de la entrada.
 * @param value - Valor (se serializa a JSON).
 * @param ttlSeconds - TTL opcional en segundos; expira despues de ese plazo.
 */
export function setBlackboardEntry(
  runId: string,
  tenantId: string,
  key: string,
  value: unknown,
  ttlSeconds?: number
): void {
  assertRunTenantForWrite(runId, tenantId);
  const valueJson = JSON.stringify(value);
  assertHarnessPayloadSize(valueJson);
  const ttl = ttlSeconds && ttlSeconds > 0 ? new Date(Date.now() + ttlSeconds * 1000).toISOString() : null;
  db.prepare(`
    INSERT INTO blackboard_entries (run_id, tenant_id, key, value_json, ttl_expires_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(run_id, key) DO UPDATE SET
      value_json = excluded.value_json,
      ttl_expires_at = excluded.ttl_expires_at,
      created_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  `).run(runId, tenantId, key, valueJson, ttl);
}

/**
 * @summary Lee una entrada del blackboard; devuelve undefined si no existe o expiro.
 * @param tenantId - Si se informa, la lectura se niega (undefined) cuando la
 *   corrida no pertenece a ese tenant (aislamiento cross-tenant, CW-94).
 */
export function getBlackboardEntry(runId: string, key: string, tenantId?: string): BlackboardEntry | undefined {
  if (tenantId && !runBelongsToTenant(runId, tenantId)) return undefined;
  const entry = (
    (db.prepare('SELECT * FROM blackboard_entries WHERE run_id = ? AND key = ?').get(runId, key) ?? undefined) as
      | BlackboardEntry
      | undefined
  );
  if (!entry || !blackboardEntryAlive(entry)) return undefined;
  return entry;
}

/**
 * @summary Lista las entradas vivas del blackboard de una corrida.
 * @param tenantId - Si se informa, la lista se niega ([]) cuando la corrida
 *   no pertenece a ese tenant (aislamiento cross-tenant, CW-94).
 */
export function listBlackboardEntries(runId: string, tenantId?: string): BlackboardEntry[] {
  if (tenantId && !runBelongsToTenant(runId, tenantId)) return [];
  const rows = db.prepare('SELECT * FROM blackboard_entries WHERE run_id = ? ORDER BY key ASC').all(runId) as BlackboardEntry[];
  return rows.filter(blackboardEntryAlive);
}

/**
 * @summary Elimina una entrada del blackboard.
 */
export function deleteBlackboardEntry(runId: string, key: string): void {
  db.prepare('DELETE FROM blackboard_entries WHERE run_id = ? AND key = ?').run(runId, key);
}

/**
 * @summary Shape of a ApprovalMemory record.
 */
export interface ApprovalMemory {
  id: string;
  tenant_id: string;
  run_id: string;
  node_id: string;
  decision: string;
  reason: string | null;
  created_at: string;
}

/**
 * @summary Registra una decision humana sobre un artefacto (memoria episodica, CW-91 slice 4).
 * @description Se escribe al aprobar/rechazar un gate HITL o al editar un artefacto
 * a mano; alimenta el few-shot que recibe el executor del writer.
 */
export function recordApprovalMemory(fields: {
  tenantId: string;
  runId: string;
  nodeId: string;
  decision: 'approved' | 'rejected' | 'edited';
  reason?: string;
}): ApprovalMemory {
  assertRunTenantForWrite(fields.runId, fields.tenantId);
  const id = crypto.randomUUID();
  db.prepare(`
    INSERT INTO approval_memory (id, tenant_id, run_id, node_id, decision, reason)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, fields.tenantId, fields.runId, fields.nodeId, fields.decision, fields.reason ?? null);
  return db.prepare('SELECT * FROM approval_memory WHERE id = ? AND (? IS NULL OR tenant_id = ?)').get(id, scopeTid(), scopeTid()) as ApprovalMemory;
}

/**
 * @summary Lista las decisiones humanas mas recientes de un tenant (ascendente por fecha).
 * @param tenantId - Tenant dueño de las decisiones.
 * @param limit - Maximo de filas (las mas recientes).
 */
export function listApprovalMemory(tenantId: string, limit = 10): ApprovalMemory[] {
  return db
    .prepare(
      `SELECT * FROM (
         SELECT *, rowid AS am_rowid FROM approval_memory WHERE tenant_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
       ) ORDER BY created_at ASC, am_rowid ASC`
    )
    .all(tenantId, limit) as ApprovalMemory[];
}

/**
 * @summary Periodo (dia UTC, YYYY-MM-DD) para los guardrails por tenant.
 */
export function currentBudgetPeriod(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * @summary Caps diarios por defecto del wallet de tenant (CW-131.2): tope de
 * tokens y USD que recibe un tenant al prender el runtime agentico cuando no
 * tiene fila de tenant_budgets para el periodo. Sin fila, los chequeos de
 * presupuesto no aplican (0/0 = sin tope); al activar el runtime se garantiza
 * un tope conocido (fail-closed) en vez de gasto ilimitado.
 */
export const DEFAULT_TENANT_BUDGET_CAPS = { tokens: 1_000_000, usd: 5 } as const;

/**
 * @summary Garantiza que un tenant tenga fila de tenant_budgets para el
 * periodo con los caps default (CW-131.2). No pisa una fila existente: si el
 * tenant ya tiene presupuesto configurado (o ya consumio), se respeta.
 * @param tenantId - Tenant a asegurar.
 * @param period - Periodo (default: hoy UTC).
 * @returns La fila vigente (existente o recien creada).
 */
export function ensureTenantBudgetDefaults(tenantId: string, period?: string): TenantBudget {
  const p = period ?? currentBudgetPeriod();
  const existing = getTenantBudget(tenantId, p);
  if (existing) return existing;
  db.prepare(
    'INSERT INTO tenant_budgets (tenant_id, period, tokens_limit, usd_limit, tokens_used, usd_used) VALUES (?, ?, ?, ?, 0, 0)'
  ).run(tenantId, p, DEFAULT_TENANT_BUDGET_CAPS.tokens, DEFAULT_TENANT_BUDGET_CAPS.usd);
  return getTenantBudget(tenantId, p)!;
}

/**
 * @summary Recupera el presupuesto de un tenant para un periodo (default: hoy UTC).
 */
export function getTenantBudget(tenantId: string, period?: string): TenantBudget | undefined {
  const p = period ?? currentBudgetPeriod();
  return (
    (db.prepare('SELECT * FROM tenant_budgets WHERE tenant_id = ? AND period = ?').get(tenantId, p) ?? undefined) as
      | TenantBudget
      | undefined
  );
}

/**
 * @summary Crea o actualiza los limites del presupuesto de un tenant para un periodo.
 */
export function setTenantBudgetLimits(
  tenantId: string,
  fields: { tokensLimit?: number; usdLimit?: number },
  period?: string
): TenantBudget {
  const p = period ?? currentBudgetPeriod();
  const existing = getTenantBudget(tenantId, p);
  if (existing) {
    db.prepare(
      "UPDATE tenant_budgets SET tokens_limit = COALESCE(?, tokens_limit), usd_limit = COALESCE(?, usd_limit), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id = ? AND period = ?"
    ).run(fields.tokensLimit ?? null, fields.usdLimit ?? null, tenantId, p);
  } else {
    db.prepare('INSERT INTO tenant_budgets (tenant_id, period, tokens_limit, usd_limit) VALUES (?, ?, ?, ?)').run(
      tenantId,
      p,
      fields.tokensLimit ?? 0,
      fields.usdLimit ?? 0
    );
  }
  return getTenantBudget(tenantId, p)!;
}

/**
 * @summary Resultado de chequear/consumir presupuesto de tenant.
 */
export interface TenantBudgetCheck {
  allowed: boolean;
  tokens_used: number;
  tokens_limit: number;
  usd_used: number;
  usd_limit: number;
}

/**
 * @summary Chequea (sin consumir) si un tenant tiene presupuesto disponible.
 */
export function checkTenantBudget(
  tenantId: string,
  needed: { tokens?: number; usd?: number },
  period?: string
): TenantBudgetCheck {
  const row = getTenantBudget(tenantId, period);
  const tokensUsed = row?.tokens_used ?? 0;
  const tokensLimit = row?.tokens_limit ?? 0;
  const usdUsed = row?.usd_used ?? 0;
  const usdLimit = row?.usd_limit ?? 0;
  const allowed =
    tokensUsed + (needed.tokens ?? 0) <= tokensLimit && usdUsed + (needed.usd ?? 0) <= usdLimit;
  return { allowed, tokens_used: tokensUsed, tokens_limit: tokensLimit, usd_used: usdUsed, usd_limit: usdLimit };
}

/**
 * @summary Consume presupuesto de un tenant para un periodo (default: hoy UTC).
 * Si el consumo excederia algun limite, no consume nada y devuelve allowed=false.
 * @param tenantId - Tenant dueño del presupuesto.
 * @param amount - Tokens y/o USD a consumir.
 * @param period - Periodo YYYY-MM-DD (default: hoy UTC).
 * @returns Estado del presupuesto tras el consumo (o sin consumo si no cupo).
 */
export function consumeTenantBudget(
  tenantId: string,
  amount: { tokens?: number; usd?: number },
  period?: string
): TenantBudgetCheck {
  const p = period ?? currentBudgetPeriod();
  const consume = db.transaction((): TenantBudgetCheck => {
    const before = checkTenantBudget(tenantId, amount, p);
    if (!before.allowed) return before;
    db.prepare(
      "UPDATE tenant_budgets SET tokens_used = tokens_used + ?, usd_used = usd_used + ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id = ? AND period = ?"
    ).run(amount.tokens ?? 0, amount.usd ?? 0, tenantId, p);
    return checkTenantBudget(tenantId, { tokens: 0, usd: 0 }, p);
  });
  return consume();
}

/**
 * @summary Resetea los contadores usados de un tenant para un periodo (default: hoy UTC).
 */
export function resetTenantBudget(tenantId: string, period?: string): void {
  const p = period ?? currentBudgetPeriod();
  db.prepare(
    "UPDATE tenant_budgets SET tokens_used = 0, usd_used = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id = ? AND period = ?"
  ).run(tenantId, p);
}

// Wire the local override store into the license resolver (see license.ts).
// The provider is synchronous: resolution must stay cheap for middleware.
setFeatureOverrideProvider((feature: string) => getFeatureOverride(feature));

// === Mailing webhook events (Reteia Mailing inbound, CW-166) ===

db.exec(`
  CREATE TABLE IF NOT EXISTS mailing_webhook_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL,
    email TEXT,
    campaign_id TEXT,
    campaign_name TEXT,
    reason TEXT,
    ts_event INTEGER,
    raw_json TEXT,
    received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_mailing_webhook_events_received ON mailing_webhook_events(received_at);
`);

export interface MailingWebhookEventRow {
  id: number;
  event_id: string;
  type: string;
  email: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  reason: string | null;
  ts_event: number | null;
  raw_json: string | null;
  received_at: string;
}

/**
 * @summary Persist an inbound mailing webhook event. Idempotent by event_id:
 * a repeated event id is ignored (INSERT OR IGNORE) and reported as duplicate.
 * @param fields - Event data (event_id is the provider's dedupe key).
 * @returns True when the event was stored, false when it was already seen.
 */
export function recordMailingWebhookEvent(fields: {
  eventId: string;
  type: string;
  email?: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  reason?: string | null;
  tsEvent?: number | null;
  rawJson?: string | null;
}): boolean {
  const res = db.prepare(`
    INSERT OR IGNORE INTO mailing_webhook_events
      (event_id, type, email, campaign_id, campaign_name, reason, ts_event, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fields.eventId,
    fields.type,
    fields.email ?? null,
    fields.campaignId ?? null,
    fields.campaignName ?? null,
    fields.reason ?? null,
    fields.tsEvent ?? null,
    fields.rawJson ?? null,
  );
  return res.changes > 0;
}

/**
 * @summary Recent inbound mailing webhook events, newest first.
 * @param limit - Maximum number of events (default 100).
 */
export function getRecentMailingWebhookEvents(limit = 100): MailingWebhookEventRow[] {
  return db.prepare('SELECT * FROM mailing_webhook_events ORDER BY id DESC LIMIT ?').all(limit) as MailingWebhookEventRow[];
}

/* graphrag migration (CW-197, SOTA course fase 2): knowledge graph over the
   brand knowledge base. tenant_id on every row + every query (absolute
   isolation); see src/graphrag.ts for extraction/search logic. */

db.exec(`
  CREATE TABLE IF NOT EXISTS graphrag_nodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'otro',
    name TEXT NOT NULL,
    attrs_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_graphrag_nodes_tenant_name ON graphrag_nodes(tenant_id, name);
  CREATE TABLE IF NOT EXISTS graphrag_edges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,
    src_node INTEGER NOT NULL,
    dst_node INTEGER NOT NULL,
    relation TEXT NOT NULL,
    weight INTEGER NOT NULL DEFAULT 1,
    provenance_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_graphrag_edges_tenant_src ON graphrag_edges(tenant_id, src_node);
  CREATE INDEX IF NOT EXISTS idx_graphrag_edges_tenant_dst ON graphrag_edges(tenant_id, dst_node);
`);

export interface GraphragNodeRow {
  id: number;
  tenant_id: string;
  kind: string;
  name: string;
  attrs_json: string | null;
  created_at: string;
}

export interface GraphragEdgeRow {
  id: number;
  tenant_id: string;
  src_node: number;
  dst_node: number;
  relation: string;
  weight: number;
  provenance_json: string | null;
  created_at: string;
}

/**
 * @summary Nodes of one tenant (tenantId null = owner sees all tenants).
 */
export function listGraphragNodes(tenantId: string | null, limit = 1000): GraphragNodeRow[] {
  if (tenantId === null) {
    return db.prepare('SELECT * FROM graphrag_nodes ORDER BY id LIMIT ?').all(limit) as GraphragNodeRow[];
  }
  return db.prepare('SELECT * FROM graphrag_nodes WHERE tenant_id = ? ORDER BY id LIMIT ?').all(tenantId, limit) as GraphragNodeRow[];
}

/**
 * @summary Edges of one tenant (tenantId null = owner sees all tenants).
 */
export function listGraphragEdges(tenantId: string | null, limit = 2000): GraphragEdgeRow[] {
  if (tenantId === null) {
    return db.prepare('SELECT * FROM graphrag_edges ORDER BY id LIMIT ?').all(limit) as GraphragEdgeRow[];
  }
  return db.prepare('SELECT * FROM graphrag_edges WHERE tenant_id = ? ORDER BY id LIMIT ?').all(tenantId, limit) as GraphragEdgeRow[];
}

/**
 * @summary Node/edge counts for the graph status card.
 */
export function graphragCounts(tenantId: string | null): { nodes: number; edges: number } {
  const nodes = tenantId === null
    ? (db.prepare('SELECT COUNT(*) AS n FROM graphrag_nodes').get() as { n: number }).n
    : (db.prepare('SELECT COUNT(*) AS n FROM graphrag_nodes WHERE tenant_id = ?').get(tenantId) as { n: number }).n;
  const edges = tenantId === null
    ? (db.prepare('SELECT COUNT(*) AS n FROM graphrag_edges').get() as { n: number }).n
    : (db.prepare('SELECT COUNT(*) AS n FROM graphrag_edges WHERE tenant_id = ?').get(tenantId) as { n: number }).n;
  return { nodes, edges };
}

/**
 * @summary Insert a graph node; returns the new row id.
 */
export function insertGraphragNode(tenantId: string, kind: string, name: string, attrsJson: string | null): number {
  const res = db.prepare('INSERT INTO graphrag_nodes (tenant_id, kind, name, attrs_json) VALUES (?, ?, ?, ?)').run(tenantId, kind, name, attrsJson);
  return Number(res.lastInsertRowid);
}

/**
 * @summary Exact (tenant, src, dst, relation) edge lookup for upserts.
 */
export function findGraphragEdge(tenantId: string, srcNode: number, dstNode: number, relation: string): GraphragEdgeRow | undefined {
  return (db.prepare('SELECT * FROM graphrag_edges WHERE tenant_id = ? AND src_node = ? AND dst_node = ? AND relation = ?').get(tenantId, srcNode, dstNode, relation) ?? undefined) as GraphragEdgeRow | undefined;
}

/**
 * @summary Insert a graph edge; returns the new row id.
 */
export function insertGraphragEdge(tenantId: string, srcNode: number, dstNode: number, relation: string, weight: number, provenanceJson: string | null): number {
  const res = db.prepare('INSERT INTO graphrag_edges (tenant_id, src_node, dst_node, relation, weight, provenance_json) VALUES (?, ?, ?, ?, ?, ?)').run(tenantId, srcNode, dstNode, relation, weight, provenanceJson);
  return Number(res.lastInsertRowid);
}

/**
 * @summary Set the absolute weight of an edge (used to bump on re-ingest).
 */
export function updateGraphragEdgeWeight(id: number, weight: number): void {
  db.prepare('UPDATE graphrag_edges SET weight = ? WHERE id = ?').run(weight, id);
}

/* evals migration (CW-198, SOTA course fase 2): golden set + LLM judge for
   generation quality. tenant_id on every row + every query (absolute
   isolation); types and CRUD live in src/evals-store.ts (explicit db
   param, jobs.ts style). */
db.exec(`
  CREATE TABLE IF NOT EXISTS evals_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    brief TEXT NOT NULL,
    expectations_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_evals_cases_tenant_channel ON evals_cases(tenant_id, channel);
  CREATE INDEX IF NOT EXISTS idx_evals_cases_tenant_created ON evals_cases(tenant_id, created_at);
  CREATE TABLE IF NOT EXISTS evals_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
    tenant_id TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT 'unknown',
    score REAL NOT NULL DEFAULT 0,
    verdict TEXT NOT NULL DEFAULT 'FAIL',
    judge_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_evals_runs_tenant_case ON evals_runs(tenant_id, case_id);
  CREATE INDEX IF NOT EXISTS idx_evals_runs_tenant_created ON evals_runs(tenant_id, created_at);
`);
