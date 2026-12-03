// GNORM CW9 feature parity: a legacy route migrated to Co-Work must keep every side effect it had.
import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { registerAction, propose, confirm } from './engine';
import { db } from '../db';

const actions = readFileSync('src/cowork/actions.ts', 'utf8');
const index = readFileSync('src/index.ts', 'utf8');

// legacy route -> side-effect markers that must survive in the Co-Work action module
const MIGRATED: Record<string, string[]> = {
  "app.post('/admin/campaigns/:id/status'": ["triggerWebhook('campaign.completed'"],
  "app.post('/admin/campaigns/:id/delete'": ['deleteCampaign('],
  "app.post('/admin/review/:id/approve'": ["triggerAutomationOutbound('draft.approved'", "remember('approved_draft'", "if (d.status === 'pending') return { approved_by: who }"],
  "app.post('/admin/review/:id/approve-admin'": ["triggerAutomationOutbound('draft.approved'", "status: 'approved', approved_by: who"],
  "app.post('/admin/review/:id/reject'": ["SET status = 'rejected'"],
  "app.post('/admin/review/:id/delete'": ["DELETE FROM drafts WHERE id = ?"],
};

describe('Co-Work feature parity with migrated legacy routes', () => {
  for (const [route, markers] of Object.entries(MIGRATED)) {
    it(`${route} is migrated (409 use_cowork) and its side effects live in the action`, () => {
      const at = index.indexOf(route);
      expect(at).toBeGreaterThan(-1);
      expect(index.slice(at, at + 600)).toContain("'use_cowork'");
      for (const m of markers) expect(actions).toContain(m);
    });
  }
  it('every route answering use_cowork is listed here (no silent feature loss)', () => {
    const migrated = [...index.matchAll(/app\.(post|put|patch|delete)\('([^']+)'/g)]
      .filter((m) => index.slice(m.index!, m.index! + 600).includes("'use_cowork'"))
      .map((m) => `app.${m[1]}('${m[2]}'`);
    expect(migrated.sort()).toEqual(Object.keys(MIGRATED).sort());
  });
  it('afterApply runs once, after the transaction committed', () => {
    const calls: string[] = [];
    let v = 0;
    registerAction({
      name: 'test.parity', sensitive: true, permission: 'posts.create', schema: z.object({ v: z.number() }),
      preview: () => [{ entity: 't', id: '1', field: 'v', before: 0, after: 1 }],
      current: () => [{ entity: 't', id: '1', field: 'v', before: v, after: undefined }],
      apply: () => { v = 1; calls.push('apply'); },
      afterApply: () => { calls.push('after'); },
    });
    const ctx = { tenantId: 'parity-t', userId: null, traceId: 'paritytrace1' };
    const p = propose('s', ['test.parity'], 'test.parity', { v: 1 }, ctx);
    confirm(p.proposal_id, true, ctx, (fn) => { db.transaction(fn)(); calls.push('commit'); });
    expect(calls).toEqual(['apply', 'commit', 'after']);
  });
});
