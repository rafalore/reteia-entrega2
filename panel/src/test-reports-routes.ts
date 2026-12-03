/**
 * test-reports-routes.ts - Admin UI and API routes for test reports.
 *
 * Wires the test-reports module into the Hono app under /admin/reports/tests
 * and exposes JSON endpoints under /admin/api/reports/tests.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { resolve } from 'path';
import { existsSync } from 'fs';
import { audit } from './rbac';
import {
  REPORTS_DIR,
  runTestsAndCollectCoverage,
  saveTestReport,
  listTestReports,
  getTestReportById,
  deleteTestReport,
  getCoverageTrend,
  detectFlakyTests,
} from './test-reports';
import * as views from './views';

export function registerTestReportsRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response
) {
  // Serve persisted HTML/LCOV reports. Protected by the view permission.
  app.get('/reports/*', requireAuth(async (c) => {
    const relativePath = c.req.path.replace(/^\/reports\//, '');
    const reportsDir = resolve(REPORTS_DIR);
    const filePath = resolve(reportsDir, relativePath);
    if (!filePath.startsWith(reportsDir + '/')) return c.notFound();
    if (!existsSync(filePath)) return c.notFound();
    const file = Bun.file(filePath);
    return new Response(file);
  }, 'test_reports.view'));

  app.get('/admin/reports/tests', requireAuth(async (c, user) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const reports = listTestReports(50);
    const trend = getCoverageTrend(20);
    const flaky = detectFlakyTests(10);
    return renderHtml(c, views.testReportsPage(user, reports, trend, flaky, message, isError));
  }, 'test_reports.view'));

  app.post('/admin/reports/tests/run', requireAuth(async (c, user) => {
    try {
      const result = await runTestsAndCollectCoverage();
      const report = await saveTestReport(result);
      audit(c, 'run', 'test_reports', report.id, `Test run completed: ${result.passed} pass, ${result.failed} fail, ${result.coveragePercent ?? 0}% coverage`);
      return c.redirect(`/admin/reports/tests/${report.id}?message=${encodeURIComponent('Reporte generado correctamente.')}&error=0`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      audit(c, 'run_failed', 'test_reports', undefined, `Test run failed: ${message}`);
      return c.redirect(`/admin/reports/tests?message=${encodeURIComponent('Error al ejecutar tests: ' + message)}&error=1`);
    }
  }, 'test_reports.manage'));

  app.get('/admin/reports/tests/:id', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    if (Number.isNaN(id)) return c.redirect('/admin/reports/tests?message=ID+inv%C3%A1lido&error=1');
    const report = getTestReportById(id);
    if (!report) return c.notFound();
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    return renderHtml(c, views.testReportDetailPage(user, report, message, isError));
  }, 'test_reports.view'));

  app.post('/admin/reports/tests/:id/delete', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    if (Number.isNaN(id)) return c.redirect('/admin/reports/tests?message=ID+inv%C3%A1lido&error=1');
    const report = getTestReportById(id);
    if (!report) return c.notFound();
    deleteTestReport(id);
    audit(c, 'delete', 'test_reports', id, `Test report deleted: run ${report.started_at}`);
    return c.redirect('/admin/reports/tests?message=' + encodeURIComponent('Reporte eliminado.') + '&error=0');
  }, 'test_reports.manage'));

  // JSON API endpoints
  app.get('/admin/api/reports/tests', requireAuth(async (c) => {
    const limit = parseInt(c.req.query('limit') || '50', 10);
    const offset = parseInt(c.req.query('offset') || '0', 10);
    const reports = listTestReports(Number.isNaN(limit) ? 50 : limit, Number.isNaN(offset) ? 0 : offset);
    return c.json({ success: true, reports });
  }, 'test_reports.view'));

  app.post('/admin/api/reports/tests/run', requireAuth(async (c, user) => {
    try {
      const result = await runTestsAndCollectCoverage();
      const report = await saveTestReport(result);
      audit(c, 'run', 'test_reports', report.id, `API test run completed: ${result.passed} pass, ${result.failed} fail`);
      return c.json({ success: true, report });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      audit(c, 'run_failed', 'test_reports', undefined, `API test run failed: ${message}`);
      return c.json({ success: false, error: message }, 500);
    }
  }, 'test_reports.manage'));

  app.get('/admin/api/reports/tests/:id', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id') || '', 10);
    if (Number.isNaN(id)) return c.json({ success: false, error: 'ID inválido' }, 400);
    const report = getTestReportById(id);
    if (!report) return c.json({ success: false, error: 'Reporte no encontrado' }, 404);
    return c.json({ success: true, report });
  }, 'test_reports.view'));

  app.delete('/admin/api/reports/tests/:id', requireAuth(async (c, user) => {
    const id = parseInt(c.req.param('id') || '', 10);
    if (Number.isNaN(id)) return c.json({ success: false, error: 'ID inválido' }, 400);
    const report = getTestReportById(id);
    if (!report) return c.json({ success: false, error: 'Reporte no encontrado' }, 404);
    deleteTestReport(id);
    audit(c, 'delete', 'test_reports', id, `API test report deleted: run ${report.started_at}`);
    return c.json({ success: true });
  }, 'test_reports.manage'));

  app.get('/admin/api/reports/tests/trend', requireAuth(async (c) => {
    const points = parseInt(c.req.query('points') || '20', 10);
    const trend = getCoverageTrend(Number.isNaN(points) ? 20 : points);
    return c.json({ success: true, trend });
  }, 'test_reports.view'));

  app.get('/admin/api/reports/tests/flaky', requireAuth(async (c) => {
    const recent = parseInt(c.req.query('recent') || '10', 10);
    const flaky = detectFlakyTests(Number.isNaN(recent) ? 10 : recent);
    return c.json({ success: true, flaky });
  }, 'test_reports.view'));
}
