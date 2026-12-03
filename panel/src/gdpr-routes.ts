/**
 * gdpr-routes.ts - HTTP routes for GDPR/LGPD compliance features.
 *
 * Exposes admin pages for retention policies, data exports and deletion requests,
 * self-service endpoints for the authenticated user, and public cookie-consent APIs.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import type { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import {
  getAllRetentionPolicies,
  upsertRetentionPolicy,
  deleteRetentionPolicy,
  buildPersonalDataInventory,
  exportUserData,
  createDataExportRequest,
  completeDataExport,
  failDataExport,
  getDataExportsByUser,
  getAllDeletionRequests,
  getDeletionRequestById,
  getDataExportById,
  createDeletionRequest,
  approveDeletionRequest,
  rejectDeletionRequest,
  executeDeletionRequest,
  saveCookieConsent,
  getCookieConsentById,
  generateConsentId,
  parseConsentPreferences,
  type ConsentPreferences,
} from './gdpr';
import {
  gdprDashboardPage,
  gdprRetentionPage,
  gdprExportsPage,
  gdprDeletionsPage,
  userPrivacyPage,
  cookieBannerHtml,
  compliancePage,
} from './views';
import { runComplianceChecks, getPersonalDataCounts } from './compliance';
import { audit, hasPermission } from './rbac';
import { buildTenantContext } from './tenant';
import { getUserById } from './auth';

const CONSENT_COOKIE = 'reteia_consent_id';

/**
 * @summary Redirect back to a GDPR admin page with a flash message.
 */
function redirectWithMessage(c: any, path: string, message: string, isError = false) {
  return c.redirect(`${path}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/**
 * @summary True when `actor` may see/manage GDPR data of `targetUserId`:
 * the installation owner sees every tenant, anyone else only users of their
 * own tenant. Fail-closed: no tenant context or unknown target -> false.
 */
function sameTenantScope(actor: any, targetUserId: number | null | undefined): boolean {
  const ctx = buildTenantContext(actor);
  if (!ctx) return false;
  if (ctx.isOwner) return true;
  if (targetUserId == null) return false;
  const target = getUserById(targetUserId);
  return !!target && !!target.tenant_id && target.tenant_id === ctx.tenantId;
}

/**
 * @summary Register GDPR/LGPD routes on the Hono application.
 */
export function registerGdprRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  // ------------------------------------------------------------------------
  // Compliance status (automatic checks)
  // ------------------------------------------------------------------------
  app.get('/admin/compliance', requireAuth(async (c: any, user: any) => {
    const checks = runComplianceChecks();
    const counts = getPersonalDataCounts();
    return renderHtml(c, compliancePage(user, { checks, counts }));
  }, 'gdpr.view'));

  // ------------------------------------------------------------------------
  // Admin dashboard
  // ------------------------------------------------------------------------
  app.get('/admin/gdpr', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const policies = getAllRetentionPolicies();
    return renderHtml(c, gdprDashboardPage(user, { policies, message, isError }));
  }, 'gdpr.view'));

  // ------------------------------------------------------------------------
  // Retention policies
  // ------------------------------------------------------------------------
  app.get('/admin/gdpr/retention', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const policies = getAllRetentionPolicies();
    return renderHtml(c, gdprRetentionPage(user, { policies, message, isError }));
  }, 'gdpr.manage'));

  app.post('/admin/gdpr/retention', requireAuth(async (c: any, user: any) => {
    const body = await c.req.parseBody();
    const tableName = String(body.table_name || '').trim();
    const retentionDays = Number(body.retention_days);
    const purpose = String(body.purpose || '').trim();
    const legalBasis = String(body.legal_basis || 'legitimate_interest').trim();
    const automaticDeletion = body.automatic_deletion === '1' ? 1 : 0;

    if (!tableName || Number.isNaN(retentionDays) || retentionDays < 1) {
      return redirectWithMessage(c, '/admin/gdpr/retention', 'Datos incompletos o inválidos.', true);
    }

    upsertRetentionPolicy({
      table_name: tableName,
      retention_days: retentionDays,
      purpose,
      legal_basis: legalBasis,
      automatic_deletion: automaticDeletion,
    });
    audit(c, 'update', 'data_retention_policy', tableName, `Política de retención actualizada para ${tableName}`);
    return redirectWithMessage(c, '/admin/gdpr/retention', 'Política guardada.');
  }, 'gdpr.manage'));

  app.post('/admin/gdpr/retention/:id/delete', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    if (Number.isNaN(id)) {
      return redirectWithMessage(c, '/admin/gdpr/retention', 'ID inválido.', true);
    }
    deleteRetentionPolicy(id);
    audit(c, 'delete', 'data_retention_policy', String(id), 'Política de retención eliminada');
    return redirectWithMessage(c, '/admin/gdpr/retention', 'Política eliminada.');
  }, 'gdpr.manage'));

  // ------------------------------------------------------------------------
  // Data export requests
  // ------------------------------------------------------------------------
  app.get('/admin/gdpr/exports', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const exports = getDataExportsByUser(user.id);
    return renderHtml(c, gdprExportsPage(user, { exports, message, isError }));
  }, 'gdpr.view'));

  app.post('/admin/gdpr/exports', requireAuth(async (c: any, user: any) => {
    const exportReq = createDataExportRequest(user.id, user.id);
    try {
      const payload = exportUserData(user.id);
      completeDataExport(exportReq.id, payload);
      audit(c, 'create', 'user_data_export', String(exportReq.id), 'Exportación creada desde admin GDPR');
      return redirectWithMessage(c, '/admin/gdpr/exports', 'Exportación lista.');
    } catch (err: any) {
      failDataExport(exportReq.id, err.message);
      return redirectWithMessage(c, '/admin/gdpr/exports', err.message, true);
    }
  }, 'gdpr.view'));

  app.post('/admin/gdpr/exports/:id/complete', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    if (Number.isNaN(id)) return c.json({ error: 'ID inválido.' }, 400);
    const exportReq = getDataExportById(id);
    if (!exportReq || exportReq.user_id !== user.id) return c.json({ error: 'Exportación no encontrada.' }, 404);
    try {
      const payload = exportUserData(user.id);
      completeDataExport(id, payload);
      audit(c, 'create', 'user_data_export', String(id), 'Exportación de datos completada');
      return c.json({ success: true, download_url: `/admin/gdpr/exports/${id}/download` });
    } catch (err: any) {
      failDataExport(id, err.message);
      return c.json({ error: err.message }, 500);
    }
  }, 'gdpr.view'));

  app.get('/admin/gdpr/exports/:id/download', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    if (Number.isNaN(id)) return c.json({ error: 'ID inválido.' }, 400);
    const exportReq = getDataExportsByUser(user.id).find(e => e.id === id);
    if (!exportReq || exportReq.status !== 'ready' || !exportReq.result_json) {
      return c.json({ error: 'Exportación no disponible.' }, 404);
    }
    return c.json(JSON.parse(exportReq.result_json));
  }, 'gdpr.view'));

  // ------------------------------------------------------------------------
  // Deletion requests
  // ------------------------------------------------------------------------
  app.get('/admin/gdpr/deletions', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const requests = getAllDeletionRequests().filter(r => sameTenantScope(user, r.user_id));
    return renderHtml(c, gdprDeletionsPage(user, { requests, message, isError }));
  }, 'gdpr.manage'));

  app.post('/admin/gdpr/deletions/:id/approve', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    if (Number.isNaN(id)) return redirectWithMessage(c, '/admin/gdpr/deletions', 'ID inválido.', true);
    const delReq = getDeletionRequestById(id);
    if (!delReq || !sameTenantScope(user, delReq.user_id)) return redirectWithMessage(c, '/admin/gdpr/deletions', 'Solicitud no encontrada.', true);
    approveDeletionRequest(id, user.id);
    audit(c, 'approve', 'gdpr_deletion_request', String(id), 'Solicitud de eliminación aprobada');
    return redirectWithMessage(c, '/admin/gdpr/deletions', 'Solicitud aprobada.');
  }, 'gdpr.manage'));

  app.post('/admin/gdpr/deletions/:id/reject', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    if (Number.isNaN(id)) return redirectWithMessage(c, '/admin/gdpr/deletions', 'ID inválido.', true);
    const delReq = getDeletionRequestById(id);
    if (!delReq || !sameTenantScope(user, delReq.user_id)) return redirectWithMessage(c, '/admin/gdpr/deletions', 'Solicitud no encontrada.', true);
    const body = await c.req.parseBody();
    rejectDeletionRequest(id, user.id, String(body.reason || '').trim());
    audit(c, 'reject', 'gdpr_deletion_request', String(id), 'Solicitud de eliminación rechazada');
    return redirectWithMessage(c, '/admin/gdpr/deletions', 'Solicitud rechazada.');
  }, 'gdpr.manage'));

  app.post('/admin/gdpr/deletions/:id/execute', requireAuth(async (c: any, user: any) => {
    const id = Number(c.req.param('id'));
    if (Number.isNaN(id)) return redirectWithMessage(c, '/admin/gdpr/deletions', 'ID inválido.', true);
    const delReq = getDeletionRequestById(id);
    if (!delReq || !sameTenantScope(user, delReq.user_id)) return redirectWithMessage(c, '/admin/gdpr/deletions', 'Solicitud no encontrada.', true);
    try {
      const { summary } = executeDeletionRequest(id, user.id);
      audit(c, 'delete', 'gdpr_deletion_request', String(id), `Eliminación ejecutada: ${JSON.stringify(summary)}`);
      return redirectWithMessage(c, '/admin/gdpr/deletions', 'Eliminación ejecutada.');
    } catch (err: any) {
      return redirectWithMessage(c, '/admin/gdpr/deletions', err.message, true);
    }
  }, 'gdpr.manage'));

  // ------------------------------------------------------------------------
  // Personal data inventory API
  // ------------------------------------------------------------------------
  app.get('/admin/api/gdpr/inventory/:userId', requireAuth(async (c: any, user: any) => {
    const userId = Number(c.req.param('userId'));
    if (Number.isNaN(userId)) return c.json({ error: 'ID inválido.' }, 400);
    if (userId !== user.id && !(hasPermission(user.id, 'gdpr.manage') && sameTenantScope(user, userId))) {
      return c.json({ error: 'Sin permiso.' }, 403);
    }
    const inventory = buildPersonalDataInventory(userId);
    return c.json({ success: true, inventory });
  }, 'gdpr.view'));

  // ------------------------------------------------------------------------
  // User self-service privacy page
  // ------------------------------------------------------------------------
  app.get('/admin/profile/gdpr', requireAuth(async (c: any, user: any) => {
    const message = c.req.query('message') || undefined;
    const isError = c.req.query('error') === '1';
    const inventory = buildPersonalDataInventory(user.id);
    const exports = getDataExportsByUser(user.id);
    const requests = getAllDeletionRequests().filter(r => r.user_id === user.id);
    return renderHtml(c, userPrivacyPage(user, { inventory, exports, requests, message, isError }));
  }, 'gdpr.view'));

  app.post('/admin/profile/gdpr/export', requireAuth(async (c: any, user: any) => {
    const exportReq = createDataExportRequest(user.id, user.id);
    try {
      const payload = exportUserData(user.id);
      completeDataExport(exportReq.id, payload);
      audit(c, 'create', 'user_data_export', String(exportReq.id), 'Exportación propia solicitada');
      return redirectWithMessage(c, '/admin/profile/gdpr', 'Exportación lista. Descargala desde el listado.');
    } catch (err: any) {
      failDataExport(exportReq.id, err.message);
      return redirectWithMessage(c, '/admin/profile/gdpr', err.message, true);
    }
  }, 'gdpr.view'));

  app.post('/admin/profile/gdpr/delete', requireAuth(async (c: any, user: any) => {
    createDeletionRequest(user.id, 'Solicitado por el usuario desde su perfil.');
    audit(c, 'create', 'gdpr_deletion_request', String(user.id), 'Solicitud de eliminación propia creada');
    return redirectWithMessage(c, '/admin/profile/gdpr', 'Solicitud de eliminación enviada. Un administrador la revisará.');
  }, 'gdpr.view'));

  // ------------------------------------------------------------------------
  // Public cookie consent endpoints
  // ------------------------------------------------------------------------
  app.post('/api/cookie-consent', async (c: any) => {
    let body: Partial<ConsentPreferences>;
    try {
      body = await c.req.json();
    } catch {
      body = {};
    }
    let consentId = getCookie(c, CONSENT_COOKIE) || generateConsentId();
    const saved = saveCookieConsent(
      consentId,
      body || {},
      c.req.header('x-forwarded-for') || c.req.header('cf-connecting-ip') || '127.0.0.1',
      c.req.header('user-agent') || '',
    );
    setCookie(c, CONSENT_COOKIE, saved.consent_id, {
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'Lax',
      maxAge: 60 * 60 * 24 * 365,
      path: '/',
    });
    return c.json({ success: true, consent_id: saved.consent_id, preferences: parseConsentPreferences(saved) });
  });

  app.get('/api/cookie-consent', async (c: any) => {
    const consentId = getCookie(c, CONSENT_COOKIE);
    const consent = consentId ? getCookieConsentById(consentId) : undefined;
    return c.json({ preferences: parseConsentPreferences(consent) });
  });

  // ------------------------------------------------------------------------
  // Cookie banner snippet (used by views.ts layout)
  // ------------------------------------------------------------------------
  app.get('/api/cookie-banner', async (c: any) => {
    const consentId = getCookie(c, CONSENT_COOKIE);
    const consent = consentId ? getCookieConsentById(consentId) : undefined;
    const preferences = parseConsentPreferences(consent);
    return c.html(cookieBannerHtml(preferences));
  });
}
