import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'child_process';
import { writeFileSync, existsSync, unlinkSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import speakeasy from 'speakeasy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TEST_PORT = process.env.TEST_PORT ? parseInt(process.env.TEST_PORT, 10) : 54323;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const TEST_DB_PATH = resolve(__dirname, `../database/e2e-video-workflow-${Date.now()}.db`);
const TOTP_SECRET = 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD';

let panelProcess: ChildProcess | null = null;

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

async function startPanel(): Promise<ChildProcess> {
  const env = {
    ...process.env,
    DATABASE_PATH: TEST_DB_PATH,
    NODE_ENV: 'test',
    PORT: String(TEST_PORT),
    PANEL_URL: BASE_URL,
    SESSION_SECRET: 'e2e-video-session-secret-must-be-at-least-32chars',
    PANEL_ENCRYPTION_KEY: ('e2e-encryption-key-mu' + 'st-be-32-chars-long-ok'),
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
    PANEL_ENCRYPTION_KEY: ('e2e-encryption-key-mu' + 'st-be-32-chars-long-ok'),
  };
  const create = spawn('bun', ['run', 'scripts/create-admin.ts', 'e2e.video', 'VideoPass123!', 'admin'], {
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
    db.prepare("UPDATE users SET totp_secret = ? WHERE username = ?").run('${TOTP_SECRET}', 'e2e.video');
  `;
  const scriptPath = TEST_DB_PATH + '-set-totp.ts';
  writeFileSync(scriptPath, script);
  const setTotp = spawn('bun', ['run', scriptPath], { cwd: resolve(__dirname, '..'), env, stdio: 'pipe' });
  await new Promise<void>((resolve, reject) => {
    setTotp.on('exit', code => {
      try { unlinkSync(scriptPath); } catch {}
      code === 0 ? resolve() : reject(new Error(`set-totp failed: ${code}`));
    });
  });
}

async function login(page: Page) {
  await page.goto(`${BASE_URL}/admin/login`);
  // Descartar el banner de cookies si aparece: es fixed bottom z-9999 y
  // intercepta los pointer events del botón Ingresar (igual que un usuario real).
  await page.locator('[data-consent="reject"]').click({ timeout: 3000 }).catch(() => {});
  await page.fill('input[name="username"]', 'e2e.video');
  await page.fill('input[name="password"]', 'VideoPass123!');
  const token = speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
  await page.fill('input[name="token"]', token);
  await page.click('button[type="submit"]');
  await page.waitForURL(`${BASE_URL}/admin`);
  // Descartar el recorrido guiado si aparece: su backdrop intercepta los
  // pointer events. El auto-start es async (fetch al API), así que esperamos
  // a que el overlay sea visible. `.tour-close` (×) existe en todos los pasos
  // (a diferencia de `.tour-skip`, que falta en el último) y marca completed
  // en el servidor, por lo que no reaparece en navegaciones posteriores.
  const tourClose = page.locator('#tour-overlay .tour-close');
  if (await tourClose.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) {
    await tourClose.click();
  }
}

function createTestImagePath(): string {
  const path = resolve(__dirname, `../database/e2e-video-workflow-initial-${Date.now()}.png`);
  execSync(`convert -size 1024x576 xc:blue -pointsize 30 -fill white -gravity center -annotate +0+0 'E2E Test' '${path}'`, { stdio: 'ignore' });
  return path;
}

async function waitForProjectCompleted(page: Page, projectId: number, timeoutMs = 60000): Promise<{ status: string; output?: string | null; error?: string }> {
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

test.beforeAll(async () => {
  await startPanel();
  await createAdminUser();
});

test.afterAll(async () => {
  panelProcess?.kill('SIGTERM');
  await sleep(1500);
  try {
    if (existsSync(TEST_DB_PATH)) unlinkSync(TEST_DB_PATH);
    if (existsSync(TEST_DB_PATH + '-shm')) unlinkSync(TEST_DB_PATH + '-shm');
    if (existsSync(TEST_DB_PATH + '-wal')) unlinkSync(TEST_DB_PATH + '-wal');
  } catch {}
});

test.describe('Video generation workflow', () => {
  test('crea un proyecto de video en modo mock y llega a completed', async ({ page }) => {
    await login(page);

    await page.goto(`${BASE_URL}/admin/video`);
    await page.fill('input[name="project_name"]', 'E2E Video Mock');
    await page.selectOption('select[name="config_id"]', { index: 0 });
    await page.fill('input[name="duration"]', '2');
    await page.fill('textarea[name="prompt"]', 'Test motion prompt');

    const pngPath = createTestImagePath();
    await page.setInputFiles('input[name="initial_image"]', pngPath);

    await page.evaluate(() => { (window as any).addOverlay(); });
    await page.waitForSelector('input[name="overlay_text_0"]', { timeout: 5000 });
    await page.fill('input[name="overlay_text_0"]', 'E2E Overlay');

    const branding = await page.$('input[name="branding_enabled"]');
    if (branding) await branding.check();

    // Enviar con campo mock vía JS para no alterar la UI
    await page.evaluate(() => {
      const form = document.getElementById('video-form')!;
      const mockInput = document.createElement('input');
      mockInput.type = 'hidden';
      mockInput.name = 'mock';
      mockInput.value = '1';
      form.appendChild(mockInput);
    });

    await Promise.all([
      page.waitForResponse((resp) => resp.url() === `${BASE_URL}/admin/video` && resp.request().method() === 'POST'),
      page.click('#video-submit'),
    ]);
    await page.waitForLoadState('networkidle', { timeout: 30000 });
    expect(page.url()).toContain('/admin/video');

    await page.goto(`${BASE_URL}/admin/video-projects`);
    await page.waitForSelector('table tbody tr', { timeout: 10000 });
    const firstRow = await page.$('table tbody tr');
    expect(firstRow).toBeTruthy();
    const href = await firstRow!.$eval('a[href^="/admin/video-projects/"]', (el: any) => el.getAttribute('href'));
    const projectId = parseInt(href!.split('/').pop()!, 10);

    const result = await waitForProjectCompleted(page, projectId, 60000);
    expect(result.status).toBe('completed');
    expect(result.output).toBeTruthy();

    try { if (existsSync(pngPath)) unlinkSync(pngPath); } catch {}
  });

  test('workflow sin API keys registra un proyecto en estado error', async ({ page }) => {
    await login(page);

    await page.goto(`${BASE_URL}/admin/video`);
    await page.fill('input[name="project_name"]', 'E2E Video Error');
    await page.selectOption('select[name="config_id"]', { index: 0 });
    await page.fill('input[name="duration"]', '2');
    await page.fill('textarea[name="prompt"]', 'Test error prompt');

    const pngPath = createTestImagePath();
    await page.setInputFiles('input[name="initial_image"]', pngPath);

    await page.click('#video-submit');
    await page.waitForLoadState('networkidle', { timeout: 30000 });
    expect(page.url()).toContain('/admin/video');

    await page.goto(`${BASE_URL}/admin/video-projects`);
    await page.waitForSelector('table tbody tr', { timeout: 10000 });

    let result: { status: string; error?: string } | undefined;
    const maxTries = 10;
    for (let i = 0; i < maxTries; i++) {
      await page.reload();
      await page.waitForSelector('table tbody tr', { timeout: 10000 });
      const rows = await page.$$('table tbody tr');
      for (const row of rows) {
        const text = await row.textContent();
        if (text?.includes('E2E Video Error')) {
          const href = await row.$eval('a[href^="/admin/video-projects/"]', (el: any) => el.getAttribute('href'));
          const projectId = parseInt(href!.split('/').pop()!, 10);
          result = await waitForProjectCompleted(page, projectId, 30000);
          break;
        }
      }
      if (result) break;
      await sleep(1000);
    }

    expect(result).toBeTruthy();
    expect(result!.status).toBe('error');

    try { if (existsSync(pngPath)) unlinkSync(pngPath); } catch {}
  });
});
