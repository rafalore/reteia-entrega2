// Page scripts under public/js are served (they were referenced by views but returned 404).
import { describe, expect, it } from 'bun:test';
import { app } from './index';

describe('GET /js/:file', () => {
  for (const f of ['cowork.js', 'cowork-gate.js', 'review.js', 'image-composer.js', 'llm-settings.js']) {
    it(`serves ${f} as JavaScript`, async () => {
      const r = await app.request(`/js/${f}`);
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type') ?? '').toContain('javascript');
    });
  }
  it('rejects traversal and non-js names', async () => {
    for (const p of ['/js/..%2Fsw.js', '/js/x.ts', '/js/.env']) expect((await app.request(p)).status).toBe(404);
  });
});
