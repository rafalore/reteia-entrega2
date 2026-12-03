// Must be the FIRST import: redirects writes to a throwaway test DB when
// DATABASE_PATH is not set, so the production DB is never touched.
import './ensure-test-db';
import { chromium, type Browser, type Page } from 'playwright';
import speakeasy from 'speakeasy';
import { db } from '../src/db';

const BASE_URL = process.env.PANEL_URL || 'http://192.168.200.7:4322';
const USERNAME = process.env.TEST_USER || 'info@comway.com.ar';
const PASSWORD = process.env.TEST_PASS || 'ambacusus41';
const TOTP_SECRET = process.env.TEST_TOTP_SECRET || 'EY4VEYR7EFGEY2LDMU2WEJS6I5YDYJCUKBVTYUTZIZ6WENLRJQYQ';
const CONCURRENCY = 3;

async function getTOTP(): Promise<string> {
  return speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
}

async function login(page: Page): Promise<void> {
  await page.goto(`${BASE_URL}/admin/login`, { timeout: 30000 });
  await page.fill('input[name="username"]', USERNAME);
  await page.fill('input[name="password"]', PASSWORD);
  await page.fill('input[name="token"]', await getTOTP());
  await page.click('button[type="submit"]');
  await page.waitForURL(`${BASE_URL}/admin`, { timeout: 30000 });
}

async function runUserWithPage(index: number, page: Page) {
  const topic = `Stress test ${index} ${Date.now()}`;
  let error: string | null = null;
  page.on('pageerror', err => { error = err.message; });
  try {
    await page.goto(`${BASE_URL}/admin/generate`, { timeout: 30000 });
    await page.fill('input[name="topic"]', topic);
    await page.selectOption('select[name="format"]', 'post');
    await page.click('#generate-btn');
    await page.waitForURL(/\/admin\/generate\/job\/\d+/, { timeout: 30000 });
    await page.waitForSelector('.alert.success', { timeout: 120000 });

    const jobMatch = page.url().match(/\/admin\/generate\/job\/(\d+)/);
    const jobId = jobMatch ? parseInt(jobMatch[1], 10) : null;
    if (!jobId) throw new Error('No se identificó el job');

    const job = db.prepare('SELECT * FROM generation_jobs WHERE id = ?').get(jobId) as any;
    if (!job || job.status !== 'completed' || !job.post_result) {
      throw new Error(`Job ${jobId} no completó correctamente`);
    }
  } catch (err: any) {
    error = err.message;
  }
  return { index, topic, error };
}

async function run() {
  console.log(`🚀 Iniciando stress test con ${CONCURRENCY} generaciones concurrentes...`);
  const start = Date.now();
  // Login secuencial para evitar saturar el servidor; luego generaciones en paralelo.
  const browsers: Browser[] = [];
  const pages: Page[] = [];
  for (let i = 0; i < CONCURRENCY; i++) {
    const browser = await chromium.launch({ headless: true });
    browsers.push(browser);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    pages.push(page);
    await login(page);
  }
  const results = await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => runUserWithPage(i + 1, pages[i])));
  for (const browser of browsers) await browser.close();
  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  const failed = results.filter(r => r.error);
  if (failed.length) {
    console.error(`❌ Stress test falló: ${failed.length}/${CONCURRENCY} usuarios tuvieron errores:`);
    for (const f of failed) console.error(`  - Usuario ${f.index}: ${f.error}`);
    process.exit(1);
  }
  console.log(`✅ Stress test pasado: ${CONCURRENCY} generaciones concurrentes completadas en ${elapsed}s.`);
}

run().catch(err => {
  console.error('❌ Stress test error:', err.message);
  process.exit(1);
});
