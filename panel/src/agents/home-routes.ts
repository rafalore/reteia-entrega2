import type { Hono } from 'hono';
import { getTenantContext } from '../tenant';
import { db, getBlackboardEntry, listWorkflowEvents } from '../db';
import { escapeHtml } from '../views';
import { isHomeAgenticEnabled } from './home-feature';
import { HomeRateLimitError, assertHomeRunAllowed, runHomeChat } from './home-chat';
import { regenerateHomeBrief } from './home-brief';
import { renderHomePage } from './home-view';

const MAX_MESSAGE_CHARS = 4000;

/**
 * @summary Tenant efectivo del request: el dueno opera en 'default'.
 */
function tenantIdOf(c: any): string {
  const ctx = getTenantContext(c);
  return ctx.tenantId ?? 'default';
}

function parseEventPayload(payloadJson: string | null): Record<string, unknown> {
  if (!payloadJson) return {};
  try {
    return JSON.parse(payloadJson) as Record<string, unknown>;
  } catch {
    return { raw: payloadJson };
  }
}

function isTerminalStatus(status: string | undefined): boolean {
  return status === 'awaiting_human' || status === 'failed' || status === 'cancelled' || status === 'completed';
}

/**
 * @summary Agrega el nonce CSP a los <script> inline que no lo tienen.
 * @description Mismo helper que renderHtml de index.ts: el CSP estricto del
 *   middleware de seguridad bloquea cualquier script inline sin nonce, y la
 *   vista del home (chat embebido) incluye uno. Sin esto el chat no arranca
 *   en el browser aunque el flag esté ON.
 */
function injectNonce(html: string, nonce: string | undefined): string {
  if (!nonce) return html;
  return html.replace(/<script(?![^>]*\bnonce=)([^>]*)>/gi, `<script nonce="${escapeHtml(nonce)}"$1>`);
}

export function registerHomeRoutes(
  app: Hono,
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => any
) {
  /**
   * @summary Vista del home agéntico (CW-138, H3): saludo con contexto
   *   temporal, brief del día, cards por dimensión y chat embebido. Con el
   *   flag OFF responde 200 con un CTA al wizard de activación (fail-closed,
   *   coherente con el 404 del POST de chat).
   */
  app.get('/admin/home', requireAuth(async (c: any, user: any) => {
    const tenantId = tenantIdOf(c);
    const nonce = c.get('nonce');
    return c.html(injectNonce(renderHomePage(tenantId, { user }), typeof nonce === 'string' ? nonce : undefined));
  }));

  /**
   * @summary Regenera (o genera) el brief del día a pedido y vuelve al home.
   *   Acción humana explícita: no exige el setting home_brief_enabled (que
   *   gobierna solo la generación automática del tick).
   */
  app.post('/admin/home/brief/regenerate', requireAuth(async (c: any, _user: any) => {
    const tenantId = tenantIdOf(c);
    if (!isHomeAgenticEnabled(tenantId)) {
      return c.json({ ok: false, error: 'Módulo no habilitado' }, 404);
    }
    regenerateHomeBrief(tenantId);
    return c.redirect('/admin/home');
  }));

  /** Lee la respuesta final del nodo reply (blackboard) para el RUN_RESULT. */
  function readReplyText(runId: string, tenantId: string): string {
    try {
      const entry = getBlackboardEntry(runId, 'reply', tenantId);
      if (!entry) return '';
      const artifact = JSON.parse(entry.value_json) as { text?: unknown };
      return typeof artifact?.text === 'string' ? artifact.text : '';
    } catch {
      return '';
    }
  }

  /**
   * @summary Chat del home agéntico (CW-138): POST JSON -> stream SSE con los
   * eventos de la corrida. Fail-closed si el módulo no está habilitado.
   */
  app.post('/admin/home/chat', requireAuth(async (c: any, user: any) => {
    const tenantId = tenantIdOf(c);
    if (!isHomeAgenticEnabled(tenantId)) {
      return c.json({ ok: false, error: 'Módulo no habilitado' }, 404);
    }
    let body: { message?: unknown; idempotency_key?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Body JSON inválido' }, 400);
    }
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) return c.json({ ok: false, error: 'message es obligatorio' }, 422);
    if (message.length > MAX_MESSAGE_CHARS) {
      return c.json({ ok: false, error: `message supera ${MAX_MESSAGE_CHARS} caracteres` }, 422);
    }
    const idempotencyKey = typeof body.idempotency_key === 'string' && body.idempotency_key ? body.idempotency_key : undefined;

    // Rate limit síncrono: devuelve 429 real antes de abrir el stream.
    // Solo lee (no crea la corrida), así que runHomeChat lo vuelve a evaluar.
    try {
      assertHomeRunAllowed(tenantId);
    } catch (err) {
      if (err instanceof HomeRateLimitError) {
        return c.json({ ok: false, error: err.message, limit: err.limit, count: err.count }, 429);
      }
      throw err;
    }

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const encoder = new TextEncoder();
        const send = (obj: Record<string, unknown>) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
          } catch {
            /* stream cerrada por el cliente */
          }
        };
        const sendNewEvents = (runId: string, lastSeq: number): number => {
          for (const ev of listWorkflowEvents(runId, tenantId)) {
            if (ev.seq <= lastSeq) continue;
            lastSeq = ev.seq;
            send({ type: ev.type, ...parseEventPayload(ev.payload_json) });
          }
          return lastSeq;
        };
        try {
          const result = await runHomeChat({
            tenantId,
            message,
            userId: typeof user?.id === 'number' ? user.id : 0,
            username: user?.username,
            idempotencyKey,
          });
          const runId = result.runId;
          if (!runId) {
            send({ type: 'RUN_ERROR', error: 'La corrida no devolvió runId' });
            return;
          }
          send({ type: 'RUN_ACCEPTED', run_id: runId });
          let lastSeq = 0;
          let drained = false;
          for (let i = 0; i < 400 && !drained; i += 1) {
            lastSeq = sendNewEvents(runId, lastSeq);
            if (i >= 2) {
              const row = db
                .query<{ status: string }, [string, string]>(`SELECT status FROM agent_runs WHERE id = ? AND tenant_id = ?`)
                .get(runId, tenantId);
              if (row && isTerminalStatus(row.status)) {
                sendNewEvents(runId, lastSeq);
                if (row.status === 'completed') {
                  const text = readReplyText(runId, tenantId);
                  if (text) send({ type: 'RUN_RESULT', text });
                }
                drained = true;
              }
            }
            if (!drained) await new Promise((r) => setTimeout(r, 150));
          }
          if (!drained) send({ type: 'RUN_ERROR', error: 'Timeout esperando eventos de la corrida' });
        } catch (err) {
          if (err instanceof HomeRateLimitError) {
            send({ type: 'RUN_ERROR', error: err.message, limit: err.limit, count: err.count });
          } else {
            send({ type: 'RUN_ERROR', error: err instanceof Error ? err.message : 'Error interno' });
          }
        } finally {
          try {
            controller.close();
          } catch {
            /* ya cerrada */
          }
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  }));
}
