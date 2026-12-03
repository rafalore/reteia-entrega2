/*
 * job-handlers.ts - Built-in job handler registry for the worker.
 *
 * Slice S8b of the cloud multi-tenant roadmap: the worker process
 * (scripts/worker.ts) imports this registry and passes it to runWorker.
 * Add real handlers (content generation, publishing, embeddings) here as
 * they land; each handler receives (payload, ctx) with the job's tenantId,
 * jobId and a dedicated DB connection.
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: jobs.ts,
 * scripts/worker.ts.
 * License: see the LICENSE file at the project root.
 */
import type { JobHandlers } from './jobs';
import { logger } from './logger';

/**
 * @summary Built-in handlers available to the standalone worker.
 *
 * 'test.echo' is a template/example handler: it logs the payload message.
 * Real job types (generation, publishing, embeddings) register alongside it.
 */
export const builtinJobHandlers: JobHandlers = {
  'test.echo': async (payload, ctx) => {
    const message =
      payload && typeof payload === 'object'
        ? String((payload as { message?: unknown }).message ?? '')
        : '';
    logger.info(`[jobs] test.echo tenant=${ctx.tenantId} job=${ctx.jobId}: ${message}`);
  },
};
