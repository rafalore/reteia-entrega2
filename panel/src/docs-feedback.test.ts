/**
 * docs-feedback.test.ts - Unit tests for the public docs feedback endpoint.
 *
 * Covers strict validation (400 on bad vote / missing page), successful
 * persistence to the feedback JSON file, and the per-IP in-memory rate
 * limit. Votes are written to a temp file via DOCS_FEEDBACK_FILE so the
 * real docs/feedback.json is never touched.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { app } from './index';
import { FEEDBACK_RATE_LIMIT, resetFeedbackRateLimit } from './docs-feedback';

let tmpDir: string;
let feedbackFile: string;

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'docs-fb-'));
  feedbackFile = join(tmpDir, 'feedback.json');
  process.env.DOCS_FEEDBACK_FILE = feedbackFile;
  resetFeedbackRateLimit();
});

afterAll(() => {
  delete process.env.DOCS_FEEDBACK_FILE;
  resetFeedbackRateLimit();
  rmSync(tmpDir, { recursive: true, force: true });
});

function postFeedback(payload: unknown, ip?: string) {
  return app.request('/docs/feedback', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(ip ? { 'x-forwarded-for': ip } : {}),
    },
    body: JSON.stringify(payload),
  });
}

describe('POST /docs/feedback validation', () => {
  it('rejects a vote other than up/down with 400', async () => {
    const res = await postFeedback({ page: 'guides/TROUBLESHOOTING.md', vote: 'sideways' });
    expect(res.status).toBe(400);
  });

  it('rejects a missing or empty page with 400', async () => {
    const resMissing = await postFeedback({ vote: 'up' });
    expect(resMissing.status).toBe(400);
    const resEmpty = await postFeedback({ page: '   ', vote: 'down' });
    expect(resEmpty.status).toBe(400);
  });
});

describe('POST /docs/feedback persistence', () => {
  it('accepts a valid vote and appends it to the feedback file', async () => {
    const res = await postFeedback({ page: 'guides/TROUBLESHOOTING.md', vote: 'up' }, '10.0.0.1');
    expect(res.status).toBe(200);
    expect(existsSync(feedbackFile)).toBe(true);
    const entries = JSON.parse(readFileSync(feedbackFile, 'utf-8'));
    expect(Array.isArray(entries)).toBe(true);
    const last = entries[entries.length - 1];
    expect(last.page).toBe('guides/TROUBLESHOOTING.md');
    expect(last.vote).toBe('up');
    expect(typeof last.at).toBe('string');
  });

  it('appends multiple votes in order', async () => {
    await postFeedback({ page: 'guides/SECURITY.md', vote: 'down' }, '10.0.0.2');
    await postFeedback({ page: 'guides/SECURITY.md', vote: 'up' }, '10.0.0.2');
    const entries = JSON.parse(readFileSync(feedbackFile, 'utf-8'));
    expect(entries.length).toBeGreaterThanOrEqual(3);
    expect(entries[entries.length - 2].vote).toBe('down');
    expect(entries[entries.length - 1].vote).toBe('up');
  });
});

describe('POST /docs/feedback rate limit', () => {
  it('throttles an IP beyond the per-minute vote budget with 429', async () => {
    const ip = '203.0.113.99';
    let lastStatus = 0;
    for (let i = 0; i < FEEDBACK_RATE_LIMIT + 1; i++) {
      const res = await postFeedback({ page: 'guides/RATE.md', vote: 'up' }, ip);
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});
