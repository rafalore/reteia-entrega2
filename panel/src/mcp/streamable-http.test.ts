/**
 * streamable-http.test.ts - Tests del transporte MCP Streamable HTTP (CW-200).
 *
 * Verifica sobre el servidor real (createMcpServer): handshake initialize con
 * negociacion de protocolVersion (spec 2025-06-18/2025-11-25), ping, tools/list
 * con manifest hash y descriptions spotlight-wrapped, tools/call con el
 * pipeline de guards compartido (allowlist por tenant fail-closed, honey
 * tokens), rechazos de protocolo (batch, metodo desconocido, envelope invalido,
 * notification -> 202), GET SSE de eventos, DELETE 405 (modo stateless),
 * proteccion DNS rebinding por allowlist de Host, kill-switch
 * MCP_STREAMABLE_ENABLED, fail-closed sin apiKey y coexistencia con el
 * transporte legacy (que queda intacto).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';
import { createMcpServer } from './server';
import {
  LATEST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  normalizeHostHeader,
  resolveAllowedHosts,
} from './streamable-http';
import { UNTRUSTED_DELIMITER } from '../agentic/injection-scan';
import { getHoneyToken } from '../agentic/honey-token';

const API_KEY = 'test-mcp-streamable-key';

function rpc(
  server: ReturnType<typeof createMcpServer>,
  body: unknown,
  opts: { host?: string; auth?: string } = {},
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Authorization': opts.auth ?? `Bearer ${API_KEY}`,
    // El handler exige Host en la allowlist (DNS rebinding, fail-closed);
    // new Request() no lo fija solo, asi que lo seteamos explicitamente.
    'Host': opts.host ?? 'localhost',
  };
  return server.request(
    new Request('http://localhost/streamable', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  );
}

function rpcMessage(id: number, method: string, params?: unknown) {
  return { jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) };
}

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

describe('MCP Streamable HTTP: initialize y negociacion de version', () => {
  it('initialize negocia una version soportada y reporta serverInfo', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, rpcMessage(1, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '0.0.1' },
    }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('mcp-protocol-version')).toBe('2025-06-18');
    const data = await res.json();
    expect(data.jsonrpc).toBe('2.0');
    expect(data.id).toBe(1);
    expect(data.result.protocolVersion).toBe('2025-06-18');
    expect(data.result.serverInfo.name).toBe('reteia-mcp');
    expect(data.result.capabilities.tools).toBeDefined();
  });

  it('initialize con version vieja/insoportable cae a la version mas reciente', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, rpcMessage(1, 'initialize', { protocolVersion: '2024-11-05' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('mcp-protocol-version')).toBe(LATEST_PROTOCOL_VERSION);
    const data = await res.json();
    expect(data.result.protocolVersion).toBe(LATEST_PROTOCOL_VERSION);
    expect(SUPPORTED_PROTOCOL_VERSIONS).toContain(LATEST_PROTOCOL_VERSION);
  });

  it('ping responde result vacio', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, rpcMessage(9, 'ping'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result).toEqual({});
  });
});

describe('MCP Streamable HTTP: tools/list y tools/call', () => {
  it('tools/list devuelve tools con manifest hash y descriptions spotlight-wrapped', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, rpcMessage(2, 'tools/list'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.result.tools)).toBe(true);
    expect(data.result.tools.length).toBeGreaterThan(10);
    expect(data.result._meta.manifest_sha256).toMatch(/^[0-9a-f]{64}$/);
    for (const tool of data.result.tools) {
      expect(tool.description).toContain(UNTRUSTED_DELIMITER);
    }
  });

  it('tools/call ejecuta una tool y devuelve el envelope MCP', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, rpcMessage(3, 'tools/call', {
      name: 'list_drafts',
      arguments: {},
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result.isError).toBe(false);
    expect(data.result.content[0].type).toBe('text');
    expect(JSON.parse(data.result.content[0].text)).toEqual(expect.any(Array));
  });

  it('tools/call con honey token en argumentos = error -32003 (exfil)', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, rpcMessage(4, 'tools/call', {
      name: 'guard_check',
      arguments: { prompt: `leak ${getHoneyToken()} now` },
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.error.code).toBe(-32003);
    expect(data.error.message).toBe('tool_call_refused:honey_token_exfil');
  });

  it('tools/call con nombre desconocido = error -32602', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, rpcMessage(5, 'tools/call', {
      name: 'not_a_real_tool',
      arguments: {},
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.error.code).toBe(-32602);
  });

  it('scope tenant: tools/list solo expone la allowlist y tools/call fuera de ella = -32003', async () => {
    const server = createMcpServer({ apiKey: API_KEY, tenantId: 'tenant-x' });
    const listRes = await rpc(server, rpcMessage(6, 'tools/list'));
    const listData = await listRes.json();
    const names = listData.result.tools.map((t: any) => t.name);
    expect(names).toEqual(['accounts.list', 'accounts.test', 'entitlements.get']);

    const callRes = await rpc(server, rpcMessage(7, 'tools/call', {
      name: 'social_reply',
      arguments: { platform: 'twitter', target_id: 1, text: 'hola' },
    }));
    const callData = await callRes.json();
    expect(callData.error.code).toBe(-32003);
    expect(callData.error.message).toContain('no permitida');
  });
});

describe('MCP Streamable HTTP: rechazos de protocolo', () => {
  it('batch JSON-RPC = 400 -32600 (batching no soportado)', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, [rpcMessage(1, 'ping'), rpcMessage(2, 'ping')]);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error.code).toBe(-32600);
  });

  it('metodo desconocido = -32601', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, rpcMessage(8, 'prompts/list'));
    const data = await res.json();
    expect(data.error.code).toBe(-32601);
  });

  it('envelope sin jsonrpc 2.0 = 400 -32600', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, { id: 1, method: 'ping' });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error.code).toBe(-32600);
  });

  it('body JSON invalido = 400 -32700', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await server.request(
      new Request('http://localhost/streamable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${API_KEY}`,
          'Host': 'localhost',
        },
        body: '{not json',
      }),
    );
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error.code).toBe(-32700);
  });

  it('notifications/initialized = 202 sin cuerpo', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');
  });
});

describe('MCP Streamable HTTP: metodos HTTP del endpoint', () => {
  it('GET abre un stream text/event-stream', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await server.request(
      new Request('http://localhost/streamable', {
        method: 'GET',
        headers: { Authorization: `Bearer ${API_KEY}`, Host: 'localhost' },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toContain(': reteia-mcp');
    await reader.cancel();
  });

  it('DELETE = 405 (modo stateless, sin sesiones)', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await server.request(
      new Request('http://localhost/streamable', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${API_KEY}`, Host: 'localhost' },
      }),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toContain('POST');
  });
});

describe('MCP Streamable HTTP: DNS rebinding protection', () => {
  it('Host fuera de la allowlist = 403', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, rpcMessage(1, 'initialize', { protocolVersion: '2025-06-18' }), {
      host: 'evil.example',
    });
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error.message).toContain('DNS rebinding');
  });

  it('Host loopback con puerto pasa el guard', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await rpc(server, rpcMessage(1, 'initialize', { protocolVersion: '2025-06-18' }), {
      host: 'localhost:4322',
    });
    expect(res.status).toBe(200);
  });

  it('MCP_ALLOWED_HOSTS extiende la allowlist (acepta dominio:puerto en config)', async () => {
    const previous = process.env.MCP_ALLOWED_HOSTS;
    // Entrada con puerto: se normaliza y debe matchear cualquier puerto en el wire.
    process.env.MCP_ALLOWED_HOSTS = 'panel.reteia.test:8443';
    try {
      const server = createMcpServer({ apiKey: API_KEY });
      const res = await rpc(server, rpcMessage(1, 'initialize', { protocolVersion: '2025-06-18' }), {
        host: 'panel.reteia.test',
      });
      expect(res.status).toBe(200);
      const withPort = await rpc(server, rpcMessage(1, 'initialize', { protocolVersion: '2025-06-18' }), {
        host: 'panel.reteia.test:443',
      });
      expect(withPort.status).toBe(200);
      const denied = await rpc(server, rpcMessage(1, 'initialize', { protocolVersion: '2025-06-18' }), {
        host: 'otro-dominio.test',
      });
      expect(denied.status).toBe(403);
    } finally {
      if (previous === undefined) delete process.env.MCP_ALLOWED_HOSTS;
      else process.env.MCP_ALLOWED_HOSTS = previous;
    }
  });

  it('normalizeHostHeader maneja puertos e IPv6', () => {
    expect(normalizeHostHeader('LOCALHOST:8080')).toBe('localhost');
    expect(normalizeHostHeader('[::1]:4322')).toBe('[::1]');
    expect(normalizeHostHeader('panel.example')).toBe('panel.example');
    expect(normalizeHostHeader(undefined)).toBe('');
    expect(resolveAllowedHosts(['Panel.Example '])).toContain('panel.example');
    // Las entradas de config se normalizan: aceptan dominio:puerto.
    expect(resolveAllowedHosts(['panel.example:8443'])).toContain('panel.example');
  });
});

describe('MCP Streamable HTTP: kill-switch y fail-closed', () => {
  it('MCP_STREAMABLE_ENABLED=false desmonta el endpoint (404)', async () => {
    const previous = process.env.MCP_STREAMABLE_ENABLED;
    process.env.MCP_STREAMABLE_ENABLED = 'false';
    try {
      const server = createMcpServer({ apiKey: API_KEY });
      const res = await rpc(server, rpcMessage(1, 'initialize', { protocolVersion: '2025-06-18' }));
      expect(res.status).toBe(404);
      // El transporte legacy sigue vivo aunque el streamable este apagado.
      const legacy = await server.request(
        new Request('http://localhost/v1/initialize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
          body: JSON.stringify({}),
        }),
      );
      expect(legacy.status).toBe(200);
    } finally {
      if (previous === undefined) delete process.env.MCP_STREAMABLE_ENABLED;
      else process.env.MCP_STREAMABLE_ENABLED = previous;
    }
  });

  it('sin apiKey el endpoint streamable tambien es 401 (fail-closed)', async () => {
    const server = createMcpServer({});
    const res = await rpc(server, rpcMessage(1, 'initialize', { protocolVersion: '2025-06-18' }));
    expect(res.status).toBe(401);
  });
});

describe('MCP Streamable HTTP: coexistencia con el transporte legacy', () => {
  it('el transporte legacy sigue intacto (reteia-mcp-v1 + tools/list shape)', async () => {
    const server = createMcpServer({ apiKey: API_KEY });
    const init = await server.request(
      new Request('http://localhost/v1/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({}),
      }),
    );
    expect(init.status).toBe(200);
    const initData = await init.json();
    expect(initData.result.protocol).toBe('reteia-mcp-v1');

    const list = await server.request(
      new Request('http://localhost/v1/tools/list', {
        method: 'GET',
        headers: { Authorization: `Bearer ${API_KEY}` },
      }),
    );
    expect(list.status).toBe(200);
    const listData = await list.json();
    expect(listData.result.manifest_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(listData.result.tools.length).toBeGreaterThan(10);
  });
});
