import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'child_process';
import { writeFileSync, existsSync, unlinkSync, mkdirSync, rmSync } from 'fs';
import { resolve, dirname, join } from 'path';
import { fileURLToPath } from 'url';
import speakeasy from 'speakeasy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TEST_PORT = process.env.TEST_PORT ? parseInt(process.env.TEST_PORT, 10) : 54324;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const TEST_DB_PATH = resolve(__dirname, `../database/e2e-deploy-workflow-${Date.now()}.db`);
const TEST_SITE_ROOT = resolve(__dirname, `../database/e2e-deploy-site-${Date.now()}`);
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

async function runBunSql(sql: string): Promise<void> {
  const script = `
    import { Database } from 'bun:sqlite';
    const db = new Database('${TEST_DB_PATH}');
    db.exec(\`${sql.replace(/`/g, '\\`')}\`);
    db.close();
  `;
  const scriptPath = TEST_DB_PATH + '-seed.ts';
  writeFileSync(scriptPath, script);
  const proc = spawn('bun', ['run', scriptPath], { cwd: resolve(__dirname, '..'), stdio: 'pipe' });
  await new Promise<void>((resolve, reject) => {
    proc.on('exit', code => {
      try { unlinkSync(scriptPath); } catch {}
      code === 0 ? resolve() : reject(new Error(`seed SQL failed: ${code}`));
    });
  });
}

async function startPanel(): Promise<ChildProcess> {
  mkdirSync(join(TEST_SITE_ROOT, 'src', 'content', 'blog'), { recursive: true });

  const env = {
    ...process.env,
    DATABASE_PATH: TEST_DB_PATH,
    NODE_ENV: 'test',
    PORT: String(TEST_PORT),
    PANEL_URL: BASE_URL,
    SITE_ROOT: TEST_SITE_ROOT,
    SESSION_SECRET: 'e2e-deploy-session-secret-must-be-at-least-32chars',
    PANEL_ENCRYPTION_KEY: ('e2e-encryption-key-mu' + 'st-be-32-chars-long-ok'),
    OLLAMA_URL: 'http://localhost:1',
    RETEIA_LICENSE_TOKEN: '',
    RETEIA_LICENSE_PUBLIC_KEY: '',
    MOCK_BUILD_DEPLOY: '1',
    MOCK_SOCIAL_PUBLISH: '1',
    DEPLOY_TARGETS: JSON.stringify([
      { name: 'comway.com.ar', source: 'dist-final-ar/', remotePath: 'public_html/', verifyUrl: `${BASE_URL}/health` },
      { name: 'comway.com.py', source: 'dist-final-py/', remotePath: 'public_html/py/', verifyUrl: `${BASE_URL}/health` },
    ]),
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
  const create = spawn('bun', ['run', 'scripts/create-admin.ts', 'e2e.deploy', 'DeployPass123!', 'admin'], {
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
    db.prepare("UPDATE users SET totp_secret = ? WHERE username = ?").run('${TOTP_SECRET}', 'e2e.deploy');
    db.close();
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

async function seedTestData() {
  await runBunSql(`
    INSERT INTO drafts (title, content, content_type, tone, keywords, target, hero_image, hero_alt, category, country, status)
    VALUES ('E2E Draft Deploy', 'Contenido de prueba para el workflow de deploy.', 'post', 'profesional', 'test,e2e', 'empresas', '', '', 'ia', 'both', 'approved');
  `);

  await runBunSql(`
    INSERT INTO linkedin_accounts (account_type, name, linkedin_id, access_token, status)
    VALUES ('personal', 'E2E LinkedIn', 'mock-linkedin-id', 'mock-token', 'active');
  `);

  await runBunSql(`
    INSERT INTO twitter_accounts (name, username, access_token, status)
    VALUES ('E2E Twitter', 'e2e_twitter', 'mock-token', 'active');
  `);

  await runBunSql(`
    INSERT INTO publications (draft_id, channel, account_id, external_id, published_at, status, url)
    SELECT id, 'blog', NULL, NULL, CURRENT_TIMESTAMP, 'success', '/blog/e2e-republish'
    FROM drafts WHERE title = 'E2E Draft Deploy';
  `);

  // Un único destino de deploy: el wizard lo pre-selecciona cuando hay
  // exactamente uno (websites.length === 1 → checked), que es lo que el paso 4
  // necesita para habilitar el botón Ejecutar Deploy.
  await runBunSql(`
    INSERT INTO websites (name, slug, url, is_active, is_default, deploy_method, sort_order)
    VALUES ('E2E Site', 'e2e-site', 'https://e2e.example.com', 1, 1, 'local', 1);
  `);
}

async function login(page: Page) {
  await page.goto(`${BASE_URL}/admin/login`);
  // Descartar el banner de cookies si aparece: es fixed bottom z-9999 y
  // intercepta los pointer events del botón Ingresar (igual que un usuario real).
  await page.locator('[data-consent="reject"]').click({ timeout: 3000 }).catch(() => {});
  await page.fill('input[name="username"]', 'e2e.deploy');
  await page.fill('input[name="password"]', 'DeployPass123!');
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

function cleanup() {
  panelProcess?.kill('SIGTERM');
  try { rmSync(TEST_SITE_ROOT, { recursive: true, force: true }); } catch {}
  try { if (existsSync(TEST_DB_PATH)) unlinkSync(TEST_DB_PATH); } catch {}
  try { if (existsSync(TEST_DB_PATH + '-shm')) unlinkSync(TEST_DB_PATH + '-shm'); } catch {}
  try { if (existsSync(TEST_DB_PATH + '-wal')) unlinkSync(TEST_DB_PATH + '-wal'); } catch {}
}

async function isStepVisible(page: Page, step: number): Promise<boolean> {
  return page.evaluate((n) => {
    const el = document.querySelector(`.wizard-step[data-step="${n}"]`);
    return el ? getComputedStyle(el).display !== 'none' : false;
  }, step);
}

test.beforeAll(async () => {
  await startPanel();
  await createAdminUser();
  await seedTestData();
});

test.afterAll(async () => {
  await sleep(1000);
  cleanup();
});

test.describe('Build & Deploy workflow', () => {
  test('wizard completo: draft → build → deploy → publicar en LinkedIn y X', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE_URL}/admin/deploy`);
    await page.waitForSelector('.wizard-step-indicator', { timeout: 10000 });

    expect(await isStepVisible(page, 1)).toBe(true);

    const draftCheckbox = await page.$('.item-selector[value^="draft:"]');
    expect(draftCheckbox).toBeTruthy();
    await draftCheckbox!.check();
    await page.click('#btn-step1-next');

    await page.waitForFunction(() => {
      const el = document.querySelector('.wizard-step[data-step="2"]');
      return el && getComputedStyle(el).display !== 'none';
    }, { timeout: 5000 });

    const linkedinCb = await page.$('input[name^="linkedin_account_"]');
    const twitterCb = await page.$('input[name^="twitter_account_"]');
    expect(linkedinCb).toBeTruthy();
    expect(twitterCb).toBeTruthy();
    await linkedinCb!.check();
    await twitterCb!.check();
    await page.click('#btn-step2-next');

    await page.waitForFunction(() => {
      const el = document.querySelector('.wizard-step[data-step="3"]');
      return el && getComputedStyle(el).display !== 'none';
    }, { timeout: 5000 });

    const deployBtn = await page.$('#btn-deploy');
    expect(await deployBtn!.isDisabled()).toBe(true);

    await page.click('#btn-build');
    await page.waitForFunction(() => {
      const el = document.querySelector('#build-status');
      return el && el.textContent?.includes('Build completado');
    }, { timeout: 30000 });

    expect(await deployBtn!.isDisabled()).toBe(false);
    await page.click('#btn-step3-next');

    await page.waitForFunction(() => {
      const el = document.querySelector('.wizard-step[data-step="4"]');
      return el && getComputedStyle(el).display !== 'none';
    }, { timeout: 5000 });

    // migrate siembra 2 websites desde DEPLOY_TARGETS + la del seed = 3 activas,
    // así que el pre-check de "un solo sitio" no aplica: tildamos E2E Site.
    await page.locator('label.checkbox-label:has-text("E2E Site") input[name="deploy_website_ids"]').check();

    await page.click('#btn-deploy');
    await page.waitForFunction(() => {
      const el = document.querySelector('#deploy-status');
      return el && el.textContent?.includes('Deploy completado');
    }, { timeout: 30000 });

    await page.click('#btn-step4-next');

    await page.waitForFunction(() => {
      const el = document.querySelector('.wizard-step[data-step="5"]');
      return el && getComputedStyle(el).display !== 'none';
    }, { timeout: 5000 });

    await page.click('#btn-publish');
    await page.waitForSelector('#publish-results table tbody tr', { timeout: 30000 });

    const rows = await page.$$('#publish-results table tbody tr');
    expect(rows.length).toBeGreaterThanOrEqual(2);

    for (const row of rows) {
      const badge = await row.$('.badge');
      const text = await badge!.textContent();
      expect(text).toContain('OK');
    }
  });

  test('permitir republicar una publicación ya publicada', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE_URL}/admin/deploy`);
    await page.waitForSelector('.wizard-step-indicator', { timeout: 10000 });

    const pubCheckbox = await page.$('.item-selector[value^="publication:"]');
    expect(pubCheckbox).toBeTruthy();
    await pubCheckbox!.check();
    await page.click('#btn-step1-next');

    await page.waitForFunction(() => {
      const el = document.querySelector('.wizard-step[data-step="2"]');
      return el && getComputedStyle(el).display !== 'none';
    }, { timeout: 5000 });

    const twitterCb = await page.$('input[name^="twitter_account_"]');
    await twitterCb!.check();
    await page.click('#btn-step2-next');

    await page.click('#btn-build');
    await page.waitForFunction(() => {
      const el = document.querySelector('#build-status');
      return el && el.textContent?.includes('Build completado');
    }, { timeout: 30000 });

    await page.click('#btn-step3-next');

    await page.waitForFunction(() => {
      const el = document.querySelector('.wizard-step[data-step="4"]');
      return el && getComputedStyle(el).display !== 'none';
    }, { timeout: 5000 });

    // Mismo motivo que en el test del wizard completo: hay 3 sitios activos
    // (2 sembrados por migrate desde DEPLOY_TARGETS + E2E Site), sin pre-check.
    await page.locator('label.checkbox-label:has-text("E2E Site") input[name="deploy_website_ids"]').check();

    await page.click('#btn-deploy');
    await page.waitForFunction(() => {
      const el = document.querySelector('#deploy-status');
      return el && el.textContent?.includes('Deploy completado');
    }, { timeout: 30000 });

    await page.click('#btn-step4-next');
    await page.click('#btn-publish');
    await page.waitForSelector('#publish-results table tbody tr', { timeout: 30000 });

    const script = `
      import { Database } from 'bun:sqlite';
      const db = new Database('${TEST_DB_PATH}');
      const row = db.prepare("SELECT COUNT(*) as c FROM publications WHERE channel = 'twitter'").get();
      console.log(JSON.stringify(row));
      db.close();
    `;
    const scriptPath = TEST_DB_PATH + '-check.ts';
    writeFileSync(scriptPath, script);
    const check = spawn('bun', ['run', scriptPath], { cwd: resolve(__dirname, '..'), stdio: 'pipe' });
    let stdout = '';
    check.stdout?.on('data', (d: Buffer) => { stdout += d.toString(); });
    await new Promise<void>((resolve, reject) => {
      check.on('exit', code => {
        try { unlinkSync(scriptPath); } catch {}
        code === 0 ? resolve() : reject(new Error(`check SQL failed: ${code}`));
      });
    });
    const parsed = JSON.parse(stdout.trim().split('\n').pop() || '{}');
    expect(Number(parsed.c)).toBeGreaterThanOrEqual(1);
  });
});
