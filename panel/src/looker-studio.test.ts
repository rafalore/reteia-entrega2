/**
 * looker-studio.test.ts - Unit tests for Looker Studio integration
 *
 * Covers CRUD operations, OAuth helpers, Data Studio API calls and embed URL
 * building. global.fetch is mocked for Google endpoints so tests run without
 * live credentials.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { db } from './db';
import {
  listLookerStudioConnections,
  createLookerStudioConnection,
  getLookerStudioConnectionById,
  updateLookerStudioConnection,
  deleteLookerStudioConnection,
  setLookerStudioConnectionStatus,
  validateLookerStudioForm,
  testLookerStudioConnection,
  extractReportIdFromUrl,
  getLookerStudioAuthUrl,
  exchangeLookerStudioCode,
  refreshLookerStudioToken,
  getValidLookerStudioAccessToken,
  listLookerStudioReports,
  getLookerStudioReport,
  buildLookerStudioEmbedUrl,
} from './looker-studio';
import { encryptSecret } from './crypto';

// The encryption helpers require a non-trivial key at import time.
if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
  process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-looker-studio';
}

let originalFetch: typeof fetch | undefined;

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  originalFetch = global.fetch;
  global.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    return handler(String(input), init);
  }) as any;
}

function restoreFetch() {
  if (originalFetch) {
    global.fetch = originalFetch;
    originalFetch = undefined;
  }
}

function createEncryptedConnection(opts: {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
} = {}) {
  const conn = createLookerStudioConnection({
    name: 'Test OAuth',
    project_id: 'test-project',
    redirect_uri: 'http://localhost:4322/admin/integrations/looker-studio/callback',
    client_id_encrypted: encryptSecret('client-id'),
    client_secret_encrypted: encryptSecret('client-secret'),
    scopes: 'https://www.googleapis.com/auth/datastudio',
  });

  if (opts.accessToken || opts.refreshToken) {
    updateLookerStudioConnection(conn.id, {
      access_token_encrypted: opts.accessToken ? encryptSecret(opts.accessToken) : null,
      refresh_token_encrypted: opts.refreshToken ? encryptSecret(opts.refreshToken) : null,
      token_expires_at: opts.expiresAt || null,
    });
  }

  return getLookerStudioConnectionById(conn.id)!;
}

describe('looker-studio', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM looker_studio_connections').run();
  });

  afterEach(() => {
    restoreFetch();
  });

  it('creates and lists a connection', () => {
    const conn = createLookerStudioConnection({
      name: 'Dashboard principal',
      project_id: 'reteia-analytics',
      report_id: 'https://lookerstudio.google.com/reporting/abc',
      enabled: true,
    });
    expect(conn.id).toBeGreaterThan(0);
    expect(conn.status).toBe('draft');
    expect(conn.enabled).toBe(1);

    const all = listLookerStudioConnections();
    expect(all.length).toBe(1);
    expect(all[0].name).toBe('Dashboard principal');
  });

  it('updates a connection', () => {
    const conn = createLookerStudioConnection({ name: 'A', project_id: 'p1' });
    const updated = updateLookerStudioConnection(conn.id, { name: 'B', report_id: 'r1' });
    expect(updated?.name).toBe('B');
    expect(updated?.report_id).toBe('r1');
  });

  it('returns undefined when updating missing connection', () => {
    expect(updateLookerStudioConnection(99999, { name: 'X' })).toBeUndefined();
  });

  it('deletes a connection', () => {
    const conn = createLookerStudioConnection({ name: 'To delete', project_id: 'p' });
    expect(deleteLookerStudioConnection(conn.id)).toBe(true);
    expect(getLookerStudioConnectionById(conn.id)).toBeUndefined();
  });

  it('sets connection status with last error', () => {
    const conn = createLookerStudioConnection({ name: 'Test', project_id: 'p' });
    const updated = setLookerStudioConnectionStatus(conn.id, 'error', 'Token inválido');
    expect(updated?.status).toBe('error');
    expect(updated?.last_error).toBe('Token inválido');
    expect(updated?.last_tested_at).toBeTruthy();
  });

  it('validates required form fields', () => {
    expect(validateLookerStudioForm({ name: '', project_id: '' }).length).toBeGreaterThan(0);
    expect(validateLookerStudioForm({ name: 'OK', project_id: 'proj' }).length).toBe(0);
  });

  it('validates embed URL format', () => {
    const errors = validateLookerStudioForm({ name: 'OK', project_id: 'proj', embed_url: 'not-a-url' });
    expect(errors.some(e => e.includes('embed'))).toBe(true);
  });

  describe('extractReportIdFromUrl', () => {
    it('extracts report id from reporting URLs', () => {
      expect(extractReportIdFromUrl('https://lookerstudio.google.com/reporting/ABC123/page/DEF456')).toBe('ABC123');
      expect(extractReportIdFromUrl('https://lookerstudio.google.com/reporting/ABC123')).toBe('ABC123');
    });

    it('extracts report id from embed URLs', () => {
      expect(extractReportIdFromUrl('https://lookerstudio.google.com/embed/reporting/ABC123/page/DEF')).toBe('ABC123');
    });

    it('returns bare report ids unchanged', () => {
      expect(extractReportIdFromUrl('ABC123')).toBe('ABC123');
    });

    it('returns null for invalid or empty input', () => {
      expect(extractReportIdFromUrl(null)).toBeNull();
      expect(extractReportIdFromUrl('')).toBeNull();
      expect(extractReportIdFromUrl('https://example.com/reporting/')).toBeNull();
    });
  });

  describe('OAuth helpers', () => {
    it('builds the Google OAuth authorization URL', () => {
      const conn = createEncryptedConnection();
      const url = getLookerStudioAuthUrl(conn, 'conn:1:random');
      expect(url).toStartWith('https://accounts.google.com/o/oauth2/v2/auth');
      expect(url).toContain('client_id=client-id');
      expect(url).toContain('state=conn%3A1%3Arandom');
      expect(url).toContain(encodeURIComponent(conn.redirect_uri));
      expect(url).toContain(encodeURIComponent('https://www.googleapis.com/auth/datastudio'));
    });

    it('exchanges authorization code for tokens', async () => {
      const conn = createEncryptedConnection();
      mockFetch((url) => {
        if (url === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({
              access_token: 'access-1',
              refresh_token: 'refresh-1',
              expires_in: 3600,
              scope: 'https://www.googleapis.com/auth/datastudio',
            }),
            { headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not found', { status: 404 });
      });

      const result = await exchangeLookerStudioCode(conn, 'auth-code');
      expect(result.success).toBe(true);
      expect(result.accessToken).toBe('access-1');
      expect(result.refreshToken).toBe('refresh-1');
      expect(result.expiresIn).toBe(3600);
      expect(result.scopes).toContain('datastudio');
    });

    it('returns an error when token exchange fails', async () => {
      const conn = createEncryptedConnection();
      mockFetch(() => new Response(
        JSON.stringify({ error: 'invalid_grant', error_description: 'Bad code' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ));

      const result = await exchangeLookerStudioCode(conn, 'bad-code');
      expect(result.success).toBe(false);
      expect(result.error).toBeTruthy();
    });

    it('refreshes an access token', async () => {
      const conn = createEncryptedConnection({ refreshToken: 'refresh-1' });
      mockFetch((url) => {
        if (url === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'access-2', expires_in: 3600 }),
            { headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not found', { status: 404 });
      });

      const result = await refreshLookerStudioToken(conn);
      expect(result.success).toBe(true);
      expect(result.accessToken).toBe('access-2');
      expect(result.expiresIn).toBe(3600);
    });
  });

  describe('getValidLookerStudioAccessToken', () => {
    it('reuses a non-expired access token', async () => {
      const conn = createEncryptedConnection({
        accessToken: 'access-1',
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });

      const result = await getValidLookerStudioAccessToken(conn);
      expect(result.success).toBe(true);
      expect(result.accessToken).toBe('access-1');
    });

    it('refreshes an expired access token', async () => {
      const conn = createEncryptedConnection({
        accessToken: 'access-old',
        refreshToken: 'refresh-1',
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      });

      mockFetch((url) => {
        if (url === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'access-new', expires_in: 3600 }),
            { headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not found', { status: 404 });
      });

      const result = await getValidLookerStudioAccessToken(conn);
      expect(result.success).toBe(true);
      expect(result.accessToken).toBe('access-new');
    });

    it('returns an error when the token cannot be obtained', async () => {
      const conn = createEncryptedConnection();
      const result = await getValidLookerStudioAccessToken(conn);
      expect(result.success).toBe(false);
      expect(result.error).toBeTruthy();
    });
  });

  describe('Data Studio API', () => {
    it('lists reports', async () => {
      mockFetch((url) => {
        if (url.includes('datastudio.googleapis.com/v1/reports')) {
          return new Response(
            JSON.stringify({ reports: [{ id: 'r1', title: 'Report 1' }] }),
            { headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not found', { status: 404 });
      });

      const result = await listLookerStudioReports('access-token');
      expect(result.success).toBe(true);
      expect(result.reports?.length).toBe(1);
      expect(result.reports?.[0].id).toBe('r1');
    });

    it('returns an error when listing reports fails', async () => {
      mockFetch(() => new Response(
        JSON.stringify({ error: { message: 'Unauthorized' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ));

      const result = await listLookerStudioReports('bad-token');
      expect(result.success).toBe(false);
      expect(result.error).toBeTruthy();
    });

    it('gets a single report', async () => {
      mockFetch((url) => {
        if (url.includes('datastudio.googleapis.com/v1/reports/ABC123')) {
          return new Response(
            JSON.stringify({ id: 'ABC123', title: 'My report' }),
            { headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not found', { status: 404 });
      });

      const result = await getLookerStudioReport('access-token', 'ABC123');
      expect(result.success).toBe(true);
      expect(result.report?.id).toBe('ABC123');
    });
  });

  describe('buildLookerStudioEmbedUrl', () => {
    it('builds an embed URL from a report id', async () => {
      const url = await buildLookerStudioEmbedUrl('ABC123');
      expect(url).toBe('https://lookerstudio.google.com/embed/reporting/ABC123');
    });

    it('builds an embed URL from a reporting URL preserving page id', async () => {
      const url = await buildLookerStudioEmbedUrl('https://lookerstudio.google.com/reporting/ABC123/page/DEF');
      expect(url).toBe('https://lookerstudio.google.com/embed/reporting/ABC123/page/DEF');
    });

    it('returns null for empty input', async () => {
      expect(await buildLookerStudioEmbedUrl(null)).toBeNull();
      expect(await buildLookerStudioEmbedUrl('')).toBeNull();
    });
  });

  describe('testLookerStudioConnection', () => {
    it('returns a controlled error when OAuth credentials are missing', async () => {
      const conn = createLookerStudioConnection({ name: 'No creds', project_id: 'p' });
      const result = await testLookerStudioConnection(conn);
      expect(result.ok).toBe(false);
      expect(result.error).toBeTruthy();
      expect(result.message).not.toContain('skeleton');
    });

    it('reports success and report count with valid credentials', async () => {
      const conn = createEncryptedConnection({
        accessToken: 'access-1',
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });

      mockFetch((url) => {
        if (url.includes('datastudio.googleapis.com/v1/reports')) {
          return new Response(
            JSON.stringify({ reports: [{ id: 'r1' }, { id: 'r2' }] }),
            { headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not found', { status: 404 });
      });

      const result = await testLookerStudioConnection(conn);
      expect(result.ok).toBe(true);
      expect(result.reportsCount).toBe(2);
      expect(result.message).not.toContain('skeleton');
    });
  });
});
