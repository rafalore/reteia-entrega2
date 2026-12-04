// GNORM CW4: typed cowork actions on the core entities. Each action = zod schema + read-only preview
// (exact before/after) + current (re-read for compare-before-write) + apply (the only writer).
import { z } from 'zod';
import { db, getCampaignById, updateCampaign, deleteCampaign, type Campaign } from '../db';
import { registerAction, getAction, CoworkError, type ActionContext, type CoworkAction } from './engine';
import type { FieldDiff } from './contracts';
import { triggerWebhook } from '../webhooks';
import { triggerAutomationOutbound } from '../automation-webhooks';
import { remember } from '../memory';
import { createSocialReply, getSocialInboxItemById, updateSocialInboxItem } from '../db';
import { TENANT_ACTIONS } from './tenant-actions';

const Ids = z.array(z.coerce.number().int().positive()).min(1).max(50);
const CAMPAIGN_FIELDS = ['name', 'description', 'objective', 'target_audience', 'keywords', 'desired_posts', 'status'] as const;
type CampaignField = (typeof CAMPAIGN_FIELDS)[number];

const CampaignUpdateArgs = z.object({
  ids: Ids,
  fields: z.object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(2000).optional(),
    objective: z.string().max(2000).optional(),
    target_audience: z.string().max(2000).optional(),
    keywords: z.string().max(1000).optional(),
    desired_posts: z.number().int().min(0).max(1000).optional(),
    status: z.enum(['active', 'paused', 'completed', 'archived']).optional(),
  }).strict().refine((f) => Object.keys(f).length > 0, 'fields must not be empty'),
}).strict();
type CampaignUpdate = z.infer<typeof CampaignUpdateArgs>;

const scope = (ctx: ActionContext) => ctx.tenantId ?? undefined;
function loadCampaign(id: number, ctx: ActionContext): Campaign {
  const c = getCampaignById(id, scope(ctx));
  if (!c) throw new CoworkError(404, 'not_found', `campaign ${id} not found`);
  return c;
}

const campaignUpdate: CoworkAction<CampaignUpdate> = {
  name: 'campaign.update',
  sensitive: true,
  permission: 'posts.create', // same RBAC as the legacy campaign routes
  schema: CampaignUpdateArgs,
  preview(a, ctx) {
    const out: FieldDiff[] = [];
    for (const id of a.ids) {
      const c = loadCampaign(id, ctx);
      for (const f of Object.keys(a.fields) as CampaignField[]) {
        out.push({ entity: 'campaigns', id: String(id), field: f, before: c[f] ?? null, after: a.fields[f] });
      }
    }
    return out;
  },
  current(a, ctx) {
    const out: FieldDiff[] = [];
    for (const id of a.ids) {
      const c = getCampaignById(id, scope(ctx));
      for (const f of Object.keys(a.fields) as CampaignField[]) {
        out.push({ entity: 'campaigns', id: String(id), field: f, before: c ? (c[f] ?? null) : undefined, after: undefined });
      }
    }
    return out;
  },
  apply(a, ctx) {
    const f = a.fields;
    for (const id of a.ids) {
      updateCampaign(id, {
        name: f.name, description: f.description, objective: f.objective, targetAudience: f.target_audience,
        keywords: f.keywords, desiredPosts: f.desired_posts, status: f.status,
      }, scope(ctx));
    }
  },
  // Feature parity with the legacy POST /admin/campaigns/:id/status: completing fires campaign.completed.
  afterApply(a) {
    if (a.fields.status === 'completed') for (const id of a.ids) void triggerWebhook('campaign.completed', { campaign_id: id });
  },
};

const CampaignDeleteArgs = z.object({ ids: Ids }).strict();
type CampaignDelete = z.infer<typeof CampaignDeleteArgs>;
// A deletion is shown as the whole row going away: field '*' before = row snapshot, after = undefined (JSON Patch remove).
const snapshot = (c: Campaign) => ({ name: c.name, status: c.status, objective: c.objective, desired_posts: c.desired_posts, posts_created: c.posts_created, updated_at: c.updated_at });

const campaignDelete: CoworkAction<CampaignDelete> = {
  name: 'campaign.delete',
  sensitive: true,
  permission: 'posts.create',
  schema: CampaignDeleteArgs,
  preview(a, ctx) {
    return a.ids.map((id) => ({ entity: 'campaigns', id: String(id), field: '*', before: snapshot(loadCampaign(id, ctx)), after: undefined }));
  },
  current(a, ctx) {
    return a.ids.map((id) => {
      const c = getCampaignById(id, scope(ctx));
      return { entity: 'campaigns', id: String(id), field: '*', before: c ? snapshot(c) : undefined, after: undefined };
    });
  },
  apply(a, ctx) {
    for (const id of a.ids) deleteCampaign(id, scope(ctx));
  },
};

// ---------------------------------------------------------------------------
// Drafts (review queue). Same rules as the legacy /admin/review/:id/{approve,approve-admin,reject,delete}:
// admin approves (status approved + approved_by); a non-admin on a pending draft only marks it as
// editor-reviewed (approved_by); approval fires draft.approved outbound + approved_draft memory.
// ---------------------------------------------------------------------------
type DraftRow = { id: number; title: string; content: string; content_type: string; category: string | null; status: string; approved_by: string | null; updated_at: string };
const DraftIds = z.object({ ids: Ids }).strict();
type DraftIdsArgs = z.infer<typeof DraftIds>;
const getDraft = (id: number): DraftRow | null =>
  (db.prepare('SELECT id, title, content, content_type, category, status, approved_by, updated_at FROM drafts WHERE id = ?').get(id) as DraftRow | null) ?? null;
function loadDraft(id: number): DraftRow {
  const d = getDraft(id);
  if (!d) throw new CoworkError(404, 'not_found', `draft ${id} not found`);
  return d;
}
const isAdmin = (ctx: ActionContext) => ctx.actor?.role === 'admin';
function approvalTarget(d: DraftRow, ctx: ActionContext): Partial<Pick<DraftRow, 'status' | 'approved_by'>> {
  const who = ctx.actor?.username ?? 'unknown';
  if (isAdmin(ctx)) return { status: 'approved', approved_by: who };
  if (d.status === 'pending') return { approved_by: who };
  throw new CoworkError(403, 'forbidden', 'Solo un administrador puede aprobar y publicar.');
}

const draftApprove: CoworkAction<DraftIdsArgs> = {
  name: 'draft.approve',
  sensitive: true,
  permission: 'posts.create',
  schema: DraftIds,
  preview(a, ctx) {
    return a.ids.flatMap((id) => {
      const d = loadDraft(id);
      return Object.entries(approvalTarget(d, ctx)).map(([field, after]) => ({ entity: 'drafts', id: String(id), field, before: d[field as keyof DraftRow] ?? null, after }));
    });
  },
  current(a) {
    return a.ids.flatMap((id) => {
      const d = getDraft(id);
      return (['status', 'approved_by'] as const).map((field) => ({ entity: 'drafts', id: String(id), field, before: d ? (d[field] ?? null) : undefined, after: undefined }));
    });
  },
  apply(a, ctx) {
    for (const id of a.ids) {
      const t = approvalTarget(loadDraft(id), ctx);
      if (t.status) db.prepare("UPDATE drafts SET status = 'approved', approved_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(t.approved_by!, id);
      else db.prepare('UPDATE drafts SET approved_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(t.approved_by!, id);
    }
  },
  afterApply(a, ctx) {
    if (!isAdmin(ctx)) return;
    for (const id of a.ids) {
      const d = getDraft(id);
      void triggerAutomationOutbound('draft.approved', { draft_id: id, title: d?.title, approved_by: ctx.actor?.username });
      if (d) remember('approved_draft', `${d.title}\n\n${d.content.slice(0, 2000)}`, { draftId: id, contentType: d.content_type, category: d.category }).catch(() => {});
    }
  },
};

const draftReject: CoworkAction<DraftIdsArgs> = {
  name: 'draft.reject',
  sensitive: true,
  permission: 'posts.create',
  schema: DraftIds,
  preview(a) { return a.ids.map((id) => ({ entity: 'drafts', id: String(id), field: 'status', before: loadDraft(id).status, after: 'rejected' })); },
  current(a) { return a.ids.map((id) => ({ entity: 'drafts', id: String(id), field: 'status', before: getDraft(id)?.status, after: undefined })); },
  apply(a) { for (const id of a.ids) db.prepare("UPDATE drafts SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id); },
};

const draftSnap = (d: DraftRow) => ({ title: d.title, status: d.status, content_type: d.content_type, updated_at: d.updated_at });
const draftDelete: CoworkAction<DraftIdsArgs> = {
  name: 'draft.delete',
  sensitive: true,
  permission: 'posts.create',
  schema: DraftIds,
  preview(a) { return a.ids.map((id) => ({ entity: 'drafts', id: String(id), field: '*', before: draftSnap(loadDraft(id)), after: undefined })); },
  current(a) { return a.ids.map((id) => { const d = getDraft(id); return { entity: 'drafts', id: String(id), field: '*', before: d ? draftSnap(d) : undefined, after: undefined }; }); },
  apply(a) { for (const id of a.ids) db.prepare('DELETE FROM drafts WHERE id = ?').run(id); },
};

// ---------------------------------------------------------------------------
// Social inbox reply (skill social-reply). Same effect as POST /admin/api/social/inbox/:id/reply:
// the reply is queued as pending_approval (the existing channel sender publishes approved replies) and
// the inbound item moves to pending_approval. Nothing reaches the third party from this action.
// ---------------------------------------------------------------------------
const SocialReplyArgs = z.object({ message_id: z.coerce.number().int().positive(), text: z.string().trim().min(1).max(1000) }).strict();
type SocialReplyA = z.infer<typeof SocialReplyArgs>;
const lastReplyText = (itemId: number) => (db.prepare('SELECT text FROM social_replies WHERE inbox_item_id = ? ORDER BY id DESC LIMIT 1').get(itemId) as { text: string } | null)?.text ?? null;

const socialReply: CoworkAction<SocialReplyA> = {
  name: 'social.reply',
  sensitive: true,
  permission: 'social.edit',
  schema: SocialReplyArgs,
  preview(a) {
    const item = getSocialInboxItemById(a.message_id);
    if (!item) throw new CoworkError(404, 'not_found', `inbound message ${a.message_id} not found`);
    const id = String(a.message_id);
    return [
      { entity: 'social_inbox_items', id, field: 'status', before: item.status ?? null, after: 'pending_approval' },
      { entity: 'social_inbox_items', id, field: 'reply_text', before: lastReplyText(a.message_id), after: a.text },
    ];
  },
  current(a) {
    const item = getSocialInboxItemById(a.message_id);
    const id = String(a.message_id);
    return [
      { entity: 'social_inbox_items', id, field: 'status', before: item ? (item.status ?? null) : undefined, after: undefined },
      { entity: 'social_inbox_items', id, field: 'reply_text', before: item ? lastReplyText(a.message_id) : undefined, after: undefined },
    ];
  },
  apply(a) {
    const item = getSocialInboxItemById(a.message_id);
    if (!item) throw new CoworkError(404, 'not_found', 'inbound message not found');
    createSocialReply({ inbox_item_id: a.message_id, platform: item.channel, text: a.text, status: 'pending_approval' });
    updateSocialInboxItem(a.message_id, { status: 'pending_approval' });
  },
};

// ---------------------------------------------------------------------------
// Creations proposed by the agent (MCP create_draft / schedule_post): HITL first, nothing inserted
// before a human approves the exact values. Same INSERTs as the former direct MCP tools.
// ---------------------------------------------------------------------------
const DraftCreateArgs = z.object({
  title: z.string().trim().min(1).max(300), content: z.string().min(1).max(20000),
  content_type: z.enum(['post', 'article']), status: z.enum(['pending', 'approved', 'rejected', 'published']).optional(),
}).strict();
type DraftCreate = z.infer<typeof DraftCreateArgs>;
const draftCreate: CoworkAction<DraftCreate> = {
  name: 'draft.create', sensitive: true, permission: 'posts.create', creates: true, schema: DraftCreateArgs,
  preview(a) { return [{ entity: 'drafts', id: 'new', field: '*', before: null, after: { title: a.title, content_type: a.content_type, status: a.status ?? 'pending', content: a.content.slice(0, 500) } }]; },
  current() { return [{ entity: 'drafts', id: 'new', field: '*', before: null, after: undefined }]; },
  apply(a) { db.prepare('INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)').run(a.title, a.content, a.content_type, a.status ?? 'pending'); },
};

const PublicationScheduleArgs = z.object({ draft_id: z.number().int().positive(), channel: z.string().min(1).max(40), scheduled_at: z.string().datetime() }).strict();
type PublicationSchedule = z.infer<typeof PublicationScheduleArgs>;
const publicationSchedule: CoworkAction<PublicationSchedule> = {
  name: 'publication.schedule', sensitive: true, permission: 'posts.create', creates: true, schema: PublicationScheduleArgs,
  targets: (a) => [a.draft_id], // the draft must be one the human selected (C19-cf3174)
  preview(a) {
    const d = getDraft(a.draft_id);
    if (!d) throw new CoworkError(404, 'not_found', `draft ${a.draft_id} not found`);
    return [{ entity: 'publications', id: 'new', field: '*', before: null, after: { draft_id: a.draft_id, draft_title: d.title, channel: a.channel, scheduled_at: a.scheduled_at, status: 'pending' } }];
  },
  current() { return [{ entity: 'publications', id: 'new', field: '*', before: null, after: undefined }]; },
  apply(a) { db.prepare("INSERT INTO publications (draft_id, channel, scheduled_at, status) VALUES (?, ?, ?, 'pending')").run(a.draft_id, a.channel, a.scheduled_at); },
};

/** Runs fn in one SQLite transaction (all-or-nothing apply). */
export function runInTx(fn: () => void): void {
  db.transaction(fn)();
}

export function registerCoreActions(): void {
  for (const a of [campaignUpdate, campaignDelete, draftApprove, draftReject, draftDelete, socialReply, draftCreate, publicationSchedule, ...TENANT_ACTIONS] as CoworkAction<unknown>[]) {
    if (!getAction(a.name)) registerAction(a);
  }
}
registerCoreActions();
