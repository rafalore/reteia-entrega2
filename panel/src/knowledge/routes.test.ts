/**
 * routes.test.ts - Tests for the knowledge admin API router.
 *
 * Covers the request/response contract the wizard (views.ts) relies on:
 * /base returning a `base` object with forbidden_phrases as an array, the
 * source aliases the wizard sends (uri/extracted_text), multipart file
 * upload, draft saving via POST /versions and the preformatted diff string.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterAll } from 'bun:test';
import { db, upsertBrandKnowledgeBase } from '../db';
import { createKnowledgeRoutes } from './routes';

const COMPANY = 9402;

/** requireAuth stand-in: injects a fixed admin user like index.ts does. */
const requireAuth = (handler: (c: any, user: any) => Promise<Response> | Response) => {
  return async (c: any) => {
    const user = { username: 'tester', role: 'admin' };
    c.set('user', user);
    return handler(c, user);
  };
};

const app = createKnowledgeRoutes(requireAuth as any);

describe('knowledge routes', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM prompt_versions WHERE company_id = ?').run(COMPANY);
    db.prepare('DELETE FROM knowledge_sources WHERE company_id = ?').run(COMPANY);
    db.prepare('DELETE FROM brand_knowledge_base WHERE company_id = ?').run(COMPANY);
  });

  afterAll(() => {
    db.prepare('DELETE FROM prompt_versions WHERE company_id = ?').run(COMPANY);
    db.prepare('DELETE FROM knowledge_sources WHERE company_id = ?').run(COMPANY);
    db.prepare('DELETE FROM brand_knowledge_base WHERE company_id = ?').run(COMPANY);
  });

  it('GET /base returns { success, base } with forbidden_phrases as array', async () => {
    upsertBrandKnowledgeBase(COMPANY, {
      identity: 'Somos Comway',
      forbidden_phrases: JSON.stringify(['spam de marca', 'clickbait']),
    });
    const res = await app.request(`/base?company_id=${COMPANY}`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.base.identity).toBe('Somos Comway');
    expect(data.base.forbidden_phrases).toEqual(['spam de marca', 'clickbait']);
  });

  it('GET /base returns base null when no KB exists', async () => {
    const res = await app.request(`/base?company_id=${COMPANY}`);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.base).toBeNull();
  });

  it('PUT /base accepts forbidden_phrases as an array of strings', async () => {
    const res = await app.request(`/base?company_id=${COMPANY}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        company_id: COMPANY,
        identity: 'Marca test',
        forbidden_phrases: ['frase mala', 'otra frase'],
      }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.base.forbidden_phrases).toEqual(['frase mala', 'otra frase']);
  });

  it('POST /sources accepts the wizard QA aliases uri/extracted_text', async () => {
    const res = await app.request('/sources', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        company_id: COMPANY,
        type: 'qa',
        uri: '¿Qué servicios ofrecen?',
        extracted_text: 'Conectividad y datacenter.',
      }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.source.type).toBe('qa');
    expect(data.source.uri).toBe('¿Qué servicios ofrecen?');
    expect(data.source.extracted_text).toContain('Conectividad y datacenter.');
  });

  it('POST /sources accepts multipart file upload with type pdf/docx', async () => {
    const form = new FormData();
    form.append('company_id', String(COMPANY));
    form.append('type', 'pdf');
    form.append('file', new Blob(['%PDF-dummy'], { type: 'application/pdf' }), 'guia.pdf');
    const res = await app.request('/sources', { method: 'POST', body: form });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.source.type).toBe('pdf');
    expect(data.source.uri).toBe('guia.pdf');
  });

  it('POST /sources multipart rechaza archivos que superan el tope de knowledge (10 MB)', async () => {
    const big = new Blob([Buffer.alloc(10 * 1024 * 1024 + 1)], { type: 'application/pdf' });
    const form = new FormData();
    form.append('company_id', String(COMPANY));
    form.append('type', 'pdf');
    form.append('file', big, 'manual.pdf');
    const res = await app.request('/sources', { method: 'POST', body: form });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toContain('supera el máximo');
    expect(data.error).toContain('10 MB');
    const remaining = db.prepare('SELECT COUNT(*) AS n FROM knowledge_sources WHERE company_id = ?').get(COMPANY) as { n: number };
    expect(remaining.n).toBe(0);
  });

  it('POST /sources multipart rechaza extensiones fuera de la allowlist de knowledge', async () => {
    const form = new FormData();
    form.append('company_id', String(COMPANY));
    form.append('type', 'document');
    form.append('file', new Blob(['MZ'], { type: 'application/x-msdownload' }), 'setup.exe');
    const res = await app.request('/sources', { method: 'POST', body: form });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toContain('.exe');
  });

  it('POST /sources base64 rechaza contenido que supera el tope de knowledge', async () => {
    const big = Buffer.alloc(11 * 1024 * 1024).toString('base64');
    const res = await app.request('/sources', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ company_id: COMPANY, type: 'document', filename: 'manual.pdf', content_base64: big }),
    });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toContain('supera el máximo');
  });

  it('POST /versions saves a draft and returns version plus id', async () => {
    const res = await app.request('/versions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ company_id: COMPANY, scope: 'linkedin', content: 'prompt de prueba' }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.version.status).toBe('draft');
    expect(data.version.created_by).toBe('tester');
    expect(data.id).toBe(data.version.id);
  });

  it('POST /versions rejects empty scope or content', async () => {
    const res = await app.request('/versions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ company_id: COMPANY, scope: '', content: 'x' }),
    });
    expect(res.status).toBe(400);
  });

  it('GET /versions/diff returns a preformatted string diff', async () => {
    const save = async (content: string) => {
      const res = await app.request('/versions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ company_id: COMPANY, scope: 'blog_seo', content }),
      });
      return (await res.json()).version.id as number;
    };
    const a = await save('línea uno\nlínea dos');
    const b = await save('línea uno\nlínea tres');
    const res = await app.request(`/versions/diff?a=${a}&b=${b}&company_id=${COMPANY}`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(typeof data.diff).toBe('string');
    expect(data.diff).toContain('- línea dos');
    expect(data.diff).toContain('+ línea tres');
    expect(data.diff).toContain('  línea uno');
  });
});
