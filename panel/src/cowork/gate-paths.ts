// GNORM CW9: which legacy request paths go through the generic HITL gate (dependency-free: used by the
// gate middleware and by scripts/cowork-ratchet.ts).
/** Sensitive legacy routes (by request path). approve/reject are NOT gated: on review queues and agent
 * workflows they already are the human decision (gating them would ask for approval of an approval). Migrated routes answer 409 use_cowork and are excluded. */
export const SENSITIVE_LEGACY = /^\/admin\/(?:.+\/)?(?:delete|send|test-send|reply|publish|publish-scheduled|retry|revoke|suspend|reset-2fa|cancel|clear)$/;
/** External-effect verbs ANYWHERE in the path (exam rehearsal r4: /admin/publish/:id, ads push/boost/toggle-status,
 * platform comment hide, public-site deploy). Class rule, not a route list: a new route with one of these verbs is gated. */
export const EXTERNAL_EFFECT = /^\/(?:admin|advocacy)\/(?:.+\/)?(?:publish|publish-now|push|boost|toggle-status|deploy|hide|send|share|launch)(?:\/|$)/;
const EXCLUDED = [/^\/admin\/cowork\//, /^\/admin\/campaigns\/\d+\/delete$/, /^\/admin\/review\/\d+\/(?:approve|approve-admin|reject|delete)$/];

export const APPROVAL_HEADER = 'x-cowork-approved';
/** Policy escalation: COWORK_HITL_ROUTES (regex) moves any extra route into the human-approval tier. */
const escalated = (path: string) => { const r = process.env.COWORK_HITL_ROUTES; try { return !!r && new RegExp(r).test(path); } catch { return false; } };
/** Routes that SEND to people outside the panel (mass mailing, A/B launches, test messages to a typed recipient,
 * outbound webhooks/automations) even though their last path segment is not a send verb (exam rehearsal r3). */
export const OUTBOUND_LEGACY = new RegExp('^/admin/(?:' + [
  'mailing-studio/ab', 'mailing-studio/ab/[^/]+/winner', 'api/drafts/\\d+/email/(?:test|schedule)',
  'email-configs/\\d+/test', 'email/test', 'brand/test-email', 'settings/email-providers/\\d+/test',
  'settings/notifications/test', 'settings/slack/test', 'settings/envialosimple/test', 'telegram/\\d+/test',
  'api/webhooks/\\d+/test', 'api/integrations/automation/\\d+/test', 'ads/queue/process', 'api/launch/confirm', 'bulk-schedule/confirm', 'ads/ads/\\d+/ab-test/winner', 'api/ads/ads/\\d+/ab-test/winner',
].join('|') + ')$');
const ADVOCACY_OUTBOUND = /^\/advocacy\/[^/]+\/schedule$/; // share_now publishes externally
export const isGatedPath = (path: string) => (SENSITIVE_LEGACY.test(path) || EXTERNAL_EFFECT.test(path) || OUTBOUND_LEGACY.test(path) || ADVOCACY_OUTBOUND.test(path) || escalated(path)) && !EXCLUDED.some((r) => r.test(path));
