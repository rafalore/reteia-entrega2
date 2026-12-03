/**
 * @file index.ts
 * @brief Bootstrap for the site assistant service.
 *
 * @description
 * Builds the Hono app (db opened lazily inside buildApp) and listens with
 * `@hono/node-server`, same pattern as the panel. Guarded by
 * `import.meta.main` so tests can import the app factory without binding a
 * port (house rule: no stray listeners from imports).
 */

import { serve } from '@hono/node-server';
import { buildApp } from './server';
import { config } from './config';
import { startSourceScheduler } from './scheduler';

export { buildApp };

if (import.meta.main) {
  const app = buildApp();
  serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' });
  startSourceScheduler();
  console.log(`[assistant] Comway AI-First assistant listening on :${config.port} (enabled=${config.enabled})`);
}
