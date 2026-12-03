const silent = process.env.PANEL_LOG_SILENT === '1';

const SENSITIVE_KEYS = new Set([
  'api_key',
  'apiKey',
  'smtp_pass',
  'smtpPass',
  'password',
  'password_hash',
  'token',
  'secret',
  'access_token',
  'refresh_token',
  'private_key',
  'encryption_key',
]);

/**
 * Redaction rules = shared contract cw:contract:logrecord:1.2.0 (owned with 2010/Veneia, GNORM N18):
 * case-insensitive exact keys OR alphanumeric-normalized key containing a stem; allow-keys
 * (token counters, normalized) are exempt from STEM matches only; numbers are not exempt (golden fixtures). String leaves are masked for inline secrets.
 */
const REDACTION_VERSION = '1.2';
const CONTRACT_KEYS = [
  'access_token', 'api_key', 'apikey', 'authorization', 'client_secret', 'cookie', 'credential',
  'encryption_key', 'passwd', 'password', 'password_hash', 'pin', 'private_key', 'refresh_token',
  'secret', 'session', 'sessionid', 'set-cookie', 'sid', 'sig', 'smtp_pass', 'smtppass', 'token', 'x-api-key',
];
const STEMS = [
  'apikey', 'authorization', 'connectionstring', 'cookie', 'credential', 'dsn', 'encryptionkey', 'jwt',
  'otp', 'passwd', 'password', 'privatekey', 'secret', 'signature', 'signingkey', 'token', 'totp',
];
const ALLOW_KEYS_RAW = [
  'max_tokens', 'token_count', 'tokens_used', 'prompt_tokens', 'completion_tokens', 'total_tokens',
  'input_tokens', 'output_tokens', 'cached_tokens', 'reasoning_tokens',
];
const normKey = (k: string): string => k.toLowerCase().replace(/[^a-z0-9]/g, '');
const ALLOW_KEYS = new Set(ALLOW_KEYS_RAW.map(normKey));
const SENSITIVE_KEYS_LOWER = new Set([...SENSITIVE_KEYS, ...CONTRACT_KEYS].map((k) => k.toLowerCase()));

const METRIC_SUFFIXES = ['tokens', 'count', 'budget', 'limit'];
const STRONG_STEMS = ['password', 'passwd', 'secret', 'otp', 'totp', 'pin', 'credential', 'privatekey',
  'apikey', 'signature', 'jwt', 'encryptionkey', 'signingkey'];

/** Port of 2010 veneia_logging_json._is_sensitive_key (same rules, same golden fixtures). */
function isSensitiveKey(key: string, value?: unknown): boolean {
  if (SENSITIVE_KEYS_LOWER.has(key.toLowerCase())) return true;
  const norm = normKey(key);
  if (ALLOW_KEYS.has(norm)) return false;
  if (!STEMS.some((stem) => norm.includes(stem))) return false;
  // Narrow numeric exemption: usage-metric-shaped keys only, never strong secret stems.
  if (typeof value === 'number' && METRIC_SUFFIXES.some((x) => norm.endsWith(x))
    && !STRONG_STEMS.some((x) => norm.includes(x))) return false;
  return true;
}

const MAX_TEXT = 64 * 1024;
const R = '[REDACTED]';
// Same patterns and order as 2010 mask_text (quantifiers bounded: linear time).
const TEXT_MASKS: [RegExp, string | ((...m: string[]) => string)][] = [
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,4096}/gi, (_m, g1) => `${g1} ${R}`],
  // key [optional closing quote] separator (=, :, =>, :=) value; covers JSON blobs inside text and Rails-style `=>`
  // value: closed quote (may span lines) | escaped JSON quote (\"...\") | unclosed quote -> fail closed to the end of the field | bare
  [/\b([a-z0-9_-]{0,32}(?:token|secret|password|passwd|api[_-]?key|authorization|credential|otp|totp|jwt)[a-z0-9_-]{0,32}(?:\\?["'])?)(\s{0,8}(?:=>|:=|[=:])\s{0,8})(?!(?:bearer|basic)\s+\[REDACTED\](?![^\s,;&"'}\\])|\\?["']?\[REDACT(?:ED|ION_ERROR)\]\\?["']?(?![^\s,;&}\\]))((?:bearer|basic)\s{1,8}[^\s,;&"'}\\]{1,4096}|\\"(?:[^"\\]|\\[^"]){0,4096}\\"|"[^"]{0,4096}"|'[^']{0,4096}'|["'][\s\S]{0,4096}|[^\s,;&"'}\\]{1,4096})/gi,
    (_m, g1, g2) => `${g1}${g2}${R}`],
  [/\b(?:sk|pk|rk|gh[pousr]|xox[abpr]|glpat|AKIA)[-_]?[A-Za-z0-9]{16,512}\b/g, R],
  [/\bgithub_pat_[A-Za-z0-9_]{20,255}\b/g, R],
  // exact word `pin` (not `spin`/`shipping`), optional quotes around key and value, digits or alphanumerics
  [/\b(pin["']?)(\s{0,8}(?:=>|:=|[=:])\s{0,8})(?:"[A-Za-z0-9]{3,32}"|'[A-Za-z0-9]{3,32}'|[A-Za-z0-9]{3,32}\b)/gi, (_m, g1, g2) => `${g1}${g2}${R}`],
  [/\beyJ[A-Za-z0-9_-]{8,4096}\.[A-Za-z0-9_-]{8,4096}\.[A-Za-z0-9_-]{0,4096}/g, R], // incl. unsecured alg:none (empty sig)
  [/\b([a-z][a-z0-9+.-]{0,20}:\/\/)[^/\s]{1,512}@/gi, (_m, g1) => `${g1}${R}@`], // up to the LAST '@'
  [/([?&](?:token|key|api_key|apikey|sig|signature|access_token|refresh_token|password|secret|session|sid|auth|jwt|otp)=)[^&#\s]{1,4096}/gi, (_m, g1) => `${g1}${R}`],
  [/-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]{0,16384}?-----END [A-Z ]{0,40}PRIVATE KEY-----/g, R],
  [/-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*$/, R], // unterminated PEM (cut by the cap)
];

/** Mask inline secrets in free text (bounded quantifiers: linear time). */
export function maskText(text: string): string {
  try {
    let out = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\u2026[TRUNCATED]` : text;
    for (const [re, rep] of TEXT_MASKS) out = out.replace(re, rep as string);
    return out;
  } catch {
    return '[REDACTION_ERROR]'; // fail-closed
  }
}

function looksLikeJsonString(value: string): boolean {
  const trimmed = value.trim();
  return (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
         (trimmed.startsWith('[') && trimmed.endsWith(']'));
}

function redact(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'number') {
    return value;
  }

  if (typeof value === 'string') {
    if (looksLikeJsonString(value)) {
      try {
        const parsed = JSON.parse(value);
        const redacted = redact(parsed, seen);
        return maskText(JSON.stringify(redacted)); // second pass: secrets can sit in keys (2010 lesson 4)
      } catch {
        return maskText(value);
      }
    }
    return maskText(value);
  }

  if (typeof value === 'bigint' || typeof value === 'symbol' || typeof value === 'function') {
    return value;
  }

  if (value instanceof Error) {
    // keep Error identity (console prints stack) but never leak secrets in message/stack
    const e = new Error(maskText(value.message));
    e.name = value.name;
    e.stack = value.stack ? maskText(value.stack) : undefined;
    return e;
  }

  if (value instanceof Date || value instanceof RegExp) {
    return value;
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const result = value.map((item) => redact(item, seen));
    seen.delete(value);
    return result;
  }

  if (typeof value === 'object') {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      const propertyValue = (value as Record<string, unknown>)[key];
      try {
        result[key] = isSensitiveKey(key, propertyValue) ? '[REDACTED]' : redact(propertyValue, seen);
      } catch {
        result[key] = '[REDACTION_ERROR]';
      }
    }
    seen.delete(value);
    return result;
  }

  return value;
}

/** Contract 1.2.0 redaction for any value shown to humans outside logs (e.g. HITL snapshots). */
export function redactForDisplay(value: unknown): unknown {
  return redact(value, new WeakSet());
}

function redactArgs(args: unknown[]): unknown[] {
  const seen = new WeakSet<object>();
  return args.map((arg) => {
    try {
      return redact(arg, seen);
    } catch {
      return '[REDACTION_ERROR]'; // fail-closed: hostile getters/proxies never crash the caller
    }
  });
}

/** PANEL_LOG_JSON=1 -> one JSON line per call (cw:contract:logrecord:1.2.0). Default off (plain text). */
const jsonMode = process.env.PANEL_LOG_JSON === '1';

export function toLogRecord(severity: 'INFO' | 'WARN' | 'ERROR', args: unknown[]): Record<string, unknown> {
  const red = redactArgs(args);
  const body = red.filter((a) => typeof a === 'string').join(' ')
    || (red[0] instanceof Error ? maskText(red[0].message) : '');
  const rest = red.filter((a) => typeof a !== 'string');
  const rec: Record<string, unknown> = {
    ts: new Date().toISOString(), severity, body, service: 'reteia', redaction: REDACTION_VERSION,
  };
  if (rest.length) {
    rec.attrs = rest.length === 1 && rest[0] && typeof rest[0] === 'object' && !Array.isArray(rest[0])
      && !(rest[0] instanceof Error)
      ? rest[0]
      : { args: rest.map((a) => (a instanceof Error ? { error: maskText(a.message) } : a)) };
  }
  return rec;
}

function emit(fn: (...a: unknown[]) => void, severity: 'INFO' | 'WARN' | 'ERROR', args: unknown[]): void {
  if (silent) return;
  if (jsonMode) {
    let line: string;
    try {
      line = JSON.stringify(toLogRecord(severity, args), (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    } catch {
      line = JSON.stringify({ ts: new Date().toISOString(), severity, body: '[REDACTION_ERROR]', service: 'reteia', redaction: REDACTION_VERSION });
    }
    fn(line);
  }
  else {
    // Plain mode: CR/LF in string args are escaped so one call = one line (log forging, 1013 LOW).
    try { fn(...redactArgs(args).map((a) => (typeof a === 'string' ? a.replace(/\r/g, '\\r').replace(/\n/g, '\\n') : a))); } catch { fn('[REDACTION_ERROR]'); }
  }
}

export const logger = {
  info: (...args: unknown[]): void => emit(console.log, 'INFO', args),
  warn: (...args: unknown[]): void => emit(console.warn, 'WARN', args),
  error: (...args: unknown[]): void => emit(console.error, 'ERROR', args),
};
