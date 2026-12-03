/**
 * capture-screenshots.ts - Captures documentation screenshots with Playwright
 * and builds docs/screenshots/INDEX.md.
 *
 * Two capture modes:
 * - Public docs area (/docs/*): always attempted, no credentials needed.
 * - Admin panel (/admin/docs* and key screens): only when credentials are
 *   provided via flags or PANEL_ADMIN_* env vars. The panel login enforces
 *   TOTP 2FA; if no TOTP secret is available the admin capture is skipped
 *   with a documented limitation (public-only capture).
 *
 * Playwright is an optional tool: if the package or its browsers are missing
 * this script prints installation instructions instead of installing anything.
 *
 * Usage:
 *   bun scripts/capture-screenshots.ts [--url <base>] [--user <u>] [--password <p>]
 *     [--totp-secret <base32>] [--out <dir>] [--public-only]
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'fs';
import { resolve } from 'path';

const HELP = `
capture-screenshots.ts — Captura screenshots de la documentación con Playwright.

Uso:
  bun scripts/capture-screenshots.ts [--url <base>] [--user <u>] [--password <p>]
      [--totp-secret <base32>] [--out <dir>] [--public-only]

Opciones:
  --url <base>          URL del panel (por defecto: PANEL_URL o http://localhost:4322).
                        El servidor debe estar corriendo (bun run dev).
  --user <usuario>      Usuario admin (o PANEL_ADMIN_USER).
  --password <clave>    Contraseña (o PANEL_ADMIN_PASSWORD).
  --totp-secret <s>     Secret TOTP base32 para el 2FA (o PANEL_ADMIN_TOTP_SECRET).
  --out <dir>           Directorio de salida (por defecto: docs/screenshots).
  --public-only         Salta el login y captura solo el área pública /docs/*.
  -h, --help            Muestra esta ayuda.

Notas:
  - Si Playwright no está instalado, el script NO instala nada: muestra cómo hacerlo.
  - Sin credenciales válidas solo se capturan las pantallas públicas /docs/*.
  - El login del panel exige 2FA (TOTP); sin --totp-secret no se puede capturar /admin.
  - Regenera docs/screenshots/INDEX.md al final.
`;

interface Args {
  url: string;
  user: string | null;
  password: string | null;
  totpSecret: string | null;
  outDir: string;
  publicOnly: boolean;
}

function parseArgs(argv: string[]): Args | 'help' {
  if (argv.includes('-h') || argv.includes('--help')) return 'help';
  const flag = (name: string): string | null => {
    const i = argv.indexOf(name);
    return i !== -1 && argv[i + 1] ? argv[i + 1] : null;
  };
  return {
    url: (flag('--url') || process.env.PANEL_URL || 'http://localhost:4322').replace('localhost', '127.0.0.1'),
    user: flag('--user') || process.env.PANEL_ADMIN_USER || null,
    password: flag('--password') || process.env.PANEL_ADMIN_PASSWORD || null,
    totpSecret: flag('--totp-secret') || process.env.PANEL_ADMIN_TOTP_SECRET || null,
    outDir: resolve(flag('--out') || resolve(import.meta.dir, '../docs/screenshots')),
    publicOnly: argv.includes('--public-only'),
  };
}

interface Target {
  path: string;
  name: string;
}

/** Public documentation pages (no auth required). */
const PUBLIC_TARGETS: Target[] = [
  { path: '/docs/', name: 'docs-home' },
  { path: '/docs/guides/GETTING_STARTED.md', name: 'docs-getting-started' },
  { path: '/docs/guides/LLM_SETUP.md', name: 'docs-llm-setup' },
  { path: '/docs/guides/LOGIN_AND_2FA.md', name: 'docs-login-2fa' },
  { path: '/docs/reference/ROUTE_MAP.md', name: 'docs-route-map' },
  { path: '/docs/search?q=llm', name: 'docs-search' },
];

/** Admin screens relevant for documentation (auth required). */
const ADMIN_TARGETS: Target[] = [
  { path: '/admin/docs', name: 'panel-docs-center' },
  { path: '/admin/docs/guides/GETTING_STARTED.md', name: 'panel-docs-page' },
  { path: '/admin/docs/search?q=llm', name: 'panel-docs-search' },
];

async function serverReachable(base: string): Promise<boolean> {
  try {
    const res = await fetch(`${base}/docs/`, { signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed === 'help') {
    console.log(HELP);
    return;
  }
  const args = parsed;

  // Playwright is optional: detect absence and instruct, never auto-install.
  let chromium: typeof import('playwright').chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    console.error('❌ Playwright no está instalado en este proyecto.');
    console.error('   Para instalarlo (opcional, requerido solo para este script):');
    console.error('     bun add -d playwright');
    console.error('     bunx playwright install chromium');
    process.exit(1);
  }

  if (!(await serverReachable(args.url))) {
    console.error(`❌ No se alcanza el servidor en ${args.url}`);
    console.error('   Levantalo primero (bun run dev) o pasá otra URL con --url.');
    process.exit(1);
  }
  console.log(`✅ Servidor disponible en ${args.url}`);

  mkdirSync(args.outDir, { recursive: true });
  const captured: Array<{ file: string; source: string; at: string }> = [];
  let loginNote = 'Sin login: solo captura pública (/docs/*).';

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  }).catch((err: any) => {
    console.error('❌ No se pudo lanzar Chromium. Probablemente falten los browsers:');
    console.error('   bunx playwright install chromium');
    console.error(`   Detalle: ${err.message}`);
    process.exit(1);
  });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  async function capture(target: Target) {
    await page.goto(`${args.url}${target.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle').catch(() => {});
    const filePath = resolve(args.outDir, `${target.name}.png`);
    await page.screenshot({ path: filePath, fullPage: true });
    captured.push({ file: `${target.name}.png`, source: target.path, at: new Date().toISOString() });
    console.log(`📸 ${target.name}.png ← ${target.path}`);
  }

  try {
    let canAdmin = false;
    if (!args.publicOnly && args.user && args.password) {
      canAdmin = await tryLogin(context, args);
      if (!canAdmin) {
        console.warn('⚠️  Login fallido; se continúa con captura pública únicamente.');
      }
    } else if (!args.publicOnly) {
      console.warn('⚠️  Sin credenciales (--user/--password o PANEL_ADMIN_*): se captura solo /docs/*.');
      if (!args.totpSecret) {
        console.warn('   Nota: el login del panel exige 2FA TOTP; pasá --totp-secret para capturar /admin.');
      }
    }

    for (const t of PUBLIC_TARGETS) await capture(t);    if (canAdmin) {
      for (const t of ADMIN_TARGETS) await capture(t);
      loginNote = `Login OK como "${args.user}" (2FA TOTP).`;
    } else {
      loginNote =
        'Limitación: login con 2FA no disponible (sin credenciales/TOTP); solo pantallas públicas /docs/*.';
    }
  } catch (err: any) {
    console.error(`❌ Error durante la captura: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }

  writeIndex(args.outDir, captured, loginNote, args.url);
  console.log(`✅ Índice generado: ${resolve(args.outDir, 'INDEX.md')} (${captured.length} capturas).`);
}

/**
 * Attempt TOTP login; returns true on success.
 *
 * The POST is done with native fetch and the session cookies are injected into
 * the browser context: submitting the form from Chromium can fail with
 * net::ERR_FAILED on the 302 navigation in some environments.
 */
async function tryLogin(context: import('playwright').BrowserContext, args: Args): Promise<boolean> {
  const { default: speakeasy } = await import('speakeasy');
  const token = args.totpSecret
    ? speakeasy.totp({ secret: args.totpSecret, encoding: 'base32' })
    : '';
  const body = new URLSearchParams({ username: args.user!, password: args.password!, token });
  const resp = await fetch(`${args.url}/admin/login`, {
    method: 'POST',
    body,
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    signal: AbortSignal.timeout(20000),
  });
  const location = resp.headers.get('location') || '';
  const ok = resp.status >= 300 && resp.status < 400 && location.includes('/admin') &&
    !location.includes('/admin/login') && !location.includes('/admin/setup-2fa');
  if (!ok) return false;

  const rawCookies = typeof resp.headers.getSetCookie === 'function' ? resp.headers.getSetCookie() : [];
  const host = new URL(args.url).hostname;
  await context.addCookies(
    rawCookies.map((c) => {
      const [pair, ...attrs] = c.split('; ');
      const eq = pair.indexOf('=');
      const cookie: import('playwright').Cookie = {
        name: pair.slice(0, eq),
        value: pair.slice(eq + 1),
        domain: host,
        path: '/',
        expires: -1,
        httpOnly: false,
        secure: false,
        sameSite: 'Lax',
      };
      for (const a of attrs) {
        const [k, v] = a.split('=');
        if (k.toLowerCase() === 'path' && v) cookie.path = v;
        if (k.toLowerCase() === 'max-age' && v) cookie.expires = Date.now() / 1000 + Number(v);
        if (k.toLowerCase() === 'expires' && v) cookie.expires = Date.parse(v) / 1000;
      }
      return cookie;
    })
  );
  console.log(`✅ Login exitoso como ${args.user}`);
  return true;
}

/** Write docs/screenshots/INDEX.md listing every PNG in the directory. */
function writeIndex(outDir: string, captured: Array<{ file: string; source: string; at: string }>, note: string, baseUrl: string) {
  const onDisk = readdirSync(outDir)
    .filter((f) => f.endsWith('.png'))
    .sort()
    .map((f) => {
      let at = '';
      try {
        at = statSync(resolve(outDir, f)).mtime.toISOString();
      } catch {
        /* ignore */
      }
      return { file: f, at };
    });

  const sourceByFile = new Map(captured.map((c) => [c.file, c.source]));
  const lines: string[] = [
    '# Screenshots de documentación',
    '',
    '> ⚠️ **ARCHIVO GENERADO** — Se regenera con `bun scripts/capture-screenshots.ts`.',
    `> Servidor: ${baseUrl}.`,
    '',
    `Estado de la captura: ${note}`,
    '',
    '| Archivo | Fuente | Última modificación |',
    '|---|---|---|',
    ...onDisk.map(({ file, at }) => {
      const src = sourceByFile.get(file) || '—';
      return `| \`${file}\` | ${src} | ${at} |`;
    }),
    '',
  ];
  writeFileSync(resolve(outDir, 'INDEX.md'), lines.join('\n'));
}

main().catch((err) => {
  console.error('❌ Error inesperado:', err.message);
  process.exit(1);
});
