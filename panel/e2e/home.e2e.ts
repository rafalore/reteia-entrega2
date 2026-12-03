import { test, expect, type Page } from '@playwright/test';
import { spawn, ChildProcess } from 'child_process';
import { createServer, type Server } from 'http';
import { writeFileSync, existsSync, unlinkSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import speakeasy from 'speakeasy';

/**
 * home.e2e.ts - E2E del home agéntico (CW-138, H6.2).
 *
 * Casos (workers:1, en orden):
 *   1. Flag ON: /admin/home renderiza cards + chat; un mensaje dispara la
 *      corrida (prepare -> tools -> reply) contra un LLM mock OpenAI-compatible
 *      sembrado en llm_configs, y el log del chat muestra la tool invocada y
 *      la respuesta final (SSE real, mismos eventos que vería un usuario).
 *   2. Write HITL: pedir un borrador pausa la corrida en awaiting_human (la
 *      propuesta frena en la bandeja) y NO crea el draft en la tabla drafts.
 *   3. Rate limit: con home_agentic_max_runs_per_hour='1' sembrado en
 *      app_settings, el chat muestra el mensaje amable de 429.
 *   4. Fail-closed: apagar el módulo vía PUT /admin/api/modules/home_agentico
 *      muestra el CTA al wizard, oculta el formulario y el POST de chat
 *      responde 404.
 *
 * El LLM mock decide por contenido del prompt: "Planificá los pasos" -> plan
 * JSON (con crear_borrador si el mensaje del usuario pedía un borrador);
 * "Resultados de las tools" -> texto de respuesta final. NODE_ENV=test
 * bypassa el filtro SSRF (security.ts isUrlAllowed), así el endpoint puede
 * ser 127.0.0.1.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TEST_PORT = 54321;
let MOCK_LLM_PORT = 0;
const BASE_URL = `http://localhost:${TEST_PORT}`;
let MOCK_BASE_URL = '';
const TEST_DB_PATH = resolve(__dirname, `../database/e2e-home-${Date.now()}.db`);
const TOTP_SECRET = 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD';
const ENCRYPTION_KEY = ('e2e-encryption-key-mu' + 'st-be-32-chars-long-ok');

let panelProcess: ChildProcess | null = null;
let mockServer: Server | null = null;
let adminCookies = '';

function sleep(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}

async function waitForServer(url: string, timeoutMs = 15000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 503) return true;
    } catch {}
    await sleep(300);
  }
  return false;
}

/**
 * @summary LLM mock OpenAI-compatible. Responde según el prompt del caller:
 *   prepare (contiene "Planificá los pasos") -> JSON del contrato tool_calls;
 *   reply (contiene "Resultados de las tools") -> texto plano de respuesta.
 */
async function startMockLlm(): Promise<Server> {
  const server = createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/chat/completions') {
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'not found' }));
      return;
    }
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      let prompt = '';
      try {
        const body = JSON.parse(raw);
        const userMsg = (body.messages || []).filter((m: any) => m.role === 'user').pop();
        prompt = String(userMsg?.content || '');
      } catch {}

      // El prompt del nodo prepare SIEMPRE menciona "borrador" (instrucción al
      // LLM real); la decisión tiene que tomarse sobre el MENSAJE DEL USUARIO
      // citado, no sobre el prompt completo.
      const quoted = prompt.match(/Mensaje del usuario: "([^"]*)"/);
      const userMessage = quoted ? quoted[1] : prompt;

      let content: string;
      if (prompt.includes('Planificá los pasos')) {
        if (userMessage.includes('borrador')) {
          content = JSON.stringify({
            tool_calls: [
              { tool: 'crear_borrador', args: { title: 'Borrador e2e', content: 'Contenido del borrador e2e' } },
            ],
          });
        } else {
          content = JSON.stringify({ tool_calls: [{ tool: 'resumen_hoy', args: {} }] });
        }
      } else if (prompt.includes('Resultados de las tools')) {
        content = 'Resumen del día: todo en orden, tres publicaciones programadas.';
      } else {
        content = 'OK';
      }

      res.setHeader('Content-Type', 'application/json');
      res.writeHead(200);
      res.end(JSON.stringify({
        choices: [{ message: { role: 'assistant', content }, index: 0 }],
        model: 'mock-home',
      }));
    });
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  MOCK_LLM_PORT = typeof addr === 'object' && addr ? addr.port : 54322;
  MOCK_BASE_URL = `http://127.0.0.1:${MOCK_LLM_PORT}`;
  mockServer = server;
  return server;
}

async function runBunScript(scriptBody: string): Promise<string> {
  const scriptPath = TEST_DB_PATH + '-script.ts';
  writeFileSync(scriptPath, scriptBody);
  const child = spawn('bun', ['run', scriptPath], {
    cwd: resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_PATH: TEST_DB_PATH, PANEL_ENCRYPTION_KEY: ENCRYPTION_KEY },
    stdio: 'pipe',
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const code = await new Promise<number>((resolve) => child.on('exit', resolve));
  try { unlinkSync(scriptPath); } catch {}
  if (code !== 0) throw new Error(`bun script failed (${code}): ${err}`);
  return out;
}

async function startPanel(): Promise<ChildProcess> {
  const env = {
    ...process.env,
    DATABASE_PATH: TEST_DB_PATH,
    NODE_ENV: 'test',
    PORT: String(TEST_PORT),
    PANEL_URL: BASE_URL,
    SESSION_SECRET: 'e2e-session-secret-must-be-at-least-32-chars-long-ok',
    PANEL_ENCRYPTION_KEY: ENCRYPTION_KEY,
    OLLAMA_URL: 'http://localhost:1',
    RETEIA_LICENSE_TOKEN: '',
    RETEIA_LICENSE_PUBLIC_KEY: '',
  };

  const migrate = spawn('bun', ['run', 'scripts/migrate.ts'], {
    cwd: resolve(__dirname, '..'),
    env,
    stdio: 'pipe',
  });
  await new Promise<void>((resolve, reject) => {
    migrate.on('exit', code => code === 0 ? resolve() : reject(new Error(`Migrate failed: ${code}`)));
  });

  // Seed antes de arrancar el panel:
  //  - feature_overrides: flag global home_agentico ON (la caché de
  //    getFeatureOverride se carga una vez por proceso).
  //  - llm_configs: proveedor openai_compatible apuntando al mock (lee live,
  //    pero se siembra igual antes del start por higiene).
  //  - guardrail_config: ollamaEnabled=false. El guard de Ollama está ON por
  //    default (config.ollama.url siempre tiene valor) y es fail-closed: sin
  //    el guard Ollama del entorno, bloquearía todo prompt. Las heurísticas
  //    siguen activas (la postura de seguridad real se conserva).
  await runBunScript(`
    import { Database } from 'bun:sqlite';
    const db = new Database('${TEST_DB_PATH}');
    db.prepare("INSERT OR REPLACE INTO feature_overrides (tenant_id, feature, enabled) VALUES ('', 'home_agentico', 1)").run();
    db.prepare(\`
      INSERT INTO llm_configs (provider, name, endpoint, api_key, model, is_default, is_active)
      VALUES ('openai_compatible', 'mock-home', '${MOCK_BASE_URL}', 'mock-key-123', 'mock-home', 1, 1)
    \`).run();
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('guardrail_config', '{\\"ollamaEnabled\\":false}')").run();
    console.log('seeded');
  `);

  const child = spawn('bun', ['run', 'src/index.ts'], {
    cwd: resolve(__dirname, '..'),
    env,
    stdio: 'pipe',
  });

  const ready = await waitForServer(`${BASE_URL}/health`);
  if (!ready) {
    child.kill('SIGKILL');
    throw new Error('Panel did not start');
  }
  panelProcess = child;
  return child;
}

async function createAdminUser() {
  const env = {
    ...process.env,
    DATABASE_PATH: TEST_DB_PATH,
    PANEL_ENCRYPTION_KEY: ENCRYPTION_KEY,
  };
  const create = spawn('bun', ['run', 'scripts/create-admin.ts', 'e2e.admin', 'AdminPass123!', 'admin'], {
    cwd: resolve(__dirname, '..'),
    env,
    stdio: 'pipe',
  });
  await new Promise<void>((resolve, reject) => {
    create.on('exit', code => code === 0 ? resolve() : reject(new Error(`create-admin failed: ${code}`)));
  });

  const script = `
    import { Database } from 'bun:sqlite';
    const db = new Database('${TEST_DB_PATH}');
    db.prepare("UPDATE users SET totp_secret = ? WHERE username = ?").run('${TOTP_SECRET}', 'e2e.admin');
  `;
  await runBunScript(script);
}

async function apiLogin(): Promise<string> {
  const token = speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
  const res = await fetch(`${BASE_URL}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'e2e.admin', password: 'AdminPass123!', token }),
    redirect: 'manual',
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const cookies: string[] = [];
  for (const part of setCookie.split(',')) {
    const m = part.match(/(session|csrf_token)=[^;]+/);
    if (m) cookies.push(m[0]);
  }
  return cookies.join('; ');
}

async function login(page: Page) {
  await page.goto(`${BASE_URL}/admin/login`);
  await page.locator('[data-consent="reject"]').click({ timeout: 3000 }).catch(() => {});
  await page.fill('input[name="username"]', 'e2e.admin');
  await page.fill('input[name="password"]', 'AdminPass123!');
  const token = speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
  await page.fill('input[name="token"]', token);
  await page.click('button[type="submit"]');
  await page.waitForURL(`${BASE_URL}/admin`);
  const tourClose = page.locator('#tour-overlay .tour-close');
  if (await tourClose.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) {
    await tourClose.click();
  }
}

async function sendHomeMessage(page: Page, message: string) {
  await page.fill('#home-chat-input', message);
  await page.click('#home-chat-form button[type="submit"]');
}

test.beforeAll(async () => {
  await startMockLlm();
  await startPanel();
  await createAdminUser();
  adminCookies = await apiLogin();
});

test.afterAll(async () => {
  panelProcess?.kill('SIGTERM');
  mockServer?.close();
  await sleep(1000);
  try {
    if (existsSync(TEST_DB_PATH)) unlinkSync(TEST_DB_PATH);
    if (existsSync(TEST_DB_PATH + '-shm')) unlinkSync(TEST_DB_PATH + '-shm');
    if (existsSync(TEST_DB_PATH + '-wal')) unlinkSync(TEST_DB_PATH + '-wal');
  } catch {}
});

test.describe('Home agéntico (CW-138)', () => {
  test('flag ON: cards, chat y corrida completa contra el LLM mock', async ({ page }) => {
    await login(page);

    await page.goto(`${BASE_URL}/admin/home`);
    // Cards por dimensión: las 3 core (resumen/estado/próximas) siempre
    // responden; inbox y leads dependen de módulos del tenant.
    await expect(page.locator('[data-home-card]').first()).toBeVisible({ timeout: 15000 });
    const cardCount = await page.locator('[data-home-card]').count();
    expect(cardCount).toBeGreaterThanOrEqual(3);
    await expect(page.locator('#home-chat-form')).toBeVisible();

    await sendHomeMessage(page, '¿Cómo viene hoy?');
    // El log muestra el estado de la tool invocada por el nodo tools.
    await expect(page.locator('#home-chat-log')).toContainText('resumen_hoy', { timeout: 15000 });
    // La respuesta final llega vía RUN_RESULT del stream SSE.
    await expect(page.locator('#home-chat-log')).toContainText(
      'Resumen del día: todo en orden, tres publicaciones programadas.',
      { timeout: 15000 }
    );
  });

  test('write HITL: la propuesta frena en la bandeja y no crea el borrador', async ({ page }) => {
    await login(page);

    await page.goto(`${BASE_URL}/admin/home`);
    await expect(page.locator('#home-chat-form')).toBeVisible();

    await sendHomeMessage(page, 'Preparame un borrador sobre fibra óptica');
    await expect(page.locator('#home-chat-log')).toContainText(
      'Pausado: quedó una propuesta esperando tu aprobación',
      { timeout: 15000 }
    );

    // La corrida quedó pausada esperando humano y el draft NO existe: la
    // propuesta solo se materializa al aprobarla en la bandeja.
    const out = await runBunScript(`
      import { Database } from 'bun:sqlite';
      const db = new Database('${TEST_DB_PATH}');
      const run = db.prepare("SELECT status FROM agent_runs WHERE tenant_id = 'default' ORDER BY created_at DESC LIMIT 1").get();
      const draft = db.prepare("SELECT COUNT(*) AS n FROM drafts WHERE title = 'Borrador e2e'").get();
      console.log(JSON.stringify({ status: run?.status ?? null, drafts: draft?.n ?? 0 }));
    `);
    const state = JSON.parse(out.trim());
    expect(state.status).toBe('awaiting_human');
    expect(state.drafts).toBe(0);
  });

  test('rate limit: con tope de 1 corrida/hora el chat muestra el mensaje amable', async ({ page }) => {
    await login(page);

    // Los tests 1-2 ya consumieron corridas del tenant 'default': con límite
    // 1, la primera corrida nueva del tenant ya debe frenar con 429.
    await runBunScript(`
      import { Database } from 'bun:sqlite';
      const db = new Database('${TEST_DB_PATH}');
      db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('home_agentic_max_runs_per_hour', '1')").run();
    `);

    await page.goto(`${BASE_URL}/admin/home`);
    await expect(page.locator('#home-chat-form')).toBeVisible();
    await sendHomeMessage(page, '¿Cómo viene hoy?');
    await expect(page.locator('#home-chat-log')).toContainText(
      'Llegaste al límite de corridas por hora',
      { timeout: 15000 }
    );
  });

  test('fail-closed: flag OFF muestra el CTA del wizard y el chat responde 404', async ({ page }) => {
    await login(page);

    // csrfMiddleware exige el double-submit cookie en mutaciones (convención
    // del panel: cookie csrf_token legible + header x-csrf-token).
    const pageCookies = await page.context().cookies(BASE_URL);
    const csrf = pageCookies.find(c => c.name === 'csrf_token')?.value ?? '';

    // Apagar el módulo como haría un admin desde la UI de módulos.
    const toggle = await page.request.put(`${BASE_URL}/admin/api/modules/home_agentico`, {
      data: { enabled: false },
      headers: { 'x-csrf-token': csrf },
    });
    expect(toggle.status()).toBe(200);

    await page.goto(`${BASE_URL}/admin/home`);
    await expect(page.locator('a[href="/admin/wizard/home-agentico"]')).toBeVisible();
    await expect(page.locator('#home-chat-form')).toHaveCount(0);

    // Con el header CSRF el request llega a la ruta y el fail-closed responde 404.
    const chat = await page.request.post(`${BASE_URL}/admin/home/chat`, {
      data: { message: '¿Cómo viene hoy?' },
      headers: { 'x-csrf-token': csrf },
    });
    expect(chat.status()).toBe(404);
  });
});
