/**
 * looker-studio.ts - Google Looker Studio integration core
 *
 * Persists connection configuration, performs OAuth 2.0 flows against Google,
 * calls the Data Studio API, builds embed URLs and exposes helpers for the
 * admin routes and wizard.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { db } from './db';
import { logger } from './logger';
import { decryptSecret, encryptSecret } from './crypto';

const GOOGLE_OAUTH_BASE = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DATASTUDIO_API_BASE = 'https://datastudio.googleapis.com/v1';

/**
 * LookerStudioConnection - Row shape for the looker_studio_connections table.
 */
export interface LookerStudioConnection {
  id: number;
  name: string;
  project_id: string;
  report_id: string | null;
  data_source_id: string | null;
  embed_url: string | null;
  client_id_encrypted: string | null;
  client_secret_encrypted: string | null;
  redirect_uri: string;
  refresh_token_encrypted: string | null;
  access_token_encrypted: string | null;
  token_expires_at: string | null;
  scopes: string;
  status: 'draft' | 'connected' | 'error';
  last_error: string | null;
  last_tested_at: string | null;
  enabled: number;
  tenant_id?: string;
  created_at: string;
  updated_at: string;
}

/**
 * Input shape for creating or updating a Looker Studio connection.
 * Secrets are provided in plain text and encrypted by the caller before storage.
 */
export interface LookerStudioConnectionInput {
  name: string;
  project_id: string;
  report_id?: string | null;
  data_source_id?: string | null;
  embed_url?: string | null;
  client_id_encrypted?: string | null;
  client_secret_encrypted?: string | null;
  redirect_uri?: string | null;
  refresh_token_encrypted?: string | null;
  access_token_encrypted?: string | null;
  token_expires_at?: string | null;
  scopes?: string;
  enabled?: boolean;
  tenant_id?: string;
}

/**
 * listLookerStudioConnections - Return connections ordered by name.
 * Pass tenantId to restrict the listing to a single tenant.
 */
export function listLookerStudioConnections(tenantId?: string): LookerStudioConnection[] {
  const filter = tenantId ? 'WHERE tenant_id = ?' : '';
  const params = tenantId ? [tenantId] : [];
  return db
    .prepare(`
      SELECT id, name, project_id, report_id, data_source_id, embed_url,
             client_id_encrypted, client_secret_encrypted, redirect_uri,
             refresh_token_encrypted, access_token_encrypted, token_expires_at,
             scopes, status, last_error, last_tested_at, enabled,
             created_at, updated_at
      FROM looker_studio_connections
      ${filter}
      ORDER BY name COLLATE NOCASE
    `)
    .all(...params) as LookerStudioConnection[];
}

/**
 * getLookerStudioConnectionById - Fetch a single connection by primary key.
 * Pass tenantId to enforce tenant isolation (returns undefined on mismatch).
 */
export function getLookerStudioConnectionById(id: number, tenantId?: string): LookerStudioConnection | undefined {
  const filter = tenantId ? 'AND tenant_id = ?' : '';
  const params = tenantId ? [id, tenantId] : [id];
  const row = db
    .prepare(`
      SELECT id, name, project_id, report_id, data_source_id, embed_url,
             client_id_encrypted, client_secret_encrypted, redirect_uri,
             refresh_token_encrypted, access_token_encrypted, token_expires_at,
             scopes, status, last_error, last_tested_at, enabled,
             created_at, updated_at
      FROM looker_studio_connections
      WHERE id = ? ${filter}
    `)
    .get(...params);
  return (row as LookerStudioConnection | null) ?? undefined;
}

/**
 * createLookerStudioConnection - Insert a new connection record.
 */
export function createLookerStudioConnection(input: LookerStudioConnectionInput): LookerStudioConnection {
  const result = db
    .prepare(`
      INSERT INTO looker_studio_connections (
        name, project_id, report_id, data_source_id, embed_url,
        client_id_encrypted, client_secret_encrypted, redirect_uri,
        refresh_token_encrypted, access_token_encrypted, token_expires_at,
        scopes, status, enabled, tenant_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, CURRENT_TIMESTAMP)
    `)
    .run(
      input.name,
      input.project_id,
      input.report_id ?? null,
      input.data_source_id ?? null,
      input.embed_url ?? null,
      input.client_id_encrypted ?? null,
      input.client_secret_encrypted ?? null,
      input.redirect_uri ?? '',
      input.refresh_token_encrypted ?? null,
      input.access_token_encrypted ?? null,
      input.token_expires_at ?? null,
      input.scopes ?? 'https://www.googleapis.com/auth/datastudio',
      input.enabled === false ? 0 : 1,
      input.tenant_id ?? 'default',
    );
  return getLookerStudioConnectionById(Number(result.lastInsertRowid))!;
}

/**
 * updateLookerStudioConnection - Update an existing connection by id.
 */
export function updateLookerStudioConnection(
  id: number,
  input: Partial<LookerStudioConnectionInput>,
): LookerStudioConnection | undefined {
  const existing = getLookerStudioConnectionById(id);
  if (!existing) return undefined;

  const fields: string[] = [];
  const values: any[] = [];

  const add = (key: string, value: any, def: any = null) => {
    if (value !== undefined) {
      fields.push(`${key} = ?`);
      values.push(value === null ? def : value);
    }
  };

  add('name', input.name);
  add('project_id', input.project_id);
  add('report_id', input.report_id);
  add('data_source_id', input.data_source_id);
  add('embed_url', input.embed_url);
  add('client_id_encrypted', input.client_id_encrypted);
  add('client_secret_encrypted', input.client_secret_encrypted);
  add('redirect_uri', input.redirect_uri);
  add('refresh_token_encrypted', input.refresh_token_encrypted);
  add('access_token_encrypted', input.access_token_encrypted);
  add('token_expires_at', input.token_expires_at);
  add('scopes', input.scopes);
  add('enabled', input.enabled === undefined ? undefined : input.enabled ? 1 : 0);
  add('updated_at', 'CURRENT_TIMESTAMP');

  if (fields.length === 0) return existing;

  values.push(id);
  db.prepare(`UPDATE looker_studio_connections SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  return getLookerStudioConnectionById(id);
}

/**
 * deleteLookerStudioConnection - Remove a connection record.
 */
export function deleteLookerStudioConnection(id: number): boolean {
  const result = db.prepare('DELETE FROM looker_studio_connections WHERE id = ?').run(id);
  return result.changes > 0;
}

/**
 * setLookerStudioConnectionStatus - Update status and optional error message.
 */
export function setLookerStudioConnectionStatus(
  id: number,
  status: LookerStudioConnection['status'],
  lastError?: string | null,
): LookerStudioConnection | undefined {
  db
    .prepare(`
      UPDATE looker_studio_connections
      SET status = ?, last_error = ?, last_tested_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `)
    .run(status, lastError ?? null, id);
  return getLookerStudioConnectionById(id);
}

/**
 * Required Google Cloud OAuth scopes for Looker Studio embedding and data sources.
 */
export const LOOKER_STUDIO_SCOPES = [
  'https://www.googleapis.com/auth/datastudio',
  'https://www.googleapis.com/auth/userinfo.email',
];

/**
 * lookerStudioConnectionSchema - Minimal validation shape for the admin form.
 * Full validation is left to the route layer to keep this module dependency-light.
 */
export interface LookerStudioFormData {
  name: string;
  project_id: string;
  report_id?: string | null;
  data_source_id?: string | null;
  embed_url?: string | null;
  client_id?: string;
  client_secret?: string;
  redirect_uri?: string | null;
  scopes?: string;
  enabled?: boolean;
}

/**
 * validateLookerStudioForm - Basic form validation.
 * Returns an array of Spanish error messages.
 */
export function validateLookerStudioForm(data: Partial<LookerStudioFormData>): string[] {
  const errors: string[] = [];
  if (!data.name || data.name.trim().length < 2) errors.push('El nombre debe tener al menos 2 caracteres.');
  if (!data.project_id || data.project_id.trim().length < 3) errors.push('El Project ID de Google Cloud es requerido.');
  if (data.embed_url && data.embed_url.trim().length > 0) {
    try {
      new URL(data.embed_url);
    } catch {
      errors.push('La URL de embed no es válida.');
    }
  }
  if (data.redirect_uri && data.redirect_uri.trim().length > 0) {
    try {
      new URL(data.redirect_uri);
    } catch {
      errors.push('El Redirect URI no es válido.');
    }
  }
  return errors;
}

/**
 * Extract the report id from a Looker Studio / Data Studio URL.
 * Accepts bare ids as well.
 */
export function extractReportIdFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'lookerstudio.google.com' || host === 'datastudio.google.com') {
      // Paths like /reporting/<reportId>/page/<pageId> or /u/0/reporting/<reportId>/...
      const match = parsed.pathname.match(/\/reporting\/([a-zA-Z0-9_-]+)/);
      if (match && match[1]) return match[1];
    }
    // It is a URL but not a recognized Looker Studio host.
    return null;
  } catch {
    // Not a URL: treat as bare id.
  }
  return trimmed;
}

/**
 * Extract an optional page id from a Looker Studio URL.
 */
export function extractPageIdFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== 'lookerstudio.google.com' && host !== 'datastudio.google.com') return null;
    const match = parsed.pathname.match(/\/page\/([a-zA-Z0-9_-]+)/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Build the Google OAuth authorization URL for a connection.
 */
export function getLookerStudioAuthUrl(connection: LookerStudioConnection, state: string): string {
  const clientId = decryptSecret(connection.client_id_encrypted);
  if (!clientId) {
    throw new Error('La conexión no tiene Client ID configurado');
  }
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: connection.redirect_uri,
    state,
    scope: connection.scopes,
    access_type: 'offline',
    prompt: 'consent',
  });
  return `${GOOGLE_OAUTH_BASE}?${params.toString()}`;
}

interface TokenExchangeResult {
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  scopes?: string;
  error?: string;
}

async function exchangeGoogleToken(body: Record<string, string>): Promise<TokenExchangeResult> {
  try {
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: data.error_description || data.error || `HTTP ${res.status}` };
    }
    return {
      success: true,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      scopes: data.scope,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Exchange an OAuth authorization code for access/refresh tokens.
 */
export async function exchangeLookerStudioCode(
  connection: LookerStudioConnection,
  code: string,
): Promise<TokenExchangeResult> {
  const clientId = decryptSecret(connection.client_id_encrypted);
  const clientSecret = decryptSecret(connection.client_secret_encrypted);
  if (!clientId || !clientSecret) {
    return { success: false, error: 'Faltan credenciales OAuth de Looker Studio' };
  }
  return exchangeGoogleToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: connection.redirect_uri,
    client_id: clientId,
    client_secret: clientSecret,
  });
}

/**
 * Refresh the access token for a connection.
 */
export async function refreshLookerStudioToken(
  connection: LookerStudioConnection,
): Promise<TokenExchangeResult> {
  const clientId = decryptSecret(connection.client_id_encrypted);
  const clientSecret = decryptSecret(connection.client_secret_encrypted);
  const refreshToken = decryptSecret(connection.refresh_token_encrypted);
  if (!clientId || !clientSecret) {
    return { success: false, error: 'Faltan credenciales OAuth de Looker Studio' };
  }
  if (!refreshToken) {
    return { success: false, error: 'No hay refresh token para renovar el acceso' };
  }
  return exchangeGoogleToken({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
  });
}

/**
 * Return a valid access token, refreshing it automatically when it expires
 * in less than 5 minutes. Persist any refreshed token in the database.
 */
export async function getValidLookerStudioAccessToken(
  connection: LookerStudioConnection,
): Promise<{ success: boolean; accessToken?: string; error?: string }> {
  let accessToken = decryptSecret(connection.access_token_encrypted);
  const expiresAt = connection.token_expires_at ? new Date(connection.token_expires_at) : null;
  const needsRefresh = !accessToken || !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;

  if (needsRefresh) {
    const refresh = await refreshLookerStudioToken(connection);
    if (!refresh.success || !refresh.accessToken) {
      return { success: false, error: refresh.error || 'No se pudo renovar el token de acceso' };
    }
    accessToken = refresh.accessToken;
    const newExpiresAt = refresh.expiresIn
      ? new Date(Date.now() + refresh.expiresIn * 1000).toISOString()
      : null;
    updateLookerStudioConnection(connection.id, {
      access_token_encrypted: encryptSecret(accessToken),
      refresh_token_encrypted: refresh.refreshToken ? encryptSecret(refresh.refreshToken) : undefined,
      token_expires_at: newExpiresAt,
    });
  }

  if (!accessToken) {
    return { success: false, error: 'No se pudo obtener un token de acceso válido' };
  }
  return { success: true, accessToken };
}

/**
 * List reports accessible with the provided access token.
 */
export async function listLookerStudioReports(
  accessToken: string,
): Promise<{ success: boolean; reports?: any[]; error?: string }> {
  try {
    const res = await fetch(`${DATASTUDIO_API_BASE}/reports?pageSize=50`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return { success: true, reports: data.reports || [] };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Fetch a single report by id.
 */
export async function getLookerStudioReport(
  accessToken: string,
  reportId: string,
): Promise<{ success: boolean; report?: any; error?: string }> {
  try {
    const id = extractReportIdFromUrl(reportId) || reportId;
    const res = await fetch(`${DATASTUDIO_API_BASE}/reports/${id}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return { success: false, error: formatApiError(data, res.status) };
    }
    return { success: true, report: data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Build a Looker Studio embed URL from a report id or report URL.
 */
export function buildLookerStudioEmbedUrl(reportIdOrUrl: string | null | undefined, pageId?: string): string | null {
  const id = extractReportIdFromUrl(reportIdOrUrl);
  if (!id) return null;
  const page = pageId || extractPageIdFromUrl(reportIdOrUrl);
  const pageSegment = page ? `/page/${page}` : '';
  return `https://lookerstudio.google.com/embed/reporting/${id}${pageSegment}`;
}

/**
 * Test a Looker Studio connection with live OAuth/API calls.
 * Refreshes and persists tokens automatically when needed.
 */
export async function testLookerStudioConnection(
  connection: LookerStudioConnection,
): Promise<{ ok: boolean; message: string; error?: string; reportsCount?: number }> {
  const clientId = decryptSecret(connection.client_id_encrypted);
  const clientSecret = decryptSecret(connection.client_secret_encrypted);
  if (!clientId || !clientSecret) {
    return { ok: false, message: 'Faltan credenciales OAuth de Google Cloud', error: 'Configurá Client ID y Client Secret' };
  }

  const token = await getValidLookerStudioAccessToken(connection);
  if (!token.success || !token.accessToken) {
    return { ok: false, message: 'No se pudo obtener un token válido', error: token.error };
  }

  const reports = await listLookerStudioReports(token.accessToken);
  if (!reports.success) {
    return { ok: false, message: 'No se pudo consultar la API de Looker Studio', error: reports.error };
  }

  return {
    ok: true,
    message: `Conexión OK · ${reports.reports?.length || 0} reports visibles`,
    reportsCount: reports.reports?.length || 0,
  };
}

function formatApiError(data: any, status: number): string {
  if (data?.error?.message) return `Looker Studio API error ${status}: ${data.error.message}`;
  if (data?.error_description) return `Looker Studio API error ${status}: ${data.error_description}`;
  if (data?.error) return `Looker Studio API error ${status}: ${typeof data.error === 'string' ? data.error : JSON.stringify(data.error)}`;
  return `Looker Studio API error ${status}`;
}
