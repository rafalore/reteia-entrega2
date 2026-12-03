/**
 * connectors-routes.ts - Admin API for external knowledge connectors.
 *
 * Hono sub-router intended to be mounted under
 * /admin/api/knowledge/connectors. Exposes connector CRUD plus sync and
 * connection-test endpoints; the sources each sync produces live in the
 * existing /admin/api/knowledge/sources endpoints of the knowledge base.
 * All routes reuse the prompts module permissions, like knowledge/routes.ts.
 *
 * All user-facing copy is Spanish; code and comments are English.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Hono } from 'hono';
import {
  getKnowledgeConnector,
  listKnowledgeConnectors,
  createKnowledgeConnector,
  deleteKnowledgeConnector,
  type KnowledgeConnector,
} from '../db';
import { syncConnector, testConnector, deleteConnectorSources } from './connectors';

/** Connector types accepted by the API. */
const CONNECTOR_TYPES: KnowledgeConnector['type'][] = ['database', 'gdrive', 'mcp'];

/** Parse a JSON body tolerantly; returns null on invalid JSON. */
async function parseJsonBody(c: any): Promise<Record<string, unknown> | null> {
  try {
    return (await c.req.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * parseConfig - Normalize the `config` field: objects pass through, strings
 * are parsed as JSON. Returns null when the result is not a plain object.
 */
function parseConfig(raw: unknown): Record<string, unknown> | null {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value || '{}');
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Public connector shape: config is never exposed (may hold API keys). */
function connectorPayload(connector: KnowledgeConnector) {
  return {
    id: connector.id,
    company_id: connector.company_id,
    type: connector.type,
    name: connector.name,
    status: connector.status,
    last_sync_at: connector.last_sync_at,
    last_error: connector.last_error,
    created_at: connector.created_at,
  };
}

/**
 * createConnectorRoutes - Build the knowledge connectors admin API router.
 * @param requireAuth - Permission-aware middleware factory from index.ts.
 * @returns A Hono instance with the connector routes mounted.
 */
export function createConnectorRoutes(
  requireAuth: (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => (c: any) => Promise<Response>
) {
  const app = new Hono();

  app.get('/', requireAuth(async (c) => {
    const companyId = Number(c.req.query('company_id') || 1);
    const connectors = listKnowledgeConnectors(companyId).map(connectorPayload);
    return c.json({ success: true, connectors });
  }, 'prompts.view'));

  app.post('/', requireAuth(async (c) => {
    const body = await parseJsonBody(c);
    if (!body) return c.json({ success: false, error: 'Cuerpo inválido' }, 400);
    const type = String(body.type || '');
    if (!CONNECTOR_TYPES.includes(type as KnowledgeConnector['type'])) {
      return c.json({ success: false, error: `Tipo inválido: ${type || '(vacío)'}. Usá database, gdrive o mcp.` }, 400);
    }
    const name = String(body.name || '').trim();
    if (!name) return c.json({ success: false, error: 'Ponle un nombre al conector para reconocerlo después.' }, 400);
    const config = parseConfig(body.config ?? {});
    if (!config) return c.json({ success: false, error: 'La configuración no es un JSON válido.' }, 400);
    const companyId = Number(body.company_id || 1);
    const connector = createKnowledgeConnector(type as KnowledgeConnector['type'], name, JSON.stringify(config), companyId);
    return c.json({
      success: true,
      connector: connectorPayload(connector),
      message: `Conector "${name}" creado. Ahora sincronizalo para traer la información.`,
    });
  }, 'prompts.edit'));

  app.post('/:id/sync', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id'));
    if (!getKnowledgeConnector(id)) {
      return c.json({ success: false, error: 'Conector no encontrado' }, 404);
    }
    const result = await syncConnector(id);
    return c.json(
      { success: result.ok, ok: result.ok, message: result.message, sources_created: result.sourcesCreated },
      result.ok ? 200 : 422
    );
  }, 'prompts.edit'));

  app.post('/:id/test', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id'));
    const connector = getKnowledgeConnector(id);
    if (!connector) {
      return c.json({ success: false, error: 'Conector no encontrado' }, 404);
    }
    const config = parseConfig(connector.config);
    if (!config) {
      return c.json({ success: false, ok: false, message: 'La configuración guardada no es un JSON válido.' }, 422);
    }
    const result = await testConnector(connector.type, config);
    return c.json({ success: result.ok, ok: result.ok, message: result.message }, result.ok ? 200 : 422);
  }, 'prompts.edit'));

  app.delete('/:id', requireAuth(async (c) => {
    const id = parseInt(c.req.param('id'));
    const connector = getKnowledgeConnector(id);
    if (!connector) {
      return c.json({ success: false, error: 'Conector no encontrado' }, 404);
    }
    // Full cleanup: drop the connector and every knowledge source it produced.
    deleteConnectorSources(id);
    deleteKnowledgeConnector(id);
    return c.json({ success: true, message: `Conector "${connector.name}" borrado, junto con sus fuentes de conocimiento.` });
  }, 'prompts.edit'));

  return app;
}
