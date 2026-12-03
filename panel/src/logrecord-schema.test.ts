import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { LogRecordSchema } from './logrecord-schema';
import { toLogRecord } from './logger';

const canonical = JSON.parse(readFileSync(new URL('../contracts/logrecord.v1.schema.json', import.meta.url), 'utf8'));
const generated = z.toJSONSchema(LogRecordSchema) as Record<string, any>;

describe('logrecord.v1: zod source == canonical JSON Schema (GNORM N51)', () => {
  test('same required set, properties, enum, patterns and closed object', () => {
    expect([...generated.required].sort()).toEqual([...canonical.required].sort());
    expect(Object.keys(generated.properties).sort()).toEqual(Object.keys(canonical.properties).sort());
    for (const [k, c] of Object.entries<any>(canonical.properties)) {
      const g = generated.properties[k];
      if (c.type) expect(g.type).toBe(c.type);
      if (c.enum) expect(g.enum).toEqual(c.enum);
      if (c.pattern) expect(g.pattern).toBe(c.pattern);
    }
    expect(generated.additionalProperties).toBe(false);
    expect(canonical.additionalProperties).toBe(false);
  });
  test('toLogRecord output validates; unknown keys and bad severity do not', () => {
    expect(LogRecordSchema.safeParse(toLogRecord('INFO', ['hola', { token: 'x', n: 1 }])).success).toBe(true);
    expect(LogRecordSchema.safeParse(toLogRecord('ERROR', [new Error('boom')])).success).toBe(true);
    expect(LogRecordSchema.safeParse({ ts: 't', severity: 'LOG', body: 'b', service: 's' }).success).toBe(false);
    expect(LogRecordSchema.safeParse({ ts: 't', severity: 'INFO', body: 'b', service: 's', extra: 1 }).success).toBe(false);
  });
});
