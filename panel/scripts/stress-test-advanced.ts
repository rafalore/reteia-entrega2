import { createSession, getAllUsers } from '../src/auth';
import { execFileSync } from 'child_process';
import { resolve } from 'path';

const BASE_URL = process.env.PANEL_URL || 'http://192.168.200.7:4322';

interface StressResult {
  total: number;
  success: number;
  failed: number;
  times: number[];
  errors: string[];
}

async function stressTest(name: string, fn: () => Promise<{ ok: boolean; status: number }>, requests: number, concurrency: number): Promise<StressResult> {
  const result: StressResult = { total: 0, success: 0, failed: 0, times: [], errors: [] };
  const queue: (() => Promise<void>)[] = [];
  for (let i = 0; i < requests; i++) {
    queue.push(async () => {
      const start = performance.now();
      try {
        const res = await fn();
        const ms = performance.now() - start;
        result.total++;
        result.times.push(ms);
        if (res.ok) { result.success++; } else { result.failed++; result.errors.push(`HTTP ${res.status}`); }
      } catch (err: any) {
        result.total++; result.failed++; result.errors.push(err.message || 'Error');
      }
    });
  }
  const runners: Promise<void>[] = [];
  let index = 0;
  for (let i = 0; i < concurrency; i++) {
    runners.push((async () => { while (index < queue.length) { await queue[index++](); } })());
  }
  await Promise.all(runners);
  const sorted = result.times.sort((a, b) => a - b);
  const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
  console.log(`\n=== ${name} ===`);
  console.log(`Requests: ${result.total} | Éxitos: ${result.success} | Fallos: ${result.failed}`);
  console.log(`Avg: ${avg.toFixed(2)}ms | p95: ${p95.toFixed(2)}ms`);
  if (result.errors.length) console.log(`Errores: ${result.errors.slice(0, 5).join(', ')}`);
  return result;
}

async function main() {
  const users = getAllUsers();
  const admin = users[0];
  if (!admin) { console.log('No se encontró ningún usuario'); return; }
  const session = await createSession(admin);
  const cookie = `session=${session}`;

  // Test de generación concurrente (poco volumen para no matar Ollama)
  console.log('Test de generación con Ollama (3 requests, 2 concurrentes)...');
  await stressTest('POST /admin/generate', () => fetch(`${BASE_URL}/admin/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
    body: new URLSearchParams({ topic: 'redes 5G', format: 'post', linkedin_length: 'short', tone: 'profesional', keywords: '5G', target: 'empresas' }),
  }), 3, 2);

  // Test A/B: generación con y sin fuentes web
  console.log('\n=== A/B: Generación sin fuentes ===');
  const startA = performance.now();
  const resA = await fetch(`${BASE_URL}/admin/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
    body: new URLSearchParams({ topic: 'domótica alquileres temporales', format: 'post', linkedin_length: 'short', tone: 'profesional', keywords: 'domotica,airbnb', target: 'hosts' }),
  });
  const timeA = performance.now() - startA;
  console.log(`Tiempo variante A (sin fuentes): ${timeA.toFixed(2)}ms - Status: ${resA.status}`);

  console.log('\n=== A/B: Generación con fuentes web ===');
  const startB = performance.now();
  const resB = await fetch(`${BASE_URL}/admin/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
    body: new URLSearchParams({ topic: 'domótica alquileres temporales', format: 'post', linkedin_length: 'short', tone: 'profesional', keywords: 'domotica,airbnb', target: 'hosts', sources: 'https://www.example.com' }),
  });
  const timeB = performance.now() - startB;
  console.log(`Tiempo variante B (con fuentes): ${timeB.toFixed(2)}ms - Status: ${resB.status}`);

  // Test de subida de imágenes concurrente
  console.log('\nTest de subida de imágenes (20 requests, 5 concurrentes)...');
  const png = execFileSync('convert', ['-size', '800x600', 'xc:blue', 'png:-']);
  await stressTest('POST /admin/upload-image', () => {
    const form = new FormData();
    form.append('image', new Blob([png], { type: 'image/png' }), 'test.png');
    form.append('slug', 'stress-test');
    return fetch(`${BASE_URL}/admin/upload-image`, { method: 'POST', headers: { Cookie: cookie }, body: form });
  }, 20, 5);

  // Limpieza de imágenes de stress
  try {
    const fs = require('fs');
    const dir = resolve(process.cwd(), 'public/blog');
    for (const f of fs.readdirSync(dir)) {
      if (f.includes('stress-test-hero-')) fs.unlinkSync(resolve(dir, f));
    }
    console.log('\nImágenes de stress eliminadas');
  } catch {}
}

main().catch(e => { console.error(e); process.exit(1); });
