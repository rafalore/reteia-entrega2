// client.test.ts - Regresión: errores a nivel tool (isError:true dentro de un
// HTTP 200) tienen que surfacear como ok:false. Caso real: Odoo devolvió un
// error de ACL dentro del envelope y la cola de sync CRM marcó "done" una
// entrega rechazada (lead perdido en silencio).
import { describe, it, expect, afterEach } from 'bun:test';
import { mcpCallTool } from './client';

const originalFetch = (globalThis as any).fetch;

afterEach(() => {
  (globalThis as any).fetch = originalFetch;
});

const cfg = {
  baseUrl: 'http://example.test/mcp/v1',
  apiKey: 'k',
  clientId: 'test',
  timeoutMs: 5000,
};

describe('MCP client: errores de tool dentro de HTTP 200', () => {
  it('isError:true => ok:false con el detalle del content[].text', async () => {
    (globalThis as any).fetch = async () =>
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          result: {
            content: [{ type: 'text', text: '{"error": "No puede acceder a crm.lead"}' }],
            isError: true,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const res = await mcpCallTool(cfg, 'lead_create', { external_id: 'reteia:x' });
    if (res.ok) throw new Error('se esperaba error');
    expect(res.code).toBe('tool_error');
    expect(res.error).toContain('crm.lead');
  });

  it('isError:true sin content => ok:false con mensaje genérico', async () => {
    (globalThis as any).fetch = async () =>
      new Response(JSON.stringify({ jsonrpc: '2.0', result: { isError: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    const res = await mcpCallTool(cfg, 'lead_create', {});
    if (res.ok) throw new Error('se esperaba error');
    expect(res.code).toBe('tool_error');
  });

  it('resultado exitoso sigue ok:true (content con isError ausente/false)', async () => {
    (globalThis as any).fetch = async () =>
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          result: { content: [{ type: 'text', text: '{"ok": true, "lead_id": 1}' }], isError: false },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const res = await mcpCallTool<{ lead_id: number }>(cfg, 'lead_create', {});
    if (!res.ok) throw new Error(res.error);
    expect((res.result as any).content[0].text).toContain('lead_id');
  });

  it('HTTP 500 sigue ok:false como antes', async () => {
    (globalThis as any).fetch = async () =>
      new Response(JSON.stringify({ error: 'boom' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    const res = await mcpCallTool(cfg, 'lead_create', {});
    if (res.ok) throw new Error('se esperaba error');
    expect(res.status).toBe(500);
  });

  it('body no-JSON inválido => ok:false (parse error)', async () => {
    (globalThis as any).fetch = async () =>
      new Response('boom', { status: 200, headers: { 'Content-Type': 'application/json' } });
    const res = await mcpCallTool(cfg, 'lead_create', {});
    if (res.ok) throw new Error('se esperaba error');
  });
});
