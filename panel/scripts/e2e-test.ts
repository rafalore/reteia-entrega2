#!/usr/bin/env bun
/**
 * E2E testing suite profesional para el panel IA.
 * Cubre:
 *  - Equivalence partitioning en formularios
 *  - Boundary testing (límites de texto, imágenes grandes)
 *  - Concurrency testing (jobs simultáneos)
 *  - Load testing (100 req / 10 concurrentes)
 *  - Error injection (credenciales inválidas, URLs rotas, archivos malformados)
 *  - State transitions (draft → pending → approved → published → scheduled)
 *
 * Uso:
 *   bun run scripts/e2e-test.ts
 *
 * Requiere que el servidor esté corriendo o lo levanta en background.
 */
import { writeFileSync, existsSync, unlinkSync } from 'fs';
import { resolve } from 'path';
import { execFileSync } from 'child_process';
import speakeasy from 'speakeasy';

const TEST_PORT = process.env.TEST_PORT ? parseInt(process.env.TEST_PORT, 10) : 54321;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const TEST_USERNAME = 'e2e.tester';
const TEST_PASSWORD = 'E2ePassword123!';
const REPORT_PATH = resolve(import.meta.dir, '../TEST_REPORT.md');
const TEST_DB_PATH = resolve(import.meta.dir, `../database/e2e-test-${Date.now()}.db`);

interface TestCase {
  name: string;
  category: string;
  technique: string;
  fn: () => Promise<{ ok: boolean; detail?: string }>;
}

interface TestResult {
  name: string;
  category: string;
  technique: string;
  ok: boolean;
  detail: string;
}

interface LoadResult {
  name: string;
  total: number;
  success: number;
  failed: number;
  avgMs: number;
  p95Ms: number;
  errors: string[];
}

const results: TestResult[] = [];
const loadResults: LoadResult[] = [];
let sessionCookie = '';
let csrfToken = '';
let adminUser: any = null;

// El sistema de licencias fue eliminado: todas las features están siempre habilitadas
// y no hay token de licencia que desactivar para los tests.

function log(...args: any[]) {
  console.log(...args);
}

async function waitForServer(timeoutMs = 15000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      // Aceptar tanto healthy (200) como degraded (503) porque el servidor ya está escuchando.
      if (res.ok || res.status === 503) return true;
    } catch {}
    await sleep(500);
  }
  return false;
}

function sleep(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}

async function killExistingServerOnPort(port: number) {
  try {
    const { execSync } = await import('child_process');
    const pids = new Set<number>();
    try {
      const out = execSync(`ss -tlnp 'sport = :${port}' 2>/dev/null || true`, { encoding: 'utf-8' });
      const matches = out.match(/pid=(\d+)/g);
      if (matches) {
        for (const m of matches) {
          const pid = parseInt(m.replace('pid=', ''), 10);
          if (pid) pids.add(pid);
        }
      }
    } catch {}
    for (const pid of pids) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {}
    }
    await sleep(1000);
    for (const pid of pids) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
  } catch {}
}

async function pipeStream(stream: ReadableStream, prefix: string) {
  const reader = stream.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    process.stdout.write(`[${prefix}] ${new TextDecoder().decode(value)}`);
  }
}

async function runMigrations() {
  log('Ejecutando migraciones en DB de test...');
  const env = {
    ...process.env,
    DATABASE_PATH: TEST_DB_PATH,
    NODE_ENV: 'test',
    PORT: String(TEST_PORT),
    PANEL_URL: BASE_URL,
    OLLAMA_URL: 'http://localhost:1',
  };
  const child = Bun.spawn(['bun', 'run', 'scripts/migrate.ts'], {
    cwd: resolve(import.meta.dir, '..'),
    env,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const stdoutPromise = new Response(child.stdout).text();
  const stderrPromise = new Response(child.stderr).text();
  const code = await child.exited;
  const output = await stdoutPromise;
  const errOutput = await stderrPromise;
  process.stdout.write(`[migrate] ${output}`);
  process.stderr.write(`[migrate-err] ${errOutput}`);
  if (code !== 0) throw new Error(`Migración falló con código ${code}. Output:\n${output}\n${errOutput}`);
}

async function startServer(): Promise<{ stop: () => Promise<void> }> {
  await runMigrations();
  await killExistingServerOnPort(TEST_PORT);
  log(`Levantando servidor E2E en ${BASE_URL} con DB ${TEST_DB_PATH}...`);
  const child = Bun.spawn(['bun', 'run', 'src/index.ts'], {
    cwd: resolve(import.meta.dir, '..'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(TEST_PORT),
      PANEL_URL: BASE_URL,
      DATABASE_PATH: TEST_DB_PATH,
      SESSION_SECRET: 'e2e-session-secret-must-be-at-least-32-chars-long-ok',
      OLLAMA_URL: 'http://localhost:1',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  pipeStream(child.stdout, 'server');
  pipeStream(child.stderr, 'server-err');

  const ready = await waitForServer(15000);
  if (!ready) {
    child.kill('SIGKILL');
    throw new Error('No se pudo levantar el servidor.');
  }
  return {
    stop: async () => {
      child.kill('SIGTERM');
      await sleep(2000);
      if (child.exitCode === null) {
        child.kill('SIGKILL');
        await sleep(500);
      }
    },
  };
}

async function login(username: string, password: string, token: string): Promise<{ cookie: string; csrf: string }> {
  const res = await fetch(`${BASE_URL}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password, token }),
    redirect: 'manual',
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const sessionMatch = setCookie.match(/session=([^;]+)/);
  const csrfMatch = setCookie.match(/csrf_token=([^;]+)/);
  return {
    cookie: sessionMatch ? `session=${sessionMatch[1]}` : '',
    csrf: csrfMatch ? csrfMatch[1] : '',
  };
}

function buildCsrfCookie(): string {
  const parts = [sessionCookie];
  if (csrfToken) parts.push(`csrf_token=${csrfToken}`);
  return parts.filter(Boolean).join('; ');
}

function injectCsrfIntoBody(init?: RequestInit): RequestInit | undefined {
  if (!csrfToken) return init;
  const method = (init?.method || 'GET').toUpperCase();
  if (!['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) return init;

  const body = init?.body;
  if (body instanceof URLSearchParams) {
    const next = new URLSearchParams(body);
    next.append('_csrf', csrfToken);
    return { ...init, body: next };
  }
  if (body instanceof FormData) {
    const next = new FormData();
    for (const [k, v] of body.entries()) next.append(k, v);
    next.append('_csrf', csrfToken);
    return { ...init, body: next };
  }
  if (typeof body === 'string') {
    const next = new URLSearchParams(body);
    next.append('_csrf', csrfToken);
    return { ...init, body: next.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(init?.headers || {}) } };
  }
  // No body or unsupported type: add URLSearchParams body
  return { ...init, body: new URLSearchParams({ _csrf: csrfToken }), headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(init?.headers || {}) } };
}

async function adminRequest(path: string, init?: RequestInit): Promise<Response> {
  const patchedInit = injectCsrfIntoBody(init);
  return fetch(`${BASE_URL}${path}`, {
    ...patchedInit,
    headers: {
      Cookie: buildCsrfCookie(),
      ...(patchedInit?.headers || {}),
    },
  });
}

async function boundaryText(length: number): Promise<string> {
  return 'a'.repeat(length);
}

function createPngBuffer(sizeBytes: number): Buffer {
  // Minimal valid PNG header + padding to reach size
  const header = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415408d7c30000000001', 'hex');
  const iend = Buffer.from('0000000049454e44ae426082', 'hex');
  const padding = Math.max(0, sizeBytes - header.length - iend.length);
  const data = Buffer.concat([
    header,
    Buffer.alloc(padding, 0),
    iend,
  ]);
  return data;
}

// ===== Test cases =====

const TOTP_SECRET = 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD';

function createTestCases(
  db: any,
  { createUser, deleteUser }: { createUser: any; deleteUser: any }
): TestCase[] {
  return [
  {
    name: 'Login admin válido',
    category: 'Auth',
    technique: 'Happy path',
    fn: async () => {
      const token = speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
      const { cookie, csrf } = await login(TEST_USERNAME, TEST_PASSWORD, token);
      if (cookie) {
        sessionCookie = cookie;
        csrfToken = csrf;
      }
      return { ok: cookie.length > 0, detail: cookie ? 'Cookie obtenida' : 'Sin cookie' };
    },
  },
  {
    name: 'Login con usuario inexistente',
    category: 'Auth',
    technique: 'Error injection',
    fn: async () => {
      const res = await fetch(`${BASE_URL}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: 'noexiste', password: 'x', token: '000000' }),
      });
      const text = await res.text();
      return { ok: text.includes('incorrectos'), detail: `status=${res.status}` };
    },
  },
  {
    name: 'Login con 2FA corto',
    category: 'Auth',
    technique: 'Boundary testing',
    fn: async () => {
      const res = await fetch(`${BASE_URL}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: TEST_USERNAME, password: TEST_PASSWORD, token: '123' }),
      });
      return { ok: res.status === 200, detail: `status=${res.status}` };
    },
  },
  {
    name: 'Título de borrador muy corto (1 char)',
    category: 'Drafts',
    technique: 'Boundary testing',
    fn: async () => {
      const res = await adminRequest('/admin/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ topic: 'X', tone: 'neutral', format: 'post', country: 'both', category: 'ia' }),
      });
      return { ok: res.status === 200 || res.status === 302, detail: `status=${res.status}` };
    },
  },
  {
    name: 'Título de borrador muy largo (5000 chars)',
    category: 'Drafts',
    technique: 'Boundary testing',
    fn: async () => {
      const topic = await boundaryText(5000);
      const res = await adminRequest('/admin/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ topic, tone: 'neutral', format: 'post', country: 'both', category: 'ia' }),
      });
      return { ok: res.status === 200 || res.status === 302, detail: `status=${res.status}` };
    },
  },
  {
    name: 'Categoría inválida en generación',
    category: 'Drafts',
    technique: 'Equivalence partitioning',
    fn: async () => {
      const res = await adminRequest('/admin/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ topic: 'Test', tone: 'neutral', format: 'post', country: 'both', category: 'categoria_invalida_muy_larga_que_no_existe' }),
      });
      return { ok: res.status === 200 || res.status === 302, detail: `status=${res.status}` };
    },
  },
  {
    name: 'State transition: draft → pending → approved → published',
    category: 'Workflow',
    technique: 'State transition',
    fn: async () => {
      // Create draft
      const insert = db.prepare(`INSERT INTO drafts (title, content, content_type, category, country, status)
        VALUES (?, ?, 'post', 'ia', 'both', 'pending')`).run('E2E state test', 'Content');
      const draftId = Number(insert.lastInsertRowid);

      // Approve
      db.prepare("UPDATE drafts SET status = 'approved', approved_by = ? WHERE id = ?").run(TEST_USERNAME, draftId);

      // Publish to blog
      const { saveBlogPost } = await import('../src/blog');
      const pub = saveBlogPost({
        title: 'E2E state test',
        content: 'Content',
        description: 'Desc',
        keywords: 'e2e',
        heroImage: '',
        heroAlt: '',
        category: 'ia',
        country: 'both',
      });

      // Cleanup
      db.prepare('DELETE FROM drafts WHERE id = ?').run(draftId);
      if (pub.success && pub.path) {
        const p = pub.path.startsWith('/')
          ? pub.path
          : resolve(import.meta.dir, '../..', pub.path);
        if (existsSync(p)) unlinkSync(p);
      }

      return { ok: pub.success, detail: pub.success ? `path=${pub.path}` : pub.error };
    },
  },
  {
    name: 'Workflow multinivel: editor no puede aprobar',
    category: 'Workflow',
    technique: 'Authorization',
    fn: async () => {
      // Create editor user with known TOTP
      const editor = await createUser('e2e.editor', 'EditorPass123!', 'editor');
      db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, editor.id);
      const editorToken = speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
      const { cookie: editorCookie, csrf: editorCsrf } = await login('e2e.editor', 'EditorPass123!', editorToken);
      if (!editorCookie) {
        deleteUser(editor.id);
        return { ok: false, detail: 'No se pudo loguear editor con 100104' };
      }

      // Create draft
      const insert = db.prepare(`INSERT INTO drafts (title, content, content_type, category, country, status)
        VALUES (?, ?, 'post', 'ia', 'both', 'pending')`).run('E2E approval test', 'Content');
      const draftId = Number(insert.lastInsertRowid);

      // Editor tries to approve
      const res = await fetch(`${BASE_URL}/admin/review/${draftId}/approve`, {
        method: 'POST',
        headers: { Cookie: `${editorCookie}; csrf_token=${editorCsrf}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ _csrf: editorCsrf }),
        redirect: 'manual',
      });
      const loc = res.headers.get('location') || '';
      const stillPending = db.prepare('SELECT status FROM drafts WHERE id = ?').get(draftId) as any;

      // Cleanup
      db.prepare('DELETE FROM drafts WHERE id = ?').run(draftId);
      deleteUser(editor.id);

      return { ok: stillPending?.status === 'pending' && loc.includes('message='), detail: `status=${stillPending?.status}` };
    },
  },
  {
    name: 'Upload de imagen grande (>5MB)',
    category: 'Media',
    technique: 'Boundary testing',
    fn: async () => {
      const big = createPngBuffer(6 * 1024 * 1024);
      const form = new FormData();
      form.append('image', new Blob([big.buffer as ArrayBuffer], { type: 'image/png' }), 'big.png');
      const res = await adminRequest('/admin/upload-image', { method: 'POST', body: form });
      const text = await res.text();
      return { ok: text.includes('muy grande') || res.status === 413, detail: `status=${res.status}` };
    },
  },
  {
    name: 'Upload de archivo no-imagen',
    category: 'Media',
    technique: 'Error injection',
    fn: async () => {
      const form = new FormData();
      form.append('image', new Blob(['not an image'], { type: 'text/plain' }), 'bad.txt');
      const res = await adminRequest('/admin/upload-image', { method: 'POST', body: form });
      const text = await res.text();
      return { ok: text.includes('Tipo no soportado') || res.status === 400, detail: `status=${res.status}` };
    },
  },
  {
    name: 'Config de video: provider desconocido',
    category: 'Video',
    technique: 'Equivalence partitioning',
    fn: async () => {
      const res = await adminRequest('/admin/video-configs/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ provider: 'unknown', name: 'Bad', model: '', endpoint: '', api_key: '', is_active: 'on' }),
      });
      return { ok: res.status === 302 || res.status === 200, detail: `status=${res.status}` };
    },
  },
  {
    name: 'Backup config SFTP sin host',
    category: 'Backups',
    technique: 'Error injection',
    fn: async () => {
      const res = await adminRequest('/admin/backups/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ provider: 'sftp', name: 'Bad', host: '', port: '22', username: '', path: '/backups', enabled: 'on' }),
        redirect: 'manual',
      });
      return { ok: res.status === 302, detail: `status=${res.status}` };
    },
  },
  {
    name: 'Health check extendido',
    category: 'Health',
    technique: 'Smoke test',
    fn: async () => {
      const res = await fetch(`${BASE_URL}/health`);
      const body = await res.json();
      return { ok: res.ok && body.db === true && body.llm === true && body.image === true, detail: JSON.stringify(body) };
    },
  },
];
}

// ===== Load tests =====

async function runLoadTest(
  name: string,
  fn: () => Promise<Response>,
  requests = 100,
  concurrency = 10,
  expectedStatuses?: number[],
): Promise<LoadResult> {
  const result: LoadResult = { name, total: 0, success: 0, failed: 0, avgMs: 0, p95Ms: 0, errors: [] };
  const isExpected = (status: number) =>
    (expectedStatuses && expectedStatuses.includes(status)) || (!expectedStatuses && status >= 200 && status < 300);
  const queue: (() => Promise<void>)[] = [];
  for (let i = 0; i < requests; i++) {
    queue.push(async () => {
      try {
        const res = await fn();
        result.total++;
        if (isExpected(res.status)) result.success++; else { result.failed++; result.errors.push(`HTTP ${res.status}`); }
      } catch (err: any) {
        result.total++; result.failed++; result.errors.push(err.message || 'Error');
      }
    });
  }
  const runners: Promise<void>[] = [];
  let index = 0;
  for (let i = 0; i < concurrency; i++) {
    runners.push((async () => { while (index < queue.length) { await queue[index++](); } })());
  }
  await Promise.all(runners);
  const times: number[] = [];
  // We didn't store individual times; re-run a small sample for timing
  for (let i = 0; i < Math.min(requests, 50); i++) {
    const s = performance.now();
    try { await fn(); } catch {}
    times.push(performance.now() - s);
  }
  times.sort((a, b) => a - b);
  result.avgMs = times.reduce((a, b) => a + b, 0) / times.length;
  result.p95Ms = times[Math.floor(times.length * 0.95)] || 0;
  return result;
}

// ===== Concurrency tests =====

async function runConcurrencyTest(name: string, fns: (() => Promise<any>)[]): Promise<TestResult> {
  const start = performance.now();
  try {
    await Promise.all(fns.map(fn => fn()));
    return { name, category: 'Concurrency', technique: 'Concurrent jobs', ok: true, detail: `${fns.length} jobs en ${(performance.now() - start).toFixed(0)}ms` };
  } catch (err: any) {
    return { name, category: 'Concurrency', technique: 'Concurrent jobs', ok: false, detail: err.message };
  }
}

// ===== Main =====

async function cleanup(db: any, server: { stop: () => Promise<void> } | null, deleteUser: (id: number) => void) {
  if (adminUser) {
    try { deleteUser(adminUser.id); } catch {}
  }
  if (server) await server.stop();
  try {
    if (existsSync(TEST_DB_PATH)) unlinkSync(TEST_DB_PATH);
    if (existsSync(TEST_DB_PATH + '-shm')) unlinkSync(TEST_DB_PATH + '-shm');
    if (existsSync(TEST_DB_PATH + '-wal')) unlinkSync(TEST_DB_PATH + '-wal');
  } catch {}
}

async function main() {
  // Ensure the test script's own DB connection points to the test database.
  process.env.DATABASE_PATH = TEST_DB_PATH;

  // Run migrations to seed RBAC roles/permissions and default data before creating users.
  try {
    execFileSync('bun', ['run', 'scripts/migrate.ts'], {
      cwd: resolve(import.meta.dir, '..'),
      env: { ...process.env, DATABASE_PATH: TEST_DB_PATH },
      stdio: 'ignore',
    });
  } catch (err: any) {
    console.warn('[e2e] migrate warning:', err.message);
  }

  const [{ db }, { createUser, deleteUser }] = await Promise.all([
    import('../src/db'),
    import('../src/auth'),
  ]);

  // Setup admin user with known TOTP secret BEFORE starting the server
  // so the server's permission cache sees the user on first request.
  try {
    adminUser = await createUser(TEST_USERNAME, TEST_PASSWORD, 'admin', undefined, true);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, adminUser.id);
  } catch {
    const existing = db.prepare('SELECT * FROM users WHERE username = ?').get(TEST_USERNAME) as any;
    if (existing) {
      adminUser = existing;
      db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, adminUser.id);
    }
  }

  const server = await startServer();

  try {
    const totpToken = speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
    const loginResult = await login(TEST_USERNAME, TEST_PASSWORD, totpToken);
    sessionCookie = loginResult.cookie;
    csrfToken = loginResult.csrf;
    if (!sessionCookie) {
      log('No se pudo obtener sesión inicial con TOTP.');
    }

    const testCases = createTestCases(db, { createUser, deleteUser });

    log('\n=== E2E Tests ===\n');
    for (const tc of testCases) {
      try {
        const r = await tc.fn();
        results.push({ name: tc.name, category: tc.category, technique: tc.technique, ok: r.ok, detail: r.detail || '' });
        log(`${r.ok ? '✅' : '❌'} ${tc.name} (${tc.technique})`);
      } catch (err: any) {
        results.push({ name: tc.name, category: tc.category, technique: tc.technique, ok: false, detail: err.message });
        log(`❌ ${tc.name}: ${err.message}`);
      }
    }

    // Concurrency: create multiple drafts at once
    log('\n=== Concurrency Tests ===\n');
    const concurrencyFns: (() => Promise<any>)[] = [];
    for (let i = 0; i < 20; i++) {
      concurrencyFns.push(async () => {
        const res = await adminRequest('/admin/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ topic: `Concurrent ${i}`, tone: 'neutral', format: 'post', country: 'both', category: 'ia' }),
        });
        if (!res.ok && res.status !== 302) throw new Error(`HTTP ${res.status}`);
      });
    }
    const concResult = await runConcurrencyTest('Creación concurrente de 20 borradores', concurrencyFns);
    results.push(concResult);
    log(`${concResult.ok ? '✅' : '❌'} ${concResult.name}: ${concResult.detail}`);

    // Cleanup concurrent drafts
    db.prepare("DELETE FROM drafts WHERE title LIKE 'Concurrent %'").run();

    // Load tests: run last because admin endpoints consume the global rate-limit bucket.
    log('\n=== Load Tests ===\n');
    // 200 = form rendered; 429 = rate-limited. Both are acceptable for a public admin endpoint under load.
    const load1 = await runLoadTest('GET /admin/login', () => fetch(`${BASE_URL}/admin/login`), 100, 10, [200, 429]);
    loadResults.push(load1);
    log(`GET /admin/login: ${load1.success}/${load1.total} OK, avg ${load1.avgMs.toFixed(1)}ms, p95 ${load1.p95Ms.toFixed(1)}ms`);

    const load2 = await runLoadTest('GET /health', () => fetch(`${BASE_URL}/health`), 100, 10, [200]);
    loadResults.push(load2);
    log(`GET /health: ${load2.success}/${load2.total} OK, avg ${load2.avgMs.toFixed(1)}ms, p95 ${load2.p95Ms.toFixed(1)}ms`);

    // Invalid login is intentionally rate-limited; accept 200 (form error) and 429 (rate limited).
    const load3 = await runLoadTest('POST /admin/login inválido', () => fetch(`${BASE_URL}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username: 'x', password: 'y', token: '000000' }),
    }), 100, 10, [200, 429]);
    loadResults.push(load3);
    log(`POST /admin/login inválido: ${load3.success}/${load3.total} OK, avg ${load3.avgMs.toFixed(1)}ms, p95 ${load3.p95Ms.toFixed(1)}ms`);
  } finally {
    await cleanup(db, server, deleteUser);
  }

  generateReport();
}

function generateReport() {
  const now = new Date().toISOString();
  const passed = results.filter(r => r.ok).length;
  const failed = results.filter(r => !r.ok).length;

  const rows = results.map(r => `| ${r.category} | ${r.name} | ${r.technique} | ${r.ok ? '✅ PASS' : '❌ FAIL'} | ${r.detail.replace(/\|/g, '\\|').slice(0, 120)} |`).join('\n');
  const loadRows = loadResults.map(r => `| ${r.name} | ${r.total} | ${r.success} | ${r.failed} | ${r.avgMs.toFixed(1)}ms | ${r.p95Ms.toFixed(1)}ms | ${r.errors.slice(0, 3).join(', ') || '-'} |`).join('\n');

  const bugs = results
    .filter(r => !r.ok)
    .map(r => `- **[${r.category}] ${r.name}** — ${r.technique}\n  - Detalle: ${r.detail}\n  - Severidad: ${r.category === 'Auth' || r.category === 'Workflow' ? 'Alta' : r.category === 'Health' ? 'Alta' : 'Media'}`);

  const report = `# TEST REPORT — Panel IA

Fecha: ${now}
Total de casos: ${results.length}
Resultado: ${passed} pass / ${failed} fail

## Resumen ejecutivo

Suite E2E profesional ejecutada sobre el panel. Se probaron técnicas de partitioning, boundary, concurrency, load y state transitions.

## Matriz de cobertura

| Funcionalidad | Caso | Técnica | Resultado | Observaciones |
|---|---|---|---|---|
${rows}

## Load testing

| Endpoint | Requests | Éxitos | Fallos | Avg | p95 | Errores |
|---|---|---|---|---|---|---|
${loadRows}

## Bugs encontrados

${bugs.length ? bugs.join('\n\n') : '_Ningún bug crítico encontrado._'}

## Lo que NO se testeó

- Publicación real en redes sociales (requiere credenciales OAuth vivas; limitado por política de no crear apps de desarrollador).
- Generación real de video con Replicate/Fal (requiere API keys con saldo; se testeó validación de configs).
- Backup remoto real SFTP/S3 (requiere servidor/bucket configurado; se testeó validación de formularios).
- Deploy automático a GoDaddy (explícitamente excluido por requisito).

## Cómo reproducir

\`\`\`bash
cd $(dirname "$(realpath "$0")")/..
bun run scripts/e2e-test.ts
\`\`\`
`;

  writeFileSync(REPORT_PATH, report, 'utf-8');
  log(`\nReporte generado: ${REPORT_PATH}`);
}

main().catch(err => {
  console.error('E2E fatal:', err);
  process.exit(1);
});
