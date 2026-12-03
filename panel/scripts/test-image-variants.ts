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

async function getTOTP(): Promise<string> {
  return speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
}

async function login(page: Page): Promise<void> {
  await page.goto(`${BASE_URL}/admin/login`);
  await page.fill('input[name="username"]', USERNAME);
  await page.fill('input[name="password"]', PASSWORD);
  const totp = await getTOTP();
  console.log('TOTP para login:', totp);
  await page.fill('input[name="token"]', totp);
  await page.click('button[type="submit"]');
  try {
    await page.waitForURL(`${BASE_URL}/admin`, { timeout: 10000 });
  } catch (e) {
    await page.screenshot({ path: '/tmp/login-fail.png', fullPage: true });
    const html = await page.content();
    await Bun.write('/tmp/login-fail.html', html);
    console.log('URL tras intento login:', page.url());
    throw e;
  }
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  let failed = false;
  const topic = 'Test variantes imagen ' + Date.now();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.on('pageerror', err => console.error('[PAGE ERROR]', page.url(), err.message));
    await login(page);

    await page.goto(`${BASE_URL}/admin/generate`);
    await page.fill('input[name="topic"]', topic);
    await page.selectOption('select[name="format"]', 'post');
    await page.check('input[name="generate_image"]');
    await page.check('input[name="image_variant_linkedin"]');
    await page.check('input[name="image_variant_blog"]');
    await page.click('#generate-btn');

    // Esperar a que termine la generación (job page)
    try {
      await page.waitForURL(/\/admin\/generate\/job\/\d+/, { timeout: 30000 });
    } catch (e) {
      await page.screenshot({ path: '/tmp/image-variants-fail.png', fullPage: true });
      const html = await page.content();
      await Bun.write('/tmp/image-variants-fail.html', html);
      console.log('URL actual:', page.url());
      throw e;
    }
    await page.waitForSelector('.alert.success', { timeout: 120000 });

    // Identificar el job por URL para encontrar su imagen hero (antes de guardar)
    const jobMatch = page.url().match(/\/admin\/generate\/job\/(\d+)/);
    const jobId = jobMatch ? parseInt(jobMatch[1], 10) : null;

    // Guardar el borrador generado
    await page.click('form[action="/admin/generate/save"] button[type="submit"]');
    await page.waitForURL(`${BASE_URL}/admin/review`, { timeout: 15000 });

    if (!jobId) {
      throw new Error('No se pudo identificar el job desde la URL');
    }
    const job = db.prepare('SELECT * FROM generation_jobs WHERE id = ?').get(jobId) as any;
    if (!job || !job.image_result) {
      throw new Error('No se encontró el job o no tiene imagen hero');
    }

    // Verificar que se creó el borrador con hero_image
    const draft = db.prepare('SELECT * FROM drafts WHERE hero_image = ? ORDER BY id DESC LIMIT 1').get(job.image_result) as any;
    if (!draft || !draft.hero_image) {
      throw new Error('No se encontró borrador con imagen hero');
    }

    // Verificar que existen variantes
    const variants = db.prepare("SELECT * FROM image_variants WHERE master_path = ?").all(draft.hero_image) as any[];
    if (variants.length < 2) {
      throw new Error(`Se esperaban al menos 2 variantes, se encontraron ${variants.length}`);
    }

    const networks = variants.map(v => v.network).sort();
    console.log('✅ Test de variantes pasado:', { hero: draft.hero_image, variants: networks });
  } catch (err: any) {
    failed = true;
    console.error('❌ Test de variantes falló:', err.message);
  } finally {
    await browser.close();
  }
  process.exit(failed ? 1 : 0);
}

run();
