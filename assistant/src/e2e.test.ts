/**
 * e2e.test.ts - Live-server E2E: real TCP listener, real fetch, full public
 * circuit (CW-147): health gate → CORS preflight → chat → lead capture,
 * against a stubbed LLM/embed provider (no external network).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { serve, type ServerType } from '@hono/node-server';
import { rmSync } from 'node:fs';
import { config } from './config';
import { closeDb, getDb } from './db';
import { buildApp } from './server';
import { indexPages } from './indexer';
import { __setEmbedFnForTest } from './embeddings';
import { __setProviderCallForTest } from './llm';

const TMP = `database/test-e2e-${process.pid}.db`;

const CHAT_ANSWER = JSON.stringify({
  component_key: 'card',
  texto: 'Fibra para empresas',
  fuentes: ['http://localhost/fibra/'],
  intencion: 'planes',
  payload: { title: 'Ver planes', href: 'http://localhost/fibra/' },
});

let server: ServerType;
let base: string;

function fakeEmbed(text: string) {
  const dims = new Array(8).fill(0);
  if (text.toLowerCase().includes('fibra')) dims[0] = 1;
  return Promise.resolve({ success: true, embedding: dims, provider: 'fake' });
}

beforeAll(async () => {
  (config as any).databasePath = TMP;
  (config as any).enabled = true;
  (config as any).adminToken = 'e2e-admin-token';
  (config as any).llmProviders = [
    { name: 'stub', kind: 'openai_compatible', endpoint: 'http://stub', apiKey: 'k', model: 'm', priority: 0, timeoutMs: 1000, temperature: 0.4, maxTokens: 800 },
  ];
  getDb(TMP);
  __setEmbedFnForTest(fakeEmbed);
  __setProviderCallForTest(async () => ({ success: true, text: CHAT_ANSWER }));
  await indexPages([{ url: 'http://localhost/fibra/', title: 'Fibra', text: 'Planes de fibra.' }]);

  const app = buildApp();
  const listening = new Promise<number>((resolve) => {
    server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info) => resolve(info.port));
  });
  base = `http://127.0.0.1:${await listening}`;
});

afterAll(() => {
  __setEmbedFnForTest();
  __setProviderCallForTest();
  (config as any).enabled = false;
  (config as any).adminToken = '';
  (config as any).llmProviders = [];
  server?.close();
  closeDb();
  for (const suffix of ['', '-wal', '-shm']) {
    try { rmSync(TMP + suffix); } catch { /* already gone */ }
  }
});

describe('E2E over a real HTTP listener (CW-147)', () => {
  test('health gate answers ok with enabled/provider_healthy/indexed_pages', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body).toMatchObject({ status: 'ok', enabled: true, provider_healthy: true });
    expect(body.indexed_pages).toBeGreaterThan(0);
  });

  test('CORS preflight: pinned origin gets ACAO, foreign origin does not', async () => {
    const good = await fetch(`${base}/api/chat`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://www.comway.com.ar', 'Access-Control-Request-Method': 'POST' },
    });
    expect(good.status).toBe(204);
    expect(good.headers.get('access-control-allow-origin')).toBe('https://www.comway.com.ar');

    const evil = await fetch(`${base}/api/chat`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
    });
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('full circuit: chat answers with sources and a lead is captured', async () => {
    const chat = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://comway.com.ar' },
      body: JSON.stringify({ message: 'qué fibra tienen' }),
    });
    expect(chat.status).toBe(200);
    expect(chat.headers.get('access-control-allow-origin')).toBe('https://comway.com.ar');
    const chatBody = (await chat.json()) as any;
    expect(chatBody.ok).toBe(true);
    expect(chatBody.answer.component_key).toBe('card');
    expect(chatBody.answer.fuentes).toContain('http://localhost/fibra/');

    const lead = await fetch(`${base}/api/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://comway.com.ar' },
      body: JSON.stringify({ nombre: 'E2E', email: 'e2e@x.com', origen: 'assistant-widget', url: `${base}/ar/` }),
    });
    expect(lead.status).toBe(201);
    const leadBody = (await lead.json()) as any;
    expect(leadBody.ok).toBe(true);

    const leads = await fetch(`${base}/api/admin/leads`, {
      headers: { Authorization: 'Bearer e2e-admin-token' },
    });
    const leadsBody = (await leads.json()) as any;
    expect(leadsBody.leads.map((l: any) => l.email)).toContain('e2e@x.com');
  });
});
