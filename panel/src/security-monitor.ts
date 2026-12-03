import type { Context, Next } from 'hono';
import { createSecurityEvent, getSecurityEvents, countSecurityEvents } from './db';
import { getClientIp } from './security';
import { notifySlackSecurityEvent } from './slack-notify';

const SUSPICIOUS_PATHS = [
  /\.env$/i,
  /\.git\//i,
  /admin\.php/i,
  /wp-admin/i,
  /wp-login/i,
  /phpmyadmin/i,
  /config\./i,
  /\.sql$/i,
  /\.backup/i,
  /\.log$/i,
  /\/api\/v1\/users/i,
  /actuator/i,
  /swagger/i,
  /\.well-known\/(?!security\.txt)/i,
];

const LARGE_PAYLOAD_BYTES = 1024 * 1024; // 1 MB

interface StatusWindowEntry {
  status: number;
  timestamp: number;
}

interface PathScanEntry {
  path: string;
  timestamp: number;
}

const statusWindows = new Map<string, StatusWindowEntry[]>();
const pathScanWindows = new Map<string, PathScanEntry[]>();
const lastLogged = new Map<string, number>();

function getKey(ip: string, type: string): string {
  return `${ip}:${type}`;
}

function pruneWindow<T extends { timestamp: number }>(window: T[], windowMs: number, now: number): T[] {
  return window.filter((e) => now - e.timestamp <= windowMs);
}

function shouldThrottle(ip: string, type: string, windowMs: number): boolean {
  const key = getKey(ip, type);
  const last = lastLogged.get(key);
  const now = Date.now();
  if (last && now - last < windowMs) return true;
  lastLogged.set(key, now);
  return false;
}

/**
 * Record an authentication or authorization failure for an IP.
 * Triggers a security event when many 401/403 responses occur in a short window.
 */
export function recordAuthFailure(ip: string, path: string, status: 401 | 403) {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000; // 5 minutes
  let window = statusWindows.get(ip) || [];
  window = pruneWindow(window, windowMs, now);
  window.push({ status, timestamp: now });
  statusWindows.set(ip, window);

  const failures = window.filter((e) => e.status === status).length;
  if (failures >= 5 && !shouldThrottle(ip, `auth_${status}`, windowMs)) {
    const severity = failures >= 10 ? 'high' : 'medium';
    createSecurityEvent({
      event_type: 'repeated_auth_failure',
      severity,
      ip_address: ip,
      path,
      details: `${failures} responses with status ${status} in the last 5 minutes`,
    });
    notifySlackSecurityEvent('repeated_auth_failure', severity, ip, `${failures} responses with status ${status}`);
  }
}

/**
 * Record a 404 response. Triggers an event when an IP hits many suspicious paths quickly.
 */
export function recordNotFound(ip: string, path: string) {
  const now = Date.now();
  const windowMs = 2 * 60 * 1000; // 2 minutes
  let window = pathScanWindows.get(ip) || [];
  window = pruneWindow(window, windowMs, now);
  window.push({ path, timestamp: now });
  pathScanWindows.set(ip, window);

  const suspiciousHits = window.filter((e) => SUSPICIOUS_PATHS.some((p) => p.test(e.path))).length;
  if (suspiciousHits >= 3 && !shouldThrottle(ip, 'path_scanning', windowMs)) {
    const severity = suspiciousHits >= 6 ? 'high' : 'medium';
    createSecurityEvent({
      event_type: 'suspicious_path_scanning',
      severity,
      ip_address: ip,
      path,
      details: `${suspiciousHits} suspicious 404 paths in the last 2 minutes`,
    });
    notifySlackSecurityEvent('suspicious_path_scanning', severity, ip, `${suspiciousHits} suspicious paths, latest: ${path}`);
  }
}

/**
 * Record a payload-size anomaly.
 */
export function recordLargePayload(ip: string, path: string, sizeBytes: number) {
  if (shouldThrottle(ip, 'large_payload', 60 * 1000)) return;
  createSecurityEvent({
    event_type: 'large_payload',
    severity: sizeBytes > 10 * LARGE_PAYLOAD_BYTES ? 'high' : 'medium',
    ip_address: ip,
    path,
    details: `Payload size ${Math.round(sizeBytes / 1024)} KB exceeded threshold`,
  });
}

/**
 * Record a rate-limit block.
 */
export function recordRateLimitBlock(ip: string, path: string, retryAfterSeconds: number) {
  if (shouldThrottle(ip, 'rate_limit_block', 60 * 1000)) return;
  createSecurityEvent({
    event_type: 'rate_limit_block',
    severity: 'warning',
    ip_address: ip,
    path,
    details: `Rate limited (Retry-After: ${retryAfterSeconds}s)`,
  });
}

/**
 * Hono middleware that observes responses and records security events.
 * Should be registered early so it can inspect the final status code.
 */
export function securityMonitorMiddleware() {
  return async (c: Context, next: Next) => {
    await next();

    const ip = getClientIp(c);
    const path = c.req.path;
    const status = c.res.status;

    if (status === 401 || status === 403) {
      recordAuthFailure(ip, path, status);
    } else if (status === 404) {
      recordNotFound(ip, path);
    }

    const contentLength = c.req.header('content-length');
    if (contentLength) {
      const size = parseInt(contentLength, 10);
      if (!Number.isNaN(size) && size > LARGE_PAYLOAD_BYTES) {
        recordLargePayload(ip, path, size);
      }
    }
  };
}

export { getSecurityEvents, countSecurityEvents };
