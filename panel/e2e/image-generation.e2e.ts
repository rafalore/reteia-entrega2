import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'child_process';
import { writeFileSync, existsSync, unlinkSync, readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import { createServer, type Server } from 'http';
import speakeasy from 'speakeasy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TEST_PORT = process.env.TEST_PORT ? parseInt(process.env.TEST_PORT, 10) : 54325;
const MOCK_LOCAL_PORT = 17860;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const TEST_DB_PATH = resolve(__dirname, `../database/e2e-image-generation-${Date.now()}.db`);
const TOTP_SECRET = 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD';

let panelProcess: ChildProcess | null = null;
let mockServer: Server | null = null;

function sleep(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}

function generateBase64Image(): string {
  const tmpPath = resolve(__dirname, `../database/e2e-image-generation-mock-${Date.now()}.png`);
  execSync(`convert -size 1024x1024 xc:darkblue -pointsize 30 -fill white -gravity center -annotate +0+0 'E2E Mock' '${tmpPath}'`, { stdio: 'ignore' });
  const buffer = readFileSync(tmpPath);
  try { unlinkSync(tmpPath); } catch {}
  return buffer.toString('base64');
}

function startMockLocalServer(): Promise<Server> {
  const mockImageBase64 = generateBase64Image();
  const server = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/sdapi/v1/txt2img') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ images: [mockImageBase64] }));
      });
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise((resolve, reject) => {
    server.listen(MOCK_LOCAL_PORT, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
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
    SESSION_SECRET: 'e2e-image-session-secret-must-be-at-least-32chars',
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
  const create = spawn('bun', ['run', 'scripts/create-admin.ts', 'e2e.image', 'ImagePass123!', 'admin'], {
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
    db.prepare("UPDATE users SET totp_secret = ? WHERE username = ?").run('${TOTP_SECRET}', 'e2e.image');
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
  await page.fill('input[name="username"]', 'e2e.image');
  await page.fill('input[name="password"]', 'ImagePass123!');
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
  // Asegurar que la cookie CSRF esté presente antes de navegar.
  await page.waitForFunction(() => document.cookie.includes('csrf_token='));
}

test.beforeAll(async () => {
  mockServer = await startMockLocalServer();
  await startPanel();
  await createAdminUser();
});

test.afterAll(async () => {
  panelProcess?.kill('SIGTERM');
  await sleep(1500);
  mockServer?.close();
  try {
    if (existsSync(TEST_DB_PATH)) unlinkSync(TEST_DB_PATH);
    if (existsSync(TEST_DB_PATH + '-shm')) unlinkSync(TEST_DB_PATH + '-shm');
    if (existsSync(TEST_DB_PATH + '-wal')) unlinkSync(TEST_DB_PATH + '-wal');
  } catch {}
});

test.describe('Image generation workflow', () => {
  test('edita prompt maestro, genera imagen, usa en borrador y preselecciona video', async ({ page }) => {
    test.setTimeout(180000);
    page.on('pageerror', err => console.log('[PAGEERROR]', err.message));
    await login(page);

    // Test 1: editar prompt maestro de edición.
    await page.goto(`${BASE_URL}/admin/prompts/image-master?name=image_edit_master`);
    await page.waitForSelector('textarea[name="content"]');
    await page.fill('textarea[name="content"]', 'Prompt de edición E2E para {{company_name}}. Instrucción: {{edit_instruction}}. No texto, no logos de terceros.');
    await page.locator('form[action="/admin/prompts/image-master"] button[type="submit"]').click();
    await page.waitForURL(/\/admin\/prompts\/image-master/);

    // Crear configuración local mock.
    await page.goto(`${BASE_URL}/admin/image-configs`);
    await page.waitForSelector('select#image-provider');
    await page.selectOption('select#image-provider', 'local');
    await page.fill('input#image-name', 'E2E Local Mock');
    await page.fill('input#image-endpoint', `http://127.0.0.1:${MOCK_LOCAL_PORT}`);
    await page.fill('input#image-model', 'mock-model');
    await page.fill('input#image-size', '1024x1024');
    await page.locator('form[action="/admin/image-configs/save"] button[type="submit"]').click();
    await page.waitForURL(`${BASE_URL}/admin/image-configs`);

    // Generar imagen.
    await page.goto(`${BASE_URL}/admin/generate-image`);
    await page.waitForSelector('textarea#prompt');

    const configValue = await page.locator('select#image_config_id option:has-text("E2E Local Mock")').first().evaluate((el) => (el as HTMLOptionElement).value);
    await page.selectOption('select#image_config_id', configValue);

    await page.fill('textarea#prompt', 'Fibra óptica y data center abstracto para empresa de tecnología');
    await page.selectOption('select#network', 'linkedin');
    await page.check('input[name="image_variant_linkedin"]');
    await page.locator('button#generate-image-btn').click();

    await page.waitForSelector('h2:has-text("Imagen generada")', { timeout: 30000 });
    const generatedImage = await page.locator('h2:has-text("Imagen generada") + div img').getAttribute('src');
    expect(generatedImage).toMatch(/^\/generated\//);

    // Ver galería.
    await page.goto(`${BASE_URL}/admin/image-gallery`);
    await page.waitForSelector('.grid img');
    const galleryCard = page.locator(`.grid img[src="${generatedImage}"]`).first();
    await expect(galleryCard).toBeVisible();

    // Usar en borrador.
    const useForm = page.locator(`.grid:has(img[src="${generatedImage}"]) form[action="/admin/image-gallery/use-for-draft"]`).first();
    await useForm.locator('button[type="submit"]').click();
    await page.waitForURL(/\/admin\/review\/\d+/);
    await expect(page.locator('section.hero h1')).toContainText('Editar');

    // Ver video preseleccionado.
    const videoUrl = `${BASE_URL}/admin/video?initial_image_existing=${encodeURIComponent(generatedImage!)}`;
    await page.goto(videoUrl);
    await page.waitForSelector('select#initial_image_existing');
    const selectedValue = await page.locator('select#initial_image_existing').inputValue();
    expect(selectedValue).toBe(generatedImage);
    const existingRadio = await page.locator('input[name="initial_image_source"][value="existing"]').isChecked();
    expect(existingRadio).toBe(true);
  });
});
