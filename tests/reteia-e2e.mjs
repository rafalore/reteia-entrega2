import { chromium, devices } from '@playwright/test';
import { createRequire } from 'module';
import { createServer } from 'http';
import { readFileSync, existsSync, statSync } from 'fs';
import { extname, join } from 'path';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');

const BASE_URL = process.env.BASE_URL || 'http://localhost:8765';
const PASSES = parseInt(process.env.PASSES || '1', 10);

const mimeTypes = {
  '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function startStaticServer(root, port) {
  const server = createServer((req, res) => {
    let url = new URL(req.url, `http://localhost:${port}`).pathname;
    if (url.endsWith('/')) url += 'index.html';
    let filePath = join(root, url);
    if (existsSync(filePath) && statSync(filePath).isDirectory()) filePath = join(filePath, 'index.html');
    if (!existsSync(filePath)) { res.writeHead(404); res.end('Not found'); return; }
    const ext = extname(filePath);
    res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
    res.end(readFileSync(filePath));
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

async function runAxe(page) {
  await page.addScriptTag({ path: AXE_PATH });
  return page.evaluate(() => new Promise((resolve) => {
    window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }, (err, res) => {
      resolve({ error: err ? err.message : null, violations: res ? res.violations : [] });
    });
  }));
}

async function functionalTests(browser, passNum) {
  const warnings = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const consoleErrors = [];
  const failedRequests = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('response', (resp) => {
    const url = resp.url();
    if (url.startsWith(BASE_URL) && !url.includes('.woff') && resp.status() >= 400) failedRequests.push(`${resp.status()} ${url}`);
  });

  await page.goto(`${BASE_URL}/reteia/`, { waitUntil: 'networkidle' });
  const title = await page.title();
  if (!title.includes('Reteia')) throw new Error(`Title incorrecto: ${title}`);

  const desc = await page.locator('meta[name="description"]').getAttribute('content');
  if (!desc || desc.length < 20) throw new Error('Meta description inválida');

  const cta = page.locator('a.rt-btn-cta').first();
  if (!await cta.isVisible()) throw new Error('CTA hero no visible');
  const ctaHref = await cta.getAttribute('href');
  if (!ctaHref.includes('mailto:info@comway.com.ar')) throw new Error('CTA href incorrecto: ' + ctaHref);

  const sections = ['#features', '#how-it-works', '#why-reteia', '#ai-workflow', '#panel-demo', '#audience', '#pricing', '#faq'];
  for (const id of sections) {
    const el = page.locator(id).first();
    await el.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    if (!(await el.isVisible())) throw new Error(`Sección ${id} no visible`);
  }

  const firstFaq = page.locator('details').first();
  await firstFaq.locator('summary').click();
  if (!(await firstFaq.locator('div').first().isVisible())) throw new Error('FAQ no se expande');

  await page.goto(`${BASE_URL}/reteia/`);
  await page.locator('a[href="#pricing"]').first().click();
  await page.waitForTimeout(300);
  if (await page.evaluate(() => window.location.hash) !== '#pricing') throw new Error('Navegación por anclas fallida');

  const links = await page.locator('a[href]').evaluateAll(els =>
    els.map(a => a.getAttribute('href'))
      .filter(h => h && (h.startsWith('/') || h.startsWith(window.location.origin)) && !h.startsWith('mailto:') && !h.startsWith('tel:'))
  );
  for (const href of [...new Set(links)]) {
    const url = href.startsWith('/') ? `${BASE_URL}${href}` : href;
    const resp = await page.request.get(url);
    if (resp.status() >= 400) throw new Error(`Link roto ${url}: ${resp.status()}`);
  }



  // Image check: local images via naturalWidth; external images via HEAD request.
  const imageUrls = await page.evaluate(() => Array.from(document.querySelectorAll('img')).map(img => img.src));
  const localImages = imageUrls.filter(src => src.startsWith(BASE_URL));
  const externalImages = [...new Set(imageUrls.filter(src => !src.startsWith(BASE_URL) && src.startsWith('http')))];
  const brokenLocal = await page.evaluate((localSrcs) =>
    localSrcs.filter(src => {
      const img = document.querySelector(`img[src="${src}"]`);
      return img && !img.naturalWidth;
    }),
  localImages);
  if (brokenLocal.length) throw new Error('Imágenes locales rotas: ' + brokenLocal.join(', '));
  for (const src of externalImages) {
    const resp = await page.request.head(src);
    if (resp.status() >= 400) throw new Error(`Imagen externa rota ${src}: ${resp.status()}`);
  }

  const ignored = ['favicon', 'net::ERR_ABORTED'];
  const realErrors = consoleErrors.filter(e => !ignored.some(i => e.includes(i)));
  if (realErrors.length) warnings.push(`console errors: ${realErrors.join('; ')}`);
  if (failedRequests.length) throw new Error('Requests fallidos: ' + failedRequests.join('; '));

  // Mobile menu
  await context.close();
  const mobileContext = await browser.newContext({ ...devices['iPhone 12'] });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(`${BASE_URL}/reteia/`, { waitUntil: 'networkidle' });
  await mobilePage.locator('[data-mobile-trigger]').first().click();
  const drawer = mobilePage.locator('#rt-mobile-drawer');
  if (await drawer.getAttribute('data-state') !== 'open') throw new Error('Menú móvil no abre');
  await mobilePage.locator('[data-mobile-close]').first().click();
  if (await drawer.getAttribute('data-state') !== 'closed') throw new Error('Menú móvil no cierra');
  await mobileContext.close();

  return warnings;
}

(async () => {
  let server;
  if (!process.env.BASE_URL) server = await startStaticServer('dist', 8765);
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  let failures = 0;

  for (let i = 1; i <= PASSES; i++) {
    try {
      const warnings = await functionalTests(browser, i);
      let extra = '';
      if (i === 1) {
        // axe + screenshots only once
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const p = await ctx.newPage();
        await p.goto(`${BASE_URL}/reteia/`, { waitUntil: 'networkidle' });
        await p.waitForTimeout(500);
        const axe = await runAxe(p);
        if (axe.error) warnings.push(`axe error: ${axe.error}`);
        const critical = axe.violations.filter(v => ['critical','serious'].includes(v.impact));
        if (critical.length) throw new Error(`Violaciones axe críticas (${critical.length}): ${critical.map(v => v.id).join(', ')}`);
        if (axe.violations.length) warnings.push(`axe violaciones menores: ${axe.violations.map(v => `${v.id} (${v.impact})`).join(', ')}`);
        await p.screenshot({ path: 'tests/reteia-desktop.png', fullPage: true });
        await ctx.close();
        const mctx = await browser.newContext({ ...devices['iPhone 12'] });
        const mp = await mctx.newPage();
        await mp.goto(`${BASE_URL}/reteia/`, { waitUntil: 'networkidle' });
        await mp.screenshot({ path: 'tests/reteia-mobile.png' });
        await mctx.close();
        extra = ' + axe + screenshots';
      }
      console.log(`Pasada ${i}/${PASSES}: OK${extra}` + (warnings.length ? ` | warnings: ${warnings.join(' | ')}` : ''));
    } catch (e) {
      failures++;
      console.log(`Pasada ${i}/${PASSES}: FAIL - ${e.message}`);
    }
  }

  await browser.close();
  if (server) server.close();
  process.exit(failures ? 1 : 0);
})();
