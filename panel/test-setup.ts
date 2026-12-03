// Setup global para tests de Bun.
// Este archivo se carga antes de cada archivo de test vía bunfig.toml.

import { existsSync, copyFileSync, mkdirSync } from 'fs';
import { dirname } from 'path';

process.env.NODE_ENV = process.env.NODE_ENV || 'test';

// Isolate parallel test workers by giving each one a copy of the seeded test DB.
const baseTestDb = 'database/panel-test.db';
const workerTestDb = `database/panel-test-${process.pid}.db`;
// Clean clone (no database/ in git: data never travels): build the seeded test DB once from the
// migrations so `bun test` works from a fresh checkout with zero manual steps.
if (!existsSync(baseTestDb)) {
  mkdirSync(dirname(baseTestDb), { recursive: true });
  const r = Bun.spawnSync(['bun', 'run', 'scripts/migrate.ts'], {
    env: { ...process.env, DATABASE_PATH: baseTestDb, NODE_ENV: 'test', PANEL_ENCRYPTION_KEY: process.env.PANEL_ENCRYPTION_KEY || 'test-encryption-key-32chars-long!!', SESSION_SECRET: process.env.SESSION_SECRET || 'test-session-secret-32chars-long!!' },
    stdout: 'ignore', stderr: 'pipe',
  });
  if (r.exitCode !== 0) throw new Error(`[test-setup] could not build ${baseTestDb}: ${r.stderr.toString().slice(-500)}`);
}
if (existsSync(baseTestDb)) {
  mkdirSync(dirname(workerTestDb), { recursive: true });
  copyFileSync(baseTestDb, workerTestDb);
  process.env.DATABASE_PATH = workerTestDb;
} else {
  process.env.DATABASE_PATH = baseTestDb;
}

if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
  process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
}

if (!process.env.SESSION_SECRET) {
  process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
}

// Credenciales de conectores OAuth usadas en tests.
// Se usan los mismos valores que los tests setean en su top-level para evitar
// condiciones de carrera al evaluar config.ts en workers de Bun.
process.env.YOUTUBE_CLIENT_ID = process.env.YOUTUBE_CLIENT_ID || 'test-client-id';
process.env.YOUTUBE_CLIENT_SECRET = process.env.YOUTUBE_CLIENT_SECRET || 'test-client-secret';
process.env.YOUTUBE_REDIRECT_URI = process.env.YOUTUBE_REDIRECT_URI || 'http://localhost:4322/admin/youtube/callback';

process.env.THREADS_CLIENT_ID = process.env.THREADS_CLIENT_ID || 'test-client-id';
process.env.THREADS_CLIENT_SECRET = process.env.THREADS_CLIENT_SECRET || 'test-client-secret';
process.env.THREADS_REDIRECT_URI = process.env.THREADS_REDIRECT_URI || 'http://localhost:4322/admin/threads/callback';

process.env.MASTODON_ENABLED = process.env.MASTODON_ENABLED || 'true';
process.env.MASTODON_CLIENT_NAME = process.env.MASTODON_CLIENT_NAME || 'Reteia Test';
process.env.MASTODON_REDIRECT_URI = process.env.MASTODON_REDIRECT_URI || 'http://localhost:4322/admin/mastodon/callback';
process.env.MASTODON_DEFAULT_INSTANCE = process.env.MASTODON_DEFAULT_INSTANCE || 'https://mastodon.social';
process.env.MASTODON_SCOPE = process.env.MASTODON_SCOPE || 'read write';

process.env.REDDIT_ENABLED = process.env.REDDIT_ENABLED || 'true';
process.env.REDDIT_CLIENT_ID = process.env.REDDIT_CLIENT_ID || 'test-reddit-client-id';
process.env.REDDIT_REDIRECT_URI = process.env.REDDIT_REDIRECT_URI || 'http://localhost:4322/admin/reddit/callback';
process.env.REDDIT_SCOPE = process.env.REDDIT_SCOPE || 'identity submit read';

process.env.TIKTOK_SHOP_APP_KEY = process.env.TIKTOK_SHOP_APP_KEY || 'test-shop-key';
process.env.TIKTOK_SHOP_APP_SECRET = process.env.TIKTOK_SHOP_APP_SECRET || 'test-shop-secret';

// Aislar las escrituras de license.ts (getInstanceId/setStoredLicenseToken) para
// que ningún test toque el .env real del panel: rompe la licencia en producción.
process.env.RETEIA_ENV_PATH = `database/.env-test-${process.pid}`;

console.log('[test-setup] env vars set');

// Hermetic rate limits: the in-memory limiter is process-wide, so requests from earlier test files
// would push later files over the /admin budget (429). Every rate-limit test hits the limit inside
// a single test, so clearing the counters before each test keeps them meaningful.
import { beforeEach as __beforeEachGlobal } from 'bun:test';
__beforeEachGlobal(async () => {
  const { resetRateLimits } = await import('./src/security');
  resetRateLimits();
});
