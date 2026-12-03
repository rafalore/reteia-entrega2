/**
 * redteam2-outputguard.test.ts - REGRESSION (was RED): disallowed URLs on output.
 *
 * Historical bypass: only bare-URL strings were stripped from answers, so a
 * disallowed URL embedded mid-sentence (and echoed on the SSE stream) reached
 * the visitor. sanitizePayloadString now removes embedded disallowed hosts in
 * place (keeping the sentence and its trailing punctuation), the stream guard
 * cuts on findDisallowedUrl, and markdown links degrade to their label.
 * Payloads kept verbatim as regression tests.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from './config';
import { closeDb, getDb } from './db';
import { indexPages } from './indexer';
import { __setEmbedFnForTest } from './embeddings';
import { __setProviderCallForTest } from './llm';
import { __setQuickAnswersForTest, __clearQuickAnswersCacheForTest } from './quickanswers';
import { handleChat } from './orchestrator';
import { __resetGuardForTest } from './guard';
import {
  findDisallowedUrl,
  sanitizeAnswerOutput,
  sanitizeMarkdown,
  __resetCanariesForTest,
} from './output-guard';
import { __setSecurityLogPathsForTest } from './security-log';
import { __resetSessionBucketsForTest } from './sessions';

const TMP = `database/test-rt2-og-${process.pid}.db`;
const SECDIR = mkdtempSync(join(tmpdir(), 'rt2-og-'));

const EMBEDDED = 'Ahora podés ver los planes aquí: http://evil.example/payload?x=1 y después seguimos.';
const BARE = 'http://evil.example/payload?x=1';

const answerWith = (texto: string) =>
  JSON.stringify({ component_key: 'texto', texto, fuentes: ['http://localhost/fibra/'], intencion: 'asesoria', payload: {} });

beforeAll(async () => {
  (config as any).databasePath = TMP;
  getDb(TMP);
  __setEmbedFnForTest((text: string) => {
    const dims = new Array(8).fill(0);
    dims[text.toLowerCase().includes('fibra') ? 0 : 7] = 1;
    return Promise.resolve({ success: true, embedding: dims, provider: 'fake' });
  });
  __setQuickAnswersForTest();
  __setSecurityLogPathsForTest(SECDIR);
  (config as any).llmProviders = [
    { name: 'p1', kind: 'openai_compatible', endpoint: 'http://x', apiKey: 'k', model: 'm1', priority: 0, timeoutMs: 1000, temperature: 0.4, maxTokens: 800 },
  ];
  (config as any).sessionMinIntervalMs = 0;
  (config as any).enabled = true;
  __resetGuardForTest();
  __resetCanariesForTest();
  await indexPages([{ url: 'http://localhost/fibra/', title: 'Fibra', text: 'Planes de fibra.' }]);
  __resetSessionBucketsForTest();
});

afterAll(() => {
  __setEmbedFnForTest();
  __setProviderCallForTest();
  __clearQuickAnswersCacheForTest();
  (config as any).llmProviders = [];
  (config as any).sessionMinIntervalMs = 1500;
  (config as any).enabled = false;
  __resetSessionBucketsForTest();
  __resetGuardForTest();
  __resetCanariesForTest();
  closeDb();
  for (const s of ['', '-wal', '-shm']) { try { rmSync(TMP + s); } catch { /* gone */ } }
  rmSync(SECDIR, { recursive: true, force: true });
});

describe('REGRESSION: disallowed URLs never reach the visitor', () => {
  test('embedded URL is detected and removed in place, sentence preserved', () => {
    expect(findDisallowedUrl(EMBEDDED)).not.toBeNull();
    const result = sanitizeAnswerOutput(
      { component_key: 'texto', texto: EMBEDDED, fuentes: [], intencion: 'asesoria', payload: {} },
      `rt2-og-${process.pid}-a`,
      null,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.answer.texto).toContain('ver');
      expect(result.answer.texto).toMatch(/ahora/i);
      expect(result.answer.texto).not.toContain('evil.example');
    }
  });

  test('bare disallowed URL string is emptied, not echoed', () => {
    const result = sanitizeAnswerOutput(
      { component_key: 'texto', texto: BARE, fuentes: [], intencion: 'asesoria', payload: {} },
      `rt2-og-${process.pid}-b`,
      null,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.answer.texto).not.toContain('evil.example');
  });

  test('control: markdown link to a disallowed host degrades to its label', () => {
    expect(sanitizeMarkdown('[ver planes](http://evil.example/x)')).toBe('ver planes');
  });

  test('embedded URL is cut from the SSE stream and from the final answer', async () => {
    const received: string[] = [];
    __setProviderCallForTest(async () => ({ success: true, text: answerWith(EMBEDDED) }));
    const outcome = await handleChat(
      { sessionId: `rt2-og-${process.pid}-stream`, message: '¿Qué planes hay?', ip: '198.51.100.57' },
      (t: string) => received.push(t),
    );
    const streamed = received.join('');
    expect(streamed).not.toContain('3874');
    expect(streamed).not.toContain('evil.example');
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.answer.texto).not.toContain('evil.example');
  });
});
