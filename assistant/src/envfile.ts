/**
 * @file envfile.ts
 * @brief Read/upsert helpers for the assistant `.env` file (F2 /admin/ai UI).
 *
 * @description
 * The whole service is configured through the environment (see config.ts), and
 * the admin UI persists its changes back to `assistant/.env` so the systemd
 * unit (`EnvironmentFile=.env`) picks them up on the next restart. The helpers
 * here keep the file byte-stable for everything they do not own: comments,
 * blank lines and unknown keys are preserved exactly (raw line kept), and
 * upserts rewrite the value of an existing key IN PLACE (no duplicates) or
 * append at the end. Writes are atomic (tmp file + rename) and keep the
 * previous file mode, so the 0600 perms of the real `.env` survive.
 *
 * Deleting a key is deliberately not supported: the env contract treats an
 * empty value as unset for every bool/str reader, so "delete" = write ''.
 *
 * Every function takes an explicit path so tests can work on temp files; the
 * routes use `resolveEnvPath()` which honours `ASSISTANT_ENV_FILE` and falls
 * back to `assistant/.env` next to this module (robust regardless of the
 * process working directory).
 *
 * Related files:
 *   - `config.ts`: the env contract these helpers persist.
 *   - `admin-ui.ts`: every save button funnels through `setEnvAndPersist()`.
 */

import { existsSync, readFileSync, renameSync, statSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

/** One parsed line of the env file. `key` is null for comments/blanks/unknown lines. */
export interface EnvEntry {
  key: string | null;
  value: string;
  /** The original line, preserved verbatim for non KEY=VALUE lines. */
  raw: string;
}

/** Default env file path: assistant/.env (one level up from src/). */
export function defaultEnvPath(): string {
  return join(import.meta.dir, '..', '.env');
}

/**
 * resolveEnvPath - Path the admin routes persist to. `ASSISTANT_ENV_FILE`
 * overrides (tests point it at a temp file); otherwise `assistant/.env`.
 */
export function resolveEnvPath(): string {
  return process.env.ASSISTANT_ENV_FILE || defaultEnvPath();
}

/**
 * parseEnvText - Parse env file content into an ordered entry list.
 * Supports `KEY=value`, optional `export ` prefix, optional double/single
 * quoting, and full-line comments (`#`). Lines without `=` are preserved
 * verbatim with `key: null`.
 */
export function parseEnvText(text: string): EnvEntry[] {
  const lines = text.split('\n');
  // A trailing newline is a terminator, not a blank line — drop the phantom.
  if (lines.length > 1 && lines[lines.length - 1] === '' && text.endsWith('\n')) lines.pop();
  // True when a double-quoted value is closed at the end of the string.
  const closed = (s: string) => s.length > 1 && /(^|[^\\])"$/.test(s);
  const entries: EnvEntry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      entries.push({ key: null, value: '', raw: line });
      continue;
    }
    let body = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eq = body.indexOf('=');
    if (eq <= 0 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(body.slice(0, eq).trim())) {
      entries.push({ key: null, value: '', raw: line });
      continue;
    }
    let value = body.slice(eq + 1).trim();
    // Double-quoted values may span multiple lines (dotenv format) — used for
    // ASSISTANT_MASTER_PROMPT. Consume lines until the closing quote.
    if (value.startsWith('"') && !closed(value)) {
      while (i + 1 < lines.length && !closed(value)) {
        value += '\n' + lines[++i];
      }
    }
    if (closed(value) && value.startsWith('"')) {
      // Unescape \" and \\ (dotenv-style double-quoted value).
      value = value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    } else if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
      value = value.slice(1, -1);
    }
    entries.push({ key: body.slice(0, eq).trim(), value, raw: line });
  }
  return entries;
}

/** readEnvFile - Parse the file at `path` (missing file → empty list). */
export function readEnvFile(path: string): EnvEntry[] {
  if (!existsSync(path)) return [];
  return parseEnvText(readFileSync(path, 'utf8'));
}

/** Serialize one value; quote when it could break KEY=value parsing. */
function serializeValue(value: string): string {
  if (/[\s#'"$]/.test(value)) return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  return value;
}

/**
 * upsertEnv - Set `key=value`, replacing the FIRST existing entry in place.
 * Later duplicate entries of the same key (should not exist, but be safe) are
 * dropped; a new key is appended at the end. Never produces duplicates.
 */
export function upsertEnv(entries: EnvEntry[], key: string, value: string): EnvEntry[] {
  const out: EnvEntry[] = [];
  let replaced = false;
  for (const entry of entries) {
    if (entry.key === key) {
      if (!replaced) {
        out.push({ key, value, raw: `${key}=${serializeValue(value)}` });
        replaced = true;
      }
      // Duplicates dropped.
    } else {
      out.push(entry);
    }
  }
  if (!replaced) out.push({ key, value, raw: `${key}=${serializeValue(value)}` });
  return out;
}

/** Serialize entries back to file content (trailing newline when non-empty). */
export function serializeEnv(entries: EnvEntry[]): string {
  const text = entries.map((e) => (e.key === null ? e.raw : `${e.key}=${serializeValue(e.value)}`)).join('\n');
  return text === '' ? '' : text + '\n';
}

/**
 * writeEnvFile - Atomically persist entries (tmp file + rename in the same
 * directory). The previous file mode is preserved; a fresh file is 0600
 * because it may hold real provider keys.
 */
export function writeEnvFile(path: string, entries: EnvEntry[]): void {
  const tmp = `${path}.tmp-${process.pid}`;
  const mode = existsSync(path) ? statSync(path).mode & 0o777 : 0o600;
  writeFileSync(tmp, serializeEnv(entries), { mode });
  try {
    chmodSync(tmp, mode);
  } catch {
    /* mode already set by writeFileSync on POSIX */
  }
  renameSync(tmp, path);
}

/**
 * setEnvAndPersist - Load the env file at `path`, upsert every entry in
 * `updates` (order-stable) and save atomically. `process.env` is updated
 * in place as well so later same-process reads (e.g. `buildLlmChain()`)
 * see the new values immediately; the service still needs a restart for the
 * snapshot fields of `config`.
 */
export function setEnvAndPersist(updates: Record<string, string>, path: string = resolveEnvPath()): void {
  let entries = readEnvFile(path);
  for (const [key, value] of Object.entries(updates)) {
    entries = upsertEnv(entries, key, value);
    if (value === '') delete process.env[key];
    else process.env[key] = value;
  }
  writeEnvFile(path, entries);
}
