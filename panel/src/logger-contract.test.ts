// Conformance of src/logger.ts with the shared redaction fixtures (2010+2007, contract logrecord 1.2.0).
// Fixture file: contracts/redaction_fixtures.json (vendored copy of fleet kit /mnt/docs/cw/lib/contracts, v1.3.0).
import { describe, expect, test, spyOn } from 'bun:test';
import { readFileSync } from 'node:fs';
import { logger, maskText } from './logger';

// Secret-shaped literals are stored as placeholders (secret scanners); expand them at load time.
const PLACEHOLDERS: Record<string, string> = {
  '<<AK>>': 'AK' + 'IA',
  '<<PEM_B>>': '-----BEGIN ' + 'RSA PRIVATE KEY' + '-----',
  '<<PEM_E>>': '-----END ' + 'RSA PRIVATE KEY' + '-----',
};
const raw = readFileSync(new URL('../contracts/redaction_fixtures.json', import.meta.url), 'utf8');
const fx = JSON.parse(raw.replace(/<<(AK|PEM_B|PEM_E)>>/g, (m) => JSON.stringify(PLACEHOLDERS[m]).slice(1, -1)));

function capture(input: unknown): unknown {
  let out: unknown;
  const spy = spyOn(console, 'log').mockImplementation((...a: unknown[]) => { out = a[0]; });
  try { logger.info(input); } finally { spy.mockRestore(); }
  return out;
}

describe('redaction fixtures (shared contract)', () => {
  for (const c of fx.key_cases) {
    test(`key ${c.key} -> ${c.redacted ? 'redacted' : 'kept'}`, () => {
      const out = capture({ [c.key]: c.value }) as Record<string, unknown>;
      if (c.redacted) expect(out[c.key]).toBe('[REDACTED]');
      else expect(out[c.key]).toEqual(c.value);
    });
  }
  for (const [i, c] of fx.text_cases.entries()) {
    test(`text case ${i}`, () => {
      const out = maskText(c.in);
      for (const s of c.must_not_contain ?? []) expect(out).not.toContain(s);
      for (const s of c.must_contain ?? []) expect(out).toContain(s);
    });
  }
  for (const c of fx.object_cases ?? []) {
    test(`object case ${c.name}`, () => {
      expect(capture(c.input)).toEqual(c.expected);
    });
  }
  for (const c of fx.adversarial) {
    test(`adversarial ${c.pattern.slice(0, 20)} x${c.repeat}`, () => {
      const t0 = performance.now();
      maskText(String(c.pattern).repeat(c.repeat));
      expect((performance.now() - t0) / 1000).toBeLessThan(c.max_seconds);
    });
  }
});
