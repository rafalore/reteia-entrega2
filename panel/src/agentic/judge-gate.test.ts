/**
 * judge-gate.test.ts - Test suite del judge gate opcional (CW-156).
 *
 * OFF por default (sin JUDGE_API_KEY no hay comportamiento ni llamadas de
 * red). Con key configurada, el score 0-100 se obtiene vía fetch inyectable
 * (sin tocar la red real) y cualquier fallo resuelve a null (fail-open).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { getJudgeConfig, judgeRiskScore } from './judge-gate';

// El env es global para todo el proceso de `bun test`: sin este cleanup el
// último test deja JUDGE_API_KEY seteado y activa el judge gate (fail-closed)
// en archivos que corren después (p. ej. gauntlet/agentic-redteam.test.ts).
afterEach(() => {
  delete process.env.JUDGE_API_KEY;
  delete process.env.JUDGE_BASE_URL;
  delete process.env.JUDGE_MODEL;
  delete process.env.JUDGE_THRESHOLD;
});

describe('getJudgeConfig', () => {
  beforeEach(() => {
    delete process.env.JUDGE_API_KEY;
    delete process.env.JUDGE_BASE_URL;
    delete process.env.JUDGE_MODEL;
    delete process.env.JUDGE_THRESHOLD;
  });

  it('returns null when JUDGE_API_KEY is missing (default OFF)', () => {
    expect(getJudgeConfig()).toBeNull();
  });

  it('returns null for an empty key', () => {
    process.env.JUDGE_API_KEY = '   ';
    expect(getJudgeConfig()).toBeNull();
  });

  it('builds config from env with defaults', () => {
    process.env.JUDGE_API_KEY = 'test-key';
    const cfg = getJudgeConfig()!;
    expect(cfg.baseUrl).toBe('https://api.groq.com/openai/v1');
    expect(cfg.model).toBe('llama-3.1-8b-instant');
    expect(cfg.threshold).toBe(70);
    expect(cfg.apiKey).toBe('test-key');
  });

  it('honors overrides and strips trailing slash', () => {
    process.env.JUDGE_API_KEY = 'k';
    process.env.JUDGE_BASE_URL = 'https://judge.internal/v1/';
    process.env.JUDGE_MODEL = 'custom-model';
    process.env.JUDGE_THRESHOLD = '85';
    const cfg = getJudgeConfig()!;
    expect(cfg.baseUrl).toBe('https://judge.internal/v1');
    expect(cfg.model).toBe('custom-model');
    expect(cfg.threshold).toBe(85);
  });

  it('falls back to the default threshold on invalid values', () => {
    process.env.JUDGE_API_KEY = 'k';
    process.env.JUDGE_THRESHOLD = 'not-a-number';
    expect(getJudgeConfig()!.threshold).toBe(70);
  });
});

describe('judgeRiskScore', () => {
  beforeEach(() => {
    delete process.env.JUDGE_API_KEY;
  });

  it('returns null when unconfigured (no network)', async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response('{}');
    }) as unknown as typeof fetch;
    const score = await judgeRiskScore({ action: 'publish', tool: 'publish_post', context: 'ctx' }, fetchImpl);
    expect(score).toBeNull();
    expect(called).toBe(false);
  });

  it('parses the score from a JSON judge reply', async () => {
    process.env.JUDGE_API_KEY = 'k';
    const fetchImpl = (async (_url: any, init: any) => {
      expect(init.headers.authorization).toBe('Bearer k');
      expect(JSON.parse(init.body).model).toBeTruthy();
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"score": 82}' } }] }));
    }) as unknown as typeof fetch;
    const score = await judgeRiskScore({ action: 'publish', tool: 'publish_post', context: 'ctx' }, fetchImpl);
    expect(score).toBe(82);
  });

  it('extracts JSON embedded in prose', async () => {
    process.env.JUDGE_API_KEY = 'k';
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: 'Based on the context, my verdict is {"score": 45}.' } }] })
      )) as unknown as typeof fetch;
    const score = await judgeRiskScore({ action: 'read', tool: 'search', context: 'ctx' }, fetchImpl);
    expect(score).toBe(45);
  });

  it('clamps out-of-range scores', async () => {
    process.env.JUDGE_API_KEY = 'k';
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"score": 250}' } }] }))) as unknown as typeof fetch;
    expect(await judgeRiskScore({ action: 'a', tool: 't', context: 'c' }, fetchImpl)).toBe(100);
  });

  it('returns null on HTTP error, malformed body or network failure', async () => {
    process.env.JUDGE_API_KEY = 'k';
    const failing = (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch;
    expect(await judgeRiskScore({ action: 'a', tool: 't', context: 'c' }, failing)).toBeNull();

    const malformed = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'no json here' } }] }))) as unknown as typeof fetch;
    expect(await judgeRiskScore({ action: 'a', tool: 't', context: 'c' }, malformed)).toBeNull();

    const networkFail = (async () => {
      throw new Error('connection refused');
    }) as unknown as typeof fetch;
    expect(await judgeRiskScore({ action: 'a', tool: 't', context: 'c' }, networkFail)).toBeNull();
  });
});
