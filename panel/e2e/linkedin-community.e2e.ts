import { test, expect, type Page } from '@playwright/test';
import { spawn, ChildProcess } from 'child_process';
import { createServer, type Server } from 'http';
import { writeFileSync, existsSync, unlinkSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import speakeasy from 'speakeasy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TEST_PORT = 54321;
let MOCK_LINKEDIN_PORT = 0;
let BASE_URL = `http://localhost:${TEST_PORT}`;
let MOCK_BASE_URL = '';
const TEST_DB_PATH = resolve(__dirname, `../database/e2e-linkedin-community-${Date.now()}.db`);
const TOTP_SECRET = 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD';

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

async function startMockLinkedIn(): Promise<Server> {
  const server = createServer((req, res) => {
    const url = new URL(req.url || '/', MOCK_BASE_URL);

    if (url.pathname === '/oauth/v2/authorization') {
      const state = url.searchParams.get('state') || 'mock-state';
      const redirectUri = url.searchParams.get('redirect_uri') || `${BASE_URL}/admin/linkedin/community-callback`;
      res.writeHead(302, { Location: `${redirectUri}?code=mock-code&state=${encodeURIComponent(state)}` });
      res.end();
      return;
    }

    res.setHeader('Content-Type', 'application/json');

    if (url.pathname === '/oauth/v2/accessToken') {
      res.writeHead(200);
      res.end(JSON.stringify({ access_token: 'mock-community-access-token', refresh_token: 'mock-community-refresh-token', expires_in: 3600 }));
      return;
    }

    if (url.pathname === '/v2/userinfo') {
      res.writeHead(200);
      res.end(JSON.stringify({ sub: 'mock-user-id', name: 'Mock Community User', profile: 'https://www.linkedin.com/in/mock' }));
      return;
    }

    if (url.pathname === '/rest/posts' && req.method === 'POST') {
      res.setHeader('x-restli-id', 'urn:li:share:mock-post-123');
      res.writeHead(201);
      res.end(JSON.stringify({}));
      return;
    }

    if (url.pathname.startsWith('/rest/posts/') && req.method === 'GET') {
      res.writeHead(200);
      res.end(JSON.stringify({
        likesSummary: { totalLikes: 42 },
        commentsSummary: { totalComments: 7 },
        sharesSummary: { totalShares: 3 },
        impressionsSummary: { totalImpressions: 1500 },
        clicksSummary: { totalClicks: 89 },
      }));
      return;
    }

    res.writeHead(404);
    res.end(JSON.stringify({ error: 'not found' }));
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  MOCK_LINKEDIN_PORT = typeof addr === 'object' && addr ? addr.port : 54322;
  MOCK_BASE_URL = `http://127.0.0.1:${MOCK_LINKEDIN_PORT}`;
  mockServer = server;
  return server;
}

async function startPanel(): Promise<ChildProcess> {
  const env = {
    ...process.env,
    DATABASE_PATH: TEST_DB_PATH,
    NODE_ENV: 'test',
    PORT: String(TEST_PORT),
    PANEL_URL: BASE_URL,
    SESSION_SECRET: 'e2e-session-secret-must-be-at-least-32-chars-long-ok',
    PANEL_ENCRYPTION_KEY: ('e2e-encryption-key-mu' + 'st-be-32-chars-long-ok'),
    OLLAMA_URL: 'http://localhost:1',
    RETEIA_LICENSE_TOKEN: '',
    RETEIA_LICENSE_PUBLIC_KEY: '',
    LINKEDIN_OAUTH_BASE_URL: MOCK_BASE_URL,
    LINKEDIN_API_BASE_URL: MOCK_BASE_URL,
    LINKEDIN_COMMUNITY_CLIENT_ID: 'mock-community-client-id',
    LINKEDIN_COMMUNITY_CLIENT_SECRET: 'mock-community-client-secret',
    LINKEDIN_COMMUNITY_REDIRECT_URI: `${BASE_URL}/admin/linkedin/community-callback`,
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

async function adminRequest(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      Cookie: adminCookies,
      ...(init?.headers || {}),
    },
    redirect: 'manual',
  });
}

async function login(page: Page) {
  await page.goto(`${BASE_URL}/admin/login`);
  // Descartar el banner de cookies si aparece: es fixed bottom z-9999 y
  // intercepta los pointer events del botón Ingresar (igual que un usuario real).
  await page.locator('[data-consent="reject"]').click({ timeout: 3000 }).catch(() => {});
  await page.fill('input[name="username"]', 'e2e.admin');
  await page.fill('input[name="password"]', 'AdminPass123!');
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

test.beforeAll(async () => {
  await startMockLinkedIn();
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

test.describe('LinkedIn Community API', () => {
  test('conectar cuenta community simulada vía OAuth y mostrarla en la UI', async ({ page }) => {
    await login(page);

    // Simulate the OAuth state cookie and LinkedIn callback.
    const state = 'mock-state-' + Date.now();
    await page.context().addCookies([
      { name: 'linkedin_state', value: state, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' },
      { name: 'linkedin_type', value: 'community', domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' },
    ]);
    const callbackRes = await page.request.get(`${BASE_URL}/admin/linkedin/community-callback?code=mock-code&state=${state}`, { maxRedirects: 0 });
    expect(callbackRes.status()).toBe(302);

    await page.goto(`${BASE_URL}/admin/accounts`);
    await expect(page.locator('table tbody')).toContainText('Mock Community User');
    await expect(page.locator('table tbody')).toContainText('community');

    // Add organization URN to enable publishing.
    await page.click('table tbody tr a:has-text("Editar")');
    await page.waitForSelector('input[name="organization_urn"]');
    await page.fill('input[name="organization_urn"]', 'urn:li:organization:12345');
    await page.click('button[id="save-account-btn"]');
    await page.waitForURL(/\/admin\/accounts\/\d+/, { timeout: 15000 });

    await page.goto(`${BASE_URL}/admin/accounts`);
    await expect(page.locator('table tbody')).toContainText('urn:li:organization:12345');
  });

  test('publicar como página empresa y actualizar métricas reales', async ({ page }) => {
    await login(page);

    // Setup: insert community account with organization URN and an approved draft.
    const scriptPath = TEST_DB_PATH + '-setup-publish.ts';
    const script = `
      import { Database } from 'bun:sqlite';
      const db = new Database('${TEST_DB_PATH}');
      db.prepare("DELETE FROM linkedin_accounts WHERE account_type = 'community'").run();
      const accountInsert = db.prepare(\`
        INSERT INTO linkedin_accounts (account_type, name, linkedin_id, organization_urn, profile_url, access_token, refresh_token, expires_at, scopes, status)
        VALUES ('community', 'Mock Community Publisher', 'mock-user-id', 'urn:li:organization:12345', 'https://www.linkedin.com/in/mock', 'mock-community-access-token', 'mock-community-refresh-token', datetime('now', '+1 hour'), 'openid profile email r_member_social r_organization_social', 'active')
      \`).run();
      const accountId = accountInsert.lastInsertRowid;
      db.prepare(\`
        INSERT INTO drafts (title, content, content_type, category, country, status)
        VALUES ('E2E LinkedIn Community test', 'Contenido de prueba para Community API', 'post', 'ia', 'both', 'approved')
      \`).run();
    `;
    writeFileSync(scriptPath, script);
    const setup = spawn('bun', ['run', scriptPath], {
      cwd: resolve(__dirname, '..'),
      env: { ...process.env, DATABASE_PATH: TEST_DB_PATH, PANEL_ENCRYPTION_KEY: ('e2e-encryption-key-mu' + 'st-be-32-chars-long-ok') },
      stdio: 'pipe',
    });
    await new Promise<void>((resolve, reject) => {
      setup.on('exit', code => {
        try { unlinkSync(scriptPath); } catch {}
        code === 0 ? resolve() : reject(new Error(`setup failed: ${code}`));
      });
    });

    // Find the draft id from the review list.
    await page.goto(`${BASE_URL}/admin/review`);
    await page.waitForSelector('table tbody tr');
    const firstRow = page.locator('table tbody tr').first();
    const draftLink = firstRow.locator('td a[href^="/admin/review/"]').first();
    const href = await draftLink.getAttribute('href');
    const draftId = href?.split('/').pop();
    expect(draftId).toBeTruthy();

    // Publish to LinkedIn Community from the review page.
    await page.goto(`${BASE_URL}/admin/review/${draftId}`);
    await page.waitForSelector('input[name^="linkedin_account_"]');
    await page.check('input[name^="linkedin_account_"]');
    await page.waitForSelector('input[name="_csrf"]', { state: 'attached' });
    await page.evaluate(() => (document.getElementById('publish-form') as HTMLFormElement).submit());
    await page.waitForLoadState('networkidle');

    // Verify publication appears as published
    await page.goto(`${BASE_URL}/admin/publications`);
    await expect(page.locator('table tbody')).toContainText('LinkedIn Community API');
    await expect(page.locator('table tbody')).toContainText('Publicado');

    // Update metrics
    const updateButton = page.locator('form[action^="/admin/publications/"][action$="/analytics"] button').first();
    await updateButton.click();
    await page.waitForLoadState('networkidle');

    // Verify metrics appear (likes = 42 from mock)
    await expect(page.locator('table tbody')).toContainText('42');
  });
});
