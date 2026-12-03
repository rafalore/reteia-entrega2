/**
 * visual-regression.ts — Regresión visual de las rutas públicas clave.
 *
 * Cierra la dimensión "estética visual" del skill de test: captura las
 * pantallas principales con Playwright y compara pixel a pixel contra
 * un baseline versionado (test-visual-baselines/). Un cambio de look
 * intencional se promueve con --update.
 *
 *   bun run scripts/visual-regression.ts            # compare (CI gate)
 *   bun run scripts/visual-regression.ts --update   # (re)write baselines
 *
 * Umbral: >0.15% de píxeles distintos (con tolerancia de canal) = regresión.
 * El diff usa src/visual/png-diff.ts (decoder propio: napi-rs/canvas 1.0.3
 * tiene roto Image.src+drawImage — pinta en blanco).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { chromium, type Browser } from 'playwright';
import { spawn, type ChildProcess } from 'child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import speakeasy from 'speakeasy';
import { diffPercent } from '../src/visual/png-diff';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PANEL_ROOT = resolve(__dirname, '..');

const UPDATE = process.argv.includes('--update');
const TEST_PORT = process.env.TEST_PORT ? parseInt(process.env.TEST_PORT, 10) : 54326;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const TEST_DB_PATH = resolve(__dirname, `../database/visual-regression-${Date.now()}.db`);
const BASELINES_DIR = resolve(PANEL_ROOT, 'test-visual-baselines');
const THRESHOLD = 0.15; // % de píxeles distintos

interface Shot {
  name: string;
  path: string;
  width: number;
  height: number;
  fullPage?: boolean;
  /** Selectores extra a ocultar (contenido volátil, p.ej. fecha del hero). */
  hide?: string;
  /** Requiere sesión autenticada (contexto con cookie). */
  auth?: boolean;
}

/**
 * Rutas públicas estables: landing, login, docs + responsive móvil.
 * Las home son autenticadas (ver seed en startPanel) y capturan el módulo
 * CW-138 con el flag ON sembrado: cards + chat. El hero se oculta: el saludo
 * depende de la hora y la fecha del día (imposible de reproducir entre días).
 */
const SHOTS: Shot[] = [
  { name: 'landing-desktop', path: '/', width: 1440, height: 900, fullPage: true },
  { name: 'landing-mobile', path: '/', width: 390, height: 844 },
  { name: 'login-desktop', path: '/admin', width: 1440, height: 900 },
  { name: 'docs-desktop', path: '/docs', width: 1440, height: 900 },
  // El banner de cookies se llena con fetch async a /api/cookie-banner: race → se oculta siempre.
  // El hero (.home-hero) saluda con fecha/hora del día: no reproducible entre días → se oculta.
  { name: 'home-desktop', path: '/admin/home', width: 1440, height: 900, hide: '.home-hero,#tour-overlay,#reteia-cookie-banner', auth: true },
  { name: 'home-mobile', path: '/admin/home', width: 390, height: 844, hide: '.home-hero,#tour-overlay,#reteia-cookie-banner', auth: true },
  // GNORM N41: admin table pages (shared table markup) before/after the views.ts table dedup.
  { name: 'campaigns-desktop', path: '/admin/campaigns', width: 1440, height: 900, hide: '#tour-overlay,#reteia-cookie-banner', auth: true },
  { name: 'publications-desktop', path: '/admin/publications', width: 1440, height: 900, hide: '#tour-overlay,#reteia-cookie-banner', auth: true },
  { name: 'review-desktop', path: '/admin/review', width: 1440, height: 900, hide: '#tour-overlay,#reteia-cookie-banner', auth: true },
];

const VISUAL_ADMIN = { user: 'visual.admin', pass: 'VisualPass123!' };
const TOTP_SECRET = 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD';

function sleep(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}

async function waitForServer(url: string, timeoutMs = 20000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {}
    await sleep(300);
  }
  return false;
}

let panelProcess: ChildProcess | null = null;

function seedEnv() {
  return {
    ...process.env,
    DATABASE_PATH: TEST_DB_PATH,
    PANEL_ENCRYPTION_KEY: 'visual-regression-key-32-chars-long-ok!',
  };
}

async function runBunScript(scriptBody: string): Promise<string> {
  const scriptPath = TEST_DB_PATH + '-seed.ts';
  writeFileSync(scriptPath, scriptBody);
  const child = spawn('bun', ['run', scriptPath], { cwd: PANEL_ROOT, env: seedEnv(), stdio: 'pipe' });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const code = await new Promise<number>((resolve) => child.on('exit', resolve));
  try { unlinkSync(scriptPath); } catch {}
  if (code !== 0) throw new Error(`bun script failed (${code}): ${err}`);
  return out;
}

/**
 * @summary Admin visual + flag home_agentico ON, sembrados antes del arranque
 *   (la caché de feature_overrides carga por proceso). El home se captura
 *   autenticado: sin sesión requireAuth redirige a /admin/login y el shot
 *   sería inútil.
 */
async function seedVisualUser(): Promise<void> {
  await new Promise<void>((res, rej) => {
    const create = spawn('bun', ['run', 'scripts/create-admin.ts', VISUAL_ADMIN.user, VISUAL_ADMIN.pass, 'admin'], {
      cwd: PANEL_ROOT,
      env: seedEnv(),
      stdio: 'pipe',
    });
    create.on('exit', code => code === 0 ? res() : rej(new Error(`create-admin failed: ${code}`)));
  });
  await runBunScript(`
    import { Database } from 'bun:sqlite';
    const db = new Database('${TEST_DB_PATH}');
    db.prepare("UPDATE users SET totp_secret = ? WHERE username = ?").run('${TOTP_SECRET}', '${VISUAL_ADMIN.user}');
    db.prepare("INSERT OR REPLACE INTO feature_overrides (tenant_id, feature, enabled) VALUES ('', 'home_agentico', 1)").run();
    console.log('seeded');
  `);
}

async function apiLogin(): Promise<string> {
  const token = speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
  const res = await fetch(`${BASE_URL}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: VISUAL_ADMIN.user, password: VISUAL_ADMIN.pass, token }),
    redirect: 'manual',
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/session=[^;]+/);
  if (!match) throw new Error('login visual no devolvió cookie de sesión');
  return match[0].slice('session='.length);
}

async function startPanel(): Promise<void> {
  const env = {
    ...process.env,
    DATABASE_PATH: TEST_DB_PATH,
    NODE_ENV: 'test',
    PORT: String(TEST_PORT),
    PANEL_URL: BASE_URL,
    SESSION_SECRET: 'visual-regression-session-secret-at-least-32',
    PANEL_ENCRYPTION_KEY: 'visual-regression-key-32-chars-long-ok!',
    OLLAMA_URL: 'http://localhost:1',
  };

  const migrate = spawn('bun', ['run', 'scripts/migrate.ts'], { cwd: PANEL_ROOT, env, stdio: 'pipe' });
  await new Promise<void>((res, rej) => {
    migrate.on('exit', code => code === 0 ? res() : rej(new Error(`Migrate failed: ${code}`)));
  });
  await seedVisualUser();

  panelProcess = spawn('bun', ['run', 'src/index.ts'], { cwd: PANEL_ROOT, env, stdio: 'pipe' });
  const ready = await waitForServer(`${BASE_URL}/health`);
  if (!ready) {
    panelProcess.kill('SIGKILL');
    throw new Error('Panel no arrancó para regresión visual');
  }
}

function stopPanel(): void {
  if (panelProcess) {
    panelProcess.kill('SIGKILL');
    panelProcess = null;
  }
  try { unlinkSync(TEST_DB_PATH); } catch {}
}

async function main(): Promise<void> {
  mkdirSync(BASELINES_DIR, { recursive: true });
  await startPanel();

  let browser: Browser | null = null;
  const results: { name: string; diff: number; status: string }[] = [];
  let failures = 0;

  try {
    browser = await chromium.launch();
    // Dos contextos: las rutas públicas se capturan sin sesión (con cookie
    // la landing y el login cambian: /admin redirige al panel autenticado);
    // las home van en un contexto con la sesión del admin visual.
    const publicContext = await browser.newContext({ deviceScaleFactor: 1 });
    const homeContext = await browser.newContext({ deviceScaleFactor: 1 });
    // Determinismo: el tour de producto (tour.js) auto-inicia en cada carga y
    // scrollea la página hacia el paso activo vía scrollIntoView, aunque su
    // overlay (#tour-overlay) esté oculto por CSS. En viewport angosto eso
    // desplaza la primera card del home fuera del shot (diff ~26% intermitente
    // en home-mobile: la card "Resumen de hoy" parecía ausente pero siempre
    // estuvo en el HTML). Para las capturas el scroll del tour es ruido: se
    // neutraliza en ambos contextos (CW-200).
    const noScroll = () => {
      Element.prototype.scrollIntoView = function () {};
      window.scrollTo = function () {};
    };
    await publicContext.addInitScript(noScroll);
    await homeContext.addInitScript(noScroll);
    const sessionToken = await apiLogin();
    await homeContext.addCookies([{ name: 'session', value: sessionToken, url: BASE_URL }]);

    for (const shot of SHOTS) {
      const context = shot.auth ? homeContext : publicContext;
      const page = await context.newPage();
      await page.setViewportSize({ width: shot.width, height: shot.height });
      await page.goto(`${BASE_URL}${shot.path}`, { waitUntil: 'networkidle' });
      // Determinismo: matar animaciones/transiciones y esperar fuentes. El
      // canvas de partículas ([data-cw-particles]) se oculta: es decorativo
      // y posiciona partículas con Math.random() por carga (imposible de
      // reproducir entre corridas). shot.hide extra oculta contenido volátil
      // del propio shot (fecha/hora del hero del home).
      const hide = shot.hide ? `${shot.hide.split(',').join('{display:none!important;}')}{display:none!important;}` : '';
      await page.addStyleTag({ content: `*,*::before,*::after{animation:none!important;transition:none!important;}canvas[data-cw-particles]{display:none!important;}${hide}` });
      await page.evaluate(() => (document as unknown as { fonts: FontFaceSet }).fonts.ready);
      await page.waitForTimeout(400); // settle de layout post-fuentes
      const png = await page.screenshot({ fullPage: shot.fullPage ?? false, type: 'png' });
      await page.close().catch(() => {});
      const baselinePath = resolve(BASELINES_DIR, `${shot.name}.png`);

      if (UPDATE || !existsSync(baselinePath)) {
        writeFileSync(baselinePath, png);
        results.push({ name: shot.name, diff: 0, status: 'baseline-written' });
        continue;
      }

      const diff = diffPercent(readFileSync(baselinePath), png);
      const failed = diff > THRESHOLD;
      if (failed) {
        failures++;
        // Guardar el actual para inspección: sin esto un flake es indistinguible
        // de una regresión real hasta re-correr a ciegas.
        writeFileSync(resolve(BASELINES_DIR, `.actual-${shot.name}.png`), png);
      }
      results.push({ name: shot.name, diff: Number(diff.toFixed(3)), status: failed ? 'REGRESSION' : 'pass' });
    }
  } finally {
    if (browser) await browser.close();
    stopPanel();
  }

  console.log('[visual-regression] modo:', UPDATE ? 'UPDATE (baselines reescritos)' : 'COMPARE');
  for (const r of results) {
    console.log(`  ${r.status === 'REGRESSION' ? 'FAIL' : 'ok'}  ${r.name}  diff=${r.diff}%`);
  }
  if (!UPDATE && failures > 0) {
    console.error(`[visual-regression] ${failures} regresión(es) visual(es) > ${THRESHOLD}% — corregí o corrí con --update si el cambio es intencional`);
    process.exit(1);
  }
  console.log('[visual-regression] sin regresiones visuales');
}

main().catch(err => {
  stopPanel();
  console.error('[visual-regression] error:', err.message || err);
  process.exit(1);
});
