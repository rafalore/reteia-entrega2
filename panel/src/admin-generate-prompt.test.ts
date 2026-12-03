/*
 * admin-generate-prompt.test.ts - e2e CW-95 H2: /admin/generate arma el system
 * con buildSystemPrompt.
 *
 * Cubre:
 *   - POST /admin/generate: el system que llega al LLM incluye el master del
 *     sistema y el bloque de dominio (INSTRUCCIONES ESPECÍFICAS DEL DOMINIO),
 *     en vez del defaultPrompt.content crudo que se usaba antes (el brand-voice
 *     no se aplicaba).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { resetEntitlementsCache, type TenantEntitlements } from './entitlements';

// El mock captura los system que la ruta le pasa a generateContent. Hay más
// de una llamada (hashtags, memoria), así que se registra todo y se filtra
// por el prompt que contiene el topic.
const seenCalls: { prompt: string; system: string }[] = [];

mock.module('./llm', () => ({
  ...actualLlm,
  generateContent: async (opts: any) => {
    seenCalls.push({ prompt: opts.prompt || '', system: opts.system || '' });
    return { success: true, text: 'Contenido generado de prueba.', provider: 'ollama', model: 'test-model' };
  },
}));

const { app } = await import('./index');
const { db } = await import('./db');
const { createUser, createSession } = await import('./auth');

describe('e2e: POST /admin/generate arma el system con buildSystemPrompt (CW-95 H2)', () => {
  const TENANT = 'cw95-h2';
  const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

  let session = '';
  let csrf = '';
  let userId = 0;
  let originalOllamaEndpoint: string | null = null;

  function authedPost(path: string, body: string) {
    return app.fetch(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    }));
  }

  function seedSnapshot(tenantId: string, flags: Record<string, number | boolean>) {
    const ent: TenantEntitlements = {
      tenantId,
      status: 'active',
      plan: 'growth',
      flags,
      partnerId: null,
      fetchedAt: Date.now(),
    };
    db.prepare(
      `INSERT INTO entitlement_snapshots (tenant_id, payload, fetched_at)
       VALUES (?, ?, ?)
       ON CONFLICT(tenant_id) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`
    ).run(tenantId, JSON.stringify(ent), new Date(ent.fetchedAt).toISOString());
  }

  async function waitForLatestJob(): Promise<any> {
    const deadline = Date.now() + 5000;
    for (;;) {
      const job = db
        .prepare('SELECT * FROM generation_jobs WHERE user_id = ? ORDER BY id DESC LIMIT 1')
        .get(userId) as any;
      if (job && job.status !== 'running') return job;
      if (Date.now() > deadline) throw new Error('Timeout esperando el generation job');
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  beforeAll(async () => {
    if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
      process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
    }
    if (!process.env.SESSION_SECRET) {
      process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
    }

    db.prepare("INSERT INTO tenants (id, name, slug) VALUES ('cw95-h2', 'CW95 H2', 'cw95-h2') ON CONFLICT(slug) DO NOTHING").run();
    seedSnapshot(TENANT, { llm_calls_month: 100, posts_month: 20 });

    // Hermeticidad: este test cubre la construcción del system prompt, no las
    // llamadas de red. Apuntar el Ollama del tenant a un puerto local muerto
    // hace que el embedding falle INSTANTÁNEAMENTE (ECONNREFUSED) y ejercita
    // el camino fail-open/fallback determinísticamente. Sin esto, cuando el
    // LXC de Ollama (192.168.200.2) tarda o blackholea, los timeouts de
    // embedding superan el budget de 5000ms del test y flaquea por red ajena.
    const ollamaCfg = db.prepare("SELECT endpoint FROM llm_configs WHERE provider = 'ollama' AND is_active = 1").get() as any;
    originalOllamaEndpoint = ollamaCfg?.endpoint ?? null;
    if (originalOllamaEndpoint) {
      db.prepare("UPDATE llm_configs SET endpoint = 'http://127.0.0.1:9' WHERE provider = 'ollama'").run();
    }

    const user = await createUser('cw95-h2-user', 'TestPass1234!!!', 'admin', undefined, true, TENANT);
    userId = user.id;
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const created = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = created.session;
    csrf = created.csrf;
    seenCalls.length = 0;
  });

  beforeEach(() => {
    process.env.ENTITLEMENTS_BACKEND = 'platform';
    resetEntitlementsCache();
  });

  afterAll(() => {
    mock.module('./llm', () => __realLlm);
    delete process.env.ENTITLEMENTS_BACKEND;
    resetEntitlementsCache();
    if (originalOllamaEndpoint) {
      db.prepare("UPDATE llm_configs SET endpoint = ? WHERE provider = 'ollama'").run(originalOllamaEndpoint);
    }
    db.prepare('DELETE FROM semantic_cache WHERE tenant_id = ?').run(TENANT);
    db.prepare("DELETE FROM quota_usage WHERE tenant_id = ? AND metric = 'llm_calls'").run(TENANT);
    db.prepare('DELETE FROM entitlement_snapshots WHERE tenant_id = ?').run(TENANT);
    db.prepare('DELETE FROM generation_jobs WHERE user_id = ?').run(userId);
  });

  it('el system incluye el master y el bloque de dominio (no el default crudo)', async () => {
    // Sembrar un prompt default efímero: la ventana de exposición es mínima y
    // siempre se limpia, así otros tests no lo ven.
    // GNORM N39: prompts are tenant data; seed it in the test tenant (list reads are tenant-scoped).
    db.prepare("INSERT INTO prompts (name, content, is_active, is_default, type, tenant_id, created_at, updated_at) VALUES ('cw95_h2_default', 'Directrices CW95 H2 de prueba.', 1, 1, 'text', ?, datetime('now'), datetime('now'))").run(TENANT);
    try {
      const body = new URLSearchParams({
        topic: 'Conectividad empresarial CW95',
        format: 'post',
        tone: 'profesional',
        keywords: 'conectividad',
        target: 'empresas',
        linkedin_length: 'standard',
        blog_length: 'standard',
        country: 'ar',
        category: 'ia',
        confirm_repetition: 'on',
      }).toString();

      const res = await authedPost('/admin/generate', body);
      expect(res.status).toBe(302);

      const job = await waitForLatestJob();
      expect(job.status).toBe('completed');
      expect(job.post_result).toBe('Contenido generado de prueba.');

      // buildSystemPrompt(defaultPrompt.content) => master + dominio renderizado
      // en la llamada de generación del post (prompt con el topic).
      const generationCall = seenCalls.find((call) => call.prompt.includes('Conectividad empresarial CW95'));
      expect(generationCall).toBeDefined();
      expect(generationCall!.system).toContain('Sos el motor de inteligencia artificial');
      expect(generationCall!.system).toContain('INSTRUCCIONES ESPECÍFICAS DEL DOMINIO');
      expect(generationCall!.system).toContain('Directrices CW95 H2 de prueba.');
      // Nunca el system crudo de fallback anterior como prompt completo.
      expect(generationCall!.system).not.toBe('Sos un redactor experto en tecnología, telecomunicaciones e IoT industrial. Escribís en español neutro, profesional, educado y claro. No usás lunfardo ni jerga regional.');
    } finally {
      db.prepare("DELETE FROM prompts WHERE name = 'cw95_h2_default'").run();
    }
  });
});
