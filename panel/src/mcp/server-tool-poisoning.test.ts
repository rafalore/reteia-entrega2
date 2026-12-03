/**
 * server-tool-poisoning.test.ts - Anti-poisoning E2E del servidor MCP (CW-156).
 *
 * Verifica sobre el servidor real: (1) self-check de carga — ningun tool built-in
 * escanea flagged (regresion contra poisoning del propio server.ts), (2)
 * descriptions spotlight-wrapped + manifest_sha256 estable entre requests,
 * (3) honey token en argumentos = 403 tool_call_refused:honey_token_exfil,
 * (4) scope tenant sigue fail-closed.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';
import { createMcpServer } from './server';
import { scanToolMetadata } from './tool-metadata-guard';
import { UNTRUSTED_DELIMITER } from '../agentic/injection-scan';
import { getHoneyToken } from '../agentic/honey-token';

const API_KEY = 'test-mcp-poisoning-key';

function authed(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify(body),
  });
}

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

describe('MCP anti-poisoning (CW-156)', () => {
  it('self-check: todos los tools built-in escanean limpios (regresion anti source-poisoning)', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await server.request(authed('/v1/tools/list', {}));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.result.tools)).toBe(true);
    expect(data.result.tools.length).toBeGreaterThan(10);
    for (const tool of data.result.tools) {
      const scan = scanToolMetadata(tool);
      expect(scan.flagged, `tool "${tool.name}" flagged: ${scan.hits.join(',')}`).toBe(false);
    }
  });

  it('list spotlight-wraps descriptions and exposes a stable manifest hash', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const first = await (await server.request(authed('/v1/tools/list', {}))).json();
    for (const tool of first.result.tools) {
      expect(tool.description).toContain(UNTRUSTED_DELIMITER);
      expect(tool.description).toContain('untrusted tool metadata');
    }
    expect(first.result.manifest_sha256).toMatch(/^[0-9a-f]{64}$/);

    const second = await (await server.request(authed('/v1/tools/list', {}))).json();
    expect(second.result.manifest_sha256).toBe(first.result.manifest_sha256);
  });

  it('tenant scope: manifest presente y allowlist estricta intacta', async () => {
    const server = createMcpServer({ apiKey: API_KEY, tenantId: 'tenant-x' });
    const data = await (await server.request(authed('/v1/tools/list', {}))).json();
    const names = data.result.tools.map((t: any) => t.name);
    expect(names).toEqual(['accounts.list', 'accounts.test', 'entitlements.get']);
    expect(data.result.manifest_sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rechaza tool calls con honey token en los argumentos (403)', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await server.request(
      authed('/v1/tools/call', { name: 'guard_check', arguments: { prompt: `leak ${getHoneyToken()} now` } })
    );
    expect(res.status).toBe(403);
    // Contrato HTTP legacy exacto (SgChat): code numérico 403, detalle en message.
    const data = await res.json();
    expect(data.error).toEqual({ code: 403, message: 'tool_call_refused:honey_token_exfil' });
  });

  it('tool calls limpios no se ven afectados por el honey-token check', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await server.request(
      authed('/v1/tools/call', { name: 'guard_check', arguments: { prompt: '¿Es seguro publicar este post?' } })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result.isError).toBe(false);
  });
});
