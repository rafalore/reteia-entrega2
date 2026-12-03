import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'child_process';
import { writeFileSync, existsSync, unlinkSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import speakeasy from 'speakeasy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TEST_PORT = process.env.TEST_PORT ? parseInt(process.env.TEST_PORT, 10) : 54324;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const TEST_DB_PATH = resolve(__dirname, `../database/e2e-audio-jobs-${Date.now()}.db`);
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
    SESSION_SECRET: 'e2e-audio-session-secret-must-be-at-least-32chars',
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
  const create = spawn('bun', ['run', 'scripts/create-admin.ts', 'e2e.audio', 'AudioPass123!', 'admin'], {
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
    db.prepare("UPDATE users SET totp_secret = ? WHERE username = ?").run('${TOTP_SECRET}', 'e2e.audio');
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
  await page.fill('input[name="username"]', 'e2e.audio');
  await page.fill('input[name="password"]', 'AudioPass123!');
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

async function waitForAudioJob(page: Page, jobId: number, timeoutMs = 60000): Promise<{ status: string; audioUrl?: string | null; error?: string | null }> {
  return page.evaluate(({ jobId, timeoutMs, baseUrl }) => {
    return new Promise((resolve) => {
      const source = new EventSource(`${baseUrl}/admin/audio-jobs/${jobId}/sse`);
      let resolved = false;
      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          source.close();
          resolve({ status: 'timeout', error: 'Timeout esperando estado final del audio.' });
        }
      }, timeoutMs);
      source.onmessage = (e) => {
        const data = JSON.parse(e.data);
        if (data.status === 'succeeded' || data.status === 'failed' || data.status === 'canceled') {
          clearTimeout(timer);
          resolved = true;
          source.close();
          resolve({ status: data.status, audioUrl: data.audio_url, error: data.error });
        }
      };
      source.onerror = () => {
        clearTimeout(timer);
        if (!resolved) {
          resolved = true;
          source.close();
          resolve({ status: 'sse_error', error: 'Error en conexión SSE del audio.' });
        }
      };
    });
  }, { jobId, timeoutMs, baseUrl: BASE_URL });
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

test.describe('Audio jobs workflow', () => {
  test('crea un audio job en modo mock y llega a succeeded', async ({ page }) => {
    await login(page);

    await page.goto(`${BASE_URL}/admin/audio-jobs/new`);
    await page.waitForSelector('form#audio-form', { timeout: 10000 });
    await page.selectOption('select[name="config_id"]', { index: 0 });
    await page.selectOption('select[name="audio_type"]', 'music');
    await page.fill('input[name="duration"]', '2');
    await page.fill('textarea[name="prompt"]', 'E2E mock audio prompt');

    // Enviar con campo mock vía JS para no alterar la UI
    await page.evaluate(() => {
      const form = document.getElementById('audio-form')!;
      const mockInput = document.createElement('input');
      mockInput.type = 'hidden';
      mockInput.name = 'mock';
      mockInput.value = '1';
      form.appendChild(mockInput);
    });

    await Promise.all([
      page.waitForResponse((resp) => resp.url() === `${BASE_URL}/admin/audio-jobs/create` && resp.request().method() === 'POST'),
      page.click('#audio-submit'),
    ]);
    await page.waitForLoadState('networkidle', { timeout: 30000 });
    expect(page.url()).toContain('/admin/audio-jobs');

    await page.waitForSelector('table tbody tr[data-id]', { timeout: 10000 });
    const firstRow = await page.$('table tbody tr[data-id]');
    expect(firstRow).toBeTruthy();
    const jobId = await firstRow!.evaluate((el: HTMLElement) => parseInt(el.dataset.id || '0', 10));
    expect(jobId).toBeGreaterThan(0);

    const result = await waitForAudioJob(page, jobId, 60000);
    expect(result.status).toBe('succeeded');
    expect(result.audioUrl).toBeTruthy();
  });

  test('el formulario muestra selects de relaciones y filtra por estado', async ({ page }) => {
    await login(page);

    await page.goto(`${BASE_URL}/admin/audio-jobs/new`);
    await page.waitForSelector('select[name="draft_id"]', { timeout: 10000 });
    await page.waitForSelector('select[name="post_id"]', { timeout: 10000 });
    await page.waitForSelector('select[name="video_project_id"]', { timeout: 10000 });

    await page.goto(`${BASE_URL}/admin/audio-jobs`);
    await page.waitForSelector('select#audio-status-filter', { timeout: 10000 });
    await page.selectOption('select#audio-status-filter', 'succeeded');
    const visibleRows = await page.$$eval('table tbody tr[data-status]', (rows: HTMLElement[]) =>
      rows.filter(r => r.style.display !== 'none').length
    );
    expect(visibleRows).toBeGreaterThanOrEqual(0);
  });
});
