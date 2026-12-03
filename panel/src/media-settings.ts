/**
 * media-settings.ts - Diagnostic UI and notification helper for ffmpeg / ffprobe.
 *
 * Exposes:
 *   - checkFfmpegStatus(): runtime status object for ffmpeg, ffprobe and codecs.
 *   - notifyFfmpegMissing(): creates an admin notification when video features
 *     are used but ffmpeg is not installed.
 *   - registerMediaSettingsRoutes(): Hono routes for /admin/settings/media.
 *
 * The routes read the script `scripts/check-ffmpeg.sh` (or shell out directly
 * when the script is unavailable) so the UI always reflects the server state.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { execSync } from 'child_process';
import { existsSync } from 'fs';
import { resolve } from 'path';
import type { Hono } from 'hono';
import { layout } from './views';
import { createNotification } from './db';
import { logger } from './logger';

/** Detailed ffmpeg / ffprobe availability status. */
export interface FfmpegStatus {
  ok: boolean;
  ffmpeg: boolean;
  ffprobe: boolean;
  libx264: boolean;
  libx265: boolean;
  aac: boolean;
  os: 'debian' | 'rhel-dnf' | 'rhel-yum' | 'macos' | 'linux' | 'unknown';
  ffmpegVersion?: string;
  ffprobeVersion?: string;
  message: string;
}

/** Escape HTML entities to prevent reflected XSS. */
function escapeHtml(str: string | number | undefined | null): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** Detect the host package manager family for install hints. */
function detectOs(): FfmpegStatus['os'] {
  if (typeof process === 'undefined') return 'unknown';
  const platform = process.platform;
  if (platform === 'darwin') return 'macos';
  if (platform === 'linux') {
    try {
      const id = execSync('cat /etc/os-release 2>/dev/null | grep -E "^ID=" | cut -d= -f2 | tr -d \'"\'', { encoding: 'utf8', stdio: 'pipe' }).trim();
      if (id === 'ubuntu' || id === 'debian') return 'debian';
    } catch {
      // ignore
    }
    if (existsSync('/usr/bin/dnf') || existsSync('/bin/dnf')) return 'rhel-dnf';
    if (existsSync('/usr/bin/yum') || existsSync('/bin/yum')) return 'rhel-yum';
    return 'linux';
  }
  return 'unknown';
}

/** Build a copy-paste install command for the detected OS. */
function installCommand(os: FfmpegStatus['os']): string {
  switch (os) {
    case 'debian':
      return 'sudo apt-get update && sudo apt-get install -y ffmpeg';
    case 'rhel-dnf':
      return 'sudo dnf install -y ffmpeg';
    case 'rhel-yum':
      return 'sudo yum install -y ffmpeg';
    case 'macos':
      return 'brew install ffmpeg';
    default:
      return '# Instalá ffmpeg con el gestor de paquetes de tu distribución. Ejemplo (Alpine): apk add ffmpeg';
  }
}

/**
 * Run the diagnostic script if present; otherwise fall back to direct
 * command checks. This keeps the UI in sync with the supported installer.
 */
function runDiagnosticScript(): Partial<FfmpegStatus> | null {
  const scriptPath = resolve(process.cwd(), 'scripts/check-ffmpeg.sh');
  if (!existsSync(scriptPath)) return null;
  try {
    const output = execSync(`"${scriptPath}" --json`, { encoding: 'utf8', stdio: 'pipe', timeout: 30000 }).trim();
    const parsed = JSON.parse(output);
    return {
      ok: parsed.ok === true,
      ffmpeg: parsed.ffmpeg === true,
      ffprobe: parsed.ffprobe === true,
      libx264: parsed.libx264 === true,
      libx265: parsed.libx265 === true,
      aac: parsed.aac === true,
      os: parsed.os || detectOs(),
      ffmpegVersion: parsed.ffmpegVersion,
      ffprobeVersion: parsed.ffprobeVersion,
    };
  } catch (err: any) {
    logger.warn('[media-settings] Diagnostic script failed:', err.message);
    return null;
  }
}

/** Direct fallback status check when the diagnostic script is unavailable. */
function directStatusCheck(): FfmpegStatus {
  let ffmpeg = false;
  let ffprobe = false;
  let ffmpegVersion: string | undefined;
  let ffprobeVersion: string | undefined;
  let libx264 = false;
  let libx265 = false;
  let aac = false;

  try {
    ffmpegVersion = execSync('ffmpeg -version', { encoding: 'utf8', stdio: 'pipe' }).split('\n')[0].trim();
    ffmpeg = true;
  } catch {
    ffmpeg = false;
  }

  try {
    ffprobeVersion = execSync('ffprobe -version', { encoding: 'utf8', stdio: 'pipe' }).split('\n')[0].trim();
    ffprobe = true;
  } catch {
    ffprobe = false;
  }

  if (ffmpeg) {
    try {
      const codecs = execSync('ffmpeg -codecs', { encoding: 'utf8', stdio: 'pipe' });
      libx264 = /libx264/.test(codecs);
      libx265 = /libx265/.test(codecs);
      aac = /\baac\b/.test(codecs);
    } catch {
      // ignore
    }
  }

  const os = detectOs();
  const ok = ffmpeg && ffprobe;
  return {
    ok,
    ffmpeg,
    ffprobe,
    libx264,
    libx265,
    aac,
    os,
    ffmpegVersion,
    ffprobeVersion,
    message: ok
      ? 'ffmpeg y ffprobe están instalados.'
      : 'ffmpeg o ffprobe no están instalados. Algunas funciones de video no estarán disponibles.',
  };
}

/**
 * Return the current ffmpeg / ffprobe status.
 *
 * Tries the bundled diagnostic script first so the UI shows exactly what
 * the install helper reports; falls back to direct checks when needed.
 */
export function checkFfmpegStatus(): FfmpegStatus {
  const fromScript = runDiagnosticScript();
  if (fromScript) {
    const os = fromScript.os || detectOs();
    const ok = Boolean(fromScript.ffmpeg) && Boolean(fromScript.ffprobe);
    return {
      ok,
      ffmpeg: fromScript.ffmpeg ?? false,
      ffprobe: fromScript.ffprobe ?? false,
      libx264: fromScript.libx264 ?? false,
      libx265: fromScript.libx265 ?? false,
      aac: fromScript.aac ?? false,
      os,
      ffmpegVersion: fromScript.ffmpegVersion,
      ffprobeVersion: fromScript.ffprobeVersion,
      message: ok
        ? 'ffmpeg y ffprobe están instalados.'
        : 'ffmpeg o ffprobe no están instalados. Algunas funciones de video no estarán disponibles.',
    };
  }
  return directStatusCheck();
}

/**
 * Create an admin notification when a video feature is used but ffmpeg is
 * missing. Includes a link to the media settings page so admins can see the
 * install command.
 *
 * Deduplication is handled by createNotification (15 min window).
 */
export function notifyFfmpegMissing(): void {
  try {
    createNotification(
      'warning',
      'ffmpeg no está instalado',
      'Se intentó usar una función de video pero ffmpeg/ffprobe no están disponibles en el servidor. Instalá ffmpeg para habilitar la generación y post-producción de video.',
      '/admin/settings/media',
    );
  } catch (err: any) {
    logger.warn('[media-settings] Failed to create ffmpeg notification:', err.message);
  }
}

/** Render a small breadcrumb matching the settings-panel style. */
function mediaBreadcrumb(): string {
  return `
    <div class="breadcrumb">
      <a href="/admin/settings-panel" class="back-link">← Volver</a>
      <a href="/admin/settings-panel">Config. avanzada</a>
      <span>Contenido multimedia</span>
      <span>Medios</span>
    </div>
  `;
}

/** Build the HTML for the media settings page. */
export function mediaSettingsPage(
  user: { username: string; role: string },
  status: FfmpegStatus,
  message?: string,
  isError = false,
): string {
  const badge = (ok: boolean, label: string) =>
    `<span class="badge ${ok ? 'approved' : 'rejected'}">${ok ? 'Sí' : 'No'} · ${escapeHtml(label)}</span>`;

  return layout(
    'Configuración de medios',
    `
    <section class="hero">
      ${mediaBreadcrumb()}
      <h1>Configuración de medios</h1>
      <p>Verificá que el servidor tenga ffmpeg y ffprobe para generación y post-producción de video.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <h2>Estado de ffmpeg</h2>
      <div class="status-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:16px 0;">
        <div class="metric">
          <span class="metric-label">ffmpeg</span>
          ${badge(status.ffmpeg, status.ffmpegVersion ? status.ffmpegVersion.replace(/ffmpeg version /i, '') : 'no detectado')}
        </div>
        <div class="metric">
          <span class="metric-label">ffprobe</span>
          ${badge(status.ffprobe, status.ffprobeVersion ? status.ffprobeVersion.replace(/ffprobe version /i, '') : 'no detectado')}
        </div>
        <div class="metric">
          <span class="metric-label">Codec H.264 (libx264)</span>
          ${badge(status.libx264, 'recomendado')}
        </div>
        <div class="metric">
          <span class="metric-label">Codec HEVC (libx265)</span>
          ${badge(status.libx265, 'opcional')}
        </div>
        <div class="metric">
          <span class="metric-label">Audio AAC</span>
          ${badge(status.aac, 'recomendado')}
        </div>
      </div>
      <form method="POST" action="/admin/settings/media/check" style="display:inline">
        <button type="submit">${status.ok ? 'Verificar nuevamente' : 'Verificar estado'}</button>
      </form>
      <a href="/admin/settings-panel"><button type="button" class="secondary">Volver al panel</button></a>
    </div>
    ${!status.ok ? `
    <div class="card">
      <h2>Instalación</h2>
      <p>El sistema detectó <strong>${escapeHtml(status.os)}</strong>. Ejecutá el siguiente comando en el servidor:</p>
      <pre style="background:var(--surface);padding:12px;border-radius:8px;overflow:auto;"><code>${escapeHtml(installCommand(status.os))}</code></pre>
      <p class="hint">Después de instalar, volvé a esta página y presioná <em>Verificar nuevamente</em>.</p>
      <p class="hint">También podés correr el script de diagnóstico directamente:</p>
      <pre style="background:var(--surface);padding:12px;border-radius:8px;overflow:auto;"><code>./scripts/check-ffmpeg.sh</code></pre>
    </div>
    ` : ''}
    <div class="card">
      <h2>Guía</h2>
      <p>El panel usa ffmpeg para:</p>
      <ul>
        <li>Renderizar videos de prueba sin consumir APIs externas.</li>
        <li>Mezclar pistas de audio con video generado.</li>
        <li>Aplicar overlays de texto y branding en post-producción.</li>
        <li>Inspeccionar dimensiones y metadatos de archivos de video.</li>
      </ul>
      <p><a href="/admin/docs/ffmpeg-helper" target="_blank">Ver guía completa de ffmpeg →</a></p>
    </div>
  `,
    user,
  );
}

/**
 * Register the /admin/settings/media UI and diagnostic endpoints.
 *
 * @param app - Parent Hono application.
 * @param requireAuth - Permission-aware middleware factory.
 * @param renderHtml - Helper that renders HTML into a Response.
 */
export function registerMediaSettingsRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  app.get('/admin/settings/media', requireAuth(async (c: any, user: any) => {
    const status = checkFfmpegStatus();
    return renderHtml(c, mediaSettingsPage(user, status, c.req.query('message'), c.req.query('error') === '1'));
  }, 'settings.view', 'video.view'));

  app.post('/admin/settings/media/check', requireAuth(async (c: any, user: any) => {
    const status = checkFfmpegStatus();
    const message = status.ok
      ? 'ffmpeg y ffprobe están disponibles.'
      : 'ffmpeg o ffprobe no están disponibles. Revisá la sección de instalación.';
    return renderHtml(c, mediaSettingsPage(user, status, message, !status.ok));
  }, 'settings.view', 'video.view'));

  app.get('/admin/api/media/ffmpeg-status', requireAuth(async (c: any) => {
    const status = checkFfmpegStatus();
    return c.json(status);
  }, 'settings.view', 'video.view'));
}
