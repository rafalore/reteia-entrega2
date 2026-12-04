// GNORM CW9: which legacy request paths go through the generic HITL gate (dependency-free: used by the
// gate middleware and by scripts/cowork-ratchet.ts).
/** Sensitive legacy routes (by request path). approve/reject are NOT gated: on review queues and agent
 * workflows they already are the human decision (gating them would ask for approval of an approval). Migrated routes answer 409 use_cowork and are excluded. */
export const SENSITIVE_LEGACY = /^\/admin\/(?:.+\/)?(?:delete|send|test-send|reply|publish|publish-scheduled|retry|revoke|suspend|reset-2fa|cancel|clear)$/;
/** External-effect verbs ANYWHERE in the path (exam rehearsal r4: /admin/publish/:id, ads push/boost/toggle-status,
 * platform comment hide, public-site deploy). Class rule, not a route list: a new route with one of these verbs is gated. */
export const EXTERNAL_EFFECT = /^\/(?:admin|advocacy)\/(?:.+\/)?(?:publish|publish-now|push|boost|toggle-status|deploy|hide|send|share|launch)(?:\/|$)/;
// EXCLUDED = migrated routes: their handlers answer 409 use_cowork under COWORK_STRICT (campaigns status/delete:
// index.ts '/admin/campaigns/:id/...'; review delete: index.ts '/admin/review/:id/delete'), proven by gandalf.test.ts T1b;
// approve/reject ARE the human decision. The real delete path is the typed draft.delete action behind the HITL card.
const EXCLUDED = [/^\/admin\/cowork\//, /^\/admin\/campaigns\/\d+\/(?:delete|status)$/, /^\/admin\/review\/\d+\/(?:approve|approve-admin|reject|delete)$/];

export const APPROVAL_HEADER = 'x-cowork-approved';
/** Policy escalation: COWORK_HITL_ROUTES (regex) moves any extra route into the human-approval tier. */
const escalated = (path: string) => { const r = process.env.COWORK_HITL_ROUTES; try { return !!r && new RegExp(r).test(path); } catch { return false; } };
/** Routes that SEND to people outside the panel (mass mailing, A/B launches, test messages to a typed recipient,
 * outbound webhooks/automations) even though their last path segment is not a send verb (exam rehearsal r3). */
export const OUTBOUND_LEGACY = new RegExp('^/admin/(?:' + [
  'mailing-studio/ab', 'mailing-studio/ab/[^/]+/winner', 'api/drafts/\\d+/email/(?:test|schedule)',
  'email-configs/\\d+/test', 'email/test', 'brand/test-email', 'settings/email-providers/\\d+/test',
  'settings/notifications/test', 'settings/slack/test', 'settings/envialosimple/test', 'telegram/\\d+/test',
  'api/webhooks/\\d+/test', 'api/integrations/automation/\\d+/test', 'ads/queue/process', 'api/twitch/\\d+/clips/approve', 'api/launch/confirm', 'bulk-schedule/confirm', 'ads/ads/\\d+/ab-test/winner', 'api/ads/ads/\\d+/ab-test/winner',
].join('|') + ')$');
const ADVOCACY_OUTBOUND = /^\/advocacy\/[^/]+\/schedule$/; // share_now publishes externally
export const isGatedPath = (path: string) => (SENSITIVE_LEGACY.test(path) || EXTERNAL_EFFECT.test(path) || OUTBOUND_LEGACY.test(path) || ADVOCACY_OUTBOUND.test(path) || escalated(path)) && !EXCLUDED.some((r) => r.test(path));

// GNORM CW9 (auditor 2030): explicit write-class policy. A POST under /admin or /advocacy is MEDIATED
// (agent policy via the MCP tool cowork.mediate_write, no human card) ONLY when it matches one of these
// named LOW-RISK classes: no external effect, no privilege/credential/billing change, no publication.
// Anything unmapped is 'hitl' (fail-closed): the HITL gate shows the exact diff and a human approves.
// Built from the real route table (`bun scripts/cowork-ratchet.ts --classes`). Paths are concrete.
const A = '^/admin/';
const ID = '[^/]+';
export const LOW_RISK_WRITE_CLASSES: ReadonlyArray<{ name: string; re: RegExp }> = [
  // Approve/reject on review queues and agent workflows: they ARE the human decision.
  { name: 'human_decision', re: /^\/admin\/(?:.+\/(?:approve|approve-admin|approve-reply|reject)|api\/research-advisor\/[^/]+\/approve\/\d+)$/ },
  // File/image/CSV uploads into the panel's own media library or a draft (never sent anywhere).
  { name: 'upload', re: new RegExp(`${A}(?:upload-image|upload-reference-image|upload/image|media/upload|mailing-studio/compose/upload|omni/drafts/${ID}/upload|prompts/image-master/references|brand/import|ad-comments/import|api/listening/import|listening/queries/${ID}/import-csv)$`) },
  // LLM generation / analysis / preview: output lands as a draft or on screen, nothing leaves the panel.
  { name: 'ai_generate', re: new RegExp(`${A}(?:generate|generate/save|generate-image|research|research/cite|research/generate-draft|api/research/agent-reach/(?:web|youtube|rss|github|search)|research-advisor|api/research-advisor/${ID}/run|campaigns/${ID}/generate|api/generate/check-repetition|review/${ID}/regenerate-image|api/drafts/${ID}/improve|review/${ID}/repurpose/generate|api/repurpose/(?:preview|save)|review/${ID}/client-preview|bulk-schedule/preview|api/crosspost/preview|api/prompts/generate-from-url|api/knowledge/factory/generate|api/caption-lint|api/content-studio/run|api/content-studio/${ID}/to-draft|hashtags/suggest|reviews/${ID}/suggest|docs/chat|docs/chat/reindex|docs/chat/feedback|home/chat|home/brief/regenerate|image-editor/${ID}/render|api/seo/analyze|api/social-intel/predict|api/seo-editor/score|plagiarism/check|api/grammar/check|geo/optimize|api/geo/optimize|api/content-templates/${ID}/(?:use|generate)|mailing-studio/compose/(?:ai|hero)|omni/generate|agentic/goals/${ID}/(?:dialogue|plan/generate)|api/social/inbox/${ID}/suggest-reply|api/reports/narrative/generate|crm-mapping/${ID}/(?:regenerate|sample)|brand-voice/${ID}/analyze|video-projects/${ID}/render|audio-jobs/create|knowledge/graph/(?:extract|search)|api/knowledge/sources/${ID}/extract|api/knowledge/(?:build|validate)|evals/run|test-report/run|reports/tests/run|api/reports/tests/run|security/scan/run|settings/content-providers/ai-writers/(?:generate|manual-draft))$`) },
  // Connection probes: read-only calls that verify stored credentials (test-SEND routes are gated earlier).
  { name: 'connection_test', re: new RegExp(`${A}(?!(?:.*/)?(?:users|tenants|roles|api-keys|byok|billing|server-settings)/|grammar-config/test$)(?:.+/)?(?:test|test-llm|test-facebook|test-linkedin|test/${ID}|list-models/${ID}|verify-dns|verify-html|diagnostics/test)$`) },
  // Pull-only refresh/sync: fetches data INTO the panel (metrics, reviews, inbox, mentions).
  { name: 'pull_sync', re: new RegExp(`${A}(?:analytics/refresh|ads/metrics/sync|reviews/sync|ad-comments/sync|api/social/inbox/fetch|api/listening/sync|api/social-intel/refresh|api/social/health/check|youtube/${ID}/refresh|instagram/${ID}/insights/refresh|google-business/${ID}/sync-reviews|publications/${ID}/analytics|competitors/${ID}/(?:fetch|posts)|crm-mapping/${ID}/pull-now|agents/memory/refresh|settings/refresh-site-context|settings/media/check|settings/updates/check|reddit/auth-url|api/billing/provider-credits/${ID}/refresh)$`) },
  // Settings and configuration saves of the tenant's own panel (no privilege, key or billing change).
  // Credential, provider, backup, profile, wizard and generic settings saves are NOT here (kimi F2 review): they fail closed to HITL.
  { name: 'settings_save', re: new RegExp(`${A}(?:seo-assistant/save|settings/rag-hybrid|settings/notifications/(?:recipients|fallback)|linkedin/page-select|google-business/select|brand)$`) },
  // Panel-only toggles, ordering, defaults and read/dismiss marks (no external effect).
  { name: 'toggle_order', re: new RegExp(`${A}(?!(?:.*/)?(?:users|tenants|roles|api-keys|byok|billing|server-settings|settings)/)(?:.+/)?(?:toggle|default|set-default|move-up|move-down)$|${A}(?:notifications/${ID}/read|notifications/read-all|analytics/alerts/${ID}/read|api/tour/complete|api/social-intel/insights/${ID}/dismiss)$`) },
  // Create-only of the tenant's own panel records (editing/archiving an existing record by id is HITL, not here) (drafts, catalog, templates, assets, queries...).
  { name: 'own_records', re: new RegExp(`${A}(?:campaigns|influencers|influencers/${ID}/collaborations|marketing/case-studies|utm/create|utm/${ID}/metrics/add|ab-tests/create|recycling/create|advocacy/create|blog|linkedin/products|prompts|prompts/image-master|phrases-to-avoid|api/knowledge/(?:base|sources|versions)|evals/case|hashtags|analytics/goals|analytics/alerts|email/subscriptions|email/reports|brand-voice|content-templates/create|content-templates/${ID}/clone|api/content-templates/seed|link-in-bio|responsibles|tutorials|api/tutorials|api/tutorials/${ID}/progress|competitors/create|assets|drafts/new|review/${ID}/feedback|image-editor/save|video-projects/save|video-projects/${ID}/save-asset|seo-editor/save|mailing-studio/compose/save|saved-replies|listening/queries|rss/create|agentic|api/crm/leads|api/review/${ID}/client-preview-token)$|^/advocacy/${ID}/variants$`) },
  // Triage marks on inbound items (status/sentiment), local to the panel.
  { name: 'triage_status', re: new RegExp(`${A}(?:inbox/${ID}/status|reviews/${ID}/status|ad-comments/${ID}/status|api/social/inbox/${ID}/status|api/listening/mentions/${ID}/sentiment|influencers/collaborations/${ID}/status)$`) },
  // Edit-session presence: locks, heartbeats, co-editing cursors.
  { name: 'presence_lock', re: new RegExp(`${A}api/(?:lock/heartbeat|locks/(?:acquire|release)|collision/(?:lock|unlock|heartbeat)|drafts/${ID}/lock|drafts/${ID}/lock/refresh|coediting/(?:cursor|field))$`) },
];

export type WriteTier = 'hitl' | 'mediated' | 'exempt';
const EXEMPT_WRITE = /^\/admin\/(?:cowork\/|login$|logout$|setup-2fa$|2fa\/)/;
/** Tier of a mutating request on a concrete path. Gated paths -> hitl; a named low-risk class -> mediated;
 * anything else under /admin or /advocacy -> hitl (fail-closed). Auth, Co-Work's own routes and migrated
 * routes (409 use_cowork) are exempt; paths outside /admin|/advocacy are not panel buttons (exempt here,
 * the ratchet classifies them as machine/public or blind). */
export function classifyWrite(method: string, path: string): { tier: WriteTier; class: string } {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return { tier: 'exempt', class: 'read' };
  // The browser extension is a UI surface too (C19-afc9ce): its quick-post creates a PENDING draft (low-risk create);
  // any other extension write is unmapped -> hitl.
  if (m === 'POST' && path === '/api/extension/quick-post') return { tier: 'mediated', class: 'extension_draft' };
  if (/^\/api\/extension\//.test(path)) return { tier: 'hitl', class: 'unmapped' };
  if (!/^\/(?:admin|advocacy)(?:\/|$)/.test(path)) return { tier: 'exempt', class: 'not_panel_ui' };
  if (EXEMPT_WRITE.test(path)) return { tier: 'exempt', class: 'auth_or_cowork' };
  if (m !== 'POST') return { tier: 'hitl', class: 'http_mutation' };
  if (EXCLUDED.some((r) => r.test(path))) return { tier: 'exempt', class: 'migrated' };
  if (isGatedPath(path)) return { tier: 'hitl', class: 'sensitive' };
  const hit = LOW_RISK_WRITE_CLASSES.find((c) => c.re.test(path));
  return hit ? { tier: 'mediated', class: hit.name } : { tier: 'hitl', class: 'unmapped' };
}
