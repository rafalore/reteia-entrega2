/**
 * accessibility-audit.ts - WCAG 2.2 AA scan of the Reteia panel.
 *
 * Uses Playwright to load each configured route, injects axe-core and writes
 * a JSON report to `reports/accessibility-audit.json`.
 *
 * Usage:
 *   TEST_PANEL_URL=http://localhost:54321 \
 *   PANEL_TEST_USER=admin@example.com \
 *   PANEL_TEST_PASS=secret \
 *   PANEL_TEST_TOTP_SECRET=BASE32SECRET \
 *   bun run scripts/accessibility-audit.ts
 *
 * PANEL_TEST_TOTP_SECRET is optional. When set, the TOTP code is generated
 * with speakeasy at login time (for auditing a live, non-test panel). When
 * unset, the legacy hardcoded '000000' is kept (NODE_ENV=test panels).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { chromium, type Browser, type Page, type BrowserContext } from 'playwright';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import speakeasy from 'speakeasy';
import type { AxeResults, RunOptions } from 'axe-core';

const BASE_URL = process.env.TEST_PANEL_URL || 'http://localhost:54321';
const TEST_USER = process.env.PANEL_TEST_USER || '';
const TEST_PASS = process.env.PANEL_TEST_PASS || '';
const TEST_TOTP_SECRET = process.env.PANEL_TEST_TOTP_SECRET || '';
const REPORT_DIR = resolve(import.meta.dir, '..', 'reports');
const REPORT_PATH = resolve(REPORT_DIR, 'accessibility-audit.json');

const ROUTES = [
  { path: '/admin/login', requiresAuth: false, name: 'Login' },
  { path: '/admin', requiresAuth: true, name: 'Dashboard' },
  { path: '/admin/help', requiresAuth: true, name: 'Help center' },
  { path: '/admin/settings-panel', requiresAuth: true, name: 'Settings panel' },
  { path: '/admin/settings', requiresAuth: true, name: 'LLM settings' },
  { path: '/admin/webhooks', requiresAuth: true, name: 'Webhooks' },
  { path: '/admin/generate', requiresAuth: true, name: 'Content composer' },
  { path: '/admin/review', requiresAuth: true, name: 'Draft review' },
  { path: '/admin/social/calendar', requiresAuth: true, name: 'Editorial calendar' },
  { path: '/admin/community', requiresAuth: true, name: 'Networks & connections' },
];

const AXE_OPTIONS: RunOptions = {
  runOnly: {
    type: 'tag',
    values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'],
  },
  resultTypes: ['violations', 'incomplete'],
};

interface RouteResult {
  route: string;
  name: string;
  theme: string;
  violations: number;
  incomplete: number;
  details: AxeResults['violations'];
  /** Set when the scan itself failed (navigation crash, etc.) so a failed
   * scan is never mistaken for a clean zero-violation result. */
  error?: string;
}

/** Themes scanned per route (uses the panel's localStorage key `panel-theme`). */
const THEMES = (process.env.AUDIT_THEMES || 'dark,light').split(',').map((t) => t.trim()).filter(Boolean);

async function setTheme(page: Page, theme: string): Promise<void> {
  await page.evaluate((t) => {
    if (t === 'system') localStorage.removeItem('panel-theme');
    else localStorage.setItem('panel-theme', t);
  }, theme);
  await page.reload({ waitUntil: 'domcontentloaded' });
}

async function injectAxe(page: Page): Promise<void> {
  const axeUrl = new URL(import.meta.resolve('axe-core/axe.min.js'));
  const axePath = fileURLToPath(axeUrl);
  await page.addScriptTag({ path: axePath });
}

async function runAxe(page: Page): Promise<AxeResults> {
  await injectAxe(page);
  return page.evaluate<AxeResults, RunOptions>(
    (options) => (window as any).axe.run(document, options),
    AXE_OPTIONS
  );
}

/**
 * Returns the TOTP code to type at login. When PANEL_TEST_TOTP_SECRET is set
 * the code is generated from that secret (live panel audit); otherwise the
 * legacy '000000' sentinel is kept for NODE_ENV=test panels.
 */
function currentTotpToken(): string {
  if (!TEST_TOTP_SECRET) return '000000';
  return speakeasy.totp({ secret: TEST_TOTP_SECRET, encoding: 'base32' });
}

async function login(context: BrowserContext, page: Page): Promise<boolean> {
  if (!TEST_USER || !TEST_PASS) return false;
  // Authenticate with Bun's fetch (form-encoded, like the real form) and
  // inject the resulting session cookie into the browser context. We avoid
  // context.request because Bun's fetch mishandles relative redirect URLs
  // when Playwright parses Set-Cookie headers (crash). Some heavy routes
  // also crash the headless tab in low-memory containers, so a cookie-based
  // session is far more robust than driving the login form in a page.
  const res = await fetch(`${BASE_URL}/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      username: TEST_USER,
      password: TEST_PASS,
      token: currentTotpToken(),
    }).toString(),
    redirect: 'manual',
  });
  const raw = res.headers.getSetCookie();
  const sessionCookie = raw.find((c) => c.startsWith('session='));
  if (!sessionCookie || res.status >= 400) return false;
  const value = sessionCookie.slice('session='.length).split(';')[0];
  const hostname = new URL(BASE_URL).hostname;
  await context.addCookies([{ name: 'session', value, domain: hostname, path: '/' }]);
  // Smoke-check: the session cookie must now give us a non-login page.
  const probe = await fetch(`${BASE_URL}/admin`, {
    headers: { cookie: `session=${value}` },
    redirect: 'manual',
  });
  const loc = probe.headers.get('location') || '';
  return probe.status < 400 && !loc.includes('/admin/login');
}

async function main(): Promise<void> {
  if (!existsSync(REPORT_DIR)) mkdirSync(REPORT_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage'] });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, bypassCSP: true });
  const page = await context.newPage();

  const results: RouteResult[] = [];
  let loggedIn = false;

  for (const route of ROUTES) {
    if (route.requiresAuth && !loggedIn) {
      loggedIn = await login(context, page);
      if (!loggedIn) {
        console.warn(`[a11y] Could not authenticate; skipping protected routes.`);
        break;
      }
    }

    for (const theme of THEMES) {
      if (route.requiresAuth || theme !== THEMES[0]) {
        try {
          await setTheme(page, theme);
        } catch (err) {
          console.error(`[a11y] Error setting theme ${theme} on ${route.path}:`, err instanceof Error ? err.message : String(err));
        }
      }
      try {
        await page.goto(`${BASE_URL}${route.path}`, { waitUntil: 'domcontentloaded' });
        // Wait a short beat for JS-driven content (tours, charts, etc.).
        await page.waitForTimeout(500);
        const axeResults = await runAxe(page);
        results.push({
          route: route.path,
          name: route.name,
          theme,
          violations: axeResults.violations.length,
          incomplete: axeResults.incomplete?.length || 0,
          details: axeResults.violations,
        });
        console.log(`[a11y] ${route.name} [${theme}]: ${axeResults.violations.length} violations, ${axeResults.incomplete?.length || 0} incomplete`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[a11y] Error scanning ${route.path} [${theme}]:`, message);
        results.push({
          route: route.path,
          name: route.name,
          theme,
          violations: 0,
          incomplete: 0,
          details: [],
          error: message,
        });
      }
    }
  }

  await browser.close();

  const totalViolations = results.reduce((sum, r) => sum + r.violations, 0);
  const scanErrors = results.filter((r) => r.error).length;
  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    routes: results,
    summary: {
      totalRoutes: results.length,
      totalViolations,
      scanErrors,
      pass: totalViolations === 0 && scanErrors === 0,
    },
  };

  writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
  console.log(`[a11y] Report written to ${REPORT_PATH}`);
  console.log(`[a11y] Total violations: ${totalViolations}`);

  if (totalViolations > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[a11y] Audit failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
