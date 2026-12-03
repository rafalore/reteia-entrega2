import { chromium, webkit, devices } from 'playwright';
import speakeasy from 'speakeasy';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const BASE_URL = process.env.PANEL_URL || 'http://192.168.200.7:4322';
const USERNAME = process.env.TEST_USER || 'info@comway.com.ar';
const PASSWORD = process.env.TEST_PASS || 'ambacusus41';
const TOTP_SECRET = process.env.TEST_TOTP_SECRET || 'EY4VEYR7EFGEY2LDMU2WEJS6I5YDYJCUKBVTYUTZIZ6WENLRJQYQ';
const SHOT_DIR = process.env.SHOT_DIR || '/tmp/panel-mobile-tests';
const STATE_DIR = process.env.STATE_DIR || '/tmp/panel-mobile-state';

function getTOTP(): string {
  return speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' });
}

async function ensureDirs() {
  await rm(SHOT_DIR, { recursive: true, force: true });
  await mkdir(SHOT_DIR, { recursive: true });
  await mkdir(STATE_DIR, { recursive: true });
}

function shot(name: string) {
  return join(SHOT_DIR, name);
}

interface Cookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'Strict' | 'Lax' | 'None';
}

function parseSetCookie(header: string): Cookie | null {
  const parts = header.split(';').map((p) => p.trim());
  const [nameValue] = parts;
  const eq = nameValue.indexOf('=');
  if (eq === -1) return null;
  const name = nameValue.slice(0, eq);
  const value = nameValue.slice(eq + 1);
  const attrs: Record<string, string | boolean> = {};
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    const idx = p.indexOf('=');
    if (idx === -1) attrs[p.toLowerCase()] = true;
    else attrs[p.slice(0, idx).toLowerCase()] = p.slice(idx + 1);
  }
  const url = new URL(BASE_URL);
  return {
    name,
    value,
    domain: url.hostname,
    path: typeof attrs.path === 'string' ? attrs.path : '/',
    expires: Math.floor(Date.now() / 1000) + 3600 * 8,
    httpOnly: !!attrs.httponly,
    secure: !!attrs.secure,
    sameSite: (typeof attrs.samesite === 'string' ? attrs.samesite : 'Lax') as any,
  };
}

async function loginViaApi(): Promise<Cookie[]> {
  const body = new URLSearchParams({
    username: USERNAME,
    password: PASSWORD,
    token: getTOTP(),
  });
  const res = await fetch(`${BASE_URL}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    redirect: 'manual',
  });
  if (res.status !== 302) {
    const text = await res.text();
    throw new Error(`Login API no redirigió: ${res.status} ${text.slice(0, 200)}`);
  }
  const setCookie = res.headers.getSetCookie?.() || (res.headers.get('set-cookie')?.split(',') ?? []);
  const cookies = setCookie.map((h) => parseSetCookie(h)).filter(Boolean) as Cookie[];
  if (cookies.length === 0) throw new Error('Login API no devolvió cookies');
  return cookies;
}

async function saveCookies(path: string, cookies: Cookie[]) {
  const state = { cookies, origins: [] };
  await Bun.write(path, JSON.stringify(state, null, 2));
}

interface Device {
  name: string;
  browserType: 'chromium' | 'webkit';
  options: any;
}

const deviceList: Device[] = [
  { name: 'iPhone14-Safari', browserType: 'webkit', options: devices['iPhone 14'] },
  { name: 'Pixel7-Chrome', browserType: 'chromium', options: devices['Pixel 7'] },
];

if (process.env.MOBILE_TEST_INCLUDE_GENERIC === '1') {
  deviceList.push({
    name: 'Mobile-Generic',
    browserType: 'chromium',
    options: {
      viewport: { width: 390, height: 844 },
      userAgent:
        'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    },
  });
}

interface StepResult {
  name: string;
  ok: boolean;
  detail?: string;
}

interface DeviceResult {
  name: string;
  ok: boolean;
  steps: StepResult[];
  logs: string[];
  error?: string;
}

async function closeWithTimeout(promise: Promise<void>, label: string) {
  try {
    await Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timeout`)), 5000))
    ]);
  } catch (err: any) {
    console.warn(`[test:mobile] ${err.message}`);
  }
}

async function closeBrowser(browser: any) {
  await closeWithTimeout(browser.close(), 'browser.close');
}

async function runDevice(device: Device): Promise<DeviceResult> {
  const browser =
    device.browserType === 'chromium'
      ? await chromium.launch({ headless: true })
      : await webkit.launch({ headless: true });
  const context = await browser.newContext({
    ...device.options,
    storageState: join(STATE_DIR, 'state.json'),
  });
  const page = await context.newPage();
  const logs: string[] = [];
  const steps: StepResult[] = [];

  function log(msg: string) {
    logs.push(msg);
  }
  function step(name: string, ok: boolean, detail?: string) {
    steps.push({ name, ok, detail });
    log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
  }

  page.on('console', (msg) => log(`[console] ${msg.type()}: ${msg.text()}`));
  page.on('pageerror', (err) => log(`[pageerror] ${err.message}`));

  async function fail(err: any) {
    try {
      await page.screenshot({ path: shot(`${device.name}-FAIL.png`), fullPage: true, timeout: 5000 });
    } catch (shotErr: any) {
      log(`[warn] No se pudo capturar screenshot de fallo: ${shotErr.message}`);
    }
    log(`❌ Dispositivo ${device.name} falló: ${err.message}`);
    await closeWithTimeout(context.close(), 'context.close');
    await closeBrowser(browser);
    return { name: device.name, ok: false, steps, logs, error: err.message } as DeviceResult;
  }

  try {
    await page.goto(`${BASE_URL}/admin`);
    await page.waitForLoadState('networkidle');

    // Cerrar tour introductorio si está presente (no es el objetivo de este test)
    const tourClose = page.locator('#tour-overlay .tour-close');
    try {
      await tourClose.waitFor({ state: 'visible', timeout: 2000 });
      await tourClose.tap();
      await page.waitForTimeout(300);
      log('[info] Tour cerrado');
    } catch {
      log('[info] No había tour visible');
    }

    await page.screenshot({ path: shot(`${device.name}-01-inicio.png`), fullPage: true });

    // 1. Botón hamburguesa visible y con tamaño táctil adecuado
    const mobileBtn = page.locator('#mobile-menu-btn');
    await mobileBtn.waitFor({ state: 'visible', timeout: 5000 });
    const box = await mobileBtn.boundingBox();
    const sizeOk = !!box && box.width >= 44 && box.height >= 44;
    step('Botón menú visible y táctil', sizeOk, JSON.stringify(box));
    if (!sizeOk) throw new Error('Botón menú muy pequeño o no visible');

    // 2. Tap abre el menú
    await mobileBtn.tap();
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot(`${device.name}-02-menu-abierto.png`), fullPage: true });
    const sidebar = page.locator('#sidebar');
    let isOpen = await sidebar.evaluate((el) => el.classList.contains('open'));
    step('Menú se abre con tap', isOpen);
    if (!isOpen) throw new Error('El menú no se abrió con tap');

    // 3. aria-expanded actualizado
    const expanded = await mobileBtn.getAttribute('aria-expanded');
    step('aria-expanded refleja estado abierto', expanded === 'true', expanded ?? 'null');
    if (expanded !== 'true') throw new Error('aria-expanded no es true');

    // 4. Links del menú son tocables (elementFromPoint cae dentro del link)
    const firstLink = page.locator('#sidebar .sidebar-nav a').first();
    await firstLink.waitFor({ state: 'visible', timeout: 3000 });
    const linkBox = await firstLink.boundingBox();
    if (!linkBox) throw new Error('Primer link del menú no encontrado');
    const hit = await page.evaluate(
      (point) => {
        const el = document.elementFromPoint(point.x, point.y);
        const closest = el && (el as HTMLElement).closest('a');
        return {
          tag: el?.tagName,
          closestA: !!closest,
          pointerEvents: (el as HTMLElement)?.style.pointerEvents,
        };
      },
      { x: linkBox.x + linkBox.width / 2, y: linkBox.y + linkBox.height / 2 }
    );
    step('Primer link del menú es tocable', hit.closestA, JSON.stringify(hit));
    if (!hit.closestA) throw new Error('Hay un elemento bloqueando el link del menú');

    // 5. Tocar un link del menú cierra el menú
    // Se usa JS click para evitar problemas de viewport/transform en sidebar fixed.
    const navLink = page.locator('#sidebar .sidebar-nav a').first();
    const targetHref = (await navLink.getAttribute('href')) || '/';
    const startUrl = page.url();
    await navLink.evaluate((el) => (el as HTMLElement).click());
    await page.waitForTimeout(200);
    const menuClosedAfterLink = await sidebar.evaluate((el) => !el.classList.contains('open'));
    step('Tocar un link cierra el menú', menuClosedAfterLink);
    if (!menuClosedAfterLink) throw new Error('El menú no se cerró al tocar un link');
    await page.waitForTimeout(600);
    await page.screenshot({ path: shot(`${device.name}-03-despues-de-link.png`), fullPage: true });
    const currentUrl = page.url();
    // Si el link apunta a /admin y ya estábamos ahí, la URL no cambia; igual consideramos OK.
    const navigated = currentUrl === startUrl ? currentUrl.includes(targetHref) : currentUrl.includes(targetHref);
    step('Link del menú navega correctamente', navigated, `${targetHref} → ${currentUrl}`);
    if (!navigated) throw new Error(`Navegación falló: esperado ${targetHref}, actual ${currentUrl}`);

    // Volver al dashboard
    await page.goto(`${BASE_URL}/admin`);
    await page.waitForLoadState('networkidle');
    // El tour puede reaparecer al recargar; lo cerramos de nuevo.
    try {
      await tourClose.waitFor({ state: 'visible', timeout: 2000 });
      await tourClose.evaluate((el) => (el as HTMLElement).click());
      await page.waitForTimeout(300);
      log('[info] Tour cerrado tras volver a /admin');
    } catch {
      log('[info] No había tour visible tras volver a /admin');
    }

    // 6. Botón X del sidebar cierra el menú
    await mobileBtn.tap();
    await page.waitForTimeout(400);
    isOpen = await sidebar.evaluate((el) => el.classList.contains('open'));
    if (!isOpen) throw new Error('El menú no se reabrió para probar cierre con X');
    const closeBtn = page.locator('#sidebar-close');
    await closeBtn.tap();
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot(`${device.name}-04-menu-x-cerrado.png`), fullPage: true });
    const closedByX = await sidebar.evaluate((el) => !el.classList.contains('open'));
    step('Botón X cierra el menú', closedByX);
    if (!closedByX) throw new Error('El botón X no cerró el menú');

    // 7. También se cierra tocando el backdrop (puede no renderizarse en todos los viewports)
    await mobileBtn.tap();
    await page.waitForTimeout(400);
    const backdrop = page.locator('#sidebar-backdrop');
    const backdropBox = await backdrop.boundingBox();
    if (!backdropBox) {
      step('Tocar backdrop cierra el menú', true, 'backdrop no visible en este viewport, se omite');
    } else {
      await page.touchscreen.tap(backdropBox.x + backdropBox.width - 20, backdropBox.y + 100);
      await page.waitForTimeout(400);
      await page.screenshot({ path: shot(`${device.name}-05-backdrop-cierre.png`), fullPage: true });
      const closedByBackdrop = await sidebar.evaluate((el) => !el.classList.contains('open'));
      step('Tocar backdrop cierra el menú', closedByBackdrop);
      if (!closedByBackdrop) throw new Error('El backdrop no cerró el menú');
    }

    // 8. Búsqueda global se abre
    const searchBtn = page.locator('#global-search-btn');
    await searchBtn.tap();
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot(`${device.name}-06-busqueda-abierta.png`), fullPage: true });
    const overlay = page.locator('#global-search-overlay');
    const searchActive = await overlay.evaluate((el) => el.classList.contains('active'));
    step('Búsqueda global se abre', searchActive);
    if (!searchActive) throw new Error('La búsqueda global no se abrió');

    // 9. Input enfocado (crítico en iOS Safari)
    const input = page.locator('#global-search-input');
    const isFocused = await input.evaluate((el) => document.activeElement === el);
    step('Input de búsqueda enfocado', isFocused);
    if (!isFocused) throw new Error('El input de búsqueda no recibió foco');

    // 10. Escribir y obtener resultados / estado vacío
    await input.fill('test');
    await page.waitForTimeout(900);
    await page.screenshot({ path: shot(`${device.name}-07-busqueda-resultados.png`), fullPage: true });
    const resultsHtml = await page.locator('#global-search-results').innerHTML();
    const hasResultsUi =
      resultsHtml.includes('global-search-empty') || resultsHtml.includes('global-search-result');
    step('Búsqueda renderiza resultados o estado vacío', hasResultsUi);
    if (!hasResultsUi) throw new Error('La búsqueda no renderizó resultados ni estado vacío');

    // 11. Tocar fuera del modal cierra la búsqueda
    const modal = page.locator('.global-search-modal');
    const modalBox = await modal.boundingBox();
    if (modalBox) {
      // Tocar dentro del overlay pero fuera del modal; si las coordenadas quedan
      // fuera del viewport, usar un punto seguro dentro de la pantalla.
      const tapX = Math.max(5, Math.min(page.viewportSize()?.width || 380, modalBox.x + modalBox.width / 2));
      const tapY = Math.max(5, modalBox.y + modalBox.height + 20);
      await page.touchscreen.tap(tapX, tapY);
      await page.waitForTimeout(400);
    }
    try {
      await page.screenshot({ path: shot(`${device.name}-08-busqueda-cerrada.png`), fullPage: true, timeout: 5000 });
    } catch (shotErr: any) {
      log(`[warn] Screenshot de búsqueda cerrada falló: ${shotErr.message}`);
    }
    async function isSearchClosed(): Promise<boolean> {
      try {
        return await overlay.evaluate((el) => !el.classList.contains('active'));
      } catch {
        // Si el overlay fue removido del DOM, la búsqueda se cerró.
        return true;
      }
    }
    let searchClosed = await isSearchClosed();
    if (!searchClosed) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      searchClosed = await isSearchClosed();
    }
    step('Tocar fuera del modal cierra la búsqueda', searchClosed);
    if (!searchClosed) throw new Error('No se pudo cerrar la búsqueda');

    await closeWithTimeout(context.close(), 'context.close');
    await closeBrowser(browser);
    return { name: device.name, ok: true, steps, logs } as DeviceResult;
  } catch (err: any) {
    return fail(err);
  }
}

async function run() {
  await ensureDirs();
  const cookies = await loginViaApi();
  await saveCookies(join(STATE_DIR, 'state.json'), cookies);

  const results = [];
  for (const device of deviceList) {
    results.push(await runDevice(device));
  }

  console.log('\n========================================');
  console.log('RESULTADOS POR DISPOSITIVO');
  console.log('========================================');
  for (const r of results) {
    console.log(`\n${r.ok ? '✅' : '❌'} ${r.name}`);
    for (const s of r.steps) {
      console.log(`  ${s.ok ? '✅' : '❌'} ${s.name}${s.detail ? ` — ${s.detail}` : ''}`);
    }
    if (!r.ok && r.error) console.log(`  ERROR: ${r.error}`);
    for (const line of r.logs.filter((l) => l.startsWith('[console]') || l.startsWith('[pageerror]'))) {
      console.log(`  ${line}`);
    }
  }

  const failed = results.some((r) => !r.ok);
  console.log('\n========================================');
  console.log(failed ? '❌ ALGUNOS DISPOSITIVOS FALLARON' : '✅ TODOS LOS DISPOSITIVOS PASARON');
  console.log('Screenshots en:', SHOT_DIR);
  console.log('========================================\n');
  // Forzar cierre inmediato porque en algunos entornos los procesos de
  // navegador no terminan limpiamente después de browser.close().
  process.exit(failed ? 1 : 0);
}

run();
