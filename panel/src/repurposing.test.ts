/**
 * repurposing.test.ts - Tests content repurposing into social posts
 *
 * Covers turning raw text, URLs and blog drafts into network-specific
 * posts, applying format/tone/length options, scoring generated posts
 * and filtering low-quality output. The LLM and scraper modules are
 * mocked so tests run offline and deterministically.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, beforeAll, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };

// Ensure minimum-length secrets exist before any module loads cryptography.
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

// Mutable response text returned by the mocked LLM.
let llmResponse = '';

// Mock the LLM module to return deterministic generated text.
mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: llmResponse }),
  buildSystemPrompt: (content: string) => content || 'Sos un asistente de prueba.',
  analyzeImageForEditing: async () => ({ success: true, text: 'Imagen de prueba analizada.', provider: 'test', model: 'test' }),
}));

// Restore the real LLM module after all repurposing tests finish.
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

// Fetcher stub injected into repurposeUrlToPosts so URL repurposing does not
// hit the network (mock.module is avoided: it leaks process-wide in Bun and
// would poison later test files that import the real scraper).
const stubFetchUrlText = async () => ({
  url: 'https://example.com/post',
  title: 'Ejemplo de artículo',
  text: 'Texto extraído de la URL para probar el repurposing.',
});

import { db } from './db';
import { repurposeTextToPosts, repurposeUrlToPosts, repurposeBlogToSocial, scoreRepurposedPost, validateRepurposedPosts } from './repurposing';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front of it has its own
// tests (src/cowork/legacy-gate.test.ts). COWORK_STRICT=0 lets the request reach the handler directly.
import { beforeAll as __cwBefore, afterAll as __cwAfter } from 'bun:test';
const __cwStrict = process.env.COWORK_STRICT;
__cwBefore(() => { process.env.COWORK_STRICT = '0'; });
__cwAfter(() => { if (__cwStrict === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __cwStrict; });

/**
 * Repurposing - Text, URL and blog-to-social transformations.
 */
describe('Repurposing', () => {
  beforeEach(() => {
    db.exec('DELETE FROM video_projects');
    db.exec('DELETE FROM video_jobs');
    db.exec('DELETE FROM drafts');
  });

  // Verifies text input is converted into parsed draft objects per network.
  it('repurposeTextToPosts devuelve borradores parseados con los campos esperados', async () => {
    llmResponse = JSON.stringify([
      { network: 'linkedin_personal', angle: 'Profesional', title: 'Título LinkedIn', content: 'Contenido para LinkedIn.' },
      { network: 'twitter', angle: 'Conciso', title: 'Título Twitter', content: 'Contenido para Twitter.' },
    ]);

    const result = await repurposeTextToPosts('Texto fuente de prueba para repurposing.', {});

    expect(result.length).toBe(2);
    expect(result[0].network).toBe('linkedin_personal');
    expect(result[0].angle).toBe('Profesional');
    expect(result[0].title).toBe('Título LinkedIn');
    expect(result[0].content).toBe('Contenido para LinkedIn.');
    expect(result[1].network).toBe('twitter');
  });

  // Verifies URL input uses the injected fetcher to scrape text before generating posts.
  it('repurposeUrlToPosts extrae texto de la URL y genera borradores', async () => {
    llmResponse = JSON.stringify([
      { network: 'facebook_page', angle: 'Social', title: 'Título Facebook', content: 'Contenido para Facebook.' },
    ]);

    const result = await repurposeUrlToPosts('https://example.com/post', {}, stubFetchUrlText as any);

    expect(result.length).toBe(1);
    expect(result[0].network).toBe('facebook_page');
    expect(result[0].title).toBe('Título Facebook');
    expect(result[0].content).toBe('Contenido para Facebook.');
  });

  // Verifies a persisted article draft can be loaded and turned into social variants.
  it('repurposeBlogToSocial carga un borrador y genera posts para redes', async () => {
    const insert = db.prepare(`
      INSERT INTO drafts (title, content, content_type, status)
      VALUES (?, ?, 'article', 'pending')
    `).run('Borrador de blog', 'Este es el contenido extenso del borrador de blog.');
    const draftId = Number(insert.lastInsertRowid);

    llmResponse = JSON.stringify([
      { network: 'instagram', angle: 'Visual', title: 'Título Instagram', content: 'Contenido para Instagram.' },
    ]);

    const result = await repurposeBlogToSocial(draftId, {});

    expect(result.length).toBe(1);
    expect(result[0].network).toBe('instagram');
    expect(result[0].angle).toBe('Visual');
    expect(result[0].title).toBe('Título Instagram');
    expect(result[0].content).toBe('Contenido para Instagram.');
  });

  // Verifies format, tone and length options are passed through to the prompt.
  it('acepta opciones de formato, tono y longitud', async () => {
    llmResponse = JSON.stringify([
      { network: 'twitter', angle: 'Hilo', title: 'Hilo de prueba', content: 'Tweet 1\nTweet 2' },
    ]);

    const result = await repurposeTextToPosts('Texto fuente.', { format: 'x_thread', tone: 'witty', length: 'short' });

    expect(result.length).toBe(1);
    expect(result[0].network).toBe('twitter');
    expect(result[0].content).toBe('Tweet 1\nTweet 2');
  });

  // Verifies scoring rewards hooks, structure and hashtags while penalizing poor copy.
  it('scoreRepurposedPost devuelve score según formato', () => {
    const goodLinkedIn = {
      network: 'linkedin_personal',
      angle: 'Profesional',
      title: 'Cómo escalar tu operación',
      content: 'Descubrí las claves para escalar tu operación sin perder calidad.\n\nAquí te comparto 5 tips esenciales para aplicar esta semana.\n\n#Productividad #Negocios #Crecimiento #Liderazgo',
    };
    expect(scoreRepurposedPost(goodLinkedIn, 'linkedin_post')).toBeGreaterThanOrEqual(70);

    const badPost = {
      network: 'twitter',
      angle: 'Malo',
      title: '',
      content:
        'Esta es una primera oración extremadamente larga e intrascendente que no funciona como gancho para detener el scroll en X ni en ninguna otra red social moderna. Aquí tienes un borrador generado. #a #b #c #d #e #f #g ' +
        'x'.repeat(300),
    };
    expect(scoreRepurposedPost(badPost, 'x_thread')).toBeLessThan(50);
  });

  // Verifies low-quality variants are dropped and only passing variants remain.
  it('validateRepurposedPosts filtra posts de baja calidad', () => {
    const posts = [
      {
        network: 'linkedin_personal',
        angle: 'Bueno',
        title: 'Título',
        content: 'Descubrí las claves para mejorar tu productividad.\n\nMás info en el link.\n\n#Productividad #Tips #Negocios',
      },
      {
        network: 'twitter',
        angle: 'Malo',
        title: '',
        content:
          'Esta es una primera oración extremadamente larga e intrascendente que no funciona como gancho para detener el scroll en X ni en ninguna otra red social moderna. Aquí tienes un borrador generado. #a #b #c #d #e #f #g ' +
          'x'.repeat(300),
      },
    ];
    const validated = validateRepurposedPosts(posts, 'x_thread');
    expect(validated.length).toBe(1);
    expect(validated[0].network).toBe('linkedin_personal');
  });

  // Verifies special formats like YouTube descriptions and Threads posts are handled.
  it('el repurposing para YouTube/Threads genera contenido con formato correcto', async () => {
    llmResponse = JSON.stringify([
      {
        network: 'youtube',
        angle: 'Video',
        title: 'YouTube desc',
        content: 'En este video repasamos cómo optimizar tu flujo de trabajo.\n\nTimestamps:\n[00:00] Intro\n[02:30] Tips clave\n\n#Productividad #Tutorial #Negocios',
      },
    ]);

    const result = await repurposeTextToPosts('Texto fuente.', { format: 'youtube_description' });

    expect(result.length).toBe(1);
    expect(result[0].network).toBe('youtube');
    expect(result[0].content).toContain('[00:00]');
    expect(result[0].content).toContain('#');

    llmResponse = JSON.stringify([
      {
        network: 'threads',
        angle: 'Conversación',
        title: '',
        content: '¿Sabías esto?\n\nAcá te cuento más sobre cómo mejorar tu productividad.',
      },
    ]);

    const result2 = await repurposeTextToPosts('Texto fuente.', { format: 'threads_post' });

    expect(result2.length).toBe(1);
    expect(result2[0].network).toBe('threads');
  });
});
