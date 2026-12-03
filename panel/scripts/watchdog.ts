#!/usr/bin/env bun
/**
 * Watchdog robusto para el panel de IA.
 * Monitorea /health con health check extendido, detecta rate limits / quota errors,
 * entra en backoff exponencial y reinicia el servicio solo si es necesario.
 * Se ejecuta como servicio systemd de usuario. El nombre se configura con WATCHDOG_SERVICE_NAME.
 */
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { config } from '../src/config';
import { notifySlackWatchdogCooldown } from '../src/slack-notify';

const execAsync = promisify(exec);

// Default local: hitting the public URL from the same host fails behind NAT
// (hairpin NAT timeout) and puts the watchdog into a restart loop. Override
// with WATCHDOG_HEALTH_URL only if you really need an external check.
const HEALTH_URL = process.env.WATCHDOG_HEALTH_URL || 'http://127.0.0.1:4322/health';
const CHECK_INTERVAL_MS = parseInt(process.env.WATCHDOG_INTERVAL_MS || '15000', 10);
const FAILURE_THRESHOLD = parseInt(process.env.WATCHDOG_FAILURE_THRESHOLD || '3', 10);
const RESTART_BACKOFF_MS = parseInt(process.env.WATCHDOG_BACKOFF_MS || '120000', 10);
const STARTUP_GRACE_MS = parseInt(process.env.WATCHDOG_STARTUP_GRACE_MS || '30000', 10);
const COOLDOWN_MAX_MS = parseInt(process.env.WATCHDOG_COOLDOWN_MAX_MS || '1800000', 10); // 30 min
const PANEL_SERVICE_NAME = process.env.WATCHDOG_PANEL_SERVICE_NAME || process.env.PANEL_SERVICE_NAME || 'comway-panel';

let consecutiveFailures = 0;
let lastRestartAt = 0;
let isRestarting = false;
let startupGraceEndsAt = Date.now() + STARTUP_GRACE_MS;
let cooldownEndsAt = 0;
let cooldownMultiplier = 1;

interface HealthStatus {
  healthy: boolean;
  rateLimited: boolean;
  quotaError: boolean;
  status: 'ok' | 'degraded' | 'error' | 'unreachable';
  db: boolean;
  llm: boolean;
  image: boolean;
  message?: string;
}

function log(message: string) {
  const timestamp = new Date().toISOString();
  console.log(`[Watchdog ${timestamp}] ${message}`);
}

async function fetchHealth(): Promise<{ ok: boolean; status: number; body?: any; error?: string }> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(HEALTH_URL, { signal: controller.signal });
    clearTimeout(timeout);
    // Parse body even on 4xx/5xx so we can distinguish degraded (missing config) from real errors.
    const text = await response.text().catch(() => '');
    let body: any;
    try { body = JSON.parse(text); } catch { body = undefined; }
    return { ok: response.ok, status: response.status, body };
  } catch (err: any) {
    return { ok: false, status: 0, error: err.message };
  }
}

function looksLikeRateLimitOrQuota(status: number, body?: any): boolean {
  if (status === 429 || status === 402) return true;
  const text = JSON.stringify(body || '').toLowerCase();
  // Only match real error phrases; avoid false positives from field names like "quotaError": false.
  const markers = [
    'rate limit',
    'too many requests',
    'insufficient quota',
    'out of quota',
    'quota exceeded',
    'billing',
    'payment required',
  ];
  return markers.some(m => text.includes(m));
}

async function checkHealth(): Promise<HealthStatus> {
  const result = await fetchHealth();

  if (!result.ok && result.status === 0) {
    return { healthy: false, rateLimited: false, quotaError: false, status: 'unreachable', db: false, llm: false, image: false, message: result.error };
  }

  const body = result.body || {};

  if (looksLikeRateLimitOrQuota(result.status, body)) {
    const isQuota = JSON.stringify(body).toLowerCase().includes('quota') || result.status === 402;
    return {
      healthy: false,
      rateLimited: !isQuota,
      quotaError: isQuota,
      status: 'degraded',
      db: !!body.db,
      llm: !!body.llm,
      image: !!body.image,
      message: isQuota ? 'Quota / billing error detectado' : 'Rate limit detectado (HTTP 429)',
    };
  }

  // A 503 with a parsable body is a degraded health report, not a hard error.
  const dbOk = body.db !== false;
  const llmOk = body.llm !== false;
  const imageOk = body.image !== false;

  if (!result.ok && result.status !== 503) {
    return { healthy: false, rateLimited: false, quotaError: false, status: 'error', db: dbOk, llm: llmOk, image: imageOk, message: `HTTP ${result.status}` };
  }

  const healthy = dbOk && llmOk && imageOk;
  return {
    healthy,
    rateLimited: false,
    quotaError: false,
    status: healthy ? 'ok' : 'degraded',
    db: dbOk,
    llm: llmOk,
    image: imageOk,
    message: healthy ? undefined : `Subsystems: db=${dbOk} llm=${llmOk} image=${imageOk}`,
  };
}

async function isServiceActive(): Promise<boolean> {
  try {
    const { stdout } = await execAsync(`systemctl --user is-active ${PANEL_SERVICE_NAME}.service`);
    return stdout.trim() === 'active';
  } catch {
    return false;
  }
}

async function isServiceFailed(): Promise<boolean> {
  try {
    const { stdout } = await execAsync(`systemctl --user is-failed ${PANEL_SERVICE_NAME}.service`);
    return stdout.trim() === 'failed';
  } catch {
    return false;
  }
}

function notifyCooldown(message: string) {
  log(`NOTIFICACIÓN: ${message}`);
  // Best-effort notification via panel notification endpoint if available
  try {
    fetch(`${config.panelUrl.replace(/\/$/, '')}/admin/health-cooldown`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    }).catch(() => {});
  } catch {}
  // Slack alert (also best-effort; disabled if Slack is not configured)
  notifySlackWatchdogCooldown(message).catch(() => {});
}

function enterCooldown(reason: string) {
  const base = RESTART_BACKOFF_MS;
  const next = Math.min(base * cooldownMultiplier, COOLDOWN_MAX_MS);
  cooldownEndsAt = Date.now() + next;
  cooldownMultiplier = Math.min(cooldownMultiplier * 2, 64);
  log(`Entrando en cooldown: ${reason}. Duración: ${next}ms. Multiplicador: ${cooldownMultiplier}`);
  notifyCooldown(`Watchdog cooldown: ${reason}`);
}

function exitCooldown() {
  if (cooldownEndsAt > 0) {
    log('Saliendo de cooldown: servicio recuperado.');
  }
  cooldownEndsAt = 0;
  cooldownMultiplier = 1;
}

function restartService() {
  const now = Date.now();
  if (now < startupGraceEndsAt) {
    log(`En periodo de gracia inicial (${startupGraceEndsAt - now}ms restantes). No se reinicia todavía.`);
    return;
  }
  if (now < cooldownEndsAt) {
    log(`En cooldown hasta ${new Date(cooldownEndsAt).toISOString()}. No se reinicia.`);
    return;
  }
  if (now - lastRestartAt < RESTART_BACKOFF_MS) {
    log(`Reinicio en backoff. Último reinicio hace ${now - lastRestartAt}ms.`);
    return;
  }
  if (isRestarting) {
    log('Reinicio ya en curso.');
    return;
  }
  isRestarting = true;
  lastRestartAt = now;
  log(`Reiniciando ${PANEL_SERVICE_NAME}.service (fallos consecutivos: ${consecutiveFailures})...`);

  const reset = spawn('systemctl', ['--user', 'reset-failed', `${PANEL_SERVICE_NAME}.service`], { stdio: 'pipe' });

  reset.on('close', () => {
    const child = spawn('systemctl', ['--user', 'restart', `${PANEL_SERVICE_NAME}.service`], {
      stdio: 'inherit',
    });

    child.on('close', (code) => {
      isRestarting = false;
      if (code === 0) {
        log('Reinicio iniciado correctamente.');
        consecutiveFailures = 0;
      } else {
        log(`Error al reiniciar. Código: ${code}`);
      }
    });
  });
}

async function loop() {
  log(`Iniciando watchdog. URL: ${HEALTH_URL}, intervalo: ${CHECK_INTERVAL_MS}ms, umbral: ${FAILURE_THRESHOLD}, backoff: ${RESTART_BACKOFF_MS}ms`);
  let metricsCounter = 0;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const [health, active, failed] = await Promise.all([
      checkHealth(),
      isServiceActive(),
      isServiceFailed(),
    ]);

    const now = Date.now();

    // Métricas cada minuto (aprox 4 ciclos de 15s)
    metricsCounter++;
    if (metricsCounter >= Math.ceil(60000 / CHECK_INTERVAL_MS)) {
      log(`Métricas: healthy=${health.healthy} status=${health.status} db=${health.db} llm=${health.llm} image=${health.image} active=${active} failed=${failed} failures=${consecutiveFailures} cooldown=${cooldownEndsAt > now ? cooldownEndsAt - now : 0}`);
      metricsCounter = 0;
    }

    if (health.rateLimited || health.quotaError) {
      consecutiveFailures++;
      log(`Rate limit / quota detectado (${consecutiveFailures}/${FAILURE_THRESHOLD}): ${health.message}`);
      enterCooldown(health.message || 'rate limit / quota');
      if (consecutiveFailures >= FAILURE_THRESHOLD) {
        // No reiniciar: el panel está vivo pero el proveedor externo está limitado.
        log('Panel operativo pero con rate limit/quota. No se reinicia; se espera cooldown.');
      }
    } else if (health.healthy && active) {
      if (consecutiveFailures > 0) {
        log('Servicio recuperado.');
        consecutiveFailures = 0;
      }
      exitCooldown();
    } else if (active && !failed && health.status === 'degraded' && health.db === true) {
      // Missing optional config (LLM/image) is not a service failure; log once and stay healthy.
      if (consecutiveFailures > 0) {
        log('Servicio activo; subsystems opcionales no configurados. No se reinicia.');
        consecutiveFailures = 0;
      }
      exitCooldown();
    } else {
      consecutiveFailures++;
      const reason = failed ? 'servicio en estado failed' : (!active ? 'servicio inactivo' : `health check falló: ${health.message}`);
      log(`Fallo detectado (${consecutiveFailures}/${FAILURE_THRESHOLD}): ${reason}`);
      if (consecutiveFailures >= FAILURE_THRESHOLD) {
        restartService();
      }
    }

    await new Promise(r => setTimeout(r, CHECK_INTERVAL_MS));
  }
}

loop().catch(err => {
  console.error('[Watchdog] Error fatal:', err);
  process.exit(1);
});
