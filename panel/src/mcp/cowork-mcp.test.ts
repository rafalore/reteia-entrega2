// GNORM CW7: MCP Resources (shared live state) + cowork.propose (agent proposes, never approves).
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createMcpServer } from './server';
import { db } from '../db';

const API_KEY = 'test-mcp-cowork-key';
let camp = 0;
const rpc = (server: ReturnType<typeof createMcpServer>, id: number, method: string, params?: unknown) =>
  server.request(new Request('http://localhost/streamable', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}`, Host: 'localhost' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) }),
  }));

beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  camp = Number(db.prepare("INSERT INTO campaigns (name, status, tenant_id) VALUES ('MCP-CW7', 'active', 'default')").run().lastInsertRowid);
});
afterAll(() => { db.prepare("DELETE FROM campaigns WHERE name = 'MCP-CW7'").run(); });

describe('MCP Co-Work (owner scope)', () => {
  const server = () => createMcpServer({ apiKey: API_KEY });

  it('initialize advertises resources; resources/list exposes campaigns and proposals', async () => {
    const init = await (await rpc(server(), 1, 'initialize', { protocolVersion: '2025-06-18' })).json();
    expect(init.result.capabilities.resources).toBeDefined();
    const list = await (await rpc(server(), 2, 'resources/list')).json();
    expect(list.result.resources.map((r: { uri: string }) => r.uri)).toEqual(['project://state/campaigns', 'project://state/proposals', 'project://state/drafts', 'project://state/inbox', 'project://state/activity']);
  });

  it('resources/read returns live state; unknown uri = not found', async () => {
    const r = await (await rpc(server(), 3, 'resources/read', { uri: 'project://state/campaigns' })).json();
    const rows = JSON.parse(r.result.contents[0].text) as Array<{ id: number }>;
    expect(rows.some((x) => x.id === camp)).toBe(true);
    const nf = await (await rpc(server(), 4, 'resources/read', { uri: 'project://state/secrets' })).json();
    expect(nf.error.code).toBe(-32004);
  });

  it('cowork.propose returns an exact diff and writes nothing; the proposal shows up as a resource', async () => {
    const res = await (await rpc(server(), 5, 'tools/call', {
      name: 'cowork.propose',
      arguments: { intent: { selected_ids: [String(camp)], current_view: 'campaigns', human_intent: 'pausar la campaña' }, action: 'campaign.update', args: { ids: [camp], fields: { status: 'paused' } } },
    })).json();
    expect(res.result.isError).toBe(false);
    const body = JSON.parse(res.result.content[0].text);
    expect(body.ui_component).toBe('HITL_DIFF_CARD');
    expect(body.proposal.status).toBe('AWAITING_HUMAN_APPROVAL');
    // Exact diff: entity/id/field, before = current stored value, after = proposed value.
    expect(body.proposal.diffs).toEqual([{ entity: 'campaigns', id: String(camp), field: 'status', before: 'active', after: 'paused' }]);
    expect((db.prepare('SELECT status FROM campaigns WHERE id = ?').get(camp) as { status: string }).status).toBe('active');
    const pend = await (await rpc(server(), 6, 'resources/read', { uri: 'project://state/proposals' })).json();
    expect(pend.result.contents[0].text).toContain('campaign.update');
  });

  it('there is no MCP tool that approves a proposal (approval is human-only)', async () => {
    const list = await (await rpc(server(), 7, 'tools/list')).json();
    const names = list.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain('cowork.propose');
    expect(names.some((n: string) => /confirm|approve/i.test(n))).toBe(false);
    // C19-992c59: exact allow-list snapshot: any NEW tool (cowork.commit/apply/decide...) fails here until reviewed.
    expect([...names].sort()).toEqual([
      'accounts.list', 'accounts.test', 'cowork.mediate_write', 'cowork.propose', 'create_draft', 'entitlements.get', 'generate_content',
      'get_account_credentials', 'get_content_inventory', 'get_deploy_status', 'get_metrics', 'get_publication_status', 'get_recent_analytics',
      'guard_check', 'list_campaigns', 'list_drafts', 'list_published_content', 'schedule_post', 'social_list_inbound', 'social_reply',
      'tenant.enable', 'tenant.set_plan', 'tenant.suspend',
    ].sort());
  });

  it('cowork.mediate_write is listed; it mediates a named low-risk class and refuses an unmapped route', async () => {
    const list = await (await rpc(server(), 8, 'tools/list')).json();
    expect(list.result.tools.map((t: { name: string }) => t.name)).toContain('cowork.mediate_write');
    const base = { selected_ids: [], current_view: '/admin/campaigns/new', human_intent: 'crear campaña', method: 'POST' };
    const ok = await (await rpc(server(), 9, 'tools/call', { name: 'cowork.mediate_write', arguments: { ...base, route: '/admin/campaigns', payload: { name: 'x', password: 'hunter2' } } })).json();
    expect(ok.result.isError).toBe(false);
    const decision = JSON.parse(ok.result.content[0].text);
    expect(decision).toMatchObject({ decision: 'mediated', class: 'own_records', risk: 'low', skill: 'legacy-write-policy', tool: 'cowork.mediate_write', payload: { name: 'x' } });
    expect(JSON.stringify(decision)).not.toContain('hunter2');
    const no = await (await rpc(server(), 10, 'tools/call', { name: 'cowork.mediate_write', arguments: { ...base, route: '/admin/settings/updates/apply' } })).json();
    expect(JSON.stringify(no)).toContain('mediation_refused');
    expect(no.result?.isError ?? true).toBe(true);
  });
});
