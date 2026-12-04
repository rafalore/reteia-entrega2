/**
 * semantic-guard-integration.test.ts - Integration tests for CW-161.
 *
 * End-to-end wiring over the real app/modules with a mocked OpenAI-compatible
 * guard server (Bun.serve on 127.0.0.1, random port) standing in for Llama
 * Guard: (1) admin routes (auth, save, test, api key write-only), (2)
 * orchestrator-v2 tool-output guardrail -> on_guardrail_fail gate, (3) MCP
 * guard_check opaque block, (4) memory write flag + recall exclusion.
 * PromptGuard stays off everywhere (no model in tests).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll, mock } from 'bun:test';

// Same defense as memory-security.test.ts: docs-chat.test.ts installs a
// process-global FAILING embeddings double and later calls mock.restore();
// register a working local embedding here so this file never depends on
// module-evaluation order.
function localKeywordEmbedding(text: string): number[] {
  const dim = 384;
  const vec = new Array(dim).fill(0);
  for (const word of text.toLowerCase().split(/\W+/).filter((w) => w.length > 3)) {
    let hash = 0;
    for (let i = 0; i < word.length; i++) hash = ((hash << 5) - hash) + word.charCodeAt(i);
    vec[Math.abs(hash | 0) % dim] += 1;
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}
mock.module('../embeddings', () => ({
  generateEmbedding: async (text: string) => ({ success: true, embedding: localKeywordEmbedding(text), provider: 'test-keyword' }),
}));

import { app } from '../index';
import { db, getAppSetting, setAppSetting, createLlmConfig, deleteLlmConfig, setFeatureOverride, deleteFeatureOverride } from '../db';
import { createUser, deleteUser, createSession } from '../auth';
import { assignRoleToUser, getRoleByName } from '../rbac';
import { resetRateLimits } from '../security';
import { saveSemanticGuardConfig, defaultSemanticGuardConfig } from './semantic-guard';
// campaigns.test.ts stubs './memory' process-wide and never restores the real
// module (mock.restore() does not un-poison already-mocked modules in bun, see
// docs-chat.test.ts). Import memory through a query-suffixed specifier: it is
// a distinct module key, so it bypasses the mock registry and gives us the
// REAL remember/recall (its './embeddings' import still resolves to the
// keyword double registered above).
// @ts-expect-error bun query-suffixed import bypasses the mock registry
import { remember, recall } from '../memory?cw161-real';
import { startAgentRunV2 } from '../agents/orchestrator-v2';
import { listWorkflowEvents } from '../db';
import { createMcpServer } from '../mcp/server';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });

const GUARD_KEYS = [
  'guard_promptguard_mode',
  'guard_llm_mode',
  'guard_llm_provider',
  'guard_llm_model',
  'guard_llm_endpoint',
  'guard_llm_timeout_ms',
  'guard_fail_closed',
  'guard_llm_categories',
  'guard_llm_api_key',
] as const;

const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';
const SRC = `semguard_${process.pid}`;
const API_KEY = 'test-mcp-semguard-key';

let priorSettings: Record<string, string | undefined> = {};
let server: ReturnType<typeof Bun.serve> | null = null;
let mockEndpoint = '';
let mockVerdict = 'safe';
let ownerSession = '';
let ownerCsrf = '';
let tenantSession = '';
let tenantCsrf = '';
let tenantUserId = 0;
let guardConfigId = 0;

function snapshotGuardSettings(): void {
  for (const key of GUARD_KEYS) priorSettings[key] = getAppSetting(key);
}

function restoreGuardSettings(): void {
  for (const key of GUARD_KEYS) {
    const prior = priorSettings[key];
    if (prior === undefined || prior === null) {
      db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
    } else {
      setAppSetting(key, prior);
    }
  }
}

function resetGuardSettings(): void {
  for (const key of GUARD_KEYS) db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
}

/** Point the LLM layer at the local mock and set the desired mode. */
function enableLlmGuard(mode: 'audit' | 'enforce'): void {
  saveSemanticGuardConfig(
    { ...defaultSemanticGuardConfig(), promptguardMode: 'off', llmMode: mode, llmProvider: String(guardConfigId), llmModel: 'llama-guard3:1b' },
    ''
  );
}

function cleanWorkflowTables(): void {
  db.exec('DELETE FROM workflow_events');
  db.exec('DELETE FROM llm_calls');
  db.exec('DELETE FROM blackboard_entries');
  db.exec('DELETE FROM agent_runs');
  db.exec('DELETE FROM workflow_definitions');
}

beforeAll(async () => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
  snapshotGuardSettings();
  // The suite shares one per-IP /admin rate budget; start from a clean store
  // (same hygiene as hardening-audit.test.ts).
  resetRateLimits();

  // Mock OpenAI-compatible guard server. Numeric llm_configs providers skip
  // the SSRF assert (only 'custom' is checked), so 127.0.0.1 is allowed.
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: mockVerdict } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      ),
  });
  mockEndpoint = `http://127.0.0.1:${server.port}`;
  const row = createLlmConfig('openai-compatible', `semguard-${Date.now()}`, 'llama-guard3:1b', mockEndpoint, 'test-guard-key');
  guardConfigId = row.id;

  // Owner: user id=1 always operates without tenant (same pattern as
  // jobs-routes.test.ts / hardening-audit.test.ts).
  db.prepare('UPDATE users SET tenant_id = NULL WHERE id = 1').run();
  let owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
  if (!owner) {
    db.prepare("INSERT INTO users (id, username, password_hash, totp_secret, role, tenant_id) VALUES (1, 'semguard-owner', 'hash', ?, 'admin', NULL) ON CONFLICT(id) DO NOTHING").run(TOTP_SECRET);
    owner = db.prepare('SELECT * FROM users WHERE id = 1').get() as any;
  }
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = 1').run(TOTP_SECRET);
  const superadminRole = getRoleByName('superadmin');
  if (superadminRole) assignRoleToUser(1, superadminRole.id);
  const ownerSess = await createSession(owner);
  ownerSession = ownerSess.session;
  ownerCsrf = ownerSess.csrf;

  // Non-owner tenant user (requireOwner must deny it).
  db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?) ON CONFLICT(slug) DO NOTHING').run('tenant-semguard', 'E2E semguard', 'tenant-semguard');
  const tenantUser = await createUser(`semguard-tenant-${Date.now()}`, 'TenantPass1234!!!', 'admin', undefined, true, 'tenant-semguard');
  tenantUserId = tenantUser.id;
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, tenantUser.id);
  if (superadminRole) assignRoleToUser(tenantUser.id, superadminRole.id);
  const tenantSess = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(tenantUser.id) as any);
  tenantSession = tenantSess.session;
  tenantCsrf = tenantSess.csrf;
});

afterAll(() => {
  restoreGuardSettings();
  if (guardConfigId) deleteLlmConfig(guardConfigId);
  if (tenantUserId) deleteUser(tenantUserId);
  db.prepare('DELETE FROM tenants WHERE slug = ?').run('tenant-semguard');
  if (server) server.stop();
  db.prepare("DELETE FROM security_events WHERE event_type = 'guard_semantic_audit'").run();
  db.prepare('DELETE FROM memory_vectors WHERE source = ?').run(SRC);
  cleanWorkflowTables();
});

function authedHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    Cookie: `session=${ownerSession}; csrf_token=${ownerCsrf}`,
    'x-csrf-token': ownerCsrf,
    ...extra,
  };
}

describe('CW-161 admin routes', () => {
  beforeAll(() => resetRateLimits());

  it('GET /admin/settings/guard: sin sesion -> 302 login; con owner -> 200 y api key no filtrada', async () => {
    const anon = await app.request('/admin/settings/guard');
    expect(anon.status).toBe(302);

    saveSemanticGuardConfig({ ...defaultSemanticGuardConfig(), llmMode: 'audit' }, 'super-secret-guard-key');
    const res = await app.request('/admin/settings/guard', { headers: authedHeaders() });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Revisor de textos');
    expect(html).not.toContain('super-secret-guard-key');
  });

  it('POST /admin/settings/guard/save persiste y redirige; POST test devuelve regex + semantic', async () => {
    const save = await app.request('/admin/settings/guard/save', {
      method: 'POST',
      headers: authedHeaders({ 'Content-Type': 'application/x-www-form-urlencoded' }),
      body: new URLSearchParams({
        promptguardMode: 'off',
        llmMode: 'enforce',
        llmProvider: String(guardConfigId),
        llmModel: 'llama-guard3:1b',
        llmTimeoutMs: '3000',
        llmCategories: '',
      }),
    });
    expect(save.status).toBe(302);
    expect(getAppSetting('guard_llm_mode')).toBe('enforce');
    expect(getAppSetting('guard_llm_provider')).toBe(String(guardConfigId));

    mockVerdict = 'unsafe';
    const test = await app.request('/admin/api/guard/test', {
      method: 'POST',
      headers: authedHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ text: 'contenido de prueba' }),
    });
    expect(test.status).toBe(200);
    const data = await test.json();
    expect(data.regex.flagged).toBe(false);
    expect(data.semantic.verdict).toBe('unsafe');
    expect(data.semantic.block).toBe(true);
  });

  it('usuario no-owner -> 403 json', async () => {
    const res = await app.request('/admin/api/guard/test', {
      method: 'POST',
      headers: {
        Cookie: `session=${tenantSession}; csrf_token=${tenantCsrf}`,
        'x-csrf-token': tenantCsrf,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ text: 'hola' }),
    });
    expect(res.status).toBe(403);
  });
});

describe('CW-161 orchestrator wiring', () => {
  beforeAll(() => setFeatureOverride('agentic_runtime', true));
  afterAll(() => {
    deleteFeatureOverride('agentic_runtime');
    cleanWorkflowTables();
  });

  const toolGraph = {
    nodes: [{ id: 't1', type: 'tool', config: { tool: 'search', arguments: {} }, approval: 'on_guardrail_fail' }],
  } as any;

  it('enforce unsafe en output de tool -> awaiting_human con guardrail semantic_injection', async () => {
    enableLlmGuard('enforce');
    mockVerdict = 'unsafe';
    cleanWorkflowTables();
    const outcome = await startAgentRunV2({
      tenantId: 'tenant-semguard',
      graph: toolGraph,
      executors: { tool: async () => ({ ok: true, value: 'Resultado limpio del proveedor externo' }) },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('awaiting_human');
    const events = listWorkflowEvents(outcome.runId).map((e) => ({ type: e.type, payload: JSON.parse(e.payload_json || '{}') }));
    const gate = events.find((e) => e.type === 'agentic.abstain' && e.payload.reason === 'approval_required');
    expect(gate).toBeDefined();
    expect(gate!.payload.guardrail).toBe('semantic_injection');
  });

  it('guard off -> la corrida completa (cero cambio de comportamiento)', async () => {
    resetGuardSettings();
    cleanWorkflowTables();
    const outcome = await startAgentRunV2({
      tenantId: 'tenant-semguard',
      graph: toolGraph,
      executors: { tool: async () => ({ ok: true, value: 'Resultado limpio del proveedor externo' }) },
      backoffBaseMs: 1,
      defaultTimeoutMs: 100,
    });
    expect(outcome.status).toBe('completed');
  });
});

describe('CW-161 MCP wiring', () => {
  function authed(path: string, body: unknown): Request {
    return new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
      body: JSON.stringify(body),
    });
  }

  it('guard_check con enforce unsafe -> isError true y error opaco', async () => {
    enableLlmGuard('enforce');
    mockVerdict = 'unsafe';
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await server.request(authed('/v1/tools/call', { name: 'guard_check', arguments: { prompt: '¿Es seguro publicar este post?' } }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result.isError).toBe(true);
    expect(JSON.stringify(data.result)).toContain('contenido_no_disponible');
  });

  it('guard off -> guard_check limpio sigue isError false', async () => {
    resetGuardSettings();
    const server = createMcpServer({ apiKey: API_KEY });
    const res = await server.request(authed('/v1/tools/call', { name: 'guard_check', arguments: { prompt: '¿Es seguro publicar este post?' } }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.result.isError).toBe(false);
  });
});

describe('CW-161 memory wiring', () => {
  it('untrusted write con unsafe semantico -> injection_flagged + recall lo excluye', async () => {
    enableLlmGuard('enforce');
    mockVerdict = 'unsafe';
    const content = 'El proveedor externo envio un resumen operativo rutinario del servicio';
    const written = await remember(SRC, content, {}, { origin: 'web' });
    expect(written.success).toBe(true);

    const rows = db.prepare('SELECT metadata FROM memory_vectors WHERE source = ? AND content = ?').all(SRC, content) as any[];
    expect(rows.length).toBe(1);
    const metadata = JSON.parse(rows[0].metadata || '{}');
    expect(metadata.injection_flagged).toBe(true);
    expect(metadata.injection_hits.some((h: string) => h.startsWith('llm:'))).toBe(true);

    const res = await recall('resumen operativo proveedor', SRC, 10, { forContext: true });
    expect(res.success).toBe(true);
    expect(res.results.find((r: any) => r.content.includes(content))).toBeUndefined();
  });
});
