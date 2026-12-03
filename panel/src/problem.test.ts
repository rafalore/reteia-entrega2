import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Hono } from 'hono';
import { makeProblem, problem } from './problem';

const schema = JSON.parse(readFileSync(new URL('../contracts/problem.v1.schema.json', import.meta.url), 'utf8'));

// Minimal structural check of the shared schema (required + types + status range + code pattern).
function conforms(p: Record<string, unknown>): boolean {
  for (const k of schema.required) if (!(k in p)) return false;
  if (typeof p.type !== 'string' || typeof p.title !== 'string' || typeof p.detail !== 'string') return false;
  const s = p.status as number;
  if (!Number.isInteger(s) || s < schema.properties.status.minimum || s > schema.properties.status.maximum) return false;
  if (p.code !== undefined && !new RegExp(schema.properties.code.pattern).test(p.code as string)) return false;
  return p.error === undefined || typeof p.error === 'string';
}

describe('problem.v1 (RFC 9457, shared with Veneia)', () => {
  test('builds a contract-valid body with legacy error key', () => {
    const p = makeProblem(403, 'Sin permiso', { code: 'tenant_cross_denied' });
    expect(conforms(p)).toBe(true);
    expect(p).toMatchObject({ type: 'urn:cw:error:tenant_cross_denied', title: 'Forbidden', status: 403, detail: 'Sin permiso', error: 'Sin permiso' });
  });
  test('invalid status falls back to 500; bad code throws', () => {
    expect(makeProblem(200, 'x').status).toBe(500);
    expect(() => makeProblem(400, 'x', { code: 'Bad-Code' })).toThrow();
  });
  test('detail is masked (no secrets in error bodies)', () => {
    expect(makeProblem(500, 'db failed password=hunter2').detail).toBe('db failed password=[REDACTED]');
  });
  test('hono response: media type, status, instance', async () => {
    const app = new Hono().get('/x/:id', (c) => problem(c, 404, 'No encontrado', { code: 'not_found' }));
    const res = await app.request('/x/7');
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    const body = await res.json();
    expect(conforms(body)).toBe(true);
    expect(body.instance).toBe('/x/7');
  });
});
