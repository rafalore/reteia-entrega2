import { chromium, type Page } from 'playwright';
import speakeasy from 'speakeasy';

const BASE_URL = 'http://localhost:4322';
const TOTP_SECRET = ('EY4VEYR7EFGEY2LDMU2WEJS6I5' + 'YDYJCUKBVTYUTZIZ6WENLRJQYQ');

async function login(page: Page) {
  await page.goto(`${BASE_URL}/admin/login`);
  await page.fill('input[name="username"]', 'info@comway.com.ar');
  await page.fill('input[name="password"]', 'ambacusus41');
  await page.fill('input[name="token"]', speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' }));
  await page.click('button[type="submit"]');
  await page.waitForURL(`${BASE_URL}/admin`, { timeout: 10000 });
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('pageerror', err => console.error('[PAGE ERROR]', page.url(), err.message));
  page.on('request', req => console.log('[REQ]', req.method(), req.url()));
  page.on('response', res => console.log('[RES]', res.status(), res.url(), res.headers()['set-cookie']));
  await login(page);
  console.log('Login OK, cookies:', await context.cookies());
  await page.goto(`${BASE_URL}/admin/generate`);
  console.log('URL after goto generate:', page.url());
  console.log('Title:', await page.title());

  await page.fill('input[name="topic"]', 'Test persist ' + Date.now());
  await page.selectOption('select[name="format"]', 'post');
  await page.check('input[name="generate_image"]');
  console.log('Cookies before submit:', await context.cookies());
  const formHtml = await page.$eval('#generate-form', el => el.outerHTML);
  console.log('Form HTML before submit:', formHtml.slice(0, 800));
  await page.click('#generate-btn');
  await page.waitForTimeout(5000);
  console.log('Cookies after submit:', await context.cookies());
  console.log('URL after submit:', page.url());
  console.log('Title after submit:', await page.title());
  await browser.close();
}

run();
