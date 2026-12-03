import { chromium } from '@playwright/test';
import { createRequire } from 'module';
import { createServer } from 'http';
import { readFileSync, existsSync, statSync } from 'fs';
import { extname, join } from 'path';
const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');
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
  const mimeTypes = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2'};
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}
(async () => {
  const server = await startStaticServer('dist', 8765);
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto('http://localhost:8765/reteia/', { waitUntil: 'networkidle' });
  await page.addScriptTag({ path: AXE_PATH });
  const res = await page.evaluate(() => new Promise(resolve => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa'] } }, (err, r) => resolve(r))));
  for (const v of res.violations) {
    console.log('VIOLATION', v.id, v.impact, v.help);
    for (const node of v.nodes.slice(0, 5)) {
      console.log('  target:', JSON.stringify(node.target));
      console.log('  html:', node.html.slice(0, 200));
      console.log('  fg/bg:', node.any.map(a => a.message).join('; '));
    }
  }
  await browser.close(); server.close();
})();
