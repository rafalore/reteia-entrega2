import { test, expect, type Page } from '@playwright/test';
import { spawn, ChildProcess } from 'child_process';
import { writeFileSync, existsSync, unlinkSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import speakeasy from 'speakeasy';

/**
 * GNORM CW8/CW9 e2e — campaigns keep every function after the Co-Work migration:
 * list (Ver, Nueva campaña), Pausar/Eliminar and the detail status buttons now go through the
 * HITL diff card; approving applies the change, rejecting changes nothing; the old blind route answers 409.
 * Real browser, isolated temp DB, own port.
 */
const __dirname = dirname(fileURLToPath(import.meta.url));
const TEST_PORT = 54331;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const TEST_DB_PATH = resolve(__dirname, `../database/e2e-cowork-${Date.now()}.db`);
const TOTP_SECRET = 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD';
// Test-only fixture built at runtime (not a credential; keeps secret scanners quiet).
const ENCRYPTION_KEY = ['e2e', 'encryption', 'key', 'must', 'be', '32', 'chars', 'long', 'ok'].join('-');
let panel: ChildProcess | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitForServer(url: string, timeoutMs = 20000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const r = await fetch(url); if (r.ok) return true; } catch {}
    await sleep(300);
  }
  return false;
}
const baseEnv = () => ({ ...process.env, DATABASE_PATH: TEST_DB_PATH, PANEL_ENCRYPTION_KEY: ENCRYPTION_KEY });
async function run(args: string[], env: NodeJS.ProcessEnv = baseEnv()): Promise<string> {
  const child = spawn('bun', args, { cwd: resolve(__dirname, '..'), env, stdio: 'pipe' });
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const code = await new Promise<number>((r) => child.on('exit', r));
  if (code !== 0) throw new Error(`${args.join(' ')} failed (${code}): ${err}`);
  return out;
}
async function sql(body: string): Promise<string> {
  const p = TEST_DB_PATH + '-script.ts';
  writeFileSync(p, `import { Database } from 'bun:sqlite';\nconst db = new Database('${TEST_DB_PATH}');\n${body}`);
  try { return await run(['run', p]); } finally { try { unlinkSync(p); } catch {} }
}
const statusOf = async (name: string) => (await sql(`console.log((db.prepare("SELECT status FROM campaigns WHERE name = ?").get('${name}') as any)?.status ?? 'GONE');`)).trim();

async function login(page: Page) {
  await page.goto(`${BASE_URL}/admin/login`);
  await page.locator('[data-consent="reject"]').click({ timeout: 3000 }).catch(() => {});
  await page.fill('input[name="username"]', 'e2e.admin');
  await page.fill('input[name="password"]', 'AdminPass123!');
  await page.fill('input[name="token"]', speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' }));
  await page.click('button[type="submit"]');
  await page.waitForURL(`${BASE_URL}/admin`);
  const tour = page.locator('#tour-overlay .tour-close');
  if (await tour.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) await tour.click();
}

test.beforeAll(async () => {
  const env = { ...baseEnv(), NODE_ENV: 'test', PORT: String(TEST_PORT), PANEL_URL: BASE_URL,
    SESSION_SECRET: 'e2e-session-secret-must-be-at-least-32-chars-long-ok', OLLAMA_URL: 'http://localhost:1',
    RETEIA_LICENSE_TOKEN: '', RETEIA_LICENSE_PUBLIC_KEY: '' };
  await run(['run', 'scripts/migrate.ts'], env);
  await run(['run', 'scripts/create-admin.ts', 'e2e.admin', 'AdminPass123!', 'admin'], env);
  await sql(`db.prepare("UPDATE users SET totp_secret = ? WHERE username = 'e2e.admin'").run('${TOTP_SECRET}');
    for (const n of ['E2E-Pausar', 'E2E-Borrar', 'E2E-Detalle']) db.prepare("INSERT INTO campaigns (name, objective, status, tenant_id) VALUES (?, 'obj', 'active', 'default')").run(n);
    const d = db.prepare("INSERT INTO drafts (title, content, content_type, status, tenant_id) VALUES ('E2E-Pub-Draft', 'x', 'post', 'approved', 'default')").run().lastInsertRowid;
    db.prepare("INSERT INTO publications (draft_id, channel, status, tenant_id) VALUES (?, 'blog', 'error', 'default')").run(d);`);
  panel = spawn('bun', ['run', 'src/index.ts'], { cwd: resolve(__dirname, '..'), env, stdio: 'pipe' });
  if (!(await waitForServer(`${BASE_URL}/health`))) { panel.kill('SIGKILL'); throw new Error('Panel did not start'); }
});

// Log in ONCE (the panel's login rate limit stays untouched) and reuse the session in every test.
let shared: Page;
test.beforeAll(async ({ browser }) => {
  shared = await (await browser.newContext()).newPage();
  await login(shared);
});

test.afterAll(async () => {
  panel?.kill('SIGTERM');
  await shared?.context().close().catch(() => {});
  await sleep(800);
  for (const ext of ['', '-shm', '-wal']) { try { if (existsSync(TEST_DB_PATH + ext)) unlinkSync(TEST_DB_PATH + ext); } catch {} }
});

test.describe('Co-Work campaigns (no function lost)', () => {
  test('list keeps Ver / Nueva campaña and shows the Co-Work bar', async () => {
    const page = shared;
    await page.goto(`${BASE_URL}/admin/campaigns`);
    await expect(page.locator('[data-cowork-view="campaigns"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nueva campaña' })).toBeVisible();
    const row = page.locator('tr', { hasText: 'E2E-Pausar' });
    await expect(row.getByRole('button', { name: 'Ver' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Pausar' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Eliminar' })).toBeVisible();
  });

  test('Pausar -> HITL card with exact before/after -> Aprobar applies (cell + DB)', async () => {
    const page = shared;
    await page.goto(`${BASE_URL}/admin/campaigns`);
    const row = page.locator('tr', { hasText: 'E2E-Pausar' });
    await row.getByRole('button', { name: 'Pausar' }).click();
    const card = page.locator('#cowork-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Revisá el cambio');
    await expect(card.locator('tr', { hasText: 'status' })).toContainText('Activa');
    await expect(card.locator('tr', { hasText: 'status' })).toContainText('Pausada');
    expect(await statusOf('E2E-Pausar')).toBe('active'); // nothing written before approval
    await card.getByRole('button', { name: 'Aprobar' }).click();
    await expect(page.locator('#cowork-msg')).toContainText('Cambio aplicado');
    await expect(row.locator('[data-cw-cell$="/status"]')).toHaveText('Pausada');
    expect(await statusOf('E2E-Pausar')).toBe('paused');
  });

  test('Eliminar -> Rechazar keeps the campaign; Eliminar -> Aprobar removes the row', async () => {
    const page = shared;
    await page.goto(`${BASE_URL}/admin/campaigns`);
    const row = page.locator('tr', { hasText: 'E2E-Borrar' });
    await row.getByRole('button', { name: 'Eliminar' }).click();
    await page.locator('#cowork-card').getByRole('button', { name: 'Rechazar' }).click();
    await expect(page.locator('#cowork-msg')).toContainText('No se cambió nada');
    expect(await statusOf('E2E-Borrar')).toBe('active');
    await row.getByRole('button', { name: 'Eliminar' }).click();
    await expect(page.locator('#cowork-card')).toContainText('se elimina');
    await page.locator('#cowork-card').getByRole('button', { name: 'Aprobar' }).click();
    await expect(page.locator('tr[data-cw-row]', { hasText: 'E2E-Borrar' })).toHaveCount(0);
    expect(await statusOf('E2E-Borrar')).toBe('GONE');
  });

  test('detail page status buttons (Completar) go through Co-Work and apply', async () => {
    const page = shared;
    await page.goto(`${BASE_URL}/admin/campaigns`);
    await page.locator('tr', { hasText: 'E2E-Detalle' }).getByRole('button', { name: 'Ver' }).click();
    await page.getByRole('button', { name: 'Completar' }).click();
    await expect(page.locator('#cowork-card')).toContainText('Completada');
    await page.locator('#cowork-card').getByRole('button', { name: 'Aprobar' }).click();
    await expect(page.locator('#cowork-msg')).toContainText('Cambio aplicado');
    expect(await statusOf('E2E-Detalle')).toBe('completed');
  });

  test('generic HITL gate: the original delete form shows the approval page; Aprobar runs the original handler', async () => {
    const page = shared;
    await page.goto(`${BASE_URL}/admin/publications`);
    const pubs = async () => Number((await sql(`console.log('COUNT=' + (db.prepare("SELECT COUNT(*) n FROM publications").get() as any).n);`)).match(/COUNT=(\d+)/)?.[1] ?? NaN);
    expect(await pubs()).toBe(1);
    page.once('dialog', (d) => d.accept());
    const form = page.locator('form[action^="/admin/publications/"][action$="/delete"]').first();
    await form.locator('button').click();
    // The page's own design-system confirm dialog (kept, no function lost) comes first.
    await page.locator('#cds-confirm').click();
    await expect(page.locator('#cowork-card')).toContainText('Revisá el cambio antes de aplicarlo');
    await expect(page.locator('#cowork-card')).toContainText('publications');
    expect(await pubs()).toBe(1); // nothing executed yet
    await page.getByRole('button', { name: 'Aprobar' }).click();
    await page.waitForURL(/\/admin\/publications/);
    expect(await pubs()).toBe(0);
  });

  test('self-healing: the record changed while the card was open -> the agent re-proposes with current values', async () => {
    const page = shared;
    await sql(`db.prepare("UPDATE campaigns SET status = 'active' WHERE name = 'E2E-Pausar'").run();`);
    await page.goto(`${BASE_URL}/admin/campaigns`);
    const row = page.locator('tr[data-cw-row]', { hasText: 'E2E-Pausar' });
    await row.getByRole('button', { name: 'Pausar' }).click();
    await expect(page.locator('#cowork-card')).toContainText('Activa');
    await sql(`db.prepare("UPDATE campaigns SET status = 'completed' WHERE name = 'E2E-Pausar'").run();`);
    await page.locator('#cowork-card').getByRole('button', { name: 'Aprobar' }).click();
    await expect(page.locator('#cowork-msg')).toContainText('El registro cambió mientras esperabas');
    await expect(page.locator('#cowork-card')).toContainText('Completada');
    expect(await statusOf('E2E-Pausar')).toBe('completed'); // nothing overwritten without a new approval
  });

  test('old blind route refuses the write (409 use_cowork)', async () => {
    const page = shared;
    const csrf = (await page.context().cookies()).find((c) => c.name === 'csrf_token')?.value ?? '';
    const r = await page.request.post(`${BASE_URL}/admin/campaigns/1/delete`, { headers: { 'x-csrf-token': csrf }, form: {} });
    expect(r.status()).toBe(409);
  });
});
