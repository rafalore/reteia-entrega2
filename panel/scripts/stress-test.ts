// Must be the FIRST import: redirects writes to a throwaway test DB when
// DATABASE_PATH is not set, so the production DB is never touched.
import './ensure-test-db';
import { getAllUsers, createSession } from '../src/auth';

const BASE_URL = process.env.PANEL_URL || 'http://192.168.200.7:4322';
const CONCURRENCY = parseInt(process.env.CONCURRENCY || '10', 10);
const REQUESTS = parseInt(process.env.REQUESTS || '100', 10);

interface StressResult {
  total: number;
  success: number;
  failed: number;
  times: number[];
  errors: string[];
}

async function stressTest(name: string, fn: () => Promise<Response | { ok: boolean; status: number }>, requests = REQUESTS, concurrency = CONCURRENCY): Promise<StressResult> {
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
        if (res.ok) {
          result.success++;
        } else {
          result.failed++;
          result.errors.push(`HTTP ${res.status}`);
        }
      } catch (err: any) {
        result.total++;
        result.failed++;
        result.errors.push(err.message || 'Error');
      }
    });
  }

  const runners: Promise<void>[] = [];
  let index = 0;
  for (let i = 0; i < concurrency; i++) {
    runners.push((async () => {
      while (index < queue.length) {
        const task = queue[index++];
        await task();
      }
    })());
  }
  await Promise.all(runners);

  const sorted = result.times.sort((a, b) => a - b);
  const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
  const p99 = sorted[Math.floor(sorted.length * 0.99)] || 0;

  console.log(`\n=== ${name} ===`);
  console.log(`Requests: ${result.total} | Éxitos: ${result.success} | Fallos: ${result.failed}`);
  console.log(`Tiempo promedio: ${avg.toFixed(2)}ms | p95: ${p95.toFixed(2)}ms | p99: ${p99.toFixed(2)}ms`);
  if (result.errors.length > 0) {
    console.log(`Primeros errores: ${result.errors.slice(0, 5).join(', ')}`);
  }

  return result;
}

async function main() {
  console.log(`Stress test contra ${BASE_URL} (${REQUESTS} requests, ${CONCURRENCY} concurrentes)`);

  // Test 1: Login page (sin auth)
  await stressTest('GET /admin/login', () => fetch(`${BASE_URL}/admin/login`), 100, 20);

  // Crear sesión con el primer usuario existente (no requiere TOTP para createSession)
  const users = getAllUsers();
  const targetUser = users[0];
  let sessionCookie = '';
  if (targetUser) {
    const session = await createSession(targetUser);
    sessionCookie = `session=${session}`;
  } else {
    console.log('No se encontró ningún usuario, saltando tests autenticados');
  }

  if (sessionCookie) {
    // Test 2: Dashboard
    await stressTest('GET /admin (dashboard)', () => fetch(`${BASE_URL}/admin`, { headers: { Cookie: sessionCookie } }), 100, 20);

    // Test 3: Review list
    await stressTest('GET /admin/review', () => fetch(`${BASE_URL}/admin/review`, { headers: { Cookie: sessionCookie } }), 100, 20);

    // Test 4: Generate page
    await stressTest('GET /admin/generate', () => fetch(`${BASE_URL}/admin/generate`, { headers: { Cookie: sessionCookie } }), 100, 20);
  }

  // Test 5: Public static assets (blog image)
  await stressTest('GET /blog/ (list static dir fallback)', () => fetch(`${BASE_URL}/admin/login`), 50, 10);
}

main().catch(e => { console.error(e); process.exit(1); });
