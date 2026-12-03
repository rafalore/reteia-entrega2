/**
 * connectors.test.ts - Tests for external knowledge connectors.
 *
 * Covers the connector CRUD, the widened knowledge_sources type CHECK, the
 * SQLite database sync (including replace-on-resync), gdrive/mcp syncs with
 * mocked fetch implementations, connection validation and the admin routes
 * (create, sync, test, delete-along-with-sources). Network is never touched.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import './test-env';
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  db,
  createKnowledgeSource,
  listKnowledgeSources,
  createKnowledgeConnector,
  getKnowledgeConnector,
  listKnowledgeConnectors,
  deleteKnowledgeConnector,
  updateKnowledgeConnectorStatus,
} from '../db';
import { syncConnector, testConnector, deleteConnectorSources, type FetchLike } from './connectors';
import { createConnectorRoutes } from './connectors-routes';
import { buildMinimalXlsx } from './test-fixtures';

const COMPANY = 9501;
const tempDirs: string[] = [];

/** requireAuth stand-in: injects a fixed admin user like routes.test.ts does. */
const requireAuth = (handler: (c: any, user: any) => Promise<Response> | Response) => {
  return async (c: any) => {
    const user = { username: 'tester', role: 'admin' };
    c.set('user', user);
    return handler(c, user);
  };
};
const app = createConnectorRoutes(requireAuth as any);

/** Create a throwaway SQLite database with one populated table. */
function makeTempDatabase(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kc-test-'));
  tempDirs.push(dir);
  const path = join(dir, 'origen.db');
  const external = new Database(path);
  external.exec(`
    CREATE TABLE clientes (id INTEGER PRIMARY KEY, nombre TEXT, email TEXT);
    INSERT INTO clientes (nombre, email) VALUES
      ('Comway SRL', 'info@comway.example'),
      ('Reteia SA', 'hola@reteia.example');
  `);
  external.close();
  return path;
}

/** Mocked fetch that answers the two gdrive calls (file list + download). */
const gdriveFetch: FetchLike = async (input: any) => {
  const url = String(input);
  if (url.includes('/files?')) {
    return new Response(
      JSON.stringify({ files: [{ id: 'f1', name: 'notas.txt', mimeType: 'text/plain' }] }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }
  if (url.includes('alt=media')) {
    return new Response('Contenido del archivo de prueba de Drive', { status: 200 });
  }
  return new Response('not found', { status: 404 });
};

/** Mocked fetch that answers the MCP JSON-RPC handshake and resource reads. */
const mcpFetch: FetchLike = async (_input: any, init?: any) => {
  const body = JSON.parse(String(init?.body || '{}'));
  const base = { jsonrpc: '2.0', id: body.id ?? 0 };
  if (body.method === 'initialize') {
    return new Response(JSON.stringify({ ...base, result: { protocolVersion: '2025-03-26', capabilities: {} } }), { status: 200 });
  }
  if (body.method === 'notifications/initialized') {
    return new Response('', { status: 202 });
  }
  if (body.method === 'resources/list') {
    return new Response(JSON.stringify({ ...base, result: { resources: [{ uri: 'docs://guia' }] } }), { status: 200 });
  }
  if (body.method === 'resources/read') {
    return new Response(
      JSON.stringify({ ...base, result: { contents: [{ text: 'Texto del recurso MCP de prueba' }] } }),
      { status: 200 }
    );
  }
  return new Response(JSON.stringify({ ...base, error: { message: 'método desconocido' } }), { status: 200 });
};

describe('knowledge connectors', () => {
  beforeAll(() => {
    // db.ts bootstraps the full schema (incl. knowledge_connectors) at import.
    db.prepare('DELETE FROM knowledge_connectors WHERE company_id = ?').run(COMPANY);
    db.prepare("DELETE FROM knowledge_sources WHERE company_id = ? AND uri LIKE 'connector:%'").run(COMPANY);
  });

  beforeEach(() => {
    db.prepare('DELETE FROM knowledge_connectors WHERE company_id = ?').run(COMPANY);
    db.prepare("DELETE FROM knowledge_sources WHERE company_id = ? AND uri LIKE 'connector:%'").run(COMPANY);
  });

  afterAll(() => {
    db.prepare('DELETE FROM knowledge_connectors WHERE company_id = ?').run(COMPANY);
    db.prepare("DELETE FROM knowledge_sources WHERE company_id = ? AND uri LIKE 'connector:%'").run(COMPANY);
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  });

  it('creates, reads, lists, updates and deletes connectors', () => {
    const created = createKnowledgeConnector('database', 'Base de clientes', JSON.stringify({ path: '/tmp/x.db' }), COMPANY);
    expect(created.id).toBeGreaterThan(0);
    expect(created.status).toBe('pending');
    expect(created.company_id).toBe(COMPANY);
    expect(getKnowledgeConnector(created.id)?.name).toBe('Base de clientes');
    createKnowledgeConnector('mcp', 'Docs internos', '{}', COMPANY);
    expect(listKnowledgeConnectors(COMPANY).length).toBe(2);
    expect(listKnowledgeConnectors(99999).length).toBe(0);
    updateKnowledgeConnectorStatus(created.id, 'error', 'algo falló', '2026-09-04T00:00:00.000Z');
    const updated = getKnowledgeConnector(created.id)!;
    expect(updated.status).toBe('error');
    expect(updated.last_error).toBe('algo falló');
    expect(updated.last_sync_at).toBe('2026-09-04T00:00:00.000Z');
    deleteKnowledgeConnector(created.id);
    expect(getKnowledgeConnector(created.id)).toBeUndefined();
  });

  it('schema has the widened type CHECK (migration applied)', () => {
    const row = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='knowledge_sources'")
      .get() as { sql: string };
    expect(row.sql).toContain("'database'");
    expect(row.sql).toContain("'gdrive'");
    expect(row.sql).toContain("'mcp'");
    expect(row.sql).toContain("'text'");
  });

  it('createKnowledgeSource accepts the new types text and database', () => {
    const a = createKnowledgeSource('text', 'manual', 'Texto libre de prueba', 'ready', COMPANY);
    const b = createKnowledgeSource('database', 'connector:0:prueba', 'Tabla x: a | b', 'ready', COMPANY);
    expect(a.type).toBe('text');
    expect(b.type).toBe('database');
    db.prepare('DELETE FROM knowledge_sources WHERE id IN (?, ?)').run(a.id, b.id);
  });

  it('syncs a SQLite database into a knowledge source and re-sync replaces it', async () => {
    const path = makeTempDatabase();
    const connector = createKnowledgeConnector('database', 'Origen', JSON.stringify({ path }), COMPANY);
    const first = await syncConnector(connector.id);
    expect(first.ok).toBe(true);
    expect(first.sourcesCreated).toBe(1);
    const sources = listKnowledgeSources(COMPANY).filter((s) => s.type === 'database');
    expect(sources.length).toBe(1);
    expect(sources[0].uri).toBe(`connector:${connector.id}:Origen`);
    expect(sources[0].status).toBe('ready');
    expect(sources[0].extracted_text).toContain('Tabla clientes:');
    expect(sources[0].extracted_text).toContain('Comway SRL');
    expect(getKnowledgeConnector(connector.id)!.status).toBe('ready');
    expect(getKnowledgeConnector(connector.id)!.last_error).toBeNull();

    const second = await syncConnector(connector.id);
    expect(second.ok).toBe(true);
    expect(listKnowledgeSources(COMPANY).filter((s) => s.type === 'database').length).toBe(1);
  });

  it('marks the connector as error with a clear message when the .db is missing', async () => {
    const connector = createKnowledgeConnector('database', 'Fantasma', JSON.stringify({ path: '/no/existe.db' }), COMPANY);
    const result = await syncConnector(connector.id);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('No encontramos el archivo');
    const updated = getKnowledgeConnector(connector.id)!;
    expect(updated.status).toBe('error');
    expect(updated.last_error).toContain('No encontramos el archivo');
  });

  it('fails gdrive sync without api_key with a clear message', async () => {
    const connector = createKnowledgeConnector('gdrive', 'Drive', JSON.stringify({}), COMPANY);
    const result = await syncConnector(connector.id, gdriveFetch);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Falta la API key de Google');
    expect(getKnowledgeConnector(connector.id)!.status).toBe('error');
  });

  it('syncs gdrive files with a mocked fetch', async () => {
    const connector = createKnowledgeConnector('gdrive', 'Drive Mkt', JSON.stringify({ api_key: 'k', folder_id: 'folder1' }), COMPANY);
    const result = await syncConnector(connector.id, gdriveFetch);
    expect(result.ok).toBe(true);
    expect(result.sourcesCreated).toBe(1);
    const sources = listKnowledgeSources(COMPANY).filter((s) => s.type === 'gdrive');
    expect(sources.length).toBe(1);
    expect(sources[0].uri).toBe(`connector:${connector.id}:f1`);
    expect(sources[0].extracted_text).toContain('Contenido del archivo de prueba de Drive');
  });

  it('syncs Google Sheets (CSV export) and XLSX files from gdrive', async () => {
    const sheetCsv = 'Nombre | Email\nComway SRL | info@comway.example';
    const xlsx = buildMinimalXlsx([['Servicio', 'Estado'], ['Internet dedicado', 'Activo']]);
    const sheetsFetch: FetchLike = async (input: any) => {
      const url = String(input);
      if (url.includes('/files?')) {
        return new Response(
          JSON.stringify({
            files: [
              { id: 's1', name: 'Clientes', mimeType: 'application/vnd.google-apps.spreadsheet' },
              { id: 'x1', name: 'Plan.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('alt=media')) {
        if (url.includes('/s1?')) return new Response(sheetCsv, { status: 200 });
        if (url.includes('/x1?')) return new Response(new Uint8Array(xlsx), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };
    const connector = createKnowledgeConnector('gdrive', 'Drive Sheets', JSON.stringify({ api_key: 'k', folder_id: 'folder1' }), COMPANY);
    const result = await syncConnector(connector.id, sheetsFetch);
    expect(result.ok).toBe(true);
    expect(result.sourcesCreated).toBe(2);
    const sources = listKnowledgeSources(COMPANY).filter((s) => s.type === 'gdrive');
    const bySuffix = Object.fromEntries(sources.map((s) => [s.uri, s]));
    expect(bySuffix[`connector:${connector.id}:s1`].extracted_text).toContain('Comway SRL | info@comway.example');
    expect(bySuffix[`connector:${connector.id}:x1`].extracted_text).toContain('Servicio | Estado');
    expect(bySuffix[`connector:${connector.id}:x1`].extracted_text).toContain('Internet dedicado | Activo');
  });

  it('syncs MCP resources with a mocked fetch', async () => {
    const connector = createKnowledgeConnector(
      'mcp',
      'Docs MCP',
      JSON.stringify({ url: 'https://mcp.example.com/mcp', api_key: 'sekret' }),
      COMPANY
    );
    const result = await syncConnector(connector.id, mcpFetch);
    expect(result.ok).toBe(true);
    const sources = listKnowledgeSources(COMPANY).filter((s) => s.type === 'mcp');
    expect(sources.length).toBe(1);
    expect(sources[0].uri).toBe(`connector:${connector.id}:resources`);
    expect(sources[0].extracted_text).toContain('Texto del recurso MCP de prueba');
  });

  it('testConnector validates configs without writing anything', async () => {
    expect((await testConnector('database', {})).ok).toBe(false);
    const path = makeTempDatabase();
    const dbOk = await testConnector('database', { path });
    expect(dbOk.ok).toBe(true);
    expect((await testConnector('database', { path: '/no/existe.db' })).ok).toBe(false);

    expect((await testConnector('gdrive', {}, gdriveFetch)).message).toContain('Falta la API key');
    expect((await testConnector('gdrive', { api_key: 'k' }, gdriveFetch)).ok).toBe(true);
    expect((await testConnector('gdrive', { api_key: 'k' }, async () => new Response('x', { status: 403 }))).ok).toBe(false);

    expect((await testConnector('mcp', {})).ok).toBe(false);
    expect((await testConnector('mcp', { url: 'ftp://x' })).ok).toBe(false);
    expect((await testConnector('mcp', { url: 'https://mcp.example.com/mcp' }, mcpFetch)).ok).toBe(true);
    expect(listKnowledgeSources(COMPANY).filter((s) => s.type === 'mcp').length).toBe(0);
  });

  it('deleteConnectorSources removes only the connector-owned sources', async () => {
    const path = makeTempDatabase();
    const connector = createKnowledgeConnector('database', 'Origen', JSON.stringify({ path }), COMPANY);
    await syncConnector(connector.id);
    const other = createKnowledgeSource('website', 'https://example.com', 'texto', 'ready', COMPANY);
    deleteConnectorSources(connector.id);
    const remaining = listKnowledgeSources(COMPANY);
    expect(remaining.some((s) => s.uri === `connector:${connector.id}:Origen`)).toBe(false);
    expect(remaining.some((s) => s.id === other.id)).toBe(true);
    db.prepare('DELETE FROM knowledge_sources WHERE id = ?').run(other.id);
  });

  describe('admin routes', () => {
    it('POST / creates a connector, GET / lists it without config', async () => {
      const res = await app.request('/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ company_id: COMPANY, type: 'gdrive', name: 'Drive Ventas', config: { api_key: 'k' } }),
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.connector.name).toBe('Drive Ventas');
      expect(data.connector.config).toBeUndefined();

      const list = await app.request(`/?company_id=${COMPANY}`);
      const listData = await list.json();
      expect(listData.success).toBe(true);
      expect(listData.connectors.length).toBe(1);
      expect(listData.connectors[0].config).toBeUndefined();
    });

    it('POST / rejects invalid type, empty name and invalid config JSON', async () => {
      const bad = async (body: any) => {
        const res = await app.request('/', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        return res.status;
      };
      expect(await bad({ company_id: COMPANY, type: 'ftp', name: 'x' })).toBe(400);
      expect(await bad({ company_id: COMPANY, type: 'gdrive', name: ' ' })).toBe(400);
      expect(await bad({ company_id: COMPANY, type: 'gdrive', name: 'x', config: '{oops' })).toBe(400);
    });

    it('POST /:id/sync syncs and DELETE /:id also removes its sources', async () => {
      const path = makeTempDatabase();
      const create = await app.request('/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ company_id: COMPANY, type: 'database', name: 'Origen API', config: { path } }),
      });
      const { connector } = await create.json();

      const sync = await app.request(`/${connector.id}/sync`, { method: 'POST' });
      expect(sync.status).toBe(200);
      const syncData = await sync.json();
      expect(syncData.ok).toBe(true);
      expect(listKnowledgeSources(COMPANY).filter((s) => s.type === 'database').length).toBe(1);

      const test = await app.request(`/${connector.id}/test`, { method: 'POST' });
      expect(test.status).toBe(200);
      expect((await test.json()).ok).toBe(true);

      const del = await app.request(`/${connector.id}`, { method: 'DELETE' });
      expect(del.status).toBe(200);
      expect(getKnowledgeConnector(connector.id)).toBeUndefined();
      expect(listKnowledgeSources(COMPANY).filter((s) => s.type === 'database').length).toBe(0);
    });

    it('returns 404 for unknown connectors', async () => {
      expect((await app.request('/999999/sync', { method: 'POST' })).status).toBe(404);
      expect((await app.request('/999999/test', { method: 'POST' })).status).toBe(404);
      expect((await app.request('/999999', { method: 'DELETE' })).status).toBe(404);
    });
  });
});
