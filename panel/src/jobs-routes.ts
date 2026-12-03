/**
 * jobs-routes.ts - Admin UI routes for the persistent job queue (slice S8d).
 *
 * Wires the jobs module (src/jobs.ts) into the Hono app:
 *   GET  /admin/jobs              -> listado de la cola (tenant-scoped; el
 *                                    dueno ve todos los tenants con columna
 *                                    tenant). Filtro opt ?status=.
 *   GET  /admin/jobs/:id          -> detalle de un trabajo (404 si no existe o
 *                                    es de otro tenant, fail-closed).
 *   POST /admin/jobs/:id/retry    -> reencola un trabajo failed/dead (409 con
 *                                    microcopy humano si no es retriable).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { db } from './db';
import { getJob, listJobs, retryJob, type JobStatus } from './jobs';
import { getTenantContext } from './tenant';
import { audit } from './rbac';
import * as views from './views';

const JOB_STATUSES: JobStatus[] = ['pending', 'running', 'done', 'failed', 'dead'];

export function registerJobsRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any,
  renderHtml: (c: any, html: string, status?: number) => Response
) {
  app.get('/admin/jobs', requireAuth(async (c, user) => {
    const ctx = getTenantContext(c);
    const statusParam = c.req.query('status') ?? '';
    const status = (JOB_STATUSES as string[]).includes(statusParam) ? (statusParam as JobStatus) : undefined;
    const jobs = ctx.isOwner
      ? listJobs(db, { status })
      : listJobs(db, { tenantId: ctx.tenantId!, status });
    return renderHtml(c, views.jobsListPage(user, jobs, ctx.isOwner, status));
  }));

  app.get('/admin/jobs/:id', requireAuth(async (c, user) => {
    const ctx = getTenantContext(c);
    const job = getJob(db, c.req.param('id'));
    if (!job || (!ctx.isOwner && job.tenant_id !== ctx.tenantId)) return c.notFound();
    const message = c.req.query('message') || undefined;
    return renderHtml(c, views.jobDetailPage(user, job, message));
  }));

  app.post('/admin/jobs/:id/retry', requireAuth(async (c, user) => {
    const ctx = getTenantContext(c);
    const id = c.req.param('id');
    const job = getJob(db, id);
    if (!job || (!ctx.isOwner && job.tenant_id !== ctx.tenantId)) return c.notFound();
    const result = retryJob(db, id);
    if (!result.ok) {
      return renderHtml(c, views.jobDetailPage(user, job, undefined, result.error), 409);
    }
    audit(c, 'retry', 'job', id, `Job reencolado manualmente (type: ${job.type}, tenant: ${job.tenant_id})`);
    return c.redirect(
      `/admin/jobs/${encodeURIComponent(id)}?message=${encodeURIComponent('Trabajo reencolado. Va a volver a procesarse en la próxima pasada del worker.')}`
    );
  }));
}
