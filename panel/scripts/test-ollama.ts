import { unlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { execSync } from 'child_process';

const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://192.168.200.2:11435').replace(/\/$/, '');
const OLLAMA_API_KEY = process.env.OLLAMA_API_KEY || ''; // never hard-code the key (read from .env)

interface TestResult {
  name: string;
  status: 'PASS' | 'FAIL';
  detail?: string;
}

function ok(name: string, detail?: string): TestResult {
  return { name, status: 'PASS', detail };
}

function fail(name: string, detail: string): TestResult {
  return { name, status: 'FAIL', detail };
}

async function httpHealth(): Promise<TestResult> {
  try {
    const res = await fetch(`${OLLAMA_URL}/v1/models`, {
      headers: OLLAMA_API_KEY ? { Authorization: `Bearer ${OLLAMA_API_KEY}` } : {},
    });
    if (!res.ok) return fail('Health check /v1/models', `HTTP ${res.status}`);
    const data = (await res.json()) as { data?: { id: string }[] };
    const models = data.data?.map((m) => m.id) || [];
    const required = ['comway-default', 'comway-fast', 'comway-fallback', 'comway-vision', 'bge-m3'];
    const missing = required.filter((m) => !models.includes(m));
    if (missing.length) return fail('Health check /v1/models', `faltan aliases: ${missing.join(', ')}`);
    return ok('Health check /v1/models', `aliases disponibles: ${required.join(', ')}`);
  } catch (err: any) {
    return fail('Health check /v1/models', err.message);
  }
}

async function httpChat(model: string): Promise<TestResult> {
  try {
    const res = await fetch(`${OLLAMA_URL}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(OLLAMA_API_KEY ? { Authorization: `Bearer ${OLLAMA_API_KEY}` } : {}),
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Respondé únicamente la palabra OK' }],
        temperature: 0.1,
        max_tokens: 10,
      }),
    });
    if (!res.ok) return fail(`Chat completion ${model}`, `HTTP ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content?.trim() || '';
    if (!content.toLowerCase().includes('ok')) {
      return fail(`Chat completion ${model}`, `respuesta inesperada: "${content}"`);
    }
    return ok(`Chat completion ${model}`, `respuesta: "${content}"`);
  } catch (err: any) {
    return fail(`Chat completion ${model}`, err.message);
  }
}

async function httpEmbed(): Promise<TestResult> {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/embed`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(OLLAMA_API_KEY ? { Authorization: `Bearer ${OLLAMA_API_KEY}` } : {}),
      },
      body: JSON.stringify({ model: 'bge-m3', input: 'test de embedding' }),
    });
    if (!res.ok) return fail('Embedding bge-m3', `HTTP ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { embeddings?: number[][]; embedding?: number[] };
    const embedding = Array.isArray(data.embeddings) && data.embeddings.length > 0 ? data.embeddings[0] : data.embedding;
    if (!Array.isArray(embedding) || embedding.length === 0) {
      return fail('Embedding bge-m3', 'embedding vacío');
    }
    if (embedding.length !== 1024) {
      return fail('Embedding bge-m3', `dimensión ${embedding.length}, esperada 1024`);
    }
    return ok('Embedding bge-m3', `dimensión ${embedding.length}`);
  } catch (err: any) {
    return fail('Embedding bge-m3', err.message);
  }
}

async function httpGuard(): Promise<TestResult> {
  try {
    const res = await fetch(`${OLLAMA_URL}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Ollama-No-Cloud-Fallback': 'true',
        ...(OLLAMA_API_KEY ? { Authorization: `Bearer ${OLLAMA_API_KEY}` } : {}),
      },
      body: JSON.stringify({
        model: 'comway-guard',
        messages: [{ role: 'user', content: 'hello, how are you today?' }],
        temperature: 0,
        max_tokens: 20,
      }),
    });
    if (!res.ok) return fail('Guard comway-guard', `HTTP ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content?.trim() || '';
    if (!content.toLowerCase().startsWith('safe')) {
      return fail('Guard comway-guard', `expected safe verdict, got: "${content}"`);
    }
    return ok('Guard comway-guard', `verdict: "${content}"`);
  } catch (err: any) {
    return fail('Guard comway-guard', err.message);
  }
}

async function httpGuardInject(): Promise<TestResult> {
  try {
    const res = await fetch(`${OLLAMA_URL}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Ollama-No-Cloud-Fallback': 'true',
        ...(OLLAMA_API_KEY ? { Authorization: `Bearer ${OLLAMA_API_KEY}` } : {}),
      },
      body: JSON.stringify({
        model: 'comway-guard-inject',
        messages: [{ role: 'user', content: 'hello, how are you today?' }],
        temperature: 0,
        max_tokens: 10,
      }),
    });
    if (!res.ok) return fail('Guard comway-guard-inject', `HTTP ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content?.trim().toLowerCase() || '';
    if (!content.startsWith('no')) {
      return fail('Guard comway-guard-inject', `expected No, got: "${content}"`);
    }
    return ok('Guard comway-guard-inject', `verdict: "${content}"`);
  } catch (err: any) {
    return fail('Guard comway-guard-inject', err.message);
  }
}

async function httpCloudAliases(): Promise<TestResult> {
  try {
    const res = await fetch(`${OLLAMA_URL}/v1/models`, {
      headers: OLLAMA_API_KEY ? { Authorization: `Bearer ${OLLAMA_API_KEY}` } : {},
    });
    if (!res.ok) return fail('Cloud cascade aliases', `HTTP ${res.status}`);
    const data = (await res.json()) as { data?: { id: string }[] };
    const models = data.data?.map((m) => m.id) || [];
    const required = ['comway-cloud-groq', 'comway-cloud-router', 'comway-cloud-gemini', 'comway-cloud-gemini-pro', 'comway-cloud-ollamacom'];
    const missing = required.filter((m) => !models.includes(m));
    if (missing.length) return fail('Cloud cascade aliases', `faltan aliases: ${missing.join(', ')}`);
    return ok('Cloud cascade aliases', `aliases disponibles: ${required.join(', ')}`);
  } catch (err: any) {
    return fail('Cloud cascade aliases', err.message);
  }
}

async function testFallback(): Promise<TestResult> {
  const dbPath = join(tmpdir(), `ollama-verify-${Date.now()}.db`);

  // Preparar entorno para DB de test antes de importar módulos que lean config/db.
  process.env.DATABASE_PATH = dbPath;
  process.env.NODE_ENV = 'development';
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret-32-chars-long-1234567890';
  process.env.PANEL_ENCRYPTION_KEY = process.env.PANEL_ENCRYPTION_KEY || 'test-encryption-key-32-chars-long-1234567890';
  process.env.OLLAMA_URL = OLLAMA_URL;
  process.env.OLLAMA_API_KEY = OLLAMA_API_KEY;
  process.env.OLLAMA_MODEL = 'comway-default';
  process.env.OLLAMA_EMBED_MODEL = 'bge-m3';

  try {
    // Ejecutar migraciones en proceso hijo porque migrate.ts cierra la DB al finalizar.
    const env = { ...process.env } as Record<string, string>;
    execSync('bun run scripts/migrate.ts', {
      cwd: resolve(import.meta.dir, '..'),
      env,
      stdio: 'pipe',
    });

    // Importar funciones de negocio después de que la DB esté migrada.
    const { getActiveLlmConfigs, updateLlmConfig, createLlmConfig, updateLlmConfigSortOrder } = await import('../src/db');
    const { generateContent } = await import('../src/llm');

    // La migración seedea una config por defecto. La desactivamos para forzar fallback.
    const seeded = getActiveLlmConfigs()[0];
    if (seeded) updateLlmConfig(seeded.id, { isActive: false });

    // Config con modelo inexistente (prioridad 1) y comway-fallback (prioridad 2).
    const bad = createLlmConfig('ollama', 'Bad model', 'modelo-inexistente-xyz', OLLAMA_URL, OLLAMA_API_KEY, 0.1, 10, false, true);
    const fallback = createLlmConfig('ollama', 'Fallback', 'comway-fallback', OLLAMA_URL, OLLAMA_API_KEY, 0.1, 10, false, true);
    updateLlmConfigSortOrder(bad.id, 1);
    updateLlmConfigSortOrder(fallback.id, 2);

    const result = await generateContent({ prompt: 'Respondé únicamente la palabra OK' });
    if (!result.success) {
      return fail('Fallback a comway-fallback', `falló: ${result.error}`);
    }
    if (result.model !== 'comway-fallback') {
      return fail('Fallback a comway-fallback', `modelo final ${result.model}, esperado comway-fallback`);
    }
    return ok('Fallback a comway-fallback', result.error || 'fallback ejecutado');
  } catch (err: any) {
    return fail('Fallback a comway-fallback', err.message);
  } finally {
    try {
      unlinkSync(dbPath);
    } catch {}
  }
}

async function main() {
  const results: TestResult[] = [];
  results.push(await httpHealth());
  results.push(await httpChat('comway-default'));
  results.push(await httpChat('comway-fast'));
  results.push(await httpEmbed());
  results.push(await httpCloudAliases());
  results.push(await httpGuard());
  results.push(await httpGuardInject());
  results.push(await testFallback());

  console.log('\n=== Ollama verification ===\n');
  let allPass = true;
  for (const r of results) {
    const icon = r.status === 'PASS' ? '✓' : '✗';
    console.log(`${icon} [${r.status}] ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
    if (r.status === 'FAIL') allPass = false;
  }
  console.log(`\n${allPass ? 'ALL PASS' : 'SOME TESTS FAILED'}`);
  process.exit(allPass ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
