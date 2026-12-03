// GNORM CW7: shared live state, read-only and tenant-scoped. One implementation for both the MCP
// Resources (src/mcp/server.ts) and the skill planner (allowed_mcp_resources of each SKILL.md).
import { db } from '../db';

export const RESOURCES = [
  { uri: 'project://state/campaigns', name: 'campaigns', description: 'Campaigns of this tenant (id, name, status, objective, desired_posts)', mimeType: 'application/json' },
  { uri: 'project://state/proposals', name: 'proposals', description: 'Co-Work proposals awaiting human approval, with exact diffs', mimeType: 'application/json' },
  { uri: 'project://state/drafts', name: 'drafts', description: 'Content drafts of this tenant (id, title, status, network, campaign, excerpt)', mimeType: 'application/json' },
  { uri: 'project://state/inbox', name: 'inbox', description: 'Inbound social messages of this tenant (id, channel, author, text, status, sentiment)', mimeType: 'application/json' },
  { uri: 'project://state/activity', name: 'activity', description: 'Last 200 audited actions (Co-Work stages + mediated human writes), hash-chained', mimeType: 'application/json' },
] as const;

/** Rows of a resource for a tenant (null tenant = owner scope: every tenant for business tables). null when the URI is unknown.
 *  proposals/activity are per-tenant partitions (the owner's are tenant_id NULL): `tenant_id IS ?` returns exactly the
 *  queue the caller can approve (getProposal) and one hash chain (verifyTraceChain), never another tenant's. */
export function readResourceRows(uri: string, tenantId: string | null): unknown[] | null {
  if (uri === 'project://state/campaigns') {
    const cols = 'SELECT id, name, status, objective, desired_posts, posts_created, updated_at FROM campaigns';
    return tenantId === null
      ? db.prepare(`${cols} ORDER BY id DESC LIMIT 200`).all()
      : db.prepare(`${cols} WHERE tenant_id = ? ORDER BY id DESC LIMIT 200`).all(tenantId);
  }
  if (uri === 'project://state/drafts') {
    const cols = 'SELECT id, title, status, network, campaign_id, substr(content, 1, 600) AS content, updated_at FROM drafts';
    return tenantId === null
      ? db.prepare(`${cols} ORDER BY id DESC LIMIT 200`).all()
      : db.prepare(`${cols} WHERE tenant_id = ? ORDER BY id DESC LIMIT 200`).all(tenantId);
  }
  if (uri === 'project://state/inbox') {
    const cols = 'SELECT id, channel, item_type, author_name, substr(content, 1, 600) AS content, status, sentiment, priority, fetched_at FROM social_inbox_items';
    return tenantId === null
      ? db.prepare(`${cols} ORDER BY id DESC LIMIT 200`).all()
      : db.prepare(`${cols} WHERE tenant_id = ? ORDER BY id DESC LIMIT 200`).all(tenantId);
  }
  if (uri === 'project://state/proposals') {
    return db.prepare("SELECT proposal_id, skill, action, diffs_json, summary, trace_id, expires_at FROM cowork_proposals WHERE tenant_id IS ? AND status = 'AWAITING_HUMAN_APPROVAL' ORDER BY created_at DESC LIMIT 100").all(tenantId as never);
  }
  if (uri === 'project://state/activity') {
    return db.prepare('SELECT id, trace_id, stage, actor, user_id, data_json, created_at, hash FROM cowork_trace WHERE tenant_id IS ? ORDER BY id DESC LIMIT 200').all(tenantId as never);
  }
  return null;
}
