/**
 * connectors.ts - Sync logic for external knowledge connectors.
 *
 * A connector is an external source that feeds the brand knowledge base:
 * a local SQLite database, a Google Drive folder or an MCP server. Each sync
 * extracts plain text and (re)creates `knowledge_sources` rows of type
 * `database`, `gdrive` or `mcp` with a `connector:{id}:` uri prefix, so one
 * connector always maps to the same replaceable set of sources.
 *
 * All user-facing copy is Spanish; code and comments are English. Network
 * access goes through an injectable fetch implementation so tests stay
 * hermetic.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Database } from 'bun:sqlite';
import { existsSync } from 'fs';
import {
  db,
  createKnowledgeSource,
  getKnowledgeConnector,
  updateKnowledgeConnectorStatus,
  type KnowledgeConnector,
} from '../db';
import { extractPdfText, extractDocxText, extractXlsxText } from './ingest';

/** Upper bound of extracted text stored per source row (mirrors ingest.ts). */
const MAX_TEXT_LENGTH = 20000;

/** Rows sampled per table when syncing a SQLite database connector. */
const MAX_TABLE_ROWS = 50;

/** Network timeout for gdrive/mcp calls, in milliseconds. */
const FETCH_TIMEOUT_MS = 30000;

/** Minimal fetch signature so tests can inject a mocked implementation. */
export type FetchLike = (input: any, init?: any) => Promise<Response>;

/** Result of a connector sync. */
export interface SyncResult {
  ok: boolean;
  message: string;
  sourcesCreated: number;
}

/** Result of a connection test (no data is written). */
export interface ConnectorTestResult {
  ok: boolean;
  message: string;
}

/** One extracted knowledge source produced by a sync run. */
interface ExtractedSource {
  uri: string;
  text: string;
}

/**
 * quoteIdent - Quote a SQLite identifier (table name) for safe interpolation.
 */
function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * connectorUri - Build the canonical uri for a source owned by a connector.
 */
function connectorUri(connectorId: number, suffix: string): string {
  return `connector:${connectorId}:${suffix}`;
}

/**
 * deleteConnectorSources - Remove every knowledge source owned by a connector.
 * @param connectorId - Connector identifier.
 */
export function deleteConnectorSources(connectorId: number): void {
  db.prepare('DELETE FROM knowledge_sources WHERE uri LIKE ?').run(`connector:${connectorId}:%`);
}

/**
 * extractDatabaseText - Read tables from a local SQLite file into plain text.
 * @description Opens the file read-only, samples up to MAX_TABLE_ROWS rows per
 * table and formats them as "Tabla X: col | col" + one line per row, capped at
 * MAX_TEXT_LENGTH characters overall.
 * @param path - Absolute path to the .db file.
 * @returns Formatted plain text.
 * @throws {Error} With a friendly Spanish message on any failure.
 */
function extractDatabaseText(path: string): string {
  if (!existsSync(path)) {
    throw new Error(`No encontramos el archivo "${path}". Revisá que la ruta sea correcta.`);
  }
  let external: Database;
  try {
    external = new Database(path, { readonly: true });
  } catch {
    throw new Error(`No pudimos abrir "${path}". Verificá que sea una base de datos SQLite válida.`);
  }
  try {
    const tables = external
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as { name: string }[];
    if (tables.length === 0) {
      throw new Error('La base de datos no tiene tablas para leer.');
    }
    let out = '';
    for (const table of tables) {
      const rows = external.prepare(`SELECT * FROM ${quoteIdent(table.name)} LIMIT ${MAX_TABLE_ROWS}`).all() as Record<string, unknown>[];
      const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
      out += `Tabla ${table.name}: ${columns.join(' | ')}\n`;
      for (const row of rows) {
        out += `${Object.values(row).map((v) => (v === null || v === undefined ? '' : String(v))).join(' | ')}\n`;
      }
      if (out.length >= MAX_TEXT_LENGTH) break;
    }
    if (!out.trim()) {
      throw new Error('Las tablas de la base están vacías: no hay nada para aprender de ahí.');
    }
    return out.slice(0, MAX_TEXT_LENGTH);
  } finally {
    try { external.close(); } catch { /* already closed */ }
  }
}

/** Google Drive mime types this connector can read, mapped to a handler kind. */
const GDRIVE_SUPPORTED: Record<string, 'text' | 'pdf' | 'docx' | 'gdoc' | 'xlsx' | 'gsheet'> = {
  'text/plain': 'text',
  'text/csv': 'text',
  'text/markdown': 'text',
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.google-apps.document': 'gdoc',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.google-apps.spreadsheet': 'gsheet',
};

interface GDriveFile {
  id: string;
  name?: string;
  mimeType?: string;
}

/**
 * fetchGDriveFileText - Download one Drive file and convert it to plain text.
 * @param file - Drive file descriptor.
 * @param apiKey - Google API key.
 * @param fetchImpl - Injectable fetch.
 * @returns Plain text, or null when the file could not be read.
 */
async function fetchGDriveFileText(file: GDriveFile, apiKey: string, fetchImpl: FetchLike): Promise<string | null> {
  const kind = GDRIVE_SUPPORTED[file.mimeType || ''];
  if (!kind) return null;
  try {
    let buffer: Buffer | null = null;
    if (kind === 'gdoc') {
      // Google Docs are not downloadable directly; export them as plain text.
      const res = await fetchImpl(
        `https://www.googleapis.com/drive/v3/files/${file.id}/export?mimeType=text%2Fplain&key=${encodeURIComponent(apiKey)}`,
        { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
      );
      if (!res.ok) return null;
      return (await res.text()).trim() || null;
    }
    if (kind === 'gsheet') {
      // Google Sheets export their first sheet as CSV through ?alt=media.
      const res = await fetchImpl(
        `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media&key=${encodeURIComponent(apiKey)}`,
        { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
      );
      if (!res.ok) return null;
      return (await res.text()).trim() || null;
    }
    const res = await fetchImpl(
      `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media&key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
    );
    if (!res.ok) return null;
    if (kind === 'text') {
      return (await res.text()).trim() || null;
    }
    buffer = Buffer.from(await res.arrayBuffer());
    if (kind === 'pdf') {
      const { text } = await extractPdfText(buffer);
      return text.trim() || null;
    }
    if (kind === 'xlsx') {
      return await extractXlsxText(buffer);
    }
    // docx
    return await extractDocxText(buffer);
  } catch {
    return null;
  }
}

/**
 * extractGDriveSources - List a Drive folder and extract every supported file.
 * @description Per-file failures are collected and reported; the sync only
 * fails when the listing itself fails or no file could be read at all.
 */
async function extractGDriveSources(
  connector: KnowledgeConnector,
  config: Record<string, unknown>,
  fetchImpl: FetchLike
): Promise<{ sources: ExtractedSource[]; skipped: string[] }> {
  const apiKey = String(config.api_key || '').trim();
  if (!apiKey) {
    throw new Error('Falta la API key de Google. Pegala en la configuración del conector.');
  }
  const folderId = String(config.folder_id || '').trim();
  const query = folderId ? `'${folderId}' in parents and trashed=false` : 'trashed=false';
  const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,mimeType)&key=${encodeURIComponent(apiKey)}`;
  const res = await fetchImpl(listUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`Google Drive respondió con error ${res.status}. Revisá la API key y los permisos de la carpeta.`);
  }
  const data = (await res.json()) as { files?: GDriveFile[] };
  const files = (data.files || []).filter((f) => GDRIVE_SUPPORTED[f.mimeType || '']);
  if (files.length === 0) {
    throw new Error(
      folderId
        ? 'No encontramos archivos soportados en esa carpeta. Soportamos TXT, CSV, Markdown, PDF, Word, Excel y Google Docs/Sheets.'
        : 'No encontramos archivos soportados en tu Drive. Soportamos TXT, CSV, Markdown, PDF, Word, Excel y Google Docs/Sheets.'
    );
  }
  const sources: ExtractedSource[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    const text = await fetchGDriveFileText(file, apiKey, fetchImpl);
    if (!text) {
      skipped.push(file.name || file.id);
      continue;
    }
    sources.push({
      uri: connectorUri(connector.id, file.id),
      text: `Archivo: ${file.name || file.id}\n\n${text}`.slice(0, MAX_TEXT_LENGTH),
    });
  }
  if (sources.length === 0) {
    throw new Error(`No pudimos leer ningún archivo (${skipped.join(', ')}).`);
  }
  return { sources, skipped };
}

/** JSON-RPC request id counter (module-level is fine: ids only need uniqueness per server). */
let mcpRequestId = 0;

/**
 * mcpRpc - Send one JSON-RPC 2.0 request to an MCP server over HTTP.
 * @throws {Error} With a friendly Spanish message on network or RPC errors.
 */
async function mcpRpc(
  url: string,
  method: string,
  params: Record<string, unknown>,
  apiKey: string | undefined,
  fetchImpl: FetchLike
): Promise<any> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (apiKey) headers['authorization'] = `Bearer ${apiKey}`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: ++mcpRequestId, method, params }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`El servidor MCP respondió con error ${res.status}. Revisá la URL.`);
  }
  const data = (await res.json()) as { result?: any; error?: { message?: string } };
  if (data.error) {
    throw new Error(`El servidor MCP devolvió un error: ${data.error.message || JSON.stringify(data.error)}`);
  }
  return data.result;
}

/**
 * extractMcpSources - Read every published resource from an MCP server.
 */
async function extractMcpSources(
  connector: KnowledgeConnector,
  config: Record<string, unknown>,
  fetchImpl: FetchLike
): Promise<ExtractedSource[]> {
  const url = String(config.url || '').trim();
  if (!url) {
    throw new Error('Falta la URL del servidor MCP.');
  }
  if (!/^https?:\/\//.test(url)) {
    throw new Error('La URL del servidor MCP debe empezar con http:// o https://.');
  }
  const apiKey = config.api_key ? String(config.api_key) : undefined;

  await mcpRpc(url, 'initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'reteia-panel', version: '1.0.0' },
  }, apiKey, fetchImpl);

  // Best-effort initialization notification; servers must not answer it.
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (apiKey) headers['authorization'] = `Bearer ${apiKey}`;
    await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    // The notification is optional for the sync to work.
  }

  const listResult = await mcpRpc(url, 'resources/list', {}, apiKey, fetchImpl);
  const resources = Array.isArray(listResult?.resources) ? listResult.resources : [];
  if (resources.length === 0) {
    throw new Error('El servidor MCP no publicó ningún recurso para leer.');
  }
  let out = `Servidor MCP: ${url}\n\n`;
  for (const resource of resources) {
    const readResult = await mcpRpc(url, 'resources/read', { uri: resource.uri }, apiKey, fetchImpl);
    const contents = Array.isArray(readResult?.contents) ? readResult.contents : [];
    const text = contents.map((c: any) => String(c?.text || '')).filter(Boolean).join('\n');
    if (text) {
      out += `Recurso ${resource.uri}:\n${text}\n\n`;
    }
    if (out.length >= MAX_TEXT_LENGTH) break;
  }
  if (!out.trim() || out.trim() === `Servidor MCP: ${url}`) {
    throw new Error('Los recursos del servidor MCP no tienen texto para leer.');
  }
  return [{ uri: connectorUri(connector.id, 'resources'), text: out.slice(0, MAX_TEXT_LENGTH) }];
}

/**
 * parseConnectorConfig - Parse a connector config JSON string into an object.
 * @throws {Error} With a friendly message when the JSON is invalid.
 */
function parseConnectorConfig(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    throw new Error('La configuración del conector tiene un formato inválido. Probá creándolo de nuevo.');
  }
}

/**
 * syncConnector - Synchronize one connector into the knowledge base.
 * @description Extracts text from the external source, replaces the connector's
 * previous knowledge sources (uri LIKE 'connector:{id}:%') with fresh rows and
 * updates the connector status. On failure the old sources are kept and the
 * connector is marked 'error' with a human-readable message.
 * @param id - Connector identifier.
 * @param fetchImpl - Injectable fetch (defaults to global fetch).
 * @returns The sync outcome with a friendly Spanish message.
 */
export async function syncConnector(id: number, fetchImpl: FetchLike = fetch): Promise<SyncResult> {
  const connector = getKnowledgeConnector(id);
  if (!connector) {
    return { ok: false, message: 'No encontramos ese conector.', sourcesCreated: 0 };
  }
  try {
    const config = parseConnectorConfig(connector.config);
    let extracted: ExtractedSource[];
    let extra = '';
    if (connector.type === 'database') {
      const path = String(config.path || '').trim();
      if (!path) throw new Error('Falta la ruta del archivo .db en la configuración del conector.');
      extracted = [{ uri: connectorUri(id, connector.name), text: extractDatabaseText(path) }];
    } else if (connector.type === 'gdrive') {
      const result = await extractGDriveSources(connector, config, fetchImpl);
      extracted = result.sources;
      if (result.skipped.length > 0) {
        extra = ` No pudimos leer: ${result.skipped.join(', ')}.`;
      }
    } else if (connector.type === 'mcp') {
      extracted = await extractMcpSources(connector, config, fetchImpl);
    } else {
      throw new Error(`Tipo de conector no soportado: ${connector.type}`);
    }

    // Replace the previous sources only once the new content was extracted,
    // so a failed sync never leaves the knowledge base empty.
    deleteConnectorSources(id);
    for (const source of extracted) {
      createKnowledgeSource(connector.type, source.uri, source.text, 'ready', connector.company_id);
    }
    updateKnowledgeConnectorStatus(id, 'ready', null, new Date().toISOString());
    return {
      ok: true,
      message: `Listo: sincronizamos ${extracted.length} fuente${extracted.length === 1 ? '' : 's'} desde "${connector.name}".${extra}`,
      sourcesCreated: extracted.length,
    };
  } catch (err: any) {
    const message = err?.message || 'No pudimos sincronizar el conector. Probá de nuevo.';
    updateKnowledgeConnectorStatus(id, 'error', message);
    return { ok: false, message, sourcesCreated: 0 };
  }
}

/**
 * testConnector - Validate a connector configuration without writing anything.
 * @param type - Connector kind (database, gdrive, mcp).
 * @param config - Configuration object to validate.
 * @param fetchImpl - Injectable fetch (defaults to global fetch).
 * @returns Whether the connection works, plus a friendly Spanish message.
 */
export async function testConnector(
  type: KnowledgeConnector['type'],
  config: Record<string, unknown>,
  fetchImpl: FetchLike = fetch
): Promise<ConnectorTestResult> {
  if (type === 'database') {
    const path = String(config.path || '').trim();
    if (!path) return { ok: false, message: 'Falta la ruta del archivo .db.' };
    if (!existsSync(path)) return { ok: false, message: `No encontramos el archivo "${path}".` };
    try {
      const external = new Database(path, { readonly: true });
      external.close();
      return { ok: true, message: 'La base de datos se abrió bien.' };
    } catch {
      return { ok: false, message: `No pudimos abrir "${path}". Verificá que sea una base SQLite válida.` };
    }
  }
  if (type === 'gdrive') {
    const apiKey = String(config.api_key || '').trim();
    if (!apiKey) return { ok: false, message: 'Falta la API key de Google.' };
    try {
      const res = await fetchImpl(
        `https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)&key=${encodeURIComponent(apiKey)}`,
        { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
      );
      if (res.ok) return { ok: true, message: 'La conexión con Google Drive funciona.' };
      return { ok: false, message: `Google Drive respondió con error ${res.status}. Revisá la API key.` };
    } catch (err: any) {
      return { ok: false, message: `No pudimos comunicarnos con Google Drive: ${err?.message || 'error de red'}.` };
    }
  }
  if (type === 'mcp') {
    const url = String(config.url || '').trim();
    if (!url) return { ok: false, message: 'Falta la URL del servidor MCP.' };
    if (!/^https?:\/\//.test(url)) return { ok: false, message: 'La URL debe empezar con http:// o https://.' };
    const apiKey = config.api_key ? String(config.api_key) : undefined;
    try {
      await mcpRpc(url, 'initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'reteia-panel', version: '1.0.0' },
      }, apiKey, fetchImpl);
      return { ok: true, message: 'El servidor MCP respondió bien.' };
    } catch (err: any) {
      return { ok: false, message: err?.message || 'No pudimos hablar con el servidor MCP.' };
    }
  }
  return { ok: false, message: `Tipo de conector desconocido: ${type}` };
}
