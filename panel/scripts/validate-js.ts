import { chromium, type Browser, type Page } from 'playwright';
import speakeasy from 'speakeasy';

const BASE_URL = process.env.PANEL_URL || 'http://192.168.200.7:4322';
const USERNAME = process.env.TEST_USER || 'info@comway.com.ar';
const PASSWORD = process.env.TEST_PASS || 'ambacusus41';
const TOTP_SECRET = process.env.TEST_TOTP_SECRET || 'EY4VEYR7EFGEY2LDMU2WEJS6I5YDYJCUKBVTYUTZIZ6WENLRJQYQ';

const PATHS = [
  '/admin',
  '/admin/generate',
  '/admin/review',
  '/admin/blog',
  '/admin/publications',
  '/admin/accounts',
  '/admin/image-configs',
  '/admin/generate-image',
  '/admin/image-gallery',
  '/admin/image-editor',
  '/admin/video-configs',
  '/admin/audio-jobs',
  '/admin/community',
  '/admin/twitter',
  '/admin/facebook',
  '/admin/instagram',
  '/admin/bluesky',
  '/admin/tiktok',
  '/admin/pinterest',
  '/admin/deploy',
  '/admin/analytics',
  '/admin/settings',
  '/admin/users',
  '/admin/prompts',
  '/admin/assets',
  '/admin/help',
];

async function getTOTP(): Promise<string> {
  return speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
}

async function login(page: Page): Promise<void> {
  await page.goto(`${BASE_URL}/admin/login`);
  await page.fill('input[name="username"]', USERNAME);
  await page.fill('input[name="password"]', PASSWORD);
  await page.fill('input[name="token"]', await getTOTP());
  await page.click('button[type="submit"]');
  await page.waitForURL(`${BASE_URL}/admin`, { timeout: 10000 });
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  let failed = false;
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();
    const errors: { url: string; msg: string }[] = [];
    page.on('pageerror', err => errors.push({ url: page.url(), msg: err.message }));
    await login(page);

    for (const path of PATHS) {
      const url = `${BASE_URL}${path}`;
      try {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 15000 });
        await page.waitForTimeout(300);
      } catch (e: any) {
        errors.push({ url, msg: `Navegación fallida: ${e.message}` });
      }
    }

    if (errors.length) {
      failed = true;
      console.error(`❌ Se encontraron ${errors.length} errores de JS/navegación:`);
      for (const e of errors) {
        console.error(`  - ${e.url}: ${e.msg}`);
      }
    } else {
      console.log('✅ Validación JS pasada: no se encontraron errores de página en las rutas principales.');
    }
  } catch (err: any) {
    failed = true;
    console.error('❌ Validación falló:', err.message);
  } finally {
    await browser.close();
  }
  process.exit(failed ? 1 : 0);
}

run();
