/**
 * otel.test.ts - Tests de observabilidad OTel GenAI (SOTA fase 4).
 *
 * Covers: spans anidados con traza/padre compartidos; atributos gen_ai de
 * facto presentes (operation.name, request/response.model, usage tokens,
 * tenant_id explicito y heredado por contexto); export JSONL con rotacion por
 * tamano; flag OFF = helpers no-op (el archivo no crece); y la ruta
 * /admin/observability listando spans con p50/p95 calculados sobre datos de
 * ejemplo (owner ve todo, tenant solo lo suyo, flag OFF = aviso amable 200).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { appendFileSync, existsSync, readFileSync, rmSync } from 'fs';
import { setFeatureOverride, clearFeatureOverrides } from './db';
import {
  OTEL_FEATURE,
  isOtelEnabled,
  startSpan,
  endSpan,
  readRecentSpans,
  withOtelTenantContext,
  __configureOtelForTest,
  __resetOtelForTest,
} from './otel';
import { createObservabilityRoutes } from './observability-routes';
import { makeToolExecutor } from './agents/goal-runner';
import { generateWithConfig } from './llm';

const TEST_LOG = `database/otel-traces-test-${process.pid}.jsonl`;
const ROTATED_LOG = `${TEST_LOG}.1`;

function readLines(path = TEST_LOG): any[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

function cleanLogs() {
  for (const p of [TEST_LOG, ROTATED_LOG]) {
    if (existsSync(p)) rmSync(p);
  }
}

/** requireAuth stand-in: inyecta user + tenantContext como hace index.ts. */
function makeRequireAuth(opts: { isOwner: boolean; tenantId?: string }) {
  return (handler: (c: any, user: any) => Promise<Response> | Response) => {
    return async (c: any) => {
      const user = { username: 'otel-tester', role: 'admin', tenant_id: opts.tenantId ?? null };
      c.set('user', user);
      c.set('tenantContext', { tenantId: opts.tenantId ?? null, partnerId: null, isOwner: opts.isOwner });
      return handler(c, user);
    };
  };
}

beforeEach(() => {
  __configureOtelForTest({ path: TEST_LOG });
  __resetOtelForTest();
  clearFeatureOverrides();
  cleanLogs();
});

afterEach(() => {
  clearFeatureOverrides();
  __configureOtelForTest();
  __resetOtelForTest();
  cleanLogs();
});

describe('otel span helpers', () => {
  it('flag OFF por defecto y helpers no-op: el archivo no se crea', () => {
    expect(isOtelEnabled()).toBe(false);
    const span = startSpan('chat', { 'gen_ai.operation.name': 'chat' });
    expect(span.active).toBe(false);
    endSpan(span, { 'gen_ai.usage.input_tokens': 5 });
    expect(existsSync(TEST_LOG)).toBe(false);
    expect(readRecentSpans(10)).toEqual([]);
  });

  it('flag explicito en false tambien es no-op', () => {
    setFeatureOverride(OTEL_FEATURE, false);
    expect(isOtelEnabled()).toBe(false);
    const span = startSpan('chat', { 'gen_ai.operation.name': 'chat' });
    endSpan(span);
    expect(existsSync(TEST_LOG)).toBe(false);
  });

  it('spans anidados comparten traza y el hijo apunta al padre', () => {
    setFeatureOverride(OTEL_FEATURE, true);
    const outer = startSpan('invoke_agent', {
      'gen_ai.operation.name': 'invoke_agent',
      tenant_id: 'tenant-a',
    });
    const inner = startSpan('chat', { 'gen_ai.operation.name': 'chat' });
    expect(inner.active).toBe(true);
    expect(inner.traceId).toBe(outer.traceId);
    expect(inner.parentSpanId).toBe(outer.spanId);
    expect(inner.depth).toBe(1);
    endSpan(inner);
    endSpan(outer);

    const lines = readLines();
    expect(lines.length).toBe(2);
    // Se escriben al cerrar: primero el hijo, despues el padre.
    expect(lines[0].spanId).toBe(inner.spanId);
    expect(lines[0].parentSpanId).toBe(outer.spanId);
    expect(lines[0].depth).toBe(1);
    expect(lines[1].spanId).toBe(outer.spanId);
    expect(lines[1].parentSpanId).toBeNull();
    expect(lines[1].depth).toBe(0);
    expect(lines[0].traceId).toBe(lines[1].traceId);
    expect(lines[0].status).toBe('ok');
    expect(typeof lines[0].durationMs).toBe('number');
  });

  it('atributos gen_ai de facto presentes en la linea exportada', () => {
    setFeatureOverride(OTEL_FEATURE, true);
    const span = startSpan('chat', {
      'gen_ai.operation.name': 'chat',
      'gen_ai.request.model': 'llama3.1',
      tenant_id: 'tenant-x',
    });
    endSpan(span, {
      'gen_ai.response.model': 'llama3.1:8b',
      'gen_ai.usage.input_tokens': 120,
      'gen_ai.usage.output_tokens': 45,
    });

    const [line] = readLines();
    expect(line.name).toBe('chat');
    expect(line.attributes['gen_ai.operation.name']).toBe('chat');
    expect(line.attributes['gen_ai.request.model']).toBe('llama3.1');
    expect(line.attributes['gen_ai.response.model']).toBe('llama3.1:8b');
    expect(line.attributes['gen_ai.usage.input_tokens']).toBe(120);
    expect(line.attributes['gen_ai.usage.output_tokens']).toBe(45);
    expect(line.attributes.tenant_id).toBe('tenant-x');
    expect(line.status).toBe('ok');
    expect(line.error).toBeUndefined();
  });

  it('el tenant se hereda del contexto y el error cierra el span como error', async () => {
    setFeatureOverride(OTEL_FEATURE, true);
    const outer = startSpan('invoke_agent', { tenant_id: 'tenant-ctx' });
    const inner = await withOtelTenantContext('tenant-heredado', async () =>
      startSpan('chat', { 'gen_ai.operation.name': 'chat' }),
    );
    expect(inner.parentSpanId).toBe(outer.spanId);
    expect(inner.attrs.tenant_id).toBe('tenant-heredado');
    endSpan(inner, {}, new Error('boom'));
    endSpan(outer);

    const [child, parent] = readLines();
    expect(child.attributes.tenant_id).toBe('tenant-heredado');
    expect(child.status).toBe('error');
    expect(child.error).toBe('boom');
    expect(parent.status).toBe('ok');
  });

  it('JSONL escribe y rota al superar el tope de bytes', () => {
    setFeatureOverride(OTEL_FEATURE, true);
    __configureOtelForTest({ path: TEST_LOG, maxBytes: 400 });
    for (let i = 0; i < 12; i++) {
      const span = startSpan('chat', { 'gen_ai.operation.name': 'chat', n: i });
      endSpan(span);
    }
    expect(existsSync(ROTATED_LOG)).toBe(true);
    const rotated = readLines(ROTATED_LOG);
    const current = readLines();
    expect(rotated.length).toBeGreaterThan(0);
    expect(current.length).toBeGreaterThan(0);
    // El archivo actual tiene el ultimo span escrito; la rotacion piso .1
    // (rename con overwrite, sin encadenar).
    expect(current[current.length - 1].attributes.n).toBe(11);
    // El archivo actual respeta el tope razonablemente (una linea por encima).
    expect(readFileSync(TEST_LOG, 'utf8').length).toBeLessThan(1200);
  });

  it('readRecentSpans tolera lineas corruptas y parsea de atras hacia adelante', () => {
    setFeatureOverride(OTEL_FEATURE, true);
    const first = startSpan('chat', { 'gen_ai.operation.name': 'chat', orden: 1 });
    endSpan(first);
    appendFileSync(TEST_LOG, 'esto no es json\n');
    const second = startSpan('chat', { 'gen_ai.operation.name': 'chat', orden: 2 });
    endSpan(second);

    const spans = readRecentSpans(10);
    expect(spans.length).toBe(2);
    expect(spans[0].attributes.orden).toBe(2);
    expect(spans[1].attributes.orden).toBe(1);
  });
});

describe('GET /admin/observability', () => {
  function seedExampleSpans() {
    const chat = (tenant: string, durationMs: number, inT: number, outT: number) =>
      JSON.stringify({
        traceId: 'trace-ej',
        spanId: `span-${tenant}-${durationMs}`,
        parentSpanId: null,
        name: 'chat',
        depth: 0,
        startTimeMs: Date.now(),
        durationMs,
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.request.model': 'llama-ejemplo',
          'gen_ai.usage.input_tokens': inT,
          'gen_ai.usage.output_tokens': outT,
          tenant_id: tenant,
        },
        status: 'ok',
      });
    const tool = (tenant: string) =>
      JSON.stringify({
        traceId: 'trace-ej',
        spanId: `span-tool-${tenant}`,
        parentSpanId: 'span-rt-30',
        name: 'execute_tool',
        depth: 1,
        startTimeMs: Date.now(),
        durationMs: 7,
        attributes: {
          'gen_ai.operation.name': 'execute_tool',
          'tool.name': 'list_services',
          tenant_id: tenant,
        },
        status: 'ok',
      });
    const lines = [
      chat('rt-tenant', 10, 100, 50),
      chat('rt-tenant', 20, 110, 55),
      chat('rt-tenant', 30, 120, 60),
      chat('rt-tenant', 40, 130, 65),
      chat('rt-tenant', 100, 500, 250),
      chat('otro-tenant', 15, 60, 30),
      tool('rt-tenant'),
    ];
    appendFileSync(TEST_LOG, `${lines.join('\n')}\n`);
  }

  it('lista spans, calcula p50/p95 y el costo por tenant (vista del dueno)', async () => {
    setFeatureOverride(OTEL_FEATURE, true);
    seedExampleSpans();
    const app = createObservabilityRoutes(makeRequireAuth({ isOwner: true }) as any);

    const res = await app.request('/');
    expect(res.status).toBe(200);
    const html = await res.text();

    // Latencia p50/p95 de los spans chat (nearest-rank sobre los 6 chats de
    // ambos tenants ordenados: 10,15,20,30,40,100).
    expect(html).toContain('p50 = 20 ms');
    expect(html).toContain('p95 = 100 ms');
    // Costo por tenant: tokens in/out agregados y costo estimado.
    expect(html).toContain('rt-tenant');
    expect(html).toContain('otro-tenant');
    expect(html).toContain('US$');
    // Tabla de spans recientes.
    expect(html).toContain('llama-ejemplo');
    expect(html).toContain('execute_tool');
    expect(html).toContain('list_services');
  });

  it('un usuario de tenant ve solo las trazas de su espacio de trabajo', async () => {
    setFeatureOverride(OTEL_FEATURE, true);
    seedExampleSpans();
    const app = createObservabilityRoutes(makeRequireAuth({ isOwner: false, tenantId: 'rt-tenant' }) as any);

    const res = await app.request('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('rt-tenant');
    expect(html).not.toContain('otro-tenant');
  });

  it('flag OFF: aviso amable con link a /admin/modules (status 200)', async () => {
    seedExampleSpans();
    const app = createObservabilityRoutes(makeRequireAuth({ isOwner: true }) as any);

    const res = await app.request('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('/admin/modules');
    expect(html).toContain('no activado');
    expect(html).not.toContain('p50');
  });
});

describe('aislamiento de trazas concurrentes (pila en AsyncLocalStorage)', () => {
  it('dos corridas intercaladas no se cruzan: trazas separadas y parentesco correcto', async () => {
    setFeatureOverride(OTEL_FEATURE, true);
    const tick = () => new Promise((r) => setTimeout(r, 1));

    async function corrida(tenant: string) {
      return withOtelTenantContext(tenant, async () => {
        const agent = startSpan('invoke_agent', { 'gen_ai.operation.name': 'invoke_agent' });
        await tick();
        const chat = startSpan('chat', { 'gen_ai.operation.name': 'chat' });
        await tick();
        endSpan(chat);
        const tool = startSpan('execute_tool', { 'gen_ai.operation.name': 'execute_tool' });
        endSpan(tool);
        await tick();
        endSpan(agent);
        return { agent, chat, tool };
      });
    }

    const [r1, r2] = await Promise.all([corrida('tenant-1'), corrida('tenant-2')]);

    // Trazas separadas: cada corrida genero su propio traceId raiz.
    expect(r1.agent.traceId).not.toBe(r2.agent.traceId);
    // Parentesco correcto dentro de cada corrida.
    for (const r of [r1, r2]) {
      expect(r.chat.parentSpanId).toBe(r.agent.spanId);
      expect(r.tool.parentSpanId).toBe(r.agent.spanId);
      expect(r.chat.traceId).toBe(r.agent.traceId);
      expect(r.tool.traceId).toBe(r.agent.traceId);
      expect(r.chat.depth).toBe(1);
    }

    const lines = readLines();
    expect(lines.length).toBe(6);
    // Cada traza tiene exactamente sus 3 spans, con su tenant.
    const byTrace = new Map<string, number>();
    for (const line of lines) {
      byTrace.set(line.traceId, (byTrace.get(line.traceId) ?? 0) + 1);
      expect(['tenant-1', 'tenant-2']).toContain(line.attributes.tenant_id);
      const expectedTenant = line.traceId === r1.agent.traceId ? 'tenant-1' : 'tenant-2';
      expect(line.attributes.tenant_id).toBe(expectedTenant);
    }
    expect([...byTrace.values()].sort()).toEqual([3, 3]);
  });
});

describe('instrumentacion atravesando wrappers (flag ON)', () => {
  it('makeToolExecutor preserva el resultado ok y escribe span execute_tool', async () => {
    setFeatureOverride(OTEL_FEATURE, true);
    const executor = makeToolExecutor();
    const ctx: any = {
      nodeId: 'n1',
      config: { goal_type: 'publish', channels: ['instagram'] },
      tenantId: 'wrap-t',
      runId: 'r1',
    };
    const result: any = await executor(ctx);
    expect(result.ok).toBe(true);
    expect(result.value.status).toBe('awaiting_approval');

    const [line] = readLines();
    expect(line.name).toBe('execute_tool');
    expect(line.attributes['gen_ai.operation.name']).toBe('execute_tool');
    expect(line.attributes['tool.name']).toBe('publish');
    expect(line.attributes.tenant_id).toBe('wrap-t');
    expect(line.attributes['tool.ok']).toBe(true);
  });

  it('makeToolExecutor preserva el resultado fallido (ok:false) en el span', async () => {
    setFeatureOverride(OTEL_FEATURE, true);
    const executor = makeToolExecutor();
    const ctx: any = {
      nodeId: 'n2',
      config: { goal_type: 'tool_mcp', tool: 'enable_service' },
      tenantId: 'wrap-t',
      runId: 'r2',
    };
    const result: any = await executor(ctx);
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();

    const [line] = readLines();
    expect(line.name).toBe('execute_tool');
    expect(line.attributes['tool.name']).toBe('enable_service');
    expect(line.attributes['tool.ok']).toBe(false);
  });

  it('generateWithConfig preserva el resultado y escribe span chat', async () => {
    setFeatureOverride(OTEL_FEATURE, true);
    const result = await generateWithConfig(
      { prompt: 'hola' },
      { provider: 'proveedor-inexistente', model: 'm-wrap' },
      'sys',
      0.7,
      100,
    );
    expect(result.success).toBe(false);
    expect(result.provider).toBe('proveedor-inexistente');
    expect(result.model).toBe('m-wrap');
    expect(result.error).toContain('implementación');

    const [line] = readLines();
    expect(line.name).toBe('chat');
    expect(line.attributes['gen_ai.operation.name']).toBe('chat');
    expect(line.attributes['gen_ai.request.model']).toBe('m-wrap');
    expect(line.status).toBe('error');
    expect(line.error).toContain('implementación');
  });
});
