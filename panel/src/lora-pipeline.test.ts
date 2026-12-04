/**
 * lora-pipeline.test.ts - Tests del pipeline de ajuste fino por tenant
 * (SOTA fase 5, Clase 7) y de sus rutas admin.
 *
 * Cubre: dataset de aprobaciones solo del tenant con pares chosen/rejected
 * correctos, null bajo el minimo de pares, script de entrenamiento con modelo
 * base y path del dataset, validacion de archivo GGUF, flag OFF -> aviso
 * amable (200), descarga del dataset, registro del adapter (app_settings) y
 * fase 6: el adapter registrado se usa de verdad en las llamadas locales del
 * tenant (fetch mockeado, assert en el body model), con fail-open al modelo
 * base cuando el flag esta OFF, el provider no es local, no hay adapter o no
 * hay tenant en contexto.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'bun:test';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });

beforeAll(() => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
});

const { app } = await import('./index');
const { db, setFeatureOverride, clearFeatureOverrides, setAppSetting } = await import('./db');
const { createUser, createSession, generateTOTPSecret } = await import('./auth');
const {
  exportApprovalDataset,
  trainingPairsForTenant,
  countTrainingPairs,
  trainingScript,
  validateAdapterFile,
  registerAdapter,
  getRegisteredAdapter,
  resolveAdapterModelForTenant,
  adapterOllamaName,
  adapterSettingKey,
  DEFAULT_BASE_MODEL,
  ADAPTER_MIN_BYTES,
  ADAPTER_MAX_BYTES,
} = await import('./lora-pipeline');
const { generateWithConfig, routeAndGenerate } = await import('./llm');
const { runWithTenantScope } = await import('./tenant');

const TENANT_A = 'lora-test-a';
const TENANT_B = 'lora-test-b';
const USER_TENANT = 'lora-test-user';

let sessionToken: string;
let csrfToken: string;

function authRequest(method: string, path: string, body?: string) {
  return app.fetch(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
        'x-csrf-token': csrfToken,
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body,
    }),
  );
}

function formBody(fields: Record<string, string>): string {
  return new URLSearchParams(fields).toString();
}

/** Inserta un draft de prueba con el contexto de brief indicado. */
function insertDraft(fields: {
  tenant: string;
  title: string;
  content: string;
  status: 'approved' | 'rejected';
  category?: string;
  network?: string;
  contentType?: 'post' | 'article';
  createdAt?: string;
}): void {
  db.prepare(
    `INSERT INTO drafts (title, content, content_type, tone, keywords, target, category,
                         country, status, network, tenant_id, created_at)
     VALUES (?, ?, ?, 'profesional', 'internet, fibra', 'pymes', ?, 'ar', ?, ?, ?, ?)`,
  ).run(
    fields.title,
    fields.content,
    fields.contentType ?? 'post',
    fields.category ?? 'general',
    fields.status,
    fields.network ?? 'linkedin',
    fields.tenant,
    fields.createdAt ?? '2026-11-01 10:00:00',
  );
}

/** 2 pares para el tenant A, 1 par para el tenant B. */
function seedDrafts(): void {
  for (let i = 1; i <= 2; i++) {
    insertDraft({
      tenant: TENANT_A,
      title: `Campaña fibra ${i}`,
      content: `Contenido APROBADO numero ${i}`,
      status: 'approved',
      createdAt: `2026-11-0${i} 10:00:00`,
    });
    insertDraft({
      tenant: TENANT_A,
      title: `Campaña fibra ${i}`,
      content: `Contenido RECHAZADO numero ${i}`,
      status: 'rejected',
      createdAt: `2026-11-0${i} 11:00:00`,
    });
  }
  insertDraft({ tenant: TENANT_B, title: 'Post B', content: 'B aprobado', status: 'approved' });
  insertDraft({ tenant: TENANT_B, title: 'Post B', content: 'B rechazado', status: 'rejected' });
}

function cleanup(): void {
  db.prepare("DELETE FROM drafts WHERE tenant_id IN (?, ?, ?)").run(TENANT_A, TENANT_B, USER_TENANT);
  db.prepare("DELETE FROM app_settings WHERE key LIKE 'lora_adapter:lora-test%'").run();
  clearFeatureOverrides();
}

beforeEach(async () => {
  cleanup();
  db.exec("DELETE FROM users WHERE username = 'lora-admin'");
  const adminUser = await createUser('lora-admin', 'TestPass123!', 'admin', undefined, undefined, USER_TENANT);
  const secret = generateTOTPSecret('lora-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterEach(() => {
  cleanup();
});

describe('exportApprovalDataset', () => {
  it('arma pares chosen/rejected solo del tenant, con el brief como prompt', () => {
    seedDrafts();
    const jsonl = exportApprovalDataset(TENANT_A, { minPairs: 2 });
    expect(jsonl).not.toBeNull();
    const lines = jsonl!.trim().split('\n');
    expect(lines.length).toBe(2);
    for (const line of lines) {
      const pair = JSON.parse(line) as { prompt: string; chosen: string; rejected: string };
      expect(pair.prompt).toContain('Campaña fibra');
      expect(pair.prompt).toContain('Palabras clave: internet, fibra');
      expect(pair.chosen).toContain('APROBADO');
      expect(pair.rejected).toContain('RECHAZADO');
      // Nada de otros tenants.
      expect(pair.chosen).not.toContain('B aprobado');
      expect(pair.rejected).not.toContain('B rechazado');
    }
  });

  it('empareja aprobados con rechazados del mismo contexto de brief', () => {
    seedDrafts();
    const pairs = trainingPairsForTenant(TENANT_A);
    expect(pairs.length).toBe(2);
    // Orden cronologico: el primer aprobado va con el primer rechazado.
    expect(pairs[0].chosen).toBe('Contenido APROBADO numero 1');
    expect(pairs[0].rejected).toBe('Contenido RECHAZADO numero 1');
    expect(pairs[1].chosen).toBe('Contenido APROBADO numero 2');
    expect(pairs[1].rejected).toBe('Contenido RECHAZADO numero 2');
  });

  it('no mezcla drafts de distinto contexto de brief', () => {
    // Aprobado post/linkedin y rechazado article/blog: no forman par.
    insertDraft({ tenant: TENANT_A, title: 'X', content: 'ok', status: 'approved', contentType: 'post', network: 'linkedin' });
    insertDraft({ tenant: TENANT_A, title: 'X', content: 'mal', status: 'rejected', contentType: 'article', network: 'blog' });
    expect(countTrainingPairs(TENANT_A)).toBe(0);
  });

  it('devuelve null si no hay minPairs pares', () => {
    seedDrafts();
    expect(exportApprovalDataset(TENANT_A, { minPairs: 3 })).toBeNull();
    // Default de 20 pares.
    expect(exportApprovalDataset(TENANT_A)).toBeNull();
    expect(exportApprovalDataset('tenant-inexistente', { minPairs: 1 })).toBeNull();
  });

  it('cuenta pares solo de su tenant', () => {
    seedDrafts();
    expect(countTrainingPairs(TENANT_A)).toBe(2);
    expect(countTrainingPairs(TENANT_B)).toBe(1);
  });
});

describe('trainingScript', () => {
  it('contiene el modelo base y el path del dataset', () => {
    const script = trainingScript({ baseModel: 'qwen3:4b', datasetPath: 'lora-dataset-tenant.jsonl' });
    expect(script).toContain('qwen3:4b');
    expect(script).toContain('lora-dataset-tenant.jsonl');
    expect(script).toContain('DPOTrainer');
    expect(script).toContain('save_pretrained_gguf');
  });

  it('usa qwen3:4b como modelo base por defecto', () => {
    const script = trainingScript({ datasetPath: 'data.jsonl' });
    expect(script).toContain(DEFAULT_BASE_MODEL);
  });
});

describe('validateAdapterFile', () => {
  it('acepta un .gguf de tamaño razonable', () => {
    expect(validateAdapterFile('adapter.gguf', 100 * 1024 * 1024).ok).toBe(true);
    expect(validateAdapterFile('ADAPTER.GGUF', ADAPTER_MIN_BYTES).ok).toBe(true);
    expect(validateAdapterFile('adapter.gguf', ADAPTER_MAX_BYTES).ok).toBe(true);
  });

  it('rechaza extension invalida', () => {
    const res = validateAdapterFile('adapter.bin', 100 * 1024 * 1024);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('.gguf');
  });

  it('rechaza tamanos fuera de rango y valores invalidos', () => {
    expect(validateAdapterFile('adapter.gguf', 1024).ok).toBe(false);
    expect(validateAdapterFile('adapter.gguf', 3 * 1024 * 1024 * 1024).ok).toBe(false);
    expect(validateAdapterFile('adapter.gguf', 0).ok).toBe(false);
    expect(validateAdapterFile('', 100 * 1024 * 1024).ok).toBe(false);
  });
});

describe('registro de adapter', () => {
  it('guarda y lee el adapter en app_settings por tenant', () => {
    registerAdapter(TENANT_A, { name: 'adapter-a.gguf', path: '/srv/adapters/adapter-a.gguf', model: 'qwen3:4b' });
    const record = getRegisteredAdapter(TENANT_A);
    expect(record).not.toBeNull();
    expect(record!.name).toBe('adapter-a.gguf');
    expect(record!.path).toBe('/srv/adapters/adapter-a.gguf');
    expect(record!.model).toBe('qwen3:4b');
    expect(record!.created_at).toBeTruthy();
    expect(getRegisteredAdapter(TENANT_B)).toBeNull();
    // Persistido bajo la clave documentada.
    const raw = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(adapterSettingKey(TENANT_A)) as
      | { value: string }
      | undefined;
    expect(JSON.parse(raw!.value).name).toBe('adapter-a.gguf');
  });
});

describe('rutas /admin/settings/llm-adapters', () => {
  it('flag OFF: GET devuelve aviso amable con link a Modulos (200)', async () => {
    const res = await authRequest('GET', '/admin/settings/llm-adapters');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Módulo no activado');
    expect(html).toContain('/admin/modules');
  });

  it('flag ON: GET muestra estado por tenant y exportacion', async () => {
    setFeatureOverride('lora_adapters', true);
    seedDrafts();
    insertDraft({ tenant: USER_TENANT, title: 'U', content: 'u ok', status: 'approved' });
    insertDraft({ tenant: USER_TENANT, title: 'U', content: 'u mal', status: 'rejected' });
    const res = await authRequest('GET', '/admin/settings/llm-adapters');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Estado por espacio de trabajo');
    expect(html).toContain(USER_TENANT);
    expect(html).toContain('Exportar dataset');
    expect(html).toContain('Script de entrenamiento');
    expect(html).toContain('Registrar adapter');
  });

  it('flag ON: GET /dataset descarga el JSONL del tenant', async () => {
    setFeatureOverride('lora_adapters', true);
    // El export pide un minimo de 20 pares (default): sembramos 20.
    for (let i = 1; i <= 20; i++) {
      const mm = String(i).padStart(2, '0');
      insertDraft({ tenant: USER_TENANT, title: `U ${i}`, content: `u ok ${i}`, status: 'approved', createdAt: `2026-11-01 10:${mm}:00` });
      insertDraft({ tenant: USER_TENANT, title: `U ${i}`, content: `u mal ${i}`, status: 'rejected', createdAt: `2026-11-01 10:${mm}:30` });
    }
    const res = await authRequest('GET', `/admin/settings/llm-adapters/dataset?tenant=${USER_TENANT}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('attachment');
    expect(res.headers.get('content-disposition')).toContain(`lora-dataset-${USER_TENANT}.jsonl`);
    const body = await res.text();
    const lines = body.trim().split('\n');
    expect(lines.length).toBe(20);
    const pair = JSON.parse(lines[0]) as { prompt: string; chosen: string; rejected: string };
    expect(pair.chosen).toBe('u ok 1');
    expect(pair.rejected).toBe('u mal 1');
  });

  it('flag ON: GET /dataset de otro tenant redirige (aislamiento fail-closed)', async () => {
    setFeatureOverride('lora_adapters', true);
    seedDrafts();
    const res = await authRequest('GET', `/admin/settings/llm-adapters/dataset?tenant=${TENANT_A}`);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
  });

  it('flag ON: GET /dataset con pares insuficientes redirige con error', async () => {
    setFeatureOverride('lora_adapters', true);
    insertDraft({ tenant: TENANT_A, title: 'Solo', content: 'uno', status: 'approved' });
    const res = await authRequest('GET', `/admin/settings/llm-adapters/dataset?tenant=${TENANT_A}`);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
  });

  it('POST /adapter registra el adapter del tenant del usuario', async () => {
    setFeatureOverride('lora_adapters', true);
    const res = await authRequest(
      'POST',
      '/admin/settings/llm-adapters/adapter',
      formBody({
        tenant: USER_TENANT,
        name: 'mi-adapter.gguf',
        path: '/srv/adapters/mi-adapter.gguf',
        model: 'qwen3:4b',
      }),
    );
    expect(res.status).toBe(302);
    const record = getRegisteredAdapter(USER_TENANT);
    expect(record).not.toBeNull();
    expect(record!.name).toBe('mi-adapter.gguf');
  });

  it('POST /adapter rechaza extension invalida sin registrar', async () => {
    setFeatureOverride('lora_adapters', true);
    const res = await authRequest(
      'POST',
      '/admin/settings/llm-adapters/adapter',
      formBody({ tenant: USER_TENANT, name: 'adapter.bin', path: '/srv/adapter.bin' }),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
    expect(getRegisteredAdapter(USER_TENANT)).toBeNull();
  });

  it('POST /adapter con validacion de archivo rechaza path inexistente', async () => {
    setFeatureOverride('lora_adapters', true);
    const res = await authRequest(
      'POST',
      '/admin/settings/llm-adapters/adapter',
      formBody({
        tenant: USER_TENANT,
        name: 'adapter.gguf',
        path: '/no/existe/adapter.gguf',
        check_file: '1',
      }),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('error=1');
    expect(getRegisteredAdapter(USER_TENANT)).toBeNull();
  });
});

/**
 * mockFetchLlm - Reemplaza globalThis.fetch por un stub que graba los bodies
 * de las requests y responde un chat completion en formato OpenAI (misma
 * tecnica que llm-cag.test.ts).
 *
 * @param captured - Array que recibe `{url, body}` por request.
 * @returns Restore function para volver a poner el fetch original.
 */
function mockFetchLlm(captured: Array<{ url: string; body: any }>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    captured.push({ url: String(input), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as any;
  return () => {
    globalThis.fetch = original;
  };
}

/** Config local (Ollama) de ejemplo para generateWithConfig. */
const LOCAL_OLLAMA_CFG = {
  provider: 'ollama',
  endpoint: 'http://127.0.0.1:11434',
  api_key: '',
  model: 'qwen3:4b',
};

describe('resolveAdapterModelForTenant (fase 6)', () => {
  it('devuelve name/path/model cuando hay adapter registrado y valido', () => {
    registerAdapter(TENANT_A, { name: 'adapter-a.gguf', path: '/srv/adapters/adapter-a.gguf', model: 'qwen3:4b' });
    const resolved = resolveAdapterModelForTenant(TENANT_A);
    expect(resolved).toEqual({ name: 'adapter-a.gguf', path: '/srv/adapters/adapter-a.gguf', model: 'qwen3:4b' });
    expect(adapterOllamaName(resolved!)).toBe('qwen3:4b:adapter-a.gguf');
  });

  it('devuelve null sin tenant, sin adapter o con registro corrupto', () => {
    expect(resolveAdapterModelForTenant(null)).toBeNull();
    expect(resolveAdapterModelForTenant(undefined)).toBeNull();
    expect(resolveAdapterModelForTenant('tenant-sin-adapter')).toBeNull();
    // JSON corrupto en app_settings: fail-open.
    setAppSetting(adapterSettingKey(TENANT_B), '{no-es-json');
    expect(resolveAdapterModelForTenant(TENANT_B)).toBeNull();
    // Registro con campos vacios: fail-open.
    setAppSetting(
      adapterSettingKey(TENANT_B),
      JSON.stringify({ name: '  ', path: '/srv/adapters/x.gguf', model: 'qwen3:4b', created_at: '2026-11-01T00:00:00Z' }),
    );
    expect(resolveAdapterModelForTenant(TENANT_B)).toBeNull();
  });
});

describe('fase 6: adapter en la resolucion del LLM (fetch mockeado)', () => {
  it('flag ON + adapter + provider local: la llamada va al modelo del adapter', async () => {
    setFeatureOverride('lora_adapters', true);
    registerAdapter(TENANT_A, { name: 'adapter-a.gguf', path: '/srv/adapters/adapter-a.gguf', model: 'qwen3:4b' });
    const captured: Array<{ url: string; body: any }> = [];
    const restore = mockFetchLlm(captured);
    try {
      const result = await runWithTenantScope(TENANT_A, () =>
        generateWithConfig({ prompt: 'Escribí un post' }, LOCAL_OLLAMA_CFG, 'sys', 0.7, 100),
      );
      expect(result.success).toBe(true);
      expect(captured).toHaveLength(1);
      expect(captured[0].url).toContain('/v1/chat/completions');
      expect(captured[0].body.model).toBe('qwen3:4b:adapter-a.gguf');
      expect(result.model).toBe('qwen3:4b:adapter-a.gguf');
    } finally {
      restore();
    }
  });

  it('el carrusel tambien llega al modelo del adapter con su executor real', async () => {
    setFeatureOverride('lora_adapters', true);
    registerAdapter(TENANT_A, { name: 'adapter-a.gguf', path: '/srv/adapters/adapter-a.gguf', model: 'qwen3:4b' });
    const captured: Array<{ url: string; body: any }> = [];
    const restore = mockFetchLlm(captured);
    try {
      const response = await runWithTenantScope(TENANT_A, () =>
        routeAndGenerate(
          { prompt: 'hola', system: 'sys' },
          {
            providers: [
              {
                name: 'local-ollama',
                endpoint: 'http://127.0.0.1:11434',
                api_key_ref: '',
                model: 'qwen3:4b',
                priority: 0,
                timeout_ms: 5000,
                retries: 1,
                is_local: true,
                provider_key: 'ollama',
              },
            ],
            retry_policy: { strategy: 'exponential', base_ms: 50, max_ms: 300, max_attempts: 1 },
            global_timeout_ms: 30_000,
          },
        ),
      );
      expect(response.error).toBeUndefined();
      expect(response.provider).toBe('local-ollama');
      expect(captured).toHaveLength(1);
      expect(captured[0].body.model).toBe('qwen3:4b:adapter-a.gguf');
    } finally {
      restore();
    }
  });

  it('flag OFF: se usa el modelo base aunque haya adapter registrado', async () => {
    registerAdapter(TENANT_A, { name: 'adapter-a.gguf', path: '/srv/adapters/adapter-a.gguf', model: 'qwen3:4b' });
    const captured: Array<{ url: string; body: any }> = [];
    const restore = mockFetchLlm(captured);
    try {
      await runWithTenantScope(TENANT_A, () =>
        generateWithConfig({ prompt: 'x' }, LOCAL_OLLAMA_CFG, 'sys', 0.7, 100),
      );
      expect(captured).toHaveLength(1);
      expect(captured[0].body.model).toBe('qwen3:4b');
    } finally {
      restore();
    }
  });

  it('provider no local (openrouter): nunca se reescribe el modelo', async () => {
    setFeatureOverride('lora_adapters', true);
    registerAdapter(TENANT_A, { name: 'adapter-a.gguf', path: '/srv/adapters/adapter-a.gguf', model: 'qwen3:4b' });
    const captured: Array<{ url: string; body: any }> = [];
    const restore = mockFetchLlm(captured);
    try {
      await runWithTenantScope(TENANT_A, () =>
        generateWithConfig(
          { prompt: 'x' },
          { provider: 'openrouter', endpoint: 'https://openrouter.ai/api/v1', api_key: 'sk-or-test', model: 'gpt-4o-mini' },
          'sys',
          0.7,
          100,
        ),
      );
      expect(captured).toHaveLength(1);
      expect(captured[0].url).toContain('openrouter.ai');
      expect(captured[0].body.model).toBe('gpt-4o-mini');
    } finally {
      restore();
    }
  });

  it('flag ON sin adapter para el tenant: modelo base (fail-open)', async () => {
    setFeatureOverride('lora_adapters', true);
    const captured: Array<{ url: string; body: any }> = [];
    const restore = mockFetchLlm(captured);
    try {
      await runWithTenantScope(TENANT_A, () =>
        generateWithConfig({ prompt: 'x' }, LOCAL_OLLAMA_CFG, 'sys', 0.7, 100),
      );
      expect(captured[0].body.model).toBe('qwen3:4b');
    } finally {
      restore();
    }
  });

  it('flag ON con adapter pero sin tenant en contexto: modelo base (sin adapter)', async () => {
    setFeatureOverride('lora_adapters', true);
    registerAdapter(TENANT_A, { name: 'adapter-a.gguf', path: '/srv/adapters/adapter-a.gguf', model: 'qwen3:4b' });
    const captured: Array<{ url: string; body: any }> = [];
    const restore = mockFetchLlm(captured);
    try {
      await generateWithConfig({ prompt: 'x' }, LOCAL_OLLAMA_CFG, 'sys', 0.7, 100);
      expect(captured[0].body.model).toBe('qwen3:4b');
    } finally {
      restore();
    }
  });

  it('flag ON con registro corrupto: la llamada sigue con el modelo base', async () => {
    setFeatureOverride('lora_adapters', true);
    setAppSetting(adapterSettingKey(TENANT_A), '###corrupto###');
    const captured: Array<{ url: string; body: any }> = [];
    const restore = mockFetchLlm(captured);
    try {
      const result = await runWithTenantScope(TENANT_A, () =>
        generateWithConfig({ prompt: 'x' }, LOCAL_OLLAMA_CFG, 'sys', 0.7, 100),
      );
      expect(result.success).toBe(true);
      expect(captured[0].body.model).toBe('qwen3:4b');
    } finally {
      restore();
    }
  });
});

describe('rutas: badge "En uso" (fase 6)', () => {
  it('flag ON + adapter registrado: GET muestra el badge En uso', async () => {
    setFeatureOverride('lora_adapters', true);
    registerAdapter(USER_TENANT, { name: 'mi-adapter.gguf', path: '/srv/adapters/mi-adapter.gguf', model: 'qwen3:4b' });
    const res = await authRequest('GET', '/admin/settings/llm-adapters');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('>En uso<');
    expect(html).toContain('mi-adapter.gguf');
  });

  it('flag ON sin adapter: GET no muestra el badge', async () => {
    setFeatureOverride('lora_adapters', true);
    insertDraft({ tenant: USER_TENANT, title: 'U', content: 'u ok', status: 'approved' });
    const res = await authRequest('GET', '/admin/settings/llm-adapters');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Estado por espacio de trabajo');
    expect(html).not.toContain('>En uso<');
  });
});
