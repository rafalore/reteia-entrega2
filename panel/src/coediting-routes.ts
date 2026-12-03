/**
 * coediting-routes.ts - HTTP routes for real-time draft co-editing.
 *
 * Provides REST endpoints to publish cursor positions and field edits, a state
 * endpoint to fetch the current co-editing snapshot, and an SSE stream that
 * reuses the existing collision lock event channel to broadcast cursor-moved,
 * field-edited, and lock events for a given draft.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import {
  updateCursorPosition,
  listCursorPositions,
  saveFieldEdit,
  getLatestFieldEdits,
  type CoeditingCursor,
  type CoeditingFieldEdit,
} from './coediting';
import { onCollisionLockEvent, type CollisionLockEvent, isLocked } from './db';

/**
 * Type of the authentication middleware used across the panel.
 */
export type AuthMiddleware = (
  handler: (c: any, user: any) => Response | Promise<Response>,
  ...permissions: string[]
) => (c: any) => Response | Promise<Response>;

/**
 * Validates and coerces a draft_id query/body parameter.
 *
 * @param raw - Raw input value.
 * @returns Parsed draft id, or NaN if invalid.
 */
function parseDraftId(raw: unknown): number {
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : NaN;
}

/**
 * Extracts the current session id from Hono context cookies.
 *
 * @param c - Hono context.
 * @returns Session cookie value or empty string.
 */
function getSessionId(c: any): string {
  return getCookie(c, 'session') || '';
}

/**
 * Builds the current co-editing state for a draft.
 *
 * @param draftId - Draft identifier.
 * @returns Object with cursor positions, latest field edits, and active lock.
 */
function buildCoeditingState(draftId: number): {
  draftId: number;
  cursors: CoeditingCursor[];
  fieldEdits: CoeditingFieldEdit[];
  lock: { username: string; userId: number; expiresAt: string } | null;
} {
  const cursors = listCursorPositions(draftId);
  const fieldEdits = getLatestFieldEdits(draftId);
  const lock = isLocked('draft', String(draftId));
  return {
    draftId,
    cursors,
    fieldEdits,
    lock: lock
      ? { username: lock.username || '', userId: lock.locked_by, expiresAt: lock.expires_at }
      : null,
  };
}

/**
 * Registers co-editing routes on a Hono application.
 *
 * @param app - Hono application instance.
 * @param requireAuth - Panel authentication middleware.
 */
export function registerCoeditingRoutes(app: Hono, requireAuth: AuthMiddleware): void {
  /**
   * POST /admin/api/coediting/cursor
   *
   * Body: { draft_id: number, cursor_range?: { start?, end?, field? } }
   *
   * Updates the cursor position for the current user and broadcasts a
   * cursor-moved event to all listeners on the same draft.
   */
  app.post('/admin/api/coediting/cursor', requireAuth(async (c, user) => {
    try {
      const body = await c.req.json().catch(() => ({}));
      const draftId = parseDraftId(body.draft_id);
      if (Number.isNaN(draftId)) {
        return c.json({ success: false, error: 'draft_id es obligatorio y debe ser un número.' }, 400);
      }
      const cursorRange = body.cursor_range || {};
      const position = updateCursorPosition(draftId, user.id, user.username, cursorRange);
      return c.json({ success: true, cursor: position });
    } catch (err: any) {
      return c.json({ success: false, error: err?.message || 'Error al actualizar el cursor.' }, 500);
    }
  }));

  /**
   * POST /admin/api/coediting/field
   *
   * Body: { draft_id: number, field_name: string, value: string }
   *
   * Saves a field-level edit for the current user and broadcasts a
   * field-edited event to all listeners on the same draft.
   */
  app.post('/admin/api/coediting/field', requireAuth(async (c, user) => {
    try {
      const body = await c.req.json().catch(() => ({}));
      const draftId = parseDraftId(body.draft_id);
      if (Number.isNaN(draftId)) {
        return c.json({ success: false, error: 'draft_id es obligatorio y debe ser un número.' }, 400);
      }
      const fieldName = String(body.field_name || '').trim();
      if (!fieldName) {
        return c.json({ success: false, error: 'field_name es obligatorio.' }, 400);
      }
      const value = String(body.value ?? '');
      const edit = saveFieldEdit(draftId, user.id, user.username, fieldName, value);
      return c.json({ success: true, edit });
    } catch (err: any) {
      return c.json({ success: false, error: err?.message || 'Error al guardar la edición.' }, 500);
    }
  }));

  /**
   * GET /admin/api/coediting/state?draft_id=...
   *
   * Returns the current co-editing snapshot: cursor positions, latest field
   * edits, and any active collision lock for the draft.
   */
  app.get('/admin/api/coediting/state', requireAuth((c) => {
    const draftId = parseDraftId(c.req.query('draft_id'));
    if (Number.isNaN(draftId)) {
      return c.json({ success: false, error: 'draft_id es obligatorio y debe ser un número.' }, 400);
    }
    return c.json({ success: true, state: buildCoeditingState(draftId) });
  }));

  /**
   * GET /admin/api/coediting/stream?draft_id=...
   *
   * SSE endpoint that emits cursor-moved, field-edited, lock-acquired, and
   * lock-released events for a single draft. It reuses the existing collision
   * lock event channel so lock and co-editing events are kept in sync.
   */
  app.get('/admin/api/coediting/stream', requireAuth((c) => {
    const draftId = parseDraftId(c.req.query('draft_id'));
    if (Number.isNaN(draftId)) {
      return c.json({ success: false, error: 'draft_id es obligatorio y debe ser un número.' }, 400);
    }

    const encoder = new TextEncoder();
    let unsubscribe: (() => void) | undefined;

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: 'connected', draftId }) }\n\n`)
        );

        const listener = (event: CollisionLockEvent) => {
          if (event.resourceType === 'draft' && String(event.resourceId) === String(draftId)) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
          }
        };
        unsubscribe = onCollisionLockEvent(listener);
      },
      cancel() {
        if (typeof unsubscribe === 'function') {
          unsubscribe();
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  }));
}

/**
 * Creates a standalone Hono app pre-configured with co-editing routes.
 *
 * Useful for tests or for mounting the routes under a custom prefix without
 * touching the main application registry.
 *
 * @returns Hono application with co-editing routes registered.
 */
export function createCoeditingApp(): Hono {
  const app = new Hono();

  // Test-friendly auth middleware: reads user credentials from headers.
  const testRequireAuth: AuthMiddleware = (handler) => async (c) => {
    const userId = Number(c.req.header('x-test-user-id'));
    const username = c.req.header('x-test-username') || 'test-user';
    if (!userId) {
      return c.json({ error: 'No autenticado.' }, 401);
    }
    return handler(c, { id: userId, username });
  };

  registerCoeditingRoutes(app, testRequireAuth);
  return app;
}
