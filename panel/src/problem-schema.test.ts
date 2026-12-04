import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { ProblemSchema } from './problem-schema';
import { makeProblem } from './problem';
import { normalizeOpen } from '../scripts/gen-contracts';

const canonical = JSON.parse(readFileSync(new URL('../contracts/problem.v1.schema.json', import.meta.url), 'utf8'));
const generated = z.toJSONSchema(ProblemSchema) as Record<string, any>;

describe('problem.v1: zod source == canonical JSON Schema (GNORM N22)', () => {
  test('same required set, property types, bounds, patterns and openness', () => {
    expect([...generated.required].sort()).toEqual([...canonical.required].sort());
    expect(Object.keys(generated.properties).sort()).toEqual(Object.keys(canonical.properties).sort());
    for (const [k, c] of Object.entries<any>(canonical.properties)) {
      const g = generated.properties[k];
      expect(g.type).toBe(c.type);
      for (const f of ['minimum', 'maximum', 'pattern']) if (c[f] !== undefined) expect(g[f]).toBe(c[f]);
    }
    expect(generated.additionalProperties).not.toBe(false);
    expect(canonical.additionalProperties).toBe(true);
  });
  test('makeProblem output validates; bad bodies do not', () => {
    expect(ProblemSchema.safeParse(makeProblem(404, 'No encontrado', { code: 'not_found' })).success).toBe(true);
    expect(ProblemSchema.safeParse({ type: 'about:blank', title: 'x', status: 200, detail: 'y' }).success).toBe(false);
    expect(ProblemSchema.safeParse({ type: 'about:blank', title: 'x', status: 400, detail: 'y', code: 'Bad-Code' }).success).toBe(false);
  });
});

describe('generated contract file is fresh (ADR-001 v1.1: zod is the source)', () => {
  test('contracts/generated/problem.v1.schema.json == z.toJSONSchema(ProblemSchema)', () => {
    const file = JSON.parse(readFileSync(new URL('../contracts/generated/problem.v1.schema.json', import.meta.url), 'utf8'));
    const { $id: _id, title: _t, ...rest } = file;
    expect(rest).toEqual(JSON.parse(JSON.stringify(normalizeOpen(generated))));
  });
  test('F9: canonical and generated problem.v1 share $id and are the same schema (additionalProperties: true in both)', () => {
    const file = JSON.parse(readFileSync(new URL('../contracts/generated/problem.v1.schema.json', import.meta.url), 'utf8'));
    expect(file.$id).toBe(canonical.$id);
    expect(file).toEqual(canonical);
  });
});
