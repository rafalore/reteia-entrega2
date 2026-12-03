#!/usr/bin/env node
/**
 * verify-visibility-cw149.mjs — CW-149
 *
 * Serves dist/ over a real HTTP server and verifies the CW-149 visibility
 * artifacts respond correctly (not just "exist on disk"):
 *
 *   /llms.txt, /llms-full.txt, /<indexnow-key>.txt, /blog/rss.xml,
 *   /404.html, /og/*.jpg (content-type + bytes), CSP/ErrorDocument wiring
 *   in /.htaccess.
 *
 * Usage: node scripts/verify-visibility-cw149.mjs   (run `bun run build` first)
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const KEY = '70f09660a551909952403557120367ce';

const MIME = {
  '.html': 'text/html',
  '.txt': 'text/plain',
  '.xml': 'text/xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const server = createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path.endsWith('/')) path += 'index.html';
  const file = join(DIST, path);
  if (!existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
    return;
  }
  const body = readFileSync(file);
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
  res.end(body);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

let failures = 0;
async function check(name, path, fn) {
  const res = await fetch(base + path);
  const body = await res.text();
  const ok = fn(res, body);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${path} → ${res.status})`);
  if (!ok) failures += 1;
}

await check('llms.txt served as text', '/llms.txt', (r, b) =>
  r.status === 200 && r.headers.get('content-type').includes('text/plain') && b.includes('Comway'));
await check('llms-full.txt served with blog posts', '/llms-full.txt', (r, b) =>
  r.status === 200 && (b.match(/^### /gm) ?? []).length >= 20);
await check('IndexNow key file: name === content', `/${KEY}.txt`, (r, b) =>
  r.status === 200 && b.trim() === KEY);
await check('blog RSS served as XML with items', '/blog/rss.xml', (r, b) =>
  r.status === 200 && b.includes('<rss version="2.0"') && (b.match(/<item>/g) ?? []).length >= 20);
await check('custom 404 page served', '/404.html', (r, b) =>
  r.status === 200 && b.includes('noindex'));
await check('OG section image served as JPEG', '/og/empresas.jpg', (r, b) =>
  r.status === 200 && r.headers.get('content-type').includes('image/jpeg') && b.length > 10000);

// .htaccess wiring (static file checks, Apache runs it in production).
const htaccess = readFileSync(join(DIST, '.htaccess'), 'utf8');
const htChecks = [
  ['ErrorDocument 404 wired', htaccess.includes('ErrorDocument 404 /404.html')],
  ['CSP allows CF beacon script-src', htaccess.includes('https://static.cloudflareinsights.com')],
  ['CSP allows CF beacon connect-src', /connect-src[^;]*cloudflareinsights\.com/.test(htaccess)],
];
for (const [name, ok] of htChecks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failures += 1;
}

server.close();
if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll CW-149 visibility checks passed.');
