// GNORM CW9: generic HITL gate in front of every SENSITIVE legacy route (delete / send / reply /
// publish / approve / reject / retry) that has not been rewritten as a typed Co-Work action yet.
// Nothing of the original route is lost: the gate first PROPOSES (record snapshot as the exact
// "before", what will happen as the "after", AWAITING_HUMAN_APPROVAL, nothing executed); after an
// explicit human approval the ORIGINAL handler runs once, authorized by a single-use token bound to
// that proposal. Agent off => the kill-switch already answers 503 before this gate.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { db } from '../db';
import { runWithTenantScope } from '../tenant-scope';
import { diffsToPatch, newProposalId, type FieldDiff, type Proposal } from './contracts';
import { insertProposal, appendTrace, tx, getProposal, transitionWithTrace, canonical } from './store';
import { diffSha256, dbCommitHash } from './engine';
import { redactForDisplay } from '../logger';
import { getCurrentTenantId } from '../tenant-scope';

import { isGatedPath, SENSITIVE_LEGACY, APPROVAL_HEADER } from './gate-paths';
export { isGatedPath, SENSITIVE_LEGACY, APPROVAL_HEADER };
const SECRET_COL = /(token|secret|pass|pwd|key|auth|salt|hash|otp|seed|sign|bearer|jwt|recovery|credential|cookie|session|private)/i;
const HIGH_ENTROPY = /^[A-Za-z0-9+/=_-]{32,}$/;
/** Redaction for anything shown on a HITL card or stored in proposals/traces. */
export function safeDisplay(v: unknown): unknown {
  const r = redactForDisplay(v);
  const walk = (x: unknown, k = ''): unknown => {
    if (typeof x === 'string') return SECRET_COL.test(k) || HIGH_ENTROPY.test(x) ? '[REDACTED]' : (x.length > 200 ? `${x.slice(0, 200)}…` : x);
    if (Array.isArray(x)) return x.map((y) => walk(y, k));
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([kk]) => !SECRET_COL.test(kk)).map(([kk, vv]) => [kk, walk(vv, kk)]));
    return x;
  };
  return walk(r);
}

/** Record snapshot for the HITL card: table guessed from the route segment; secrets never shown. */
export function snapshot(path: string): { entity: string; id: string; before: unknown; rowSha?: string } {
  // Nearest "<entity>/<numeric id>" pair in the path (the id may sit mid-path: /admin/review/5/wordpress/publish).
  const segs = path.split('/').filter(Boolean);
  let idx = -1;
  for (let i = segs.length - 1; i > 0; i--) if (/^\d+$/.test(segs[i]!)) { idx = i; break; }
  const id = idx > 0 ? segs[idx]! : '-';
  const ALIAS: Record<string, string> = { review: 'drafts', inbox: 'social_inbox_items', publish: 'drafts', 'publish-now': 'drafts' };
  const rawSeg = idx > 0 ? segs[idx - 1]! : (segs[segs.length - 2] ?? path);
  const seg = (ALIAS[rawSeg] ?? rawSeg).replace(/-/g, '_');
  const candidates = [seg, `${seg}s`, seg.replace(/s$/, ''), seg.replace(/y$/, 'ies'), `${seg}_accounts`, `${seg}_configs`, `${seg}_profiles`, `${seg}_items`, `${seg.replace(/s$/, '')}_profiles`];
  for (const t of candidates) {
    if (!/^[a-z_][a-z0-9_]*$/.test(t)) continue;
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    if (!exists || id === '-') continue;
    try {
      // Tenant predicate inside the gate itself (not only the data layer): a tenant user never sees
      // another tenant's row; tables without tenant_id show no row content to tenant users (fail closed).
      const tid = getCurrentTenantId();
      const hasTenant = (db.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE name = 'tenant_id'`).get()) !== null;
      if (tid !== null && !hasTenant) return { entity: t, id, before: { id: Number(id) } };
      const row = (tid !== null
        ? db.prepare(`SELECT * FROM "${t}" WHERE id = ? AND tenant_id = ?`).get(Number(id), tid)
        : db.prepare(`SELECT * FROM "${t}" WHERE id = ?`).get(Number(id))) as Record<string, unknown> | null;
      if (!row) return { entity: t, id, before: null };
      // rowSha: hash of the FULL row (secret and long columns included, never shown) for compare-before-write.
      return { entity: t, id, before: safeDisplay(row), rowSha: createHash('sha256').update(canonical(row)).digest('hex') };
    } catch { /* fall through to the generic description */ }
  }
  return { entity: 'route', id, before: { route: path } };
}

const verb = (path: string) => path.split('/').pop() ?? 'action';

export interface LegacyArgs { method: string; path: string; query: string; form: Record<string, string>; json?: unknown; return_to: string | null; row_sha256?: string }

/** Creates the HITL proposal for a gated legacy request. Nothing is executed. */
export function proposeLegacy(args: LegacyArgs, tenantId: string | null, userId: number | null): Proposal {
  const snap = snapshot(args.path);
  if (snap.rowSha) args = { ...args, row_sha256: snap.rowSha };
  const action = verb(args.path);
  const diffs: FieldDiff[] = [
    { entity: snap.entity, id: snap.id, field: action === 'delete' ? '*' : 'action', before: snap.before, after: action === 'delete' ? undefined : action },
    // The request itself is part of what the human approves (and of diff_sha256): method, query, form (redacted).
    { entity: 'request', id: args.path, field: 'payload', before: null, after: safeDisplay({ method: args.method, query: args.query, form: args.form, ...(args.json !== undefined ? { json: args.json } : {}) }) },
  ];
  const traceId = randomUUID().replace(/-/g, '');
  const proposal: Proposal = {
    proposal_id: newProposalId(), status: 'AWAITING_HUMAN_APPROVAL', skill: 'legacy-gate', action: 'legacy.request',
    args: args as unknown as Record<string, unknown>, diffs, summary: `${action} ${args.path}`,
    justificacion: `Acción sensible "${action}" sobre ${snap.entity} ${snap.id}: requiere aprobación humana antes de ejecutarse.`, trace_id: traceId,
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  };
  tx(() => {
    appendTrace({ trace_id: traceId, stage: 'selection', actor: 'human', data: { selected_ids: [snap.id], current_view: args.path, human_intent: action } }, tenantId, userId);
    insertProposal(proposal, tenantId, userId, diffsToPatch(diffs));
    appendTrace({ trace_id: traceId, stage: 'proposal', actor: 'system', data: { proposal_id: proposal.proposal_id, action: 'legacy.request', diffs } }, tenantId, userId);
  });
  return proposal;
}

// Single-use approval tokens (in-process; the replay happens in the same process right after approval).
const tokens = new Map<string, { proposalId: string; path: string; method: string; userId: number | null; exp: number }>();

/**
 * Human approved a legacy.request proposal: claim it atomically with its trace, then replay the original
 * request once through `dispatch` (the real app) with a single-use token. Returns the original response.
 */
export async function confirmLegacy(proposalId: string, tenantId: string | null, userId: number | null, expectedSha: string, forward: { cookie: string; csrf: string },
  dispatch: (path: string, init: RequestInit) => Promise<Response>): Promise<{ status: number; location: string | null; proposal: Proposal; body: string; contentType: string }> {
  const p = getProposal(proposalId, tenantId);
  if (!p || p.action !== 'legacy.request') throw Object.assign(new Error('proposal not found'), { status: 404, code: 'not_found' });
  if (expectedSha !== diffSha256(p.diffs)) throw Object.assign(new Error('the approved diff is not the stored proposal'), { status: 409, code: 'diff_mismatch' });
  if (p.expires_at < new Date().toISOString()) throw Object.assign(new Error('proposal expired'), { status: 410, code: 'expired' });
  // Compare-before-write on the snapshot the human saw.
  const args = p.args as unknown as LegacyArgs;
  const now = snapshot(args.path);
  if (canonical(now.before) !== canonical(p.diffs[0]?.before ?? null) || (args.row_sha256 !== undefined && now.rowSha !== args.row_sha256)) {
    transitionWithTrace(proposalId, tenantId, 'AWAITING_HUMAN_APPROVAL', 'CONFLICT', userId, { trace_id: p.trace_id, stage: 'conflict', actor: 'system', data: { proposal_id: proposalId } });
    throw Object.assign(new Error('the record changed since the proposal'), { status: 409, code: 'stale_diff' });
  }
  if (!transitionWithTrace(proposalId, tenantId, 'AWAITING_HUMAN_APPROVAL', 'APPROVED', userId, { trace_id: p.trace_id, stage: 'approval', actor: 'human', data: { proposal_id: proposalId, diff_sha256: expectedSha } })) {
    throw Object.assign(new Error('proposal already decided'), { status: 409, code: 'not_pending' });
  }
  const token = randomBytes(24).toString('hex');
  tokens.set(token, { proposalId, path: args.path, method: args.method, userId, exp: Date.now() + 60_000 });
  let res: Response;
  try {
    res = await dispatch(args.path + (args.query || ''), {
      method: args.method,
      headers: { cookie: forward.cookie, 'x-csrf-token': forward.csrf, [APPROVAL_HEADER]: token, 'content-type': args.json !== undefined ? 'application/json' : 'application/x-www-form-urlencoded' },
      body: args.json !== undefined ? JSON.stringify(args.json) : new URLSearchParams(args.form).toString(),
      redirect: 'manual',
    });
  } catch (e) {
    runWithTenantScope(tenantId, () => transitionWithTrace(proposalId, tenantId, 'APPROVED', 'FAILED', userId, { trace_id: p.trace_id, stage: 'failed', actor: 'system', data: { proposal_id: proposalId, error: String((e as Error).message).slice(0, 300) } }));
    throw Object.assign(new Error('the approved action failed to run'), { status: 502, code: 'legacy_failed' });
  } finally {
    tokens.delete(token);
  }
  const body = await res.text();
  const ok = res.status < 400;
  // The business write already happened: a trace/snapshot failure here must never turn it into a 500 (kimi F2 review).
  try { runWithTenantScope(tenantId, () => {
    if (!ok) { transitionWithTrace(proposalId, tenantId, 'APPROVED', 'FAILED', userId, { trace_id: p.trace_id, stage: 'failed', actor: 'system', data: { proposal_id: proposalId, status: res.status } }); return; }
    appendTrace({ trace_id: p.trace_id, stage: 'applied', actor: 'system', data: { proposal_id: proposalId, status: res.status } }, tenantId, userId);
    // R4.2: the chain ends in db_commit; db_commit_hash covers the patch and the record re-read after the handler committed.
    transitionWithTrace(proposalId, tenantId, 'APPROVED', 'COMMITTED', userId, { trace_id: p.trace_id, stage: 'db_commit', actor: 'system', data: { proposal_id: proposalId, status: 'COMMITTED', db_commit_hash: dbCommitHash(proposalId, p.patch, (() => { try { return snapshot(args.path).before; } catch { return null; } })()) } });
  }); } catch { /* audit is best-effort after the committed write */ }
  return { status: res.status, location: res.headers.get('location'), proposal: { ...p, status: ok ? 'COMMITTED' : 'FAILED' }, body, contentType: res.headers.get('content-type') || 'text/plain' };
}

/** True when the request carries the single-use token minted for exactly this path. Consumes it. */
export function consumeApproval(token: string | undefined, path: string, method: string, userId: number | null): boolean {
  if (!token) return false;
  const t = tokens.get(token);
  // Bound to the exact path, method and approving user; single use; 60 s.
  if (!t || t.path !== path || t.method !== method || t.userId !== userId || t.exp < Date.now()) return false;
  tokens.delete(token);
  return true;
}
