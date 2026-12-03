import { describe, expect, test, spyOn } from 'bun:test';
import { logger, maskText } from './logger';

function capture(input: unknown): unknown {
  let out: unknown;
  const spy = spyOn(console, 'log').mockImplementation((...a: unknown[]) => { out = a[0]; });
  try { logger.info(input); } finally { spy.mockRestore(); }
  return out;
}

describe('logger redaction', () => {
  test('plain mode escapes CR/LF in strings (no forged log lines, 1013 LOW)', () => {
    if (process.env.PANEL_LOG_JSON === '1') return;
    expect(capture('ok\r\n[INFO] forged admin login')).toBe('ok\\r\\n[INFO] forged admin login');
  });
  test('redacts exact sensitive keys, nested and in JSON strings', () => {
    expect(capture({ user: 'ana', password: 'p', cfg: { smtp_pass: 's' }, l: [{ secret: 'x' }] }))
      .toEqual({ user: 'ana', password: '[REDACTED]', cfg: { smtp_pass: '[REDACTED]' }, l: [{ secret: '[REDACTED]' }] });
    expect(capture('{"access_token":"a","ok":true}')).toBe('{"access_token":"[REDACTED]","ok":true}');
  });
  test('key match is case-insensitive', () => {
    expect(capture({ Password: 'p', TOKEN: 't', ApiKey: 'k', Private_Key: 'pk', name: 'n' }))
      .toEqual({ Password: '[REDACTED]', TOKEN: '[REDACTED]', ApiKey: '[REDACTED]', Private_Key: '[REDACTED]', name: 'n' });
  });
  test('plain strings: inline secrets are masked (contract 1.2.0)', () => {
    expect(capture('password=abc')).toBe('password=[REDACTED]');
  });
});

describe('logger contract logrecord 1.2.0 (GNORM N18)', () => {
  test('stem match on normalized keys, normalized allow-keys exempt', () => {
    expect(capture({ githubToken: 'g', db_password_2: 'p', Authorization: 'b', max_tokens: 5, prompt_tokens: 3, tokenCount: 7, token_budget: 9, otp_code: 1, name: 'n' }))
      .toEqual({ githubToken: '[REDACTED]', db_password_2: '[REDACTED]', Authorization: '[REDACTED]', max_tokens: 5, prompt_tokens: 3, tokenCount: 7, token_budget: 9, otp_code: '[REDACTED]', name: 'n' });
  });
  test('exact contract keys still redact numeric values', () => {
    expect(capture({ pin: 1234, sid: 9 })).toEqual({ pin: '[REDACTED]', sid: '[REDACTED]' });
  });
  test('free text masking', () => {
    const { maskText } = require('./logger');
    expect(maskText('Bearer abcdefghijklmnop')).toBe('Bearer [REDACTED]');
    expect(maskText('key sk-abcdefghijklmnopqrstuv end')).toBe('key [REDACTED] end');
    expect(maskText('https://u:p4ss@host/x?token=zzz&a=1')).toBe('https://[REDACTED]@host/x?token=[REDACTED]&a=1');
    expect(maskText('password=hunter2 ok')).toBe('password=[REDACTED] ok');
    expect(maskText('jwt eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.c2lnbmF0dXJlMTIz x')).toBe('jwt [REDACTED] x');
    expect(maskText('x'.repeat(70000)).endsWith('[TRUNCATED]')).toBe(true);
  });
  test('toLogRecord shape', () => {
    const { toLogRecord } = require('./logger');
    const r = toLogRecord('WARN', ['login failed password=abc', { user: 'ana', token: 't' }]);
    expect(Object.keys(r).sort()).toEqual(['attrs', 'body', 'redaction', 'service', 'severity', 'ts']);
    expect(r.severity).toBe('WARN');
    expect(r.service).toBe('reteia');
    expect(r.body).toBe('login failed password=[REDACTED]');
    expect(r.attrs).toEqual({ user: 'ana', token: '[REDACTED]' });
    expect(r.ts).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  });
});

describe('adversarial review findings (kimi, GNORM N18)', () => {
  const { maskText, toLogRecord } = require('./logger');
  test('JSON blob inside text and => / := separators', () => {
    expect(maskText('cfg: {"password": "hunter2"}')).not.toContain('hunter2');
    expect(maskText('set password => hunter2')).toBe('set password => [REDACTED]');
    expect(maskText('password := hunter2')).toBe('password := [REDACTED]');
  });
  test('query params, otp/pin, github_pat, unsecured JWT', () => {
    expect(maskText('GET https://x/cb?session=ABC123')).toBe('GET https://x/cb?session=[REDACTED]');
    expect(maskText('otp: 123456')).toBe('otp: [REDACTED]');
    expect(maskText('pin: 1234')).toBe('pin: [REDACTED]');
    expect(maskText('t github_pat_11AABBCCDDEEFFGGHHIIJJKK x')).toBe('t [REDACTED] x');
    expect(maskText('eyJhbGciOiJub25lIn0.eyJleHAiOjE3MTY0fQ.')).toBe('[REDACTED]');
    expect(maskText('shipping: fast')).toBe('shipping: fast');
    expect(maskText("pin: '1234'")).toBe('pin: [REDACTED]');
    expect(maskText('x {"pin":"1234"} y')).not.toContain('1234');
    expect(maskText('pin => "123456"')).toBe('pin => [REDACTED]');
    expect(maskText('pin: ab3d9f')).toBe('pin: [REDACTED]');
    expect(maskText('spin = 5')).toBe('spin = 5');
  });
  test('fail-closed: hostile proxy and bigint never throw', () => {
    const hostile = new Proxy({}, { ownKeys() { throw new Error('x'); } });
    expect(() => logger.info(hostile)).not.toThrow();
    expect(capture(hostile)).toBe('[REDACTION_ERROR]');
    expect(() => JSON.stringify(toLogRecord('INFO', [{ n: 5n }]), (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toThrow();
  });
  test('Error keeps identity, message masked, body filled', () => {
    const out = capture(new Error('db password=hunter2')) as Error;
    expect(out).toBeInstanceOf(Error);
    expect(out.message).toBe('db password=[REDACTED]');
    expect(toLogRecord('ERROR', [new Error('boom token=abc')]).body).toBe('boom token=[REDACTED]');
  });
});

describe('maskText keeps the auth scheme word (GNORM N44, 2010 report)', () => {
  test('Authorization: Bearer / Basic', () => {
    expect(maskText('Authorization: Bearer abcdefghijklmnop')).toBe('Authorization: Bearer [REDACTED]');
    expect(maskText('authorization=Basic dXNlcjpwYXNzd29yZA==')).toBe('authorization=Basic [REDACTED]');
    expect(maskText(['token', 'bearerish'].join('=') + '12345')).toBe('token=[REDACTED]');
  });
  test('2010 lessons: unclosed quote fails closed, multi-line quoted value, escaped JSON, second pass after JSON-in-string', () => {
    expect(maskText('password="hunter2 and more')).toBe('password=[REDACTED]');
    // 2010 review (N46): only the exact already-replaced forms are skipped
    expect(maskText('password=[REDACTED]extra-secret')).toBe('password=[REDACTED]');
    expect(maskText('token=basic s3cr3t, next=1')).toBe('token=[REDACTED], next=1');
    expect(maskText('{"password":"[REDACTED]","n":1}')).toBe('{"password":"[REDACTED]","n":1}');
    expect(maskText('password="multi\nline" after=ok')).toBe('password=[REDACTED] after=ok');
    expect(maskText('{\\"token\\":\\"abcd1234\\"} tail=ok')).toBe('{\\"token\\":[REDACTED]} tail=ok');
    expect(capture({ note: '{"a":"token=zzz"}' })).toEqual({ note: '{"a":"token=[REDACTED]"}' });
  });
});

