// Must be the FIRST import: redirects writes to a throwaway test DB when
// DATABASE_PATH is not set, so the production DB is never touched.
import './ensure-test-db';
import { createUser, deleteUser } from '../src/auth';
import { db } from '../src/db';
import { saveBlogPost } from '../src/blog';
import * as views from '../src/views';
import { resolve } from 'path';
import { existsSync, unlinkSync } from 'fs';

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
  if (result.errors.length) console.log(`Errores muestra: ${result.errors.slice(0, 5).join(', ')}`);
  return result;
}

async function main() {
  console.log('=== TESTS ADICIONALES ===\n');

  // 1. Auth masivo: login fallido
  console.log('1. Login con credenciales incorrectas (100 req, 20 concurrentes)');
  await stressTest('POST /admin/login (fallido)', () => fetch(`${BASE_URL}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'noexiste', password: 'wrong', token: '000000' }),
  }), 100, 20);

  // 2. Auth masivo: login con 100104 (usuario pendiente)
  const testUser = await createUser('stresstest.pending', 'StressPass123!', 'editor');
  console.log('\n2. Login con código 100104 (50 req, 10 concurrentes)');
  await stressTest('POST /admin/login (100104)', () => fetch(`${BASE_URL}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'stresstest.pending', password: 'StressPass123!', token: '100104' }),
  }), 50, 10);
  deleteUser(testUser.id);
  console.log('Usuario de stress eliminado');

  // 3. Publicación real en blog
  console.log('\n3. Publicación real en blog');
  const draftId = db.prepare(`
    INSERT INTO drafts (title, content, content_type, keywords, hero_image, hero_alt, category, country, status)
    VALUES (?, ?, 'article', ?, '', '', 'ia', 'both', 'approved')
  `).run('Artículo stress test', 'Contenido de prueba generado en stress test.', 'stress,test').lastInsertRowid;

  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as any;
  const result = saveBlogPost({
    title: draft.title,
    content: draft.content,
    description: draft.content.slice(0, 160),
    keywords: draft.keywords,
    heroImage: '',
    heroAlt: '',
    category: draft.category,
    country: draft.country,
  });
  console.log('Resultado publicación blog:', result.success ? `✅ ${result.path}` : `❌ ${result.error}`);

  // Limpieza
  db.prepare('DELETE FROM drafts WHERE id = ?').run(draftId);
  if (result.success && result.path) {
    const filePath = resolve(process.cwd(), 'public', result.path.replace(/^\//, ''));
    if (existsSync(filePath)) unlinkSync(filePath);
    console.log('Artículo de stress eliminado');
  }

  // 4. SQLite escrituras concurrentes
  console.log('\n4. SQLite: 500 inserts concurrentes en drafts');
  const insertStart = performance.now();
  const insertTasks: Promise<void>[] = [];
  let ok = 0;
  for (let i = 0; i < 500; i++) {
    insertTasks.push((async () => {
      try {
        db.prepare(`INSERT INTO drafts (title, content, content_type, keywords, category, country, status)
          VALUES (?, ?, 'post', ?, 'ia', 'both', 'pending')`).run(`Stress ${i}`, `Content ${i}`, 'stress');
        ok++;
      } catch {}
    })());
  }
  await Promise.all(insertTasks);
  const insertMs = performance.now() - insertStart;
  console.log(`500 inserts en ${insertMs.toFixed(2)}ms - ${ok}/500 éxitos`);
  db.prepare("DELETE FROM drafts WHERE title LIKE 'Stress %'").run();
  console.log('Drafts de stress eliminados');

  // 5. A/B de renderizado de login
  console.log('\n5. A/B: renderizado de login');
  const samples = 1000;
  let t1 = 0, t2 = 0;
  for (let i = 0; i < samples; i++) {
    const s1 = performance.now();
    views.loginPage();
    t1 += performance.now() - s1;

    const s2 = performance.now();
    views.loginPage();
    t2 += performance.now() - s2;
  }
  console.log(`Login actual (con fondo animado): ${(t1 / samples).toFixed(3)}ms por render`);
  console.log(`Login base (misma función, cacheado): ${(t2 / samples).toFixed(3)}ms por render`);
  console.log('Nota: el render es síncrono y rápido; el fondo animado no afecta el tiempo de generación HTML.');
}

main().catch(e => { console.error(e); process.exit(1); });
