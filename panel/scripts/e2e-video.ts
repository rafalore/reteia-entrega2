#!/usr/bin/env bun
/**
 * E2E tests para el workflow completo de generación de video.
 * Usa Playwright para interactuar con /admin/video, crear un proyecto
 * y verificar que llega a estado completed (modo mock) o error (sin API keys).
 *
 * Uso:
 *   bun run scripts/e2e-video.ts
 */
import { chromium, type Browser, type Page } from 'playwright';
import { writeFileSync, existsSync, unlinkSync } from 'fs';
import { resolve } from 'path';
import speakeasy from 'speakeasy';

const TEST_PORT = process.env.TEST_PORT ? parseInt(process.env.TEST_PORT, 10) : 54322;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const TEST_USERNAME = 'e2e.video.tester';
const TEST_PASSWORD = 'E2eVideoPassword123!';
const TEST_DB_PATH = resolve(import.meta.dir, `../database/e2e-video-${Date.now()}.db`);
const TOTP_SECRET = 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD';

let csrfToken = '';

function log(...args: any[]) {
  console.log(...args);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForServer(timeoutMs = 15000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      if (res.ok || res.status === 503) return true;
    } catch {}
    await sleep(500);
  }
  return false;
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
      try { process.kill(pid, 'SIGTERM'); } catch {}
    }
    await sleep(1000);
    for (const pid of pids) {
      try { process.kill(pid, 'SIGKILL'); } catch {}
    }
  } catch {}
}

async function runMigrations() {
  log('Ejecutando migraciones en DB de test...');
  const child = Bun.spawn(['bun', 'run', 'scripts/migrate.ts'], {
    cwd: resolve(import.meta.dir, '..'),
    env: {
      ...process.env,
      DATABASE_PATH: TEST_DB_PATH,
      NODE_ENV: 'test',
      PORT: String(TEST_PORT),
      PANEL_URL: BASE_URL,
      OLLAMA_URL: 'http://localhost:1',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const stdoutPromise = new Response(child.stdout).text();
  const stderrPromise = new Response(child.stderr).text();
  const code = await child.exited;
  const output = await stdoutPromise;
  const errOutput = await stderrPromise;
  if (code !== 0) {
    process.stdout.write(output);
    process.stderr.write(errOutput);
    throw new Error(`Migración falló: ${code}`);
  }
}

async function startServer(): Promise<{ stop: () => Promise<void> }> {
  await runMigrations();
  await killExistingServerOnPort(TEST_PORT);
  log(`Levantando servidor E2E en ${BASE_URL}...`);
  const child = Bun.spawn(['bun', 'run', 'src/index.ts'], {
    cwd: resolve(import.meta.dir, '..'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(TEST_PORT),
      PANEL_URL: BASE_URL,
      DATABASE_PATH: TEST_DB_PATH,
      SESSION_SECRET: 'e2e-video-session-secret-must-be-at-least-32chars',
      OLLAMA_URL: 'http://localhost:1',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });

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

function createTestImagePath(): string {
  const path = resolve(import.meta.dir, `../database/e2e-video-test-${Date.now()}.png`);
  const { execSync } = require('child_process');
  execSync(`convert -size 1024x576 xc:blue -pointsize 30 -fill white -gravity center -annotate +0+0 'E2E Test' '${path}'`, { stdio: 'ignore' });
  return path;
}

async function login(page: Page, context: any): Promise<void> {
  await page.goto(`${BASE_URL}/admin/login`);
  await page.fill('input[name="username"]', TEST_USERNAME);
  await page.fill('input[name="password"]', TEST_PASSWORD);
  await page.fill('input[name="token"]', speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' }));
  await page.click('button[type="submit"]');
  await page.waitForURL(`${BASE_URL}/admin`, { timeout: 10000 });
  const cookies = await context.cookies();
  log('Cookies tras login:', cookies.map((c: any) => `${c.name}=${c.value.slice(0, 8)}...`).join(', '));
  const csrfCookie = cookies.find((c: any) => c.name === 'csrf_token');
  csrfToken = csrfCookie?.value || '';
  log('CSRF token:', csrfToken ? `${csrfToken.slice(0, 8)}...` : 'NO ENCONTRADO');
}

async function waitForProjectCompleted(page: Page, projectId: number, timeoutMs = 30000): Promise<{ status: string; output?: string | null; error?: string }> {
  return page.evaluate(({ projectId, timeoutMs, baseUrl }) => {
    return new Promise((resolve) => {
      const source = new EventSource(`${baseUrl}/admin/video-projects/${projectId}/sse`);
      let resolved = false;
      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          source.close();
          resolve({ status: 'timeout', error: 'Timeout esperando estado final del proyecto.' });
        }
      }, timeoutMs);
      source.onmessage = (e) => {
        const data = JSON.parse(e.data);
        if (data.project_status === 'completed' || data.project_status === 'error') {
          clearTimeout(timer);
          resolved = true;
          source.close();
          resolve({ status: data.project_status, output: data.project_output, error: data.error });
        }
      };
      source.onerror = () => {
        clearTimeout(timer);
        if (!resolved) {
          resolved = true;
          source.close();
          resolve({ status: 'sse_error', error: 'Error en conexión SSE del proyecto.' });
        }
      };
    });
  }, { projectId, timeoutMs, baseUrl: BASE_URL });
}

async function main() {
  process.env.DATABASE_PATH = TEST_DB_PATH;
  const [{ db }, { createUser, deleteUser }] = await Promise.all([
    import('../src/db'),
    import('../src/auth'),
  ]);

  const server = await startServer();
  let adminUser: any = null;
  let browser: Browser | undefined;
  let failed = false;

  try {
    try {
      adminUser = await createUser(TEST_USERNAME, TEST_PASSWORD, 'admin');
      db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, adminUser.id);
    } catch {
      const existing = db.prepare('SELECT * FROM users WHERE username = ?').get(TEST_USERNAME) as any;
      if (existing) {
        adminUser = existing;
        db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, adminUser.id);
      }
    }

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();

    await login(page, context);

    // Test 1: workflow completo con mock -> proyecto completed
    log('\n=== Test 1: Workflow completo con mock ===');
    await page.goto(`${BASE_URL}/admin/video`);
    await page.fill('input[name="project_name"]', 'E2E Video Mock');
    await page.selectOption('select[name="config_id"]', { index: 0 });
    await page.fill('input[name="duration"]', '2');
    await page.fill('textarea[name="prompt"]', 'Test motion prompt');

    // Subir imagen inicial
    const pngPath = createTestImagePath();
    await page.setInputFiles('input[name="initial_image"]', pngPath);

    // Agregar un overlay
    await page.evaluate(() => { (window as any).addOverlay(); });
    await page.waitForSelector('input[name="overlay_text_0"]', { timeout: 5000 });
    await page.fill('input[name="overlay_text_0"]', 'E2E Overlay');

    // Activar branding
    const branding = await page.$('input[name="branding_enabled"]');
    if (branding) await branding.check();

    // Enviar con campo mock y CSRF (se agregan vía JS para no alterar la UI)
    await page.evaluate(({ csrf, mock }) => {
      const form = document.getElementById('video-form')!;
      const csrfInput = document.createElement('input');
      csrfInput.type = 'hidden';
      csrfInput.name = '_csrf';
      csrfInput.value = csrf;
      form.appendChild(csrfInput);
      if (mock) {
        const mockInput = document.createElement('input');
        mockInput.type = 'hidden';
        mockInput.name = 'mock';
        mockInput.value = '1';
        form.appendChild(mockInput);
      }
    }, { csrf: csrfToken, mock: true });
    const [response] = await Promise.all([
      page.waitForResponse((resp) => resp.url() === `${BASE_URL}/admin/video` && resp.request().method() === 'POST'),
      page.click('#video-submit'),
    ]);
    log('POST /admin/video status:', response.status(), 'location:', response.headers()['location'] || '-');
    await page.waitForLoadState('networkidle', { timeout: 30000 });
    const alertText = await page.locator('.alert').textContent().catch(() => '');
    if (alertText) log('Alerta en página:', alertText);
    const currentUrl = page.url();
    if (!currentUrl.startsWith(`${BASE_URL}/admin/video`)) {
      const html = await page.content();
      log('URL actual:', currentUrl);
      log('HTML snippet:', html.slice(0, 1000));
      throw new Error('No se redirigió a /admin/video después de enviar el formulario.');
    }

    // Obtener el proyecto recién creado
    await sleep(3000);
    await page.goto(`${BASE_URL}/admin/video-projects`);
    await page.waitForSelector('table tbody tr', { timeout: 10000 });
    const firstRow = await page.$('table tbody tr');
    if (!firstRow) throw new Error('No se encontró ningún proyecto de video.');
    const href = await firstRow.$eval('a[href^="/admin/video-projects/"]', (el: any) => el.getAttribute('href'));
    const projectId = parseInt(href!.split('/').pop()!, 10);
    log(`Proyecto creado: #${projectId}`);

    const result = await waitForProjectCompleted(page, projectId, 30000);
    log(`Estado final del proyecto #${projectId}: ${result.status}`);
    if (result.status !== 'completed') {
      failed = true;
      log(`❌ Test 1 falló: ${result.error || result.status}`);
    } else {
      log('✅ Test 1 pasó: proyecto completado con video final.');
    }

    // Test 2: workflow sin mock debe fallar (sin API keys) -> proyecto/error registrado
    log('\n=== Test 2: Workflow sin API keys -> error ===');
    await page.goto(`${BASE_URL}/admin/video`);
    await page.fill('input[name="project_name"]', 'E2E Video Error');
    await page.selectOption('select[name="config_id"]', { index: 0 });
    await page.fill('input[name="duration"]', '2');
    await page.fill('textarea[name="prompt"]', 'Test error prompt');

    const pngPath2 = createTestImagePath();
    await page.setInputFiles('input[name="initial_image"]', pngPath2);

    await page.evaluate(({ csrf }) => {
      const form = document.getElementById('video-form')!;
      const csrfInput = document.createElement('input');
      csrfInput.type = 'hidden';
      csrfInput.name = '_csrf';
      csrfInput.value = csrf;
      form.appendChild(csrfInput);
    }, { csrf: csrfToken });

    await page.click('#video-submit');
    await page.waitForLoadState('networkidle', { timeout: 30000 });
    const currentUrl2 = page.url();
    if (!currentUrl2.startsWith(`${BASE_URL}/admin/video`)) {
      const html = await page.content();
      log('URL actual:', currentUrl2);
      log('HTML snippet:', html.slice(0, 1000));
      throw new Error('No se redirigió a /admin/video después de enviar el formulario.');
    }

    await sleep(3000);
    await page.goto(`${BASE_URL}/admin/video-projects`);
    await page.waitForSelector('table tbody tr', { timeout: 10000 });
    const rows = await page.$$('table tbody tr');
    const errorRow = rows.find(async (row) => {
      const text = await row.textContent();
      return text?.includes('E2E Video Error');
    });
    if (!errorRow) {
      failed = true;
      log('❌ Test 2 falló: no se encontró el proyecto de error.');
    } else {
      const text = await errorRow.textContent();
      const hasError = text?.includes('Error') || text?.includes('error');
      if (hasError) {
        log('✅ Test 2 pasó: proyecto en estado error (sin API keys).');
      } else {
        // Podría estar todavía renderizando; damos más tiempo
        const errorHref = await errorRow.$eval('a[href^="/admin/video-projects/"]', (el: any) => el.getAttribute('href'));
        const errorProjectId = parseInt(errorHref!.split('/').pop()!, 10);
        const errorResult = await waitForProjectCompleted(page, errorProjectId, 30000);
        if (errorResult.status === 'error') {
          log('✅ Test 2 pasó: proyecto llegó a estado error.');
        } else {
          failed = true;
          log(`❌ Test 2 falló: estado ${errorResult.status}`);
        }
      }
    }

    try { if (existsSync(pngPath)) unlinkSync(pngPath); } catch {}
    try { if (existsSync(pngPath2)) unlinkSync(pngPath2); } catch {}
  } catch (err: any) {
    failed = true;
    log('❌ E2E video fatal:', err.message);
  } finally {
    if (browser) await browser.close();
    if (adminUser) {
      try { deleteUser(adminUser.id); } catch {}
    }
    await server.stop();
    try {
      if (existsSync(TEST_DB_PATH)) unlinkSync(TEST_DB_PATH);
      if (existsSync(TEST_DB_PATH + '-shm')) unlinkSync(TEST_DB_PATH + '-shm');
      if (existsSync(TEST_DB_PATH + '-wal')) unlinkSync(TEST_DB_PATH + '-wal');
    } catch {}
  }

  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
