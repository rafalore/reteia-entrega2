// F11 (Entrega 2, Prueba 3): owner-only typed cowork actions for the MCP tenant tools.
// tenant.enable / tenant.set_plan / tenant.suspend only PROPOSE through MCP (exact before -> after of the
// tenant row, its entitlement snapshot and the idempotency record); a human confirm in the panel applies
// them through the existing executeTenant* functions (same idempotency + audit), compare-before-write.
import { db } from '../db';
import { DEFAULT_TENANT_ID } from '../tenant';
import { getTenant, type TenantRow } from '../tenants';
import { planDefaultFlags } from '../entitlements';
import {
  tenantEnableSchema, tenantSetPlanSchema, tenantSuspendSchema, executeTenantEnable, executeTenantSetPlan,
  executeTenantSuspend, readLastSnapshot, mergeFlags, baseFlagsFromSnapshot, requestHash, type LastSnapshotPayload,
  type TenantActionResult,
} from '../mcp/tenant-actions';
import { CoworkError, type ActionContext, type CoworkAction } from './engine';
import type { FieldDiff } from './contracts';
import type { z } from 'zod';

type Enable = z.infer<typeof tenantEnableSchema>;
type SetPlan = z.infer<typeof tenantSetPlanSchema>;
type Suspend = z.infer<typeof tenantSuspendSchema>;
type Args = { idempotency_key: string; tenant_ref?: string };

/** Fail-closed: only the installation owner (tenant scope null) may propose or confirm a tenant action. */
function ownerOnly(ctx: ActionContext): void {
  if (ctx.tenantId !== null) throw new CoworkError(403, 'owner_only', 'Solo el dueño de la instalación puede administrar tenants.');
}

const snapPartner = (s: LastSnapshotPayload | null) =>
  typeof s?.partner_id === 'string' ? s.partner_id : typeof s?.partnerId === 'string' ? s.partnerId : null;

function snapshotFields(tenantId: string): Record<'status' | 'plan' | 'flags' | 'partner_id', unknown> {
  const { snap } = readLastSnapshot(db, tenantId);
  return { status: snap?.status ?? null, plan: snap?.plan ?? null, flags: snap?.flags ?? null, partner_id: snapPartner(snap) };
}

const idemRow = (key: string) =>
  (db.prepare('SELECT request_hash, response, status_code FROM mcp_idempotency WHERE key = ?').get(key) as
    { request_hash: string; response: string; status_code: number } | null) ?? null;

/** Same replay/conflict answers as runIdempotent, but before any proposal is stored. */
function assertKeyUnused(a: Args): void {
  const row = idemRow(a.idempotency_key);
  if (!row) return;
  if (row.request_hash === requestHash(a as Record<string, unknown>)) {
    let details: unknown = row.response;
    try { details = JSON.parse(row.response); } catch { /* raw */ }
    throw new CoworkError(409, 'idempotent_replay', 'Esta idempotency_key ya fue procesada: se devuelve el resultado original sin reejecutar la acción.', details);
  }
  throw new CoworkError(409, 'idempotency_conflict', 'Esta idempotency_key ya fue usada con otros argumentos. Revisá la solicitud o usá otra clave.');
}

const idemDiff = (key: string, before: unknown, after: unknown): FieldDiff => ({ entity: 'mcp_idempotency', id: key, field: 'status_code', before, after });

function loadTenant(ref: string): TenantRow {
  const t = getTenant(ref, db);
  if (!t) throw new CoworkError(404, 'tenant_not_found', `No encontramos el tenant "${ref}".`);
  return t;
}

/** Target (after) values: the tenant fields this action touches + the full entitlement snapshot. */
interface Target { tenant: Partial<Record<'status' | 'partner_id', unknown>>; snapshot: Record<'status' | 'plan' | 'flags' | 'partner_id', unknown> }

const SNAP_FIELDS = ['status', 'plan', 'flags', 'partner_id'] as const;
/** Current values of the touched tenant fields + the snapshot + the idempotency record (before = undefined when the tenant row is gone). */
function currentOf(ref: string, tenantFields: readonly string[], key: string): FieldDiff[] {
  const row = getTenant(ref, db);
  // Rows are keyed by the canonical id, exactly as preview() does (kimi F11: an alias ref must not void the stale-diff guard).
  const tenantId = row?.id ?? ref;
  const snap = row ? snapshotFields(tenantId) : undefined;
  const out: FieldDiff[] = tenantFields.map((f) => ({ entity: 'tenants', id: tenantId, field: f, before: row ? (row[f as keyof TenantRow] ?? null) : undefined, after: undefined }));
  for (const f of SNAP_FIELDS) out.push({ entity: 'entitlement_snapshots', id: tenantId, field: f, before: snap ? snap[f] : undefined, after: undefined });
  out.push(idemDiff(key, idemRow(key)?.status_code ?? null, undefined));
  return out;
}

function previewOf(tenantId: string, t: Target, key: string): FieldDiff[] {
  const cur = currentOf(tenantId, Object.keys(t.tenant), key);
  const after = (d: FieldDiff) => d.entity === 'tenants' ? t.tenant[d.field as 'status'] : d.entity === 'entitlement_snapshots' ? t.snapshot[d.field as 'status'] : 200;
  return cur.map((d) => ({ ...d, after: after(d) }));
}

/** Maps a non-200 executeTenant* result to a CoworkError (rolls the confirm transaction back). */
function applyResult(out: TenantActionResult): void {
  if (out.status === 200) return;
  const err = (out.body as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
  if (out.status === 400 || out.status === 404 || out.status === 409) throw new CoworkError(out.status, err?.code ?? 'tenant_action_failed', err?.message ?? 'tenant action failed', err?.details);
  throw new Error(err?.message ?? `tenant action failed (${out.status})`);
}

// ---- tenant.enable --------------------------------------------------------------------------------
function enableTarget(a: Enable, t: TenantRow): Target {
  const newPartner = a.partner_id?.trim() || null;
  const partner = newPartner ?? t.partner_id ?? null;
  return {
    tenant: { status: 'active', partner_id: partner },
    snapshot: { status: 'active', plan: a.plan, flags: mergeFlags(planDefaultFlags(a.plan), a.flags), partner_id: partner },
  };
}
const newTenantAfter = (a: Enable) => ({ status: 'active', plan: a.plan, flags: mergeFlags(planDefaultFlags(a.plan), a.flags), partner_id: a.partner_id?.trim() || null });
/** A new tenant (no tenant_ref) is located after apply through the idempotency record of this key. */
function createdTenant(key: string): unknown {
  const row = idemRow(key);
  if (!row) return null;
  let id: string | undefined;
  try { const r = JSON.parse(row.response) as { tenant_id?: string } | null; id = r && typeof r === 'object' ? r.tenant_id : undefined; } catch { id = undefined; } // unparseable -> unknown, the idempotency diff still fails closed
  const t = id ? getTenant(id, db) : undefined;
  if (!t) return null;
  const s = snapshotFields(t.id);
  return { status: t.status, plan: s.plan, flags: s.flags, partner_id: t.partner_id ?? null };
}

const tenantEnable: CoworkAction<Enable> = {
  name: 'tenant.enable', sensitive: true, permission: 'users.manage', schema: tenantEnableSchema,
  preview(a, ctx) {
    ownerOnly(ctx);
    assertKeyUnused(a);
    if (!a.tenant_ref) return [{ entity: 'tenants', id: 'new', field: '*', before: null, after: newTenantAfter(a) }, idemDiff(a.idempotency_key, null, 200)];
    const t = loadTenant(a.tenant_ref);
    return previewOf(t.id, enableTarget(a, t), a.idempotency_key);
  },
  current(a, ctx) {
    ownerOnly(ctx);
    if (!a.tenant_ref) return [{ entity: 'tenants', id: 'new', field: '*', before: createdTenant(a.idempotency_key), after: undefined }, idemDiff(a.idempotency_key, idemRow(a.idempotency_key)?.status_code ?? null, undefined)];
    return currentOf(a.tenant_ref, ['status', 'partner_id'], a.idempotency_key);
  },
  apply(a, ctx) { ownerOnly(ctx); applyResult(executeTenantEnable(a, db)); },
};

// ---- tenant.set_plan ------------------------------------------------------------------------------
function setPlanTarget(a: SetPlan, t: TenantRow): Target {
  const { snap } = readLastSnapshot(db, t.id);
  return { tenant: {}, snapshot: { status: t.status, plan: a.plan, flags: mergeFlags(planDefaultFlags(a.plan), a.flags), partner_id: t.partner_id ?? snapPartner(snap) } };
}

const tenantSetPlan: CoworkAction<SetPlan> = {
  name: 'tenant.set_plan', sensitive: true, permission: 'users.manage', schema: tenantSetPlanSchema,
  preview(a, ctx) {
    ownerOnly(ctx);
    assertKeyUnused(a);
    const t = loadTenant(a.tenant_ref);
    return previewOf(t.id, setPlanTarget(a, t), a.idempotency_key);
  },
  current(a, ctx) { ownerOnly(ctx); return currentOf(a.tenant_ref, [], a.idempotency_key); },
  apply(a, ctx) { ownerOnly(ctx); applyResult(executeTenantSetPlan(a, db)); },
};

// ---- tenant.suspend -------------------------------------------------------------------------------
function suspendTarget(a: Suspend, t: TenantRow): Target {
  const { snap } = readLastSnapshot(db, t.id);
  return {
    tenant: { status: 'suspended' },
    snapshot: {
      status: a.reason === 'debt' ? 'suspended_debt' : 'suspended_voluntary',
      plan: typeof snap?.plan === 'string' && snap.plan ? snap.plan : 'none',
      flags: baseFlagsFromSnapshot(snap),
      partner_id: t.partner_id ?? snapPartner(snap),
    },
  };
}

const tenantSuspend: CoworkAction<Suspend> = {
  name: 'tenant.suspend', sensitive: true, permission: 'users.manage', schema: tenantSuspendSchema,
  preview(a, ctx) {
    ownerOnly(ctx);
    if (a.tenant_ref === DEFAULT_TENANT_ID) {
      throw new CoworkError(409, 'default_tenant_protected', 'No podés suspender el tenant "default": es la instalación del dueño. Si querés cortar el acceso, deshabilitá usuarios desde Configurar → Usuarios.');
    }
    assertKeyUnused(a);
    const t = loadTenant(a.tenant_ref);
    return previewOf(t.id, suspendTarget(a, t), a.idempotency_key);
  },
  current(a, ctx) { ownerOnly(ctx); return currentOf(a.tenant_ref, ['status'], a.idempotency_key); },
  apply(a, ctx) { ownerOnly(ctx); applyResult(executeTenantSuspend(a, db)); },
};

export const TENANT_ACTIONS = [tenantEnable, tenantSetPlan, tenantSuspend] as CoworkAction<unknown>[];
