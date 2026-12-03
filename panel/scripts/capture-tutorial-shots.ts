#!/usr/bin/env bun
/**
 * capture-tutorial-shots.ts - CW-128: capture REAL screenshots of the wizard
 * steps that embed tutorial panels, with REAL navigation against the REAL
 * panel server (owner mandate: "imágenes reales del sistema y control real
 * con navegación real").
 *
 * How it works (replaces the old offline render + setContent approach):
 *   1. Spawns the panel server (src/index.ts) on a high port with a fresh
 *      temporary SQLite DB, freshly migrated (same pattern as
 *      scripts/e2e-test.ts / scripts/visual-regression.ts). Nothing touches
 *      the production service.
 *   2. Creates a real admin user (known TOTP secret) and logs in through
 *      the real POST /admin/login form (cookie + CSRF, like e2e-test.ts).
 *   3. Navigates each registered window's REAL route with Playwright
 *      chromium at 1440x900: generic wizards at /admin/wizard/<id>?step=N,
 *      onboarding at /admin/onboarding?step=N, ads at /admin/onboarding/ads,
 *      byok at /admin/byok?step=N. The step index is resolved exactly like
 *      each route handler resolves it (filterWizardSteps + real wizard
 *      progress data for generic wizards; raw steps for dedicated routes).
 *   4. Neutralizes the non-deterministic bits exactly like
 *      scripts/visual-regression.ts (CW-200): animations/transitions killed,
 *      tour scrolling no-op'd via addInitScript (scrollIntoView/scrollTo),
 *      the cookie-banner and tour-status fetches aborted (racy async UI),
 *      the decorative particles canvas and tour overlay hidden.
 *      The server is spawned with TUTORIAL_SHOTS_CAPTURE=1 so the nested
 *      tutorial shot <img> (manifest-state dependent) is never rendered.
 *   5. Opens the embedded tutorial <details> with a real summary click,
 *      hashes the real served HTML (CSP nonces stripped — random per
 *      request) as src_hash, screenshots fullPage PNG and records
 *      shot_sha256 in public/docs-shots/manifest.json.
 *
 * Assumed seeded state (fresh migrated DB + one admin user): no connected
 * social accounts, default module/brand settings, empty wizard progress,
 * no BYOK/MCP/LLM configs. The same freshly migrated DB yields the same
 * state on every run, which is what makes consecutive captures byte-stable.
 *
 * Modes:
 *   bun run tutorial-shots:capture            # capture missing CAPTURE_NOW PNGs
 *   bun run tutorial-shots:capture --update   # force re-capture all CAPTURE_NOW
 *   bun run tutorial-shots:capture --window onboarding:odoo
 *                                             # capture one specific window
 *   bun run tutorial-shots:capture --check    # strict drift gate: re-navigate
 *                                             # every captured window and diff
 *                                             # pixels (png-diff, threshold
 *                                             # 0.15% like visual-regression)
 *                                             # + src_hash; exit 1 on drift.
 *                                             # This is the "UI changed"
 *                                             # verification; the bun test
 *                                             # only validates manifest
 *                                             # structure + PNG integrity.
 *                                             # Note: decoded pixels and
 *                                             # src_hash are fully deterministic
 *                                             # between runs; the PNG file BYTES
 *                                             # can differ on some windows
 *                                             # (encoder-level noise on
 *                                             # identical pixels), which is
 *                                             # why --check diffs pixels
 *                                             # instead of PNG sha256.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { mkdir, readFile, writeFile } from 'fs/promises';
import { existsSync, readdirSync, rmSync } from 'fs';
import { resolve } from 'path';
import { createHash } from 'crypto';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import speakeasy from 'speakeasy';
import { diffPercent } from '../src/visual/png-diff';
import {
  CAPTURE_NOW,
  PANEL_ROOT,
  SHOT_VIEWPORT,
  SHOTS_DIR_REL,
  SHOTS_MANIFEST_REL,
  TUTORIAL_SHOT_WINDOWS,
  invalidateTutorialShotsManifest,
  loadTutorialShotsManifest,
  tutorialShotFileSha256,
  tutorialShotHtmlHash,
  type TutorialShotEntry,
  type TutorialShotsManifest,
  type TutorialShotWindow,
} from '../src/wizards/tutorial-shots';

const args = process.argv.slice(2);
const FLAG_UPDATE = args.includes('--update');
const FLAG_CHECK = args.includes('--check');
const windowIdx = args.indexOf('--window');
const FLAG_WINDOW = windowIdx >= 0 ? args[windowIdx + 1] : undefined;

/** High port, own server only — the production service is never touched. */
const CAPTURE_PORT = process.env.TUTORIAL_SHOTS_PORT ? parseInt(process.env.TUTORIAL_SHOTS_PORT, 10) : 54447;
const BASE_URL = `http://localhost:${CAPTURE_PORT}`;
const SHOTS_USER = { user: 'tutorial.shots', pass: 'TutorialShots123!' };
const TOTP_SECRET = 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD';
const TEST_DB_PATH = resolve(import.meta.dir, `../database/tutorial-shots-${Date.now()}.db`);
/** Same threshold as scripts/visual-regression.ts. */
const CHECK_DIFF_THRESHOLD = 0.15;

/**
 * Volatile async UI + decoration neutralization (identical strategy to
 * visual-regression.ts): kill animations/transitions, hide the racy cookie
 * banner, the auto-started tour overlay/highlight and the Math.random()
 * particles canvas (decorative, impossible to reproduce between runs).
 */
const KILL_CSS = `
  *,*::before,*::after{animation:none!important;transition:none!important;}
  canvas[data-cw-particles]{display:none!important;}
  #tour-overlay,#tour-highlight,#reteia-cookie-banner{display:none!important;}
`;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function sha256Buffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

/**
 * The served HTML embeds a random per-request CSP nonce on every <script>;
 * strip it so the src_hash is content-deterministic between runs.
 */
function normalizeShotHtml(html: string): string {
  return html.replace(/\snonce="[^"]*"/g, '');
}

async function waitForServer(timeoutMs = 20000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      // 200 healthy o 503 degraded: el servidor ya escucha (OLLAMA apuntado a nada).
      if (res.ok || res.status === 503) return true;
    } catch {}
    await sleep(300);
  }
  return false;
}

async function pipeStream(stream: ReadableStream, prefix: string) {
  const reader = stream.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    process.stdout.write(`[${prefix}] ${new TextDecoder().decode(value)}`);
  }
}

/** Resolve the real route base + step list resolution for each wizard. */
function routeBaseFor(wizardId: string): string {
  if (wizardId === 'onboarding') return '/admin/onboarding';
  if (wizardId === 'ads-onboarding') return '/admin/onboarding/ads';
  if (wizardId === 'byok') return '/admin/byok';
  return `/admin/wizard/${wizardId}`;
}

interface PanelModules {
  db: any;
  createUser: any;
  wizardById: Record<string, any>;
  onboardingWizard: any;
  adsOnboardingWizard: any;
  byokWizard: any;
  filterWizardSteps: (steps: any[], data: Record<string, any>) => any[];
  getBrand: () => Record<string, any>;
  getWizardProgress: (userId: number, wizardId: string) => Record<string, any>;
}

/**
 * All panel modules are imported dynamically AFTER DATABASE_PATH points to
 * the temp DB: src/db opens its SQLite connection at module load, so a
 * static import would connect to the default (production) database.
 */
async function loadPanelModules(): Promise<PanelModules> {
  const [{ db, getWizardProgress }, { createUser }, wizards, onboarding, adsOnboarding, byok, framework, brand] =
    await Promise.all([
      import('../src/db'),
      import('../src/auth'),
      import('../src/wizards/index'),
      import('../src/wizards/onboarding'),
      import('../src/wizards/ads-onboarding'),
      import('../src/wizards/byok'),
      import('../src/wizard-framework'),
      import('../src/brand'),
    ]);
  return {
    db,
    createUser,
    wizardById: wizards.wizardById,
    onboardingWizard: onboarding.onboardingWizard,
    adsOnboardingWizard: adsOnboarding.adsOnboardingWizard,
    byokWizard: byok.byokWizard,
    filterWizardSteps: framework.filterWizardSteps,
    getBrand: brand.getBrand,
    getWizardProgress,
  };
}

/** Wizards served by dedicated routes are not part of the generic registry. */
function resolveWizard(mods: PanelModules, wizardId: string): any | undefined {
  if (wizardId === 'onboarding') return mods.onboardingWizard;
  if (wizardId === 'ads-onboarding') return mods.adsOnboardingWizard;
  if (wizardId === 'byok') return mods.byokWizard;
  return mods.wizardById[wizardId];
}

interface WindowPlan {
  win: TutorialShotWindow;
  /** Real navigable route ('' when the wizard/step does not exist). */
  route: string;
  wizard: any | undefined;
  stepIndex: number;
  stepTitle: string;
  /** Set when the window cannot be captured as registered. */
  note?: string;
}

/**
 * Resolve every registered window to its real route + step index, mirroring
 * each route handler's logic:
 *  - generic /admin/wizard/:id filters steps with filterWizardSteps over
 *    { ...getBrand(), ...getWizardProgress(userId, wizardId) } (the exact
 *    wizardRenderData() shape from index.ts) — the index in THAT filtered
 *    list is the ?step=N the server renders;
 *  - dedicated routes (onboarding/ads/byok) use wizard.steps unfiltered.
 */
function planWindows(mods: PanelModules, adminId: number): WindowPlan[] {
  const plans: WindowPlan[] = [];
  for (const win of TUTORIAL_SHOT_WINDOWS) {
    const wizard = resolveWizard(mods, win.wizardId);
    if (!wizard) {
      plans.push({ win, route: '', wizard: undefined, stepIndex: -1, stepTitle: win.stepId, note: `wizard ${win.wizardId} not found in the registry` });
      continue;
    }
    const dedicated = win.wizardId === 'onboarding' || win.wizardId === 'ads-onboarding' || win.wizardId === 'byok';
    const data = dedicated
      ? mods.getWizardProgress(adminId, win.wizardId)
      : { ...mods.getBrand(), ...mods.getWizardProgress(adminId, win.wizardId) };
    const steps = dedicated ? wizard.steps : mods.filterWizardSteps(wizard.steps, data);
    const stepIndex = steps.findIndex((s: any) => s.id === win.stepId);
    if (stepIndex < 0) {
      plans.push({ win, route: '', wizard, stepIndex: -1, stepTitle: win.stepId, note: `step ${win.stepId} not found in wizard ${win.wizardId} (not visible with the seeded state)` });
      continue;
    }
    plans.push({ win, route: `${routeBaseFor(win.wizardId)}?step=${stepIndex}`, wizard, stepIndex, stepTitle: steps[stepIndex].title ?? win.stepId });
  }
  return plans;
}

async function login(): Promise<string> {
  const token = speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
  const res = await fetch(`${BASE_URL}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: SHOTS_USER.user, password: SHOTS_USER.pass, token }),
    redirect: 'manual',
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/session=([^;]+)/);
  if (!match) throw new Error('login did not return a session cookie');
  return match[1];
}

/**
 * Prepare a deterministic browser context: real session cookie, CW-200 scroll
 * neutralization, and the two racy async UI fetches aborted (cookie banner
 * fill + tour auto-start probe). Aborting the tour probe mirrors a dismissed
 * tour: the overlay would otherwise cover the wizard and scroll the page.
 */
async function newShotContext(browser: Browser, session: string): Promise<BrowserContext> {
  // colorScheme pinned to 'light': the server renders data-theme="light" and
  // the client only flips via localStorage/system preference. Pinning the
  // system preference makes the theme resolution deterministic across
  // environments (headless shells disagree on their default color scheme).
  const context = await browser.newContext({ viewport: SHOT_VIEWPORT, deviceScaleFactor: 1, colorScheme: 'light' });
  await context.addInitScript(() => {
    Element.prototype.scrollIntoView = function () {};
    window.scrollTo = function () {};
  });
  await context.route('**/api/cookie-banner', (route) => route.abort());
  await context.route('**/admin/api/tour/completed', (route) => route.abort());
  await context.addCookies([{ name: 'session', value: session, url: BASE_URL }]);
  return context;
}

/**
 * Navigate one window for real and return its normalized HTML + PNG, or a
 * reason string when the window cannot be captured. Opens the embedded
 * tutorial <details> with a real summary click so the shot shows the guide
 * expanded, like an operator following the tutorial.
 */
async function shootWindow(context: BrowserContext, plan: WindowPlan): Promise<{ html: string; png: Buffer } | { skip: string }> {
  const page: Page = await context.newPage();
  try {
    const resp = await page.goto(`${BASE_URL}${plan.route}`, { waitUntil: 'networkidle' });
    if (!resp) return { skip: 'navigation returned no response' };
    if (!resp.ok()) return { skip: `route ${plan.route} answered HTTP ${resp.status()}` };
    await page.addStyleTag({ content: KILL_CSS });
    await page.evaluate(() => (document as unknown as { fonts: FontFaceSet }).fonts.ready);
    await page.waitForTimeout(400); // settle de layout post-fuentes (visual-regression)
    const tutorialCount = await page.evaluate(() => document.querySelectorAll('details.credential-tutorial').length);
    if (tutorialCount === 0) return { skip: 'no embedded tutorial panel (details.credential-tutorial) on the real page' };
    await page.evaluate(() => {
      document.querySelectorAll('details.credential-tutorial').forEach((d) => {
        const details = d as HTMLDetailsElement;
        if (!details.open) details.querySelector('summary')?.click();
        if (!details.open) details.open = true;
      });
    });
    await page.waitForTimeout(300); // settle del <details> abierto
    const html = normalizeShotHtml(await page.content());
    const png = await page.screenshot({ fullPage: true, type: 'png' });
    return { html, png };
  } catch (err: any) {
    return { skip: err?.message || String(err) };
  } finally {
    await page.close().catch(() => {});
  }
}

async function main() {
  const shotsDir = resolve(PANEL_ROOT, SHOTS_DIR_REL);
  await mkdir(shotsDir, { recursive: true });

  // The temp DB path must be set before ANY panel module is imported.
  process.env.DATABASE_PATH = TEST_DB_PATH;
  process.env.NODE_ENV = 'test';

  const manifest: TutorialShotsManifest = loadTutorialShotsManifest() ?? {
    generatedAt: '',
    viewport: { width: SHOT_VIEWPORT.width, height: SHOT_VIEWPORT.height },
    entries: [],
  };
  const byKey = new Map(manifest.entries.map((e) => [e.key, e]));

  // 1. Fresh migrated temp DB (stable seeded state: defaults everywhere).
  // PANEL_URL must be set for migrate too: it seeds the panel_url app_setting,
  // which later overrides config.panelUrl on the server (dotenv would
  // otherwise load the production .env value into the captures).
  const migrate = Bun.spawn(['bun', 'run', 'scripts/migrate.ts'], {
    cwd: PANEL_ROOT,
    env: { ...process.env, DATABASE_PATH: TEST_DB_PATH, NODE_ENV: 'test', PORT: String(CAPTURE_PORT), PANEL_URL: BASE_URL },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const migrateOut = await new Response(migrate.stdout).text();
  const migrateErr = await new Response(migrate.stderr).text();
  const migrateCode = await migrate.exited;
  if (migrateCode !== 0) {
    console.error(`[migrate] failed (${migrateCode})\n${migrateOut}\n${migrateErr}`);
    process.exit(1);
  }

  // 2. Real admin user with a known TOTP secret (login through the real form).
  // createUser stamps tenant_id=DEFAULT_TENANT_ID, which makes
  // buildTenantContext() treat the user as a non-owner tenant user and the
  // owner-only /admin/onboarding wizard answers 403. The installation owner
  // is an admin WITHOUT tenant — clear it like the seed user would have it.
  const mods = await loadPanelModules();
  let admin: any;
  try {
    admin = await mods.createUser(SHOTS_USER.user, SHOTS_USER.pass, 'admin', undefined, true);
  } catch {
    admin = mods.db.prepare('SELECT * FROM users WHERE username = ?').get(SHOTS_USER.user);
    if (!admin) throw new Error(`could not create/find the ${SHOTS_USER.user} admin user`);
  }
  mods.db.prepare('UPDATE users SET totp_secret = ?, tenant_id = NULL WHERE id = ?').run(TOTP_SECRET, admin.id);
  admin.tenant_id = null;

  const plans = planWindows(mods, admin.id);
  const targets = FLAG_WINDOW ? plans.filter((p) => p.win.key === FLAG_WINDOW) : plans;
  if (FLAG_WINDOW && targets.length === 0) {
    console.error(`❌ window ${FLAG_WINDOW} not found in TUTORIAL_SHOT_WINDOWS`);
    process.exit(1);
  }

  // 3. Spawn the REAL panel server on the temp DB (never the production one).
  console.log(`Levantando servidor de captura en ${BASE_URL} con DB ${TEST_DB_PATH}…`);
  const server = Bun.spawn(['bun', 'run', 'src/index.ts'], {
    cwd: PANEL_ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(CAPTURE_PORT),
      PANEL_URL: BASE_URL,
      DATABASE_PATH: TEST_DB_PATH,
      SESSION_SECRET: 'tutorial-shots-session-secret-32chars!!',
      PANEL_ENCRYPTION_KEY: 'tutorial-shots-key-32-chars-long-ok!',
      OLLAMA_URL: 'http://localhost:1',
      TUTORIAL_SHOTS_CAPTURE: '1',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  pipeStream(server.stdout, 'server');
  pipeStream(server.stderr, 'server-err');

  const cleanupDb = () => {
    for (const suffix of ['', '-shm', '-wal']) {
      try {
        rmSync(TEST_DB_PATH + suffix, { force: true });
      } catch {}
    }
    // The server startup backs the temp DB up into database/backups/; those
    // stray copies belong to the capture too.
    try {
      const backupsDir = resolve(PANEL_ROOT, 'database/backups');
      for (const f of readdirSync(backupsDir)) {
        if (f.startsWith('tutorial-shots-')) rmSync(resolve(backupsDir, f), { force: true });
      }
    } catch {}
  };

  let browser: Browser | null = null;
  let exitCode = 0;
  try {
    if (!(await waitForServer())) throw new Error('el servidor de captura no arrancó');
    const session = await login();
    browser = await chromium.launch();

    if (FLAG_CHECK) {
      exitCode = await runCheck(browser, session, byKey, plans);
    } else {
      await runCapture(browser, session, byKey, targets, plans);
    }
  } catch (err: any) {
    console.error('capture fatal:', err?.message || err);
    exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill('SIGKILL');
    await sleep(500);
    // bun run wraps src/index.ts in a child: sweep anything still bound to
    // the capture port so no stray server survives the script.
    try {
      const { execSync } = await import('child_process');
      const out = execSync(`ss -tlnp 'sport = :${CAPTURE_PORT}' 2>/dev/null || true`, { encoding: 'utf-8' });
      for (const m of out.match(/pid=(\d+)/g) || []) {
        try { process.kill(parseInt(m.replace('pid=', ''), 10), 'SIGKILL'); } catch {}
      }
    } catch {}
    cleanupDb();
  }
  process.exit(exitCode);
}

async function runCapture(browser: Browser, session: string, byKey: Map<string, TutorialShotEntry>, targets: WindowPlan[], plans: WindowPlan[]): Promise<void> {
  const context = await newShotContext(browser, session);
  const targetKeys = new Set(targets.map((p) => p.win.key));
  let captured = 0;
  const unroutable: WindowPlan[] = [];

  try {
    for (const plan of plans) {
      const existing = byKey.get(plan.win.key);
      const missing = !existing || existing.status !== 'captured' || !existsSync(resolve(PANEL_ROOT, existing.shot));
      const wantsCapture = targetKeys.has(plan.win.key) &&
        (FLAG_WINDOW || FLAG_UPDATE ? true : CAPTURE_NOW.includes(plan.win.key) && missing);

      if (plan.note) {
        // Registered wizard/route does not exist: keep it pending with a
        // manifest note — never invent a capture. A previously captured
        // entry is kept (stale real capture beats no capture).
        if (existing && existing.status === 'captured') {
          console.warn(`⚠️  ${plan.win.key}: ${plan.note} — keeping the existing capture`);
          continue;
        }
        unroutable.push(plan);
        byKey.set(plan.win.key, {
          key: plan.win.key,
          wizardId: plan.win.wizardId,
          stepId: plan.win.stepId,
          tutorialId: plan.win.tutorialId,
          status: 'pending',
          shot: '',
          shot_sha256: '',
          src_hash: '',
          updated_ts: '',
          route: '',
          note: plan.note,
          alt: existing?.alt ?? `Ventana real del paso «${plan.win.stepId}» del wizard ${plan.win.wizardId} en el panel.`,
        });
        console.warn(`⚠️  ${plan.win.key}: ${plan.note} — stays pending`);
        continue;
      }

      if (!wantsCapture) {
        // Not a capture target: keep the entry but refresh its route so the
        // manifest always documents the real navigable route.
        if (existing) {
          if (plan.route) existing.route = plan.route;
          delete existing.note;
        } else {
          byKey.set(plan.win.key, {
            key: plan.win.key,
            wizardId: plan.win.wizardId,
            stepId: plan.win.stepId,
            tutorialId: plan.win.tutorialId,
            status: 'pending',
            shot: '',
            shot_sha256: '',
            src_hash: '',
            updated_ts: '',
            route: plan.route,
            alt: `Ventana real del paso «${plan.stepTitle}» del wizard ${plan.wizard.title} en el panel.`,
          });
        }
        continue;
      }

      const shot = await shootWindow(context, plan);
      if ('skip' in shot) {
        byKey.set(plan.win.key, {
          key: plan.win.key,
          wizardId: plan.win.wizardId,
          stepId: plan.win.stepId,
          tutorialId: plan.win.tutorialId,
          status: 'pending',
          shot: '',
          shot_sha256: '',
          src_hash: '',
          updated_ts: '',
          route: plan.route,
          note: shot.skip,
          alt: `Ventana real del paso «${plan.stepTitle}» del wizard ${plan.wizard.title} en el panel.`,
        });
        console.warn(`⚠️  ${plan.win.key}: ${shot.skip} — stays pending`);
        continue;
      }

      const file = `${plan.win.wizardId}-${plan.win.stepId}.png`;
      const rel = `${SHOTS_DIR_REL}/${file}`;
      await writeFile(resolve(PANEL_ROOT, rel), shot.png);
      const entry: TutorialShotEntry = {
        key: plan.win.key,
        wizardId: plan.win.wizardId,
        stepId: plan.win.stepId,
        tutorialId: plan.win.tutorialId,
        status: 'captured',
        shot: rel,
        shot_sha256: sha256Buffer(shot.png),
        src_hash: tutorialShotHtmlHash(shot.html),
        updated_ts: new Date().toISOString(),
        route: plan.route,
        alt: `Ventana real del paso «${plan.stepTitle}» del wizard ${plan.wizard.title} en el panel.`,
      };
      byKey.set(plan.win.key, entry);
      captured += 1;
      console.log(`📸 ${plan.win.key} → ${rel} (${plan.route}, sha256 ${entry.shot_sha256.slice(0, 8)}…)`);
    }
  } finally {
    await context.close().catch(() => {});
  }

  const entries = TUTORIAL_SHOT_WINDOWS.map((w) => byKey.get(w.key)).filter((e): e is TutorialShotEntry => Boolean(e));
  const out: TutorialShotsManifest = {
    generatedAt: new Date().toISOString(),
    viewport: { width: SHOT_VIEWPORT.width, height: SHOT_VIEWPORT.height },
    entries,
  };
  await writeFile(resolve(PANEL_ROOT, SHOTS_MANIFEST_REL), JSON.stringify(out, null, 2) + '\n');
  invalidateTutorialShotsManifest();

  const capturedTotal = entries.filter((e) => e.status === 'captured').length;
  const pendingTotal = entries.length - capturedTotal;
  console.log(`\n${captured} captured this run · ${capturedTotal} captured total · ${pendingTotal} pending`);
  if (pendingTotal) console.log(`Pending: ${entries.filter((e) => e.status === 'pending').map((e) => `${e.key}${e.note ? ` (${e.note})` : ''}`).join(', ')}`);
  if (unroutable.length) console.log(`Unroutable windows reported: ${unroutable.map((p) => p.win.key).join(', ')}`);
}

/**
 * --check: strict "UI changed" gate. Re-navigates every captured window
 * WITHOUT writing anything and compares the fresh PNG (pixel diff via
 * src/visual/png-diff.ts, threshold 0.15% like visual-regression) and the
 * normalized HTML hash against the manifest. Exits 1 on drift.
 */
async function runCheck(browser: Browser, session: string, byKey: Map<string, TutorialShotEntry>, plans: WindowPlan[]): Promise<number> {
  const context = await newShotContext(browser, session);
  const results: { key: string; diff: number; srcMatch: boolean; status: string }[] = [];
  let failures = 0;
  try {
    for (const plan of plans) {
      const entry = byKey.get(plan.win.key);
      if (!entry || entry.status !== 'captured') {
        console.warn(`⚠️  ${plan.win.key}: pending — check skipped (warn only)`);
        continue;
      }
      const shot = await shootWindow(context, plan);
      if ('skip' in shot) {
        failures += 1;
        results.push({ key: plan.win.key, diff: 100, srcMatch: false, status: `ERROR: ${shot.skip}` });
        console.log(`❌ ${plan.win.key}: ${shot.skip}`);
        continue;
      }
      const pngPath = resolve(PANEL_ROOT, entry.shot);
      const stored = existsSync(pngPath) ? await readFile(pngPath) : null;
      const diff = stored ? diffPercent(stored, shot.png) : 100;
      const srcMatch = tutorialShotHtmlHash(shot.html) === entry.src_hash;
      const failed = diff > CHECK_DIFF_THRESHOLD || !srcMatch;
      if (failed) failures += 1;
      results.push({ key: plan.win.key, diff: Number(diff.toFixed(3)), srcMatch, status: failed ? 'DRIFT' : 'ok' });
      console.log(`${failed ? '❌' : 'ok'} ${plan.win.key}  diff=${diff.toFixed(3)}%  src_hash=${srcMatch ? 'match' : 'MISMATCH'}`);
    }
  } finally {
    await context.close().catch(() => {});
  }
  console.log(`\n[check] ${results.filter((r) => r.status === 'ok').length}/${results.length} consistent · ${failures} drifted`);
  if (failures > 0) console.error(`[check] UI changed — re-run: bun run tutorial-shots:capture --update`);
  return failures > 0 ? 1 : 0;
}

main().catch((err) => {
  console.error('capture fatal:', err?.message || err);
  process.exit(1);
});
