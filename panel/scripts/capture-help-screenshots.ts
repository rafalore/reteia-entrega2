import { chromium, type Page, type BrowserContext } from 'playwright';
import speakeasy from 'speakeasy';
import { mkdir, rm } from 'fs/promises';
import { resolve } from 'path';

const baseUrl = (process.env.PANEL_URL || 'http://localhost:4322').replace('localhost', '127.0.0.1');
const outDir = resolve(process.cwd(), 'docs', 'screenshots');

interface Creds {
  username: string;
  password: string;
  totpSecret: string;
}

const adminCreds: Creds = {
  username: process.env.PANEL_ADMIN_USER || 'helpadmin',
  password: process.env.PANEL_ADMIN_PASSWORD || 'ComwayHelp2026!',
  // Secret conocido configurado previamente en scripts/set-helpadmin-2fa.ts
  totpSecret: process.env.PANEL_ADMIN_TOTP_SECRET || 'JBSWY3DPEHPK3PXP',
};

// /admin/settings/llm es requireOwner (solo el dueño, user id=1). Requiere las
// credenciales del owner vía env; si no están, ese target se saltea con aviso.
const ownerCreds: Creds | null =
  process.env.PANEL_OWNER_USER && process.env.PANEL_OWNER_PASSWORD && process.env.PANEL_OWNER_TOTP_SECRET
    ? {
        username: process.env.PANEL_OWNER_USER,
        password: process.env.PANEL_OWNER_PASSWORD,
        totpSecret: process.env.PANEL_OWNER_TOTP_SECRET,
      }
    : null;

const targets: { path: string; name: string; waitFor?: string; owner?: boolean }[] = [
  { path: '/admin', name: 'dashboard' },
  { path: '/admin/help', name: 'help' },
  { path: '/admin/settings', name: 'settings' },
  { path: '/admin/community', name: 'community' },
  { path: '/admin/generate', name: 'generate' },
  { path: '/admin/review', name: 'review' },
  { path: '/admin/deploy', name: 'deploy' },
  { path: '/admin/users', name: 'users' },
  { path: '/admin/brand', name: 'brand' },
  { path: '/admin/image-configs', name: 'image-configs' },
  { path: '/admin/video-configs', name: 'video-configs' },
  { path: '/admin/audio-configs', name: 'audio-configs' },
  { path: '/admin/wizards', name: 'panel-wizards' },
  { path: '/admin/settings/llm', name: 'docs-llm-setup', owner: true },
  { path: '/admin/settings/guardrails', name: 'guardrails-settings' },
  { path: '/admin/phrases-to-avoid', name: 'phrases-to-avoid-settings' },
];

// Editor de prompt (sección "Guardrails de calidad"). El id del prompt es
// dinámico: pasarlo vía PANEL_PROMPT_EDIT_ID (p.ej. el id del system_master).
const promptEditId = process.env.PANEL_PROMPT_EDIT_ID;
if (promptEditId) {
  targets.push({ path: `/admin/prompts/${promptEditId}`, name: 'quality-guardrails-prompt-editor' });
}

async function getCsrfToken(context: BrowserContext): Promise<string | undefined> {
  const cookies = await context.cookies();
  return cookies.find((c) => c.name === 'csrf_token')?.value;
}

async function login(page: Page, context: BrowserContext, creds: Creds): Promise<void> {
  const token = speakeasy.totp({ secret: creds.totpSecret, encoding: 'base32' });

  // Authenticate via HTTP API and inject the session cookie into the browser
  // context. Submitting the form and following the 302 in Chromium fails with
  // net::ERR_FAILED on this server, so the cookie-injection path is used
  // instead (more robust for automation).
  const res = await fetch(`${baseUrl}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: creds.username, password: creds.password, token, website: '' }),
    redirect: 'manual',
  });
  if (res.status !== 302) {
    throw new Error(`Login fallido (${creds.username}). Status HTTP: ${res.status}`);
  }
  const cookies = res.headers.getSetCookie();
  const session = cookies.find((c) => c.startsWith('session='))?.split(';')[0]?.slice('session='.length);
  const csrf = cookies.find((c) => c.startsWith('csrf_token='))?.split(';')[0]?.slice('csrf_token='.length);
  if (!session) throw new Error('Login fallido. El servidor no devolvió cookie de sesión.');
  await context.clearCookies();
  await context.addCookies([
    { name: 'session', value: session, url: baseUrl },
    ...(csrf ? [{ name: 'csrf_token', value: csrf, url: baseUrl }] : []),
  ]);

  await page.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded', timeout: 30000 });

  // First login still pending 2FA setup (secret differs).
  if (page.url().includes('/admin/setup-2fa')) {
    const setupSecret = await page.inputValue('input[name="secret"]');
    if (!setupSecret) throw new Error('No se encontró el secret de 2FA en la página de setup.');
    const setupToken = speakeasy.totp({ secret: setupSecret, encoding: 'base32' });
    const csrfHeader = await getCsrfToken(context);
    if (csrfHeader) {
      await page.setExtraHTTPHeaders({ 'x-csrf-token': csrfHeader });
    }
    await page.fill('input[name="token"]', setupToken);
    await page.click('button[type="submit"]');
    await page.waitForLoadState('networkidle');
    await page.setExtraHTTPHeaders({});
    if (page.url().includes('/admin/setup-2fa')) {
      throw new Error('No se pudo completar el setup de 2FA.');
    }
  }

  if (!page.url().includes('/admin') || page.url().includes('/admin/login')) {
    throw new Error(`Login fallido. URL actual: ${page.url()}`);
  }
  console.log(`✅ Login exitoso (${creds.username})`);
}

async function capture(page: Page, target: typeof targets[number]): Promise<void> {
  await page.goto(`${baseUrl}${target.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForLoadState('networkidle').catch(() => {});
  if (target.waitFor) {
    await page.waitForSelector(target.waitFor, { timeout: 5000 }).catch(() => {});
  }
  const filePath = resolve(outDir, `${target.name}.png`);
  await page.screenshot({ path: filePath, fullPage: true });
  console.log(`📸 ${target.name} → ${filePath}`);
}

/**
 * Marks the interactive product tour as completed for the screenshot user so
 * the onboarding overlay ("Bienvenido a Reteia") does not cover the captures.
 * Mirrors the "Omitir" button behavior via the panel API.
 */
async function dismissTour(context: BrowserContext): Promise<void> {
  const csrf = await getCsrfToken(context);
  const res = await context.request.post(`${baseUrl}/admin/api/tour/complete`, {
    headers: { 'Content-Type': 'application/json', ...(csrf ? { 'x-csrf-token': csrf } : {}) },
    data: {},
  });
  if (!res.ok()) console.warn(`⚠️ No se pudo marcar el tour como completado: HTTP ${res.status()}`);
}

(async () => {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // Precarga el consentimiento de cookies (reject opcionales) para que el
  // banner fijo no tape la parte inferior de las capturas. El panel lee
  // 'reteia-cookie-consent' del localStorage antes de renderizar el banner.
  await context.addInitScript(() => {
    try {
      localStorage.setItem(
        'reteia-cookie-consent',
        JSON.stringify({ necessary: true, analytics: false, marketing: false }),
      );
    } catch {}
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  try {
    // Capture the login screen BEFORE authenticating (once logged in,
    // /admin/login redirects to /admin and the form is no longer reachable).
    await page.goto(`${baseUrl}/admin/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.screenshot({ path: resolve(outDir, 'admin-login.png'), fullPage: true });
    console.log(`📸 admin-login → ${resolve(outDir, 'admin-login.png')}`);

    let activeCreds = adminCreds;
    await login(page, context, activeCreds);
    await dismissTour(context);
    for (const target of targets) {
      const neededCreds = target.owner ? ownerCreds : adminCreds;
      if (!neededCreds) {
        console.warn(`⚠️ ${target.name}: se saltea (requiere credenciales owner vía PANEL_OWNER_*).`);
        continue;
      }
      if (neededCreds.username !== activeCreds.username) {
        activeCreds = neededCreds;
        await login(page, context, activeCreds);
        await dismissTour(context);
      }
      await capture(page, target);
    }
    console.log('✅ Screenshots capturadas correctamente.');
  } catch (err: any) {
    console.error('❌ Error:', err.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
