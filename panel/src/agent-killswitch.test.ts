// GNORM CW1 — Filtro Gandalf prueba 1: with the agent off no mutation or generation completes.
import { afterEach, describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { readFileSync } from 'node:fs';
import { agentKillSwitchMiddleware, AgentDisabledError, isAgentEnabled, assertAgentEnabled, OAUTH_CALLBACK } from './agent-killswitch';
import { setAppSetting } from './db';

const saved = { a: process.env.AGENT_ENABLED, m: process.env.MCP_ENABLED };
afterEach(() => {
  for (const [k, v] of [['AGENT_ENABLED', saved.a], ['MCP_ENABLED', saved.m]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  setAppSetting('agent_enabled', 'true');
});

function app() {
  let writes = 0;
  const a = new Hono();
  a.use('*', agentKillSwitchMiddleware());
  a.post('/admin/campaigns/:id/delete', (c) => { writes++; return c.text('deleted'); });
  a.get('/admin/campaigns', (c) => c.text('list'));
  a.post('/admin/login', (c) => c.text('login'));
  return { a, writes: () => writes };
}

describe('agent kill-switch (Zero Blind Buttons)', () => {
  test('default (nothing set) = enabled, mutation passes', async () => {
    delete process.env.AGENT_ENABLED; delete process.env.MCP_ENABLED;
    const { a, writes } = app();
    expect((await a.request('/admin/campaigns/1/delete', { method: 'POST' })).status).toBe(200);
    expect(writes()).toBe(1);
  });

  for (const [k, v] of [['AGENT_ENABLED', 'false'], ['MCP_ENABLED', '0'], ['AGENT_ENABLED', ' OFF ']] as const) {
    test(`${k}=${v} -> mutation 503 problem+json, handler never runs`, async () => {
      process.env[k] = v;
      const { a, writes } = app();
      const r = await a.request('/admin/campaigns/1/delete', { method: 'POST' });
      expect(r.status).toBe(503);
      expect(r.headers.get('content-type')).toContain('application/problem+json');
      expect((await r.json()).code).toBe('agent_disabled');
      expect(writes()).toBe(0);
    });
  }

  test('agent off: reads and login still work', async () => {
    process.env.AGENT_ENABLED = 'false';
    const { a } = app();
    expect((await a.request('/admin/campaigns')).status).toBe(200);
    expect((await a.request('/admin/login', { method: 'POST' })).status).toBe(200);
    expect((await a.request('/admin/login/x', { method: 'POST' })).status).toBe(503);
  });

  test('MCP_ENABLED=false wins even when AGENT_ENABLED=true (fail closed, exam finding)', () => {
    process.env.AGENT_ENABLED = 'true'; process.env.MCP_ENABLED = 'false';
    expect(isAgentEnabled()).toBe(false);
  });

  test('agent off: GET OAuth callbacks (they save connected accounts) are blocked too', async () => {
    process.env.AGENT_ENABLED = 'false';
    let saved = 0;
    const a = new Hono();
    a.use('*', agentKillSwitchMiddleware());
    a.get('/admin/linkedin/callback', (c) => { saved++; return c.text('saved'); });
    a.get('/admin/campaigns', (c) => c.text('list'));
    expect((await a.request('/admin/linkedin/callback?code=x')).status).toBe(503);
    expect(saved).toBe(0);
    expect((await a.request('/admin/campaigns')).status).toBe(200);
    process.env.AGENT_ENABLED = 'true';
    expect((await a.request('/admin/linkedin/callback?code=x')).status).toBe(200);
  });

  test('app setting agent_enabled=false disables when no env is set', () => {
    delete process.env.AGENT_ENABLED; delete process.env.MCP_ENABLED;
    setAppSetting('agent_enabled', 'false');
    expect(isAgentEnabled()).toBe(false);
  });

  test('env wins over app setting', () => {
    process.env.AGENT_ENABLED = 'true';
    setAppSetting('agent_enabled', 'false');
    expect(isAgentEnabled()).toBe(true);
  });

  // Static check (other test files mock './llm' globally, so a runtime call is not reliable here):
  // every generation entry point must call assertAgentEnabled() as its first statement.
  test('every generation entry point is guarded by assertAgentEnabled()', () => {
    const entries: Array<[string, string]> = [
      ['src/llm.ts', 'generateContent'], ['src/llm.ts', 'chatWithSchema'], ['src/llm.ts', 'generateWithConfig'],
      ['src/image-generation.ts', 'generateImage'], ['src/image.ts', 'generateImageVariants'],
      ['src/audio-generation.ts', 'generateAudio'], ['src/video.ts', 'generateVideo'], ['src/video-generation.ts', 'generateVideoWithFallback'],
      // Every outbound send/publish (exam rehearsal r3: jobs must not publish or email behind a stopped agent).
      ['src/email-sender.ts', 'sendCampaign'], ['src/email-sender.ts', 'sendEmail'], ['src/wordpress-connector.ts', 'publishToWordPress'],
      ['src/reviews.ts', 'sendReviewReply'], ['src/instagram.ts', 'postToInstagram'], ['src/facebook.ts', 'postToFacebookPage'],
      ['src/bluesky.ts', 'postToBluesky'], ['src/twitch.ts', 'publishToTwitch'], ['src/telegram.ts', 'sendTelegramMessage'],
      ['src/telegram.ts', 'publishToTelegram'], ['src/pinterest.ts', 'postToPinterest'], ['src/linkedin.ts', 'postToLinkedIn'],
      ['src/linkedin.ts', 'postToLinkedInCommunity'], ['src/envialosimple.ts', 'sendCampaign'], ['src/twitter.ts', 'postToTwitter'],
      ['src/twitter.ts', 'postToTwitterWithMedia'], ['src/tiktok.ts', 'postToTiktok'], ['src/index.ts', 'publishToBlog'],
      ['src/slack-notify.ts', 'sendSlackNotification'], ['src/embeddings.ts', 'generateEmbedding'], ['src/embeddings.ts', 'generateEmbeddingPinned'],
      ['src/llm.ts', 'analyzeImageForEditing'], ['src/image-generation.ts', 'describeImageForEditing'],
    ];
    for (const [file, fn] of entries) {
      const src = readFileSync(file, 'utf8');
      const m = new RegExp(`(export )?(async )?function ${fn}\\(`).exec(src);
      expect(m).not.toBeNull();
      // the first statement after the signature must be the guard
      const after = src.slice(m!.index, m!.index + 1200);
      expect(after).toMatch(/\{\n\s*assertAgentEnabled\(\);/);
      // nothing but the signature before the guard (no statement can run first)
      const head = after.slice(0, after.search(/\{\n\s*assertAgentEnabled\(\);/));
      expect(head).not.toMatch(/\{\n\s*[a-z]/);
    }
    expect(() => { process.env.AGENT_ENABLED = 'false'; assertAgentEnabled(); }).toThrow(AgentDisabledError);
  });

  test('flags fail closed: any set value that is not an explicit ON turns the agent off', () => {
    const prev = process.env.AGENT_ENABLED;
    try {
      for (const v of ['disabled', 'nope', '', 'FALSE', '0']) { process.env.AGENT_ENABLED = v; expect([v, isAgentEnabled()]).toEqual([v, false]); }
      for (const v of ['true', '1', 'on', 'YES']) { process.env.AGENT_ENABLED = v; expect([v, isAgentEnabled()]).toEqual([v, true]); }
    } finally { if (prev === undefined) delete process.env.AGENT_ENABLED; else process.env.AGENT_ENABLED = prev; }
  });
  test('every OAuth callback GET (incl. page-callback / community-callback) is refused at the middleware', () => {
    for (const p of ['/admin/linkedin/callback', '/admin/linkedin/page-callback', '/admin/linkedin/community-callback', '/admin/x/oauth/callback', '/admin/y/oauth-callback'])
      expect([p, OAUTH_CALLBACK.test(p)]).toEqual([p, true]);
  });
  test('the social-accounts health-check scheduler is agent-aware too', () => {
    expect(readFileSync('src/social-intel/accounts.ts', 'utf8')).toContain('if (!isAgentEnabled()) return; // GNORM CW1');
  });
  test('scheduler: every background job is skipped while the agent is off (block-scoped setInterval shadow)', () => {
    const src = readFileSync('src/index.ts', 'utf8');
    const at = src.indexOf('const setInterval = (fn: () => void, ms?: number) => globalThis.setInterval(() => { if (isAgentEnabled()) fn(); }, ms);');
    expect(at).toBeGreaterThan(-1);
    expect(src.indexOf('publishScheduledPosts().catch', at)).toBeGreaterThan(at); // scheduled publishing registered after the shadow
    expect(src.indexOf('sendScheduledReports', at)).toBeGreaterThan(at);
  });
});
