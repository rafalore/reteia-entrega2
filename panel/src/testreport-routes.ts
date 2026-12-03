/**
 * testreport-routes.ts - Admin dashboard for the structured test report.
 *
 * Serves /admin/test-report (last persisted run rendered as a dashboard) and
 * POST /admin/test-report/run (re-executes scripts/test-report.ts, which runs
 * the full `bun test` suite and refreshes panel/data/test-report.json). A
 * lock file prevents two admins from launching runs at the same time, and
 * every run is written to the audit trail.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import type { Hono } from 'hono';
import { testReportPage } from './views';
import { audit, ensureTestReportPermissions, hasPermission } from './rbac';
import {
  acquireRunLock,
  defaultLockPath,
  defaultReportPath,
  isReportStale,
  isRunLocked,
  readRunLock,
  readTestReport,
  releaseRunLock,
} from './testreport';

const PANEL_ROOT = new URL('..', import.meta.url).pathname;

/**
 * @summary Redirect back to the dashboard with a flash message.
 */
function redirectWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`/admin/test-report?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * @summary Register the test-report dashboard routes on the Hono application.
 *
 * @param app - Hono application instance.
 * @param requireAuth - Auth wrapper enforcing RBAC permissions.
 * @param renderHtml - Optional renderer (injects CSP nonce); falls back to c.html.
 */
export function registerTestReportRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml?: (c: any, html: string, status?: number) => Response,
) {
  // Self-heal the permission seed drift on boot (idempotent, no-op when the
  // permissions and role links already exist).
  try {
    ensureTestReportPermissions();
  } catch {
    // Best effort: route-level checks still apply per user.
  }

  const render = renderHtml ?? ((c: any, html: string, status?: number) => c.html(html, status));
  const reportPath = defaultReportPath();
  const lockPath = defaultLockPath();

  app.get('/admin/test-report', requireAuth(async (c: any, user: any) => {
    const report = readTestReport(reportPath);
    const locked = isRunLocked(lockPath);
    const stale = report ? isReportStale(report) : false;
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const canRun = hasPermission(user.id, 'test_reports.manage');
    return render(c, testReportPage(user, { report, stale, locked, canRun, message, isError }));
  }, 'test_reports.view'));

  app.post('/admin/test-report/run', requireAuth(async (c: any, user: any) => {
    if (!acquireRunLock(lockPath, user.username)) {
      const lock = readRunLock(lockPath);
      const who = lock?.owner ? ` (la inició ${lock.owner})` : '';
      audit(c, 'run_blocked', 'test_reports', undefined, `Corrida de tests bloqueada: lock activo${who}`);
      return redirectWithMessage(c, `Ya hay una corrida en curso${who}. Esperá a que termine.`, true);
    }
    let spawnError: string | null = null;
    try {
      audit(c, 'run', 'test_reports', undefined, `Corrida de tests lanzada por ${user.username}`);
      const proc = Bun.spawn([process.execPath, 'run', 'scripts/test-report.ts'], {
        cwd: PANEL_ROOT,
        stdout: 'pipe',
        stderr: 'pipe',
        timeout: 600_000,
      });
      await new Response(proc.stdout).text();
      const stderrText = await new Response(proc.stderr).text();
      const exitCode = await proc.exited;
      if (exitCode !== 0 && exitCode !== 1) {
        spawnError = `El runner terminó con código ${exitCode}. ${stderrText.slice(0, 300)}`;
      }
    } catch (err: any) {
      spawnError = err?.message || String(err);
    } finally {
      releaseRunLock(lockPath);
    }
    if (spawnError) {
      audit(c, 'run_failed', 'test_reports', undefined, `Corrida de tests fallida: ${spawnError}`);
      return redirectWithMessage(c, `La corrida falló: ${spawnError}`, true);
    }
    const report = readTestReport(reportPath);
    if (!report) {
      return redirectWithMessage(c, 'La corrida terminó pero no se pudo leer el reporte generado.', true);
    }
    audit(
      c,
      'run_completed',
      'test_reports',
      undefined,
      `Corrida de tests completada: ${report.totals.pass} pass / ${report.totals.fail} fail / ${report.totals.skip} skip`
    );
    const summary = `${report.totals.pass} pass / ${report.totals.fail} fail / ${report.totals.skip} skip en ${report.totals.durationMs} ms.`;
    return redirectWithMessage(
      c,
      report.totals.fail > 0 ? `Corrida terminada con fallos: ${summary}` : `Corrida completada: ${summary}`,
      report.totals.fail > 0
    );
  }, 'test_reports.manage'));
}
