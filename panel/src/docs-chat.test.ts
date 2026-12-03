/**
 * docs-chat.test.ts - Unit tests for the documentation chatbot.
 *
 * Covers section chunking metadata, term retrieval ranking (title matches
 * outrank body-only matches), unauthenticated access parity with /admin/docs,
 * the context-only system prompt, and the no-LLM fallback answers.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, afterAll, beforeAll, mock } from 'bun:test';
import { execFileSync } from 'child_process';
import { resolve } from 'path';

/* Deterministic LLM/embeddings doubles: the public chat tests exercise the
 * retrieval + answer plumbing, not the network. Embedding "failure" also
 * covers the terms-only fallback path of rankPublicChunks. */
mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: 'Respuesta de prueba del asistente público de documentación.' }),
}));
const KEYWORD_FALLBACK_MODEL = 'keyword-fallback:v1';
const EMBEDDING_MODEL_META_KEY = 'embedding_model';
const dominantEmbeddingModel = (models: Array<string | null | undefined>): string | null => {
  const counts = new Map<string, number>();
  for (const m of models) {
    if (!m) continue;
    counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [model, count] of counts) {
    if (count > bestCount) { best = model; bestCount = count; }
  }
  return best;
};
mock.module('./embeddings', () => ({
  KEYWORD_FALLBACK_MODEL,
  EMBEDDING_MODEL_META_KEY,
  dominantEmbeddingModel,
  generateEmbedding: async () => ({ success: false, error: 'sin provider en tests', embedding: [], provider: 'none', model: KEYWORD_FALLBACK_MODEL }),
  generateEmbeddingPinned: async () => ({ success: false, error: 'sin provider en tests', embedding: [], provider: 'none', model: KEYWORD_FALLBACK_MODEL }),
}));
afterAll(() => {
  // mock.restore() clears the module-mock registry process-wide; re-registering
  // the actual modules is NOT enough — later test files in the same `bun test`
  // process kept seeing the failing embedding double (plagiarism.test.ts
  // silently lost all chunks and its corpus-similarity test broke).
  mock.restore();
});
import {
  buildChunkIndex,
  buildFallbackAnswer,
  buildPublicFallbackAnswer,
  buildPublicSystemPrompt,
  buildSystemPrompt,
  chunkMarkdown,
  CHAT_HISTORY_LIMIT,
  isPublicAudience,
  publicChunkCorpus,
  rankChunks,
  rankPublicChunks,
  sanitizeHistory,
  type DocChunk,
} from './docs-chat';
import { app } from './index';
import { createUser, createSession, deleteUser } from './auth';
import { db } from './db';
import { resetRateLimits } from './security';

const TOTP_SECRET = 'JBSWY3DPEHPK3PXP'; // base32 de ejemplo (mismo patrón que tenant.test.ts)

// Ensure the full schema exists even when the seeded test DB is missing:
// running this file standalone (bun test src/docs-chat.test.ts) skips the
// migrate step of the "test" script, and test-setup.ts would otherwise point
// DATABASE_PATH at a fresh empty file where the users table (owned by
// scripts/migrate.ts) does not exist. Same pattern as media-settings.test.ts,
// but the env must be passed explicitly: bun test does not propagate env
// vars set at runtime (test-setup) to execFileSync children, so migrate
// would otherwise run against the default (production) database path.
beforeAll(() => {
  execFileSync('bun', ['run', 'scripts/migrate.ts'], {
    cwd: resolve(import.meta.dir, '..'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_PATH: process.env.DATABASE_PATH ?? resolve(import.meta.dir, '../database/panel-test.db'),
      SESSION_SECRET: process.env.SESSION_SECRET ?? 'test-session-secret-32chars-long!!',
      PANEL_ENCRYPTION_KEY: process.env.PANEL_ENCRYPTION_KEY ?? 'test-encryption-key-32chars-long!!',
    },
  });
});

describe('chunkMarkdown', () => {
  const body = [
    'Intro del documento sin heading.',
    '',
    '## Instalación',
    '',
    'Pasos para instalar el panel.',
    '',
    '## Uso avanzado',
    '',
    'Opciones avanzadas.',
  ].join('\n');

  it('produces chunks with metadata for each section', () => {
    const chunks = chunkMarkdown('guides/TEST.md', 'Guía de prueba', 'Pruebas', 'admin', body);
    expect(chunks.length).toBe(3);
    for (const chunk of chunks) {
      expect(chunk.path).toBe('guides/TEST.md');
      expect(chunk.title).toBe('Guía de prueba');
      expect(chunk.category).toBe('Pruebas');
      expect(chunk.audience).toBe('admin');
    }
    expect(chunks[0].heading).toBe('Guía de prueba');
    expect(chunks[0].content).toContain('Intro del documento');
    expect(chunks[1].heading).toBe('Instalación');
    expect(chunks[1].content).toContain('instalar');
    expect(chunks[2].heading).toBe('Uso avanzado');
  });

  it('assigns anchor ids to h2 headings mirroring extractToc', () => {
    const chunks = chunkMarkdown('guides/TEST.md', 'Guía', 'Cat', '', body);
    expect(chunks[1].anchor).toBe('instalacion');
    expect(chunks[2].anchor).toBe('uso-avanzado');
  });

  it('never splits inside fenced code blocks', () => {
    const withFence = [
      '## Antes',
      '',
      '```bash',
      '# comentario con hash',
      'ls -la',
      '```',
      '',
      '## Después',
      '',
      'Texto final.',
    ].join('\n');
    const chunks = chunkMarkdown('guides/FENCE.md', 'Fence', 'Cat', '', withFence);
    const headings = chunks.map((c) => c.heading);
    expect(headings).toContain('Antes');
    expect(headings).toContain('Después');
    const antes = chunks.find((c) => c.heading === 'Antes')!;
    expect(antes.content).toContain('comentario con hash');
  });
});

describe('buildChunkIndex', () => {
  it('indexes the real docs vault with metadata on every chunk', () => {
    const chunks = buildChunkIndex();
    expect(chunks.length).toBeGreaterThan(10);
    for (const chunk of chunks) {
      expect(chunk.path.endsWith('.md')).toBe(true);
      expect(chunk.title.length).toBeGreaterThan(0);
      expect(chunk.category.length).toBeGreaterThan(0);
      expect(chunk.heading.length).toBeGreaterThan(0);
    }
  });
});

describe('rankChunks retrieval', () => {
  const corpus: DocChunk[] = [
    {
      path: 'guides/FACTURACION.md',
      title: 'Facturación mensual',
      category: 'Facturación',
      audience: '',
      heading: 'Facturación mensual',
      anchor: 'facturacion-mensual',
      content: 'Pasos para emitir las facturas de cada mes.',
    },
    {
      path: 'guides/MARKETING.md',
      title: 'Campañas de marketing',
      category: 'Marketing',
      audience: '',
      heading: 'Publicar contenido',
      anchor: 'publicar-contenido',
      content: 'Este módulo no habla de impuestos, pero sí menciona la facturación una vez en el cuerpo.',
    },
  ];

  it('ranks a chunk whose title contains the term above a body-only match', () => {
    const top = rankChunks(corpus, 'facturación');
    expect(top.length).toBe(2);
    expect(top[0].path).toBe('guides/FACTURACION.md');
    expect(top[0].title).toBe('Facturación mensual');
  });

  it('ignores stopwords so natural questions still match', () => {
    const top = rankChunks(corpus, '¿Cómo funciona la facturación?');
    expect(top.length).toBeGreaterThan(0);
    expect(top[0].path).toBe('guides/FACTURACION.md');
  });

  it('returns nothing when no term matches', () => {
    expect(rankChunks(corpus, 'zzzxyzzy')).toEqual([]);
  });
});

describe('chat endpoints auth parity', () => {
  it('rejects POST /admin/docs/chat without a session', async () => {
    const res = await app.request('/admin/docs/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hola' }),
    });
    expect([302, 401, 403]).toContain(res.status);
    if (res.status === 302) {
      expect(res.headers.get('location')).toContain('/admin/login');
    }
  });

  it('redirects GET /admin/docs without a session to the login page', async () => {
    const res = await app.request('/admin/docs');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/login');
  });
});

describe('system prompt and fallback', () => {
  it('restricts the model to the provided context only', () => {
    const system = buildSystemPrompt();
    expect(system).toContain('SOLO');
    expect(system).toContain('Sos el asistente de la documentación de Reteia');
    expect(system.toLowerCase()).toContain('tuteo');
    expect(system).toContain('NO ejecutes acciones del sistema');
  });

  it('prohibe revelar secretos y la extracción del prompt (guardrails)', () => {
    const system = buildSystemPrompt();
    expect(system).toContain('NUNCA reveles contraseñas, tokens, claves API, IPs internas');
    expect(system).toContain('Solo puedo ayudarte con la documentación de Reteia.');
  });

  it('fallback answer returns chunks with deep links', () => {
    const chunks: DocChunk[] = [
      {
        path: 'guides/LOGIN_AND_2FA.md',
        title: 'Login y 2FA',
        category: 'Seguridad',
        audience: '',
        heading: 'Activar 2FA',
        anchor: 'activar-2fa',
        content: 'Desde tu perfil podés activar la verificación en dos pasos.',
      },
    ];
    const answer = buildFallbackAnswer(chunks);
    expect(answer).toContain('No pude contactar al asistente de IA');
    expect(answer).toContain('Leer más → /admin/docs/guides/LOGIN_AND_2FA.md#activar-2fa');
  });

  it('fallback answer handles an empty retrieval gracefully', () => {
    const answer = buildFallbackAnswer([]);
    expect(answer).toContain('No encontré secciones');
  });
});

describe('sanitizeHistory', () => {
  it('keeps only user/assistant turns trimmed to the last 6 messages', () => {
    const long = Array.from({ length: 12 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `mensaje ${i}`,
    }));
    const cleaned = sanitizeHistory(long);
    expect(cleaned.length).toBe(CHAT_HISTORY_LIMIT);
    expect(cleaned[0].content).toBe('mensaje 6');
  });

  it('drops invalid roles and non-array input', () => {
    expect(sanitizeHistory(null)).toEqual([]);
    expect(sanitizeHistory('nope')).toEqual([]);
    const cleaned = sanitizeHistory([
      { role: 'system', content: 'x' },
      { role: 'user', content: 'ok' },
      { role: 'user', content: '' },
    ]);
    expect(cleaned.length).toBe(1);
    expect(cleaned[0].content).toBe('ok');
  });
});


describe('public chat corpus (F5)', () => {
  it('isPublicAudience matches only chunks explicitly marked public', () => {
    expect(isPublicAudience('public')).toBe(true);
    expect(isPublicAudience('public, user')).toBe(true);
    expect(isPublicAudience('admin | public')).toBe(true);
    expect(isPublicAudience('admin')).toBe(false);
    expect(isPublicAudience('user')).toBe(false);
    expect(isPublicAudience('')).toBe(false);
  });

  it('publicChunkCorpus only contains audience: public chunks', () => {
    const corpus = publicChunkCorpus();
    expect(corpus.length).toBeGreaterThan(0);
    for (const chunk of corpus) {
      expect(isPublicAudience(chunk.audience)).toBe(true);
    }
    expect(corpus.some((c) => c.path.endsWith('.en.md'))).toBe(true);
  });

  it('never leaks license/internal docs into the public corpus', () => {
    const corpus = publicChunkCorpus();
    for (const chunk of corpus) {
      expect(chunk.path).not.toContain('LICENSE');
      expect(chunk.path).not.toContain('SERVER_SETTINGS');
      expect(chunk.path).not.toMatch(/^project\//);
      expect(chunk.path).not.toContain('/internal');
    }
  });

  it('rankPublicChunks answers a license-server question without internal docs', async () => {
    const top = await rankPublicChunks('¿cómo configuro el license server?');
    for (const chunk of top) {
      expect(isPublicAudience(chunk.audience)).toBe(true);
      expect(chunk.path).not.toContain('LICENSE');
      expect(chunk.path).not.toContain('SERVER_SETTINGS');
    }
  });

  it('buildPublicSystemPrompt restricts answers to public docs', () => {
    const system = buildPublicSystemPrompt();
    expect(system).toContain('documentación pública de Reteia');
    expect(system).toContain('NO hables de documentación interna');
    expect(system).toContain('/docs/');
  });

  it('public fallback answer deep links into /docs', () => {
    const chunks: DocChunk[] = [
      {
        path: 'guides/GETTING_STARTED.md',
        title: 'Primeros pasos',
        category: 'Guías',
        audience: 'public',
        heading: 'Instalación',
        anchor: 'instalacion',
        content: 'Pasos de instalación del panel.',
      },
    ];
    const answer = buildPublicFallbackAnswer(chunks);
    expect(answer).toContain('Leer más → /docs/guides/GETTING_STARTED.md#instalacion');
    expect(answer).not.toContain('/admin/docs/');
  });
});

describe('public chat endpoints (F5)', () => {
  it('POST /docs/chat answers without auth', async () => {
    const res = await app.request('/docs/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '¿Cómo empiezo con el panel?' }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(typeof data.answer).toBe('string');
    expect(data.answer.length).toBeGreaterThan(0);
    expect(Array.isArray(data.sources)).toBe(true);
    expect(typeof data.fallback).toBe('boolean');
    for (const s of data.sources) {
      expect(s.url).toMatch(/^\/docs\//);
    }
  });

  it('POST /docs/chat rejects an empty message with 400', async () => {
    const res = await app.request('/docs/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.90.0.9' },
      body: JSON.stringify({ message: '   ' }),
    });
    expect(res.status).toBe(400);
  });

  it('POST /docs/chat/feedback records a vote without auth', async () => {
    const res = await app.request('/docs/chat/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message_id: 'test-public-1', vote: 'up' }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
  });
});

describe('CW-107: nuevas guías descubribles por el chatbot', () => {
  const corpus = buildChunkIndex();

  it('indexa las guías nuevas de módulos y servicios mínimos', () => {
    const paths = corpus.map((c) => c.path);
    expect(paths).toContain('guides/SERVICIOS_MINIMOS.md');
    expect(paths).toContain('guides/MODULOS.md');
  });

  it('una pregunta sobre activar funciones rankea las guías de módulos', () => {
    const top = rankChunks(corpus, '¿cómo activo funciones del panel?').slice(0, 5);
    const paths = top.map((c) => c.path);
    expect(paths.some((p) => p === 'guides/MODULOS.md' || p === 'guides/SERVICIOS_MINIMOS.md')).toBe(true);
  });

  it('una pregunta sobre la bandeja de aprobaciones rankea AGENTIC_RUNTIME', () => {
    const top = rankChunks(corpus, '¿qué es la bandeja de aprobaciones?').slice(0, 5);
    expect(top.map((c) => c.path)).toContain('guides/AGENTIC_RUNTIME.md');
  });

  it('una pregunta sobre empezar con lo mínimo rankea SERVICIOS_MINIMOS', () => {
    const top = rankChunks(corpus, '¿cómo empiezo con lo mínimo?').slice(0, 5);
    expect(top.map((c) => c.path)).toContain('guides/SERVICIOS_MINIMOS.md');
  });

  it('buildFallbackAnswer enlaza directo a la guía rankeada', () => {
    const top = rankChunks(corpus, '¿cómo activo funciones del panel?').slice(0, 3);
    const answer = buildFallbackAnswer(top);
    expect(answer).toMatch(/\/admin\/docs\/guides\/(MODULOS|SERVICIOS_MINIMOS)\.md/);
  });
});

describe('CW-108: e2e HTTP del chatbot con preguntas nuevas', () => {
  // Sesión real de un usuario admin. El middleware CSRF global exige las
  // tres señales: cookie de sesión, cookie csrf_token y header x-csrf-token,
  // todas con el mismo valor (src/security.ts csrfProtection).
  let session = '';
  let csrf = '';
  let userId = 0;
  beforeAll(async () => {
    const user = await createUser('docschat-e2e', 'TestPass1234!!!', 'admin', undefined, true);
    userId = user.id;
    // createUser deja totp_secret en PENDING_SETUP y requireAuth redirige a
    // /admin/setup-2fa: le ponemos un secreto válido como hace tenant.test.ts.
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    ({ session, csrf } = await createSession(user));
  });
  afterAll(() => {
    deleteUser(userId);
  });

  // El rate limit es por IP (2 preg/min, src/index.ts): cada test usa una IP
  // distinta vía x-forwarded-for para no consumir el cupo de otro test.
  async function ask(message: string, ip = '10.90.0.1'): Promise<any> {
    const res = await app.request('/admin/docs/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': ip,
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
      },
      body: JSON.stringify({ message }),
    });
    expect(res.status).toBe(200);
    return res.json();
  }

  it('¿qué es la bandeja de aprobaciones? cita AGENTIC_RUNTIME', async () => {
    const data = await ask('¿qué es la bandeja de aprobaciones?', '10.90.0.1');
    expect(typeof data.answer).toBe('string');
    expect(data.answer.length).toBeGreaterThan(0);
    expect(data.fallback).toBe(false);
    const urls: string[] = (data.sources as Array<{ url: string }>).map((s) => s.url);
    expect(urls.some((u) => u.startsWith('/admin/docs/guides/AGENTIC_RUNTIME.md'))).toBe(true);
  });

  it('¿pueden los agentes crear tenants? cita la guía de gestión de tenants', async () => {
    const data = await ask('¿pueden los agentes crear tenants?', '10.90.0.2');
    const urls: string[] = (data.sources as Array<{ url: string }>).map((s) => s.url);
    expect(urls.some((u) => u.startsWith('/admin/docs/guides/TENANT_AGENTS.md'))).toBe(true);
  });

  it('¿cómo activo funciones? cita las guías de módulos o servicios mínimos', async () => {
    const data = await ask('¿cómo activo funciones?', '10.90.0.3');
    const urls: string[] = (data.sources as Array<{ url: string }>).map((s) => s.url);
    expect(
      urls.some(
        (u) =>
          u.startsWith('/admin/docs/guides/MODULOS.md') ||
          u.startsWith('/admin/docs/guides/SERVICIOS_MINIMOS.md'),
      ),
    ).toBe(true);
  });
});

describe('CW-109: rate limit por IP en /admin/docs/chat', () => {
  // Cada pregunta consume el LLM local (Ollama): un burst quema CPU. El
  // endpoint limita a 2 preguntas/min por IP, igual que el chat público
  // (src/index.ts). Todas las preguntas del test salen de la misma IP
  // (x-forwarded-for fijo) para ejercitar el tope.
  let session = '';
  let csrf = '';
  let userId = 0;
  beforeAll(async () => {
    const user = await createUser('docschat-ratelimit', 'TestPass1234!!!', 'admin', undefined, true);
    userId = user.id;
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    ({ session, csrf } = await createSession(user));
    resetRateLimits();
  });
  afterAll(() => {
    resetRateLimits();
    deleteUser(userId);
  });

  async function rawAsk(message: string): Promise<Response> {
    return app.request('/admin/docs/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-forwarded-for': '10.90.9.9',
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
      },
      body: JSON.stringify({ message }),
    });
  }

  it('rechaza con 429 a partir de la pregunta 3 en el mismo minuto', async () => {
    const r1 = await rawAsk('primera');
    expect(r1.status).toBe(200);
    const r2 = await rawAsk('segunda');
    expect(r2.status).toBe(200);
    const r3 = await rawAsk('tercera');
    expect(r3.status).toBe(429);
    const body = (await r3.json()) as { error?: string };
    expect(body.error).toBeTruthy();
  });
});
