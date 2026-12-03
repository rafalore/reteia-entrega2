/**
 * @file security-log.ts
 * @brief Forensic security event log (OWASP LLM guardrail #6): JSONL with
 * hashed PII, redacted snippets and rotation.
 *
 * @description
 * Every security-relevant event (prompt-injection refusal, oversize input,
 * rate-limit rejection) is appended as one JSON line to
 * `data/security.log`. Privacy rules:
 *   - The client IP is NEVER stored in clear: it is hashed (SHA-256) with a
 *     per-day salt kept in `data/.sec-log-salt`, so same-day correlation is
 *     possible but the log carries no usable PII.
 *   - The payload snippet (max 200 chars) is redacted: emails and phone-like
 *     digit runs are replaced before writing.
 *   - Rotation: when the file passes 5 MB it is renamed to `security.log.1`;
 *     a `.1` file older than 90 days is deleted on open.
 *
 * Writes are fire-and-forget (void promise): logging must never block or
 * break the chat pipeline.
 *
 * Related files:
 *   - `orchestrator.ts`: logs injection refusals and oversize messages.
 *   - `server.ts`: logs per-IP rate-limit rejections.
 */

import { createHash } from 'node:crypto';
import { appendFile, mkdir, rename, stat, writeFile, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const SECURITY_LOG_PATH = join('data', 'security.log');
const ROTATED_PATH = join('data', 'security.log.1');
const SALT_PATH = join('data', '.sec-log-salt');
const MAX_BYTES = 5 * 1024 * 1024;
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const SNIPPET_MAX = 200;

let logPath = SECURITY_LOG_PATH;
let rotatedPath = ROTATED_PATH;
let saltPath = SALT_PATH;

export type SecurityEventType =
  | 'prompt_injection'
  | 'prompt_injection_multi'
  | 'session_poisoned'
  | 'prompt_leak_canary'
  | 'output_leak'
  | 'rag_poisoning_blocked'
  | 'rag_poisoning_querytime'
  | 'session_anomaly'
  | 'paraphrase_denied'
  | 'session_limit'
  | 'guard_second_verdict_unreachable'
  | 'guard_semantic_audit'
  | 'oversize_input'
  | 'rate_limited'
  | 'admin_auth_failure';

export interface SecurityEvent {
  type: SecurityEventType;
  ip?: string | undefined;
  sessionId?: string | undefined;
  snippet?: string | undefined;
}

let salt: string | null = null;

function dayStamp(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * Load (or lazily create) the daily salt. Persisted so service restarts keep
 * correlating the same day's events; a new day gets a fresh salt.
 */
async function dailySalt(now = Date.now()): Promise<string> {
  if (salt !== null) {
    const [stamp] = salt.split('.');
    if (stamp === dayStamp(now)) return salt;
  }
  try {
    const stored = (await readFile(saltPath, 'utf8')).trim();
    const [stamp, secret] = stored.split('.');
    if (stamp === dayStamp(now) && secret) {
      salt = stored;
      return stored;
    }
  } catch {
    /* first run or unreadable — generate below */
  }
  const secret = createHash('sha256').update(`${now}-${Math.random()}`).digest('hex').slice(0, 24);
  const fresh = `${dayStamp(now)}.${secret}`;
  try {
    await mkdir(dirname(saltPath), { recursive: true });
    await writeFile(saltPath, fresh, { mode: 0o600 });
  } catch {
    /* non-fatal: in-memory salt still works for this process */
  }
  salt = fresh;
  return fresh;
}

/** SHA-256 of the IP with the daily salt; empty/unknown IPs stay empty. */
export async function hashIp(ip: string | undefined, now = Date.now()): Promise<string> {
  const clean = (ip || '').trim();
  if (!clean || clean === 'unknown') return '';
  const secret = await dailySalt(now);
  return createHash('sha256').update(`${secret}:${clean}`).digest('hex').slice(0, 32);
}

/** Redact emails and phone-like digit runs; cap length. */
export function redactSnippet(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .slice(0, SNIPPET_MAX)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, '[phone]');
}

async function rotateIfNeeded(): Promise<void> {
  try {
    const info = await stat(logPath);
    if (info.size < MAX_BYTES) return;
    await rename(logPath, rotatedPath);
  } catch {
    /* missing file is fine */
  }
  try {
    const rotated = await stat(rotatedPath);
    if (Date.now() - rotated.mtimeMs > RETENTION_MS) {
      const { unlink } = await import('node:fs/promises');
      await unlink(rotatedPath);
    }
  } catch {
    /* no rotated file */
  }
}

/**
 * logSecurityEvent - Append one forensic event line. Never throws.
 */
export async function logSecurityEvent(event: SecurityEvent): Promise<void> {
  try {
    await rotateIfNeeded();
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      type: event.type,
      ip_hash: await hashIp(event.ip),
      session: event.sessionId ? event.sessionId.slice(0, 64) : '',
      snippet: redactSnippet(event.snippet),
    });
    await mkdir(dirname(logPath), { recursive: true });
    await appendFile(logPath, line + '\n', { mode: 0o600 });
  } catch (err) {
    console.warn('[security-log] failed to write event:', (err as Error).message);
  }
}

/** Exposed for tests only. */
export function __resetSecurityLogSaltForTest(): void {
  salt = null;
}

/** Exposed for tests only: redirect log/salt paths into a temp directory. */
export function __setSecurityLogPathsForTest(dir: string): void {
  logPath = join(dir, 'security.log');
  rotatedPath = join(dir, 'security.log.1');
  saltPath = join(dir, '.sec-log-salt');
  salt = null;
}
