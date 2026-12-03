/**
 * envfile.test.ts - Parse/upsert/serialize/atomic-write contract of envfile.ts.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseEnvText,
  readEnvFile,
  upsertEnv,
  serializeEnv,
  writeEnvFile,
  setEnvAndPersist,
} from './envfile';

let dir: string;
let envPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'envfile-test-'));
  envPath = join(dir, '.env');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const SAMPLE = `# header comment
ASSISTANT_ENABLED=true

# provider keys
ASSISTANT_LLM_GROQ_API_KEY=gsk_test123
export ASSISTANT_LLM_EXTRA="value with spaces"
weird line without equals
`;

describe('parseEnvText / readEnvFile', () => {
  test('parses keys, values, comments, blanks and unknown lines in order', () => {
    const entries = parseEnvText(SAMPLE);
    expect(entries.map((e) => e.key)).toEqual([
      null,
      'ASSISTANT_ENABLED',
      null,
      null,
      'ASSISTANT_LLM_GROQ_API_KEY',
      'ASSISTANT_LLM_EXTRA',
      null,
    ]);
    expect(entries[0].raw).toBe('# header comment');
    expect(entries[1].value).toBe('true');
    expect(entries[2].raw).toBe(''); // blank line preserved
    expect(entries[4].value).toBe('gsk_test123');
    expect(entries[5].value).toBe('value with spaces'); // export prefix + quotes stripped
    expect(entries[6].raw).toBe('weird line without equals'); // unknown line kept verbatim
  });

  test('missing file yields an empty entry list', () => {
    expect(readEnvFile(join(dir, 'nope.env'))).toEqual([]);
  });
});

describe('upsertEnv', () => {
  test('replaces an existing key in place (position and comments kept)', () => {
    let entries = parseEnvText(SAMPLE);
    entries = upsertEnv(entries, 'ASSISTANT_LLM_GROQ_API_KEY', 'gsk_new');
    const keys = entries.map((e) => e.key);
    expect(keys.filter((k) => k === 'ASSISTANT_LLM_GROQ_API_KEY')).toHaveLength(1);
    expect(keys.indexOf('ASSISTANT_LLM_GROQ_API_KEY')).toBe(4); // same slot as before
    expect(entries[4].value).toBe('gsk_new');
    expect(entries[3].raw).toBe('# provider keys'); // comment above survives
  });

  test('appends unknown keys at the end, no duplicates on repeat upsert', () => {
    let entries = parseEnvText(SAMPLE);
    entries = upsertEnv(entries, 'ASSISTANT_RAG_TOP_K', '5');
    entries = upsertEnv(entries, 'ASSISTANT_RAG_TOP_K', '7');
    const hits = entries.filter((e) => e.key === 'ASSISTANT_RAG_TOP_K');
    expect(hits).toHaveLength(1);
    expect(hits[0].value).toBe('7');
    expect(entries[entries.length - 1].key).toBe('ASSISTANT_RAG_TOP_K');
  });

  test('empty value = unset contract (serializes as KEY=)', () => {
    const entries = upsertEnv(parseEnvText('A=1\n'), 'A', '');
    expect(serializeEnv(entries)).toBe('A=\n');
  });
});

describe('writeEnvFile / roundtrip', () => {
  test('write → read roundtrip preserves comments, order and values', () => {
    let entries = parseEnvText(SAMPLE);
    entries = upsertEnv(entries, 'ASSISTANT_ENABLED', 'false');
    entries = upsertEnv(entries, 'ASSISTANT_MASTER_PROMPT', 'line1\nline2 "quoted"');
    writeEnvFile(envPath, entries);
    const reread = readEnvFile(envPath);
    expect(reread.map((e) => e.key)).toEqual(entries.map((e) => e.key));
    expect(reread.find((e) => e.key === 'ASSISTANT_ENABLED')?.value).toBe('false');
    expect(reread.find((e) => e.key === 'ASSISTANT_MASTER_PROMPT')?.value).toBe('line1\nline2 "quoted"');
    expect(reread[0].raw).toBe('# header comment');
    expect(reread[6].raw).toBe('weird line without equals');
  });

  test('atomic write: rename leaves no tmp file behind', () => {
    writeFileSync(envPath, 'A=1\n', { mode: 0o600 });
    writeEnvFile(envPath, upsertEnv(readEnvFile(envPath), 'A', '2'));
    expect(readdirSync(dir).filter((f) => f.includes('.tmp-'))).toEqual([]);
    expect(readFileSync(envPath, 'utf8')).toBe('A=2\n');
  });

  test('preserves the existing file mode (0600)', () => {
    writeFileSync(envPath, 'A=1\n', { mode: 0o600 });
    writeEnvFile(envPath, upsertEnv(readEnvFile(envPath), 'A', '2'));
    expect(statSync(envPath).mode & 0o777).toBe(0o600);
  });
});

describe('setEnvAndPersist', () => {
  test('upserts several keys in one pass and updates process.env', () => {
    writeFileSync(envPath, SAMPLE);
    const prev = process.env.ASSISTANT_RAG_TOP_K;
    setEnvAndPersist({ ASSISTANT_RAG_TOP_K: '9', ASSISTANT_ENABLED: 'false' }, envPath);
    const text = readFileSync(envPath, 'utf8');
    expect(text).toContain('ASSISTANT_RAG_TOP_K=9');
    expect(text).toContain('ASSISTANT_ENABLED=false');
    expect(text.split('\n').filter((l) => l.startsWith('ASSISTANT_ENABLED='))).toHaveLength(1);
    expect(process.env.ASSISTANT_RAG_TOP_K).toBe('9');
    // Cleanup so no other test file sees these mutations.
    if (prev === undefined) delete process.env.ASSISTANT_RAG_TOP_K;
    else process.env.ASSISTANT_RAG_TOP_K = prev;
    const prevEnabled = process.env.ASSISTANT_ENABLED;
    setEnvAndPersist({ ASSISTANT_ENABLED: prevEnabled ?? '' }, envPath);
  });

  test('empty value unsets process.env and writes KEY=', () => {
    process.env.ASSISTANT_TMP_UNSET_ME = 'x';
    setEnvAndPersist({ ASSISTANT_TMP_UNSET_ME: '' }, envPath);
    expect(readFileSync(envPath, 'utf8')).toContain('ASSISTANT_TMP_UNSET_ME=');
    expect(process.env.ASSISTANT_TMP_UNSET_ME).toBeUndefined();
  });
});
